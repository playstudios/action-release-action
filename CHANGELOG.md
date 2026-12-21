## [3.0.0](https://github.com/playstudios/action-release-action/compare/v2.2.1...v3.0.0) (2026-12-21)

### ⚠ BREAKING CHANGES

* runs on node24 (runner v2.328.0+) and requires git 2.31+;
uses semantic-release 24.2.9 with conventionalcommits preset 8 and
semantic-release-monorepo 8.0.2, pinned exactly; no longer runs npm install
in the consumer repository; monorepo: true rejects tag-prefix 'v' and '';
tag-prefix is limited to [A-Za-z0-9._/@+-] without '..', '@{' or '${';
working-directory must exist inside the repository and changelog-file and
git-assets must stay inside it (symlinks resolved); prepare-cmd only accepts
${nextRelease.version|gitTag|type|name} and ${lastRelease.version|gitTag}
and rejects '<%'; merge commits are authored by github-actions[bot]; the
floating major tag is derived from the release result.

### Features

* release v3 with monorepo support, pinned dependencies and node24 ([#63](https://github.com/playstudios/action-release-action/issues/63)) ([76a7713](https://github.com/playstudios/action-release-action/commit/76a77133bf404e3efb8418248715b69522e28867))

## [2.2.1](https://github.com/playstudios/action-release-action/compare/v2.2.0...v2.2.1) (2025-07-14)


### Bug Fixes

* DO-3174: Fix clean up function ([#62](https://github.com/playstudios/action-release-action/issues/62)) ([c9f21ca](https://github.com/playstudios/action-release-action/commit/c9f21caf651e7c51c34a863ba8449011c3c82ebc))

## [2.2.0](https://github.com/playstudios/action-release-action/compare/v2.1.0...v2.2.0) (2024-10-10)


### Features

* add assets to release ([#61](https://github.com/playstudios/action-release-action/issues/61)) ([7fffff6](https://github.com/playstudios/action-release-action/commit/7fffff64cc74e7227c489f0f83ef76aba8f8c2ca))

## [2.1.0](https://github.com/playstudios/action-release-action/compare/v2.0.1...v2.1.0) (2024-10-10)


### Features

* do-1636 add assets to release ([#60](https://github.com/playstudios/action-release-action/issues/60)) ([643d2da](https://github.com/playstudios/action-release-action/commit/643d2daebcca12118011453fafcf85a26df3f94c))

## [2.0.1](https://github.com/playstudios/action-release-action/compare/v2.0.0...v2.0.1) (2024-01-18)


### Bug Fixes

* changed action exit condition to take into account ([90003c2](https://github.com/playstudios/action-release-action/commit/90003c2ec625a13f250e1b9021757136ce42b02f))

## [2.0.0](https://github.com/playstudios/action-release-action/compare/v1.8.0...v2.0.0) (2024-01-18)


### ⚠ BREAKING CHANGES

* forcing major version upgrade to roll out to pipelines gradually

### Features

* upgrading dependencies and migrating to node20. revised changes and fixed dependency errors. ([af549dd](https://github.com/playstudios/action-release-action/commit/af549dd85ff057213022d13a4cd2654d6c323b6c))

## [1.8.0](https://github.com/playstudios/action-release-action/compare/v1.7.0...v1.8.0) (2024-01-17)


### Features

* revert to previous version ([520a114](https://github.com/playstudios/action-release-action/commit/520a114bdc1d3d9bc8c4d4cc0ac0632c5dc1df25))


### Bug Fixes

* move index import after the node dependency import ([e10bcdc](https://github.com/playstudios/action-release-action/commit/e10bcdc56286559682cc0ee39a96d1aa63349d9d))

## [1.7.0](https://github.com/playstudios/action-release-action/compare/v1.6.11...v1.7.0) (2024-01-16)


### Features

* DEP-630 - ESM update. fixes ([9111d5c](https://github.com/playstudios/action-release-action/commit/9111d5c75d8a8d65359c91e1ad820ff63039b560))


### Bug Fixes

* fixed constant import from semantic-release module ([8123269](https://github.com/playstudios/action-release-action/commit/8123269fa3bb5c6a6cada8ee99bbe20799c28af3))

## [1.6.11](https://github.com/playstudios/action-release-action/compare/v1.6.10...v1.6.11) (2023-08-28)


### Bug Fixes

* add param preset: conventionalcommits to plugin commit-analyzer ([#51](https://github.com/playstudios/action-release-action/issues/51)) ([2ea3fc5](https://github.com/playstudios/action-release-action/commit/2ea3fc536aaf42a7d1271bbfd0d5c3cefb6019ac))
* bump semantic release 21.1.1 ([#46](https://github.com/playstudios/action-release-action/issues/46)) ([7d8bf0f](https://github.com/playstudios/action-release-action/commit/7d8bf0f0574fe8ace5aacf32280f558ce1760c56))
* hardcode all plugin version ([#48](https://github.com/playstudios/action-release-action/issues/48)) ([b6580a4](https://github.com/playstudios/action-release-action/commit/b6580a45b4bf6fd87b23bb0081c208a7dfeae6ae))
* hardcode commit-analyzer@9.0.2 ([#47](https://github.com/playstudios/action-release-action/issues/47)) ([03e9e04](https://github.com/playstudios/action-release-action/commit/03e9e04ea5aa88adf816999dcfc0365211e96c68))
* hardcode conventional-changelog-conventionalcommits": "^6.1.0 ([723ebdc](https://github.com/playstudios/action-release-action/commit/723ebdc954d1e98c2c2b4b7119f78b9472083ba0))
* hardcode plugin version in package-lock and package json ([#49](https://github.com/playstudios/action-release-action/issues/49)) ([e3fabc8](https://github.com/playstudios/action-release-action/commit/e3fabc8cebbf586b521242d10499784d40265ec6))
* no need install plugin anymore ([#50](https://github.com/playstudios/action-release-action/issues/50)) ([7419e47](https://github.com/playstudios/action-release-action/commit/7419e47c0b9f16454bac98630754da9d3a05e39d))

## [1.6.10](https://github.com/playstudios/action-release-action/compare/v1.6.9...v1.6.10) (2023-05-23)


### Bug Fixes

* change input parameter to repo-token ([#42](https://github.com/playstudios/action-release-action/issues/42)) ([75007aa](https://github.com/playstudios/action-release-action/commit/75007aa26a5c93361ed907e663c1c9fde650c726))

## [1.6.9](https://github.com/playstudios/action-release-action/compare/v1.6.8...v1.6.9) (2023-05-12)


### Bug Fixes

* add condition to get proper format release ([#40](https://github.com/playstudios/action-release-action/issues/40)) ([80935a2](https://github.com/playstudios/action-release-action/commit/80935a22f0a7a70c86c6b627e6fcb852a5602ece))

## [1.6.8](https://github.com/playstudios/action-release-action/compare/v1.6.7...v1.6.8) (2023-05-12)


### Bug Fixes

* change input naming convention ([#39](https://github.com/playstudios/action-release-action/issues/39)) ([0269bde](https://github.com/playstudios/action-release-action/commit/0269bde12e44f7a2269d142953fc2f4192be4458))

## [1.6.7](https://github.com/playstudios/action-release-action/compare/v1.6.6...v1.6.7) (2023-05-12)


### Bug Fixes

* use tag format from input ([#38](https://github.com/playstudios/action-release-action/issues/38)) ([59ca1f8](https://github.com/playstudios/action-release-action/commit/59ca1f8dbc3ff16e163c33efc905d6c9237235d8))

## [1.6.6](https://github.com/playstudios/action-release-action/compare/v1.6.5...v1.6.6) (2023-05-12)


### Bug Fixes

* only use built-in libs ([#37](https://github.com/playstudios/action-release-action/issues/37)) ([94bd19b](https://github.com/playstudios/action-release-action/commit/94bd19b0169e5c45733c24d972e72ae136f6e83e))

## [1.6.5](https://github.com/playstudios/action-release-action/compare/v1.6.4...v1.6.5) (2023-05-12)


### Bug Fixes

* install all components before run ([#36](https://github.com/playstudios/action-release-action/issues/36)) ([372779c](https://github.com/playstudios/action-release-action/commit/372779c1344dde957eb2c6b8518f852cf3e5fbce))

## [1.6.4](https://github.com/playstudios/action-release-action/compare/v1.6.3...v1.6.4) (2023-05-11)


### Bug Fixes

* install node module when action run ([#35](https://github.com/playstudios/action-release-action/issues/35)) ([4799c09](https://github.com/playstudios/action-release-action/commit/4799c09c7abe418a1970808695d0c3302736ba9e))

## [1.6.3](https://github.com/playstudios/action-release-action/compare/v1.6.2...v1.6.3) (2023-05-11)


### Bug Fixes

* Revert ([0b90456](https://github.com/playstudios/action-release-action/commit/0b90456a092083cbaf63326fe6d45ac3d61bb5cd))

## [1.6.2](https://github.com/playstudios/action-release-action/compare/v1.6.1...v1.6.2) (2023-05-11)


### Bug Fixes

* Update package.json ([ee390e5](https://github.com/playstudios/action-release-action/commit/ee390e5bc2b29f58fca33eb0c7347cdec0bf0b85))

## [1.6.0](https://github.com/playstudios/action-release-action/compare/v1.5.1...v1.6.0) (2023-05-10)


### Features

* changed to Node16 and upgraded versions of semantic release ([6816095](https://github.com/playstudios/action-release-action/commit/6816095578ba13aa13b88c3acd94d5fccca3d3d8))
* changed to Node18 and upgraded to latest versions: ([db5d5d2](https://github.com/playstudios/action-release-action/commit/db5d5d25dc27ebc27efc5e3fbf2c0b294974b69d))
* log current branch ([9493546](https://github.com/playstudios/action-release-action/commit/9493546a14598d6fc0e77427d26e9c9bd79ea310))
* reverted ESM ([422ef88](https://github.com/playstudios/action-release-action/commit/422ef88be7ec917eff75b45db40f84e81a61f02d))
* Upgrade to node16 and fixed dependencies ([07a3355](https://github.com/playstudios/action-release-action/commit/07a3355acadd37b2d2167184a523300b8ad59f9e))
* Upgrade to node16 and fixed dependencies ([8434091](https://github.com/playstudios/action-release-action/commit/84340917b2a329e93a3d5bb8aac915e66a991f0b))


### Bug Fixes

* added missing plugin ([309bca7](https://github.com/playstudios/action-release-action/commit/309bca7382ec8bc5edcb45bfd62d11d7d962ebcc))
* made it fully ES compliant and added missing plugin ([bca5b5d](https://github.com/playstudios/action-release-action/commit/bca5b5dfe6b6ebe304828b3271e080e825d37d58))
* Set the semantic release changelog and generator versions ([2efaa1e](https://github.com/playstudios/action-release-action/commit/2efaa1eec3010a953bbd4bf3a16e6dd24eaecee6))
* Set the semantic release changelog version ([583cb3d](https://github.com/playstudios/action-release-action/commit/583cb3d61cb455b1b168caf1125b5d3ef03d7c26))
* Set the semantic release release generator version ([ae408f7](https://github.com/playstudios/action-release-action/commit/ae408f72b68369fb7d77a4d8394997725124e8ac))

## [1.5.1](https://github.com/playstudios/action-release-action/compare/v1.5.0...v1.5.1) (2022-08-17)

## [1.4.0](https://github.com/playstudios/action-release-action/compare/v1.3.2...v1.4.0) (2021-11-23)


### Features

* allow setting tag format ([#11](https://github.com/playstudios/action-release-action/issues/11)) ([d231007](https://github.com/playstudios/action-release-action/commit/d231007affeb9eb49b4453a136974fad3b63d900))

### [1.3.2](https://github.com/playstudios/action-release-action/compare/v1.3.1...v1.3.2) (2021-11-15)


### Bug Fixes

* get rid of redundant if-else block ([c749e26](https://github.com/playstudios/action-release-action/commit/c749e26b6a6f6cddfcfcf3da4362c9bc0899692f))
* try-catch the checlout stash ([0defc71](https://github.com/playstudios/action-release-action/commit/0defc714a166479b61b12777efc83de92592a779))

### [1.3.1](https://github.com/playstudios/action-release-action/compare/v1.3.0...v1.3.1) (2021-11-15)


### Bug Fixes

* dist file not commited ([a778f72](https://github.com/playstudios/action-release-action/commit/a778f7227153ed597d62fe749997673fa943ba57))

## [1.3.0](https://github.com/playstudios/action-release-action/compare/v1.2.3...v1.3.0) (2021-11-11)


### Features

* allow creating tags / releases within non-js repos ([#8](https://github.com/playstudios/action-release-action/issues/8)) ([d5abc2c](https://github.com/playstudios/action-release-action/commit/d5abc2cb44b6bba9d9e89475e50c4ca31be275d0))

### [1.2.3](https://github.com/playstudios/action-release-action/compare/v1.2.2...v1.2.3) (2021-09-10)


### Bug Fixes

* octokit rest regression ([f0e9a28](https://github.com/playstudios/action-release-action/commit/f0e9a2812c5121f302bdf8f02864583841159202))

### [1.2.2](https://github.com/playstudios/action-release-action/compare/v1.2.1...v1.2.2) (2021-09-06)

### [1.2.1](https://github.com/playstudios/action-release-action/compare/v1.2.0...v1.2.1) (2021-09-06)

## [1.2.0](https://github.com/playstudios/action-release-action/compare/v1.1.0...v1.2.0) (2021-04-15)


### Features

* dep bump creates a patch release ([2679643](https://github.com/playstudios/action-release-action/commit/2679643b309056aca34e8a3e1d4e96390a66fcf5))
* use semantic-release-bot as git user ([0823173](https://github.com/playstudios/action-release-action/commit/0823173b2371545209644c6ffd67dc91cb248ed0))


### Bug Fixes

* git merge git user ([a3c68f2](https://github.com/playstudios/action-release-action/commit/a3c68f20fa42ac2545bb5041e05096cd690df250))

## [1.1.0](https://github.com/playstudios/action-release-action/compare/v1.0.0...v1.1.0) (2020-09-07)


### Features

* support main as default branch ([ed8c1f7](https://github.com/playstudios/action-release-action/commit/ed8c1f77b5b2f81e436e7d942d03be52262a101a))

## 1.0.0 (2020-07-27)


### Features

* init ([9ded981](https://github.com/playstudios/action-release-action/commit/9ded981167a822777faba68ea21ab2c85b198c55))
