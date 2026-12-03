/* project-map.js — data for rt's interactive project map.
 *
 * Consumed by project-map.html (a project-agnostic renderer). Status is derived
 * from docs/ROADMAP.md, docs/own-engine-plan.md, docs/engine-divergence.md, the
 * README, and what actually exists in-tree — not invented. Keep in sync with the
 * roadmap whenever status changes.
 */
window.PROJECT_MAP = {
  project: {
    name: "rt",
    tagline: "A Wayland-native tiling terminal multiplexer on its own verified VT engine",
    repo: "github.com/perpetualbits/rt",
    updated: "2026-12-03"
  },

  statuses: {
    done:    { label: "Shipped",       hint: "In the tree, tested, in daily use" },
    active:  { label: "In progress",   hint: "Being built or hardened right now" },
    planned: { label: "Planned",       hint: "On the roadmap; not yet built" },
    seam:    { label: "Seam / oracle", hint: "Engine-agnostic boundary or the differential oracle" }
  },

  // Architectural bands, drawn top → bottom.
  layers: [
    { id: "frontend", label: "Frontend & Rendering", hint: "winit run-loop, GL + XRender renderers, input mapping" },
    { id: "chrome",   label: "Chrome & Interaction", hint: "Native dialogs, selection, instruments, patch-bay" },
    { id: "control",  label: "Session & Model",      hint: "Layout tree, focus, broadcast, configuration" },
    { id: "seam",     label: "Engine Seam",          hint: "Engine-agnostic snapshot/damage + impl selection" },
    { id: "engine",   label: "In-house VT Engine",   hint: "Clean-room parser + Term, verified cell-for-cell" },
    { id: "verify",   label: "Verification",         hint: "Differential harness driven by the vendored oracle" }
  ],

  nodes: [
    /* ---- Frontend & Rendering ---- */
    {
      id: "rt-app", label: "rt (run-loop)", layer: "frontend", status: "done",
      tags: ["binary", "winit"],
      desc: "The rt binary: the winit event loop that owns the window, drives one frame per change, maps keyboard/mouse/touch/stylus into rt actions or PTY bytes, and prefers native Wayland (never XWayland), falling back to X11. Everything else hangs off this loop. On winit 0.31, whose unified pointer events and tablet_v2 support are what let a finger or a pen reach the window at all — Wayland emulates no pointer for either.",
      files: ["crates/rt/src/main.rs", "crates/rt/src/input.rs", "crates/rt/src/touch.rs", "vendor/winit-wayland"],
      specs: [
        { label: "Touch & stylus", href: "docs/touch-and-stylus.md" },
        { label: "Vendored winit-wayland", href: "docs/vendored-winit-wayland.md" }
      ],
      parts: [
        { label: "Input mapping (keys → PTY / actions)", status: "done", desc: "Dead-key/IME compose, app-cursor-aware arrow encoding, keymap chords, and the kitty keyboard protocol (enhancement flag 1) so Shift+Enter is distinguishable from Enter for applications that negotiate — an application that never asks gets byte-identical output to before." },
        { label: "Arrow acceleration + cruise", status: "done", desc: "Shipped v0.3.27: a held arrow ramps with TIME held (+1 move per 250ms from the first auto-repeat, so the OS repeat delay doesn't count), capped at Max arrow speed. Opt-in \"Keep moving after release\" (default off): releasing a ramped arrow keeps moving at the reached speed until an arrow tap (swallowed), any other key (still types), a click, a pane/window switch or 10s. Pure state machine in crates/rt/src/arrow_cruise.rs; shell arrows and the anchored-selection END share it; drag auto-scroll keeps its own curve." },
        { label: "Frame scheduler", status: "done", desc: "Idle-throttled redraws; forces full frames only when needed." },
        { label: "Touch & stylus", status: "done", desc: "Tap = click, one-finger drag = drag/select, two-finger drag = scroll, stylus = mouse. The window decoration takes finger and pen as well, via a patched winit (vendor/winit-wayland) that routes touch and tablet events to the frame upstream drops." },
        { label: "Desktop integration (Linux .desktop, macOS .app)", status: "done", desc: "extra/linux installs a freedesktop .desktop entry and icon theme PNGs; extra/macos builds rt.app — Info.plist (identifier io.github.perpetualbits.rt, the same identity as the desktop file; NSHighResolutionCapable true so a Retina backing store is not faked; LSMinimumSystemVersion 11.0, read off the binary's LC_BUILD_VERSION rather than guessed; the NS…UsageDescription set a terminal needs because TCC attributes a pane's privacy request to the bundle), an .icns generated from extra/logo/rt.svg, and an ad-hoc code signature. A Finder launch has no shell environment: measured on the Mac, PATH/SHELL/HOME/USER all come back correct because the pane's shell goes through /usr/bin/login and path_helper, but the working directory is / — app_bundle.rs moves a bundled rt to $HOME before the first pane, and only then. Bundle structure, plutil, codesign, mdls and lsregister verified on macOS 26.6.2; the double-click itself is still unwitnessed. extra/macos/dmg.sh wraps rt.app into a distributable rt-<version>-macos-arm64.dmg (UDZO, Applications-symlink drag install; unsigned/arm64-only, both asserted at build time — refuses a non-arm64 host and lipo-checks the bundled binary); extra/RELEASE.md is the end-to-end cut-a-release recipe. Shipped v0.3.24, then v0.3.25: built, mounted and inspected on kiku, then published as a real GitHub release asset each time. The separate deb/rpm/arch packaging job (cargo-zigbuild, glibc floor 2.28 x86_64/aarch64 + 2.35 riscv64) had been failing on both tags — rt's own extern \"C\" gettid() declaration hard-required a glibc-2.30+ symbol; switched to the raw SYS_gettid syscall (no version floor) and shipped the fix in v0.3.26." }
      ],
      deps: ["rt-session", "render-gl", "render-xrender", "render-wgpu", "damage"]
    },
    {
      id: "render-wgpu", label: "wgpu/Metal renderer", layer: "frontend", status: "done",
      tags: ["wgpu", "Metal", "macOS"],
      desc: "The macOS rendering backend. Same Backend trait as the GL and XRender paths, but on wgpu over Metal, with its own glyph atlas mirroring render.rs (one WGSL shader, one R8Unorm atlas, texel (0,0) forced opaque so solid fills share the glyph pipeline). Compiled only on macOS: the Linux crate graph is byte-identical, enforced by ci/check-target-deps.sh. Exposes no damage capabilities (no partial present, no buffer age, no scroll blit), so it always redraws the full frame — measured on an M5 and upheld: a full 177x61 redraw at 3024x1964 costs 396us, 2.4% of a 60Hz frame, while the only sound partial path (a persistent surface-sized texture blitted every frame) has a 118us floor of its own and needs 23.8 MB per window. The scissored draw path is nonetheless correct now: a scissor cannot clip a load-op clear, and PxRect's signed origin cannot be cast to wgpu's u32 scissor, so both are decided in wgpu_frame.rs and gated by real offscreen Metal pixel tests.",
      files: ["crates/rt/src/wgpu_backend.rs", "crates/rt/src/wgpu_text.rs", "crates/rt/src/wgpu_frame.rs", "crates/rt/src/wgpu_offscreen.rs", "crates/rt/src/vibrancy.rs", "crates/rt/src/vibrancy_policy.rs", "crates/rt/src/scale_policy.rs", "crates/rt/src/chrome_scale.rs"],
      specs: ["docs/superpowers/specs/2026-09-03-macos-port-design.md"],
      parts: [
        { label: "Glyph atlas", status: "done", desc: "fontdue rasterisation + preference-chain face resolution, mirroring render.rs. The cache is keyed (char, bold, italic) in an FxHashMap: SipHash on that key was 24% of a frame on a U74 (docs/software-gl-lessons.md) and the swap is worth ~8% of the vertex build on an M5 too, measured. The GL renderer's other half of that fix — a direct-indexed ASCII table that hashes nothing — is deliberately NOT here: on an M5 it is a 25% regression, reproduced across three index/payload layouts. Font reload invalidates the glyph and mask caches in place (the pipelines and atlas are font-independent), gated by offscreen Metal tests." },
        { label: "HiDPI scaling", status: "done", desc: "Cell metrics follow the backing scale factor, so Retina text is not half-size — at startup, and now also when the factor CHANGES under a running window (dragged between a Retina panel and a 1x monitor, or the display's own factor changing). A scale change arms the same RESIZE_SETTLE the deferred-resize path uses rather than re-measuring inline, so a slow drag across a display boundary pays one font reload and one reflow at the resting scale instead of one per event; painting is suspended in between so no frame shows old cell metrics on the new surface. The decision is pure data in scale_policy.rs, unit-tested on Linux like vibrancy_policy.rs; not macOS-only, since a HiDPI Wayland/X11 output takes the same path. All hit-testing is physical-pixel throughout — audited consumer by consumer (mouse, panes, titlebars, colour picker, jacks, menus, prefs, scrollbars, drag-and-drop) with no logical/physical mismatch found. The CHROME follows the factor too: every flat pixel constant (window margin, pane padding, split gutters and their grab band, tab strips, patch-bay jack discs AND the radius that hits them, scrollbar and its grab slop, drop cues, drag threshold, and every overlay panel's padding) is a LOGICAL value multiplied by the backing factor, registered in one frozen table in chrome_scale.rs. Draw and hit always take the same factor; at 1.0 the multiply is the exact identity, so Linux is bit-for-bit unchanged." },
        { label: "Frosted glass", status: "done", desc: "Two mechanisms, one state machine. The DEFAULT is now the Terminal.app one: a plain, UNTINTED window-server backdrop blur at a radius rt chooses (CGSSetWindowBackgroundBlurRadius, private SPI, failing soft), so the only colour on screen is the configured background at the configured opacity. rt makes that call itself rather than via winit's set_blur, which hardcodes radius 80 — the radius is macos_blur_radius (1-100, default 24) with its own live Preferences row. Every NSVisualEffectMaterial stays reachable for anyone who wants vibrancy and light/dark adaptation, installed as a sibling below the content view; each carries its own tint, which is why one is no longer the default. Both are gated on the same wants_background_blur() predicate as the Wayland/X11 blur paths and re-applied live on every opacity/settings change; switching between them removes the effect view and clears the radius in the same pass. The whole install/remove/retarget/radius decision is pure data in vibrancy_policy.rs (glass_plan) so Linux CI tests it." }
      ],
      deps: []
    },
    {
      id: "render-wgpu-vulkan", label: "wgpu/Vulkan renderer (Linux)", layer: "frontend", status: "planned",
      tags: ["Vulkan", "PowerVR", "riscv64"],
      desc: "The wgpu backend compiled on Linux over Vulkan, for boards whose GPU has a Vulkan driver but no GL driver (the Milk-V Mars: PowerVR BXE-4-32 with VK_KHR_wayland_surface; Mesa's zink refuses the vendor driver for lacking geometry shaders, so GL there is either llvmpipe or the vendor GLES). Selection: a Vulkan device present and GL reported as software. Must inherit what the GL path learned in v0.3.20-v0.3.23: partial frames from the swapchain's image age (or a persistent texture), geometry culled to the clip, instrument bands wide enough for the rim discs, and the instrument pass flushed on partial frames. Measure on the Mars with bench/software-gl first.",
      files: ["crates/rt/src/wgpu_backend.rs", "crates/rt/src/wgpu_frame.rs", "crates/rt/src/wgpu_text.rs", "docs/ROADMAP.md"],
      specs: [{ label: "Roadmap · cross-cutting", href: "docs/ROADMAP.md" }, { label: "Software GL lessons", href: "docs/software-gl-lessons.md" }],
      parts: [
        { label: "Linux build of the wgpu backend", status: "planned", desc: "Feature-gated; the Linux crate graph stays byte-identical when off (ci/check-target-deps.sh)." },
        { label: "Backend selection", status: "planned", desc: "Prefer Vulkan when a device exists and the GL renderer is software; RT_BACKEND=wgpu to force." },
        { label: "Partial frames on wgpu", status: "planned", desc: "Swapchain image age or a persistent surface-sized texture; the macOS backend deliberately redraws full frames because Metal makes that cheap — a riscv64 CPU does not." },
        { label: "Re-measure the ASCII glyph fast path", status: "planned", desc: "wgpu_text.rs uses an FxHashMap only. The direct-indexed ASCII table that made the GL path 24% faster on a U74 is a 25% REGRESSION on an M5 and was left out; the U74 is the machine it was built for, so measure it there before adding it back — separate builds alternated, not one process (docs/software-gl-lessons.md)." }
      ],
      deps: ["render-wgpu", "damage"]
    },
    {
      id: "render-gl", label: "GL renderer", layer: "frontend", status: "done",
      tags: ["OpenGL", "glyphs"],
      desc: "The custom OpenGL glyph-atlas renderer used on Wayland and local X11. Rasterises glyphs on the CPU (anti-aliased coverage masks) through a multi-font fallback chain, then blits cells on the GPU. Handles bold/italic/underline, truecolour, and compositor blur. Speaks two GLSL dialects from one shader body, picked at runtime from the live context: desktop GL 3.3 core, or GLES 3.0 for boards whose driver is OpenGL-ES-only (PowerVR/Mali/Adreno).",
      files: ["crates/rt/src/render.rs", "crates/rt/src/gl_backend.rs", "crates/rt/src/raster.rs", "crates/rt/src/blur.rs"],
      specs: [],
      parts: [
        { label: "Font-fallback chain", status: "done", desc: "Primary + fallbacks (DejaVu, Agave …) so braille/box glyphs aren't tofu." },
        { label: "Background blur", status: "done", desc: "Wayland ext-background-effect-v1 / KDE; X11 _KDE_NET_WM_BLUR." },
        { label: "GLES 3.0 shader path", status: "done", desc: "#version 300 es with highp precision, selected from glow's parsed GL_VERSION; one shared shader body keeps the desktop 3.30 source byte-identical." },
        { label: "XRender fallback on GL failure", status: "done", desc: "A renderer that will not initialise is no longer fatal: rt drops to XRender on X11 (warn! saying why) and only exits when neither path can draw." },
        { label: "Software-GL frame budget", status: "done", desc: "Profiled to the bit on a Milk-V Mars (4x U74, llvmpipe, no GL driver for its PowerVR): rt sat at 2-4 cores while idle. Three causes, all fixed in v0.3.20: the GL config tie-break preferred MORE samples, so llvmpipe's 4x MSAA configs won (every clear/quad shaded 4 samples and each eglSwapBuffers ran a full-window resolve blit, 0.6 core-s); the damage accumulator merged the pane's four touching border bands into their bounding box, so every 'partial' frame scissored the whole pane (and Mesa turns a scissored glClear into a rasterised quad); the latency flare counted rt's own paint time as a stolen frame. Now: never multisample (nothing to gain for pixel-snapped quads), tight damage coalescing + per-rect scissor/clear/draw, own paint time excluded. Same workload: keystrokes 2.5-3.4 -> 0.24 cores, idle tails 1.7-2.4 -> 0.11, output flood 1.5-1.8 -> 0.8. RUST_LOG=rt::frame=debug logs one line per frame (plan, rects, verts, ms, why); RT_FRAME_SYNC=1 adds a glFinish-timed clear/draw/swap split with per-thread CPU ticks. See docs/software-gl-lessons.md and bench/software-gl/." },
        { label: "Hardware GL on a slow CPU", status: "done", desc: "v0.3.21. With the PowerVR driver live on the Mars, rt still held ~0.9 cores of its own main thread: hardware GL always took the full-frame path, draw_panes walked all 7000 cells even under a scissor, and SipHash on the glyph key was a quarter of every frame. Now buffer age picks partial frames on every GL backend, geometry is built only near the applied clip (one-cell margin), ASCII glyphs are a table lookup (rustc-hash for the rest), and instrument animation on hardware GL runs at ~30fps; damage history keeps 4 frames (NVIDIA reports buffer age 3, so at 2 every frame was silently full). dop561/NVIDIA, same harness: post-flood easing 0.63 -> 0.01 cores, median frame 24 ms full -> 2.3 ms partial. v0.3.22: partial-frame bands now reach the rim instruments' radius on both sides of each pane edge and cover the window latency frame (the packets orbit ON the perimeter; 6px inside-only bands halved every jack and froze the packets)." }
      ],
      deps: []
    },
    {
      id: "render-xrender", label: "XRender backend", layer: "frontend", status: "done",
      tags: ["ssh -X", "perf"],
      desc: "A server-side XRender backend for remote X11 (ssh -X), where the GL path is unusable. Presents from a back-pixmap with a server-side CopyArea, adds a scroll-blit fast path (measured ~20–29× cheaper than a full redraw on the slow riscv board over ssh -X), and supports remote translucency.",
      files: ["crates/rt/src/xrender_backend.rs", "crates/rt/src/backend.rs", "crates/rt/src/x11_present.rs", "crates/rt/src/x11_blur.rs"],
      specs: [
        { label: "XRender backend design", href: "docs/superpowers/specs/2026-07-13-mechanism-c-xrender-backend-design.md" },
        { label: "X11 present design", href: "docs/superpowers/specs/2026-07-12-damage-rendering-x11-present-design.md" },
        { label: "Remote translucency", href: "docs/superpowers/specs/2026-07-17-remote-translucency-design.md" }
      ],
      parts: [
        { label: "Scroll-blit fast path", status: "done", desc: "Intra-pixmap CopyArea on scroll, gated per-pane to avoid wire ghosts." },
        { label: "Remote translucency", status: "done", desc: "32-bit depth + premultiplied SRC clear over ssh -X." }
      ],
      deps: ["damage"]
    },
    {
      id: "damage", label: "Damage tracking", layer: "frontend", status: "done",
      tags: ["Phase perf"],
      desc: "The damage pipeline that turns 'what changed' into the minimum pixels redrawn. The engine emits native per-line dirty spans / scroll signals; the renderer translates them into scissored draws and (on XRender) blits — no per-frame full-grid diff.",
      files: ["crates/rt/src/damage.rs"],
      specs: [
        { label: "Damage-based rendering", href: "docs/superpowers/specs/2026-07-11-damage-based-rendering-design.md" },
        { label: "Damage → X11 present", href: "docs/superpowers/specs/2026-07-12-damage-rendering-x11-present-design.md" }
      ],
      parts: [],
      deps: ["rt-engine"]
    },
    {
      id: "rt-mux", label: "rt-mux (text mode)", layer: "frontend", status: "active",
      tags: ["sibling", "mullion"],
      desc: "A text-mode sibling of rt: a tmux-style multiplexer that runs inside any terminal and draws with characters (via the mullion TUI engine) while reusing the exact same rt-engine panes. A working prototype validating 'cells into cells' — the mullion-hosts-terminals idea — at text scope.",
      files: ["crates/rt-mux/src/main.rs", "docs/rt-mux.md"],
      specs: [{ label: "rt-mux design", href: "docs/rt-mux.md" }],
      parts: [],
      deps: ["rt-engine"]
    },
    {
      id: "multiwindow", label: "Multi-window & drag-and-drop", layer: "frontend", status: "done",
      tags: ["Phase 3", "X11 + Wayland"],
      desc: "One rt process, any number of windows (App::windows keyed by WindowId; Ctrl+Shift+I opens one, each closes independently, rt exits with the last). A pane or tab tears out with a key (Ctrl+Shift+D / Ctrl+Shift+J) or by dragging it to bare desktop. In-window drag (pane by titlebar, tab by label) gives live cues — half-pane split fill, whole-pane swap, tab-insert caret, window-edge root-split band, a ghost chip, source dim — on both backends. Cross-window drag-with-cues (the single fluid button-held gesture) is X11-only (gated on winit's inner_position, which Wayland never answers); drag tear-out works on Wayland too (surface-local out-of-bounds release, compositor-placed — verified on cosmic-comp). Carry mode now covers cross-window drops everywhere: Ctrl+Shift+M/N pick up the focused pane/tab, a middle-click on a titlebar or tab label picks up that pane/tab one-handed, or Ctrl-held release a drag outside the window, then hovering ANY rt window (Wayland or X11) shows the full drop-cue set and a left-click commits with the same semantics as the live drag; Escape or a right/middle-click cancels. While a button is held mid-drag, or throughout a carry, the pointer wears a held-pane card cursor (accent outline, translucent body, opaque titlebar band, pane aspect ratio) built as a pure-RGBA custom cursor; it reverts to the foreign app's or desktop's own cursor once the pointer leaves every rt window (cursor ownership stays with that surface on both Wayland and X11), and falls back to plain CursorIcon::Grabbing if the compositor refuses custom cursor images. A cross-window move or tear-out cuts any patch-bay wire that would end up spanning two windows; a wire wholly inside the moved payload travels with it.",
      files: ["crates/rt/src/main.rs", "crates/rt/src/dragdrop.rs", "crates/rt/src/chrome/dragdrop.rs", "crates/rt/src/carry_card.rs", "crates/rt-session/src/lib.rs", "crates/rt-core/src/layout.rs"],
      specs: [
        { label: "Pane drag-and-drop + multi-window design", href: "docs/superpowers/specs/2026-08-24-pane-dragdrop-multiwindow-design.md" },
        { label: "Pane drag-and-drop + multi-window plan", href: "docs/superpowers/plans/2026-08-24-pane-dragdrop-multiwindow.md" },
        { label: "Carry mode + held-pane cursor design", href: "docs/superpowers/specs/2026-08-25-carry-mode-design.md" },
        { label: "Carry mode + held-pane cursor plan", href: "docs/superpowers/plans/2026-08-25-carry-mode.md" }
      ],
      parts: [
        { label: "One process, many windows", status: "done", desc: "App::windows map, WindowId routing, per-window close, process-global PaneId allocation." },
        { label: "Keyboard tear-out", status: "done", desc: "DetachPane/DetachTab (Ctrl+Shift+D/J) into a new window; MoveTabLeft/Right for in-tab-strip reorder." },
        { label: "In-window drag + cues", status: "done", desc: "Pure drop-target resolver + native cue rendering; needs the pane titlebar for pane payloads." },
        { label: "Cross-window drag & tear-out (X11)", status: "done", desc: "Live cross-window cues and drop, gated on inner_position(); wire-cutting on any cross-window move." },
        { label: "Move-to-window menu (Wayland parity)", status: "done", desc: "\"Move Pane to N: title\" context-menu rows send a pane to another open window without drag." },
        { label: "Carry mode (pick up, aim, click to drop)", status: "done", desc: "Ctrl+Shift+M/N pickup (also \"Pick Up Pane\"/\"Pick Up Tab\" menu rows, middle-click a titlebar or tab label, or a Ctrl-held drag-release outside the window) enters carry; every rt window resolves its own hover cues, a left-click commits cross-window on Wayland and X11 alike, Escape/right/middle-click cancels (middle-click is symmetric: it also picks up when idle). Works with titlebars off." },
        { label: "Held-pane cursor card", status: "done", desc: "Pure-RGBA card (accent outline, translucent body, titlebar band, pane aspect ratio) set as the custom cursor during a held-button drag and throughout a carry; reverts on foreign surfaces, falls back to CursorIcon::Grabbing if the platform refuses custom cursor images." }
      ],
      deps: ["rt-session"]
    },

    {
      id: "text-drop", label: "Dropped-in text", layer: "frontend", status: "done",
      tags: ["macOS", "X11", "Wayland"],
      desc: "Text dragged in from ANOTHER application (select in Chrome/Firefox, drag onto a pane, drop) is inserted like a paste \u2014 the feature terminator and gnome-terminal have and Alacritty does not. winit surfaces FILE drops only (WindowEvent::DragEntered carries Vec<PathBuf>; its macOS delegate registers NSFilenamesPboardType alone and refuses everything else), so each platform needs a receiver below winit. macOS is done: an NSDraggingDestination NSView registered for NSPasteboardTypeString, added as a click-through \"glass\" subview of winit's content view (hitTest: returns nil, so mouse/IME/cursor still land on winit's view) writing into an Rc<RefCell<DropInbox>> the run-loop reads in about_to_wait. The pane under the POINTER takes the drop (not the focus) and then becomes the focus; delivery is Session::paste_to_pane, the same per-pane bracketed-paste wrap + end-marker strip feed_paste uses, so it reaches exactly one pane and cannot break out of its own bracket. Both decisions \u2014 which pane, and what bytes \u2014 live in the un-cfg'd textdrop module so Linux CI tests them. X11 is done too, by a different mechanism: winit-x11 speaks XDND but hardcodes text/uri-list, and XDND client messages reach only the window's creating client, so rt names a 1x1 window of its own as the toplevel's XdndProxy and receives the whole exchange there. Wayland is done too, and it is the one that cost something: a client receives drags on a wl_data_device, and rt's clipboard (smithay-clipboard) already owned the only one it may safely have. Mutter answers a client's SECOND get_data_device by unlinking the first into a self-loop -- alive, in no list, never sent `selection` again, so paste dies silently on GNOME with no error and no log. Smithay/cosmic-comp, KWin and wlroots all fan out to every device and would have been fine; three of four is not good enough for a clipboard. So smithay-clipboard's code came in-tree verbatim (MIT) and its EMPTY drag callbacks were filled in: one device, doing clipboard, PRIMARY and drag-and-drop. rt creates no wl_data_device it did not create before the feature existed.",
      files: ["crates/rt/src/textdrop.rs", "crates/rt/src/text_drop_mac.rs", "crates/rt/src/text_drop_x11.rs", "crates/rt/src/wl_clipboard/state.rs", "crates/rt/src/wl_clipboard/dnd.rs", "crates/rt/src/main.rs", "crates/rt/src/chrome/dragdrop.rs", "crates/rt-session/src/lib.rs"],
      links: [
        { label: "Wayland text drop (and why it took the clipboard with it)", href: "docs/wayland-text-drop.md" }
      ],
      parts: [
        { label: "Drop policy (pure, tested)", status: "done", desc: "textdrop::resolve picks the pane under the cursor and refuses tab strips, gutters and open overlays; textdrop::payload normalises CRLF, never delivers a trailing newline, and flattens line breaks when the target has no bracketed paste. The Wayland slice added pick_drop_mime (the accept/reject decision, answering with the SOURCE's own spelling because wl_data_offer.accept/receive match it verbatim), surface_to_physical (surface-local logical coordinates -> physical pixels) and may_finish_drop (the three preconditions on wl_data_offer.finish -- getting it wrong is the invalid_finish protocol error, which tears down rt's whole wl_display). 29 unit tests, run on Linux." },
        { label: "Paste path (one path, not two)", status: "done", desc: "Session::paste_to_pane + pane_bracketed_paste: feed_paste's wrap-and-strip narrowed to the pane the pointer named, never the broadcast set." },
        { label: "macOS receiver", status: "done", desc: "NSDraggingDestination glass subview for NSPasteboardTypeString; file drops still reach winit untouched." },
        { label: "Drop cue", status: "done", desc: "The receiving pane lights up with the same zone fill/border and ghost chip chrome::dragdrop draws for an internal pane drag." },
        { label: "Wayland receiver", status: "done", desc: "On the wl_data_device rt's clipboard already owns -- never a second one (Mutter's get_data_device unlinks the client's existing device, silently killing paste on GNOME; verified in meta-wayland-data-device.c, and against Smithay/KWin/wlroots which all fan out safely). smithay-clipboard 0.7.3 is now in-tree verbatim (MIT, five import lines changed, landed as a behaviour-free commit so the clipboard delta is auditable) with its empty DataDeviceHandler drag stubs filled in; the dependency graph lost one crate and gained none. Copy-only actions, a 3s transfer deadline, and a guarded wl_data_offer.finish. The worker thread wakes the loop through winit's EventLoopProxy, so the cue tracks the pointer instead of waiting on the 100ms idle poll the X11 receiver pays. See docs/wayland-text-drop.md." },
        { label: "X11 receiver", status: "done", desc: "XDND via the protocol's own XdndProxy property: a 1x1 unmapped window on rt's own x11rb connection is named as the toplevel's proxy, so sources send every XDND ClientMessage there (they are sent with mask 0 and reach only the creating client, so no second connection could listen in otherwise). GTK, Qt and Chromium all read XdndProxy. Costs winit's uri-list file drop on X11, which rt never handled." }
      ],
      deps: ["rt-app", "rt-session"]
    },

    /* ---- Chrome & Interaction ---- */
    {
      id: "selection", label: "Text selection", layer: "chrome", status: "done",
      tags: ["v0.3.12"],
      desc: "All the ways you grab text: drag-select with copy-on-release, wrap-aware double-click word and triple-click logical-line select, and the new anchored mode — Shift+click drops a start anchor, you navigate freely (accelerating arrows, scrollbar, Page/Home/End) with the anchor pinned to its content, and a second Shift+click or Enter commits and copies. Ctrl gives a rectangular block. The Wayland CLIPBOARD and PRIMARY backend moved in-tree with the text-drop work (crates/rt/src/wl_clipboard, smithay-clipboard 0.7.3 verbatim under MIT): the same wl_data_device now serves copy, middle-click paste and dragged-in text, because a client cannot safely own two -- see Dropped-in text. The clipboard code paths themselves are byte-identical to what shipped.",
      files: ["crates/rt/src/select.rs", "crates/rt/src/clipboard.rs", "crates/rt/src/wl_clipboard/mod.rs"],
      specs: [{ label: "Anchored selection design", href: "docs/superpowers/specs/2026-07-24-anchored-selection-design.md" }],
      parts: [
        { label: "Drag / word / line select", status: "done", desc: "Copy-on-select to PRIMARY; wrap-aware word and logical-line." },
        { label: "Anchored mode", status: "done", desc: "Shipped v0.3.12: Shift-click anchor → navigate → commit, block via Ctrl." },
        { label: "Clipboard history in titlebar (B)", status: "done", desc: "Shipped v0.3.13: in-memory MRU ring (cap 20, dedup, no disk); a ⎘ N titlebar affordance + Ctrl+Shift+H open a native overlay; picking a clip pastes it and promotes it to CLIPBOARD+PRIMARY." },
        { label: "Drag auto-scroll acceleration (C)", status: "done", desc: "Shipped v0.3.14: drag-select past the pane edge ramps the auto-scroll the longer the edge is held (capped), reusing the arrow-accel curve + prefs; off ⇒ flat 1 line/35ms. Distance ruled out — terminal runs vertically maximized." }
      ],
      deps: ["rt-session"]
    },
    {
      id: "chrome-theme", label: "Chrome design system", layer: "chrome", status: "done",
      tags: ["native chrome", "palette"],
      desc: "One palette, one spacing scale, one row rhythm and one panel shape for every floating panel rt draws: the context menu, the F1 manual, preferences, the colour picker, the clipboard history and the search bar. Colours are DERIVED from the user's own foreground/background/palette rather than hardcoded (forty literals across chrome/*.rs before this, no two panels agreeing), so the chrome belongs to the terminal it floats over; every text role is held to a stated WCAG contrast floor at every scheme rt ships and at both extremes, asserted by unit test. The palette reasons about what is ON SCREEN rather than what is configured: it takes background_opacity, derives the effective background the panel really floats over, and holds every floor against the panel AS COMPOSITED — so a see-through window (0.05 on a Mac with glass behind it) gets a nearly solid panel and a stronger border instead of guarantees stated about a colour that is 95% not there. Panels are rounded rectangles with a hairline edge, built from fill_rect slices so both backends can draw them. A chrome_theme setting (tinted / graphite / contrast) re-derives the whole palette live from the preferences row, so the taste question can be settled side by side rather than one rebuild per guess.",
      files: ["crates/rt/src/chrome/theme.rs", "crates/rt/src/chrome_scale.rs", "crates/rt-config/src/lib.rs"],
      specs: [],
      parts: [
        { label: "Too-tall panels", status: "done", desc: "A panel taller than the window used to be pinned to the top edge with its tail off-screen and no way to reach it. The context menu now scrolls (wheel, Up/Down arrows with Return to pick, or a click on the ▲/▼ cue); the clipboard history scrolls with its selection; preferences clamps its height and shows a thumb; the colour picker fits itself to the window, the SV square giving way first. One pure `plan` decides which rows are on screen, and both the draw and the hit-test read it." },
        { label: "Manual typography", status: "done", desc: "Wrapped continuation lines keep their indent and hang under the description column instead of dumping at column zero — the whole manual is two-column key/description material, so that alone was what made it read as ragged prose. The measure is capped in COLUMNS (84) rather than pixels, UPPERCASE section headings are set bold in the accent, and body lines carry leading." },
        { label: "Predictable pane colours", status: "done", desc: "The same defect as the palette's, one level in: the per-pane titlebar strip, its hairline and the newspaper-column rule derived their tint from the CONFIGURED background. They are now measured against theme::surround — what the composite actually puts on screen — in two regimes with a crossfade between them, so nothing about a nearly-opaque window changes and a sheer one stops washing out. While at most BAR_UNKNOWN_MAX (10%) of the pane is unknown backdrop, the band is the pane body lifted toward the foreground at opacity*(to-from)/(1-from), bit-for-bit what rt drew before — 10% unknown is the point up to which surround is still within FLOOR_EDGE of the configured background for every scheme rt ships, i.e. the composite is not even findable as a different surface, so a lift measured in the configured span still lands where the user asked. Below that the band becomes mix(bg, fg, to) — the titlebar colour an OPAQUE window shows — pulled toward the pane's own background by however much that colour falls short, against surround, of the separation it has on an opaque window. The reported defect (\"the background color in the title bar in OSX is still too bright\") was the first rule applied where the second belongs: on gold-on-black at background_opacity 0.65 the strip came out [71,65,46] over a [43,43,52] body — a gold wash riding on the backdrop's own lift — and now comes out [15,15,18], a tenth of the luminance at slightly BETTER separation (1.368:1 vs 1.365:1). At 0.90, the setting Linux runs at, the fill is identical to the last bit. The fill alpha is capped at the pane's own opacity — the strip may be denser glass, never more than twice the body's density — which is what keeps a fully see-through window free of a titlebar slab. A backend that cannot composite (XRender, PictOp::SRC) keeps the opaque pre-mix rather than being handed an alpha it would draw as a full-strength slab." },
        { label: "Opacity floor follows blur", status: "done", desc: "background_opacity = 0 is reachable while background_blur is on and floored at MIN_OPACITY (0.05) while it is off. A fully transparent BLURRED window is not invisible — the compositor's frosted backdrop is the surface, exactly what Terminal.app shows — and it is the one setting where the colour rt derives chrome from and the colour on screen agree, because rt contributes none. The floor reads the SETTING, not whether blur is really happening: blur is fire-and-forget on X11 and via org_kde_kwin_blur, so that is undecidable on Linux, and a floor that varied with it would differ between the config file, the Preferences row and the key binding. The corner is closed by Settings::enforce_opacity_floor — turning blur off at 0 carries the opacity back up to 0.05 rather than leaving nothing on screen — and the floor only ever lifts. normalize() applies the same rule, so a hand-edited config cannot produce an invisible window either." }
      ],
      deps: ["rt-config"]
    },
    {
      id: "chrome-prefs", label: "Preferences", layer: "chrome", status: "done",
      tags: ["native chrome"],
      desc: "A native (not egui) preferences dialog drawn with the same glyph pipeline as the terminal: toggles, steppers, and section headers over font, appearance, behaviour, scrollback, instruments, the arrow-key acceleration controls and the terminal type (which offers only names this machine has terminfo for). Persists through the rt-config store.",
      files: ["crates/rt/src/chrome/prefs.rs", "crates/rt/src/prefs_model.rs", "crates/rt/src/prefs_native.rs", "crates/rt/src/settings_window.rs"],
      specs: [
        { label: "Native preferences design", href: "docs/superpowers/specs/2026-07-15-native-preferences-design.md" },
        { label: "XRender chrome slice", href: "docs/superpowers/specs/2026-07-14-slice-2-xrender-chrome-design.md" }
      ],
      parts: [
        { label: "Native macOS Settings window", status: "active", desc: "On macOS ⌘, opens a real NSWindow instead of the self-drawn overlay, which is not built there at all: NSSwitch for every toggle, NSSlider for opacity and blur radius, NSStepper for font size / scrollback / arrow-speed cap, NSPopUpButton for the family, preset, chrome-theme, glass-material and TERM cycles, and NSColorWell (so the system NSColorPanel, with its eyedropper and palettes) for foreground, background and the sixteen ANSI colours — the control rt's own colour picker existed only to substitute for. The rows and their FROZEN order still come from chrome::prefs::rows(), the same function the Linux dialog builds from. Nothing in the native path assigns a setting: prefs_native.rs (pure, cfg-free, Linux-tested) turns every control's request into repeated prefs_model::step calls, so the clamps, the opacity floor that rides on the blur toggle, the family skip that refuses a font rt cannot rasterise and the scheme ring that keeps \"custom\" a position are all the model's, once. A popup's items are discovered by WALKING that ring rather than by naming ChromeTheme::ALL a second time, and a slider's travel is probed off the model rather than read from a constant, because the opacity floor moves with the blur toggle. Edits land in prefs_pending and re-arm PREFS_SETTLE, so a sixty-hertz slider drag still costs one reflow and one config.toml write. Awaiting on-screen verification." }
      ],
      deps: ["rt-config", "chrome-theme"]
    },
    {
      id: "chrome-colour", label: "Colour picker", layer: "chrome", status: "done",
      tags: ["native chrome"],
      desc: "A native colour picker for foreground/background/cursor and the 16-colour palette: an SV square plus a hue strip, pointer-driven, writing the chosen RGB straight into the settings. Scheme presets feed the scheme-aware per-pane chrome.",
      files: ["crates/rt/src/chrome/colour_picker.rs"],
      specs: [{ label: "Native colour picker design", href: "docs/superpowers/specs/2026-07-19-native-colour-picker-design.md" }],
      parts: [
        { label: "Presets are non-destructive", status: "done", desc: "Trying a built-in preset used to overwrite foreground/background/palette with nothing holding what was there, and commit_settings persists — so one keypress took the user's colours out of config.toml too (\"I had custom colors set, but when I tried one of the presets, my custom scheme is gone\"). Settings::custom_scheme now remembers the last colours that matched no built-in, and rt_config::scheme_candidates puts them in the cycle as a real \"custom\" entry beside the presets — the same promise term_candidates keeps, that the value in force is always one of the choices. Stepping off custom and back restores fg, bg and the whole palette. The invariant is maintained in one place, Settings::remember_custom, called from every colour write: the preset row, the colour picker's slot write (so the picker cannot be a second route to the same loss — a swatch edited while sitting on a preset becomes the custom scheme there and then), and normalize() on load, which is how a config.toml written by an older rt or by hand arrives with its colours already in the cycle. No custom entry appears for a user who has never had one. The field is last in Settings because Some serialises as a TOML table; an older rt ignores the unknown key and keeps the rest of the file." }
      ],
      deps: ["chrome-prefs", "chrome-theme", "rt-config"]
    },
    {
      id: "chrome-menu", label: "Menu & manual", layer: "chrome", status: "done",
      tags: ["native chrome"],
      desc: "The right-click context menu that drives rt actions, and the built-in F1 manual — both drawn natively. The menu shares its action table with the keymap so a binding and its menu item can never drift apart. On macOS that same table drives two NATIVE renderers instead — the system menu bar, where a Mac user looks for a program's menu, and a real NSMenu on right-click — and rt draws no menu of its own there at all.",
      files: ["crates/rt/src/chrome/menu.rs", "crates/rt/src/chrome/manual.rs", "crates/rt/src/menu.rs", "crates/rt/src/menubar.rs", "crates/rt/src/menubar_model.rs", "crates/rt/src/manual_window.rs"],
      specs: [],
      parts: [
        { label: "macOS menu bar", status: "active", desc: "A real NSMenu in the system menu bar — Shell / Edit / View / Window / Help, plus Settings… in the application menu winit already installs (⌘Q and ⌘H untouched). EVERY one of rt's 49 Actions is up there: the guard test now asserts against Action::ALL (generated by rt-config's actions! macro from the list that declares the enum) rather than against the context menu's subset, so a new variant fails the build until it is filed in a category or excluded by name with a reason. The fourteen that had no menu at all — the patch bay (Shell), the opacity pair (View), pane focus and divider moves (Window) — are filed. Rows, labels and enabled-state come verbatim from menu::rows(), so a click dispatches the same Action a keybinding does via App::apply_action. Chords are real AppKit key equivalents taken from the keymap. Enable/disable is live via -validateMenuItem: against a snapshot the run loop refreshes each turn, which also greys the bar (and kills its key equivalents) while a modal overlay owns the keyboard. The click reaches the loop through winit 0.31's EventLoopProxy::wake_up + proxy_wake_up. The AppKit calls are macOS-only; the STRUCTURE is plain data in menubar_model.rs, unit-tested on Linux like vibrancy_policy.rs. Awaiting on-screen verification." },
        { label: "macOS right-click popup", status: "active", desc: "On macOS rt draws no menu of its own: a right-click pops a real NSMenu, with the system's appearance, shadow, scrolling and keyboard handling. chrome::menu is never reached there because main.rs never sets Active::menu on that target (Linux keeps the self-drawn menu untouched). The rows are menu::rows() verbatim — same order, labels, separators, enable rules and version footer — INCLUDING the three pointer-dependent ones the menu bar cannot have (Open Link, Copy Address, Move Pane to …), each still carrying its MenuPick. The show is deferred one turn with performSelector:withObject:afterDelay:inModes: (common modes, matching winit's own run-loop observer) because popUpMenuPositioningItem: is modal and must not start a nested loop with winit's handler on the stack; the pick comes back via the same EventLoopProxy::wake_up queue the bar uses, and an action row goes through run_menu_bar_action → apply_action. It answers the same suspended gate as the bar, from one shared predicate. popup_model() is plain data in menubar_model.rs and is tested on Linux; the AppKit calls rest on a clean macOS compile." },
        { label: "Native macOS Manual window", status: "active", desc: "On macOS F1 / Help → rt Manual opens an NSScrollView around an NSTextView instead of drawing the manual over the terminal's text — selectable, scrollable, resizable, and searchable with ⌘F (setUsesFindBar:, with the text view claiming the chord itself in performKeyEquivalent: because rt's own ⌘F is the terminal's scrollback search and is greyed while this window is key). The overlay is not built there at all. The typography is NOT re-done: chrome::manual::wrapped(measure_cap()) — the same pure function the Linux overlay draws from — still does the wrapping, the hanging indents, the derived key column and the heading classification, and each wrapped line is set as attributed runs with headings and the key column bold. Editing manual::MANUAL moves both platforms. Awaiting on-screen verification." }
      ],
      deps: ["rt-session", "chrome-theme"]
    },
    {
      id: "chrome-search", label: "Scrollback search", layer: "chrome", status: "done",
      tags: ["Phase 2"],
      desc: "Ctrl+Shift+F opens a find bar over the whole scrollback: case-insensitive substring match, every hit highlighted (current hit brighter), Enter/Shift+Enter to jump, results refreshing live as output streams in. Cell-accurate so highlights line up exactly with the grid.",
      files: ["crates/rt/src/chrome/search.rs"],
      specs: [],
      parts: [],
      deps: ["rt-session", "chrome-theme"]
    },
    {
      id: "instruments", label: "Border instruments", layer: "chrome", status: "done",
      tags: ["gauges"],
      desc: "Live gauges painted on each pane's edge: output flow, CPU heat (blackbody colour), and render latency. Composited into the border and idle-throttled, so they cost nothing when a pane is quiet. Heat sums the CPU time of the pane's whole process subtree; the walk is portable and only its two leaf queries are per-platform (/proc on Linux, proc_pid_rusage + proc_listchildpids on macOS, where the mach-absolute-time units must be converted or an Apple Silicon reading is 41x low).",
      files: ["crates/rt/src/chrome/instruments.rs", "crates/rt/src/cpu_heat.rs"],
      specs: [{ label: "Instrument compositing design", href: "docs/superpowers/specs/2026-07-14-instrument-compositing-design.md" }],
      parts: [],
      deps: ["rt-app"]
    },
    {
      id: "patchbay", label: "Patch-bay", layer: "chrome", status: "done",
      tags: ["pipes"],
      desc: "Wire panes' stdin/stdout/stderr to each other through real named pipes exposed as $RT_IN / $RT_OUT / $RT_ERR. Drag from an edge jack to another pane; the animated wires drawn between panes are the actual bytes in flight.",
      files: ["crates/rt/src/main.rs"],
      specs: [],
      parts: [],
      deps: ["rt-session"]
    },
    {
      id: "columns", label: "Newspaper columns", layer: "chrome", status: "done",
      tags: ["layout"],
      desc: "Flow one pane's output into side-by-side columns (Ctrl+. / Ctrl+,) so a wide screen shows more rows at once, newspaper-style. A re-tiling display mode over a single pane's grid.",
      files: ["docs/COLUMNS.md", "crates/rt/src/main.rs"],
      specs: [{ label: "Columns notes", href: "docs/COLUMNS.md" }],
      parts: [],
      deps: ["rt-engine"]
    },
    {
      id: "tabs-adv", label: "Tabs & layouts UX", layer: "chrome", status: "planned",
      tags: ["Phase 3"],
      desc: "The remaining tab and layout polish from the roadmap. Drag-reorder and detach-to-new-window shipped with multi-window (see Multi-window & drag-and-drop); still open: per-tab close button, tab position (bottom/left/right), switch_to_tab_N, and a launcher for saved layouts.",
      files: ["docs/ROADMAP.md"],
      specs: [{ label: "Roadmap · Phase 3", href: "docs/ROADMAP.md" }],
      parts: [
        { label: "Drag-reorder + detach-to-new-window", status: "done", desc: "Shipped with multi-window/drag-and-drop; see that node." },
        { label: "Per-tab close button", status: "planned", desc: "Close a tab from its label without focusing it first." },
        { label: "Tab position (bottom/left/right)", status: "planned", desc: "Terminator lets the tab bar move off the top edge." },
        { label: "switch_to_tab_N", status: "planned", desc: "Direct jump to tab N by number." }
      ],
      deps: ["rt-session", "layouts", "multiwindow"]
    },
    {
      id: "plugins", label: "Plugins", layer: "chrome", status: "planned",
      tags: ["Phase 4"],
      desc: "A plugin mechanism (or built-in equivalents) for the useful Terminator plugins: logger, custom-commands menu, activity/silence watch, terminalshot, command-finish notify.",
      files: ["docs/ROADMAP.md"],
      specs: [{ label: "Roadmap · Phase 4", href: "docs/ROADMAP.md" }],
      parts: [],
      deps: ["rt-session"]
    },

    /* ---- Session & Model ---- */
    {
      id: "rt-session", label: "rt-session", layer: "control", status: "done",
      tags: ["controller"],
      desc: "The controller that ties the layout tree, the per-pane engine, focus, and broadcast into user actions. Owns the Backend trait (with a mock for headless tests), the broadcast fan-out predicate, per-pane bracketed paste, and the central content_rect that keeps grid, hit-testing, selection, and search in sync.",
      files: ["crates/rt-session"],
      specs: [],
      parts: [
        { label: "Focus & actions", status: "done", desc: "Click/keyboard focus, action dispatch shared with the menu." },
        { label: "Backend trait + mock", status: "done", desc: "Headless-testable seam already present before the engine split." }
      ],
      deps: ["rt-core", "rt-engine"]
    },
    {
      id: "rt-core", label: "rt-core", layer: "control", status: "done",
      tags: ["model"],
      desc: "The pure layout-tree and session model: pane ids, split tree, drag handles, tiling geometry — no I/O, fully headless-testable. The data structures every higher layer manipulates.",
      files: ["crates/rt-core"],
      specs: [],
      parts: [],
      deps: []
    },
    {
      id: "broadcast", label: "Broadcast & groups", layer: "control", status: "done",
      tags: ["Phase 3"],
      desc: "Type once, reach a pane group or every pane. Broadcast off/group/all with a window-border indicator and per-pane colour-coded corner markers; input fans out on the same predicate the paste path uses so it can't drift. Group membership and its delivery both now span every window of the process (a pane torn out of a group into its own window keeps receiving broadcast input); All stays deliberately window-scoped. Remaining polish (a per-pane group titlebar for naming / drag-assignment) is planned.",
      files: ["crates/rt-session/src/lib.rs", "crates/rt/src/main.rs"],
      specs: [],
      parts: [
        { label: "Broadcast off / group / all", status: "done", desc: "Group-scoped input fan-out with a live indicator." },
        { label: "Group broadcast spans windows", status: "done", desc: "Session::write_to_group/paste_to_group (pure, per-session) plus App::broadcast_group_input/_paste (main.rs) walk every OTHER open window so a pane torn out of its group keeps receiving broadcast input; All is unaffected (per-window only, by design). In-process only." },
        { label: "Group titlebar (name / drag-assign)", status: "planned", desc: "Per-pane group header for naming and drag-to-group." }
      ],
      deps: ["rt-session"]
    },
    {
      id: "rt-config", label: "rt-config", layer: "control", status: "done",
      tags: ["settings"],
      desc: "Settings and keybindings with a Terminator-compatible syntax, persisted to ~/.config/rt via serde. Holds opacity/scrim, focus mode, scrollback budget, font, the colour palette, the arrow-accel preferences and the pane $TERM, all normalised and clamped on load. The terminal type resolves RT_TERM → the `term` setting → xterm-256color (frozen by test) for both engines; rt also ships its own honest terminfo source, extra/rt.terminfo, which is groundwork only — nothing sets TERM=rt. macOS builds layer a Command-key set (⌘C/⌘V, ⌘T/⌘W, ⌘D splits, ⌘, ⌘F, ⌘= / ⌘-) on top of the Terminator table without disturbing it — the Linux table is frozen by test, and an unbound ⌘ chord types nothing.",
      files: ["crates/rt-config", "extra/rt.terminfo"],
      specs: [],
      parts: [],
      deps: []
    },
    {
      id: "layouts", label: "Saved layouts", layer: "control", status: "planned",
      tags: ["Phase 3"],
      desc: "Serialize the split tree (serde) with save/load and a launcher, plus a -l CLI option. The existing RT_SPLIT / RT_COLUMNS / RT_TABS hooks become the format seed.",
      files: ["docs/ROADMAP.md"],
      specs: [{ label: "Roadmap · Phase 3", href: "docs/ROADMAP.md" }],
      parts: [],
      deps: ["rt-core"]
    },
    {
      id: "profiles", label: "Profiles", layer: "control", status: "planned",
      tags: ["Phase 4"],
      desc: "Multiple named profiles (colours / font / command / scrollback …), per-pane profile assignment, and profile switching.",
      files: ["docs/ROADMAP.md"],
      specs: [{ label: "Roadmap · Phase 4", href: "docs/ROADMAP.md" }],
      parts: [],
      deps: ["rt-config"]
    },
    {
      id: "ipc", label: "IPC / remotinator", layer: "control", status: "planned",
      tags: ["Phase 4"],
      desc: "A scripting surface (DBus net.tenshu-style, or a Unix socket): new_window/tab, hsplit/vsplit, get/set titles, switch_profile, reload_config — with matching CLI options.",
      files: ["docs/ROADMAP.md"],
      specs: [{ label: "Roadmap · Phase 4", href: "docs/ROADMAP.md" }],
      parts: [],
      deps: ["rt-session"]
    },
    {
      id: "rt-handoff", label: "rt-handoff (wire format)", layer: "control", status: "active",
      tags: ["zero-dep", "wire v1"],
      desc: "The frozen wire format for moving a pane or a whole tab from one rt process to another — including across different rt versions, so a live session survives an rt upgrade. A deliberately zero-dependency crate: a future rt vendors an old copy of itself to check its encoder against an old decoder, which only works while the crate is a self-contained pile of Rust with no build graph behind it. Phase 1 (this crate: frame/TLV/varint plumbing, style/grid/pane/tree encoding, the Hello/Offer/Claim/Adopted/Bye handshake messages, a seeded test-data generator, and a committed golden corpus pinning v1 byte-for-byte) is complete. Phase 2 (fd passing over SCM_RIGHTS, the engine-neutral snapshot bridge) and phase 3 (the four entry points: carry, bulk migrate, keyboard picker, X11 XDND) are not started.",
      files: ["crates/rt-handoff"],
      specs: [{ label: "Cross-instance pane & tab transfer design", href: "docs/superpowers/specs/2026-08-29-cross-instance-pane-transfer-design.md" }],
      parts: [
        { label: "Frame + TLV + varint core", status: "done", desc: "Frame header, tagged-field walker, LEB128 varints — little-endian and architecture-neutral (verified on x86-64 and riscv-64)." },
        { label: "Style / grid / pane / tree encoding", status: "done", desc: "Cell styles (indexed colour stays indexed), scrollback grid, whole-pane snapshot, and the split/tab layout tree." },
        { label: "Handshake messages", status: "done", desc: "Hello/Offer/Claim/Adopted/Bye, forward-compatible: an unknown TLV tag is skipped by its length and reported, never fatal. An unknown message TYPE is an error — the frame header's length is what lets the stream survive it, not the decoder." },
        { label: "Golden corpus (wire v1)", status: "done", desc: "32 committed fixtures spanning panes/trees/messages; every future build must decode and re-encode each one byte-for-byte. Demonstrated to fail when the format changes." },
        { label: "Engine-neutral snapshot bridge (export)", status: "done", desc: "Phase 2a: rt-engine::TermPane::export reads a live in-house-engine pane (grid, scrollback, cursor, modes, style table) into a PaneWire, keeping indexed colours indexed; the vendored-engine arm refuses by name. A pure read under the live lock — no freeze/thaw yet. Real-shell-through-a-real-PTY integration tested, not just fed a Term directly." },
        { label: "fd passing (SCM_RIGHTS) + adopt()", status: "planned", desc: "Phase 2b/2c: build a pane FROM a PaneWire on the receiving side, and move the PTY fd between processes." },
        { label: "Transfer entry points", status: "planned", desc: "Phase 3: carry across instances, bulk migrate, keyboard picker, X11 XDND." }
      ],
      deps: []
    },

    /* ---- Engine Seam ---- */
    {
      id: "rt-engine", label: "rt-engine (seam)", layer: "seam", status: "seam",
      tags: ["agnostic"],
      desc: "The engine seam: engine-agnostic types (Snapshot, SnapCell, CursorShape, Damage) and the pane interface that both rt and rt-mux consume, plus build-feature / RT_ENGINE selection between the in-house engine (default) and the vendored oracle. Names zero alacritty types across rt/rt-mux.",
      files: ["crates/rt-engine"],
      specs: [{ label: "Engine seam contract", href: "docs/engine-seam.md" }],
      parts: [
        { label: "Agnostic snapshot / damage types", status: "done", desc: "The interface the renderer draws from and the harness drives." },
        { label: "RT_ENGINE impl selection", status: "done", desc: "in-house default; RT_ENGINE=alacritty selects the vendored fallback." },
        { label: "Pane export → rt-handoff wire", status: "done", desc: "TermPane::export(pane_uid, scrollback_budget) reads a live vt-term pane's grid/scrollback/cursor/modes/style table into rt-handoff's PaneWire for a cross-process move; the alacritty arm returns a named ExportError::EngineUnsupported. Host-level fields (title, cwd, group, …) are left for rt-session to overlay in phase 2b." },
        { label: "Process-wide scrollback budget", status: "done", desc: "Each per-pane byte cap used to bound only one pane (1 GiB) with no ceiling across all of them — 60 panes meant a 60 GiB worst case. rt_engine::budget::Budget is an owned coordinator (never a static/global — two prior fix rounds removed exactly that): every Vt pane registers a Weak<Mutex<Term>> on spawn, and rebalance() sums live panes' history_bytes and, only once over a 4 GiB process-wide budget, tightens each pane's byte cap PROPORTIONAL to its usage (floored at 2 MiB so a busy neighbour can't starve a quiet pane to zero), applied through the existing set_scrollback→trim_history eviction. Both hosts' frame loops (rt's App::about_to_wait and rt-mux's) call it on a ~1s timer, not per frame. The precise cost claim: rebalance try_locks each pane and SKIPS a contended one rather than waiting, and under budget it short-circuits for free — but a squeeze evicts synchronously on the GUI thread at roughly 39-50us per MiB evicted (measured in release: 62.5 MiB in 3.1ms, 250 MiB in 9.6ms), so try_lock bounds waiting for a lock, not the work done under one. The 60-pane ~8-11us-per-call benchmark used a ~27 MiB corpus and bounds the steady-state bookkeeping only. Restoring the generous caps is hysteretic (only once usage falls below 90% of the budget): a squeeze lands the total at <= budget by construction, so restoring at exactly the budget would sawtooth between squeezed and generous every other tick forever. Proven with a dozen-plus real PTY-backed panes: process-wide total comes under budget after rebalance, and busy panes keep far more history than idle ones. rt-mux runs the in-house VtPane too in a standard build (resolver-2 unifies rt's vtterm-default feature), so its panes register and its loop must rebalance — it now does; before that its registry leaked one Weak per closed pane." }
      ],
      deps: ["vt-term", "vendored-oracle", "rt-handoff"]
    },
    {
      id: "vendored-oracle", label: "Vendored oracle", layer: "seam", status: "seam",
      tags: ["oracle", "fallback"],
      desc: "The forked alacritty_terminal + vte kept in-tree. It plays two roles: the battle-tested differential-testing oracle every in-house behaviour is checked against, and a selectable fallback backend (RT_ENGINE=alacritty) — a permanent escape hatch.",
      files: ["vendor/alacritty_terminal", "vendor/vte", "docs/vendored-engine.md"],
      specs: [{ label: "Vendored engine provenance", href: "docs/vendored-engine.md" }],
      parts: [],
      deps: []
    },

    /* ---- In-house VT Engine ---- */
    {
      id: "vt-parser", label: "vt-parser", layer: "engine", status: "done",
      tags: ["parser"],
      desc: "A clean-room VT500 / Williams state machine (all 14 states + UTF-8) that emits an action stream. Keeps the memchr ground fast path and batched print_str runs, and beats the vte parser it replaces (~1.1–1.17×) — including synchronized updates (DECSET 2026), a gap the differential harness caught that fuzzing alone never would.",
      files: ["crates/vt-parser"],
      specs: [{ label: "vt-parser design", href: "docs/vt-parser-design.md" }],
      parts: [
        { label: "Williams state machine + UTF-8", status: "done", desc: "Byte-identical action stream to vte over 8000+ fuzzed cases." },
        { label: "Performance passes", status: "done", desc: "Alloc-free Params, byte-scan dispatch; verified on x86-64 and riscv-64." }
      ],
      deps: []
    },
    {
      id: "vt-term", label: "vt-term", layer: "engine", status: "done",
      tags: ["Term"],
      desc: "The in-house Term: grid, scrollback, pen/modes, native damage, wide-glyph handling, and reflow — consuming vt-parser's action stream. Matches the vendored oracle cell-for-cell: 0 divergences across 10 000+ generated scripts (every chunk framing) and 0 across 20 000 resize/reflow scripts, on x86-64 and riscv-64.",
      files: ["crates/vt-term"],
      specs: [
        { label: "vt-term design", href: "docs/vt-term-design.md" },
        { label: "vt-term damage design", href: "docs/vt-term-damage-design.md" },
        { label: "Divergence ledger", href: "docs/engine-divergence.md" }
      ],
      parts: [
        { label: "Grid, scroll regions, SGR, modes", status: "done", desc: "Printing/autowrap, DECSTBM, erase, DECSC/DECRC, alt-screen." },
        { label: "Wide characters", status: "done", desc: "WIDE_CHAR / spacer handling matched to the oracle." },
        { label: "Reflow on resize", status: "done", desc: "Grow/shrink both dims incl. wide glyphs + scrollback: 0/20000." },
        { label: "Native damage tracking", status: "done", desc: "Per-line dirty spans + scroll signals; no per-frame full diff." },
        { label: "OSC / DCS & query-report edges", status: "active", desc: "query/report shipped v0.3.15: OSC (title) and query-report (DSR/CPR, DA1/DA2, DECRQM) wired end-to-end — reply bytes proven byte-identical to the oracle by a dedicated 0/4000 differential, and the vtpane reader loop now forwards them to the real PTY so real apps (vim, tmux, vttest) under RT_ENGINE=vtterm actually get answered. Mode coverage widened (observable-state-edges slice, shipped v0.3.16): ANSI IRM (insert mode, 4) and LNM (mode 20, tracked for DECRQM only — a print-stream no-op, matching the oracle), DECSCUSR cursor shape+blink, and the mouse-mode reconciliation (tracking trio + encoding pair mutually exclusive on SET, urgency hints 1042 defaults on) are implemented and 0-divergence verified (widened vtterm_fuzz + vtterm_report, x86-64 AND riscv-64). OSC side-effects (clipboard/hyperlink), DCS, and colon-subparam SGR still unexercised." },
        { label: "Kitty keyboard protocol", status: "done", desc: "Negotiation only, and deliberately narrower than the oracle: CSI ? u query / CSI > u push / CSI < u pop / CSI = u set, with per-screen mode stacks so a full-screen app's flags cannot leak back to the shell. Stored flags are masked to enhancement flag 1 (disambiguate escape codes) — the only one rt's key encoder honours — so the query reply never names a flag rt would ignore. The stack ships over the handoff wire. Recorded in the divergence ledger; not covered by the differential (ScreenState has no keyboard-mode field)." }
      ],
      deps: ["vt-parser"]
    },

    /* ---- Verification ---- */
    {
      id: "vt-conformance", label: "vt-conformance", layer: "verify", status: "done",
      tags: ["differential"],
      desc: "The dev-only conformance harness: a neutral ScreenState, a VtEngine trait implemented by both the oracle and vt-term, a structured escape-sequence fuzzer, a 32-case spec runner (the esctest/vttest role), and a replay corpus. Drives the full differential and the reflow differential to zero, on both architectures, via ci/verify.sh.",
      files: ["crates/vt-conformance", "ci/verify.sh"],
      specs: [
        { label: "Own-engine plan", href: "docs/own-engine-plan.md" },
        { label: "Divergence ledger", href: "docs/engine-divergence.md" }
      ],
      parts: [
        { label: "Chunk-invariance + spec suite", status: "done", desc: "Parser resumes across read boundaries; 32 spec cases pass." },
        { label: "Full + reflow differential", status: "done", desc: "0/10000 grid+cursor+modes+scrollback; 0/20000 resize." },
        { label: "Resize-then-feed differential", status: "active", desc: "feed_resize_feed: spawn → feed → resize → feed AGAIN → observe, added because feed_resize observes right after the resize and can never see corruption a LATER write exposes — exactly the shape of the alt-screen restore crash (fixed same day) that 11,000+ feed_resize scripts couldn't reach. Curated alt-exit/resize/write cases (incl. the exact reported 53→54 dims) are 0-divergence, confirming that crash is closed. The fuzz sweep found a real, narrower residual: 282/3000 (9.4%, verified 1974/20000) — a parked-but-inactive screen's wrapped content (viewport or scrollback) isn't reflowed on a column-count change, only flat-resized at alt-exit, so alacritty (which reflows the inactive grid live at resize time) and vt-term disagree on wrap shape. Not a crash or corruption; closing it is separate reflow work with its own review." },
        { label: "Query/report differential", status: "done", desc: "Shipped v0.3.15: DSR/CPR, DA1/DA2, DECRQM interleaved with mode/cursor mutators; reply streams matched byte-for-byte (DA2 version masked), 0/4000 vs the oracle on x86-64 AND riscv-64. Caught+fixed two real engine divergences (DECSET 1007 default, DECOM homing)." },
        { label: "xtask verify / nightly soak", status: "planned", desc: "Phase 5: cargo xtask verify in CI + coverage-guided soak." }
      ],
      deps: ["vt-term", "vendored-oracle"]
    }
  ],

  roadmap: [
    { id: "p0", kind: "phase",  label: "Phase 0 · Input & essentials",        status: "done" },
    { id: "p1", kind: "phase",  label: "Phase 1 · Chrome, prefs & colours",    status: "done" },
    { id: "p2", kind: "phase",  label: "Phase 2 · Terminal UX parity",         status: "done" },
    { id: "p3", kind: "phase",  label: "Phase 3 · Tabs, layouts, grouping",    status: "active" },
    { id: "p4", kind: "phase",  label: "Phase 4 · Profiles, IPC, plugins",     status: "planned" },

    { id: "h0", kind: "harden", label: "Engine seam established",              status: "done" },
    { id: "h1", kind: "harden", label: "Conformance & oracle harness",         status: "done" },
    { id: "h2", kind: "harden", label: "In-house parser (beats vte)",          status: "done" },
    { id: "h3", kind: "harden", label: "In-house Term (0 divergences)",        status: "done" },
    { id: "h4", kind: "harden", label: "In-house engine wired as default",     status: "done" },
    { id: "h5", kind: "harden", label: "CI xtask verify / nightly soak",       status: "planned" }
  ]
};
