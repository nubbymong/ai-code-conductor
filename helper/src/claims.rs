//! The fields that name a Codex sign-in, for the field mode (`field.rs`), from
//! 2.1.3-beta.25 (plan phase 4, Codex accounts sign in on a machine).
//!
//! Codex keeps a sign-in in `auth.json` in its home folder (`CODEX_HOME`).
//! The account it is signed in as, its plan and its expiry are claims of the
//! ID token there (`tokens.id_token`, a JSON Web Token): `email`, the plan
//! (`chatgpt_plan_type` under `https://api.openai.com/auth`) and `exp`. The
//! field mode reads each of them by one fixed key of this file's list
//! (`CLAIM_KEYS`), never by a path a caller makes up:
//!
//! - the token's middle part is decoded (base64url, as a token writes it) and
//!   read as JSON (`json.rs`), at most `MAX_TOKEN_BYTES` of token;
//! - only the one claim the key names is given back, by the field mode's own
//!   rules (a string of 1 to 1 KiB with no control character, or an integer of
//!   at most 2^53 - 1); a claim missing, of another kind, or named twice on
//!   the way gives nothing;
//! - the token itself, its other claims, and every other member of the file
//!   (the access and refresh tokens among them) are never given back. Nothing
//!   checks the token's signature: the fields are display text for the app,
//!   which compares them with nothing it trusts.

use crate::json::Value;

/// Where the ID token is in `auth.json`.
pub const ID_TOKEN_PATH: &[&str] = &["tokens", "id_token"];

/// The keys the field mode reads as claims of the ID token, each with the
/// claim's path inside the token's JSON.
pub const CLAIM_KEYS: &[(&str, &[&str])] = &[
    ("tokens.id_token.email", &["email"]),
    ("tokens.id_token.chatgpt_plan_type", &["https://api.openai.com/auth", "chatgpt_plan_type"]),
    ("tokens.id_token.exp", &["exp"]),
];

/// The longest token read: 16 KiB.
pub const MAX_TOKEN_BYTES: usize = 16 * 1024;

/// The one name that is not a claim of the token: how Codex is signed in (from
/// helper 0.5.0, PARI42 PR 8). It gives back one of two fixed words,
/// `SIGN_IN_API_KEY` or `SIGN_IN_ACCOUNT`, and nothing of a key or a token.
pub const SIGN_IN_METHOD_KEY: &str = "signIn.method";
/// The word for a sign-in with an API key.
pub const SIGN_IN_API_KEY: &str = "apiKey";
/// The word for a sign-in with an account.
pub const SIGN_IN_ACCOUNT: &str = "account";

/// True when `key` is one of `CLAIM_KEYS` or `SIGN_IN_METHOD_KEY`.
pub fn is_claim_key(key: &str) -> bool {
    key == SIGN_IN_METHOD_KEY || CLAIM_KEYS.iter().any(|(k, _)| *k == key)
}

/// A string of at least one character.
fn filled(v: Option<&Value>) -> bool {
    v.and_then(Value::as_str).is_some_and(|s| !s.is_empty())
}

/// How the `auth.json` `doc` is signed in: its `auth_mode` when Codex wrote
/// one it names; else an account when a token is there, else an API key when
/// one is set. None for a file that says neither. The word only: the key and
/// the tokens are looked at for being there and nothing else.
pub fn sign_in_method(doc: &Value) -> Option<&'static str> {
    if let Some(mode) = member(doc, &["auth_mode"]).and_then(Value::as_str) {
        match mode.to_ascii_lowercase().as_str() {
            "apikey" => return Some(SIGN_IN_API_KEY),
            "chatgpt" | "chatgptauthtokens" => return Some(SIGN_IN_ACCOUNT),
            _ => {}
        }
    }
    if filled(member(doc, &["tokens", "access_token"])) || filled(member(doc, ID_TOKEN_PATH)) {
        return Some(SIGN_IN_ACCOUNT);
    }
    filled(member(doc, &["OPENAI_API_KEY"])).then_some(SIGN_IN_API_KEY)
}

/// The member at `path` from the top of `doc`: None when one is missing,
/// named twice on the way, or not inside an object.
fn member<'a>(doc: &'a Value, path: &[&str]) -> Option<&'a Value> {
    let mut at = doc;
    for part in path {
        let members = match at {
            Value::Obj(members) => members,
            _ => return None,
        };
        let mut named = members.iter().filter(|(k, _)| k.as_str() == *part);
        let (_, v) = named.next()?;
        if named.next().is_some() {
            return None;
        }
        at = v;
    }
    Some(at)
}

/// The bytes of base64url text (`A-Z a-z 0-9 - _`, no padding needed; a
/// trailing `=` is taken). None for any other character, or a length no
/// base64 text has.
pub fn base64url(text: &str) -> Option<Vec<u8>> {
    let text = text.trim_end_matches('=');
    if text.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0u32;
    for b in text.bytes() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => return None,
        };
        acc = (acc << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

/// The JSON of the ID token's claims in `doc` (a parsed `auth.json`), or None
/// when there is no such token, it is longer than `MAX_TOKEN_BYTES`, it is not
/// three parts, or its middle part is not base64url JSON.
fn claims_of(doc: &Value) -> Option<Value> {
    let token = member(doc, ID_TOKEN_PATH)?.as_str()?;
    if token.len() > MAX_TOKEN_BYTES {
        return None;
    }
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 || parts[1].is_empty() {
        return None;
    }
    crate::json::parse(&base64url(parts[1])?).ok()
}

/// The claim `key` names (one of `CLAIM_KEYS`) from the ID token in `doc`, as
/// the field mode prints a field: a string of 1 to 1 KiB with no control
/// character, or an integer of at most `field::MAX_INTEGER`; None for a key
/// off the list or anything else.
pub fn claim_at(doc: &Value, key: &str) -> Option<Value> {
    if key == SIGN_IN_METHOD_KEY {
        return sign_in_method(doc).map(Value::str);
    }
    let (_, path) = CLAIM_KEYS.iter().find(|(k, _)| *k == key)?;
    let claims = claims_of(doc)?;
    match member(&claims, path)? {
        Value::Str(s) if !s.is_empty() && s.len() <= crate::field::MAX_VALUE_BYTES && !s.chars().any(char::is_control) => Some(Value::Str(s.clone())),
        n @ Value::Num(_) => n.as_u64().filter(|v| *v <= crate::field::MAX_INTEGER).map(Value::uint),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    /// base64url with no padding, as a token writes its parts.
    fn enc(bytes: &[u8]) -> String {
        const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        let mut out = String::new();
        for chunk in bytes.chunks(3) {
            let n = chunk.iter().enumerate().fold(0u32, |acc, (i, b)| acc | (u32::from(*b) << (16 - 8 * i)));
            for i in 0..(chunk.len() + 1) {
                out.push(A[((n >> (18 - 6 * i)) & 63) as usize] as char);
            }
        }
        out
    }

    fn token(claims: &str) -> String {
        format!("{}.{}.{}", enc(br#"{"alg":"RS256"}"#), enc(claims.as_bytes()), enc(b"signature"))
    }

    fn auth(id_token: &str) -> Value {
        json::parse(format!(r#"{{"OPENAI_API_KEY":null,"tokens":{{"id_token":"{id_token}","access_token":"ACCESS-SECRET","refresh_token":"REFRESH-SECRET","account_id":"acc"}},"last_refresh":"2026-12-01T00:00:00Z"}}"#).as_bytes()).expect("JSON")
    }

    #[test]
    fn base64url_reads_every_length_and_refuses_other_characters() {
        for text in ["", "f", "fo", "foo", "foob", "fooba", "foobar", "\u{0}\u{ff}?>"] {
            assert_eq!(base64url(&enc(text.as_bytes())), Some(text.as_bytes().to_vec()), "{text:?}");
        }
        assert_eq!(base64url("Zm9v"), Some(b"foo".to_vec()));
        assert_eq!(base64url("Zm8="), Some(b"fo".to_vec()));
        assert_eq!(base64url("Zm9v+"), None, "a base64 character that is not base64url");
        assert_eq!(base64url("Zm9v/"), None);
        assert_eq!(base64url("Zm9 v"), None);
        assert_eq!(base64url("Zm9vY"), None, "a length no base64 text has");
    }

    #[test]
    fn the_three_claims_are_read_from_the_id_token() {
        let doc = auth(&token(r#"{"email":"a@b.c","exp":1767225600,"https://api.openai.com/auth":{"chatgpt_plan_type":"plus","chatgpt_account_id":"x"},"sub":"s"}"#));
        assert_eq!(claim_at(&doc, "tokens.id_token.email"), Some(Value::str("a@b.c")));
        assert_eq!(claim_at(&doc, "tokens.id_token.chatgpt_plan_type"), Some(Value::str("plus")));
        assert_eq!(claim_at(&doc, "tokens.id_token.exp"), Some(Value::uint(1_767_225_600)));
    }

    #[test]
    fn nothing_but_the_one_claim_is_ever_given_back() {
        let id = token(r#"{"email":"a@b.c","exp":1,"sub":"s"}"#);
        let doc = auth(&id);
        for key in CLAIM_KEYS.iter().map(|(k, _)| *k) {
            if let Some(v) = claim_at(&doc, key) {
                let text = v.to_json();
                for secret in [id.as_str(), "ACCESS-SECRET", "REFRESH-SECRET", "signature", "RS256", "\"s\""] {
                    assert!(!text.contains(secret), "{key} gave back {secret}");
                }
            }
        }
        // A key off the list reads nothing, a member of the file included.
        for key in ["tokens.id_token", "tokens.access_token", "tokens.refresh_token", "tokens.id_token.sub", "tokens.id_token.https://api.openai.com/auth", "email"] {
            assert!(!is_claim_key(key), "{key}");
            assert_eq!(claim_at(&doc, key), None, "{key}");
        }
    }

    #[test]
    fn a_token_that_is_not_a_readable_one_gives_nothing() {
        let k = "tokens.id_token.email";
        let good = r#"{"email":"a@b.c"}"#;
        for doc in [
            json::parse(br#"{}"#).unwrap(),
            json::parse(br#"{"tokens":{}}"#).unwrap(),
            json::parse(br#"{"tokens":{"id_token":7}}"#).unwrap(),
            json::parse(br#"{"tokens":{"id_token":"a.b"}}"#).unwrap(),
            json::parse(br#"{"tokens":{"id_token":"a..c"}}"#).unwrap(),
            json::parse(br#"{"tokens":{"id_token":"a.!!!.c"}}"#).unwrap(),
            auth(&format!("x.{}.y", enc(b"not json"))),
            auth(&format!("x.{}.y.z", enc(good.as_bytes()))),
            auth(&format!("x.{}.y", enc(format!("{good}{}", " ".repeat(MAX_TOKEN_BYTES)).as_bytes()))),
            json::parse(format!(r#"{{"tokens":{{"id_token":"{}"}},"tokens":{{"id_token":"{}"}}}}"#, token(good), token(good)).as_bytes()).unwrap(),
        ] {
            assert_eq!(claim_at(&doc, k), None, "{doc:?}");
        }
        assert_eq!(claim_at(&auth(&token(good)), k), Some(Value::str("a@b.c")), "the same token, readable");
    }

    /// The field mode as the `accounts` exec runs it on a Codex `auth.json`:
    /// the claim keys pass its list, and its object holds the claims only.
    #[cfg(unix)]
    #[test]
    fn the_field_mode_reads_the_claims_of_a_codex_sign_in_file_and_no_token() {
        use crate::field::{key_allowed, keys_problem, read_field, read_fields};
        let keys = ["tokens.id_token.chatgpt_plan_type", "tokens.id_token.exp"];
        assert!(key_allowed("tokens.id_token.email"));
        assert_eq!(keys_problem(&keys), None);
        for off in ["tokens.id_token", "tokens.access_token", "tokens.refresh_token", "tokens.account_id", "OPENAI_API_KEY", "last_refresh"] {
            assert!(!key_allowed(off), "{off}");
        }
        // 0700 whatever the umask (`test_folder`). One made while a bind
        // beside this test has the umask at 0177 is 0600, and the write below
        // fails in it (CI's Helper job at 2.1.3-beta.26 failed there with
        // "Permission denied").
        let dir = crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-claims-{}", std::process::id())));
        let file = dir.join("auth.json");
        let id = token(r#"{"email":"a@b.c","exp":1767225600,"https://api.openai.com/auth":{"chatgpt_plan_type":"pro"}}"#);
        std::fs::write(&file, auth(&id).to_json()).expect("the file");
        let me = crate::store::euid();
        assert_eq!(read_field(&file, "tokens.id_token.email", me), Some("a@b.c".to_string()));
        let got = read_fields(&file, &keys, me).expect("an object").to_json();
        assert_eq!(got, r#"{"tokens.id_token.chatgpt_plan_type":"pro","tokens.id_token.exp":1767225600}"#);
        for secret in [id.as_str(), "ACCESS-SECRET", "REFRESH-SECRET"] {
            assert!(!got.contains(secret), "{secret}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn how_codex_is_signed_in_is_one_of_two_words_and_nothing_of_the_file() {
        let word = |text: &str| claim_at(&json::parse(text.as_bytes()).expect("JSON"), SIGN_IN_METHOD_KEY);
        assert!(is_claim_key(SIGN_IN_METHOD_KEY));
        for (text, want) in [
            (r#"{"OPENAI_API_KEY":"MADE-UP-KEY"}"#, Some("apiKey")),
            (r#"{"auth_mode":"apikey","OPENAI_API_KEY":"MADE-UP-KEY","tokens":{"access_token":"A"}}"#, Some("apiKey")),
            (r#"{"auth_mode":"chatgpt","OPENAI_API_KEY":"MADE-UP-KEY"}"#, Some("account")),
            (r#"{"OPENAI_API_KEY":null,"tokens":{"access_token":"ACCESS-SECRET"}}"#, Some("account")),
            (r#"{"OPENAI_API_KEY":"MADE-UP-KEY","tokens":{"id_token":"a.b.c"}}"#, Some("account")),
            (r#"{"auth_mode":"something-new","OPENAI_API_KEY":"MADE-UP-KEY"}"#, Some("apiKey")),
            (r#"{"OPENAI_API_KEY":"","tokens":{}}"#, None),
            (r#"{}"#, None),
            (r#"[]"#, None),
        ] {
            let got = word(text);
            assert_eq!(got, want.map(Value::str), "{text}");
            let shown = got.map(|v| v.to_json()).unwrap_or_default();
            for secret in ["MADE-UP-KEY", "ACCESS-SECRET", "a.b.c"] {
                assert!(!shown.contains(secret), "{text} gave back {secret}");
            }
        }
    }

    #[test]
    fn a_claim_follows_the_field_modes_rules() {
        let read = |claims: &str, key: &str| claim_at(&auth(&token(claims)), key);
        let email = "tokens.id_token.email";
        let exp = "tokens.id_token.exp";
        assert_eq!(read(r#"{"email":""}"#, email), None, "empty");
        assert_eq!(read(r#"{"email":"a\u0007b"}"#, email), None, "a control character");
        assert_eq!(read(&format!(r#"{{"email":"{}"}}"#, "a".repeat(1025)), email), None, "over 1 KiB");
        assert_eq!(read(r#"{"email":{}}"#, email), None, "an object");
        assert_eq!(read(r#"{"email":["a@b.c"]}"#, email), None, "an array");
        assert_eq!(read(r#"{"email":null}"#, email), None, "null");
        assert_eq!(read(r#"{"email":"a@b.c","email":"d@e.f"}"#, email), None, "named twice");
        assert_eq!(read(r#"{"exp":-1}"#, exp), None, "a sign");
        assert_eq!(read(r#"{"exp":1.5}"#, exp), None, "a point");
        assert_eq!(read(r#"{"exp":9007199254740992}"#, exp), None, "past 2^53 - 1");
        assert_eq!(read(r#"{"exp":true}"#, exp), None, "a boolean");
        assert_eq!(read(r#"{"https://api.openai.com/auth":"plus"}"#, "tokens.id_token.chatgpt_plan_type"), None, "not inside an object");
    }
}
