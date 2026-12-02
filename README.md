# SkinSense

SkinSense builds a body-care routine one area at a time. You tap the parts of the body that bother you, say what's going on, and get the right strength, how often to use it, what to pair it with, and an honest idea of when results show. A weekly coach adjusts the plan, and a practice cart catches clashes before checkout.

It is a static web app: HTML, CSS and plain JavaScript modules, with no backend. Everything stays in the browser.

> **Not medical advice.** SkinSense gives general routine guidance. If your skin is painful, severe or getting worse, see a dermatologist.

## Screenshots

_Add screenshots of the Body Map, Coach and Smart Cart here (for example `docs/screenshots/map.png`)._

## What it does

**Body Map (core).** An SVG body outline with a front and back view. You can select back, shoulders, arms, underarms, chest and stomach, bikini line and legs, and pick one or more concerns for each. It works by mouse, touch or keyboard (Tab, then Enter or Space). Concerns are picked from a fixed list for each area: breakouts, oily or congested skin, rough bumps, rough elbows or knees, dark marks, tan or dullness, dryness or flaking, odour, ingrown hairs and razor burn. For each area you get:

- the product, its active ingredient and percentage, and what it does
- uses per week with suggested days, never two exfoliants on the same area on the same day
- the leave-on to pair with, and why
- fragrance warnings
- bottle lifetime and run-out date
- a week 2, 6 and 12 "what to expect" timeline

Underarms show scented and unscented options with scent-pairing notes. You can save the routine on the device, open a print view, or save it as an image.

**Routine Coach.** A three-question weekly check-in covers tightness, flaking and progress:
- **Heavy tightness or flaking:** if an active wash is used more than 3 times a week, the coach cuts it to 3 and adds a urea or ceramide cream.
- **"Worse" two weeks in a row:** the coach pauses actives and recommends a dermatologist.

The coach also has a photo timeline for each area, with a before-and-after slider. Photos are kept in IndexedDB on the device only. Reorder reminders work out a run-out date from pumps per use, uses per week and bottle size. You can get an in-app reminder or download an `.ics` calendar file. There are no streaks and no guilt mechanics.

**Smart Cart Advisor.** A mock cart with no payments flags these clashes, each with a severity and a one-line fix:
- two exfoliating washes on the same area
- an exfoliant and a strong active on the same area
- fragrance on an intimate area
- a product that isn't made for an intimate area
- a product stronger than your sensitivity setting

It suggests a leave-on cream when an exfoliant has none, shows uses per week on every line, and flags value problems honestly. For example, a low-lather wash may empty in about 3.6 weeks at daily use.

## Problem themes and the features that solve them

| Theme | Problem | Feature that solves it |
|---|---|---|
| T1 Fragrance clash | Scented washes can't be used on intimate areas, so people juggle a second wash | Matcher excludes fragranced and non-intimate-safe products on the bikini line and adds the fragrance-free, pH-balanced wash there. The cart flags fragrance on an intimate area and offers a one-tap swap. |
| T2 Underarm scent | Scent fades in about 2 hours or clashes with perfume | Underarm card shows the unscented and scented options side by side, a longevity note for each, and scent-pairing guidance. |
| T3 Barrier damage | Daily active washes cause tightness and flaking, and nobody says how often to use them | Uses per week by sensitivity, a cap of 3 a week for dry or highly sensitive skin, suggested days, no two exfoliants on the same day on one area, coach cut-back with urea or ceramide cream, and uses per week on every cart line. |
| T4 Unrealistic expectations | A rinse-off active alone doesn't fade bumps or marks, and low-lather washes run out fast | Every rinse-off exfoliant is paired with a leave-on. Week 2, 6 and 12 timelines use careful wording, and a plain note says wash-off products alone rarely fade marks. Bottle lifetime, reorder dates and low-lather value flags are included. |
| T5 Variant confusion | Overlapping strengths lead to trial and error and irritation | Deterministic matcher picks the lowest effective strength tier within your sensitivity cap. It explains in one line why that strength, and why not a stronger or weaker one. The cart flags anything above your setting. |

## Project structure

```
index.html            App shell
src/logic.js          Pure logic: matcher, rules, parser, Claude guard, clash detector, coach, reorder maths, .ics
src/platform.js       Browser services: localStorage, IndexedDB photos, file saving, optional Claude layer
src/app.js            UI: Body Map, Coach, Smart Cart
src/styles.css        Styles (mobile first, light and dark)
data/catalog.json     Generic, ingredient-based product catalog (18 products)
data/rules.json       Areas, concerns, strength caps, safety rules, timelines, parser keywords
tests/logic.test.mjs  Unit tests (node --test)
scripts/build.mjs     Copies the app into docs/
docs/                 Build output served by GitHub Pages
```

The UI never makes safety decisions itself. It calls `src/logic.js`, which takes data in and returns data out, so every rule is unit-tested.

## Run it locally

```bash
npm test          # 16 unit tests
npm run build     # copies the app into docs/
npm run serve     # http://localhost:8080
```

The app loads its JSON with `fetch`, so open it through a local server rather than straight from the file system.

## Deploy to GitHub Pages

1. Push this repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`, which runs the tests, builds `docs/` and deploys it.

If you'd rather not use Actions, set Pages to **Deploy from a branch**, choose `main` and `/docs`, and commit `docs/` after running `npm run build`.

## Swap the catalog

Replace `data/catalog.json` with your own range. Keep the field names:

`id, name, type (wash | scrub | serum | lotion | cream | roll-on), active, active_pct, what_it_does, concerns[], safe_areas[], intimate_safe, fragrance, fragrance_longevity_note, exfoliant, rinse_off, strength_tier (gentle | medium | strong), max_uses_per_week {low, medium, high}, pair_with, lather, pumps_per_use, size_ml, price`

`dose_ml` is optional. Use it for products that aren't pumped, such as scrubs, roll-ons and serums. Concern and area ids must match `data/rules.json`. Run `npm test` after swapping: the tests check required fields and the safety rules against your data.

## About the Claude layer

The app ships without a free-text box or Claude mode, so every input comes from fixed lists and the app runs fully offline. The groundwork is kept for a future version: `src/logic.js` still has the strict guard `validateClaudeProfile`, which accepts only area and concern values and rejects any unknown product id, along with its unit test. `src/platform.js` has the connection code (inside Claude, your own API key held in memory only, or a proxy URL). Products would still always be chosen in code from `catalog.json`.

## Privacy

- **No tracking and no backend.** Nothing is sent to a server.
- **On the device:** profile, check-ins, cart and reminders are stored in `localStorage`.
- **Photos:** stored in IndexedDB and never uploaded. If the browser blocks storage, they are kept for the visit only and the app says so.

## Limitations

- The catalog is a generic sample. Strength tiers, doses and timelines are reasonable defaults, not clinical data.
- **Bottle lifetimes** assume about 2 ml per pump, or the product's `dose_ml`. Real use varies.
- **Reminders:** in-app reminders show only when the app is open. Use the `.ics` file for real calendar alerts.
- **Inside the Claude artifact viewer:** printing and `.ics` downloads may be blocked. The app offers Save as image, and copies the calendar text to the clipboard instead.

## Disclaimer

SkinSense is not a medical device and does not diagnose or treat any condition. It offers general routine guidance only. Patch test new products. Stop using any product that stings, burns or causes a rash. See a dermatologist if your skin is painful, severe, spreading or getting worse.
