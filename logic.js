// Pure logic for SkinSense. No DOM, no network: every function takes data in and returns data out,
// so it runs the same in the browser and under `node --test`.

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TIERS = ["gentle", "medium", "strong"];
const PATTERNS = { 1: [2], 2: [1, 4], 3: [0, 2, 4], 4: [0, 2, 4, 6], 5: [0, 1, 3, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

export const tierRank = (t) => TIERS.indexOf(t);
export const tierCap = (sensitivity, rules) => rules.sensitivity_cap[sensitivity] || "medium";
export const byId = (catalog) => new Map(catalog.products.map((p) => [p.id, p]));
export const areaInfo = (areaId, rules) => rules.areas.find((a) => a.id === areaId);
export const concernLabel = (id, rules) => rules.concerns.find((c) => c.id === id)?.label || id;
export const isIntimate = (areaId, rules) => !!areaInfo(areaId, rules)?.intimate;
export const isLeaveOn = (p) => !p.rinse_off && p.type !== "roll-on";
export const isActiveWash = (p) => p.rinse_off && (p.exfoliant || p.strength_tier !== "gentle");
export const doseMl = (p, rules) => p.dose_ml ?? (p.pumps_per_use || 1) * rules.ml_per_pump;

// T1: fragrance and non-intimate-safe products never go on intimate areas.
export function allowedOnArea(p, areaId, rules) {
  if (!p.safe_areas.includes(areaId)) return false;
  if (isIntimate(areaId, rules) && (p.fragrance || !p.intimate_safe)) return false;
  return true;
}

function kindMatches(p, kind) {
  if (kind === "wash") return p.rinse_off;
  if (kind === "leave") return isLeaveOn(p);
  if (kind === "roll-on") return p.type === "roll-on";
  return true;
}

function rankCandidates(list, concern) {
  return [...list].sort((a, b) =>
    tierRank(a.strength_tier) - tierRank(b.strength_tier) ||
    (b.concerns[0] === concern) - (a.concerns[0] === concern) ||
    a.fragrance - b.fragrance ||
    (a.type === "scrub") - (b.type === "scrub"));
}

// T5: pick the lowest strength tier that is effective for the concern and allowed by sensitivity.
export function selectProduct({ area, concern, sensitivity, catalog, rules, exclude = [] }) {
  const cap = tierRank(tierCap(sensitivity, rules));
  const minEff = tierRank(rules.min_effective_tier[concern] || "gentle");
  const kind = rules.primary_kind?.[concern];
  const usable = (p) => p.concerns.includes(concern) && allowedOnArea(p, area, rules) && !exclude.includes(p.id);
  const all = catalog.products.filter(usable);
  let pool = all.filter((p) => kindMatches(p, kind));
  if (!pool.length) pool = all;
  const withinCap = pool.filter((p) => tierRank(p.strength_tier) <= cap && (p.max_uses_per_week?.[sensitivity] ?? 1) > 0);
  if (!withinCap.length) return { product: null, reason: "No product in the catalog is safe for this area at your sensitivity." };
  const effective = rankCandidates(withinCap.filter((p) => tierRank(p.strength_tier) >= minEff), concern);
  let product, belowEffective = false;
  if (effective.length) product = effective[0];
  else {
    belowEffective = true;
    const best = Math.max(...withinCap.map((p) => tierRank(p.strength_tier)));
    product = rankCandidates(withinCap.filter((p) => tierRank(p.strength_tier) === best), concern)[0];
  }
  const rank = tierRank(product.strength_tier);
  const stronger = rankCandidates(pool.filter((p) => tierRank(p.strength_tier) > rank), concern)[0] || null;
  const weaker = rankCandidates(pool.filter((p) => tierRank(p.strength_tier) < rank), concern).reverse()[0] || null;
  const options = pool.filter((p) => p.id !== product.id && p.strength_tier === product.strength_tier && p.type === product.type);
  const sel = { product, tier: product.strength_tier, cap: TIERS[cap], belowEffective, stronger, weaker, options };
  sel.reason = explainTier(sel, concern, sensitivity, rules);
  return sel;
}

export function explainTier(sel, concern, sensitivity, rules) {
  const T = sel.tier[0].toUpperCase() + sel.tier.slice(1);
  const c = concernLabel(concern, rules).toLowerCase();
  if (sel.belowEffective) {
    return `${T} strength, because ${sensitivity} sensitivity caps strength at ${sel.cap}.` +
      (sel.stronger ? ` ${sel.stronger.name} works faster on ${c} but is more likely to sting.` : "");
  }
  let s = `${T} strength: the gentlest option that works well on ${c}.`;
  if (sel.weaker) s += ` ${sel.weaker.name} is milder but often too weak for this.`;
  if (sel.stronger) {
    s += tierRank(sel.stronger.strength_tier) > tierRank(sel.cap)
      ? ` Stronger options are above your ${sensitivity} sensitivity setting.`
      : ` ${sel.stronger.name} is stronger than you need to start.`;
  }
  return s;
}

// T3: frequency per sensitivity, capped for dry or highly sensitive skin.
export function usesPerWeek(p, sensitivity, areaConcerns, rules) {
  let n = p.max_uses_per_week?.[sensitivity] ?? 3;
  const cap = rules.rules.find((r) => r.id === "wash_cap_dry_or_sensitive")?.max_active_wash_uses ?? 3;
  if (isActiveWash(p) && (sensitivity === "high" || areaConcerns.includes("dryness"))) n = Math.min(n, cap);
  return Math.max(0, Math.min(7, n));
}

// T3/T4: a leave-on to pair with a rinse-off product. Never another exfoliant.
export function pickLeaveOn({ area, concern, sensitivity, catalog, rules, pairType, exclude = [] }) {
  const cap = tierRank(tierCap(sensitivity, rules));
  const list = catalog.products.filter((p) =>
    isLeaveOn(p) && !p.exfoliant && allowedOnArea(p, area, rules) && !exclude.includes(p.id) &&
    tierRank(p.strength_tier) <= cap && (p.concerns.includes(concern) || p.concerns.includes("dryness")));
  list.sort((a, b) =>
    b.concerns.includes(concern) - a.concerns.includes(concern) ||
    (b.type === pairType) - (a.type === pairType) ||
    tierRank(a.strength_tier) - tierRank(b.strength_tier));
  return list[0] || null;
}

export function pairWhy(concern) {
  if (concern === "dark_marks" || concern === "bumps")
    return "Keeps working for hours after the shower. A wash touches your skin for about a minute.";
  return "Puts back the moisture that active washes take out, so skin doesn't tighten or flake.";
}

// Spread n uses across the week, avoiding blocked days (same-area exfoliants).
export function spreadDays(n, blocked = []) {
  if (n <= 0) return [];
  const base = PATTERNS[Math.min(n, 7)];
  for (let off = 0; off < 7; off++) {
    const days = base.map((d) => (d + off) % 7).sort((a, b) => a - b);
    if (days.every((d) => !blocked.includes(d))) return days;
  }
  const free = [0, 1, 2, 3, 4, 5, 6].filter((d) => !blocked.includes(d));
  if (free.length <= n) return free;
  const step = free.length / n;
  return Array.from({ length: n }, (_, i) => free[Math.floor(i * step)]);
}

export function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + Math.round(days));
  return d;
}

// T4: bottle lifetime and run-out date.
export function bottleLife(p, uses, rules, start = new Date()) {
  const dose = doseMl(p, rules);
  const totalUses = p.size_ml / dose;
  const weeks = uses > 0 ? totalUses / uses : Infinity;
  return {
    doseMl: dose,
    totalUses: Math.floor(totalUses),
    weeks: Math.round(weeks * 10) / 10,
    weeksAtDaily: Math.round((totalUses / 7) * 10) / 10,
    runOut: Number.isFinite(weeks) ? addDays(start, weeks * 7) : null,
  };
}

function itemWarnings(p, area, rules) {
  const w = [];
  if (p.fragrance) w.push(`Contains fragrance. Keep it off the bikini line and broken skin.`);
  if (p.id.includes("peroxide") || /peroxide/i.test(p.active)) w.push("Can bleach towels and fabric. Use a white towel.");
  if (p.strength_tier === "strong") w.push("Strong product. Patch test on a small area first.");
  if (p.exfoliant && area === "underarms") w.push("Skip it for a day after shaving or waxing.");
  return w;
}

export function buildRoutine(profile, catalog, rules, start = new Date()) {
  const sens = profile.sensitivity || "medium";
  const entries = [];
  for (const a of profile.areas || []) {
    const concerns = (a.concerns || []).filter((c) => (rules.area_concerns[a.area] || []).includes(c));
    if (!concerns.length) continue;
    const items = [];
    const notes = [];
    const push = (product, role, concern, extra = {}) => {
      const found = items.find((i) => i.product.id === product.id);
      if (found) { if (!found.concerns.includes(concern)) found.concerns.push(concern); return found; }
      const it = { product, role, concerns: [concern], ...extra };
      items.push(it);
      return it;
    };
    if (isIntimate(a.area, rules)) {
      const base = catalog.products.find((p) => p.type === "wash" && p.intimate_safe && !p.fragrance);
      if (base) push(base, "base", concerns[0], { why: "Use this here instead of your regular body wash: no fragrance and pH-balanced." });
    }
    const kindOrder = { wash: 0, "roll-on": 1, leave: 2 };
    const ordered = [...concerns].sort((x, y) =>
      (kindOrder[rules.primary_kind?.[x]] ?? 3) - (kindOrder[rules.primary_kind?.[y]] ?? 3) || (x === "dryness") - (y === "dryness"));
    for (const c of ordered) {
      const covering = items.find((i) => i.role !== "base" && isLeaveOn(i.product) && i.product.concerns.includes(c));
      if (covering && rules.primary_kind?.[c] === "leave") { if (!covering.concerns.includes(c)) covering.concerns.push(c); continue; }
      const sel = selectProduct({ area: a.area, concern: c, sensitivity: sens, catalog, rules });
      if (!sel.product) { notes.push(`${concernLabel(c, rules)}: ${sel.reason}`); continue; }
      const it = push(sel.product, "primary", c, { tierReason: sel.reason, options: sel.options });
      if (sel.product.rinse_off && sel.product.pair_with) {
        const existing = items.find((i) => i.role !== "base" && isLeaveOn(i.product) && !i.product.exfoliant);
        const leave = existing ? existing.product : pickLeaveOn({ area: a.area, concern: c, sensitivity: sens, catalog, rules, pairType: sel.product.pair_with });
        if (leave) push(leave, "pair", c, { why: pairWhy(c), pairedWith: it.product.id });
        else notes.push(`No leave-on in the catalog fits ${areaInfo(a.area, rules).label.toLowerCase()} at your sensitivity.`);
      }
    }
    for (const it of items) {
      it.usesPerWeek = usesPerWeek(it.product, sens, concerns, rules);
      it.warnings = itemWarnings(it.product, a.area, rules);
    }
    // T3: never two exfoliants on the same area on the same day.
    const taken = [];
    const exfo = items.filter((i) => i.product.exfoliant).sort((x, y) => y.usesPerWeek - x.usesPerWeek);
    for (const it of exfo) {
      it.days = spreadDays(it.usesPerWeek, taken);
      if (it.days.length < it.usesPerWeek) {
        notes.push(`${it.product.name} reduced to ${it.days.length} times a week so it never shares a day with another exfoliant here.`);
        it.usesPerWeek = it.days.length;
      }
      taken.push(...it.days);
    }
    for (const it of items) if (!it.product.exfoliant) it.days = spreadDays(it.usesPerWeek, []);
    for (const it of items) it.bottle = bottleLife(it.product, it.usesPerWeek, rules, start);
    const hasRinseOff = items.some((i) => i.product.rinse_off && i.role !== "base");
    entries.push({
      area: a.area,
      concerns,
      notes,
      items,
      timelines: concerns.map((c) => ({ concern: c, ...rules.timelines[c] })),
      washOffNote: hasRinseOff && concerns.some((c) => ["dark_marks", "bumps", "tan", "rough_patches"].includes(c)) ? rules.wash_off_note : null,
      scentNotes: a.area === "underarms" && concerns.includes("odour") ? rules.scent_pairing_notes : null,
    });
  }
  return { createdAt: start.getTime(), sensitivity: sens, entries };
}

// Deterministic, offline profile parser.
export function parseDescription(text, rules) {
  const t = ` ${String(text || "").toLowerCase()} `;
  const has = (words, s) => words.some((w) => s.includes(w));
  const clauses = t.split(/[.;,!?\n]| and | but | also | plus /).map((s) => ` ${s.trim()} `).filter((s) => s.trim());
  const P = rules.parser;
  const result = new Map();
  let lastAreas = [];
  let lastConcerns = [];
  const unassigned = new Set();
  for (const cl of clauses) {
    const areas = Object.keys(P.areas).filter((a) => has(P.areas[a], cl));
    const concerns = Object.keys(P.concerns).filter((c) => has(P.concerns[c], cl));
    const useAreas = areas.length ? areas : lastAreas;
    const useConcerns = concerns.length ? concerns : areas.length ? lastConcerns : [];
    if (useConcerns.length && !useAreas.length) useConcerns.forEach((c) => unassigned.add(c));
    for (const a of useAreas) for (const c of useConcerns) {
      if (!(rules.area_concerns[a] || []).includes(c)) continue;
      if (!result.has(a)) result.set(a, new Set());
      result.get(a).add(c);
    }
    if (areas.length) lastAreas = areas;
    if (concerns.length) lastConcerns = concerns;
  }
  let sensitivity = null;
  if (has(P.sensitivity.high, t)) sensitivity = "high";
  else if (has(P.sensitivity.low, t)) sensitivity = "low";
  const perfume = has(P.perfume, t);
  const areas = [...result].map(([area, set]) => ({ area, concerns: [...set], notes: perfume && area === "underarms" ? "wears perfume" : "" }));
  for (const a of areas) a.concerns.forEach((c) => unassigned.delete(c));
  return { areas, sensitivity, perfume, unassigned: [...unassigned] };
}

// Optional Claude layer: the prompt asks for enums only, never products.
export function claudePrompt(text, rules) {
  const areas = rules.areas.map((a) => a.id).join(", ");
  const concerns = rules.concerns.map((c) => c.id).join(", ");
  return `Convert the description into a skin profile. Return JSON only, no prose, no code fences.
Schema: {"areas":[{"area":<one of: ${areas}>,"concerns":[<any of: ${concerns}>]}],"sensitivity":<"low"|"medium"|"high"|null>}
Rules: use only the listed values. Do not name, suggest or invent any product. If unsure, leave it out.
Description: ${JSON.stringify(String(text).slice(0, 1000))}`;
}

function collectProductRefs(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => collectProductRefs(n, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (/product|sku|item|^id$|_id$/i.test(k)) {
        if (typeof v === "string") out.push(v);
        else if (Array.isArray(v)) v.forEach((x) => out.push(typeof x === "string" ? x : x?.id ?? JSON.stringify(x)));
        else if (v && typeof v === "object") out.push(v.id ?? JSON.stringify(v));
      }
      collectProductRefs(v, out);
    }
  }
  return out;
}

// Guard: reject anything outside the enums, and any product id not in the catalog.
export function validateClaudeProfile(raw, rules, catalog) {
  let obj = raw;
  if (typeof raw === "string") {
    const s = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
    try { obj = JSON.parse(s); } catch { return { ok: false, reason: "not_json" }; }
  }
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.areas)) return { ok: false, reason: "bad_shape" };
  const ids = byId(catalog);
  const refs = collectProductRefs(obj);
  if (refs.some((r) => !ids.has(r))) return { ok: false, reason: "unknown_product_id" };
  const areaIds = new Set(rules.areas.map((a) => a.id));
  const concernIds = new Set(rules.concerns.map((c) => c.id));
  const areas = [];
  for (const a of obj.areas) {
    if (!a || !areaIds.has(a.area) || !Array.isArray(a.concerns)) return { ok: false, reason: "bad_area" };
    if (a.concerns.some((c) => !concernIds.has(c))) return { ok: false, reason: "bad_concern" };
    const allowed = a.concerns.filter((c) => rules.area_concerns[a.area].includes(c));
    if (allowed.length) areas.push({ area: a.area, concerns: [...new Set(allowed)], notes: "" });
  }
  const s = obj.sensitivity;
  if (s != null && !["low", "medium", "high"].includes(s)) return { ok: false, reason: "bad_sensitivity" };
  return { ok: true, profile: { areas, sensitivity: s ?? null } };
}

// Smart Cart: clashes with severity and a one-line fix (T1, T5).
export function detectClashes(cart, catalog, rules, sensitivity = "medium") {
  const ids = byId(catalog);
  const lines = cart.map((l) => ({ ...l, p: ids.get(l.id) })).filter((l) => l.p);
  const out = [];
  const areas = [...new Set(lines.map((l) => l.area).filter(Boolean))];
  for (const area of areas) {
    const exWashes = [...new Map(lines.filter((l) => l.area === area && l.p.type === "wash" && l.p.exfoliant).map((l) => [l.p.id, l.p])).values()];
    if (exWashes.length >= 2) out.push({
      severity: "high", code: "two_exfoliating_washes", ids: exWashes.map((p) => p.id), area,
      title: `Two exfoliating washes on ${areaInfo(area, rules)?.label.toLowerCase()}`,
      fix: "Keep one for this area, and use a gentle wash on the other days.",
    });
  }
  for (const area of areas) {
    const here = lines.filter((l) => l.area === area);
    const ex = here.filter((l) => l.p.exfoliant);
    const strong = here.filter((l) => l.p.strength_tier === "strong");
    const pair = ex.flatMap((e) => strong.filter((s) => s.p.id !== e.p.id).map((s) => [e.p, s.p]));
    if (pair.length) out.push({
      severity: "medium", code: "exfoliant_plus_strong", ids: [pair[0][0].id, pair[0][1].id], area,
      title: `Exfoliant and strong active on ${areaInfo(area, rules)?.label.toLowerCase()}`,
      fix: "Alternate them on different days, and add a leave-on cream.",
    });
    if (isIntimate(area, rules)) {
      for (const l of here) {
        if (l.p.fragrance) out.push({
          severity: "high", code: "fragrance_intimate", ids: [l.p.id], area,
          title: `${l.p.name} has fragrance`,
          fix: "Not for the bikini line. Swap for the fragrance-free, pH-balanced wash.",
          swapTo: catalog.products.find((p) => p.type === "wash" && p.intimate_safe && !p.fragrance)?.id,
        });
        else if (!l.p.intimate_safe) out.push({
          severity: "medium", code: "not_intimate_safe", ids: [l.p.id], area,
          title: `${l.p.name} isn't made for the bikini line`,
          fix: "Use it elsewhere, and pick an intimate-safe product for this area.",
        });
      }
    }
  }
  const cap = tierRank(tierCap(sensitivity, rules));
  for (const p of new Map(lines.map((l) => [l.p.id, l.p])).values()) {
    if (tierRank(p.strength_tier) > cap) out.push({
      severity: "medium", code: "above_sensitivity", ids: [p.id],
      title: `${p.name} is stronger than your ${sensitivity} sensitivity setting`,
      fix: "Choose a gentler option, or patch test for a week first.",
    });
  }
  const order = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

export function cartAdvice(cart, catalog, rules, sensitivity = "medium") {
  const ids = byId(catalog);
  const lines = cart.map((l) => ({ ...l, p: ids.get(l.id) })).filter((l) => l.p);
  const tips = [];
  const exRinse = lines.filter((l) => l.p.rinse_off && l.p.exfoliant);
  const hasLeave = lines.some((l) => isLeaveOn(l.p));
  if (exRinse.length && !hasLeave) {
    const l = exRinse[0];
    const area = l.area || l.p.safe_areas[0];
    const leave = pickLeaveOn({ area, concern: l.p.concerns[0], sensitivity, catalog, rules, pairType: l.p.pair_with });
    tips.push({ kind: "pair", addId: leave?.id, text: `${l.p.name} rinses off in a minute. Add a leave-on so the results last.` });
  }
  for (const l of lines) {
    if (l.p.type === "wash" && l.p.lather === "low") {
      const b = bottleLife(l.p, 7, rules);
      if (b.weeksAtDaily < 5) tips.push({
        kind: "value", id: l.p.id,
        text: `${l.p.name} is low-lather: about ${b.weeksAtDaily} weeks at daily use (${l.p.pumps_per_use} pumps a shower). A loofah lets fewer pumps go further.`,
      });
    }
  }
  return tips;
}

// Routine Coach (T3).
export function coachAdvice(checkins, routine, catalog, rules) {
  const C = rules.coach;
  const list = [...checkins].sort((a, b) => a.date - b.date);
  const last = list[list.length - 1];
  const res = { messages: [], adjustments: [], additions: [], pause: false };
  if (!last || !routine) return res;
  const items = routine.entries.flatMap((e) => e.items.map((i) => ({ area: e.area, it: i })));
  const worse2 = list.length >= C.worse_weeks_to_pause && list.slice(-C.worse_weeks_to_pause).every((c) => c.progress === "worse");
  if (worse2) {
    res.pause = true;
    res.messages.push({ level: "danger", text: "Worse two check-ins in a row. Pause all active products (acids, peroxide, scrubs) and keep only a gentle wash and a plain moisturiser. If it isn't settling within a week, or it's painful, see a dermatologist." });
    return res;
  }
  if (last.tightness === "alot" || last.flaking === "alot") {
    const heavy = items.filter(({ it }) => isActiveWash(it.product) && it.usesPerWeek > C.high_irritation_wash_limit);
    for (const { area, it } of heavy) res.adjustments.push({ area, id: it.product.id, from: it.usesPerWeek, to: C.cut_back_to });
    for (const e of routine.entries) {
      const hasActive = e.items.some((i) => isActiveWash(i.product));
      const hasCream = e.items.some((i) => /urea|ceramide/i.test(i.product.active));
      if (hasActive && !hasCream) {
        const cream = catalog.products.find((p) => /urea|ceramide/i.test(p.active) && isLeaveOn(p) && allowedOnArea(p, e.area, rules));
        if (cream) res.additions.push({ area: e.area, id: cream.id });
      }
    }
    res.messages.push({
      level: "warn",
      text: heavy.length
        ? `Your skin barrier is under strain. Cut active washes to 2 or 3 times a week and use a urea or ceramide cream straight after showering.`
        : `Your washes are already at 3 or fewer a week. Try 2, and apply the cream on damp skin straight after showering.`,
    });
  } else if (last.tightness === "some" || last.flaking === "some") {
    res.messages.push({ level: "info", text: "A little tightness is common. Apply your cream within three minutes of showering, while skin is still damp." });
  }
  if (last.progress === "worse") res.messages.push({ level: "warn", text: "Worse this week. Keep the plan gentle and check in again next week. If it's painful or spreading, see a dermatologist." });
  else if (last.progress === "same") res.messages.push({ level: "info", text: "No change yet is normal in the first few weeks. Bumps and breakouts usually shift around weeks 6 to 8; marks take longer." });
  else if (last.progress === "better") res.messages.push({ level: "ok", text: "Good progress. Keep the same pace; using products more often won't make results come faster." });
  return res;
}

export function applyCoach(routine, advice, catalog, rules) {
  const ids = byId(catalog);
  const r = structuredClone(routine);
  for (const e of r.entries) {
    for (const it of e.items) it.product = ids.get(it.product.id) || it.product;
    for (const adj of advice.adjustments.filter((a) => a.area === e.area)) {
      const it = e.items.find((i) => i.product.id === adj.id);
      if (it) { it.previousUses = it.usesPerWeek; it.usesPerWeek = adj.to; it.adjusted = true; }
    }
    for (const add of advice.additions.filter((a) => a.area === e.area)) {
      if (!e.items.some((i) => i.product.id === add.id)) {
        const p = ids.get(add.id);
        e.items.push({ product: p, role: "pair", concerns: [e.concerns[0]], why: pairWhy("dryness"), usesPerWeek: 7, warnings: [], added: true });
      }
    }
    if (advice.pause) for (const it of e.items) if (it.product.exfoliant || it.product.strength_tier !== "gentle") it.paused = true;
    const taken = [];
    for (const it of e.items.filter((i) => i.product.exfoliant && !i.paused).sort((x, y) => y.usesPerWeek - x.usesPerWeek)) {
      it.days = spreadDays(it.usesPerWeek, taken); taken.push(...it.days);
    }
    for (const it of e.items) {
      if (it.paused) it.days = [];
      else if (!it.product.exfoliant) it.days = spreadDays(it.usesPerWeek, []);
      it.bottle = bottleLife(it.product, it.paused ? 0 : it.usesPerWeek, rules, new Date(r.createdAt));
    }
  }
  return r;
}

// Reorder reminders as an .ics calendar file.
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
export function makeICS(events, now = new Date()) {
  const esc = (s) => String(s).replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const stamp = `${ymd(now)}T000000Z`;
  const body = events.map((e, i) => [
    "BEGIN:VEVENT",
    `UID:skinsense-${ymd(e.date)}-${i}-${String(e.title).length}@skinsense.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ymd(e.date)}`,
    `DTEND;VALUE=DATE:${ymd(addDays(e.date, 1))}`,
    `SUMMARY:${esc(e.title)}`,
    `DESCRIPTION:${esc(e.description || "")}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT9H", `DESCRIPTION:${esc(e.title)}`, "END:VALARM",
    "END:VEVENT",
  ].join("\r\n"));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SkinSense//Reorder reminders//EN", "CALSCALE:GREGORIAN", ...body, "END:VCALENDAR"].join("\r\n") + "\r\n";
}

export function reorderList(routine, rules) {
  const seen = new Map();
  for (const e of routine.entries) for (const it of e.items) {
    if (it.paused || !it.usesPerWeek) continue;
    const prev = seen.get(it.product.id);
    const uses = (prev?.uses || 0) + it.usesPerWeek;
    seen.set(it.product.id, { product: it.product, uses, areas: [...(prev?.areas || []), e.area] });
  }
  const start = new Date(routine.createdAt);
  return [...seen.values()].map((x) => {
    const b = bottleLife(x.product, x.uses, rules, start);
    return { ...x, bottle: b, remindOn: b.runOut ? addDays(b.runOut, -rules.coach.reminder_days_before) : null };
  }).sort((a, b) => (a.bottle.runOut || Infinity) - (b.bottle.runOut || Infinity));
}
