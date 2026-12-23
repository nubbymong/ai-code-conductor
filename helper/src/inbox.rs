//! The session's canvas decisions (capability `inbox`, from 2.1.3-beta.31;
//! plan section 3.4, steps L13.2 and L13.3). The holder keeps
//! each decision the app gives it, one line under one key, until the agent
//! has it: the hook mode hands the waiting lines to the main agent in its
//! reply to a `Stop` or a prompt (step L13.3), and the app takes back what it
//! delivers itself. A decision is in one place at a time (plan D6): with the
//! holder from the app's put until the app takes it back, and only the place
//! that has it delivers it.
//!
//! The store lives in the holder's memory and ends with it. It holds at most
//! `ITEMS_MAX` items, each a key (`is_key`), a line of 1 to `LINE_MAX`
//! characters with no control character, a state and an offer count:
//! - `held`: it waits;
//! - `offered`: a hook reply that carries it is open, on one connection;
//! - `handed`: that hook mode said it printed it. Kept until the app takes it
//!   or the session ends, so a put after an attach cannot make it held again.
//!
//! The app's frames (`AppFrame`, from the connection attached to the terminal
//! that acked `inbox` beside `local`, in a session whose launch asked for the
//! inbox): `inbox.put` `{id, key, line}` (a key the store has, in any state, is
//! left as it is) and `inbox.list` `{id}`, each answered `inbox.state` with the
//! whole list, no lines; `inbox.take` `{id, keys}`, answered `inbox.took`
//! with what each key was (a held or a handed item goes, an offered one
//! stays). The serve loop reads them, and holds the store's lock last of all
//! its locks and never while it writes (`serve.rs`).
//!
//! The hand-over (step L13.3). The holder offers `inbox` last in its hello,
//! and the hook mode acks it beside `hooks`. For the main agent's `Stop` or
//! `UserPromptSubmit` (`is_main_turn_end`: one of those kinds, its payload
//! naming no `agent_id`) from such a connection, in a session that asked for
//! the inbox, the holder's `hook.taken` carries `offer`: every held item
//! offered fewer than `OFFERS_MAX` times, each now offered on that
//! connection. The hook mode prints them for Claude Code (`hook_output`) and
//! says so (`inbox.printed`, `printed_message`); each item named is then
//! handed. A connection that ends without that word puts what is still
//! offered on it back to held, its offer counted. After either change the
//! hook pump writes `inbox.state`, with no `re`, to the attached connection
//! that acked `inbox`.

use crate::json::Value;
use crate::request::{keys_fit, request_id, Refusal, CODE_BAD_FIELD, CODE_TOO_LARGE};

/// The capability: a holder that keeps a session's canvas decisions.
pub const CAP: &str = "inbox";
/// The most items a session's inbox holds, in any state.
pub const ITEMS_MAX: usize = 32;
/// The longest line, in characters (code points).
pub const LINE_MAX: usize = 400;
/// The most times one item is offered to a hook.
pub const OFFERS_MAX: u32 = 3;
/// The longest key, in bytes (all ASCII).
pub const KEY_MAX: usize = 128;
/// The hook mode's word that it printed an offer: `{t, keys}`, no id, no
/// answer.
pub const PRINTED: &str = "inbox.printed";
/// The kinds whose reply may carry an offer: the end of the main agent's
/// turn, and its next prompt.
pub const OFFERED_KINDS: [&str; 2] = ["Stop", "UserPromptSubmit"];

/// True for an event whose reply may carry an offer: the main agent's `Stop`
/// or `UserPromptSubmit`. An event a subagent fires names its `agent_id`
/// (the hook mode keeps that member in a payload it cuts), so a workflow's
/// agents neither take a decision nor hold one back.
pub fn is_main_turn_end(kind: &str, payload: &Value) -> bool {
    OFFERED_KINDS.contains(&kind) && payload.get("agent_id").is_none()
}

/// Where an item stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemState {
    Held,
    Offered,
    Handed,
}

impl ItemState {
    /// The word the frames carry.
    pub fn word(self) -> &'static str {
        match self {
            ItemState::Held => "held",
            ItemState::Offered => "offered",
            ItemState::Handed => "handed",
        }
    }
}

/// One decision the holder keeps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub key: String,
    pub line: String,
    pub state: ItemState,
    /// How many times it was offered, 0 to `OFFERS_MAX`.
    pub offers: u32,
    /// While it is offered: the connection its offer is open on.
    pub offered_to: Option<u64>,
}

/// What a take found for one key: its state then, or `none`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Took {
    Was(ItemState),
    Nothing,
}

impl Took {
    pub fn word(self) -> &'static str {
        match self {
            Took::Was(state) => state.word(),
            Took::Nothing => "none",
        }
    }
}

/// A put of a new key into an inbox that holds `ITEMS_MAX` items.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Full;

/// A session's items, in the order they were put.
#[derive(Debug, Default)]
pub struct Inbox {
    items: Vec<Item>,
}

impl Inbox {
    pub fn new() -> Inbox {
        Inbox::default()
    }

    pub fn items(&self) -> &[Item] {
        &self.items
    }

    /// Keep `line` under `key`, held. A key the inbox has, in any state, is
    /// left as it is (the put is idempotent by key); a new key once
    /// `ITEMS_MAX` items are kept is `Full`.
    pub fn put(&mut self, key: &str, line: &str) -> Result<(), Full> {
        if self.items.iter().any(|item| item.key == key) {
            return Ok(());
        }
        if self.items.len() >= ITEMS_MAX {
            return Err(Full);
        }
        self.items.push(Item { key: key.to_string(), line: line.to_string(), state: ItemState::Held, offers: 0, offered_to: None });
        Ok(())
    }

    /// Take items back, one answer per key in the order named: a held or a
    /// handed item goes, an offered one stays as it is.
    pub fn take(&mut self, keys: &[String]) -> Vec<(String, Took)> {
        let mut out = Vec::with_capacity(keys.len());
        for key in keys {
            let took = match self.items.iter().position(|item| &item.key == key) {
                None => Took::Nothing,
                Some(at) => {
                    let state = self.items[at].state;
                    if state != ItemState::Offered {
                        self.items.remove(at);
                    }
                    Took::Was(state)
                }
            };
            out.push((key.clone(), took));
        }
        out
    }

    /// Offer every held item that has been offered fewer than `OFFERS_MAX`
    /// times on connection `conn` (step L13.3): each is marked offered on
    /// it and counted. The keys and lines offered, oldest first.
    pub fn offer(&mut self, conn: u64) -> Vec<(String, String)> {
        let mut out = Vec::new();
        for item in self.items.iter_mut().filter(|item| item.state == ItemState::Held && item.offers < OFFERS_MAX) {
            item.state = ItemState::Offered;
            item.offers += 1;
            item.offered_to = Some(conn);
            out.push((item.key.clone(), item.line.clone()));
        }
        out
    }

    /// Connection `conn` said it printed `keys` (`inbox.printed`): each of
    /// them offered on it is handed. A key it was not offered is left as it
    /// is. True when an item changed.
    pub fn printed(&mut self, conn: u64, keys: &[String]) -> bool {
        let mut changed = false;
        for item in self.items.iter_mut().filter(|item| item.state == ItemState::Offered && item.offered_to == Some(conn) && keys.contains(&item.key)) {
            item.state = ItemState::Handed;
            item.offered_to = None;
            changed = true;
        }
        changed
    }

    /// Connection `conn` ended: what is still offered on it goes back to
    /// held, its offer counted. True when an item changed.
    pub fn returned(&mut self, conn: u64) -> bool {
        let mut changed = false;
        for item in self.items.iter_mut().filter(|item| item.state == ItemState::Offered && item.offered_to == Some(conn)) {
            item.state = ItemState::Held;
            item.offered_to = None;
            changed = true;
        }
        changed
    }
}

/// True for a key of the shape the app gives: an ASCII letter or digit,
/// then up to 127 more of those, `:`, `_` or `-` (the canvas id and the
/// review id, or the canvas id, the version id and its verdict).
pub fn is_key(s: &str) -> bool {
    let b = s.as_bytes();
    match b.first() {
        Some(first) if first.is_ascii_alphanumeric() => b.len() <= KEY_MAX && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b':' | b'_' | b'-')),
        _ => false,
    }
}

/// The app's three frames.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppFrame {
    Put { id: u64, key: String, line: String },
    Take { id: u64, keys: Vec<String> },
    List { id: u64 },
}

impl AppFrame {
    pub fn id(&self) -> u64 {
        match self {
            AppFrame::Put { id, .. } | AppFrame::Take { id, .. } | AppFrame::List { id } => *id,
        }
    }
}

/// True for the types of the app's three frames.
pub fn is_app_type(t: &str) -> bool {
    matches!(t, "inbox.put" | "inbox.take" | "inbox.list")
}

fn refuse<T>(re: Option<u64>, code: &'static str, text: &str) -> Result<T, Refusal> {
    Err(Refusal { code, re, text: text.to_string(), why: None })
}

/// Check one of the app's frames (`is_app_type`): its fields exactly, each
/// once; a key of its shape; a line of 1 to `LINE_MAX` characters, none a
/// control character (a longer one is `too-large`); 1 to `ITEMS_MAX` keys
/// in a take, none twice.
pub fn parse_app(v: &Value) -> Result<AppFrame, Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return refuse(None, CODE_BAD_FIELD, "id must be an even whole number up to 2^53 - 1"),
    };
    let re = Some(id);
    match v.get("t").and_then(Value::as_str) {
        Some("inbox.put") => {
            if !keys_fit(v, &["t", "id", "key", "line"], &[]) {
                return refuse(re, CODE_BAD_FIELD, "a field is unknown, missing or given twice");
            }
            let key = key_of(v.get("key"), re)?;
            let line = match v.get("line").and_then(Value::as_str) {
                Some(line) => line,
                None => return refuse(re, CODE_BAD_FIELD, "line must be a string"),
            };
            match line_fault(line) {
                Some(LineFault::TooLong) => refuse(re, CODE_TOO_LARGE, "line is over 400 characters"),
                Some(LineFault::Bad) => refuse(re, CODE_BAD_FIELD, "line must be 1 to 400 characters, none a control character"),
                None => Ok(AppFrame::Put { id, key, line: line.to_string() }),
            }
        }
        Some("inbox.take") => {
            if !keys_fit(v, &["t", "id", "keys"], &[]) {
                return refuse(re, CODE_BAD_FIELD, "a field is unknown, missing or given twice");
            }
            Ok(AppFrame::Take { id, keys: keys_of(v.get("keys"), re)? })
        }
        Some("inbox.list") => {
            if !keys_fit(v, &["t", "id"], &[]) {
                return refuse(re, CODE_BAD_FIELD, "a field is unknown, missing or given twice");
            }
            Ok(AppFrame::List { id })
        }
        _ => refuse(re, CODE_BAD_FIELD, "not an inbox frame"),
    }
}

/// What is wrong with a line, if anything.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LineFault {
    /// Over `LINE_MAX` characters.
    TooLong,
    /// Empty, or with a control character.
    Bad,
}

fn line_fault(line: &str) -> Option<LineFault> {
    let chars = line.chars().count();
    if chars > LINE_MAX {
        Some(LineFault::TooLong)
    } else if chars == 0 || line.chars().any(char::is_control) {
        Some(LineFault::Bad)
    } else {
        None
    }
}

/// Check an `inbox.printed` (`PRINTED`) from a hook mode: exactly `t` and
/// `keys`, 1 to `ITEMS_MAX` keys of their shape, none twice. It carries no
/// id, so a refusal names none.
pub fn parse_printed(v: &Value) -> Result<Vec<String>, Refusal> {
    if !keys_fit(v, &["t", "keys"], &[]) {
        return refuse(None, CODE_BAD_FIELD, "inbox.printed has exactly t and keys");
    }
    keys_of(v.get("keys"), None)
}

/// `inbox.printed`: the hook mode's word that it printed the items `keys`.
pub fn printed_message(keys: &[String]) -> Value {
    Value::obj(vec![("t", Value::str(PRINTED)), ("keys", Value::Arr(keys.iter().map(|key| Value::str(key)).collect()))])
}

/// The `offer` of a `hook.taken`: each item's key and line, oldest first.
pub fn offer_value(offer: &[(String, String)]) -> Value {
    Value::Arr(offer.iter().map(|(key, line)| Value::obj(vec![("key", Value::str(key)), ("line", Value::str(line))])).collect())
}

/// The hook mode's read of a `hook.taken`'s `offer`: 1 to `ITEMS_MAX` items,
/// each exactly a key of its shape and a line of 1 to `LINE_MAX` characters
/// with no control character, no key twice. None with no offer, and for any
/// other shape: then nothing is printed, and the holder puts the items back
/// once the connection ends.
pub fn read_offer(v: &Value) -> Option<Vec<(String, String)>> {
    let items = v.get("offer")?.as_array()?;
    if items.is_empty() || items.len() > ITEMS_MAX {
        return None;
    }
    let mut out: Vec<(String, String)> = Vec::with_capacity(items.len());
    for item in items {
        if !keys_fit(item, &["key", "line"], &[]) {
            return None;
        }
        let key = item.get("key").and_then(Value::as_str).filter(|key| is_key(key))?;
        let line = item.get("line").and_then(Value::as_str).filter(|line| line_fault(line).is_none())?;
        if out.iter().any(|(seen, _)| seen == key) {
            return None;
        }
        out.push((key.to_string(), line.to_string()));
    }
    Some(out)
}

/// What the hook mode prints for an offer, as Claude Code reads a command
/// hook's output: one JSON object and a line end. For a `Stop`, a block of
/// the stop with the lines as its reason, so the main agent carries on with
/// them; for a `UserPromptSubmit`, the lines as context added to the prompt.
/// The lines are joined by line ends. None for an empty offer, and for any
/// other kind (the holder offers to none).
pub fn hook_output(kind: &str, offer: &[(String, String)]) -> Option<String> {
    if offer.is_empty() {
        return None;
    }
    let lines = offer.iter().map(|(_, line)| line.as_str()).collect::<Vec<&str>>().join("\n");
    let out = match kind {
        "Stop" => Value::obj(vec![("decision", Value::str("block")), ("reason", Value::Str(lines))]),
        "UserPromptSubmit" => Value::obj(vec![("hookSpecificOutput", Value::obj(vec![("hookEventName", Value::str("UserPromptSubmit")), ("additionalContext", Value::Str(lines))]))]),
        _ => return None,
    };
    Some(format!("{}\n", out.to_json()))
}

fn key_of(v: Option<&Value>, re: Option<u64>) -> Result<String, Refusal> {
    match v.and_then(Value::as_str) {
        Some(key) if is_key(key) => Ok(key.to_string()),
        _ => refuse(re, CODE_BAD_FIELD, "a key is 1 to 128 ASCII letters, digits, ':', '_' or '-', the first a letter or digit"),
    }
}

/// 1 to `ITEMS_MAX` keys, each of its shape, none twice.
fn keys_of(v: Option<&Value>, re: Option<u64>) -> Result<Vec<String>, Refusal> {
    let items = match v.and_then(Value::as_array) {
        Some(items) if !items.is_empty() && items.len() <= ITEMS_MAX => items,
        _ => return refuse(re, CODE_BAD_FIELD, "keys must be an array of 1 to 32 keys"),
    };
    let mut keys: Vec<String> = Vec::with_capacity(items.len());
    for item in items {
        let key = key_of(Some(item), re)?;
        if keys.contains(&key) {
            return refuse(re, CODE_BAD_FIELD, "keys names a key twice");
        }
        keys.push(key);
    }
    Ok(keys)
}

/// `inbox.state`: the whole list, each item's key, state and offer count
/// and never its line. With `re`, the answer to a put or a list; without,
/// the hook pump's word to the attached app after an item was handed or
/// came back from an offer (step L13.3).
pub fn state_message(re: Option<u64>, inbox: &Inbox) -> Value {
    let items = inbox
        .items()
        .iter()
        .map(|item| Value::obj(vec![("key", Value::str(&item.key)), ("state", Value::str(item.state.word())), ("offers", Value::uint(u64::from(item.offers)))]))
        .collect();
    let mut members = vec![("t", Value::str("inbox.state"))];
    if let Some(re) = re {
        members.push(("re", Value::uint(re)));
    }
    members.push(("items", Value::Arr(items)));
    Value::obj(members)
}

/// `inbox.took`: the answer to take `re`, one entry per key it named.
pub fn took_message(re: u64, took: &[(String, Took)]) -> Value {
    let items = took.iter().map(|(key, was)| Value::obj(vec![("key", Value::str(key)), ("was", Value::str(was.word()))])).collect();
    Value::obj(vec![("t", Value::str("inbox.took")), ("re", Value::uint(re)), ("items", Value::Arr(items))])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    fn parsed(text: &str) -> Result<AppFrame, Refusal> {
        parse_app(&json::parse(text.as_bytes()).expect("JSON"))
    }

    fn code(text: &str) -> &'static str {
        parsed(text).expect_err(text).code
    }

    fn keys(names: &[&str]) -> Vec<String> {
        names.iter().map(|k| k.to_string()).collect()
    }

    fn states(inbox: &Inbox) -> Vec<(&str, ItemState, u32)> {
        inbox.items().iter().map(|i| (i.key.as_str(), i.state, i.offers)).collect()
    }

    #[test]
    fn the_bounds_are_the_contracts() {
        // src/main/session-helper/protocol.ts: INBOX_CAP, INBOX_ITEMS_MAX,
        // INBOX_LINE_MAX, INBOX_OFFERS_MAX, and INBOX_KEY_RE's 128.
        assert_eq!((CAP, ITEMS_MAX, LINE_MAX, OFFERS_MAX, KEY_MAX), ("inbox", 32, 400, 3, 128));
    }

    #[test]
    fn a_key_has_the_shape_the_app_gives() {
        let longest = format!("a{}", "b".repeat(127));
        let too_long = format!("a{}", "b".repeat(128));
        for good in ["a", "Z9", "cb62c42e6367e49333d8ba7e:R1", "abc:v3:approved", "a_b-c:d", longest.as_str()] {
            assert!(is_key(good), "{good}");
        }
        for bad in ["", ":a", "-a", "_a", "a b", "a/b", "a.b", "a\n", "\u{e9}", too_long.as_str()] {
            assert!(!is_key(bad), "{bad:?}");
        }
    }

    #[test]
    fn a_put_is_idempotent_by_key_in_every_state() {
        let mut inbox = Inbox::new();
        assert_eq!(inbox.put("c1:R1", "first"), Ok(()));
        assert_eq!(inbox.put("c1:R1", "other"), Ok(()));
        assert_eq!(inbox.items()[0].line, "first");
        // Offered, then handed: a put leaves each as it is.
        assert_eq!(inbox.offer(7), vec![("c1:R1".to_string(), "first".to_string())]);
        assert_eq!(inbox.put("c1:R1", "again"), Ok(()));
        assert_eq!(states(&inbox), vec![("c1:R1", ItemState::Offered, 1)]);
        assert!(inbox.printed(7, &keys(&["c1:R1"])));
        assert_eq!(inbox.put("c1:R1", "again"), Ok(()));
        assert_eq!(states(&inbox), vec![("c1:R1", ItemState::Handed, 1)]);
        assert_eq!(inbox.items()[0].line, "first");
    }

    #[test]
    fn the_inbox_holds_32_items_in_any_state() {
        let mut inbox = Inbox::new();
        for n in 0..ITEMS_MAX {
            assert_eq!(inbox.put(&format!("k{n}"), "line"), Ok(()));
        }
        assert_eq!(inbox.put("k32", "line"), Err(Full));
        // A key it has is still a put that changes nothing.
        assert_eq!(inbox.put("k0", "line"), Ok(()));
        // Handed items count too, until they are taken.
        inbox.offer(1);
        inbox.printed(1, &keys(&["k0"]));
        assert_eq!(inbox.put("k32", "line"), Err(Full));
        assert_eq!(inbox.take(&keys(&["k0"])), vec![("k0".to_string(), Took::Was(ItemState::Handed))]);
        assert_eq!(inbox.put("k32", "line"), Ok(()));
        assert_eq!(inbox.items().len(), ITEMS_MAX);
    }

    #[test]
    fn a_take_removes_a_held_and_a_handed_item_and_leaves_an_offered_one() {
        let mut inbox = Inbox::new();
        inbox.put("handed", "line").expect("room");
        inbox.offer(1);
        assert!(inbox.printed(1, &keys(&["handed"])));
        inbox.put("offered", "line").expect("room");
        assert_eq!(inbox.offer(2).len(), 1);
        inbox.put("held", "line").expect("room");
        assert_eq!(states(&inbox), vec![("handed", ItemState::Handed, 1), ("offered", ItemState::Offered, 1), ("held", ItemState::Held, 0)]);
        let took = inbox.take(&keys(&["held", "offered", "handed", "missing"]));
        assert_eq!(
            took,
            vec![
                ("held".to_string(), Took::Was(ItemState::Held)),
                ("offered".to_string(), Took::Was(ItemState::Offered)),
                ("handed".to_string(), Took::Was(ItemState::Handed)),
                ("missing".to_string(), Took::Nothing),
            ]
        );
        assert_eq!(states(&inbox), vec![("offered", ItemState::Offered, 1)]);
        // Once its offer comes back it is held, and a take removes it.
        assert!(inbox.returned(2));
        assert_eq!(inbox.take(&keys(&["offered"])), vec![("offered".to_string(), Took::Was(ItemState::Held))]);
        assert!(inbox.items().is_empty());
    }

    #[test]
    fn an_item_is_offered_three_times_at_most_and_one_offer_open_at_a_time() {
        let mut inbox = Inbox::new();
        inbox.put("k", "line").expect("room");
        assert_eq!(inbox.offer(1).len(), 1);
        // Its offer is open on 1: another event is offered nothing.
        assert!(inbox.offer(2).is_empty());
        // A word from a connection it was not offered on changes nothing.
        assert!(!inbox.printed(2, &keys(&["k"])));
        assert!(!inbox.returned(2));
        assert!(inbox.returned(1));
        assert_eq!(states(&inbox), vec![("k", ItemState::Held, 1)]);
        for conn in 3..=4 {
            assert_eq!(inbox.offer(conn).len(), 1);
            assert!(inbox.returned(conn));
        }
        assert_eq!(states(&inbox), vec![("k", ItemState::Held, 3)]);
        // Three offers: it waits for the idle prompt or a pull.
        assert!(inbox.offer(5).is_empty());
        assert_eq!(states(&inbox), vec![("k", ItemState::Held, 3)]);
    }

    #[test]
    fn printed_hands_only_the_keys_named_and_the_rest_come_back() {
        let mut inbox = Inbox::new();
        for key in ["a", "b"] {
            inbox.put(key, "line").expect("room");
        }
        assert_eq!(inbox.offer(9).len(), 2);
        assert!(inbox.printed(9, &keys(&["a", "zzz"])));
        assert!(inbox.returned(9));
        assert_eq!(states(&inbox), vec![("a", ItemState::Handed, 1), ("b", ItemState::Held, 1)]);
        // A handed item is never offered again, nor made held.
        assert!(!inbox.returned(9));
        assert_eq!(inbox.offer(10), vec![("b".to_string(), "line".to_string())]);
    }

    #[test]
    fn the_app_frames_read_strictly() {
        assert_eq!(parsed("{\"t\":\"inbox.put\",\"id\":2,\"key\":\"c:R1\",\"line\":\"Review R1\"}"), Ok(AppFrame::Put { id: 2, key: "c:R1".to_string(), line: "Review R1".to_string() }));
        assert_eq!(parsed("{\"t\":\"inbox.take\",\"id\":4,\"keys\":[\"a\",\"b\"]}"), Ok(AppFrame::Take { id: 4, keys: keys(&["a", "b"]) }));
        assert_eq!(parsed("{\"t\":\"inbox.list\",\"id\":6}"), Ok(AppFrame::List { id: 6 }));
        // 400 characters, astral ones among them, are taken; 401 are not.
        let most: String = "\u{1f600}".repeat(LINE_MAX);
        assert!(matches!(parsed(&format!("{{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"{most}\"}}")), Ok(AppFrame::Put { .. })));
        assert_eq!(code(&format!("{{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"{most}a\"}}")), CODE_TOO_LARGE);
        for bad in [
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\"}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"x\",\"more\":1}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"x\",\"line\":\"y\"}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"a/b\",\"line\":\"x\"}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"\"}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"a\\nb\"}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":\"a\\u0085b\"}",
            "{\"t\":\"inbox.put\",\"id\":2,\"key\":\"k\",\"line\":7}",
            "{\"t\":\"inbox.take\",\"id\":4,\"keys\":[]}",
            "{\"t\":\"inbox.take\",\"id\":4,\"keys\":[\"a\",\"a\"]}",
            "{\"t\":\"inbox.take\",\"id\":4,\"keys\":[\"a\",3]}",
            "{\"t\":\"inbox.take\",\"id\":4,\"keys\":\"a\"}",
            "{\"t\":\"inbox.list\",\"id\":6,\"keys\":[\"a\"]}",
        ] {
            assert_eq!(code(bad), CODE_BAD_FIELD, "{bad}");
        }
        let many = (0..=ITEMS_MAX).map(|n| format!("\"k{n}\"")).collect::<Vec<_>>().join(",");
        assert_eq!(code(&format!("{{\"t\":\"inbox.take\",\"id\":4,\"keys\":[{many}]}}")), CODE_BAD_FIELD);
        // The answer names the request, once its id reads.
        assert_eq!(parsed("{\"t\":\"inbox.list\",\"id\":6,\"x\":1}").expect_err("an unknown field").re, Some(6));
        let odd = parsed("{\"t\":\"inbox.list\",\"id\":7}").expect_err("an odd id");
        assert_eq!((odd.code, odd.re), (CODE_BAD_FIELD, None));
    }

    #[test]
    fn only_the_main_agents_stop_or_prompt_may_carry_an_offer() {
        let main = json::parse(b"{\"hook_event_name\":\"Stop\",\"session_id\":\"s\"}").expect("JSON");
        let agent = json::parse(b"{\"hook_event_name\":\"Stop\",\"session_id\":\"s\",\"agent_id\":\"a1\"}").expect("JSON");
        let null_agent = json::parse(b"{\"hook_event_name\":\"Stop\",\"agent_id\":null}").expect("JSON");
        assert!(is_main_turn_end("Stop", &main));
        assert!(is_main_turn_end("UserPromptSubmit", &main));
        assert!(!is_main_turn_end("Stop", &agent));
        assert!(!is_main_turn_end("UserPromptSubmit", &agent));
        assert!(!is_main_turn_end("Stop", &null_agent), "an agent_id member of any value is an agent's");
        for kind in ["SubagentStop", "PreToolUse", "PostToolUse", "SessionStart", "Notification", "stop"] {
            assert!(!is_main_turn_end(kind, &main), "{kind}");
        }
    }

    #[test]
    fn the_printed_word_reads_strictly() {
        assert_eq!(parse_printed(&json::parse(b"{\"t\":\"inbox.printed\",\"keys\":[\"a\",\"b:R1\"]}").expect("JSON")), Ok(keys(&["a", "b:R1"])));
        for bad in [
            "{\"t\":\"inbox.printed\"}",
            "{\"t\":\"inbox.printed\",\"keys\":[]}",
            "{\"t\":\"inbox.printed\",\"keys\":[\"a\",\"a\"]}",
            "{\"t\":\"inbox.printed\",\"keys\":[\"a b\"]}",
            "{\"t\":\"inbox.printed\",\"id\":2,\"keys\":[\"a\"]}",
            "{\"t\":\"inbox.printed\",\"keys\":[\"a\"],\"keys\":[\"b\"]}",
        ] {
            let r = parse_printed(&json::parse(bad.as_bytes()).expect("JSON")).expect_err(bad);
            assert_eq!((r.code, r.re), (CODE_BAD_FIELD, None), "{bad}");
        }
        assert_eq!(printed_message(&keys(&["a", "b:R1"])).to_json(), "{\"t\":\"inbox.printed\",\"keys\":[\"a\",\"b:R1\"]}");
    }

    #[test]
    fn the_hook_mode_reads_an_offer_strictly_and_prints_one_json_object() {
        let offer = vec![("c1:R1".to_string(), "Review R1 \u{b7} 2 notes".to_string()), ("c2:v3:approved".to_string(), "Approved v3 \"as is\"".to_string())];
        let taken = Value::obj(vec![("t", Value::str("hook.taken")), ("re", Value::uint(2)), ("seq", Value::uint(9)), ("offer", offer_value(&offer))]);
        assert_eq!(read_offer(&taken), Some(offer.clone()));
        assert_eq!(read_offer(&Value::obj(vec![("t", Value::str("hook.taken")), ("re", Value::uint(2)), ("seq", Value::uint(9))])), None);
        for bad in [
            "[]",
            "[{\"key\":\"a\"}]",
            "[{\"key\":\"a\",\"line\":\"x\",\"more\":1}]",
            "[{\"key\":\"a b\",\"line\":\"x\"}]",
            "[{\"key\":\"a\",\"line\":\"\"}]",
            "[{\"key\":\"a\",\"line\":\"a\\nb\"}]",
            "[{\"key\":\"a\",\"line\":\"x\"},{\"key\":\"a\",\"line\":\"y\"}]",
            "{\"key\":\"a\",\"line\":\"x\"}",
        ] {
            let v = json::parse(format!("{{\"t\":\"hook.taken\",\"re\":2,\"seq\":1,\"offer\":{bad}}}").as_bytes()).expect("JSON");
            assert_eq!(read_offer(&v), None, "{bad}");
        }
        let many = (0..=ITEMS_MAX).map(|n| (format!("k{n}"), "x".to_string())).collect::<Vec<_>>();
        assert_eq!(read_offer(&Value::obj(vec![("offer", offer_value(&many))])), None);

        // A Stop: blocked, the lines its reason. A prompt: the lines added as
        // context. One JSON object each, then a line end.
        let stop = hook_output("Stop", &offer).expect("printed");
        assert_eq!(stop, "{\"decision\":\"block\",\"reason\":\"Review R1 \u{b7} 2 notes\\nApproved v3 \\\"as is\\\"\"}\n");
        let prompt = hook_output("UserPromptSubmit", &offer).expect("printed");
        assert_eq!(prompt, "{\"hookSpecificOutput\":{\"hookEventName\":\"UserPromptSubmit\",\"additionalContext\":\"Review R1 \u{b7} 2 notes\\nApproved v3 \\\"as is\\\"\"}}\n");
        let read = json::parse(stop.trim_end().as_bytes()).expect("one JSON object");
        assert_eq!(read.get("reason").and_then(Value::as_str), Some("Review R1 \u{b7} 2 notes\nApproved v3 \"as is\""));
        assert_eq!(hook_output("Stop", &[]), None);
        assert_eq!(hook_output("PreToolUse", &offer), None);
        assert_eq!(hook_output("SubagentStop", &offer), None);
        // #861: an event whose answer could decide a permission or a question
        // prints nothing, whatever the holder offers.
        for kind in ["PermissionRequest", "PermissionDenied", "Elicitation", "ElicitationResult"] {
            assert_eq!(hook_output(kind, &offer), None, "{kind}");
        }
    }

    #[test]
    fn the_answers_carry_states_and_offers_and_never_a_line() {
        let mut inbox = Inbox::new();
        inbox.put("a:R1", "secret words").expect("room");
        inbox.put("b:v2:approved", "more").expect("room");
        inbox.offer(1);
        inbox.printed(1, &keys(&["a:R1"]));
        inbox.returned(1);
        let state = state_message(Some(8), &inbox).to_json();
        assert_eq!(state, "{\"t\":\"inbox.state\",\"re\":8,\"items\":[{\"key\":\"a:R1\",\"state\":\"handed\",\"offers\":1},{\"key\":\"b:v2:approved\",\"state\":\"held\",\"offers\":1}]}");
        assert!(!state.contains("secret") && !state.contains("more"));
        assert_eq!(state_message(None, &Inbox::new()).to_json(), "{\"t\":\"inbox.state\",\"items\":[]}");
        let took = took_message(10, &[("a:R1".to_string(), Took::Was(ItemState::Handed)), ("x".to_string(), Took::Nothing)]);
        assert_eq!(took.to_json(), "{\"t\":\"inbox.took\",\"re\":10,\"items\":[{\"key\":\"a:R1\",\"was\":\"handed\"},{\"key\":\"x\",\"was\":\"none\"}]}");
    }
}
