# Changelog

## 1.0.0 (2026-11-15)


### Features

* **desktop:** add approvals section and badge to the renderer ([cfd5d08](https://github.com/chaeyn/maru/commit/cfd5d084d28ab7a23167336c4001ce3ee4f06e2a)), closes [#21](https://github.com/chaeyn/maru/issues/21)
* **desktop:** add Electron app skeleton ([a9506ac](https://github.com/chaeyn/maru/commit/a9506acd6383fc2e5f4f40830a2ca3565ebaad6f))
* **desktop:** add Electron app skeleton with npm workspaces and CI ([#10](https://github.com/chaeyn/maru/issues/10)) ([81161bb](https://github.com/chaeyn/maru/commit/81161bb1b8b726a0d1afdb4da48289fafeecf4de))
* **desktop:** approve or deny Gateway approvals in the app ([#24](https://github.com/chaeyn/maru/issues/24)) ([cdd669e](https://github.com/chaeyn/maru/commit/cdd669e1514aa9806247d4c10e938fa9ea307e46))
* **desktop:** expose approvals over the preload bridge ([724bbc0](https://github.com/chaeyn/maru/commit/724bbc0b872247e31deacf7de1da2cb9fa1741b9)), closes [#21](https://github.com/chaeyn/maru/issues/21)
* **desktop:** mount approvals in the app shell ([84969ca](https://github.com/chaeyn/maru/commit/84969ca83d2d706030cf932f2a361ccfa08356ef)), closes [#21](https://github.com/chaeyn/maru/issues/21)
* **desktop:** track Gateway approvals in the main process ([6df8e2e](https://github.com/chaeyn/maru/commit/6df8e2e1f0640ad0e64beb79d5a63f24801f5773)), closes [#21](https://github.com/chaeyn/maru/issues/21)
* **memory-import:** add CLI with private output guards ([72b0cd8](https://github.com/chaeyn/maru/commit/72b0cd86ce4e15a8fbae8f062c1679b30172ff94)), closes [#22](https://github.com/chaeyn/maru/issues/22)
* **memory-import:** add Grok export to OpenClaw memory importer ([#23](https://github.com/chaeyn/maru/issues/23)) ([3d365cc](https://github.com/chaeyn/maru/commit/3d365ccab13902fa1f27f9bb193cf52d19aa72b5))
* **memory-import:** convert exports to USER.md, MEMORY.md and routine plans ([fa58bdd](https://github.com/chaeyn/maru/commit/fa58bdd0c415fc60b0ad4ba4ead52674327e1e5e)), closes [#22](https://github.com/chaeyn/maru/issues/22)
* **memory-import:** parse Grok bot exports and detect secrets ([c122b8d](https://github.com/chaeyn/maru/commit/c122b8dc4fa64f3480149577f543e0de55b1b61f)), closes [#22](https://github.com/chaeyn/maru/issues/22)
* **openclaw-bridge:** add browser entry ([093ee44](https://github.com/chaeyn/maru/commit/093ee4434decd07031ca72ba42184acbe0c61696))
* **openclaw-bridge:** add core bridge and status reducer ([ea826ea](https://github.com/chaeyn/maru/commit/ea826eaba2865aca8149df51be729345fc47c8b5))
* **openclaw-bridge:** add node entry with file device store ([8c545e5](https://github.com/chaeyn/maru/commit/8c545e550903d60dab71ca7f07a75b4a2d586951))
* **openclaw-bridge:** add smoke cli ([804f2fa](https://github.com/chaeyn/maru/commit/804f2fad8f0e71048c234c96adff9b736017dc5a))
* **openclaw-bridge:** add typed gateway bridge package ([#12](https://github.com/chaeyn/maru/issues/12)) ([c49aaba](https://github.com/chaeyn/maru/commit/c49aaba9ee0c6cb95a765bebfc0fa6da92a3fb1f))
* **openclaw-bridge:** emit approval events with requester context ([babf4a7](https://github.com/chaeyn/maru/commit/babf4a798a8b78b3cea4a23315fba9903f6ddd87)), closes [#21](https://github.com/chaeyn/maru/issues/21)
* **openclaw-bridge:** run smoke over the browser transport ([c726244](https://github.com/chaeyn/maru/commit/c7262444f0cb4fe934c8ede137f89c872207866a))
* **openclaw-bridge:** scaffold package with pinned gateway client ([2384a8f](https://github.com/chaeyn/maru/commit/2384a8ff9f9bf436a1ba8d99dac7883dc016c7d9))


### Bug Fixes

* **deps:** bump minimatch to 11.0.1 ([6dce2ea](https://github.com/chaeyn/maru/commit/6dce2ea449271b14abb433fef00b577f48714df0))
* **deps:** bump minimatch to 11.0.1 ([#37](https://github.com/chaeyn/maru/issues/37)) ([ea3cd2f](https://github.com/chaeyn/maru/commit/ea3cd2f24d6246862608db2c35444fe88bec09a1))
* **desktop:** block navigation and permission requests ([972eae8](https://github.com/chaeyn/maru/commit/972eae8288e7cf038a91c3b5620230bacd02db1a))
* **desktop:** download Electron binary on install under npm 11 ([#18](https://github.com/chaeyn/maru/issues/18)) ([5408838](https://github.com/chaeyn/maru/commit/54088384071274f53007e4853e4128698b576348))
* **desktop:** download Electron binary on install under npm 11 script approval ([48b0ea5](https://github.com/chaeyn/maru/commit/48b0ea542f72d5b637b1234d5eff8c71c610a8c1))
* **memory-import:** withhold secrets in every exported field and keep journal dates apart ([b071185](https://github.com/chaeyn/maru/commit/b071185af12114c2623200448f3d148b8d05445e)), closes [#22](https://github.com/chaeyn/maru/issues/22)
* **memory-import:** write the output marker first and resolve paths by basename ([ed9855c](https://github.com/chaeyn/maru/commit/ed9855c4bc9e41a5e7e474bbee489bd58ffdefd6)), closes [#22](https://github.com/chaeyn/maru/issues/22)
* **openclaw-bridge:** declare the approvals cap so live approval events arrive ([45a2891](https://github.com/chaeyn/maru/commit/45a28915ea65541b551719e58faa377e3aa59686)), closes [#21](https://github.com/chaeyn/maru/issues/21)
