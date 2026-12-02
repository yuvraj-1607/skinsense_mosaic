import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  selectProduct, buildRoutine, allowedOnArea, detectClashes, cartAdvice, bottleLife,
  validateClaudeProfile, parseDescription, coachAdvice, applyCoach, makeICS, spreadDays, usesPerWeek, reorderList,
} from "../src/logic.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog.json", import.meta.url)));
const rules = JSON.parse(readFileSync(new URL("../data/rules.json", import.meta.url)));
const P = Object.fromEntries(catalog.products.map((p) => [p.id, p]));
const start = new Date(2026, 0, 5);

test("catalog has 14-18 products with required fields", () => {
  assert.ok(catalog.products.length >= 14 && catalog.products.length <= 18);
  const fields = ["id", "name", "type", "active", "active_pct", "concerns", "safe_areas", "intimate_safe", "fragrance",
    "exfoliant", "strength_tier", "max_uses_per_week", "pair_with", "lather", "pumps_per_use", "size_ml"];
  for (const p of catalog.products) for (const f of fields) assert.ok(f in p, `${p.id} missing ${f}`);
});

test("matcher picks the gentlest effective tier for each sensitivity (T5)", () => {
  const low = selectProduct({ area: "legs", concern: "bumps", sensitivity: "low", catalog, rules });
  assert.equal(low.tier, "medium");
  assert.equal(low.product.id, "wash-aha-bha-5");
  const high = selectProduct({ area: "legs", concern: "bumps", sensitivity: "high", catalog, rules });
  assert.equal(high.tier, "gentle");
  assert.equal(high.belowEffective, true);
  assert.match(high.reason, /high sensitivity caps strength at gentle/);
  for (const s of ["low", "medium", "high"]) {
    const cap = rules.sensitivity_cap[s];
    for (const c of ["breakouts", "bumps", "dark_marks", "dryness"]) {
      const r = selectProduct({ area: "back", concern: c, sensitivity: s, catalog, rules });
      if (r.product) assert.ok(["gentle", "medium", "strong"].indexOf(r.product.strength_tier) <= ["gentle", "medium", "strong"].indexOf(cap));
    }
  }
});

test("high sensitivity never gets medium or strong products", () => {
  const r = buildRoutine({ sensitivity: "high", areas: [{ area: "back", concerns: ["breakouts"] }, { area: "legs", concerns: ["bumps", "dark_marks"] }, { area: "underarms", concerns: ["odour"] }] }, catalog, rules, start);
  for (const e of r.entries) for (const it of e.items) assert.equal(it.product.strength_tier, "gentle", it.product.id);
});

test("intimate rule: no fragrance on the bikini line, intimate-safe wash added (T1)", () => {
  assert.equal(allowedOnArea(P["wash-salicylic-1"], "bikini", rules), false);
  assert.equal(allowedOnArea(P["wash-intimate-ph"], "bikini", rules), true);
  const r = buildRoutine({ sensitivity: "low", areas: [{ area: "bikini", concerns: ["ingrowns", "dark_marks"] }] }, catalog, rules, start);
  const items = r.entries[0].items;
  assert.ok(items.some((i) => i.product.id === "wash-intimate-ph" && i.role === "base"));
  for (const i of items) { assert.equal(i.product.fragrance, false); assert.equal(i.product.intimate_safe, true); }
});

test("exfoliants get a leave-on pair and never share a day on one area (T3, T4)", () => {
  const r = buildRoutine({ sensitivity: "low", areas: [{ area: "legs", concerns: ["bumps", "ingrowns"] }] }, catalog, rules, start);
  const e = r.entries[0];
  const wash = e.items.find((i) => i.product.id === "wash-aha-bha-5");
  assert.ok(wash);
  assert.ok(e.items.some((i) => i.role === "pair" && !i.product.rinse_off));
  const exDays = e.items.filter((i) => i.product.exfoliant).flatMap((i) => i.days);
  assert.equal(new Set(exDays).size, exDays.length, "two exfoliants on the same day");
  assert.ok(e.washOffNote);
});

test("active washes capped at 3 a week for dry or sensitive skin (T3)", () => {
  assert.ok(usesPerWeek(P["wash-salicylic-05"], "low", ["breakouts"], rules) > 3);
  assert.equal(usesPerWeek(P["wash-salicylic-05"], "low", ["breakouts", "dryness"], rules), 3);
  assert.ok(usesPerWeek(P["wash-salicylic-05"], "high", ["breakouts"], rules) <= 3);
  assert.equal(usesPerWeek(P["lotion-ceramide"], "high", ["dryness"], rules), 7);
});

test("underarm odour offers scented and unscented options with scent notes (T2)", () => {
  const r = buildRoutine({ sensitivity: "low", areas: [{ area: "underarms", concerns: ["odour"] }] }, catalog, rules, start);
  const e = r.entries[0];
  const main = e.items[0];
  assert.equal(main.product.id, "rollon-aha-bha-4-unscented");
  assert.ok(main.options.some((o) => o.id === "rollon-aha-bha-4-scented"));
  assert.ok(e.scentNotes.length >= 3);
});

test("clash detector flags two exfoliating washes, fragrance on intimate area, exfoliant + strong", () => {
  const c = detectClashes([
    { id: "wash-salicylic-1", area: "bikini", qty: 1 },
    { id: "wash-aha-bha-5", area: "legs", qty: 1 },
    { id: "wash-salicylic-05", area: "legs", qty: 1 },
    { id: "scrub-aha-12", area: "legs", qty: 1 },
  ], catalog, rules, "medium");
  const codes = c.map((x) => x.code);
  assert.ok(codes.includes("two_exfoliating_washes"));
  assert.ok(codes.includes("fragrance_intimate"));
  assert.ok(codes.includes("exfoliant_plus_strong"));
  assert.ok(codes.includes("above_sensitivity"));
  assert.equal(c[0].severity, "high");
  assert.ok(c.every((x) => x.fix && x.fix.length < 120));
  assert.deepEqual(detectClashes([{ id: "lotion-ceramide", area: "legs", qty: 1 }], catalog, rules, "medium"), []);
  const apart = detectClashes([{ id: "wash-aha-bha-5", area: "legs", qty: 1 }, { id: "wash-salicylic-1", area: "back", qty: 1 }], catalog, rules, "medium");
  assert.ok(!apart.some((x) => x.code === "two_exfoliating_washes"), "different areas are fine");
});

test("cart suggests a leave-on and flags low-lather value", () => {
  const tips = cartAdvice([{ id: "wash-salicylic-1", area: "back", qty: 1 }], catalog, rules, "medium");
  assert.ok(tips.some((t) => t.kind === "pair" && t.addId));
  assert.ok(tips.some((t) => t.kind === "value" && /weeks at daily use/.test(t.text)));
});

test("reorder maths: lifetime and run-out date", () => {
  const b = bottleLife(P["wash-salicylic-1"], 7, rules, start);
  assert.equal(b.doseMl, 10);
  assert.equal(b.totalUses, 25);
  assert.equal(b.weeks, 3.6);
  assert.equal(b.runOut.getDate(), 30);
  const b2 = bottleLife(P["wash-salicylic-1"], 3, rules, start);
  assert.equal(b2.weeks, 8.3);
  assert.equal(bottleLife(P["wash-salicylic-1"], 0, rules, start).runOut, null);
  const r = buildRoutine({ sensitivity: "medium", areas: [{ area: "back", concerns: ["breakouts"] }] }, catalog, rules, start);
  const list = reorderList(r, rules);
  assert.ok(list[0].remindOn < list[0].bottle.runOut);
  const ics = makeICS([{ title: "Reorder test", date: list[0].remindOn }], start);
  assert.match(ics, /BEGIN:VCALENDAR[\s\S]*DTSTART;VALUE=DATE:\d{8}[\s\S]*END:VCALENDAR/);
});

test("guard: unknown product ids from Claude are rejected", () => {
  const bad = { areas: [{ area: "arms", concerns: ["bumps"], product_id: "miracle-serum-x" }], sensitivity: "low" };
  assert.deepEqual(validateClaudeProfile(bad, rules, catalog), { ok: false, reason: "unknown_product_id" });
  const bad2 = JSON.stringify({ areas: [{ area: "arms", concerns: ["bumps"] }], products: ["made-up-cream"] });
  assert.equal(validateClaudeProfile(bad2, rules, catalog).reason, "unknown_product_id");
  assert.equal(validateClaudeProfile({ areas: [{ area: "face", concerns: ["bumps"] }] }, rules, catalog).ok, false);
  assert.equal(validateClaudeProfile({ areas: [{ area: "arms", concerns: ["wrinkles"] }] }, rules, catalog).ok, false);
  assert.equal(validateClaudeProfile("Sure! here is your routine", rules, catalog).reason, "not_json");
  const good = validateClaudeProfile('```json\n{"areas":[{"area":"arms","concerns":["bumps"]}],"sensitivity":"high"}\n```', rules, catalog);
  assert.equal(good.ok, true);
  assert.deepEqual(good.profile.areas, [{ area: "arms", concerns: ["bumps"], notes: "" }]);
});

test("offline parser maps free text to areas and concerns", () => {
  const p = parseDescription("Rough bumps on my arms and legs, dark marks on my back. My skin is sensitive and I wear perfume, underarms smell by evening", rules);
  const m = Object.fromEntries(p.areas.map((a) => [a.area, a.concerns]));
  assert.ok(m.arms.includes("bumps"));
  assert.ok(m.legs.includes("bumps"));
  assert.ok(m.back.includes("dark_marks"));
  assert.ok(m.underarms.includes("odour"));
  assert.equal(p.sensitivity, "high");
  assert.equal(p.perfume, true);
  assert.deepEqual(parseDescription("", rules).areas, []);
});

test("coach cuts back washes above 3x on heavy flaking and adds a cream; pauses after two worse weeks", () => {
  const r = buildRoutine({ sensitivity: "low", areas: [{ area: "back", concerns: ["breakouts"] }] }, catalog, rules, start);
  const wash = r.entries[0].items.find((i) => i.product.rinse_off);
  assert.ok(wash.usesPerWeek > 3);
  const adv = coachAdvice([{ date: 1, tightness: "none", flaking: "alot", progress: "same" }], r, catalog, rules);
  assert.equal(adv.adjustments[0].to, 3);
  const r2 = applyCoach(r, adv, catalog, rules);
  assert.equal(r2.entries[0].items.find((i) => i.product.id === wash.product.id).usesPerWeek, 3);
  const two = coachAdvice([{ date: 1, progress: "worse", tightness: "none", flaking: "none" }, { date: 2, progress: "worse", tightness: "none", flaking: "none" }], r, catalog, rules);
  assert.equal(two.pause, true);
  assert.match(two.messages[0].text, /dermatologist/);
  const r3 = applyCoach(r, two, catalog, rules);
  assert.ok(r3.entries[0].items.filter((i) => i.product.exfoliant).every((i) => i.paused));
});

test("spreadDays avoids blocked days", () => {
  assert.deepEqual(spreadDays(3, []), [0, 2, 4]);
  const d = spreadDays(3, [0, 2, 4]);
  assert.equal(d.length, 3);
  assert.ok(d.every((x) => ![0, 2, 4].includes(x)));
});

test("brand-agnostic: catalog is generic and ingredient-based", () => {
  const blob = JSON.stringify(catalog) + JSON.stringify(rules);
  assert.ok(!/[™®©]/.test(blob), "no trademark symbols");
  for (const p of catalog.products) {
    assert.ok(!("brand" in p), `${p.id} has a brand field`);
    assert.ok(p.active && p.active.length > 2, `${p.id} names its active ingredient`);
  }
});

test("every concern offered on every area has a safe product at every sensitivity", () => {
  for (const [area, list] of Object.entries(rules.area_concerns)) for (const c of list) for (const s of ["low", "medium", "high"]) {
    const r = selectProduct({ area, concern: c, sensitivity: s, catalog, rules });
    assert.ok(r.product, `${area}/${c}/${s}`);
    assert.ok(rules.timelines[c], `timeline for ${c}`);
  }
});
