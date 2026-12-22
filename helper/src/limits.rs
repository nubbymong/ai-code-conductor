//! The limits read (capability `limits`, from helper 0.5.0, 2.1.3-beta.42,
//! PARI42 PR 8; protocol section 15, "The limits read").
//!
//! Claude Code keeps the last answer to `/usage` in the `.claude.json` of its
//! sign-in folder (`cachedUsageUtilization {fetchedAtMs, accountUuid,
//! utilization.limits[]}`). It holds no secret. A connection that acked
//! `limits` may ask, `limits.read` `{t, id, file}`, and is answered with one
//! `limits.report` `{t, re, now, copy, account}`. The same object, without `t`
//! and `re`, is what the field mode prints for the name `usageLimits`
//! (`field.rs`), for a holder from before the capability.
//!
//! The file is read by the field mode's own walk (`field.rs`
//! `read_inside_home`): under the home folder, a regular file of this user's,
//! at most 5 MiB, the one looked at; here a link that leads out of the home
//! folder is not followed. Only a closed shape leaves: at most `MAX_LIMITS`
//! limits, every text at most `MAX_TEXT_BYTES` bytes with no control
//! character, percentages 0 to 100, the report at most `MAX_REPORT_BYTES`.
//! A value of another shape, a member named twice or a bound passed gives no
//! copy at all, never a part of one. Nothing else of the file is given back,
//! and nothing is written or run.

use crate::json::Value;
use crate::request::{keys_fit, request_id, Refusal, CODE_BAD_FIELD};

/// The capability that allows the read.
pub const CAP: &str = "limits";
/// The request.
pub const READ: &str = "limits.read";
/// Its answer.
pub const REPORT: &str = "limits.report";
/// The field mode's name for the same object.
pub const FIELD_KEY: &str = "usageLimits";
/// The most limits a copy holds.
pub const MAX_LIMITS: usize = 16;
/// The longest text in the report, in bytes of UTF-8.
pub const MAX_TEXT_BYTES: usize = 128;
/// The most a report may be, as compact JSON.
pub const MAX_REPORT_BYTES: usize = 8 * 1024;
/// The longest path a read takes, in bytes.
pub const MAX_PATH_BYTES: usize = 1024;

/// What one file gives: the copy and the account, each `null` when it has no
/// closed shape.
#[derive(Debug, Clone, PartialEq)]
pub struct Answer {
    pub copy: Value,
    pub account: Value,
}

impl Answer {
    /// Nothing read.
    pub fn none() -> Answer {
        Answer { copy: Value::Null, account: Value::Null }
    }
}

/// `limits.read`: its id and the path it names. Exactly `t`, `id` and `file`,
/// each once, an even id and a path of 1 to `MAX_PATH_BYTES` bytes with no
/// control character.
pub fn parse_read(v: &Value) -> Result<(u64, String), Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return Err(Refusal { code: CODE_BAD_FIELD, re: None, text: "id must be an even whole number up to 2^53 - 1".to_string(), why: None }),
    };
    let bad = |text: &str| Err(Refusal { code: CODE_BAD_FIELD, re: Some(id), text: text.to_string(), why: None });
    if !keys_fit(v, &["t", "id", "file"], &[]) {
        return bad("a field is unknown, missing or given twice");
    }
    match v.get("file").and_then(Value::as_str) {
        Some(f) if !f.is_empty() && f.len() <= MAX_PATH_BYTES && !f.chars().any(char::is_control) => Ok((id, f.to_string())),
        _ => bad("file must be a path of 1 to 1024 bytes with no control character"),
    }
}

/// The answer for the file `file` names under this user's home folder.
pub fn read(file: &str) -> Answer {
    match home() {
        Some(home) => read_under(&home, file),
        None => Answer::none(),
    }
}

/// The answer for the file `file` names under `home`.
pub fn read_under(home: &str, file: &str) -> Answer {
    match crate::field::read_inside_home(home, file) {
        Some(doc) => answer_of(&doc),
        None => Answer::none(),
    }
}

/// The home folder the field mode reads under.
fn home() -> Option<String> {
    #[cfg(unix)]
    {
        std::env::var("HOME").ok()
    }
    #[cfg(not(unix))]
    {
        std::env::var("USERPROFILE").ok()
    }
}

/// The answer a parsed `.claude.json` gives.
pub fn answer_of(doc: &Value) -> Answer {
    Answer { copy: copy_of(doc).unwrap_or(Value::Null), account: account_of(doc).unwrap_or(Value::Null) }
}

/// The member `name` of an object: `Ok(None)` when it has none, an error when
/// `v` is no object or names it twice.
fn member<'a>(v: &'a Value, name: &str) -> Result<Option<&'a Value>, ()> {
    let members = match v {
        Value::Obj(members) => members,
        _ => return Err(()),
    };
    let mut named = members.iter().filter(|(k, _)| k.as_str() == name);
    let first = named.next().map(|(_, v)| v);
    if named.next().is_some() {
        return Err(());
    }
    Ok(first)
}

/// A member that must be there.
fn needed<'a>(v: &'a Value, name: &str) -> Result<&'a Value, ()> {
    member(v, name)?.ok_or(())
}

/// A text of 1 to `MAX_TEXT_BYTES` bytes with no control character.
fn text(v: &Value) -> Result<Value, ()> {
    match v {
        Value::Str(s) if !s.is_empty() && s.len() <= MAX_TEXT_BYTES && !s.chars().any(char::is_control) => Ok(Value::Str(s.clone())),
        _ => Err(()),
    }
}

/// An optional text: `null` when the member is absent or `null`.
fn text_or_null(v: &Value, name: &str) -> Result<Value, ()> {
    match member(v, name)? {
        None | Some(Value::Null) => Ok(Value::Null),
        Some(other) => text(other),
    }
}

/// A plain number (digits and at most one point) from 0 to `max`.
fn number(v: &Value, max: f64) -> Result<Value, ()> {
    match v {
        Value::Num(n) if !n.is_empty() && n.len() <= 24 && n.bytes().all(|b| b.is_ascii_digit() || b == b'.') => match n.parse::<f64>() {
            Ok(f) if f.is_finite() && f >= 0.0 && f <= max => Ok(Value::Num(n.clone())),
            _ => Err(()),
        },
        _ => Err(()),
    }
}

/// An optional number of at least 0: `null` when the member is absent or `null`.
fn number_or_null(v: &Value, name: &str) -> Result<Value, ()> {
    match member(v, name)? {
        None | Some(Value::Null) => Ok(Value::Null),
        Some(other) => number(other, f64::MAX),
    }
}

/// One limit of the file's list, in the closed shape.
fn limit_of(item: &Value) -> Result<Value, ()> {
    let group = text(needed(item, "group")?)?;
    let percent = number(needed(item, "percent")?, 100.0)?;
    let model = match member(item, "scope")? {
        None | Some(Value::Null) => Value::Null,
        Some(scope) => match member(scope, "model")? {
            None | Some(Value::Null) => Value::Null,
            Some(model) => text_or_null(model, "display_name")?,
        },
    };
    Ok(Value::obj(vec![
        ("group", group),
        ("kind", text_or_null(item, "kind")?),
        ("percent", percent),
        ("resetsAt", text_or_null(item, "resets_at")?),
        ("severity", text_or_null(item, "severity")?),
        ("model", model),
    ]))
}

/// The most decimal places a currency's amounts are written with that the
/// extra usage may say.
const MAX_DECIMAL_PLACES: u64 = 8;

/// How many decimal places the extra usage's amounts have: `null` when the file
/// does not say.
fn places_or_null(v: &Value) -> Result<Value, ()> {
    match member(v, "decimal_places")? {
        None | Some(Value::Null) => Ok(Value::Null),
        Some(other) => other.as_u64().filter(|&n| n <= MAX_DECIMAL_PLACES).map(Value::uint).ok_or(()),
    }
}

/// The currency of the extra usage's amounts, three letters: `null` when the
/// file does not say.
fn currency_or_null(v: &Value) -> Result<Value, ()> {
    match member(v, "currency")? {
        None | Some(Value::Null) => Ok(Value::Null),
        Some(Value::Str(s)) if s.len() == 3 && s.bytes().all(|b| b.is_ascii_alphabetic()) => Ok(Value::Str(s.clone())),
        _ => Err(()),
    }
}

/// The extra usage's numbers and flags, the currency and decimal places of its
/// amounts, `null` when the file has none.
fn extra_of(utilization: &Value) -> Result<Value, ()> {
    let extra = match member(utilization, "extra_usage")? {
        None | Some(Value::Null) => return Ok(Value::Null),
        Some(extra) => extra,
    };
    let enabled = match needed(extra, "is_enabled")? {
        Value::Bool(b) => Value::Bool(*b),
        _ => return Err(()),
    };
    Ok(Value::obj(vec![
        ("is_enabled", enabled),
        ("utilization", number_or_null(extra, "utilization")?),
        ("used_credits", number_or_null(extra, "used_credits")?),
        ("monthly_limit", number_or_null(extra, "monthly_limit")?),
        ("decimal_places", places_or_null(extra)?),
        ("currency", currency_or_null(extra)?),
    ]))
}

/// The copy: `Err` for a file with no copy, or one of another shape.
fn copy_of(doc: &Value) -> Result<Value, ()> {
    let cache = needed(doc, "cachedUsageUtilization")?;
    let at = needed(cache, "fetchedAtMs")?.as_u64().filter(|&n| n <= crate::field::MAX_INTEGER).ok_or(())?;
    let uuid = text(needed(cache, "accountUuid")?)?;
    let utilization = needed(cache, "utilization")?;
    let list = needed(utilization, "limits")?.as_array().ok_or(())?;
    if list.len() > MAX_LIMITS {
        return Err(());
    }
    let limits = list.iter().map(limit_of).collect::<Result<Vec<Value>, ()>>()?;
    Ok(Value::obj(vec![("at", Value::uint(at)), ("accountUuid", uuid), ("limits", Value::Arr(limits)), ("extra", extra_of(utilization)?)]))
}

/// The folder's account: both names, or none.
fn account_of(doc: &Value) -> Result<Value, ()> {
    let account = needed(doc, "oauthAccount")?;
    let uuid = text(needed(account, "accountUuid")?)?;
    let email = text(needed(account, "emailAddress")?)?;
    Ok(Value::obj(vec![("uuid", uuid), ("email", email)]))
}

/// The report answering `re`, at the machine's `now` (milliseconds since
/// 1970). A report over `MAX_REPORT_BYTES` carries no copy.
pub fn report_message(re: u64, now: u64, answer: &Answer) -> Value {
    let build = |copy: Value| Value::obj(vec![("t", Value::str(REPORT)), ("re", Value::uint(re)), ("now", Value::uint(now)), ("copy", copy), ("account", answer.account.clone())]);
    let full = build(answer.copy.clone());
    if full.to_json().len() <= MAX_REPORT_BYTES {
        full
    } else {
        build(Value::Null)
    }
}

/// The object the field mode prints for `usageLimits`: `{now, copy, account}`.
pub fn field_object(now: u64, answer: &Answer) -> Value {
    let build = |copy: Value| Value::obj(vec![("now", Value::uint(now)), ("copy", copy), ("account", answer.account.clone())]);
    let full = build(answer.copy.clone());
    if full.to_json().len() <= MAX_REPORT_BYTES {
        full
    } else {
        build(Value::Null)
    }
}

/// The wall clock in milliseconds since 1970 (UTC), 0 when it reads before.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok().and_then(|d| u64::try_from(d.as_millis()).ok()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    const UUID: &str = "00000000-0000-4000-8000-000000000001";

    /// A made-up `.claude.json` with one limit (`limit`), no extra usage.
    fn doc_with(limit: &str) -> String {
        format!(
            r#"{{"oauthAccount":{{"accountUuid":"{UUID}","emailAddress":"a@example.com"}},"cachedUsageUtilization":{{"fetchedAtMs":1766368200000,"accountUuid":"{UUID}","utilization":{{"limits":[{limit}]}}}}}}"#
        )
    }

    fn answer(text: &str) -> Answer {
        match json::parse(text.as_bytes()) {
            Ok(v) => answer_of(&v),
            Err(_) => Answer::none(),
        }
    }

    const GOOD: &str = r#"{"group":"session","kind":"session","percent":12,"resets_at":"2026-12-22T05:00:00Z","severity":"normal","scope":null}"#;

    #[test]
    fn the_bounds_are_16_limits_128_bytes_8_kib_and_1024_bytes_of_path() {
        assert_eq!((MAX_LIMITS, MAX_TEXT_BYTES, MAX_REPORT_BYTES, MAX_PATH_BYTES), (16, 128, 8192, 1024));
    }

    #[test]
    fn only_the_closed_shape_leaves_and_no_made_up_secret() {
        let text = format!(
            r#"{{"primaryApiKey":"MADE-UP-SECRET","oauthAccount":{{"accountUuid":"{UUID}","emailAddress":"a@example.com","organizationUuid":"MADE-UP-SECRET","accessToken":"MADE-UP-SECRET"}},"cachedUsageUtilization":{{"fetchedAtMs":1766368200000,"accountUuid":"{UUID}","token":"MADE-UP-SECRET","utilization":{{"extra_usage":{{"is_enabled":true,"utilization":1,"used_credits":2,"monthly_limit":3,"decimal_places":2,"currency":"GBP","disabled_reason":"MADE-UP-SECRET"}},"limits":[{{"group":"weekly","percent":40.5,"secret":"MADE-UP-SECRET","scope":{{"model":{{"display_name":"Model Name","id":"MADE-UP-SECRET"}}}}}}]}}}}}}"#
        );
        let got = report_message(2, 5, &answer(&text)).to_json();
        assert!(!got.contains("MADE-UP-SECRET"), "{got}");
        assert_eq!(
            got,
            format!(
                concat!(
                    r#"{{"t":"limits.report","re":2,"now":5,"copy":{{"at":1766368200000,"accountUuid":"{u}","#,
                    r#""limits":[{{"group":"weekly","kind":null,"percent":40.5,"resetsAt":null,"severity":null,"model":"Model Name"}}],"#,
                    r#""extra":{{"is_enabled":true,"utilization":1,"used_credits":2,"monthly_limit":3,"decimal_places":2,"currency":"GBP"}}}},"#,
                    r#""account":{{"uuid":"{u}","email":"a@example.com"}}}}"#
                ),
                u = UUID
            )
        );
    }

    #[test]
    fn a_value_of_another_shape_gives_no_copy_never_a_part() {
        let long = "x".repeat(MAX_TEXT_BYTES + 1);
        for limit in [
            r#"{"group":"session","percent":101}"#.to_string(),
            r#"{"group":"session","percent":-1}"#.to_string(),
            r#"{"group":"session","percent":"12"}"#.to_string(),
            r#"{"group":"session","percent":1e1}"#.to_string(),
            r#"{"percent":1}"#.to_string(),
            r#"{"group":"session"}"#.to_string(),
            r#"{"group":"","percent":1}"#.to_string(),
            r#"{"group":"session","percent":1,"kind":7}"#.to_string(),
            r#"{"group":"session","percent":1,"scope":7}"#.to_string(),
            r#"{"group":"session","percent":1,"scope":{"model":{"display_name":"a\u0007b"}}}"#.to_string(),
            format!(r#"{{"group":"session","percent":1,"kind":"{long}"}}"#),
            r#"{"group":"session","percent":1,"percent":2}"#.to_string(),
            r#""x""#.to_string(),
        ] {
            let a = answer(&doc_with(&format!("{GOOD},{limit}")));
            assert_eq!(a.copy, Value::Null, "{limit}");
            assert_ne!(a.account, Value::Null, "{limit}: the account names are still read");
        }
        let many = vec![GOOD; MAX_LIMITS + 1].join(",");
        assert_eq!(answer(&doc_with(&many)).copy, Value::Null, "more than 16 limits");
        assert_ne!(answer(&doc_with(&vec![GOOD; MAX_LIMITS].join(","))).copy, Value::Null, "16 limits");
    }

    #[test]
    fn the_two_account_names_are_both_or_none() {
        let with = |o: &str| answer(&format!(r#"{{"oauthAccount":{o}}}"#)).account;
        assert_eq!(with(r#"{"accountUuid":"u"}"#), Value::Null);
        assert_eq!(with(r#"{"emailAddress":"a@example.com"}"#), Value::Null);
        assert_eq!(with(r#"{"accountUuid":"u","accountUuid":"v","emailAddress":"a@example.com"}"#), Value::Null);
        assert_eq!(with(r#"{"accountUuid":"u","emailAddress":"a\u0001"}"#), Value::Null);
        assert_ne!(with(r#"{"accountUuid":"u","emailAddress":"a@example.com"}"#), Value::Null);
    }

    #[test]
    fn a_report_over_8_kib_carries_no_copy() {
        // Sixteen limits, each text at its bound, pass 8 KiB.
        let t = "y".repeat(MAX_TEXT_BYTES);
        let limit = format!(r#"{{"group":"{t}","kind":"{t}","percent":1,"resets_at":"{t}","severity":"{t}","scope":{{"model":{{"display_name":"{t}"}}}}}}"#);
        let a = answer(&doc_with(&vec![limit.as_str(); MAX_LIMITS].join(",")));
        assert_ne!(a.copy, Value::Null, "the shape itself reads");
        let report = report_message(2, 1, &a);
        assert!(report.to_json().len() <= MAX_REPORT_BYTES);
        assert_eq!(report.get("copy"), Some(&Value::Null));
        assert_eq!(field_object(1, &a).get("copy"), Some(&Value::Null));
    }

    #[test]
    fn a_read_takes_exactly_its_three_fields() {
        let v = |s: &str| json::parse(s.as_bytes()).expect("JSON");
        assert_eq!(parse_read(&v(r#"{"t":"limits.read","id":2,"file":".claude.json"}"#)).expect("read"), (2, ".claude.json".to_string()));
        for bad in [
            r#"{"t":"limits.read","id":2}"#,
            r#"{"t":"limits.read","id":3,"file":"x"}"#,
            r#"{"t":"limits.read","id":2,"file":""}"#,
            r#"{"t":"limits.read","id":2,"file":"x","y":1}"#,
            r#"{"t":"limits.read","id":2,"file":"a\u0007"}"#,
        ] {
            assert_eq!(parse_read(&v(bad)).expect_err(bad).code, CODE_BAD_FIELD, "{bad}");
        }
    }

    /// A new, empty folder of this test (`test_folder`), 0700.
    #[cfg(unix)]
    fn folder(name: &str) -> std::path::PathBuf {
        crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-limits-{name}-{}", std::process::id())))
    }

    #[cfg(unix)]
    #[allow(unsafe_code)]
    fn mkfifo(path: &std::path::Path) {
        use std::os::unix::ffi::OsStrExt;
        let c = std::ffi::CString::new(path.as_os_str().as_bytes()).expect("a path with no NUL");
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0, "mkfifo {}", path.display());
    }

    /// Under the home folder only: a plain path, a link that stays inside, never a link that leads out, a FIFO
    /// or a file over 5 MiB.
    #[cfg(unix)]
    #[test]
    fn the_file_is_read_by_the_field_walk_under_the_home_folder_only() {
        use std::os::unix::fs::symlink;
        let home = folder("walk");
        let away = folder("away");
        let home_s = home.to_str().expect("a UTF-8 path").to_string();
        std::fs::write(home.join(".claude.json"), doc_with(GOOD)).expect("write");
        std::fs::write(away.join("elsewhere.json"), doc_with(GOOD)).expect("write");
        let copy = |file: &str| read_under(&home_s, file).copy;
        assert_ne!(copy(".claude.json"), Value::Null);
        symlink(home.join(".claude.json"), home.join("inside.json")).expect("a link inside");
        assert_ne!(copy("inside.json"), Value::Null, "a link that stays inside");
        symlink(away.join("elsewhere.json"), home.join("out.json")).expect("a link out");
        assert_eq!(copy("out.json"), Value::Null, "a link out of the home folder");
        for file in ["../x.json", "a/../.claude.json", "/etc/passwd", "missing.json"] {
            assert_eq!(copy(file), Value::Null, "{file}");
        }
        mkfifo(&home.join("pipe.json"));
        assert_eq!(copy("pipe.json"), Value::Null, "a FIFO is never opened");
        let big = format!("{}{}", doc_with(GOOD), " ".repeat(crate::field::MAX_FILE_BYTES as usize));
        std::fs::write(home.join("big.json"), big).expect("write");
        assert_eq!(copy("big.json"), Value::Null, "over 5 MiB");
        std::fs::remove_dir_all(&home).expect("clean up");
        std::fs::remove_dir_all(&away).expect("clean up");
    }
}
