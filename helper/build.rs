//! The helper's build script (2.1.3-beta.38, RECP3 PR 2). Std only: it
//! adds no crate and no build dependency, reads one file and writes one.
//!
//! - It reads the app's package.json (`../package.json`, at most 1 MiB) for
//!   the product's name (`build.productName`), and hands it to the crate as
//!   `AICC_PRODUCT_NAME`, so the tray and the notice name the product the
//!   build names (`tray::PRODUCT`). Without a package.json that names a
//!   plain one, the name is `version_info::FALLBACK_PRODUCT`. It reads no
//!   version there: the resource's versions are the helper's own
//!   (Cargo.toml), so the keeper's bytes change when the helper does, never
//!   at an app version bump alone (the app keys its copy of the helper by
//!   version and hash, install.ts `versionFolderName`).
//! - For a Windows MSVC target (x64 and arm64) it writes the keeper's
//!   version resource (`src/version_info.rs`) as a .res file in OUT_DIR and
//!   links it into the aicc-helper program alone: Task Manager then names
//!   each keeper "<product> session keeper". The MSVC linker takes a .res
//!   file as it is, so no resource compiler runs.
//!
//! It runs no program and opens nothing else; cargo runs it again only when
//! one of the files below changes.

#[allow(dead_code)]
#[path = "src/json.rs"]
mod json;
#[allow(dead_code)]
#[path = "src/version_info.rs"]
mod version_info;

use std::io::Read;
use std::path::PathBuf;

/// The most of package.json read.
const PACKAGE_MAX: u64 = 1 << 20;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=src/json.rs");
    println!("cargo:rerun-if-changed=src/version_info.rs");
    println!("cargo:rerun-if-changed=../package.json");

    let manifest = PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").expect("cargo sets CARGO_MANIFEST_DIR"));
    let package = read_bounded(&manifest.join("..").join("package.json"));
    let product = package.as_deref().and_then(version_info::product_name_of).unwrap_or_else(|| version_info::FALLBACK_PRODUCT.to_string());
    // The helper's own version, for both of the resource's versions.
    let version = std::env::var("CARGO_PKG_VERSION").expect("cargo sets CARGO_PKG_VERSION");
    println!("cargo:rustc-env=AICC_PRODUCT_NAME={product}");

    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if os != "windows" || env != "msvc" {
        return;
    }
    let info = version_info::version_info(&version_info::Strings { product: &product, file_version: &version, product_version: &version });
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("cargo sets OUT_DIR")).join("aicc-helper-version.res");
    std::fs::write(&out, version_info::res_file(&info)).unwrap_or_else(|e| panic!("write {}: {e}", out.display()));
    println!("cargo:rustc-link-arg-bin=aicc-helper={}", out.display());
}

/// The file at `path`, when it is there and no longer than `PACKAGE_MAX`.
fn read_bounded(path: &std::path::Path) -> Option<Vec<u8>> {
    let file = std::fs::File::open(path).ok()?;
    let mut bytes = Vec::new();
    file.take(PACKAGE_MAX + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= PACKAGE_MAX).then_some(bytes)
}
