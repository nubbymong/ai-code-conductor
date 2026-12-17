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
use aicc_helper::tray::{self, App, Ask, Decision, Hang, Light, Reading, Shown, Silence, Since, Went};
use std::time::{Duration, Instant};

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn mins(n: u64) -> Duration {
    secs(n * 60)
}

/// The app runs and answers.
fn answering(sessions: usize) -> Facts {
    Facts { app: Some(App::Running), shown: Shown::Running { sessions }, silent: false, late: false, quiet: secs(0) }
}

/// The app runs and every held session has been let go of for `SETTLE`, and
/// it has been silent for `NOTICE_AFTER`: the icon says it and the notice is due.
fn stalled(sessions: usize) -> Facts {
    Facts { app: Some(App::Running), shown: Shown::NotResponding { sessions }, silent: true, late: false, quiet: notice::NOTICE_AFTER }
}

/// The app runs and is silent, but not yet for `SETTLE`.
fn quiet(sessions: usize) -> Facts {
    Facts { app: Some(App::Running), shown: Shown::Running { sessions }, silent: true, late: false, quiet: secs(0) }
}

/// The app process is gone, by `went`, `gone_for` ago.
fn gone(went: Went, gone_for: Duration, sessions: usize, left: Option<Duration>) -> Facts {
    Facts { app: Some(App::Gone { gone_for, went }), shown: Shown::Closed { sessions, left }, silent: false, late: false, quiet: secs(0) }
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
    let says = Rules::new().look(Facts { app, shown, silent: false, late: false, quiet: secs(0) }).expect("a notice for the closure");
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
    assert_eq!(stall.look(Facts { app: None, shown: Shown::Starting, silent: false, late: false, quiet: secs(0) }), None);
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

/// The notice's own colours (2.1.3-beta.39, FRZ39): the approved light set,
/// the app's dark set, and Windows' own while high contrast is on.
#[test]
fn the_colours_follow_windows_dark_mode_light_mode_and_high_contrast() {
    use aicc_helper::notice::{scheme_of, Scheme};
    // AppsUseLightTheme 0 is dark, 1 is light, and a Windows without the
    // value (before 10 1809) is light.
    assert_eq!(scheme_of(false, Some(0)), Scheme::Dark);
    assert_eq!(scheme_of(false, Some(1)), Scheme::Light);
    assert_eq!(scheme_of(false, None), Scheme::Light);
    // High contrast is Windows' own colours, whatever else is set.
    assert_eq!(scheme_of(true, Some(0)), Scheme::HighContrast);
    assert_eq!(scheme_of(true, Some(1)), Scheme::HighContrast);
    assert_eq!(scheme_of(true, None), Scheme::HighContrast);
    assert_eq!(Scheme::Light.palette(), Some(notice::LIGHT));
    assert_eq!(Scheme::Dark.palette(), Some(notice::DARK));
    assert_eq!(Scheme::HighContrast.palette(), None, "Windows' own colours are not ours to choose");
    // Only dark has the dark title bar.
    assert!(Scheme::Dark.dark_title_bar());
    assert!(!Scheme::Light.dark_title_bar());
    assert!(!Scheme::HighContrast.dark_title_bar());
    assert_ne!(notice::LIGHT, notice::DARK);
}

#[test]
fn an_open_notice_follows_a_change_of_colours_in_either_direction() {
    use aicc_helper::notice::{scheme_of, Scheme};
    // The window reads Windows' two answers again at each WM_SETTINGCHANGE
    // and takes whatever they say then; nothing is kept from the last read.
    // Each step: (high contrast, AppsUseLightTheme), and the scheme it gives.
    let steps: [((bool, Option<u32>), Scheme); 7] = [
        ((false, Some(1)), Scheme::Light),
        ((false, Some(0)), Scheme::Dark),
        ((true, Some(0)), Scheme::HighContrast),
        ((true, Some(1)), Scheme::HighContrast),
        ((false, Some(1)), Scheme::Light),
        ((false, Some(0)), Scheme::Dark),
        ((false, Some(1)), Scheme::Light),
    ];
    let mut palettes = Vec::new();
    for ((high, light), want) in steps {
        let open = scheme_of(high, light);
        assert_eq!(open, want, "high contrast {high}, AppsUseLightTheme {light:?}");
        palettes.push(open.palette());
    }
    let (light, dark) = (Some(notice::LIGHT), Some(notice::DARK));
    assert_eq!(palettes, [light, dark, None, None, light, dark, light], "the colours change each time Windows' answers do");
}

/// The light set stays as the owner approved it (helper tray v1).
#[test]
fn the_light_set_is_the_approved_one() {
    let l = notice::LIGHT;
    let set = [l.surface, l.band, l.line, l.text, l.text2, l.primary, l.primary_text, l.button, l.button_line, l.button_bottom, l.button_text, l.muted, l.tint, l.ink];
    assert_eq!(
        set,
        [0xf3f4f7, 0xebecef, 0xd5d6d9, 0x1b1d23, 0x535760, 0x0b5cbf, 0xffffff, 0xfcfdfd, 0xe4e4e4, 0xcacaca, 0x1b1d23, 0x8a8d94, 0xfff2d9, 0x925500]
    );
    // Its texts clear 4.5:1, except the greyed Open app, which was approved
    // as it is and which WCAG leaves out (a disabled control).
    for (what, ink, ground) in l.texts() {
        let ratio = notice::contrast(ink, ground);
        if what == "Open app greyed" {
            assert!(ratio >= 3.0, "{what}: {ratio:.2}");
        } else {
            assert!(ratio >= 4.5, "{what}: {ratio:.2}");
        }
    }
}

/// 2.1.3-beta.39 (FRZ39): in Windows' dark mode the notice is dark, and every
/// text is at least 4.5:1 on the ground it is drawn on, the tile's amber glyph
/// on its disc and the pressed buttons included.
#[test]
fn every_text_of_the_dark_set_is_at_least_4_5_to_1_on_its_ground() {
    let d = notice::DARK;
    let texts = d.texts();
    assert_eq!(texts.len(), 8, "the title, the sentence, Close, Open app, the greyed one, the glyph, and the two pressed faces");
    for (what, ink, ground) in texts {
        let ratio = notice::contrast(ink, ground);
        assert!(ratio >= 4.5, "{what}: {ratio:.2}:1 is under 4.5:1");
    }
    // The ratios, as the fragment states them.
    let ratio = |what: &str| {
        let (_, ink, ground) = texts.into_iter().find(|t| t.0 == what).expect(what);
        notice::contrast(ink, ground)
    };
    assert!((ratio("the title") - 13.89).abs() < 0.01, "{}", ratio("the title"));
    assert!((ratio("the sentence") - 7.29).abs() < 0.01, "{}", ratio("the sentence"));
    assert!((ratio("Close") - 12.56).abs() < 0.01, "{}", ratio("Close"));
    assert!((ratio("Open app") - 6.68).abs() < 0.01, "{}", ratio("Open app"));
    assert!((ratio("Open app greyed") - 4.60).abs() < 0.01, "{}", ratio("Open app greyed"));
    assert!((ratio("the tile's glyph") - 5.81).abs() < 0.01, "{}", ratio("the tile's glyph"));
    // A surface that is dark: every ground is darker than its words.
    for ground in [d.surface, d.band, d.button] {
        assert!(notice::contrast(ground, 0x000000) < 2.0, "{ground:06x} is not dark");
    }
    // The measure itself: black on white is 21:1, a colour on itself 1:1.
    assert!((notice::contrast(0x000000, 0xffffff) - 21.0).abs() < 0.001);
    assert!((notice::contrast(0x1c2430, 0x1c2430) - 1.0).abs() < 0.001);
    // A pressed button is a tenth darker, channel by channel.
    assert_eq!(notice::darker(0xfcfdfd), 0xe2e3e3);
    assert_eq!(notice::darker(0x2f9bff), 0x2a8be5);
}

/// How the tray looks at an app whose window goes unanswered from the first
/// ask (`t0`), one ask each WINDOW_LOOK as its loop makes them, and a look at
/// each of `looks` (seconds after `t0`): what the icon shows and what the
/// notice says at each.
fn window_stall(looks: &[u64]) -> Vec<(Light, Option<Says>)> {
    let t0 = Instant::now();
    let (mut hang, mut rules) = (Hang::new(), Rules::new());
    let (mut next_ask, mut stalled) = (0, false);
    let mut seen = Vec::new();
    for &look in looks {
        while next_ask <= look {
            let hung = hang.look(Some(Ask::Missed), t0 + secs(next_ask));
            stalled = tray::app_stalled(hung, None, 4321);
            next_ask += tray::WINDOW_LOOK.as_secs();
        }
        let at = t0 + secs(look);
        let Decision::Show(now) = tray::with_stall(tray::decide(Some(App::Running), Reading::default(), None), stalled) else {
            panic!("the app runs");
        };
        let quiet = tray::quiet_for(None, hang.quiet(at), None);
        let says = rules.look(Facts { app: Some(App::Running), shown: now, silent: false, late: false, quiet });
        seen.push((now.light(), says));
    }
    seen
}

/// 2.1.3-beta.39 (FRZ39): the icon still says not responding at 10 s
/// (HUNG_AFTER), and the notice comes only when the app has been silent for
/// 20 s (NOTICE_AFTER). The default taken: 20 s; the other reading was 10 s,
/// as before.
#[test]
fn a_window_stall_of_eleven_seconds_shows_the_icon_and_no_notice_and_one_of_twenty_shows_both() {
    assert_eq!(tray::HUNG_AFTER, secs(10), "the icon's moment is as it was");
    assert_eq!(notice::NOTICE_AFTER, secs(20));
    let amber = Light::Amber;
    let says = Some(Says::NotResponding { sessions: 0 });
    let seen = window_stall(&[0, 5, 10, 11, 15, 19, 20, 25]);
    assert_eq!(
        seen,
        [
            (Light::Green, None), // the first miss: not hung yet
            (Light::Green, None),
            (amber, None), // 10 s: the icon
            (amber, None), // 11 s: the icon, and no window
            (amber, None),
            (amber, None),
            (amber, says), // 20 s: both
            (amber, says),
        ]
    );
    // Windows' own word shows the icon at the first ask; the window still waits.
    let t0 = Instant::now();
    let (mut hang, mut rules) = (Hang::new(), Rules::new());
    let hung = hang.look(Some(Ask::HungByWindows), t0);
    assert!(hung && tray::app_stalled(hung, None, 4321), "the icon at once");
    let facts = |at: u64| {
        let quiet = tray::quiet_for(None, hang.quiet(t0 + secs(at)), None);
        Facts { app: Some(App::Running), shown: Shown::NotResponding { sessions: 0 }, silent: false, late: false, quiet }
    };
    assert_eq!(rules.look(facts(0)), None);
    assert_eq!(rules.look(facts(11)), None);
    assert_eq!(rules.look(facts(20)), Some(Says::NotResponding { sessions: 0 }));
}

/// The held sessions' silence: the icon turns amber at SETTLE (15 s), the
/// notice at 20 s of the same silence.
#[test]
fn sessions_let_go_of_show_the_icon_at_fifteen_seconds_and_the_notice_at_twenty() {
    let t0 = Instant::now();
    let (mut silence, mut rules) = (Silence::new(), Rules::new());
    assert_eq!(silence.look(&[("a", true)], t0), None);
    let mut seen = Vec::new();
    for look in [1u64, 10, 15, 16, 19, 20, 21, 40] {
        let at = t0 + secs(look);
        let silent_for = silence.look(&[("a", false)], at);
        let Decision::Show(now) = tray::decide(Some(App::Running), Reading { sessions: 1, away: None }, silent_for) else {
            panic!("the app runs");
        };
        let quiet = tray::quiet_for(silent_for, None, None);
        let says = rules.look(Facts { app: Some(App::Running), shown: now, silent: silent_for.is_some(), late: false, quiet });
        seen.push((look, now.light(), says.is_some()));
    }
    // The silence begins at the look that first sees every session let go of (1 s).
    assert_eq!(
        seen,
        [
            (1, Light::Green, false),
            (10, Light::Green, false),
            (15, Light::Green, false), // 14 s of silence
            (16, Light::Amber, false), // 15 s: SETTLE, the icon
            (19, Light::Amber, false), // 18 s
            (20, Light::Amber, false), // 19 s
            (21, Light::Amber, true),  // 20 s: the notice
            (40, Light::Amber, true),
        ]
    );
}

/// The page's silence: the icon at the look that reads the mark, the notice
/// 20 s after that look first read it.
#[test]
fn a_page_stall_by_the_mark_shows_the_icon_at_once_and_the_notice_after_twenty_seconds() {
    let page: &[u8] = br#"{"v":1,"pid":4321,"at":1765600000000,"window":"unresponsive"}"#;
    let update: &[u8] = br#"{"v":1,"pid":4321,"at":1,"reason":"update","window":"unresponsive"}"#;
    assert!(tray::page_stalls(Some(page), 4321));
    assert!(!tray::page_stalls(Some(page), 4322), "another app's mark");
    assert!(!tray::page_stalls(Some(update), 4321), "an update's restart");
    assert!(!tray::page_stalls(None, 4321));
    let t0 = Instant::now();
    let (mut since, mut rules) = (Since::new(), Rules::new());
    let mut seen = Vec::new();
    for look in [0u64, 5, 11, 15, 19, 20, 25] {
        let at = t0 + secs(look);
        since.look(tray::page_stalls(Some(page), 4321), at);
        let stalled = tray::app_stalled(false, Some(page), 4321);
        let Decision::Show(now) = tray::with_stall(tray::decide(Some(App::Running), Reading::default(), None), stalled) else {
            panic!("the app runs");
        };
        let quiet = tray::quiet_for(None, None, since.age(at));
        seen.push((look, now.light(), rules.look(Facts { app: Some(App::Running), shown: now, silent: false, late: false, quiet }).is_some()));
    }
    assert_eq!(
        seen,
        [(0, Light::Amber, false), (5, Light::Amber, false), (11, Light::Amber, false), (15, Light::Amber, false), (19, Light::Amber, false), (20, Light::Amber, true), (25, Light::Amber, true)]
    );
    // The page answers: the count is over, and a new stall counts from itself.
    since.look(false, t0 + secs(30));
    assert_eq!(since.age(t0 + secs(31)), None);
    since.look(true, t0 + secs(40));
    assert_eq!(since.age(t0 + secs(45)), Some(secs(5)));
    // A sleep: a stall under way counts from the wake; none under way, none.
    since.restart(t0 + secs(300));
    assert_eq!(since.age(t0 + secs(310)), Some(secs(10)));
    since.reset();
    since.restart(t0 + secs(400));
    assert_eq!(since.age(t0 + secs(410)), None);
}

/// The silence is the longest of the three, and the tray looks again when
/// the notice can come.
#[test]
fn the_silence_is_the_longest_of_the_three_and_the_tray_looks_again_when_the_notice_is_due() {
    assert_eq!(tray::quiet_for(None, None, None), secs(0));
    assert_eq!(tray::quiet_for(Some(secs(3)), None, None), secs(3));
    assert_eq!(tray::quiet_for(Some(secs(3)), Some(secs(12)), Some(secs(7))), secs(12));
    assert_eq!(tray::quiet_for(None, Some(secs(2)), Some(secs(30))), secs(30));
    assert_eq!(tray::until_notice(secs(0)), Some(secs(20)));
    assert_eq!(tray::until_notice(secs(11)), Some(secs(9)));
    assert_eq!(tray::until_notice(secs(19)), Some(secs(1)));
    assert_eq!(tray::until_notice(secs(20)), None);
    assert_eq!(tray::until_notice(secs(300)), None);
    // A hang's quiet is the run of misses so far, and none once it answers.
    let t0 = Instant::now();
    let mut hang = Hang::new();
    assert_eq!(hang.quiet(t0), None);
    hang.look(Some(Ask::Missed), t0);
    assert_eq!(hang.quiet(t0 + secs(12)), Some(secs(12)));
    hang.restart(t0 + secs(100));
    assert_eq!(hang.quiet(t0 + secs(104)), Some(secs(4)), "a sleep counts it again");
    hang.look(Some(Ask::Answered), t0 + secs(105));
    assert_eq!(hang.quiet(t0 + secs(106)), None);
}

/// A stall's notice, once it is up, stays up while the stall lasts, though a
/// sleep counts the silence again; and a sleep's stall gets none, however
/// long the wait for it.
#[test]
fn a_sleep_does_not_let_the_wait_start_a_notice_it_would_not_have_given() {
    let t = Instant::now();
    let wake = t + secs(600);
    let mut rules = Rules::new();
    // The notice came up at 20 s; the sleep counts the silence again from 0;
    // the window that was up stays up.
    assert_eq!(rules.look(with_quiet(stalled(2), 20)), Some(Says::NotResponding { sessions: 2 }));
    assert!(rules.look(late(with_quiet(quiet(2), 0))).is_some(), "the same stall, counted again");
    assert!(rules.look(with_quiet(quiet(2), 3)).is_some());
    assert!(rules.look(with_quiet(stalled(2), 18)).is_some());
    // Not yet up (12 s of 20) when the PC sleeps: the wait starts again, and
    // the notice comes 20 s after the wake, not before.
    let mut early = Rules::new();
    assert_eq!(early.look(with_quiet(stalled(2), 12)), None);
    assert_eq!(early.look(late(with_quiet(quiet(2), 0))), None);
    assert_eq!(early.look(with_quiet(stalled(2), 12)), None, "12 s since the wake");
    assert_eq!(early.look(with_quiet(stalled(2), 20)), Some(Says::NotResponding { sessions: 2 }));
    // A stall first seen soon after the PC woke is the sleep's (tray::woke,
    // judged at the look that first sees it), and it stays the sleep's when
    // its 20 s are up after WOKE_QUIET.
    let at = |facts: Facts, after_wake: u64| Facts { late: tray::woke(Some(wake), wake + secs(after_wake)), ..facts };
    let mut slept = Rules::new();
    assert_eq!(slept.look(at(with_quiet(stalled(3), 10), 70)), None, "first seen 70 s after the wake: the sleep's");
    assert_eq!(slept.look(at(with_quiet(stalled(3), 20), 90)), None, "its 20 s are up past WOKE_QUIET, and still none");
    assert_eq!(slept.look(at(with_quiet(stalled(3), 60), 130)), None);
    // Once the app answers, a stall that begins well after the wake is its own.
    assert_eq!(slept.look(at(answering(3), 300)), None);
    assert_eq!(slept.look(at(with_quiet(stalled(3), 10), 310)), None, "its first 10 s");
    assert_eq!(slept.look(at(with_quiet(stalled(3), 20), 320)), Some(Says::NotResponding { sessions: 3 }));
}

/// Close hides a stall's notice for the rest of the stall, whenever it came up.
#[test]
fn close_hides_the_notice_whenever_in_the_stall_it_came() {
    let mut rules = Rules::new();
    assert_eq!(rules.look(with_quiet(stalled(2), 10)), None);
    rules.close();
    assert_eq!(rules.look(with_quiet(stalled(2), 25)), None, "closed before it came up: not shown after");
    assert_eq!(rules.look(answering(2)), None);
    assert_eq!(rules.look(with_quiet(stalled(2), 20)), Some(Says::NotResponding { sessions: 2 }), "a new stall");
}

fn with_quiet(facts: Facts, quiet: u64) -> Facts {
    Facts { quiet: secs(quiet), ..facts }
}
