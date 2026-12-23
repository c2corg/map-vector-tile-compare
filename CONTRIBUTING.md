# Contributing

- Use Node from `mise.toml` (`mise install`), then `npm ci`.
- Before a PR: `npm run lint && npm test && npm run build && npm run e2e`.
- Dependencies are pinned to exact versions, each published at least 7 days ago
  (`.npmrc` `min-release-age=7`); upgrades come through Dependabot.
- Never put data (tile properties, style values, URLs) into the DOM as HTML: use `h()` /
  `textContent` (`src/ui/dom.ts`). ESLint enforces it.
- Every user-facing string goes in `src/i18n/en.ts` **and** `src/i18n/fr.ts` (unit-tested).
- When a Playwright test fails, read `test-results/` and `playwright-report/` first.
