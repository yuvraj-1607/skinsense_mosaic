# CLAUDE.md

Guidance for Claude (or any contributor) working in this repository.

## What this is
SkinSense: a brand-agnostic, static body-care routine app (Body Map, Routine Coach, Smart Cart Advisor). It is deployed to GitHub Pages and has no backend.

## Hard rules
- **Static only.** HTML, CSS and vanilla ES modules. No server, no build-time framework.
- **Brand-agnostic.** No real company, brand, product, retailer or customer names, and no review text, anywhere in code, data, tests or docs. A test enforces part of this.
- **Privacy.** Data stays in the browser (localStorage, IndexedDB). Add no analytics or tracking. Photos never leave the device.
- **Not medical advice.** Keep the persistent disclaimer. Keep "see a dermatologist" guidance for severe, painful or worsening skin.
- **Claude never picks products.** The Claude layer may only return area and concern enums. Product choice happens in `src/logic.js` from `data/catalog.json`. Keep `validateClaudeProfile` strict, and keep its tests.

## Architecture
- `src/logic.js`: pure functions only (no DOM, no fetch). All safety rules live here: matcher, tier caps, intimate and fragrance exclusion, exfoliant scheduling, clash detector, coach rules, reorder maths, `.ics`.
- `src/platform.js`: browser services (storage, IndexedDB photos, file saving, Claude modes).
- `src/app.js`: rendering and events. Escape every value from data with `esc()` before it goes into HTML.
- `data/*.json`: catalog and rules. Behaviour should change by editing data first, code second.

## Commands
- `npm test`: unit tests (Node 20+, `node --test`)
- `npm run build`: copy the app into `docs/`
- `npm run serve`: serve `docs/` on port 8080

## When changing things
- Add or update a test in `tests/logic.test.mjs` for any rule change.
- Keep copy friendly and non-shaming: no streaks, no guilt, and careful outcome wording ("many people notice…").
- Check keyboard access on the body map (Tab, then Enter or Space) and that nothing overflows at 360px width.
- Make small commits with clear messages. Run `npm test && npm run build` before committing.
