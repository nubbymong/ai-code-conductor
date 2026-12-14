//! The notice's rules, words and geometry (2.1.3-beta.38, RECP3 PR 2;
//! `src/notice.rs`), as the owner approved them (helper tray v1): one
//! Windows 11 window, owned by the tray process, that says once when the app
//! closes with agent sessions held and once when it stops answering, updated
//! in place, gone by itself when the app is back or nothing is held, and
//! hidden by Close until the next closure or stall. None after a clean quit,
//! none during an update's own restart unless the app is still gone two
//! minutes later, and none for a sleep, a stall that begins soon after the
//! PC wakes included. It speaks for the sessions the app comes back for (a
//! run of the app's own is not one), sets its words only when they change,
//! and shows the key alone in its title bar. Everything here is pure, so it
//! runs on every OS the Helper job runs on; the window itself is Windows only
//! (`tests/notice_window.rs`).

use aicc_helper::notice::{self, Facts, Rect, Rules, Says, Words};
use aicc_helper::store::{Lifetime, Record, DEFAULT_AWAY_SECS};
use aicc_helper::tray::{self, App, Decision, Light, Reading, Shown, Went};
use std::time::{Duration, Instant};

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn mins(n: u64) -> Duration {
    secs(n * 60)
}

/// The app runs and answers.
fn answering(sessions: usize) -> Facts {
    Facts { app: Some(App::Running), shown: Shown::Running { sessions }, silent: false, late: false }
}

/// The app runs and every held session has been let go of for `SETTLE`.
fn stalled(sessions: usize) -> Facts {
    Facts { app: Some(App::Running), shown: Shown::NotResponding { sessions }, silent: true, late: false }
}

/// The app runs and is silent, but not yet for `SETTLE`.
fn quiet(sessions: usize) -> Facts {
    Facts { app: Some(App::Running), shown: Shown::Running { sessions }, silent: true, late: false }
}

/// The app process is gone, by `went`, `gone_for` ago.
fn gone(went: Went, gone_for: Duration, sessions: usize, left: Option<Duration>) -> Facts {
    Facts { app: Some(App::Gone { gone_for, went }), shown: Shown::Closed { sessions, left }, silent: false, late: false }
}

fn crashed(gone_for: Duration, sessions: usize, left: Duration) -> Facts {
    gone(Went::Crashed, gone_for, sessions, Some(left))
}

fn late(mut facts: Facts) -> Facts {
    facts.late = true;
    facts
}

/// What the window shows after each look, in turn.
fn shows(rules: &mut Rules, looks: &[Facts]) -> Vec<Option<Says>> {
    looks.iter().map(|f| rules.look(*f)).collect()
}

/// The notices in what was shown: each time the window comes up after it
/// was not up.
fn notices(shown: &[Option<Says>]) -> usize {
    let mut up = false;
    let mut count = 0;
    for s in shown {
        if s.is_some() && !up {
            count += 1;
        }
        up = s.is_some();
    }
    count
}

#[test]
fn one_notice_when_a_closure_begins_updated_in_place() {
    let mut rules = Rules::new();
    let shown = shows(
        &mut rules,
        &[answering(5), crashed(secs(0), 5, mins(27) + secs(30)), crashed(secs(5), 5, mins(27) + secs(25)), crashed(secs(31), 5, mins(26) + secs(59)), crashed(secs(40), 4, mins(26) + secs(50))],
    );
    assert_eq!(shown[0], None, "the app runs and answers");
    assert_eq!(shown[1], Some(Says::Closed { sessions: 5, left: Some(mins(27) + secs(30)) }));
    assert_eq!(notices(&shown), 1, "{shown:?}");
    // Text and minutes update in place: the same window, new words.
    let words: Vec<String> = shown.iter().flatten().map(Says::sentence).collect();
    assert_eq!(
        words,
        [
            "5 sessions are still running. They wait 27 minutes for the app, then end.",
            "5 sessions are still running. They wait 27 minutes for the app, then end.",
            "5 sessions are still running. They wait 26 minutes for the app, then end.",
            "4 sessions are still running. They wait 26 minutes for the app, then end.",
        ]
    );
}

#[test]
fn one_notice_a_stall_and_none_again_until_the_app_answers_and_goes_silent_again() {
    let mut rules = Rules::new();
    let first = shows(&mut rules, &[answering(5), quiet(5), stalled(5), stalled(5), stalled(5)]);
    assert_eq!(first[1], None, "silent, but not yet for SETTLE");
    assert_eq!(first[2], Some(Says::NotResponding { sessions: 5 }));
    assert_eq!(notices(&first), 1, "{first:?}");
    // Close: hidden for the rest of this stall, however long it lasts.
    rules.close();
    let closed = shows(&mut rules, &[stalled(5), stalled(5), stalled(4)]);
    assert_eq!(notices(&closed), 0, "{closed:?}");
    // The app answers: the stall is over, and nothing is shown.
    assert_eq!(rules.look(answering(4)), None);
    // It goes silent again: a new stall, a new notice.
    let again = shows(&mut rules, &[quiet(4), stalled(4)]);
    assert_eq!(again, [None, Some(Says::NotResponding { sessions: 4 })]);
}

#[test]
fn a_stall_that_was_not_closed_stays_one_notice() {
    let mut rules = Rules::new();
    let shown = shows(&mut rules, &[stalled(2), stalled(2), stalled(3), stalled(3)]);
    assert_eq!(notices(&shown), 1, "{shown:?}");
    assert_eq!(shown[3], Some(Says::NotResponding { sessions: 3 }), "the count updates in place");
}

#[test]
fn a_late_look_after_a_sleep_gives_no_notice() {
    // The tray starts the silence count again at a late look (tray.rs
    // Silence::restart), so the look after a sleep reads a silent app that
    // is not yet a stall: no notice.
    let mut rules = Rules::new();
    let shown = shows(&mut rules, &[answering(3), quiet(3), late(quiet(3))]);
    assert_eq!(notices(&shown), 0, "{shown:?}");
    // A stall first seen at a late look is a sleep's, not the app's: it
    // gives no notice, for as long as it lasts.
    let mut slept = Rules::new();
    let shown = shows(&mut slept, &[answering(3), late(stalled(3)), stalled(3), stalled(3)]);
    assert_eq!(notices(&shown), 0, "{shown:?}");
    // Once the app answers, a stall after that is the app's own again.
    assert_eq!(shows(&mut slept, &[answering(3), quiet(3), stalled(3)]), [None, None, Some(Says::NotResponding { sessions: 3 })]);
}

#[test]
fn a_stall_that_begins_soon_after_the_pc_wakes_gives_no_notice() {
    // The app answered before the sleep, so no look was due and none comes
    // late (tray::slept). The tray hears Windows say the PC woke at `wake`;
    // the holders let the app's connection go after their idle time, and
    // the app is slow to come back: the stall that begins then is the
    // sleep's (tray::woke), for as long as it lasts.
    let t = Instant::now();
    let wake = t + secs(600);
    let at = |facts: Facts, after_wake: u64| Facts { late: tray::woke(Some(wake), wake + secs(after_wake)), ..facts };
    let mut rules = Rules::new();
    let shown = vec![rules.look(answering(3)), rules.look(at(quiet(3), 60)), rules.look(at(stalled(3), 75)), rules.look(at(stalled(3), 200))];
    assert_eq!(notices(&shown), 0, "{shown:?}");
    // Once the app answers, a stall well after the wake is the app's own.
    assert_eq!(rules.look(at(answering(3), 300)), None);
    assert_eq!(rules.look(at(quiet(3), 310)), None);
    assert_eq!(rules.look(at(stalled(3), 325)), Some(Says::NotResponding { sessions: 3 }));
    // Without the wake the same looks give the notice.
    let mut awake = Rules::new();
    assert_eq!(shows(&mut awake, &[answering(3), quiet(3), stalled(3)])[2], Some(Says::NotResponding { sessions: 3 }));
    // A closure soon after a wake is still a notice: the app is gone.
    let mut gone_after = Rules::new();
    assert!(gone_after.look(at(crashed(secs(0), 3, mins(29)), 10)).is_some());
}

#[test]
fn a_run_held_beside_the_tab_sessions_does_not_change_what_the_notice_says() {
    // Insights' report, held on the helper's two minutes (manager.ts
    // spawnRun), beside a tab's session on its 30 minutes, when the app
    // crashes: the notice speaks for the tab's alone.
    let rec = |session: &str, away: u64| Record {
        session: session.to_string(),
        label: "Terminal 1".to_string(),
        pid: std::process::id(),
        endpoint: String::new(),
        nonce: "0123456789abcdef0123456789abcdef".to_string(),
        helper: "0.4.0".to_string(),
        started: 0,
        lifetime: Lifetime::Away(away),
        attached: false,
        child: "running".to_string(),
        code: None,
    };
    let reading = Reading::of(&[rec("ag0123456789abcdef0123456789abcd", 1800), rec("agfedcba9876543210fedcba98765432", DEFAULT_AWAY_SECS)]);
    let app = Some(App::Gone { gone_for: secs(0), went: Went::Crashed });
    let shown = match tray::decide(app, reading, None) {
        Decision::Show(shown) => shown,
        other => panic!("{other:?}"),
    };
    let says = Rules::new().look(Facts { app, shown, silent: false, late: false }).expect("a notice for the closure");
    assert_eq!(says.sentence(), "1 session is still running. It waits 29 minutes for the app, then ends.");
}

#[test]
fn the_window_changes_its_words_only_when_what_it_shows_changes() {
    let closed = |left: Duration| Says::Closed { sessions: 5, left: Some(left) };
    // Two looks in the same minute: the time left differs, the words do not,
    // so the window sets nothing again.
    assert_ne!(closed(mins(27) + secs(10)), closed(mins(27) + secs(5)));
    assert_eq!(closed(mins(27) + secs(10)).words(), closed(mins(27) + secs(5)).words());
    assert_eq!(
        closed(mins(27) + secs(10)).words(),
        Words { title: "AI Code Conductor closed".to_string(), sentence: "5 sessions are still running. They wait 27 minutes for the app, then end.".to_string(), opens: true }
    );
    // The whole minutes, the count or the form changed: new words.
    assert_ne!(closed(mins(27)).words(), closed(mins(27) - secs(1)).words());
    assert_ne!(closed(mins(27)).words(), Says::Closed { sessions: 4, left: Some(mins(27)) }.words());
    let stall = Says::NotResponding { sessions: 5 }.words();
    assert_ne!(closed(mins(27)).words(), stall);
    assert!(!stall.opens);
    assert_eq!(Says::NotResponding { sessions: 5 }.words(), stall, "a stall's words do not change while it lasts");
}

#[test]
fn the_title_bar_shows_the_key_alone_at_every_size() {
    let frames = tray::ico_frames(notice::KEY_ICON).expect("key.ico reads");
    assert_eq!(frames.iter().map(|f| f.size).collect::<Vec<_>>(), tray::SIZES.to_vec());
    for f in &frames {
        assert_eq!(tray::png_size(f.png), Some((f.size, f.size)), "{} px", f.size);
    }
    // Not one of the lights: the approved notice shows the key with no state.
    for light in Light::ALL {
        assert_ne!(notice::KEY_ICON, light.icon(), "{light:?}");
    }
}

#[test]
fn a_sleep_in_the_middle_of_a_stall_is_the_same_stall() {
    // The notice was up before the sleep; the look after it restarts the
    // silence count, so the app reads silent but not yet stalled: still the
    // same stall, not a new one, so no second notice.
    let mut rules = Rules::new();
    let shown = shows(&mut rules, &[stalled(2), late(quiet(2)), quiet(2), stalled(2)]);
    assert_eq!(notices(&shown), 1, "{shown:?}");
    // Closed before the sleep: still hidden after it.
    let mut closed = Rules::new();
    assert!(closed.look(stalled(2)).is_some());
    closed.close();
    let shown = shows(&mut closed, &[late(quiet(2)), quiet(2), stalled(2)]);
    assert_eq!(notices(&shown), 0, "{shown:?}");
}

#[test]
fn none_during_an_updates_restart_until_two_minutes_have_passed() {
    assert_eq!(notice::UPDATE_QUIET, secs(120));
    let update = |s: u64| gone(Went::Update, secs(s), 5, Some(mins(29) - secs(s)));
    let mut rules = Rules::new();
    let quiet_part = shows(&mut rules, &[answering(5), update(0), update(5), update(60), update(119)]);
    assert_eq!(notices(&quiet_part), 0, "{quiet_part:?}");
    // Still gone two minutes later: the notice.
    assert_eq!(rules.look(update(120)), Some(Says::Closed { sessions: 5, left: Some(mins(27)) }));
    // The new version came up in time: no notice at all.
    let mut in_time = Rules::new();
    let shown = shows(&mut in_time, &[answering(5), update(0), update(30), update(90), answering(5)]);
    assert_eq!(notices(&shown), 0, "{shown:?}");
}

#[test]
fn none_after_a_clean_quit() {
    let mut rules = Rules::new();
    let shown = shows(&mut rules, &[answering(2), gone(Went::Quit, secs(0), 2, Some(mins(29))), gone(Went::Quit, secs(200), 2, Some(mins(26))), gone(Went::Quit, mins(25), 2, Some(mins(4)))]);
    assert_eq!(notices(&shown), 0, "{shown:?}");
}

#[test]
fn no_closure_notice_with_no_session_held() {
    let mut rules = Rules::new();
    let shown = shows(&mut rules, &[answering(0), quiet(0), gone(Went::Crashed, secs(0), 0, None), gone(Went::Crashed, secs(5), 0, Some(mins(10)))]);
    assert_eq!(notices(&shown), 0, "{shown:?}");
}

/// 2.1.3-beta.38 (RECP3 PR 3): the app's own stall (its window hung, or its
/// page not answering: `tray::app_stalled`) needs no held session, so the
/// stall form shows with none held, in its own words; one held session ending
/// during a stall leaves the notice up, saying so.
#[test]
fn a_stall_shows_with_no_session_held_too() {
    let mut rules = Rules::new();
    assert_eq!(rules.look(stalled(0)), Some(Says::NotResponding { sessions: 0 }));
    let mut emptied = Rules::new();
    assert_eq!(emptied.look(stalled(1)), Some(Says::NotResponding { sessions: 1 }));
    assert_eq!(emptied.look(stalled(0)), Some(Says::NotResponding { sessions: 0 }), "the same stall, nothing held now: still up");
    // It goes once the app answers, as before.
    assert_eq!(emptied.look(answering(0)), None);
}

#[test]
fn it_goes_by_itself_when_the_app_is_back() {
    let mut rules = Rules::new();
    assert!(rules.look(crashed(secs(0), 2, mins(29))).is_some());
    assert_eq!(rules.look(answering(2)), None, "the next start took them back");
    let mut stall = Rules::new();
    assert!(stall.look(stalled(2)).is_some());
    assert_eq!(stall.look(answering(2)), None);
    // Before the first reading (a new app process handed over), nothing.
    assert_eq!(stall.look(Facts { app: None, shown: Shown::Starting, silent: false, late: false }), None);
}

#[test]
fn close_hides_it_until_the_next_closure_or_stall() {
    let mut rules = Rules::new();
    assert!(rules.look(crashed(secs(0), 3, mins(29))).is_some());
    rules.close();
    let shown = shows(&mut rules, &[crashed(secs(5), 3, mins(28)), crashed(mins(20), 2, mins(9)), crashed(mins(26), 2, mins(3))]);
    assert_eq!(notices(&shown), 0, "closed for the rest of this closure: {shown:?}");
    // The app comes back, then closes again: a new closure, a new notice.
    assert_eq!(rules.look(answering(2)), None);
    assert_eq!(rules.look(crashed(secs(0), 2, mins(29))), Some(Says::Closed { sessions: 2, left: Some(mins(29)) }));
    // A stall closed, then the app ends: the closure is a notice of its own.
    let mut froze = Rules::new();
    assert!(froze.look(stalled(2)).is_some());
    froze.close();
    assert_eq!(froze.look(stalled(2)), None);
    assert_eq!(froze.look(crashed(secs(0), 2, mins(29))), Some(Says::Closed { sessions: 2, left: Some(mins(29)) }));
}

#[test]
fn a_crash_after_an_update_mark_counts_from_the_close() {
    // An update that did not come back is a closure like any other once the
    // two minutes are past, and Close then hides it.
    let mut rules = Rules::new();
    assert_eq!(rules.look(gone(Went::Update, secs(10), 1, Some(mins(29)))), None);
    assert!(rules.look(gone(Went::Update, secs(125), 1, Some(mins(27)))).is_some());
    rules.close();
    assert_eq!(rules.look(gone(Went::Update, secs(130), 1, Some(mins(27)))), None);
}

#[test]
fn the_words_are_the_approved_ones() {
    let closed = Says::Closed { sessions: 5, left: Some(mins(27) + secs(40)) };
    assert_eq!(closed.title(), "AI Code Conductor closed");
    assert_eq!(closed.sentence(), "5 sessions are still running. They wait 27 minutes for the app, then end.");
    assert!(closed.opens(), "Open app and Close");
    assert_eq!(Says::Closed { sessions: 1, left: Some(secs(90)) }.sentence(), "1 session is still running. It waits 1 minute for the app, then ends.");
    assert_eq!(Says::Closed { sessions: 2, left: Some(secs(30)) }.sentence(), "2 sessions are still running. They wait under a minute for the app, then end.");
    assert_eq!(Says::Closed { sessions: 2, left: None }.sentence(), "2 sessions are still running. They wait for the app.");
    assert_eq!(Says::Closed { sessions: 1, left: None }.sentence(), "1 session is still running. It waits for the app.");
    // The stall form (2.1.3-beta.38, RECP3 PR 3): the same window, its own
    // title and sentence, Close only; with none held, the ask alone.
    let stall = Says::NotResponding { sessions: 5 };
    assert_eq!(stall.title(), "AI Code Conductor is not responding");
    assert_eq!(stall.sentence(), "Your 5 sessions are safe. Give it a minute before ending it.");
    assert!(!stall.opens(), "Close only");
    assert_eq!(Says::NotResponding { sessions: 1 }.sentence(), "Your 1 session is safe. Give it a minute before ending it.");
    assert_eq!(Says::NotResponding { sessions: 0 }.sentence(), "Give it a minute before ending it.");
    assert_eq!(Says::NotResponding { sessions: 0 }.title(), "AI Code Conductor is not responding");
    assert!(!Says::NotResponding { sessions: 0 }.opens(), "Close only");
    // The words the stall form said before are gone.
    for n in [0, 1, 5] {
        let text = Says::NotResponding { sessions: n }.sentence();
        assert!(!text.contains("End only") && !text.contains("still running"), "{text}");
    }
    assert_eq!(notice::OPEN_BUTTON, "Open app");
    assert_eq!(notice::CLOSE_BUTTON, "Close");
    assert_eq!(notice::CLASS, "aicc-helper notice");
    for says in [closed, stall, Says::NotResponding { sessions: 0 }, Says::Closed { sessions: 1, left: None }] {
        for text in [says.title(), says.sentence()] {
            assert!(!text.contains('\u{2014}'), "{text}: an em dash");
            assert!(!text.to_lowercase().contains("opening"), "{text}");
        }
    }
}

#[test]
fn the_window_is_446_by_186_with_16_and_12_pixel_padding_at_100_percent() {
    let l = notice::layout(96);
    assert_eq!((l.width, l.height), (446, 186));
    assert_eq!((notice::CLIENT_WIDTH, notice::CLIENT_HEIGHT, notice::PAD_X, notice::PAD_Y), (446, 186, 16, 12));
    // The status tile: 36 px, 5 px in from the padding, at the top.
    assert_eq!(l.tile, Rect { left: 21, top: 12, right: 57, bottom: 48 });
    // The title and the sentence, 15 px after the tile, to the padding.
    assert_eq!(l.title, Rect { left: 72, top: 12, right: 430, bottom: 34 });
    assert_eq!(l.text, Rect { left: 72, top: 39, right: 430, bottom: 110 });
    // The band of buttons: 64 px at the bottom, a line at its top; Close at
    // the right, Open app 8 px before it, each 122 by 34.
    assert_eq!(l.band_top, 122);
    assert_eq!(l.close, Rect { left: 308, top: 137, right: 430, bottom: 171 });
    assert_eq!(l.open, Rect { left: 178, top: 137, right: 300, bottom: 171 });
    assert_eq!((l.close.width(), l.close.height()), (notice::BUTTON_WIDTH, notice::BUTTON_HEIGHT));
    assert!(notice::BUTTON_WIDTH >= 122 && notice::BUTTON_HEIGHT >= 34);
    assert_eq!((l.title_px, l.text_px, l.button_px), (17, 15, 14));
}

#[test]
fn every_size_scales_with_the_monitor() {
    let l = notice::layout(144);
    assert_eq!((l.width, l.height), (669, 279));
    // Each length scaled from its 96-dpi value, the buttons set from the
    // right and bottom edges: Close 16 px in, 15 px up, 122 by 34 scaled.
    assert_eq!(l.close, Rect { left: 462, top: 205, right: 645, bottom: 256 });
    assert_eq!(l.tile.width(), 54);
    assert_eq!((l.title_px, l.text_px, l.button_px), (26, 23, 21));
    for dpi in [96u32, 120, 144, 168, 192, 240, 288] {
        let l = notice::layout(dpi);
        let s = |v: i32| notice::scaled(v, dpi);
        assert_eq!((l.width, l.height), (s(446), s(186)), "{dpi}");
        assert_eq!(l.tile.left, s(16) + s(5), "{dpi}");
        assert_eq!((l.close.width(), l.close.height()), (s(122), s(34)), "{dpi}");
        assert_eq!(l.close.right, l.width - s(16), "{dpi}: 16 px to the right");
        assert_eq!(l.close.bottom, l.height - s(15), "{dpi}");
        assert!(l.close.width() * 96 >= 122 * dpi as i32 - 96 && l.open.width() * 96 >= 122 * dpi as i32 - 96, "{dpi}: buttons at least 122 px");
        assert!(l.close.height() * 96 >= 34 * dpi as i32 - 96, "{dpi}: buttons at least 34 px");
        assert!(l.open.right < l.close.left && l.title.right <= l.width - s(16), "{dpi}");
        assert!(l.text.bottom <= l.band_top - s(12), "{dpi}: 12 px under the sentence");
    }
    assert_eq!(notice::scaled(446, 120), 558);
    assert_eq!(notice::scaled(137, 144), 206, "rounded half up");
}

#[test]
fn it_sits_at_the_lower_right_of_the_work_area() {
    // A 1920 by 1080 display with the taskbar at the bottom (40 px).
    let work = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };
    assert_eq!(notice::place(work, (462, 223), 96), (1920 - 16 - 462, 1040 - 16 - 223));
    // The taskbar at the top, a display to the left of the primary.
    assert_eq!(notice::place(Rect { left: 0, top: 48, right: 1920, bottom: 1080 }, (462, 223), 96).1, 1080 - 16 - 223);
    assert_eq!(notice::place(Rect { left: -1920, top: 0, right: 0, bottom: 1040 }, (462, 223), 96).0, -16 - 462);
    // At 150% the margin scales too.
    assert_eq!(notice::place(Rect { left: 0, top: 0, right: 2880, bottom: 1560 }, (700, 330), 144), (2880 - 24 - 700, 1560 - 24 - 330));
    // A work area smaller than the window: its left and top edges stay on it.
    assert_eq!(notice::place(Rect { left: 10, top: 20, right: 400, bottom: 200 }, (462, 223), 96), (10, 20));
}
