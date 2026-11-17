# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.0](https://github.com/chaeyn/maru/compare/v0.4.0...v0.5.0) (2026-11-17)


### Features

* **assistant:** add maru-mail-send skill for approval-gated Gmail send ([a096411](https://github.com/chaeyn/maru/commit/a096411f295f1402b19aacc942c5799ab6b3fcec))
* **assistant:** send email from a bot only after the user approves the draft ([#161](https://github.com/chaeyn/maru/issues/161)) ([35cd80c](https://github.com/chaeyn/maru/commit/35cd80c21216021dbcd139fe890a3c0f9709b611))
* **desktop:** treat mail send as destructive in Approvals ([503be66](https://github.com/chaeyn/maru/commit/503be66066c43abd72cd5c34eb5adf18c903a271))


### Bug Fixes

* **desktop:** composer input stays one line tall while typing ([#159](https://github.com/chaeyn/maru/issues/159)) ([faf07ea](https://github.com/chaeyn/maru/commit/faf07ea769284ad9cdd1884deb713bf07a9ac3f4))
* **desktop:** let composer input grow with typed content ([be3fb01](https://github.com/chaeyn/maru/commit/be3fb01b3337fbb782555264cf658f42830ee8f7))

## [0.4.0](https://github.com/chaeyn/maru/compare/v0.3.0...v0.4.0) (2026-11-17)


### Features

* **desktop:** browse the web in a pane next to the chat ([#143](https://github.com/chaeyn/maru/issues/143)) ([5d2d0f3](https://github.com/chaeyn/maru/commit/5d2d0f3488f611df6b272d7d13406c8e39b1a3d3))
* **desktop:** browser address normalize and suggestion ranking ([8b5056f](https://github.com/chaeyn/maru/commit/8b5056f57dea333d6d379ec71841f307c2fcd9c7))
* **desktop:** browser pane services and view (part of [#119](https://github.com/chaeyn/maru/issues/119)) ([#136](https://github.com/chaeyn/maru/issues/136)) ([9a594c6](https://github.com/chaeyn/maru/commit/9a594c6e8b2c5a5f1c6749b68a40f43c86c8e2fe))
* **desktop:** browser partition, history store, and IPC ([e6a1cd8](https://github.com/chaeyn/maru/commit/e6a1cd8c046df940e73b5db42e205e187c7232cb))
* **desktop:** BrowserView component for pane host ([fea9f84](https://github.com/chaeyn/maru/commit/fea9f8498f64e21fdacb4400f99281cd5101e5b7))
* **desktop:** come back to the same layout after a restart ([#139](https://github.com/chaeyn/maru/issues/139)) ([260c0aa](https://github.com/chaeyn/maru/commit/260c0aabab1198c7a26a347def7ddb2735a5bee5))
* **desktop:** find text in a terminal ([#125](https://github.com/chaeyn/maru/issues/125)) ([87dbfc0](https://github.com/chaeyn/maru/commit/87dbfc059489ab842429c0de62ba481ab4a99ce1))
* **desktop:** find text in a terminal pane ([6bed889](https://github.com/chaeyn/maru/commit/6bed8893e16c818f40f92567a7064aae67acb7ad))
* **desktop:** mount browser panes in the workspace ([37aa874](https://github.com/chaeyn/maru/commit/37aa874b46e4ace06c0efb9b0245944523d973c2))
* **desktop:** move, split, and focus panes from the keyboard ([eb0f005](https://github.com/chaeyn/maru/commit/eb0f005cb2e2e89e32b691fb107f32435f33ffa6))
* **desktop:** move, split, and focus panes from the keyboard ([#138](https://github.com/chaeyn/maru/issues/138)) ([16feed3](https://github.com/chaeyn/maru/commit/16feed32cc142c029cf3d5f4673228c5a1c00849))
* **desktop:** open chat and terminal links in the browser pane ([927acc4](https://github.com/chaeyn/maru/commit/927acc42760b093106f162e40613ff15ddd649f1))
* **desktop:** open links from chat and terminals in the browser pane ([#149](https://github.com/chaeyn/maru/issues/149)) ([64279cc](https://github.com/chaeyn/maru/commit/64279cc88b5c3f182ff2bf356a38550e393859e4))
* **desktop:** pop a pane out into its own window and dock it back ([dd9689b](https://github.com/chaeyn/maru/commit/dd9689bd7f381e543d7b2f5ed4fc68469c923237))
* **desktop:** pop a pane out into its own window and dock it back ([#146](https://github.com/chaeyn/maru/issues/146)) ([b08e1f3](https://github.com/chaeyn/maru/commit/b08e1f3ded853a64e9f482054e3988c57307306d))
* **desktop:** put the chat, terminals, and runs side by side in tiled panes ([#135](https://github.com/chaeyn/maru/issues/135)) ([035111a](https://github.com/chaeyn/maru/commit/035111a8b1367e9260dbfe3f58f58d6ed1564f5e))
* **desktop:** reopen terminals and run views in their panes after a restart ([775953e](https://github.com/chaeyn/maru/commit/775953ef1c35a94f876a681069baa5de00e9ee25))
* **desktop:** reopen terminals and run views in their panes after a restart ([#142](https://github.com/chaeyn/maru/issues/142)) ([36b5ec0](https://github.com/chaeyn/maru/commit/36b5ec03ce6b0c5ffc359698e21e37b1d4c52f66))
* **desktop:** restore workspace layout after restart ([c4075b3](https://github.com/chaeyn/maru/commit/c4075b384a66f77b81b07a644005425106243bbc))
* **desktop:** run workspace actions from the command palette ([d213ebf](https://github.com/chaeyn/maru/commit/d213ebf186cf5b47a6f901cc5cea07e5619cf404))
* **desktop:** run workspace actions from the command palette ([#145](https://github.com/chaeyn/maru/issues/145)) ([0caaaca](https://github.com/chaeyn/maru/commit/0caaacaac4cab11725f5dfbc8e16ece5667fce2f))
* **desktop:** serve installs and updates from public R2 ([dc6b26b](https://github.com/chaeyn/maru/commit/dc6b26b3829108551e42acf0293102399d8729c3))
* **desktop:** tell the owning bot when a run finishes ([ac87713](https://github.com/chaeyn/maru/commit/ac87713370e5d3737b4fa6eea146fbdb333b4ca3))
* **desktop:** tell the owning bot when a run finishes ([#154](https://github.com/chaeyn/maru/issues/154)) ([d6c84d0](https://github.com/chaeyn/maru/commit/d6c84d0423d917b02b7d6ba1ef22c330212db87f))
* **desktop:** tiled panes for chat, terminals, and runs ([a0242fb](https://github.com/chaeyn/maru/commit/a0242fbc3d9ed48efac886d0f58361319aadcbcd)), closes [#114](https://github.com/chaeyn/maru/issues/114)
* **desktop:** update the app automatically from GitHub Releases ([dbe8d9c](https://github.com/chaeyn/maru/commit/dbe8d9c21eeab0847f2966b3118820dbdb0c0923))
* **desktop:** update the desktop app automatically from public R2 releases ([#148](https://github.com/chaeyn/maru/issues/148)) ([ad84936](https://github.com/chaeyn/maru/commit/ad84936ff9f9218e46e4fa34765aad78fc571c74))


### Bug Fixes

* **desktop:** adapt Watching pill in narrow run panes ([5877819](https://github.com/chaeyn/maru/commit/58778192c6f35617a6ac279f3effbf8a07161f38))
* **desktop:** adapt Watching pill in narrow run panes ([#141](https://github.com/chaeyn/maru/issues/141)) ([cbf12cc](https://github.com/chaeyn/maru/commit/cbf12ccd7e3897fb6148b826248a1226cd2ab5a1))
* **desktop:** avoid TS never on window-open handler test ([c10e8a6](https://github.com/chaeyn/maru/commit/c10e8a641f855069f9d85e3ead686b8ded46c206))
* **desktop:** harden New run launch for dash prompts and timeouts ([41747d3](https://github.com/chaeyn/maru/commit/41747d37612ed884e94af692abf805806b17a50d))
* **desktop:** harden New run launch for dash prompts and timeouts ([#131](https://github.com/chaeyn/maru/issues/131)) ([6047226](https://github.com/chaeyn/maru/commit/604722627984b10a4e513c1d2f2c405bcb516d46))
* **desktop:** pass accessibleName on unavailable restored panes ([7aac63c](https://github.com/chaeyn/maru/commit/7aac63cdbeb683cb39bc16a8cb153508f323bfdf))
* **desktop:** relay pane shortcuts from browser guests ([7b5f21d](https://github.com/chaeyn/maru/commit/7b5f21d2e5d162149dbff5d6179ce4b57d0c393a))
* **desktop:** relay pane shortcuts from browser guests ([#140](https://github.com/chaeyn/maru/issues/140)) ([5566f84](https://github.com/chaeyn/maru/commit/5566f843c15b32e60f83521717853bbfc2aee394))
* **desktop:** restore sidebar toggle hits and chat pane scroll ([2d0ee51](https://github.com/chaeyn/maru/commit/2d0ee51bff067691d440898f02cef8b2a133865e))
* **desktop:** restore sidebar toggle hits and chat pane scroll ([#153](https://github.com/chaeyn/maru/issues/153)) ([22d972c](https://github.com/chaeyn/maru/commit/22d972c9f17e25ae710ae2baa506c3234c9433a1))
* release version sync and AppImage FUSE fallback ([#130](https://github.com/chaeyn/maru/issues/130)) ([743ffbe](https://github.com/chaeyn/maru/commit/743ffbeb952f5a3e36c3a64f73c613c8a80fc8e6))
* **release:** keep workspace package versions in sync with tags ([4058ef7](https://github.com/chaeyn/maru/commit/4058ef7988acfa10299ee6028fb214541905a9b1))
* **scripts:** extract AppImage when libfuse2 is missing ([0fcf3e9](https://github.com/chaeyn/maru/commit/0fcf3e90b2bc4e2cba4a5a07134df3d596f1bb62))


### Performance Improvements

* **desktop:** stay lean with many panes open ([e74222a](https://github.com/chaeyn/maru/commit/e74222acec7e47748fe5e99d37f310e4143cb6e8))
* **desktop:** stay lean with many panes open ([#150](https://github.com/chaeyn/maru/issues/150)) ([56f16a6](https://github.com/chaeyn/maru/commit/56f16a63ec0b106d8b8a01b8b0fbc4df09761491))

## [0.3.0](https://github.com/chaeyn/maru/compare/v0.2.1...v0.3.0) (2026-11-16)

### Features

- **desktop:** location-aware runs and terminals API types ([f20d610](https://github.com/chaeyn/maru/commit/f20d6108641c1317a38151bde27b8df5a6324711)), closes [#102](https://github.com/chaeyn/maru/issues/102)
- **desktop:** runs and terminals on this Mac and remote hosts at once ([06c6698](https://github.com/chaeyn/maru/commit/06c6698780d3c2dfe3df3445364d2a163d61e301)), closes [#102](https://github.com/chaeyn/maru/issues/102)
- **desktop:** runs tab lists runs and terminals per location ([ed90c46](https://github.com/chaeyn/maru/commit/ed90c460b221db423abacbe0deeeb44b9582ea01))
- **desktop:** work on this Mac and remote hosts side by side ([#103](https://github.com/chaeyn/maru/issues/103)) ([44f6c42](https://github.com/chaeyn/maru/commit/44f6c425a246fe0c104119b01945cf97c080adfb))
- **desktop:** Workspaces settings for this Mac and remote hosts ([179f350](https://github.com/chaeyn/maru/commit/179f3509598891f4ca90955fc24122714339e237))
- **scripts:** install desktop builds from GitHub Releases ([fe1c3a7](https://github.com/chaeyn/maru/commit/fe1c3a751df37a39f24f6ca89ae8c4eaf8d962cb))

### Bug Fixes

- **desktop:** keep assistant and approvals preload parameter names ([a151fbd](https://github.com/chaeyn/maru/commit/a151fbd5f0547f3031c9169a3eaf6cb28ccc6346)), closes [#102](https://github.com/chaeyn/maru/issues/102)
- **desktop:** review fixes for workspace locations ([0fd2ee2](https://github.com/chaeyn/maru/commit/0fd2ee2857115ef893ef60541f6272c6617fd521)), closes [#102](https://github.com/chaeyn/maru/issues/102)

### Performance Improvements

- **desktop:** lean runtime and safe agent leftover cleanup ([d5f245a](https://github.com/chaeyn/maru/commit/d5f245a0c532e2863671cf719f05e1fd639d4ba6))
- **desktop:** lean runtime and safe agent leftover cleanup ([#107](https://github.com/chaeyn/maru/issues/107)) ([c586f1d](https://github.com/chaeyn/maru/commit/c586f1de2faf485b135f256a449aca5710a2a6d9))

## [0.2.1] - 2026-11-16

### Fixed

- Connect with already-approved scopes when an operator.admin upgrade is pending, with a non-blocking upgrade notice (#100)

## [0.2.0] - 2026-11-16

### Added

- One-line installer from maru.chaeyn.com (#50)
- Gateway connection settings with keychain-stored token (#55)
- Attach to home-server agent runs over SSH (#58)
- Cloudflare Access service token for remote Gateway (#59)
- Pair Maru as an OpenClaw operator device for remote Gateways (#61)
- Fast signed macOS dev builds without notarization (#65)
- Unified chrome with a hiddenInset title bar (#78)
- Resizable sidebar and activity panel (#79)
- Purposeful motion across the desktop UI (#81)
- Per-agent avatar, color, and name (#82)
- View and edit agent memory and profile (#83)
- Turn routines on/off from the Activity panel (#84)
- Reply, copy, edit, regenerate, and react on messages (#85)
- maru-brief skill for morning briefings and new-mail / flow alerts (#86)
- Image thumbnails and lightbox in chat (#87)
- Message queue while a reply is in flight (#88)
- Configurable brief times (#90)
- Hide test and cron sessions from Recent by default (#92)
- Permission, model, and effort controls in the composer (#93)

### Changed

- Docs reframed Maru ULW positioning for on-prem CLI-like bots (#56)

### Fixed

- Name the real connection failure; add main log and `--diag`; run as Maru (#63)
- Remove dead space at the top of the sidebar (#80)

## [0.1.0] - 2026-11-15

### Added

- Initial 0.1.0 shipping packages: desktop, memory-import, openclaw-bridge (#53)
