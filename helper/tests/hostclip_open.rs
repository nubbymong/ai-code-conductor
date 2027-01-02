//! The picture the clipboard mode opens (`hostclip::open_picture`, from
//! 2.1.3-beta.30, plan step L4.6; protocol section 15). The mode opens the
//! stored file once, and keeps that open while Windows' GDI+ decodes it, so
//! the file GDI+ reads is the file that was checked, and the bytes the `PNG`
//! format carries are that file's own. While it is held, no one can write it,
//! delete it or put another file in its place; a link is not followed; a file
//! that is not a plain one of the right type and size is refused with the
//! status the mode exits with.
#![cfg(windows)]

use aicc_helper::hostclip::{open_picture, EXIT_FILE, EXIT_NOT_ITS_TYPE};
use aicc_helper::paste::{Kind, MAX_PICTURE};
use std::fs::{self, OpenOptions};
use std::path::PathBuf;

const PNG_HEAD: &[u8] = b"\x89PNG\r\n\x1a\n";
/// `ERROR_SHARING_VIOLATION`.
const SHARING_VIOLATION: i32 = 32;

/// A fresh folder of the test's own under the build's temporary folder.
fn scratch(name: &str) -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("aicc-hostclip-open-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("a folder");
    dir
}

/// Bytes that begin as a PNG does.
fn png_bytes() -> Vec<u8> {
    let mut bytes = PNG_HEAD.to_vec();
    bytes.extend_from_slice(b"the rest of a picture");
    bytes
}

#[test]
fn a_held_picture_cannot_be_written_deleted_or_replaced() {
    let dir = scratch("held");
    let picture = dir.join("paste-1.png");
    let bytes = png_bytes();
    fs::write(&picture, &bytes).expect("a picture");
    let (file, got) = open_picture(&picture, Kind::Png).expect("the picture opens");
    assert_eq!(got, bytes, "the bytes the open read");

    let err = OpenOptions::new().write(true).open(&picture).expect_err("the held picture was opened for writing");
    assert_eq!(err.raw_os_error(), Some(SHARING_VIOLATION), "{err}");
    let err = OpenOptions::new().append(true).open(&picture).expect_err("the held picture was opened for appending");
    assert_eq!(err.raw_os_error(), Some(SHARING_VIOLATION), "{err}");
    assert!(fs::write(&picture, b"changed").is_err(), "the held picture was overwritten");
    assert!(fs::remove_file(&picture).is_err(), "the held picture was deleted");
    let other = dir.join("other.png");
    fs::write(&other, b"another file").expect("another file");
    assert!(fs::rename(&other, &picture).is_err(), "another file took the held picture's place");
    assert_eq!(fs::read(&picture).expect("a read is still allowed"), bytes, "the held picture changed");

    // It was the hold that stopped them.
    drop(file);
    OpenOptions::new().write(true).open(&picture).expect("a write after the hold ended");
}

#[test]
fn a_link_is_refused_not_followed() {
    let dir = scratch("link");
    let target = dir.join("real.png");
    fs::write(&target, png_bytes()).expect("a picture");
    let link = dir.join("paste-1.png");
    if std::os::windows::fs::symlink_file(&target, &link).is_err() {
        // A link needs a right this account may not have; the rest of the file still runs.
        eprintln!("no link could be made here: this test is skipped");
        return;
    }
    assert_eq!(open_picture(&link, Kind::Png).err(), Some(EXIT_FILE), "a link to a picture was opened");
    assert!(open_picture(&target, Kind::Png).is_ok(), "the file the link names is a picture");
}

#[test]
fn what_is_not_a_plain_picture_of_its_type_is_refused() {
    let dir = scratch("refused");
    assert_eq!(open_picture(&dir.join("paste-1.png"), Kind::Png).err(), Some(EXIT_FILE), "a file that is not there");
    assert_eq!(open_picture(&dir, Kind::Png).err(), Some(EXIT_FILE), "a folder");

    let gif = dir.join("paste-2.png");
    fs::write(&gif, b"GIF89a not a PNG").expect("a file");
    assert_eq!(open_picture(&gif, Kind::Png).err(), Some(EXIT_NOT_ITS_TYPE), "bytes that do not begin as a PNG");
    let png = dir.join("paste-3.jpg");
    fs::write(&png, png_bytes()).expect("a file");
    assert_eq!(open_picture(&png, Kind::Jpeg).err(), Some(EXIT_NOT_ITS_TYPE), "a PNG named as a JPEG");

    // Exactly the cap is taken, one byte over it is not.
    let big = dir.join("paste-4.png");
    let file = fs::File::create(&big).expect("a file");
    {
        use std::io::Write;
        (&file).write_all(PNG_HEAD).expect("its head");
    }
    file.set_len(MAX_PICTURE).expect("the cap's size");
    drop(file);
    let (held, bytes) = open_picture(&big, Kind::Png).expect("a picture of exactly the cap's size");
    assert_eq!(bytes.len() as u64, MAX_PICTURE);
    drop(held);
    OpenOptions::new().write(true).open(&big).expect("a file").set_len(MAX_PICTURE + 1).expect("one byte more");
    assert_eq!(open_picture(&big, Kind::Png).err(), Some(EXIT_FILE), "a file one byte over the cap");
}
