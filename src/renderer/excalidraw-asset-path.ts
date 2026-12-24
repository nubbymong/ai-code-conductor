// Point Excalidraw at locally-bundled fonts instead of its esm.sh CDN default.
//
// This MUST run before @excalidraw/excalidraw evaluates. Excalidraw bakes each
// font's src URL from window.EXCALIDRAW_ASSET_PATH the first time its font
// registry initializes, which happens during module evaluation of the library.
// The library loads with the canvas pane, when a canvas is first opened
// (components/latePanes.tsx); this module is still the FIRST line of main.tsx,
// so the global is set whatever loads the library.
//
// Resolved against document.baseURI so it is an absolute file:// (packaged) or
// http://localhost (dev) URL — not a "/"-rooted path, which Excalidraw would
// re-resolve against the origin (opaque on file://). The Latin families live in
// public/excalidraw-assets/; the ~13MB CJK Xiaolai family is intentionally not
// bundled, so CJK text falls back to a system font (no crash, and esm.sh is
// only reached if CJK glyphs are actually drawn — the renderer CSP blocks it).
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH =
  new URL('./excalidraw-assets/', document.baseURI).href
