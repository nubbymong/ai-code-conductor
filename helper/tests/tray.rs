//! The tray icon's state machine and texts (2.1.3-beta.37, lane TRAY37;
//! `src/tray.rs`). The tray reads only what the helper knows: whether the
//! app process it was handed runs, the held agent sessions in the store, and
//! whether every held session has been let go of after one was seen attached
//! (a holder lets a silent app connection go after `serve::IDLE_TIMEOUT`).
//! From 2.1.3-beta.38 (RECP3 PR 2) the states run on the holders' own clock
//! (a tab's agent hold waits 30 minutes): amber while sessions are held and
//! the app is closed or not answering, red once the first ends within five
//! minutes, and no text says that opening the app ends them. It counts the
//! sessions the app comes back for: an agent hold on a clock of RED_WITHIN
//! or less (a run of the app's own, on the helper's two minutes) is not one.
//! A stall that begins soon after the PC wakes is the sleep's.
//! From 2.1.3-beta.38 (RECP3 PR 3) the app's own stall (its window hung, or
//! its page not answering by the running mark) shows as not responding, with
//! no held session as with some, and never while the mark says "update";
//! with `--agents` the tray's first start for a store tells once, and leaves
//! its mark in the store.
//! Everything here is pure, so it runs on every OS the Helper job runs on;
//! the tray process itself is Windows only (`tests/tray_process.rs`).

use aicc_helper::serve::{APP_LOOK_EVERY, TICK};
use aicc_helper::store::{self, Lifetime, Record, DEFAULT_AWAY_SECS};
use aicc_helper::tray::{self, App, Ask, Decision, Hang, Light, Look, Misses, Reading, Request, Shown, Silence, Start, Went};
use std::path::PathBuf;
use std::time::{Duration, Instant};

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

/// A tab's agent hold on Windows waits this long for the app (manager.ts
/// AGENT_AWAY_SECS, `--away 1800`).
const AGENT_AWAY: u64 = 1800;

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
    let closed = |sessions: usize, left: Option<Duration>| Shown::Closed { sessions, left };
    let cases: [(Shown, &str); 13] = [
        (Shown::Starting, "AI Code Conductor is starting"),
        (Shown::Running { sessions: 5 }, "AI Code Conductor: 5 sessions running"),
        (Shown::Running { sessions: 1 }, "AI Code Conductor: 1 session running"),
        (Shown::Running { sessions: 0 }, "AI Code Conductor: no sessions running"),
        (Shown::NotResponding { sessions: 5 }, "AI Code Conductor is not responding. 5 sessions still running"),
        (Shown::NotResponding { sessions: 0 }, "AI Code Conductor is not responding"),
        // The owner's words (helper tray v1): the sessions held and the
        // minutes the first of them still waits.
        (closed(5, Some(secs(27 * 60))), "AI Code Conductor closed. 5 sessions held, 27 minutes left."),
        (closed(5, Some(tray::left_after(secs(AGENT_AWAY), secs(0)))), "AI Code Conductor closed. 5 sessions held, 29 minutes left."),
        (closed(1, Some(secs(150))), "AI Code Conductor closed. 1 session held, 2 minutes left."),
        (closed(2, Some(secs(119))), "AI Code Conductor closed. 2 sessions held, 1 minute left."),
        (closed(5, Some(secs(59))), "AI Code Conductor closed. 5 sessions held, under a minute left."),
        (closed(5, Some(secs(0))), "AI Code Conductor closed. 5 sessions held, under a minute left."),
        (closed(3, None), "AI Code Conductor closed. 3 sessions held."),
    ];
    for (shown, want) in cases {
        let tip = shown.tooltip();
        assert_eq!(tip, want, "{shown:?}");
        // The notification area's tip holds 127 UTF-16 units and a NUL.
        assert!(tip.encode_utf16().count() <= 127, "{tip}");
    }
}

#[test]
fn no_text_says_that_opening_the_app_ends_the_sessions() {
    // The app's next start takes the held sessions back (2.1.3-beta.38, PR 1:
    // a start after a crash keeps each live one for its tab), so nothing the
    // tray shows may say that opening it ends them, whatever the app went by.
    let mut texts = Vec::new();
    for sessions in [0usize, 1, 2, 5] {
        for left in [None, Some(secs(0)), Some(secs(59)), Some(secs(5 * 60)), Some(secs(27 * 60)), Some(tray::left_after(secs(AGENT_AWAY), secs(0)))] {
            for shown in [Shown::Closed { sessions, left }, Shown::Running { sessions }, Shown::NotResponding { sessions }, Shown::Starting] {
                let (first, second) = shown.header();
                texts.push(shown.tooltip());
                texts.push(first);
                texts.extend(second);
            }
        }
    }
    for text in texts {
        let lower = text.to_lowercase();
        for banned in ["opening ends", "when it opens", "until it opens", "opens ends", "ends them", "ends it"] {
            assert!(!lower.contains(banned), "{text:?} says {banned:?}");
        }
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
    // The tip's words: whole minutes, rounded down, spelled out.
    assert_eq!(tray::minutes_text(secs(0)), "under a minute");
    assert_eq!(tray::minutes_text(secs(59)), "under a minute");
    assert_eq!(tray::minutes_text(secs(60)), "1 minute");
    assert_eq!(tray::minutes_text(secs(119)), "1 minute");
    assert_eq!(tray::minutes_text(secs(120)), "2 minutes");
    assert_eq!(tray::minutes_text(secs(27 * 60 + 59)), "27 minutes");
    assert_eq!(tray::sessions_text(0), "no sessions");
    assert_eq!(tray::sessions_text(1), "1 session");
    assert_eq!(tray::sessions_text(5), "5 sessions");
}

#[test]
fn the_menu_has_a_two_line_header_and_items_that_name_the_product() {
    // The owner's two lines (helper tray v1), whatever the app went by.
    let closed = Shown::Closed { sessions: 5, left: Some(secs(27 * 60)) };
    assert_eq!(closed.header(), ("AI Code Conductor closed".to_string(), Some("5 sessions held \u{b7} 27 min left".to_string())));
    let closing = Shown::Closed { sessions: 5, left: Some(secs(30)) };
    assert_eq!(closing.header().1.as_deref(), Some("5 sessions held \u{b7} under a minute left"));
    assert_eq!(Shown::Closed { sessions: 1, left: Some(secs(4 * 60)) }.header().1.as_deref(), Some("1 session held \u{b7} 4 min left"));
    assert_eq!(Shown::Closed { sessions: 2, left: None }.header().1.as_deref(), Some("2 sessions held"));
    let fresh = Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(AGENT_AWAY), secs(0))) };
    assert_eq!(fresh.header(), ("AI Code Conductor closed".to_string(), Some("5 sessions held \u{b7} 29 min left".to_string())));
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
    // Not answering reads amber.
    assert_eq!(Shown::NotResponding { sessions: 3 }.light(), Light::Amber);
    assert_eq!(Light::ALL, [Light::Grey, Light::Green, Light::Amber, Light::Red]);
    assert_eq!(tray::RED_WITHIN, secs(5 * 60));
}

#[test]
fn closed_reads_amber_until_the_first_session_ends_within_five_minutes_then_red() {
    let closed = |left: Option<Duration>| Shown::Closed { sessions: 5, left };
    // 27 minutes left reads amber, as the owner's design shows it.
    assert_eq!(closed(Some(secs(27 * 60))).light(), Light::Amber);
    assert_eq!(closed(Some(tray::left_after(secs(AGENT_AWAY), secs(0)))).light(), Light::Amber, "the moment the app went");
    assert_eq!(closed(Some(secs(5 * 60) + Duration::from_millis(1))).light(), Light::Amber);
    // Five minutes or less reads red.
    assert_eq!(closed(Some(secs(5 * 60))).light(), Light::Red);
    assert_eq!(closed(Some(secs(4 * 60 + 59))).light(), Light::Red);
    assert_eq!(closed(Some(secs(59))).light(), Light::Red);
    assert_eq!(closed(Some(secs(0))).light(), Light::Red, "past its clock, still held");
    // No session held has a clock: nothing ends by the clock, so never red.
    assert_eq!(closed(None).light(), Light::Amber);
    // The app's own two-minute hold (a plain terminal's, or an older app's)
    // is red from the start.
    assert_eq!(closed(Some(tray::left_after(secs(DEFAULT_AWAY_SECS), secs(0)))).light(), Light::Red);
    // The light turns red at a moment the tray looks anyway: the minute edge.
    let edge = tray::next_look(&closed(Some(secs(5 * 60 + 2))), None).expect("closed looks again");
    assert_eq!(edge, Duration::from_millis(2_001));
    assert_eq!(closed(Some(secs(5 * 60 + 2) - edge)).light(), Light::Red);
}

#[test]
fn the_state_follows_the_app_process_the_held_sessions_and_the_silence() {
    let five = Reading { sessions: 5, away: Some(secs(AGENT_AWAY)) };
    assert_eq!(tray::decide(None, five, None), Decision::Show(Shown::Starting), "no first reading yet");
    assert_eq!(tray::decide(Some(App::Running), five, None), Decision::Show(Shown::Running { sessions: 5 }));
    let settling = tray::SETTLE - Duration::from_millis(1);
    assert_eq!(tray::decide(Some(App::Running), five, Some(settling)), Decision::Show(Shown::Running { sessions: 5 }), "a reconnect settles first");
    assert_eq!(tray::decide(Some(App::Running), five, Some(tray::SETTLE)), Decision::Show(Shown::NotResponding { sessions: 5 }));
    assert_eq!(tray::decide(Some(App::Running), Reading::default(), None), Decision::Show(Shown::Running { sessions: 0 }), "the app runs: the tray stays");
    // The app process is gone: closed while an agent session is held,
    // whatever it went by.
    for went in [Went::Crashed, Went::Update, Went::Quit] {
        let gone = |s: u64| Some(App::Gone { gone_for: secs(s), went });
        let closed = |sessions: usize, left: Option<Duration>| Decision::Show(Shown::Closed { sessions, left });
        assert_eq!(tray::decide(gone(0), five, None), closed(5, Some(secs(AGENT_AWAY) - APP_LOOK_EVERY - TICK)), "{went:?}");
        assert_eq!(tray::decide(gone(61), five, None), closed(5, Some(Duration::from_millis(1_737_750))), "{went:?}");
        assert_eq!(tray::decide(gone(2000), five, None), closed(5, Some(secs(0))), "past the clock, still held");
        assert_eq!(tray::decide(gone(0), Reading { sessions: 3, away: None }, None), closed(3, None));
        // Silence means nothing once the app process is gone.
        assert_eq!(tray::decide(gone(0), five, Some(secs(600))), tray::decide(gone(0), five, None));
        // Gone with no agent session held: the tray ends itself.
        assert_eq!(tray::decide(gone(0), Reading::default(), None), Decision::End);
        assert_eq!(tray::decide(gone(0), Reading { sessions: 0, away: Some(secs(120)) }, None), Decision::End);
    }
}

#[test]
fn the_countdown_never_promises_more_than_the_holders_keep() {
    // A holder whose app process is gone ends its away time after the last
    // look that found the process running (serve.rs counted_away). Its clock
    // thread wakes every TICK and looks once APP_LOOK_EVERY has passed, so
    // that look is at most APP_LOOK_EVERY and one TICK before the process
    // went. The tray sees the process go at once (it waits on its handle).
    for away in [DEFAULT_AWAY_SECS, 180, AGENT_AWAY] {
        for gone_for in 0..=away + 5 {
            let left = tray::left_after(secs(away), secs(gone_for));
            assert!(left + secs(gone_for) <= secs(away) - APP_LOOK_EVERY - TICK || left.is_zero(), "away {away}, gone {gone_for}: {left:?}");
        }
    }
    assert_eq!(TICK, Duration::from_millis(250));
    assert_eq!(tray::left_after(secs(AGENT_AWAY), secs(0)), Duration::from_millis(1_798_750));
    assert_eq!(tray::left_after(secs(182), secs(0)), Duration::from_millis(180_750));
    assert_eq!(Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(182), secs(0))) }.tooltip(), "AI Code Conductor closed. 5 sessions held, 3 minutes left.");
    // One second less and the whole minutes read one fewer: never rounded up.
    assert_eq!(Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(181), secs(0))) }.tooltip(), "AI Code Conductor closed. 5 sessions held, 2 minutes left.");
    // A tab's agent hold (30 minutes) reads "29 minutes" from the first
    // moment: 1798.75 s, rounded down.
    assert_eq!(Shown::Closed { sessions: 5, left: Some(tray::left_after(secs(AGENT_AWAY), secs(0))) }.tooltip(), "AI Code Conductor closed. 5 sessions held, 29 minutes left.");
}

#[test]
fn a_reading_counts_held_agent_sessions_only_and_takes_the_shortest_clock() {
    let records = [
        record(AGENT_A, true, Lifetime::Away(AGENT_AWAY)),
        record(AGENT_B, false, Lifetime::Away(900)),
        record(PLAIN, true, Lifetime::Away(AGENT_AWAY)),
        record("list-live-01", true, Lifetime::Away(AGENT_AWAY)),
    ];
    assert_eq!(Reading::of(&records), Reading { sessions: 2, away: Some(secs(900)) });
    assert_eq!(Reading::of(&[record(AGENT_A, false, Lifetime::UntilEnded)]), Reading { sessions: 1, away: None });
    assert_eq!(Reading::of(&[record(AGENT_A, false, Lifetime::UntilEnded), record(AGENT_B, false, Lifetime::Away(AGENT_AWAY))]), Reading { sessions: 2, away: Some(secs(AGENT_AWAY)) });
    assert_eq!(Reading::of(&[]), Reading::default());
    assert_eq!(Reading::default(), Reading { sessions: 0, away: None });
    assert!(store::is_agent(AGENT_A) && store::is_agent(AGENT_B));
    for not in [PLAIN, "AG0123456789ABCDEF0123456789ABCD", "ag0123456789abcdef0123456789abc", "ag0123456789abcdef0123456789abcde", "ag0123456789abcdef0123456789abcg", "list-live-01", ""] {
        assert!(!store::is_agent(not), "{not}");
    }
}

#[test]
fn a_run_of_the_apps_own_on_the_helpers_two_minutes_is_neither_counted_nor_timed() {
    // Insights' report runs as an agent hold on the helper's default clock
    // (manager.ts spawnRun gives no --away), and the next start ends it; a
    // tab's hold waits 30 minutes. Held side by side when the app crashes,
    // the tray speaks for the tab's alone: amber, 29 minutes, one session.
    let tab = record(AGENT_A, false, Lifetime::Away(AGENT_AWAY));
    let run = record(AGENT_B, false, Lifetime::Away(DEFAULT_AWAY_SECS));
    let both = Reading::of(&[tab.clone(), run.clone()]);
    assert_eq!(both, Reading { sessions: 1, away: Some(secs(AGENT_AWAY)) });
    let crashed = Some(App::Gone { gone_for: secs(0), went: Went::Crashed });
    let shown = match tray::decide(crashed, both, None) {
        Decision::Show(shown) => shown,
        other => panic!("{other:?}"),
    };
    assert_eq!(shown.light(), Light::Amber, "a run's two minutes made the light red");
    assert_eq!(shown.tooltip(), "AI Code Conductor closed. 1 session held, 29 minutes left.");
    assert_eq!(shown.header().1.as_deref(), Some("1 session held \u{b7} 29 min left"));
    // A run alone is nothing the app comes back for: the tray ends with the app gone.
    assert_eq!(tray::decide(crashed, Reading::of(&[run]), None), Decision::End);
    // The line: a clock of RED_WITHIN or less is not counted, one past it is,
    // and a hold with no clock is. A plain terminal never is.
    assert!(!tray::counted(&record(AGENT_A, false, Lifetime::Away(DEFAULT_AWAY_SECS))));
    assert!(!tray::counted(&record(AGENT_A, false, Lifetime::Away(300))));
    assert!(tray::counted(&record(AGENT_A, false, Lifetime::Away(301))));
    assert!(tray::counted(&record(AGENT_A, false, Lifetime::UntilEnded)));
    assert!(tray::counted(&tab));
    assert!(!tray::counted(&record(PLAIN, false, Lifetime::Away(AGENT_AWAY))));
    assert_eq!(tray::RED_WITHIN, secs(300));
}

#[test]
fn a_stall_that_begins_soon_after_the_pc_wakes_is_the_sleeps() {
    // While the app runs and answers no look is due, so a sleep makes no
    // look late (tray::slept). Windows says the PC woke; the holders let the
    // app's connection go within IDLE_TIMEOUT of it, and the silence needs
    // SETTLE more to read as a stall: a stall that begins within that, and
    // CLOSED_LOOK more for the looks' own timing, is the sleep's.
    assert_eq!(tray::WOKE_QUIET, aicc_helper::serve::IDLE_TIMEOUT + tray::SETTLE + tray::CLOSED_LOOK);
    assert_eq!(tray::WOKE_QUIET, secs(80));
    let t = Instant::now();
    assert!(!tray::woke(None, t + secs(5)), "no wake heard");
    assert!(tray::woke(Some(t), t));
    assert!(tray::woke(Some(t), t + aicc_helper::serve::IDLE_TIMEOUT + tray::SETTLE));
    assert!(tray::woke(Some(t), t + secs(80) - Duration::from_millis(1)));
    assert!(!tray::woke(Some(t), t + secs(80)));
    assert!(!tray::woke(Some(t), t + secs(3600)), "long after the wake the app's own again");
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
fn a_late_look_after_a_sleep_starts_the_silence_count_again() {
    // A look that comes SLEPT or more after it was due came after the PC
    // slept (the longest wait the tray asks for is SETTLE): the silence
    // count starts again from that look, so a sleep is never read as an app
    // that stopped answering.
    assert_eq!(tray::SLEPT, secs(60));
    assert!(tray::SLEPT > tray::SETTLE && tray::SLEPT > tray::CLOSED_LOOK);
    let t = Instant::now();
    assert!(!tray::slept(None, t + secs(3600)), "no look was due");
    assert!(!tray::slept(Some(t), t), "on time");
    assert!(!tray::slept(Some(t), t + tray::SLEPT - Duration::from_millis(1)));
    assert!(tray::slept(Some(t), t + tray::SLEPT));
    assert!(!tray::slept(Some(t + secs(10)), t), "not due yet");
    let mut s = Silence::new();
    assert_eq!(s.look(&[("a", true)], t), None);
    assert_eq!(s.look(&[("a", false)], t + secs(1)), Some(secs(0)));
    // The PC slept for an hour; the look that was due at t + 15 s comes now.
    let back = t + secs(3600);
    s.restart(back);
    assert_eq!(s.look(&[("a", false)], back), Some(secs(0)), "the count starts again");
    assert_eq!(tray::decide(Some(App::Running), Reading { sessions: 1, away: None }, Some(secs(0))), Decision::Show(Shown::Running { sessions: 1 }));
    assert_eq!(s.look(&[("a", false)], back + tray::SETTLE), Some(tray::SETTLE), "still silent a whole SETTLE after the sleep");
    // A restart with no silence under way changes nothing.
    let mut quiet = Silence::new();
    quiet.restart(t);
    assert_eq!(quiet.look(&[("a", true)], t), None);
    assert_eq!(quiet.look(&[("a", false)], t + secs(1)), Some(secs(0)));
}

#[test]
fn the_tray_looks_again_only_when_a_fact_can_change_without_an_event() {
    assert_eq!(tray::CLOSED_LOOK, secs(5), "at most every 5 s while the app is gone");
    // While the app is gone: every CLOSED_LOOK, and sooner when the countdown's whole
    // minutes change before then, so the tip never reads a minute it no
    // longer has (just past the edge, by one millisecond).
    let closed = |left: Duration| Shown::Closed { sessions: 2, left: Some(left) };
    assert_eq!(tray::next_look(&closed(secs(90)), None), Some(tray::CLOSED_LOOK));
    assert_eq!(tray::next_look(&closed(secs(62)), None), Some(Duration::from_millis(2_001)));
    assert_eq!(tray::next_look(&closed(secs(60)), None), Some(Duration::from_millis(1)));
    assert_eq!(tray::next_look(&closed(Duration::from_millis(120_500)), None), Some(Duration::from_millis(501)));
    assert_eq!(tray::next_look(&closed(secs(59)), None), Some(tray::CLOSED_LOOK), "under a minute reads the same down to 0");
    assert_eq!(tray::next_look(&Shown::Closed { sessions: 2, left: None }, None), Some(tray::CLOSED_LOOK));
    for ms in (0..=200_000u64).step_by(250) {
        let left = Duration::from_millis(ms);
        let wait = tray::next_look(&closed(left), None).expect("closed looks again");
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
        Ok(Request::Start(Start { store: store.clone(), app_pid: 1234, open: Some(open.clone()), agents: false }))
    );
    assert_eq!(tray::parse(&args(&["--app-pid", "7", "--store", s.as_str()])), Ok(Request::Start(Start { store: store.clone(), app_pid: 7, open: None, agents: false })));
    // 2.1.3-beta.38: `--agents`, a flag, with a start only.
    assert_eq!(
        tray::parse(&args(&["--store", s.as_str(), "--app-pid", "7", "--agents", "--open", o.as_str()])),
        Ok(Request::Start(Start { store: store.clone(), app_pid: 7, open: Some(open.clone()), agents: true }))
    );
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
        args(&["--store", s.as_str(), "--app-pid", "1", "--agents", "--agents"]),
        args(&["--store", s.as_str(), "--end", "--agents"]),
        args(&["--store", s.as_str(), "--agents"]),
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
    let closed = |left_ms: u64| Shown::Closed { sessions: 5, left: Some(Duration::from_millis(left_ms)) };
    // Two readings 1 s apart within the same whole minute: the readings
    // differ, what the notification area shows does not.
    assert_ne!(closed(1_618_750), closed(1_617_750));
    assert_eq!(closed(1_618_750).look(), closed(1_617_750).look());
    assert_eq!(closed(1_618_750).look(), Look { light: Light::Amber, tip: "AI Code Conductor closed. 5 sessions held, 26 minutes left.".to_string() });
    assert_eq!(closed(1_000).look(), closed(0).look(), "under a minute reads the same down to 0");
    // Across a minute edge the tip changes, and the light does not.
    let (before, after) = (closed(60_500).look(), closed(59_500).look());
    assert_ne!(before, after);
    assert_eq!(before.light, after.light);
    assert_eq!(after.tip, "AI Code Conductor closed. 5 sessions held, under a minute left.");
    // At five minutes the light turns red with the tip.
    let (amber, red) = (closed(360_500).look(), closed(299_500).look());
    assert_eq!((amber.light, red.light), (Light::Amber, Light::Red));
    assert_eq!(red.tip, "AI Code Conductor closed. 5 sessions held, 4 minutes left.");
    // A session more or fewer, or another state, is a change.
    assert_ne!(Shown::Running { sessions: 5 }.look(), Shown::Running { sessions: 4 }.look());
    assert_ne!(Shown::Running { sessions: 5 }.look(), Shown::NotResponding { sessions: 5 }.look());
    assert_ne!(closed(90_000).look(), Shown::Closed { sessions: 4, left: Some(secs(90)) }.look());
    assert_eq!(Shown::Running { sessions: 5 }.look(), Look { light: Light::Green, tip: "AI Code Conductor: 5 sessions running".to_string() });
    assert_eq!(Shown::Starting.look(), Look { light: Light::Grey, tip: Shown::Starting.tooltip() });
}

#[test]
fn how_the_app_went_is_read_from_the_mark_beside_the_store() {
    // The app's running mark (manager.ts MARKER, markReason): there while it
    // runs, removed at a normal quit, written again saying "update" when an
    // update lets go of its sessions. The notice reads it (notice.rs): none
    // after a quit, and none for the first two minutes of an update's
    // restart. A crash, an end in Task Manager, a run that ended while an
    // update's session still waited ("kept"), and a mark that does not read
    // are all a crash's: the notice is never left out for one of them.
    assert_eq!(tray::MARK, "app-running.json");
    assert_eq!(tray::went_of(None), Went::Quit, "no mark: a normal quit");
    assert_eq!(tray::went_of(Some(br#"{"v":1,"pid":4321,"at":1765600000000}"#)), Went::Crashed, "a crash's mark");
    assert_eq!(tray::went_of(Some(br#"{"v":1,"pid":4321,"at":1765600000000,"reason":"update"}"#)), Went::Update, "an update's mark");
    assert_eq!(tray::went_of(Some(br#"{"v":1,"pid":4321,"at":1765600000000,"reason":"kept"}"#)), Went::Crashed, "a crash while an update's session waited");
    let unread: [&[u8]; 6] = [b"not json", b"", br#"{"reason":"Update"}"#, br#"["update"]"#, br#""update""#, br#"{"reason":["update"]}"#];
    for bad in unread {
        assert_eq!(tray::went_of(Some(bad)), Went::Crashed, "{}", String::from_utf8_lossy(bad));
    }
    // Read from the store's parent folder, where the app keeps it.
    let root = std::env::temp_dir().join(format!("aicc-tray-mark-{}", std::process::id()));
    let store = root.join("store");
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&store).expect("make the store");
    assert_eq!(tray::went(&store), Went::Quit, "no mark");
    std::fs::write(root.join(tray::MARK), br#"{"v":1,"pid":1,"at":1,"reason":"update"}"#).expect("write the mark");
    assert_eq!(tray::went(&store), Went::Update);
    std::fs::write(root.join(tray::MARK), br#"{"v":1,"pid":1,"at":1}"#).expect("write the mark");
    assert_eq!(tray::went(&store), Went::Crashed);
    // A mark too long to be the app's is not read as an update's.
    let mut long = br#"{"v":1,"pid":1,"at":1,"reason":"update","pad":""#.to_vec();
    long.extend(std::iter::repeat(b'x').take(8192));
    long.extend_from_slice(br#""}"#);
    std::fs::write(root.join(tray::MARK), &long).expect("write the mark");
    assert_eq!(tray::went(&store), Went::Crashed);
    // A mark that is there but cannot be opened as a file is not a quit's.
    std::fs::remove_file(root.join(tray::MARK)).expect("remove the mark");
    std::fs::create_dir(root.join(tray::MARK)).expect("a folder in the mark's place");
    assert_eq!(tray::went(&store), Went::Crashed);
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn a_tray_left_in_the_apps_job_says_so_on_its_started_line() {
    assert_eq!(tray::started_words(4321, false), "started 4321");
    assert_eq!(tray::started_words(4321, true), "started 4321 inside-job");
    assert_eq!(tray::INSIDE_JOB, "inside-job");
}

/// 2.1.3-beta.38 (RECP3 PR 3; SMF38): the app's window, asked every
/// WINDOW_LOOK while its process runs, is hung once an unbroken run of misses
/// spans HUNG_AFTER, 10 s (the first miss and a later one at least HUNG_AFTER
/// on, three asks in a row, so two short stalls that each outlast one ask's
/// wait do not count), or at once when Windows says so (`hang_verdict`); an
/// answer, or no window to ask, ends it; a new app process and a sleep start
/// it again.
#[test]
fn the_apps_window_is_hung_once_it_goes_unanswered_for_hung_after() {
    assert_eq!(tray::WINDOW_LOOK, secs(5));
    assert_eq!(tray::HUNG_AFTER, secs(10));
    assert!(tray::ANSWER_WAIT <= secs(1), "one ask blocks the tray's loop at most this long");
    let t0 = Instant::now();
    let mut hang = Hang::new();
    assert!(!hang.look(Some(Ask::Answered), t0));
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(5)), "one miss is not a hang");
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(10)), "two in a row, a look apart, are not either");
    assert!(hang.look(Some(Ask::Missed), t0 + secs(15)), "three in a row, HUNG_AFTER apart");
    assert!(hang.look(Some(Ask::Missed), t0 + secs(20)));
    assert!(!hang.look(Some(Ask::Answered), t0 + secs(25)), "it answered: over");
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(30)), "a new miss counts from itself");
    assert!(!hang.look(None, t0 + secs(35)), "no window to ask: not hung, and the count is over");
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(40)));
    // A new app process: what the old window did says nothing.
    hang.reset();
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(45)));
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(50)));
    // A sleep: a miss under way counts from the wake.
    hang.restart(t0 + secs(300));
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(301)));
    assert!(!hang.look(Some(Ask::Missed), t0 + secs(306)));
    assert!(hang.look(Some(Ask::Missed), t0 + secs(311)));
    // Windows' word before a sleep does not stand after it.
    let mut slept = Hang::new();
    assert!(slept.look(Some(Ask::HungByWindows), t0));
    slept.restart(t0 + secs(300));
    assert!(!slept.look(Some(Ask::Missed), t0 + secs(301)));
    // A restart with no miss under way starts nothing.
    let mut idle = Hang::new();
    idle.restart(t0);
    assert!(!idle.look(Some(Ask::Missed), t0 + secs(1)));
}

/// 2.1.3-beta.38 (SMF38): the tray calls the app's window hung only when
/// Windows itself does (`Ask::HungByWindows`: an ask under SMTO_ABORTIFHUNG
/// that came back at once, unanswered) or once unanswered asks span
/// HUNG_AFTER, 10 s. The owner: the tray should detect a freeze of the app's
/// thread and encourage the user not to end the task, and a false "not
/// responding" does the opposite. The rule is `hang_verdict`, pure; each
/// ask below is one WINDOW_LOOK after the one before.
fn verdicts(asks: &[(u64, Option<Ask>)]) -> Vec<bool> {
    let t0 = Instant::now();
    let mut since = None;
    asks.iter()
        .map(|&(at, ask)| {
            let (next, hung) = tray::hang_verdict(since, ask, t0 + secs(at));
            since = next;
            hung
        })
        .collect()
}

/// The ask's own reading (`window_answers`): Windows' word counts only for an
/// ask that came back at once, before ANSWER_WAIT, unanswered.
#[test]
fn an_ask_is_windows_word_only_when_it_came_back_at_once_unanswered() {
    let at_once = Duration::from_millis(3);
    assert_eq!(tray::ask_of(true, at_once, false), Ask::Answered);
    assert_eq!(tray::ask_of(true, at_once, true), Ask::Answered, "it answered");
    assert_eq!(tray::ask_of(false, at_once, true), Ask::HungByWindows);
    assert_eq!(tray::ask_of(false, at_once, false), Ask::Missed, "back at once with no word from Windows: a window gone, not a hang");
    assert_eq!(tray::ask_of(false, tray::ANSWER_WAIT, true), Ask::Missed, "it waited: one miss, however Windows reads it now");
    assert_eq!(tray::ask_of(false, tray::ANSWER_WAIT, false), Ask::Missed);
}

#[test]
fn two_stalls_of_about_a_second_five_seconds_apart_are_not_a_hang() {
    // Each stall outlasts one ask's wait (ANSWER_WAIT), so each is a miss;
    // nothing answers between them, and Windows counts neither as hung.
    assert_eq!(tray::WINDOW_LOOK, secs(5));
    assert_eq!(verdicts(&[(0, Some(Ask::Answered)), (5, Some(Ask::Missed)), (10, Some(Ask::Missed)), (15, Some(Ask::Answered))]), [false, false, false, false]);
}

#[test]
fn an_ask_windows_gives_up_on_at_once_is_a_hang_at_once() {
    assert_eq!(verdicts(&[(0, Some(Ask::HungByWindows))]), [true], "Windows' own word, first ask");
    assert_eq!(verdicts(&[(0, Some(Ask::Answered)), (5, Some(Ask::HungByWindows))]), [false, true], "after an answer");
    assert_eq!(verdicts(&[(0, Some(Ask::HungByWindows)), (5, Some(Ask::Missed))]), [true, true], "a run Windows called hung stays hung while it is unbroken");
}

#[test]
fn unbroken_unanswered_asks_spanning_ten_seconds_are_a_hang() {
    assert_eq!(tray::HUNG_AFTER, secs(10));
    assert_eq!(verdicts(&[(0, Some(Ask::Missed)), (5, Some(Ask::Missed)), (10, Some(Ask::Missed)), (15, Some(Ask::Missed))]), [false, false, true, true]);
}

#[test]
fn an_answer_or_no_window_to_ask_starts_the_count_again() {
    assert_eq!(
        verdicts(&[(0, Some(Ask::Missed)), (5, Some(Ask::Missed)), (9, Some(Ask::Answered)), (10, Some(Ask::Missed)), (15, Some(Ask::Missed)), (20, Some(Ask::Missed))]),
        [false, false, false, false, false, true],
        "an answer: the next run counts from its own first miss"
    );
    assert_eq!(verdicts(&[(0, Some(Ask::HungByWindows)), (5, Some(Ask::Answered)), (10, Some(Ask::Missed))]), [true, false, false], "a hang Windows called ends when the window answers");
    assert_eq!(verdicts(&[(0, Some(Ask::Missed)), (5, Some(Ask::Missed)), (8, None), (10, Some(Ask::Missed)), (15, Some(Ask::Missed))]), [false, false, false, false, false], "no window to ask");
    let t0 = Instant::now();
    let hung = Misses { since: t0, windows_said: true };
    assert_eq!(tray::hang_verdict(Some(hung), Some(Ask::Answered), t0 + secs(30)), (None, false));
    assert_eq!(tray::hang_verdict(Some(hung), None, t0 + secs(30)), (None, false));
}

/// The app says its page does not answer in its running mark
/// (`"window":"unresponsive"`, manager.ts noteWindowStall); only the mark of
/// the app process the tray watches counts, and neither signal counts while
/// the mark says "update".
#[test]
fn the_apps_own_stall_is_its_hung_window_or_its_page_by_its_own_mark_never_during_an_update() {
    let page: &[u8] = br#"{"v":1,"pid":4321,"at":1765600000000,"window":"unresponsive"}"#;
    let answering: &[u8] = br#"{"v":1,"pid":4321,"at":1765600000000}"#;
    let kept_page: &[u8] = br#"{"v":1,"pid":4321,"at":1,"reason":"kept","window":"unresponsive"}"#;
    let update_page: &[u8] = br#"{"v":1,"pid":4321,"at":1,"reason":"update","window":"unresponsive"}"#;
    let update: &[u8] = br#"{"v":1,"pid":4321,"at":1,"reason":"update"}"#;
    assert!(tray::page_stalled_of(Some(page), 4321));
    assert!(tray::page_stalled_of(Some(kept_page), 4321), "a run whose kept session waits still says its page");
    assert!(!tray::page_stalled_of(Some(page), 4322), "an earlier run's mark says nothing about this app");
    assert!(!tray::page_stalled_of(Some(answering), 4321));
    assert!(!tray::page_stalled_of(None, 4321));
    let unread: [&[u8]; 4] = [b"not json", br#"{"pid":4321,"window":"Unresponsive"}"#, br#"{"pid":"4321","window":"unresponsive"}"#, br#"{"pid":4321,"window":["unresponsive"]}"#];
    for bad in unread {
        assert!(!tray::page_stalled_of(Some(bad), 4321), "{}", String::from_utf8_lossy(bad));
    }
    assert!(tray::app_stalled(true, Some(answering), 4321), "the window hung");
    assert!(tray::app_stalled(true, None, 4321), "the window hung, no mark");
    assert!(tray::app_stalled(false, Some(page), 4321), "the page");
    assert!(!tray::app_stalled(false, Some(answering), 4321));
    assert!(!tray::app_stalled(true, Some(update), 4321), "the update rule: closing for an update");
    assert!(!tray::app_stalled(false, Some(update_page), 4321));
}

/// Either signal shows the app as not responding, with the same icon, tip and
/// notice as a silent app, held sessions or none; every other decision stands.
#[test]
fn a_stalled_app_shows_as_not_responding_with_no_new_state() {
    for sessions in [0, 1, 5] {
        let running = Decision::Show(Shown::Running { sessions });
        assert_eq!(tray::with_stall(running, true), Decision::Show(Shown::NotResponding { sessions }));
        assert_eq!(tray::with_stall(running, false), running);
        let shown = Shown::NotResponding { sessions };
        assert_eq!(shown.light(), Light::Amber);
    }
    assert_eq!(Shown::NotResponding { sessions: 0 }.tooltip(), format!("{} is not responding", tray::PRODUCT));
    for other in [Decision::End, Decision::Show(Shown::Starting), Decision::Show(Shown::Closed { sessions: 2, left: Some(secs(600)) }), Decision::Show(Shown::NotResponding { sessions: 2 })] {
        assert_eq!(tray::with_stall(other, true), other);
    }
}

/// The first notice's words, and its mark: once per Windows user and store,
/// only with `--agents`; a store folder with a space, an accent or an
/// apostrophe in its path takes the mark like any other.
#[test]
fn the_first_notice_is_told_once_per_store_with_agents_only() {
    assert_eq!(tray::FIRST_TITLE, "Sessions are kept here");
    assert_eq!(tray::first_text(), format!("If {} crashes or updates, your sessions keep running for 30 minutes. Quitting ends them.", tray::PRODUCT));
    assert_eq!(tray::TOLD, ".told");
    for text in [tray::FIRST_TITLE.to_string(), tray::first_text()] {
        assert!(!text.contains('\u{2014}'), "{text}: an em dash");
        assert!(text.encode_utf16().count() < 256, "{text}: fits the notification");
    }
    assert!(tray::FIRST_TITLE.encode_utf16().count() < 64);
    let base = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("aicc-tray-told-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    for user in ["Jo Smith", "Zo\u{eb} M\u{fc}ller", "O'Brien"] {
        let store = base.join(user).join("helper").join("store");
        std::fs::create_dir_all(&store).expect("make the store");
        let start = Start { store: store.clone(), app_pid: 7, open: None, agents: true };
        assert!(!tray::told(&store), "{user}");
        assert!(tray::first_notice_due(&start), "{user}: never told");
        assert!(!tray::first_notice_due(&Start { agents: false, ..start.clone() }), "{user}: no --agents, no notice");
        tray::mark_told(&store).expect("leave the mark");
        assert!(store.join(tray::TOLD).is_file(), "{user}: the mark is a plain file in the store");
        assert!(tray::told(&store));
        assert!(!tray::first_notice_due(&start), "{user}: told once");
        // Leaving it again changes nothing.
        tray::mark_told(&store).expect("leave the mark again");
        assert!(!tray::first_notice_due(&start));
        // Another store of the same user is its own.
        let other = base.join(user).join("dev").join("store");
        std::fs::create_dir_all(&other).expect("make the other store");
        assert!(tray::first_notice_due(&Start { store: other, ..start.clone() }), "{user}: another store");
    }
    let _ = std::fs::remove_dir_all(&base);
}

/// The mark is read once for both the window look and how the app went.
#[test]
fn the_running_mark_is_read_whole_or_not_at_all() {
    let root = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("aicc-tray-read-mark-{}", std::process::id()));
    let store = root.join("store");
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&store).expect("make the store");
    assert_eq!(tray::read_mark(&store), Ok(None));
    std::fs::write(root.join(tray::MARK), br#"{"v":1,"pid":9,"at":1,"window":"unresponsive"}"#).expect("write the mark");
    let mark = tray::read_mark(&store).expect("read").expect("there");
    assert!(tray::page_stalled_of(Some(&mark), 9));
    assert_eq!(tray::went_of(Some(&mark)), Went::Crashed);
    let _ = std::fs::remove_dir_all(&root);
}
