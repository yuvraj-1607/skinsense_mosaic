import * as L from "./logic.js";
import { store, photos, saveFile } from "./platform.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const $ = (s, r = document) => r.querySelector(s);
const fmt = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "not set");
const times = (n) => (n >= 7 ? "Every day" : n === 1 ? "Once a week" : n === 2 ? "Twice a week" : `${n} times a week`);
const daysTxt = (ds = []) => (ds.length === 7 ? "every day" : ds.length ? ds.map((d) => L.DAYS[d]).join(", ") : "paused");
const VIEWS = ["map", "coach", "cart"];
const LV = { none: "none", some: "some", alot: "a lot" };
const ROLE = { primary: ["Main treatment", ""], pair: ["Pair with", "pair"], base: ["Base wash", "base"] };
const EXAMPLE = {
  sensitivity: "medium",
  areas: [
    { area: "back", concerns: ["breakouts"], notes: "" },
    { area: "legs", concerns: ["bumps", "dryness"], notes: "" },
    { area: "underarms", concerns: ["odour"], notes: "wears perfume" },
    { area: "bikini", concerns: ["ingrowns"], notes: "" },
  ],
};

const S = {
  catalog: null, rules: null, ids: null, view: "front",
  profile: store.get("profile", null), isExample: false,
  overrides: store.get("overrides", { adjustments: [], additions: [], pause: false }),
  checkins: store.get("checkins", []), advice: store.get("advice", null),
  cart: store.get("cart", null), reminders: store.get("reminders", {}),
  parse: { text: "", msg: null, busy: false, err: "" },
  flash: "", print: false, ci: {}, ciErr: "", checkout: null,
  photoArea: null, photoList: [], photoMsg: "",
};

{
  const areaLabel = (id) => S.rules.areas.find((a) => a.id === id)?.label || id;
  const cLabel = (id) => L.concernLabel(id, S.rules);
  const persistProfile = () => { S.isExample = false; S.profile.createdAt ||= Date.now(); store.set("profile", S.profile); };

  function routine() {
    if (!S.profile?.areas?.length) return null;
    const base = L.buildRoutine(S.profile, S.catalog, S.rules, new Date(S.profile.createdAt || Date.now()));
    return L.applyCoach(base, S.overrides, S.catalog, S.rules);
  }

  // ---------- Body map ----------
  function figure() {
    const sel = new Map(S.profile.areas.map((a) => [a.area, a]));
    const R = (area, shapes) => {
      const info = S.rules.areas.find((x) => x.id === area);
      if (!info.views.includes(S.view)) return "";
      const on = sel.has(area);
      const n = on ? sel.get(area).concerns.length : 0;
      const label = `${info.label}${on ? `, selected, ${n} concern${n === 1 ? "" : "s"}` : ", not selected"}`;
      return `<g class="rg" data-a="area-toggle" data-v="${area}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${esc(label)}"><title>${esc(info.label)}</title>${shapes}</g>`;
    };
    const torsoShape = `<rect x="80" y="86" width="80" height="138" rx="22"/>`;
    return `<svg viewBox="0 0 240 470" role="group" aria-label="Body outline, ${S.view} view. Select areas.">
      <circle class="deco" cx="120" cy="46" r="26"/><rect class="deco" x="109" y="66" width="22" height="22" rx="6"/>
      <circle class="deco" cx="62" cy="266" r="11"/><circle class="deco" cx="178" cy="266" r="11"/>
      <ellipse class="deco" cx="103" cy="447" rx="17" ry="8"/><ellipse class="deco" cx="137" cy="447" rx="17" ry="8"/>
      ${R("legs", `<rect x="88" y="214" width="30" height="226" rx="15"/><rect x="122" y="214" width="30" height="226" rx="15"/>`)}
      ${R("torso", torsoShape)}${R("back", torsoShape)}
      ${R("arms", `<rect x="50" y="100" width="24" height="158" rx="12"/><rect x="166" y="100" width="24" height="158" rx="12"/>`)}
      ${R("shoulders", `<ellipse cx="84" cy="96" rx="23" ry="14"/><ellipse cx="156" cy="96" rx="23" ry="14"/>`)}
      ${R("underarms", `<ellipse cx="87" cy="124" rx="8" ry="13"/><ellipse cx="153" cy="124" rx="8" ry="13"/>`)}
      ${R("bikini", `<path d="M92 204 Q120 218 148 204 L136 244 Q120 252 104 244 Z"/>`)}
      ${S.view === "back" ? `<path d="M120 96 V214" stroke="var(--fig-line)" stroke-width="1.5" stroke-dasharray="4 5" fill="none" pointer-events="none"/>` : ""}
    </svg>`;
  }

  function areaEditors() {
    const ed = S.profile.areas.map((a) => {
      const allowed = S.rules.area_concerns[a.area] || [];
      return `<div class="areaed"><header><h3>${esc(areaLabel(a.area))}</h3>
        <button class="btn icon quiet" data-a="area-remove" data-v="${a.area}" aria-label="Remove ${esc(areaLabel(a.area))}">Remove</button></header>
        <div class="chips" role="group" aria-label="Concerns for ${esc(areaLabel(a.area))}">${allowed.map((c) =>
          `<button class="chip" data-a="concern" data-v="${a.area}|${c}" aria-pressed="${a.concerns.includes(c)}">${esc(cLabel(c))}</button>`).join("")}</div>
        ${a.concerns.length ? "" : `<p class="err">Pick at least one concern for this area.</p>`}</div>`;
    }).join("");
    const rest = S.rules.areas.filter((x) => !S.profile.areas.some((a) => a.area === x.id));
    return (ed || `<div class="empty"><p>No areas yet. Tap the body map, or add an area below.</p></div>`) +
      (rest.length ? `<div class="chips" role="group" aria-label="Add an area">${rest.map((x) =>
        `<button class="chip add" data-a="area-toggle" data-v="${x.id}">+ ${esc(x.label)}</button>`).join("")}</div>` : "");
  }

  function viewMap() {
    const r = routine();
    const sens = S.profile.sensitivity || "medium";
    const sensHelp = { low: "Your skin rarely reacts. Up to strong products are allowed.", medium: "Sometimes reacts. Strength is capped at medium.", high: "Stings or reddens easily. Only gentle products are used." };
    return `<section class="hero band"><div class="wrap">
      <h1>Your body map</h1>
      <p class="muted" style="margin-top:8px;max-width:60ch">Tap the areas that bother you and pick what's going on from the list. You get one routine per area: the right strength, how often to use it, and what to expect.</p>
      ${S.isExample ? `<p class="note n-info" style="margin-top:14px;max-width:640px">This is an example profile. <button class="btn icon quiet" data-a="clear">Start my own</button></p>` : ""}
      <div class="mapgrid">
        <div class="figbox">
          <div class="seg" role="group" aria-label="Body view">
            <button data-a="view" data-v="front" aria-pressed="${S.view === "front"}">Front</button>
            <button data-a="view" data-v="back" aria-pressed="${S.view === "back"}">Back</button>
          </div>
          ${figure()}
          <p class="small muted">${S.view === "front" ? "Front: shoulders, arms, underarms, chest and stomach, bikini line, legs." : "Back: back, shoulders, arms, legs."} Use Tab and Enter to select.</p>
        </div>
        <div class="panel light">
          <div style="display:grid;gap:12px"><h2>Areas and concerns</h2>${areaEditors()}</div>
          <div style="display:grid;gap:8px"><h3 id="sens-h">How sensitive is your skin?</h3>
            <div class="seg" role="group" aria-labelledby="sens-h">${["low", "medium", "high"].map((s) =>
              `<button data-a="sens" data-v="${s}" aria-pressed="${sens === s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join("")}</div>
            <p class="small muted">${sensHelp[sens]}</p></div>

        </div>
      </div></div></section>
      <section class="band"><div class="wrap" style="display:grid;gap:20px">${r ? (S.print ? printSheet(r) : routineView(r)) :
        `<div class="empty"><h2>Your routine appears here</h2><p class="muted">Select an area on the body map and pick a concern.</p></div>`}</div></section>`;
  }

  function weekTable(r) {
    const rows = r.entries.flatMap((e) => e.items.map((it) => ({ e, it })));
    return `<div class="scroll"><table class="week"><caption class="sr">Weekly schedule. Coral dots are exfoliants.</caption>
      <thead><tr><th scope="col">Product and area</th>${L.DAYS.map((d) => `<th scope="col">${d}</th>`).join("")}</tr></thead><tbody>
      ${rows.map(({ e, it }) => `<tr><th scope="row" style="font-weight:500">${esc(it.product.name)} <span class="muted small">· ${esc(areaLabel(e.area))}</span></th>
        ${L.DAYS.map((_, i) => `<td>${(it.days || []).includes(i) ? `<span class="dot ${it.product.exfoliant ? "ex" : ""}" role="img" aria-label="Use"></span>` : ""}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div>`;
  }

  function itemView(e, it) {
    const p = it.product;
    const [roleTxt, roleCls] = ROLE[it.role] || ROLE.primary;
    const b = it.bottle;
    return `<div class="item">
      <div class="row" style="justify-content:space-between"><strong style="font-size:18px">${esc(p.name)}</strong><span class="tag ${roleCls}">${roleTxt}</span></div>
      <p class="small muted">${esc(p.active)}${p.active_pct ? ` · ${esc(p.active_pct)}%` : ""} · ${esc(p.type)}${p.fragrance ? " · scented" : " · fragrance-free"}</p>
      <p>${esc(p.what_it_does)}</p>
      <dl class="dose">
        <dt>Use</dt><dd>${it.paused ? "<b>Paused by your coach</b>" : `<b>${times(it.usesPerWeek)}</b> · ${daysTxt(it.days)}`}${it.adjusted ? ` <span class="tag">Coach: was ${it.previousUses} a week</span>` : ""}${it.added ? ` <span class="tag">Added by coach</span>` : ""}</dd>
        ${it.tierReason ? `<dt>Strength</dt><dd>${esc(it.tierReason)}</dd>` : ""}
        ${it.why ? `<dt>Why</dt><dd>${esc(it.why)}</dd>` : ""}
        <dt>Bottle</dt><dd>${b && b.runOut ? `About <span class="nowrap">${b.weeks} weeks</span> (${b.totalUses} uses of ${b.doseMl} ml). Runs out around <span class="nowrap">${fmt(b.runOut)}</span>.` : "Not in use."}</dd>
      </dl>
      ${(it.warnings || []).map((w) => `<p class="note n-warn">${esc(w)}</p>`).join("")}
      ${p.fragrance_longevity_note ? `<p class="small"><b>Scent:</b> ${esc(p.fragrance_longevity_note)}</p>` : ""}
      ${it.options?.length && e.area === "underarms" ? `<p class="small" style="font-weight:700">Same strength, other option</p><div class="opts">${it.options.map((o) =>
        `<div class="opt"><b>${esc(o.name)}</b><br>${esc(o.fragrance_longevity_note || o.what_it_does)}</div>`).join("")}</div>` : ""}
    </div>`;
  }

  function routineView(r) {
    return `<div class="row" style="justify-content:space-between;align-items:end">
        <div><h2>Your weekly routine</h2><p class="muted" style="margin-top:6px">Started ${fmt(S.profile.createdAt || Date.now())} · ${esc(r.sensitivity)} sensitivity${S.overrides.adjustments.length || S.overrides.additions.length || S.overrides.pause ? " · adjusted by your coach" : ""}</p></div>
        <div class="row noprint"><button class="btn primary" data-a="save-routine">Save routine</button><button class="btn quiet" data-a="print-toggle">Print view</button><button class="btn quiet" data-a="save-image">Save as image</button></div>
      </div>
      ${S.flash ? `<p class="note n-ok" role="status">${esc(S.flash)}</p>` : ""}
      ${weekTable(r)}
      <div class="labels">${r.entries.map((e) => `<article class="area" aria-label="${esc(areaLabel(e.area))} routine">
        <header><h3>${esc(areaLabel(e.area))}</h3><span>${esc(e.concerns.map(cLabel).join(" · "))}</span></header>
        ${e.items.map((it) => itemView(e, it)).join("")}
        ${e.washOffNote ? `<div class="item"><p class="note n-warn">${esc(e.washOffNote)}</p></div>` : ""}
        ${e.scentNotes ? `<div class="item"><p style="font-weight:700">Scent pairing</p><ul style="margin:0;padding-left:20px">${e.scentNotes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}
        ${e.notes.map((n) => `<div class="item"><p class="note n-info">${esc(n)}</p></div>`).join("")}
        ${e.timelines.map((t) => `<div class="tl" aria-label="What to expect for ${esc(cLabel(t.concern))}">
          <div><b>${esc(cLabel(t.concern))}: week 2</b>${esc(t.w2)}</div><div><b>Week 6</b>${esc(t.w6)}</div><div><b>Week 12</b>${esc(t.w12)}</div></div>`).join("")}
      </article>`).join("")}</div>`;
  }

  function printSheet(r) {
    return `<div class="row noprint"><button class="btn primary" data-a="print-now">Print</button><button class="btn quiet" data-a="print-toggle">Back to routine</button></div>
      ${S.flash ? `<p class="note n-info noprint" role="status">${esc(S.flash)}</p>` : ""}
      <div class="sheet"><h2>SkinSense weekly routine</h2><p>Started ${fmt(S.profile.createdAt || Date.now())} · ${esc(r.sensitivity)} sensitivity</p>
      ${r.entries.map((e) => `<div><h3>${esc(areaLabel(e.area))}: ${esc(e.concerns.map(cLabel).join(", ").toLowerCase())}</h3>
        <ul>${e.items.map((it) => `<li><b>${esc(it.product.name)}</b> (${esc(it.product.active_pct)}% ${esc(it.product.active)}): ${it.paused ? "paused" : `${times(it.usesPerWeek).toLowerCase()}, ${daysTxt(it.days)}`}</li>`).join("")}</ul>
        ${e.washOffNote ? `<p>${esc(e.washOffNote)}</p>` : ""}</div>`).join("")}
      <p style="font-size:13px">Not medical advice. If your skin is painful, severe or getting worse, see a dermatologist.</p></div>`;
  }

  function wrapText(ctx, text, maxW) {
    const words = String(text).split(" "), lines = [];
    let line = "";
    for (const w of words) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
    if (line) lines.push(line);
    return lines;
  }

  async function saveImage(r) {
    const W = 1080, pad = 64, c = document.createElement("canvas"), ctx = c.getContext("2d");
    const font = (s, w = 400) => `${w} ${s}px "Schibsted Grotesk", system-ui, sans-serif`;
    const ops = [];
    let y = pad;
    const add = (text, size, weight, color = "#121a1c", gap = 8) => {
      ctx.font = font(size, weight);
      for (const l of wrapText(ctx, text, W - pad * 2)) { ops.push({ l, size, weight, color, y: y + size }); y += size * 1.3; }
      y += gap;
    };
    add("SkinSense weekly routine", 52, 800, "#0f4b53", 4);
    add(`Started ${fmt(S.profile.createdAt || Date.now())} · ${r.sensitivity} sensitivity`, 26, 400, "#4b5a5e", 24);
    for (const e of r.entries) {
      add(`${areaLabel(e.area)}: ${e.concerns.map(cLabel).join(", ").toLowerCase()}`, 34, 800, "#121a1c", 6);
      for (const it of e.items) add(`• ${it.product.name}: ${it.paused ? "paused" : `${times(it.usesPerWeek).toLowerCase()}, ${daysTxt(it.days)}`}`, 26, 400, "#121a1c", 2);
      y += 18;
    }
    add("Not medical advice. See a dermatologist if your skin is painful, severe or getting worse.", 22, 400, "#4b5a5e", 0);
    c.width = W; c.height = Math.ceil(y + pad);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, c.height);
    ctx.fillStyle = "#0f4b53"; ctx.fillRect(0, 0, W, 16);
    for (const o of ops) { ctx.font = font(o.size, o.weight); ctx.fillStyle = o.color; ctx.fillText(o.l, pad, o.y); }
    const blob = await new Promise((res) => c.toBlob(res, "image/png"));
    const out = await saveFile("skinsense-routine.png", blob);
    S.flash = out.ok ? "Image saved." : out.code === "declined" ? "Save cancelled." : "Saving files isn't available here. Try the print view instead.";
  }

  // ---------- Coach ----------
  function viewCoach() {
    const r = routine();
    if (!r) return `<section class="hero band"><div class="wrap"><h1>Routine coach</h1></div></section>
      <section class="band"><div class="wrap"><div class="empty"><h2>Build a routine first</h2><p class="muted">The coach checks in weekly and adjusts your plan.</p><a class="btn primary" href="#map">Go to body map</a></div></div></section>`;
    const q = (key, label, opts) => `<div class="q"><span id="q-${key}" style="font-weight:500">${label}</span><div class="qs" role="group" aria-labelledby="q-${key}">${opts.map(([v, t]) =>
      `<button data-a="ci" data-v="${key}|${v}" aria-pressed="${S.ci[key] === v}">${t}</button>`).join("")}</div></div>`;
    const list = L.reorderList(r, S.rules);
    const adv = S.advice;
    return `<section class="hero band"><div class="wrap"><h1>Routine coach</h1>
      <p class="muted" style="margin-top:8px;max-width:60ch">A quick weekly check-in. Your plan adjusts to how your skin feels. No streaks, no pressure; skip a week whenever you like.</p></div></section>
      <section class="band"><div class="wrap grid2">
      <div class="card"><h2>This week's check-in</h2>
        ${q("tightness", "Does your skin feel tight?", [["none", "Not at all"], ["some", "Some"], ["alot", "A lot"]])}
        ${q("flaking", "Any white flaking?", [["none", "None"], ["some", "Some"], ["alot", "A lot"]])}
        ${q("progress", "Compared with last week", [["better", "Better"], ["same", "Same"], ["worse", "Worse"]])}
        <div class="row"><button class="btn primary" data-a="ci-submit">Save check-in</button></div>
        ${S.ciErr ? `<p class="err">${esc(S.ciErr)}</p>` : ""}
        ${adv ? adv.messages.map((m) => `<p class="note ${{ danger: "n-bad", warn: "n-warn", ok: "n-ok" }[m.level] || "n-info"}">${esc(m.text)}</p>`).join("") : ""}
        ${adv && adv.adjustments.length ? `<p class="note n-info">Plan updated: ${esc(adv.adjustments.map((a) => `${S.ids.get(a.id).name} on ${areaLabel(a.area).toLowerCase()}, ${a.from} → ${a.to} a week`).join("; "))}.${adv.additions.length ? ` Added ${esc([...new Set(adv.additions.map((a) => S.ids.get(a.id).name))].join(", "))}.` : ""}</p>` : ""}
      </div>
      <div class="card"><h2>Your plan</h2><div class="list">${r.entries.flatMap((e) => e.items.map((it) =>
        `<div class="li"><span>${esc(it.product.name)} <span class="muted small">· ${esc(areaLabel(e.area))}</span></span><span class="tag">${it.paused ? "Paused" : times(it.usesPerWeek)}${it.adjusted ? `, was ${it.previousUses}` : ""}</span></div>`)).join("")}</div>
        ${S.overrides.adjustments.length || S.overrides.additions.length || S.overrides.pause ? `<button class="btn quiet" data-a="coach-reset">Undo coach changes</button>` : ""}</div>
      <div class="card"><h2>Reorder reminders</h2><p class="small muted">Worked out from pumps per use, uses per week and bottle size.</p>
        <div class="list">${list.map((x) => `<div class="li"><div><b>${esc(x.product.name)}</b><br><span class="small muted">Runs out around ${fmt(x.bottle.runOut)} · about ${x.bottle.weeks} weeks</span></div>
          <div class="row"><button class="chip" data-a="remind" data-v="${x.product.id}" aria-pressed="${!!S.reminders[x.product.id]}">Remind me ${fmt(x.remindOn)}</button></div></div>`).join("")}</div>
        <div class="row"><button class="btn" data-a="ics">Add reminders to calendar (.ics)</button></div>
        ${S.flash ? `<p class="note n-info" role="status">${esc(S.flash)}</p>` : ""}</div>
      <div class="card"><h2>Photo timeline</h2><p class="small muted">Photos stay on this device. They are never uploaded.</p>
        <label for="ph-area">Area</label><select id="ph-area" data-a="ph-area">${r.entries.map((e) => `<option value="${e.area}" ${S.photoArea === e.area ? "selected" : ""}>${esc(areaLabel(e.area))}</option>`).join("")}</select>
        <label class="btn" style="text-align:center">Add a photo<input type="file" accept="image/*" id="ph-file" class="sr"></label>
        ${S.photoMsg ? `<p class="note n-info">${esc(S.photoMsg)}</p>` : ""}
        <div id="ph-list">${photoBlock()}</div></div>
      <div class="card"><h2>Check-in history</h2>${S.checkins.length ? `<div class="list">${[...S.checkins].reverse().map((c) =>
        `<div class="li"><span>${fmt(c.date)}</span><span class="small">Tightness: ${esc(LV[c.tightness] || c.tightness)} · flaking: ${esc(LV[c.flaking] || c.flaking)} · ${esc(c.progress)}</span></div>`).join("")}</div>
        <button class="btn quiet" data-a="ci-clear">Clear history</button>` : `<p class="muted">No check-ins yet. Your first one sets the baseline.</p>`}</div>
      </div></section>`;
  }

  function photoBlock() {
    const L2 = S.photoList;
    if (!L2.length) return `<p class="muted small">No photos for this area yet. Take one in the same light each time for a fair comparison.</p>`;
    const first = L2[0], last = L2[L2.length - 1];
    return `<div class="thumbs">${L2.map((p) => `<figure><img src="${p.url}" alt="Photo from ${fmt(p.date)}"><figcaption>${fmt(p.date)}<br><button class="btn icon quiet" data-a="ph-del" data-v="${p.id}">Delete</button></figcaption></figure>`).join("")}</div>
      ${L2.length > 1 ? `<p style="font-weight:700">Before and after</p><div class="ba" id="ba"><img src="${first.url}" alt="Before, ${fmt(first.date)}"><img class="after" src="${last.url}" alt="After, ${fmt(last.date)}"><span class="bar"></span></div>
      <label for="ba-r" class="small">Slide to compare ${fmt(first.date)} and ${fmt(last.date)}</label><input type="range" id="ba-r" min="0" max="100" step="1" value="50">` : ""}`;
  }

  async function loadPhotos() {
    S.photoList.forEach((p) => URL.revokeObjectURL(p.url));
    const list = await photos.list(S.photoArea);
    S.photoList = list.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }));
    const el = $("#ph-list");
    if (el) el.innerHTML = photoBlock();
  }

  // ---------- Cart ----------
  function cartLines() {
    if (S.cart) return S.cart;
    const r = routine();
    S.cart = r ? r.entries.flatMap((e) => e.items.filter((i) => !i.paused).map((i) => ({ id: i.product.id, area: e.area, qty: 1 }))) : [];
    return S.cart;
  }
  function lineUses(line, r) {
    const e = r?.entries.find((x) => x.area === line.area);
    const it = e?.items.find((i) => i.product.id === line.id);
    if (it) return it.usesPerWeek;
    return L.usesPerWeek(S.ids.get(line.id), S.profile.sensitivity || "medium", [], S.rules);
  }

  function viewCart() {
    const cart = cartLines();
    const r = routine();
    const sens = S.profile.sensitivity || "medium";
    const clashes = L.detectClashes(cart, S.catalog, S.rules, sens);
    const tips = L.cartAdvice(cart, S.catalog, S.rules, sens);
    const total = cart.reduce((s, l) => s + (S.ids.get(l.id)?.price || 0) * l.qty, 0);
    return `<section class="hero band"><div class="wrap"><h1>Smart cart</h1>
      <p class="muted" style="margin-top:8px;max-width:60ch">A practice cart that checks for clashes before checkout. Nothing is ordered and no payment is taken.</p></div></section>
      <section class="band"><div class="wrap grid2">
      <div class="card"><h2>Your cart</h2>
        ${cart.length ? `<div class="list">${cart.map((l, i) => {
          const p = S.ids.get(l.id);
          return `<div class="li" style="align-items:start"><div style="flex:1 1 240px;display:grid;gap:6px">
              <b>${esc(p.name)}</b><span class="small muted">${p.active_pct ? `${esc(p.active_pct)}% ` : ""}${esc(p.active)} · ${lineUses(l, r) ? times(lineUses(l, r)).toLowerCase() : "not advised at your sensitivity"}</span>
              <span class="row" style="flex-wrap:nowrap;gap:8px"><label class="small" for="ar-${i}" style="flex:none">Used on</label><select id="ar-${i}" data-a="cart-area" data-v="${i}" style="max-width:240px">${S.rules.areas.map((a) => `<option value="${a.id}" ${l.area === a.id ? "selected" : ""}>${esc(a.label)}</option>`).join("")}</select></span></div>
            <div style="display:grid;gap:6px;justify-items:end"><span class="price">₹${(p.price * l.qty).toLocaleString("en-IN")}</span>
              <span class="qty"><button data-a="qty" data-v="${i}|-1" aria-label="Fewer ${esc(p.name)}">−</button><span aria-live="polite">${l.qty}</span><button data-a="qty" data-v="${i}|1" aria-label="More ${esc(p.name)}">+</button></span></div></div>`;
        }).join("")}</div>
        <div class="row" style="justify-content:space-between"><b>Total</b><b class="price" style="font-size:22px">₹${total.toLocaleString("en-IN")}</b></div>` :
        `<div class="empty"><p>Your cart is empty.</p>${r ? `<button class="btn" data-a="cart-routine">Add my routine</button>` : `<a class="btn" href="#map">Build a routine</a>`}</div>`}
        <label for="add-sel">Add a product</label>
        <div class="row" style="flex-wrap:nowrap"><select id="add-sel">${S.catalog.products.map((p) => `<option value="${p.id}">${esc(p.name)} · ₹${p.price}</option>`).join("")}</select><button class="btn" data-a="cart-add">Add</button></div>
        <div class="row">${r && cart.length ? `<button class="btn quiet" data-a="cart-routine">Reset to my routine</button>` : ""}${cart.length ? `<button class="btn quiet" data-a="cart-empty">Empty cart</button>` : ""}</div>
      </div>
      <div class="card"><h2>Cart check</h2>
        ${clashes.length ? clashes.map((c) => `<div class="note ${c.severity === "high" ? "n-bad" : "n-warn"}" style="display:grid;gap:6px">
            <div class="row"><span class="sev ${c.severity}">${c.severity === "high" ? "High" : "Medium"}</span><b>${esc(c.title)}</b></div>
            <span>${esc(c.fix)}</span>
            ${c.swapTo ? `<div><button class="btn icon" data-a="cart-swap" data-v="${c.ids[0]}|${c.swapTo}|${c.area}">Swap it</button></div>` : ""}</div>`).join("") :
          cart.length ? `<p class="note n-ok">No clashes. Everything here works together.</p>` : `<p class="muted">Add products to check them.</p>`}
        ${tips.map((t) => `<p class="note n-info">${esc(t.text)} ${t.addId ? `<button class="btn icon" data-a="cart-fix" data-v="${t.addId}">Add ${esc(S.ids.get(t.addId).name)}</button>` : ""}</p>`).join("")}
        ${cart.length ? `<button class="btn primary" data-a="checkout">Check out</button>` : ""}
        ${S.checkout ? `<p class="note ${S.checkout.ok ? "n-ok" : "n-bad"}" role="status">${esc(S.checkout.text)}</p>` : ""}
      </div></div></section>`;
  }

  // ---------- Shell ----------
  function reminderBanner() {
    const r = routine();
    const el = $("#remind");
    if (!r) { el.innerHTML = ""; return; }
    const today = new Date();
    const due = L.reorderList(r, S.rules).filter((x) => S.reminders[x.product.id] && x.remindOn && x.remindOn <= today);
    el.innerHTML = due.length ? `<p class="remind">Time to reorder: ${due.map((x) => `${esc(x.product.name)} (runs out around ${fmt(x.bottle.runOut)})`).join("; ")}.</p>` : "";
  }

  function current() { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : "map"; }

  function render() {
    const a = document.activeElement;
    const key = a && a.dataset ? [a.dataset.a, a.dataset.v, a.id] : null;
    const v = current();
    document.querySelectorAll(".tabs a").forEach((x) => { if (x.dataset.view === v) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    $("#app").innerHTML = { map: viewMap, coach: viewCoach, cart: viewCart }[v]();
    reminderBanner();
    if (key && (key[0] || key[2])) {
      const sel = key[2] ? `#${CSS.escape(key[2])}` : `[data-a="${key[0]}"]${key[1] ? `[data-v="${CSS.escape(key[1])}"]` : ""}`;
      const el = document.querySelector(sel);
      if (el) el.focus({ preventScroll: true });
    }
    if (v === "coach" && routine()) {
      if (!S.photoArea || !routine().entries.some((e) => e.area === S.photoArea)) S.photoArea = routine().entries[0].area;
      loadPhotos();
    }
  }

  function toggleArea(area) {
    S.parse.msg = null;
    const i = S.profile.areas.findIndex((a) => a.area === area);
    if (i >= 0) S.profile.areas.splice(i, 1);
    else {
      const pending = (S.parse.pending || []).filter((c) => (S.rules.area_concerns[area] || []).includes(c));
      S.profile.areas.push({ area, concerns: pending, notes: "" });
      if (pending.length) S.parse.pending = S.parse.pending.filter((c) => !pending.includes(c));
      const info = S.rules.areas.find((x) => x.id === area);
      if (!info.views.includes(S.view)) S.view = info.views[0];
    }
    persistProfile(); S.cart = null;
  }

  function submitCheckin() {
    const ci = S.ci;
    if (!ci.tightness || !ci.flaking || !ci.progress) { S.ciErr = "Answer all three questions first."; render(); return; }
    S.ciErr = "";
    S.checkins.push({ date: Date.now(), ...ci });
    store.set("checkins", S.checkins);
    const adv = L.coachAdvice(S.checkins, routine(), S.catalog, S.rules);
    S.advice = adv; store.set("advice", adv);
    const o = S.overrides;
    for (const a of adv.adjustments) { o.adjustments = o.adjustments.filter((x) => !(x.area === a.area && x.id === a.id)); o.adjustments.push(a); }
    for (const a of adv.additions) if (!o.additions.some((x) => x.area === a.area && x.id === a.id)) o.additions.push(a);
    if (adv.pause) o.pause = true;
    store.set("overrides", o);
    S.ci = {};
    render();
  }

  async function exportICS() {
    const r = routine();
    const list = L.reorderList(r, S.rules).filter((x) => x.remindOn && (S.reminders[x.product.id] || !Object.values(S.reminders).some(Boolean)));
    const ics = L.makeICS(list.map((x) => ({ title: `Reorder ${x.product.name}`, date: x.remindOn, description: `Runs out around ${fmt(x.bottle.runOut)} at your current routine.` })));
    const out = await saveFile("skinsense-reminders.ics", ics);
    if (out.ok) S.flash = "Calendar file saved. Open it to add the reminders.";
    else if (out.code === "declined") S.flash = "Save cancelled.";
    else {
      try { await navigator.clipboard.writeText(ics); S.flash = "Calendar files can't be saved in this view, so the .ics text was copied. Paste it into a file named reminders.ics."; }
      catch { S.flash = "Calendar files can't be saved in this view. Open SkinSense in a normal browser tab to download them."; }
    }
    render();
  }

  document.addEventListener("click", async (ev) => {
    const t = ev.target.closest("[data-a]");
    if (!t || t.tagName === "SELECT" || t.type === "radio" || t.type === "checkbox" || t.tagName === "INPUT") return;
    const a = t.dataset.a, v = t.dataset.v;
    S.flash = "";
    if (a === "view") S.view = v;
    else if (a === "area-toggle") toggleArea(v);
    else if (a === "area-remove") toggleArea(v);
    else if (a === "concern") {
      const [area, c] = v.split("|");
      const e = S.profile.areas.find((x) => x.area === area);
      e.concerns = e.concerns.includes(c) ? e.concerns.filter((x) => x !== c) : [...e.concerns, c];
      S.parse.msg = null;
      persistProfile(); S.cart = null;
    } else if (a === "sens") { S.parse.msg = null; S.profile.sensitivity = v; persistProfile(); S.cart = null; }
    else if (a === "clear") { S.profile = { areas: [], sensitivity: "medium", createdAt: Date.now() }; S.overrides = { adjustments: [], additions: [], pause: false }; store.set("overrides", S.overrides); S.parse = { text: "", msg: null, busy: false, err: "" }; persistProfile(); S.cart = null; }
    else if (a === "save-routine") { persistProfile(); S.flash = store.set("routineSavedAt", Date.now()) ? "Routine saved on this device." : "This browser blocked local storage, so the routine can't be saved here."; }
    else if (a === "print-toggle") S.print = !S.print;
    else if (a === "print-now") { try { window.print(); } catch { /* blocked */ } S.flash = "If no print dialog opened, printing is blocked in this view. Use Save as image, or open SkinSense in its own tab."; }
    else if (a === "save-image") { const r = routine(); if (r) await saveImage(r); }
    else if (a === "ci") { const [k, val] = v.split("|"); S.ci[k] = val; S.ciErr = ""; }
    else if (a === "ci-submit") return submitCheckin();
    else if (a === "ci-clear") { S.checkins = []; S.advice = null; store.set("checkins", []); store.remove("advice"); }
    else if (a === "coach-reset") { S.overrides = { adjustments: [], additions: [], pause: false }; store.set("overrides", S.overrides); S.advice = null; store.remove("advice"); }
    else if (a === "remind") { S.reminders[v] = !S.reminders[v]; store.set("reminders", S.reminders); }
    else if (a === "ics") return exportICS();
    else if (a === "ph-del") { await photos.remove(v); await loadPhotos(); return; }
    else if (a === "qty") { const [i, d] = v.split("|").map(Number); S.cart[i].qty += d; if (S.cart[i].qty <= 0) S.cart.splice(i, 1); store.set("cart", S.cart); S.checkout = null; }
    else if (a === "cart-add") { const id = $("#add-sel").value; const p = S.ids.get(id); const l = S.cart.find((x) => x.id === id); if (l) l.qty++; else S.cart.push({ id, area: p.safe_areas[0], qty: 1 }); store.set("cart", S.cart); S.checkout = null; }
    else if (a === "cart-routine") { S.cart = null; cartLines(); store.set("cart", S.cart); S.checkout = null; }
    else if (a === "cart-empty") { S.cart = []; store.set("cart", S.cart); S.checkout = null; }
    else if (a === "cart-swap") { const [from, to, area] = v.split("|"); const l = S.cart.find((x) => x.id === from && x.area === area); if (l) l.id = to; store.set("cart", S.cart); S.checkout = null; }
    else if (a === "cart-fix") { const p = S.ids.get(v); const ex = S.cart.find((x) => x.id.startsWith("wash") && x.area); S.cart.push({ id: v, area: ex && p.safe_areas.includes(ex.area) ? ex.area : p.safe_areas[0], qty: 1 }); store.set("cart", S.cart); S.checkout = null; }
    else if (a === "checkout") {
      const high = L.detectClashes(S.cart, S.catalog, S.rules, S.profile.sensitivity || "medium").filter((c) => c.severity === "high");
      S.checkout = high.length ? { ok: false, text: `Fix ${high.length} high-severity clash${high.length > 1 ? "es" : ""} first. Then check out again.` } : { ok: true, text: "All clear. This is a practice cart, so nothing is ordered." };
    } else return;
    render();
  });

  document.addEventListener("keydown", (ev) => {
    const g = ev.target.closest?.(".rg");
    if (g && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); g.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
  });

  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.id === "ba-r") { const b = $("#ba"); b.querySelector(".after").style.clipPath = `inset(0 0 0 ${t.value}%)`; b.querySelector(".bar").style.left = `${t.value}%`; }
  });

  document.addEventListener("change", async (ev) => {
    const t = ev.target;
    if (t.dataset.a === "cart-area") { S.cart[+t.dataset.v].area = t.value; store.set("cart", S.cart); S.checkout = null; render(); }
    else if (t.dataset.a === "ph-area") { S.photoArea = t.value; await loadPhotos(); }
    else if (t.id === "ph-file" && t.files?.[0]) {
      const f = t.files[0];
      if (!f.type.startsWith("image/")) { S.photoMsg = "That file isn't an image."; render(); return; }
      await photos.add(S.photoArea, f);
      S.photoMsg = (await photos.persistent()) ? "Photo saved on this device." : "Photo kept for this visit only: this browser blocks on-device storage.";
      render();
    }
  });

  window.addEventListener("hashchange", () => { S.flash = ""; render(); $("#app").focus({ preventScroll: true }); window.scrollTo(0, 0); });

  async function boot() {
    try {
      const [catalog, rules] = await Promise.all(["data/catalog.json", "data/rules.json"].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); })));
      S.catalog = catalog; S.rules = rules; S.ids = L.byId(catalog);
    } catch (e) {
      $("#app").innerHTML = `<section class="band"><div class="wrap empty"><h2>Couldn't load the product list</h2><p class="muted">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div></section>`;
      return;
    }
    if (!S.profile) { S.profile = { ...structuredClone(EXAMPLE), createdAt: Date.now() }; S.isExample = true; }
    if (S.cart) S.cart = S.cart.filter((l) => S.ids.has(l.id));
    render();
  }
  boot();
}
