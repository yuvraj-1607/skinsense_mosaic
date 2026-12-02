// Browser services: local storage, device-only photo store, file saving, and the optional Claude layer.
// Nothing here sends data anywhere except the Claude layer, and only when the person turns it on.

export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem("skinsense:" + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("skinsense:" + key, JSON.stringify(value)); return true; }
    catch { return false; }
  },
  remove(key) { try { localStorage.removeItem("skinsense:" + key); } catch { /* storage unavailable */ } },
};

// Photos live in IndexedDB on this device only. Falls back to memory if IndexedDB is blocked.
const memPhotos = new Map();
let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open("skinsense", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("photos", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction("photos", mode);
    const out = fn(t.objectStore("photos"));
    t.oncomplete = () => resolve(out.result ?? out);
    t.onerror = () => reject(t.error);
  });
}
export const photos = {
  async persistent() { return !!(await openDb()); },
  async add(area, blob) {
    const rec = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, area, date: Date.now(), blob };
    const db = await openDb();
    if (!db) { memPhotos.set(rec.id, rec); return rec; }
    try { await tx(db, "readwrite", (s) => s.put(rec)); } catch { memPhotos.set(rec.id, rec); }
    return rec;
  },
  async list(area) {
    const db = await openDb();
    let all = [...memPhotos.values()];
    if (db) { try { all = all.concat(await tx(db, "readonly", (s) => s.getAll())); } catch { /* keep memory copy */ } }
    return all.filter((p) => !area || p.area === area).sort((a, b) => a.date - b.date);
  },
  async remove(id) {
    memPhotos.delete(id);
    const db = await openDb();
    if (db) { try { await tx(db, "readwrite", (s) => s.delete(id)); } catch { /* ignore */ } }
  },
};

// Save a generated file. Inside a Claude artifact we must use the downloads capability; elsewhere a normal link.
export async function saveFile(filename, data) {
  if (window.claude && typeof window.claude.use === "function") {
    const dl = await window.claude.use("downloads").catch(() => null);
    if (dl) {
      try { await dl.save({ filename, data }); return { ok: true }; }
      catch (e) { return { ok: false, code: e?.code || "unavailable" }; }
    }
    return { ok: false, code: "unavailable" };
  }
  try {
    const blob = data instanceof Blob ? data : new Blob([data], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true };
  } catch { return { ok: false, code: "unavailable" }; }
}

// Optional Claude layer. Three modes:
//  page  – when this app runs inside a Claude artifact, the host can ask Claude (no key needed)
//  key   – a key the person pastes; held in memory only, never stored
//  proxy – a URL of their own proxy that accepts {prompt} and returns {text}
export async function pageClaude() {
  if (!window.claude || typeof window.claude.use !== "function") return null;
  try { return await window.claude.use("sample"); } catch { return null; }
}

export async function askClaude(prompt, cfg) {
  if (cfg.mode === "page") {
    const sample = await pageClaude();
    if (!sample) throw new Error("Claude isn't available in this view.");
    const r = await sample(prompt, { modelTier: "quick" });
    return r.text;
  }
  if (cfg.mode === "key") {
    if (!cfg.key) throw new Error("Add an API key first.");
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": cfg.key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model: cfg.model || "claude-haiku-5-5", max_tokens: 400, messages: [{ role: "user", content: prompt }] }),
    });
    if (!res.ok) throw new Error(`Claude returned ${res.status}.`);
    const j = await res.json();
    return (j.content || []).map((c) => c.text || "").join("");
  }
  if (cfg.mode === "proxy") {
    if (!/^https:\/\//.test(cfg.proxy || "")) throw new Error("Proxy URL must start with https://");
    const res = await fetch(cfg.proxy, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt }) });
    if (!res.ok) throw new Error(`Proxy returned ${res.status}.`);
    const j = await res.json();
    return j.text ?? "";
  }
  throw new Error("Claude layer is off.");
}
