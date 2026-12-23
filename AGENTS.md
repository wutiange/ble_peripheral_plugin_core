# @ble-peripheral/plugin-core Guidelines

## Documentation Language / 文档语言

- Git commit messages use a Conventional Commit prefix and a Chinese description. / Git 提交说明使用 Conventional Commit 前缀加中文描述。
- README files are bilingual: `README.md` is Chinese and `README.en.md` is English. Keep both in sync. / README 使用中英文双版本：`README.md` 为中文，`README.en.md` 为英文，修改时需同步。

## Scope

This repository publishes the shared runtime and CLI used by BLE peripheral web
plugins. Keep product-specific BLE commands, device profiles, credentials and
cloud configuration out of this package.

## Layout

- `src/` — TypeScript plugin runtime, generated GATT client and context APIs
- `dist/` — checked-in JavaScript and type declarations consumed by GitHub npm dependencies
- `scripts/` — `plugin-core` CLI, deterministic ZIP packaging and GATT generator
- `test/` — Node test-runner tests
- `README.md` / `README.en.md` — bilingual public API, installation and CLI documentation

## Build and Test

Run from the repository root:

```bash
npm install
npm run build
npm run check
npm test
```

`npm test` rebuilds `dist/` before running `node --test test/*.test.mjs`.
Commit the rebuilt `dist/` together with source changes so pinned GitHub
dependencies remain directly usable.

## CLI Compatibility

- Primary command: `npx @ble-peripheral/plugin-core package`
- GATT generator: `npx @ble-peripheral/plugin-core generate-gatt <profile> <output>`
- Legacy `generate-ble-gatt` bin must remain compatible unless a major-version
  removal is explicitly planned and documented.
- Packaging defaults must stay deterministic and continue writing `SHA256SUMS`
  for every packaged file.
- Plugin ZIPs contain only `plugin.json`, `profile.json`, built `web/` assets and
  `SHA256SUMS`; never include repository README files.
- Packaging must reject malformed manifests or profiles and missing or empty
  runtime entries instead of producing a partially valid archive.
- Runtime GATT validation must keep declared capabilities aligned with property
  bits and reject duplicate characteristic keys or UUIDs.
- Advertising policy validation rejects unsupported fields before forwarding to
  the Android host.

## Versioning and Release

- Keep `package.json` and `package-lock.json` versions in sync.
- Every published change receives a new immutable `vX.Y.Z` tag. Never move or
  reuse a published tag.
- Update `README.md` and CLI help in the same change as behavior changes.
- Consumer plugins pin GitHub dependencies to release tags, so a release must
  pass `npm test` and `npm run check` before tagging.

## Security

- Never commit real passwords, tokens, signing material or device-specific
  credentials.
- Generated ZIPs must not contain source maps unless deliberately documented and
  included in `SHA256SUMS`.
- Keep validation in the CLI layer; do not silently ignore malformed manifests,
  invalid versions or missing built assets.

## Testing

Tests use Node's built-in test runner and live under `test/*.test.mjs`. Cover
runtime behavior, GATT generation, deterministic ZIP creation, checksums,
version validation and CLI command compatibility.
