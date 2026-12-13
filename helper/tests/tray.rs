//! The tray icon's state machine and texts (2.1.3-beta.37, lane TRAY37;
//! `src/tray.rs`). The tray reads only what the helper knows: whether the
//! app process it was handed runs, the held agent sessions in the store, and
//! whether every held session has been let go of after one was seen attached
//! (a holder lets a silent app connection go after `serve::IDLE_TIMEOUT`).
//! Everything here is pure, so it runs on every OS the Helper job runs on;
//! the tray process itself is Windows only (`tests/tray_process.rs`).

use aicc_helper::serve::{APP_LOOK_EVERY, TICK};
use aicc_helper::store::{self, Lifetime, Record, DEFAULT_AWAY_SECS};
use aicc_helper::tray::{self, App, Decision, Light, Look, NextStart, Reading, Request, Shown, Silence, Start};
use std::path::PathBuf;
use std::time::{Duration, Instant};

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

const AGENT_A: &str = "ag0123456789abcdef0123456789abcd";
const AGENT_B: &str = "agfedcba9876543210fedcba98765432";
const PLAIN: &str = "pt0123456789abcdef0123456789abcd";

/// A record as a holder writes it; only the fields the tray reads matter.
fn record(sid: &str, attached: bool, lifetime: Lifetime) -> Record {
    Record {
        session: sid.to_string(),
        label: "Terminal 1".to_string(),
        pid: std::process::id(),
        endpoint: String::new(),
        nonce: "0123456789abcdef0123456789abcdef".to_string(),
        helper: "0.4.0".to_string(),
        started: 0,
        lifetime,
        attached,
        child: "running".to_string(),
        code: None,
    }
}

#[test]
fn the_tooltips_say_what_the_helper_knows_in_the_owners_words() {
    let keeps = |sessions: usize, left: Option<Duration>| Shown::Closed { sessions, left, next: NextStart::Keeps };
    let ends = |sessions: usize, left: Option<Duration>| Shown::Closed { sessions, left, next: NextStart::Ends };
    let cases: [(Shown, &str); 15] = [
        (Shown::Starting, "AI Code Conductor is starting"),
        (Shown::Running { sessions: 5 }, "AI Code Conductor: 5 sessions running"),
        (Shown::Running { sessions: 1 }, "AI Code Conductor: 1 session running"),
        (Shown::Running { sessions: 0 }, "AI Code Conductor: no sessions running"),
        (Shown::NotResponding { sessions: 5 }, "AI Code Conductor is not responding. 5 sessions still running"),
        (Shown::NotResponding { sessions: 0 }, "AI Code Conductor is not responding"),
        // The app closed for an update: its next start keeps them for their
        // tabs, so the tip is the owner's words alone.
        (keeps(5, Some(secs(120))), "AI Code Conductor closed. 5 sessions end in 2 min"),
        (keeps(5, Some(secs(119))), "AI Code Conductor closed. 5 sessions end in 1 min"),
        (keeps(5, Some(secs(59))), "AI Code Conductor closed. 5 sessions end in under a minute"),
        (keeps(1, Some(secs(150))), "AI Code Conductor closed. 1 session ends in 2 min"),
        (keeps(3, None), "AI Code Conductor closed. 3 sessions still running"),
        // Any other close: the next start ends them at once, and the tip says so.
        (ends(5, Some(tray::left_after(secs(DEFAULT_AWAY_SECS), secs(0)))), "AI Code Conductor closed. 5 sessions end in 1 min, or when it opens"),
        (ends(5, Some(secs(30))), "AI Code Conductor closed. 5 sessions end in under a minute, or when it opens"),
        (ends(1, Some(secs(90))), "AI Code Conductor closed. 1 session ends in 1 min, or when it opens"),
        (ends(3, None), "AI Code Conductor closed. 3 sessions still running, until it opens"),
    ];
    for (shown, want) in cases {
        let tip = shown.tooltip();
        assert_eq!(tip, want, "{shown:?}");
        // The notification area's tip holds 127 UTF-16 units and a NUL.
        assert!(tip.encode_utf16().count() <= 127, "{tip}");
    }
}

#[test]
fn the_countdown_is_whole_minutes_rounded_down_and_under_one_reads_under_a_minute() {
    assert_eq!(tray::left_text(secs(0)), "under a minute");
    assert_eq!(tray::left_text(secs(59)), "under a minute");
    assert_eq!(tray::left_text(secs(60)), "1 min");
    assert_eq!(tray::left_text(secs(119)), "1 min");
    assert_eq!(tray::left_text(secs(120)), "2 min");
    assert_eq!(tray::left_text(secs(1799)), "29 min");
    assert_eq!(tray::sessions_text(0), "no sessions");
    assert_eq!(tray::sessions_text(1), "1 session");
    assert_eq!(tray::sessions_text(5), "5 sessions");
}

#[test]
fn the_menu_has_a_two_line_header_and_items_that_name_the_product() {
    // The app closed for an update: the owner's two lines.
    let closed = Shown::Closed { sessions: 5, left: Some(secs(120)), next: NextStart::Keeps };
    assert_eq!(closed.header(), ("AI Code Conductor closed".to_string(), Some("5 sessions held \u{b7} 2 min left".to_string())));
    let closing = Shown::Closed { sessions: 5, left: Some(secs(30)), next: NextStart::Keeps };
    assert_eq!(closing.header().1.as_deref(), Some("5 sessions held \u{b7} under a minute left"));
    assert_eq!(Shown::Closed { sessions: 2, left: None, next: NextStart::Keeps }.header().1.as_deref(), Some("2 sessions held"));
    // Any other close: the second line says that opening the app (the menu's
    // default item) ends them.
    let crashed = Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(DEFAULT_AWAY_SECS), secs(0))), next: NextStart::Ends };
    assert_eq!(crashed.header(), ("AI Code Conductor closed".to_string(), Some("5 sessions held \u{b7} 1 min left \u{b7} opening ends them".to_string())));
    assert_eq!(Shown::Closed { sessions: 1, left: Some(secs(30)), next: NextStart::Ends }.header().1.as_deref(), Some("1 session held \u{b7} under a minute left \u{b7} opening ends it"));
    assert_eq!(Shown::Closed { sessions: 2, left: None, next: NextStart::Ends }.header().1.as_deref(), Some("2 sessions held \u{b7} opening ends them"));
    assert_eq!(Shown::Running { sessions: 5 }.header(), ("AI Code Conductor is running".to_string(), Some("5 sessions running".to_string())));
    assert_eq!(Shown::Running { sessions: 0 }.header().1.as_deref(), Some("No sessions running"));
    assert_eq!(Shown::NotResponding { sessions: 5 }.header(), ("AI Code Conductor is not responding".to_string(), Some("5 sessions still running".to_string())));
    assert_eq!(Shown::NotResponding { sessions: 0 }.header().1.as_deref(), Some("No sessions running"));
    assert_eq!(Shown::Starting.header(), ("AI Code Conductor is starting".to_string(), None));
    assert_eq!(tray::OPEN_ITEM, "Open AI Code Conductor");
    assert_eq!(tray::END_ALL_ITEM, "End all sessions");
    assert_eq!(tray::PRODUCT, "AI Code Conductor");
    // The confirmation names the operation, on its question and its button.
    assert_eq!(tray::confirm_texts(5), ("End 5 sessions?".to_string(), "End 5 sessions".to_string()));
    assert_eq!(tray::confirm_texts(1), ("End 1 session?".to_string(), "End 1 session".to_string()));
}

#[test]
fn each_state_has_its_own_light() {
    assert_eq!(Shown::Starting.light(), Light::Grey);
    assert_eq!(Shown::Running { sessions: 3 }.light(), Light::Green);
    assert_eq!(Shown::NotResponding { sessions: 3 }.light(), Light::Amber);
    assert_eq!(Shown::Closed { sessions: 3, left: None, next: NextStart::Ends }.light(), Light::Red);
    assert_eq!(Shown::Closed { sessions: 3, left: None, next: NextStart::Keeps }.light(), Light::Red);
    assert_eq!(Light::ALL, [Light::Grey, Light::Green, Light::Amber, Light::Red]);
}

#[test]
fn the_state_follows_the_app_process_the_held_sessions_and_the_silence() {
    let five = Reading { sessions: 5, away: Some(secs(DEFAULT_AWAY_SECS)) };
    assert_eq!(tray::decide(None, five, None), Decision::Show(Shown::Starting), "no first reading yet");
    assert_eq!(tray::decide(Some(App::Running), five, None), Decision::Show(Shown::Running { sessions: 5 }));
    let settling = tray::SETTLE - Duration::from_millis(1);
    assert_eq!(tray::decide(Some(App::Running), five, Some(settling)), Decision::Show(Shown::Running { sessions: 5 }), "a reconnect settles first");
    assert_eq!(tray::decide(Some(App::Running), five, Some(tray::SETTLE)), Decision::Show(Shown::NotResponding { sessions: 5 }));
    assert_eq!(tray::decide(Some(App::Running), Reading::default(), None), Decision::Show(Shown::Running { sessions: 0 }), "the app runs: the tray stays");
    // The app process is gone: red while an agent session is held.
    let gone = |s: u64| Some(App::Gone { gone_for: secs(s), next: NextStart::Ends });
    let red = |sessions: usize, left: Option<Duration>| Decision::Show(Shown::Closed { sessions, left, next: NextStart::Ends });
    assert_eq!(tray::decide(gone(0), five, None), red(5, Some(secs(DEFAULT_AWAY_SECS) - APP_LOOK_EVERY - TICK)));
    assert_eq!(tray::decide(gone(61), five, None), red(5, Some(Duration::from_millis(57_750))));
    assert_eq!(tray::decide(gone(500), five, None), red(5, Some(secs(0))), "past the clock, still held");
    assert_eq!(tray::decide(gone(0), Reading { sessions: 3, away: None }, None), red(3, None));
    // What the next start does goes through to what is shown.
    let updated = Some(App::Gone { gone_for: secs(0), next: NextStart::Keeps });
    assert_eq!(tray::decide(updated, five, None), Decision::Show(Shown::Closed { sessions: 5, left: Some(secs(DEFAULT_AWAY_SECS) - APP_LOOK_EVERY - TICK), next: NextStart::Keeps }));
    assert_eq!(tray::decide(updated, Reading::default(), None), Decision::End);
    // Silence means nothing once the app process is gone.
    assert_eq!(tray::decide(gone(0), five, Some(secs(600))), tray::decide(gone(0), five, None));
    // Gone with no agent session held: the tray ends itself.
    assert_eq!(tray::decide(gone(0), Reading::default(), None), Decision::End);
    assert_eq!(tray::decide(gone(0), Reading { sessions: 0, away: Some(secs(120)) }, None), Decision::End);
}

#[test]
fn the_countdown_never_promises_more_than_the_holders_keep() {
    // A holder whose app process is gone ends its away time after the last
    // look that found the process running (serve.rs counted_away). Its clock
    // thread wakes every TICK and looks once APP_LOOK_EVERY has passed, so
    // that look is at most APP_LOOK_EVERY and one TICK before the process
    // went. The tray sees the process go at once (it waits on its handle).
    for away in [DEFAULT_AWAY_SECS, 180, 1800] {
        for gone_for in 0..=away + 5 {
            let left = tray::left_after(secs(away), secs(gone_for));
            assert!(left + secs(gone_for) <= secs(away) - APP_LOOK_EVERY - TICK || left.is_zero(), "away {away}, gone {gone_for}: {left:?}");
        }
    }
    assert_eq!(TICK, Duration::from_millis(250));
    assert_eq!(tray::left_after(secs(DEFAULT_AWAY_SECS), secs(0)), Duration::from_millis(118_750));
    assert_eq!(tray::left_after(secs(182), secs(0)), Duration::from_millis(180_750));
    assert_eq!(Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(182), secs(0))), next: NextStart::Keeps }.tooltip(), "AI Code Conductor closed. 5 sessions end in 3 min");
    // One second less and the whole minutes read one fewer: never rounded up.
    assert_eq!(Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(181), secs(0))), next: NextStart::Keeps }.tooltip(), "AI Code Conductor closed. 5 sessions end in 2 min");
    // The app's own away clock (DEFAULT_AWAY_SECS, 120 s) reads "1 min" from
    // the first moment: 118.75 s, rounded down.
    assert_eq!(Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(DEFAULT_AWAY_SECS), secs(0))), next: NextStart::Keeps }.tooltip(), "AI Code Conductor closed. 5 sessions end in 1 min");
}

#[test]
fn a_reading_counts_held_agent_sessions_only_and_takes_the_shortest_clock() {
    let records = [
        record(AGENT_A, true, Lifetime::Away(DEFAULT_AWAY_SECS)),
        record(AGENT_B, false, Lifetime::Away(300)),
        record(PLAIN, true, Lifetime::Away(60)),
        record("list-live-01", true, Lifetime::Away(10)),
    ];
    assert_eq!(Reading::of(&records), Reading { sessions: 2, away: Some(secs(DEFAULT_AWAY_SECS)) });
    assert_eq!(Reading::of(&[record(AGENT_A, false, Lifetime::UntilEnded)]), Reading { sessions: 1, away: None });
    assert_eq!(Reading::of(&[record(AGENT_A, false, Lifetime::UntilEnded), record(AGENT_B, false, Lifetime::Away(200))]), Reading { sessions: 2, away: Some(secs(200)) });
    assert_eq!(Reading::of(&[]), Reading::default());
    assert_eq!(Reading::default(), Reading { sessions: 0, away: None });
    assert!(store::is_agent(AGENT_A) && store::is_agent(AGENT_B));
    for not in [PLAIN, "AG0123456789ABCDEF0123456789ABCD", "ag0123456789abcdef0123456789abc", "ag0123456789abcdef0123456789abcde", "ag0123456789abcdef0123456789abcg", "list-live-01", ""] {
        assert!(!store::is_agent(not), "{not}");
    }
}

#[test]
fn silence_is_every_held_session_let_go_of_after_one_was_seen_attached() {
    let t = Instant::now();
    let mut s = Silence::new();
    assert_eq!(s.look(&[("a", false)], t), None, "never seen attached: no evidence");
    assert_eq!(s.look(&[("a", true), ("b", false)], t + secs(1)), None, "one is attached");
    assert_eq!(s.look(&[("a", false), ("b", false)], t + secs(2)), Some(secs(0)));
    assert_eq!(s.look(&[("a", false), ("b", false)], t + secs(12)), Some(secs(10)));
    assert_eq!(s.look(&[("a", true), ("b", false)], t + secs(13)), None, "the app answered again");
    assert_eq!(s.look(&[("a", false)], t + secs(14)), Some(secs(0)), "a new silence starts again");
    assert_eq!(s.look(&[], t + secs(15)), None, "nothing held: no evidence");
    // A session that was seen attached has ended; the one left never was.
    let mut ended = Silence::default();
    assert_eq!(ended.look(&[("a", true), ("c", false)], t), None);
    assert_eq!(ended.look(&[("c", false)], t + secs(1)), None);
    // A new app process: what the old one attached says nothing about it.
    let mut handed = Silence::new();
    assert_eq!(handed.look(&[("a", true)], t), None);
    handed.reset();
    assert_eq!(handed.look(&[("a", false)], t + secs(1)), None);
}

#[test]
fn the_tray_looks_again_only_when_a_fact_can_change_without_an_event() {
    assert_eq!(tray::CLOSED_LOOK, secs(5), "at most every 5 s while red");
    // While red: every CLOSED_LOOK, and sooner when the countdown's whole
    // minutes change before then, so the tip never reads a minute it no
    // longer has (just past the edge, by one millisecond).
    let closed = |left: Duration| Shown::Closed { sessions: 2, left: Some(left), next: NextStart::Ends };
    assert_eq!(tray::next_look(&closed(secs(90)), None), Some(tray::CLOSED_LOOK));
    assert_eq!(tray::next_look(&closed(secs(62)), None), Some(Duration::from_millis(2_001)));
    assert_eq!(tray::next_look(&closed(secs(60)), None), Some(Duration::from_millis(1)));
    assert_eq!(tray::next_look(&closed(Duration::from_millis(120_500)), None), Some(Duration::from_millis(501)));
    assert_eq!(tray::next_look(&closed(secs(59)), None), Some(tray::CLOSED_LOOK), "under a minute reads the same down to 0");
    assert_eq!(tray::next_look(&Shown::Closed { sessions: 2, left: None, next: NextStart::Ends }, None), Some(tray::CLOSED_LOOK));
    for ms in (0..=200_000u64).step_by(250) {
        let left = Duration::from_millis(ms);
        let wait = tray::next_look(&closed(left), None).expect("red looks again");
        assert!(wait <= tray::CLOSED_LOOK && !wait.is_zero(), "{left:?}: {wait:?}");
        let before = wait - Duration::from_millis(1);
        assert_eq!(tray::left_text(left.saturating_sub(before)), tray::left_text(left), "{left:?}: woke after the text changed");
        if wait < tray::CLOSED_LOOK {
            assert_ne!(tray::left_text(left.saturating_sub(wait)), tray::left_text(left), "{left:?}: woke before the text changed");
        }
    }
    assert_eq!(tray::next_look(&Shown::Running { sessions: 2 }, Some(secs(5))), Some(tray::SETTLE - secs(5)));
    assert_eq!(tray::next_look(&Shown::Running { sessions: 2 }, None), None);
    assert_eq!(tray::next_look(&Shown::NotResponding { sessions: 2 }, Some(secs(30))), None);
    assert_eq!(tray::next_look(&Shown::Starting, None), None);
}

#[test]
fn the_command_line_takes_a_store_the_app_pid_and_the_app_to_open_or_end() {
    let store = std::env::temp_dir().join("aicc-tray-store");
    let open = std::env::temp_dir().join("AI Code Conductor.exe");
    let s = store.to_string_lossy().into_owned();
    let o = open.to_string_lossy().into_owned();
    let args = |a: &[&str]| a.iter().map(|x| x.to_string()).collect::<Vec<String>>();
    assert_eq!(
        tray::parse(&args(&["--store", s.as_str(), "--app-pid", "1234", "--open", o.as_str()])),
        Ok(Request::Start(Start { store: store.clone(), app_pid: 1234, open: Some(open.clone()) }))
    );
    assert_eq!(tray::parse(&args(&["--app-pid", "7", "--store", s.as_str()])), Ok(Request::Start(Start { store: store.clone(), app_pid: 7, open: None })));
    assert_eq!(tray::parse(&args(&["--store", s.as_str(), "--end"])), Ok(Request::End { store: store.clone() }));
    let bat = std::env::temp_dir().join("start.bat").to_string_lossy().into_owned();
    for bad in [
        args(&[]),
        args(&["--store", s.as_str()]),
        args(&["--store", "relative", "--app-pid", "1"]),
        args(&["--store", s.as_str(), "--app-pid", "0"]),
        args(&["--store", s.as_str(), "--app-pid", "x"]),
        args(&["--store", s.as_str(), "--app-pid", "4294967296"]),
        args(&["--store", s.as_str(), "--app-pid", "1", "--open", "AI Code Conductor.exe"]),
        args(&["--store", s.as_str(), "--app-pid", "1", "--open", bat.as_str()]),
        args(&["--store", s.as_str(), "--end", "--app-pid", "1"]),
        args(&["--store", s.as_str(), "--app-pid", "1", "--app-pid", "2"]),
        args(&["--store", s.as_str(), "--app-pid", "1", "--other"]),
    ] {
        assert!(tray::parse(&bad).is_err(), "{bad:?}");
    }
}

#[test]
fn one_tray_per_store_named_from_its_path_in_any_case() {
    let store = std::env::temp_dir().join("AICC-Tray-Store");
    let lower = PathBuf::from(store.to_string_lossy().to_lowercase());
    let trailing = PathBuf::from(format!("{}{}", store.display(), std::path::MAIN_SEPARATOR));
    let other = std::env::temp_dir().join("aicc-tray-store-dev");
    assert_eq!(tray::store_key(&store), tray::store_key(&lower));
    assert_eq!(tray::store_key(&store), tray::store_key(&trailing));
    assert_ne!(tray::store_key(&store), tray::store_key(&other));
    let title = tray::window_title(&store);
    let hex = title.strip_prefix("aicc-helper tray ").expect("the window's title");
    assert!(hex.len() == 16 && hex.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()), "{title}");
    assert_eq!(tray::mutex_name(&store), format!("Local\\aicc-helper-tray-{hex}"));
}

#[test]
fn each_light_is_one_embedded_icon_of_seven_png_frames() {
    let mut seen: Vec<&[u8]> = Vec::new();
    for light in Light::ALL {
        let ico = light.icon();
        let frames = tray::ico_frames(ico).unwrap_or_else(|e| panic!("{light:?}: {e}"));
        let sizes: Vec<u32> = frames.iter().map(|f| f.size).collect();
        assert_eq!(sizes, tray::SIZES.to_vec(), "{light:?}");
        for f in &frames {
            assert!(f.png.starts_with(b"\x89PNG\r\n\x1a\n"), "{light:?} {}: not a PNG", f.size);
            assert_eq!(tray::png_size(f.png), Some((f.size, f.size)), "{light:?} {}", f.size);
        }
        assert!(!seen.contains(&ico), "{light:?} is another light's icon");
        seen.push(ico);
    }
    let frames = tray::ico_frames(Light::Green.icon()).unwrap();
    for (want, got) in [(0, 16), (16, 16), (18, 20), (24, 24), (30, 32), (48, 48), (64, 64), (100, 64)] {
        assert_eq!(tray::pick(&frames, want).map(|f| f.size), Some(got), "a frame for {want} px");
    }
    assert!(tray::pick(&[], 16).is_none());
    assert!(tray::ico_frames(b"not an icon").is_err());
    // A header that names more frames than the file holds.
    let mut short = vec![0u8, 0, 1, 0, 9, 0];
    short.extend_from_slice(&[0u8; 16]);
    assert!(tray::ico_frames(&short).is_err());
    assert_eq!(tray::png_size(b"\x89PNG\r\n\x1a\n"), None);
}

#[test]
fn the_icon_and_its_tip_change_only_when_what_they_say_changes() {
    let closed = |left_ms: u64| Shown::Closed { sessions: 5, left: Some(Duration::from_millis(left_ms)), next: NextStart::Ends };
    // Two readings 1 s apart within the same whole minute: the readings
    // differ, what the notification area shows does not.
    assert_ne!(closed(118_750), closed(117_750));
    assert_eq!(closed(118_750).look(), closed(117_750).look());
    assert_eq!(closed(118_750).look(), Look { light: Light::Red, tip: "AI Code Conductor closed. 5 sessions end in 1 min, or when it opens".to_string() });
    assert_eq!(closed(1_000).look(), closed(0).look(), "under a minute reads the same down to 0");
    // Across a minute edge the tip changes, and the light does not.
    let (before, after) = (closed(60_500).look(), closed(59_500).look());
    assert_ne!(before, after);
    assert_eq!(before.light, after.light);
    assert_eq!(after.tip, "AI Code Conductor closed. 5 sessions end in under a minute, or when it opens");
    // A session more or fewer, another state, or what the next start does, is a change.
    assert_ne!(Shown::Running { sessions: 5 }.look(), Shown::Running { sessions: 4 }.look());
    assert_ne!(Shown::Running { sessions: 5 }.look(), Shown::NotResponding { sessions: 5 }.look());
    assert_ne!(closed(90_000).look(), Shown::Closed { sessions: 5, left: Some(secs(90)), next: NextStart::Keeps }.look());
    assert_eq!(Shown::Running { sessions: 5 }.look(), Look { light: Light::Green, tip: "AI Code Conductor: 5 sessions running".to_string() });
    assert_eq!(Shown::Starting.look(), Look { light: Light::Grey, tip: Shown::Starting.tooltip() });
}

#[test]
fn the_next_start_keeps_the_sessions_only_after_an_update_by_the_mark_beside_the_store() {
    // The app's running mark (manager.ts MARKER, markReason): there while it
    // runs, removed at a normal quit, written again saying "update" when an
    // update lets go of its sessions. Only after an update does the next
    // start keep them (for their tabs); after a crash, a quit that could not
    // end them in time, or a run that ended while an update's session still
    // waited ("kept"), it ends every agent session it does not keep for a
    // tab, so the tray says opening ends them.
    assert_eq!(tray::MARK, "app-running.json");
    assert_eq!(tray::next_start_of(None), NextStart::Ends, "no mark");
    assert_eq!(tray::next_start_of(Some(br#"{"v":1,"pid":4321,"at":1765600000000}"#)), NextStart::Ends, "a crash's mark");
    assert_eq!(tray::next_start_of(Some(br#"{"v":1,"pid":4321,"at":1765600000000,"reason":"update"}"#)), NextStart::Keeps, "an update's mark");
    assert_eq!(tray::next_start_of(Some(br#"{"v":1,"pid":4321,"at":1765600000000,"reason":"kept"}"#)), NextStart::Ends, "a crash while an update's session waited");
    let unread: [&[u8]; 6] = [b"not json", b"", br#"{"reason":"Update"}"#, br#"["update"]"#, br#""update""#, br#"{"reason":["update"]}"#];
    for bad in unread {
        assert_eq!(tray::next_start_of(Some(bad)), NextStart::Ends, "{}", String::from_utf8_lossy(bad));
    }
    // Read from the store's parent folder, where the app keeps it.
    let root = std::env::temp_dir().join(format!("aicc-tray-mark-{}", std::process::id()));
    let store = root.join("store");
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&store).expect("make the store");
    assert_eq!(tray::next_start(&store), NextStart::Ends, "no mark");
    std::fs::write(root.join(tray::MARK), br#"{"v":1,"pid":1,"at":1,"reason":"update"}"#).expect("write the mark");
    assert_eq!(tray::next_start(&store), NextStart::Keeps);
    std::fs::write(root.join(tray::MARK), br#"{"v":1,"pid":1,"at":1}"#).expect("write the mark");
    assert_eq!(tray::next_start(&store), NextStart::Ends);
    // A mark too long to be the app's is not read as an update's.
    let mut long = br#"{"v":1,"pid":1,"at":1,"reason":"update","pad":""#.to_vec();
    long.extend(std::iter::repeat(b'x').take(8192));
    long.extend_from_slice(br#""}"#);
    std::fs::write(root.join(tray::MARK), &long).expect("write the mark");
    assert_eq!(tray::next_start(&store), NextStart::Ends);
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn a_tray_left_in_the_apps_job_says_so_on_its_started_line() {
    assert_eq!(tray::started_words(4321, false), "started 4321");
    assert_eq!(tray::started_words(4321, true), "started 4321 inside-job");
    assert_eq!(tray::INSIDE_JOB, "inside-job");
}
