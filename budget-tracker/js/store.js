/* Budget tracker — local-first data store.
 *
 * Every record (tag, budget line, expense, setting, member) carries:
 *   u  — a logical timestamp (ms, never goes backwards on this device)
 *   d  — the id of the device that last changed it
 *   del — 1 when deleted (a "tombstone", kept so the delete can sync)
 * Merging two copies keeps, per record, the one with the higher (u, d).
 * That makes sync order-independent: any member can merge any update,
 * any number of times, in any order, and everyone ends up identical.
 */
var BT = window.BT || (window.BT = {});
(function () {
  const SYNCED = ['tags', 'budgets', 'expenses', 'meta', 'members'];
  const KEY = 'state';
  const ID_OK = /^[\w|:.-]{1,64}$/;

  /* ---------- storage: IndexedDB, falling back to localStorage, then memory ---------- */
  const kv = {
    db: null,
    open() {
      if (this.db !== null) return Promise.resolve(this.db);
      return new Promise((res) => {
        const done = (v) => { this.db = v; res(v); };
        try {
          const r = indexedDB.open('budget-tracker', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => done(r.result);
          r.onerror = () => done(false);
          setTimeout(() => { if (this.db === null) done(false); }, 2500);
        } catch (e) { done(false); }
      });
    },
    async get(k) {
      const db = await this.open();
      if (db) {
        try {
          const v = await new Promise((res, rej) => {
            const q = db.transaction('kv').objectStore('kv').get(k);
            q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
          });
          if (v !== undefined) return v;
        } catch (e) { /* fall through */ }
      }
      try { const s = localStorage.getItem('bt:' + k); return s ? JSON.parse(s) : undefined; } catch (e) { return undefined; }
    },
    async set(k, v) {
      const db = await this.open();
      if (db) {
        try {
          await new Promise((res, rej) => {
            const tx = db.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(v, k);
            tx.oncomplete = res; tx.onerror = () => rej(tx.error);
          });
          return true;
        } catch (e) { /* fall through */ }
      }
      try { localStorage.setItem('bt:' + k, JSON.stringify(v)); return true; } catch (e) { return false; }
    }
  };

  /* ---------- helpers ---------- */
  function uid(n = 12) {
    const a = new Uint8Array(n); crypto.getRandomValues(a);
    return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  }
  const pad = (n) => String(n).padStart(2, '0');
  function today() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function monthOf(date) { return date.slice(0, 7); }
  function addMonths(m, k) {
    let [y, mo] = m.split('-').map(Number); mo += k;
    while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; }
    return `${y}-${pad(mo)}`;
  }
  function daysIn(m) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); }

  let last = 0;
  function stamp() { const n = Date.now(); last = n > last ? n : last + 1; return last; }
  function observe(u) { if (u > last && u < Date.now() + 864e5 * 365) last = u; }
  const newer = (a, b) => !b || a.u > b.u || (a.u === b.u && String(a.d) > String(b.d));

  /* ---------- default tags ---------- */
  const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#4fb3e8', '#8d6e63', '#546e7a', '#c2185b'];
  const DEFAULT_TAGS = [
    ['housing', 'Housing', 0, ['Rent', 'Mortgage', 'Maintenance & repairs', 'Home services', 'Furniture & decor', 'Property tax']],
    ['utilities', 'Utilities', 2, ['Electricity', 'Gas', 'Water', 'Waste & sewage']],
    ['phone', 'Phone & internet', 6, ['Phone network', 'Broadband', 'Landline']],
    ['food', 'Food', 1, ['Groceries', 'Dining out', 'Takeaway & delivery', 'Coffee & snacks']],
    ['transport', 'Transport', 3, ['Fuel', 'Public transit', 'Taxi & ride-hailing', 'Parking & tolls', 'Vehicle service', 'Vehicle insurance']],
    ['travel', 'Travel', 8, ['Flight', 'Hotel', 'Train & bus', 'Car rental', 'Visa & fees', 'Sightseeing']],
    ['leisure', 'Leisure', 4, ['Movies & events', 'Streaming', 'Hobbies', 'Sports & gym', 'Games']],
    ['shopping', 'Shopping', 11, ['Clothing', 'Electronics', 'Household supplies', 'Online shopping']],
    ['health', 'Health', 7, ['Doctor', 'Pharmacy', 'Dental', 'Health insurance']],
    ['education', 'Education', 10, ['School fees', 'Books & supplies', 'Courses', 'Tuition']],
    ['kids', 'Kids', 5, ['Childcare', 'Toys', 'Activities', 'Pocket money']],
    ['care', 'Personal care', 4, ['Salon', 'Cosmetics', 'Laundry']],
    ['pets', 'Pets', 9, ['Pet food', 'Vet', 'Grooming']],
    ['gifts', 'Gifts & donations', 1, ['Gifts', 'Charity', 'Festivals']],
    ['finance', 'Bills & finance', 10, ['Loan EMI', 'Credit card', 'Insurance', 'Bank fees', 'Taxes']],
    ['subs', 'Subscriptions', 6, ['Software', 'Memberships', 'News & magazines']],
    ['savings', 'Savings', 0, ['Emergency fund', 'Investments', 'Retirement']],
    ['misc', 'Miscellaneous', 10, []]
  ];
  const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  /* Default tags get fixed ids and timestamps, so two phones that both start
     with them merge cleanly instead of ending up with two "Food" groups. */
  function seedTags(S) {
    DEFAULT_TAGS.forEach(([id, name, c, kids], i) => {
      S.tags[id] = S.tags[id] || { id, name, parent: null, color: COLORS[c], order: i, u: 1, d: 'seed' };
      kids.forEach((k, j) => {
        const cid = id + '.' + slug(k);
        S.tags[cid] = S.tags[cid] || { id: cid, name: k, parent: id, order: j, u: 1, d: 'seed' };
      });
    });
  }

  /* ---------- state ---------- */
  let S = null;
  let saveTimer = null;
  const listeners = [];

  function blank() {
    return { v: 1, device: { id: uid(16), name: '' }, family: null, tags: {}, budgets: {}, expenses: {}, meta: {}, members: {}, peers: {}, lastShared: 0, sample: false };
  }

  async function load() {
    let saved = await kv.get(KEY);
    if (!saved || typeof saved !== 'object' || !saved.device) saved = null;
    S = saved || blank();
    for (const c of SYNCED) S[c] = S[c] || {};
    S.peers = S.peers || {};
    for (const c of SYNCED) for (const id in S[c]) observe(S[c][id].u || 0);
    seedTags(S);
    return !saved;
  }

  function touch() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 250);
    listeners.forEach((f) => f());
  }
  function save() { clearTimeout(saveTimer); return kv.set(KEY, S); }

  function put(coll, rec) {
    rec.u = stamp(); rec.d = S.device.id;
    S[coll][rec.id] = rec;
    touch();
    return rec;
  }
  function remove(coll, id) {
    const r = S[coll][id]; if (!r) return null;
    const copy = Object.assign({}, r);
    put(coll, Object.assign({}, r, { del: 1 }));
    return copy;
  }
  function restore(coll, rec) { put(coll, Object.assign({}, rec, { del: 0 })); }
  const vals = (coll) => Object.values(S[coll]);
  const live = (coll) => vals(coll).filter((r) => !r.del);

  /* ---------- meta (shared settings) ---------- */
  function getMeta(k, dflt) { const r = S.meta[k]; return r && !r.del ? r.val : dflt; }
  function setMeta(k, val) { put('meta', { id: k, val }); }

  /* ---------- members ---------- */
  function setMyName(name) {
    S.device.name = name;
    put('members', { id: S.device.id, name });
  }
  function memberName(id) {
    if (id === S.device.id) return S.device.name || 'Me';
    const m = S.members[id];
    return (m && m.name) || 'Family member';
  }

  /* ---------- tags ---------- */
  function tag(id) { return S.tags[id] || null; }
  function tagColor(t) {
    if (!t) return '#8a96a6';
    if (t.color) return t.color;
    const p = t.parent && S.tags[t.parent];
    return (p && p.color) || '#8a96a6';
  }
  function isRoot(t) { return !t.parent || !S.tags[t.parent] || S.tags[t.parent].del; }
  function rootId(id) { const t = S.tags[id]; if (!t) return '_none'; return isRoot(t) ? t.id : t.parent; }
  const byOrder = (a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name);
  function groups(includeArchived) { return live('tags').filter((t) => isRoot(t) && (includeArchived || !t.arch)).sort(byOrder); }
  function kids(pid, includeArchived) { return live('tags').filter((t) => t.parent === pid && (includeArchived || !t.arch)).sort(byOrder); }
  function tagLabel(id) {
    const t = S.tags[id]; if (!t) return 'Untagged';
    if (isRoot(t)) return t.name;
    return S.tags[t.parent].name + ' › ' + t.name;
  }
  function addTag(name, parent, color) {
    const sibs = live('tags').filter((t) => (t.parent || null) === (parent || null));
    const rec = { id: uid(10), name: name.trim().slice(0, 40), parent: parent || null, order: sibs.length + 100 };
    if (!parent) rec.color = color || COLORS[groups(true).length % COLORS.length];
    return put('tags', rec);
  }
  function updateTag(id, patch) {
    const t = S.tags[id]; if (!t) return;
    put('tags', Object.assign({}, t, patch));
  }
  function tagInUse(id) {
    return live('expenses').some((e) => e.tag === id || (S.tags[e.tag] && S.tags[e.tag].parent === id)) ||
      live('budgets').some((b) => b.tag === id);
  }

  /* ---------- budgets (carry forward month to month) ---------- */
  function budgetSource(m) {
    let best = null;
    for (const r of vals('budgets')) if (r.m <= m && (!best || r.m > best)) best = r.m;
    return best;
  }
  function budgetsFor(m) {
    const src = budgetSource(m); const map = {}; const sample = {};
    if (src) for (const r of vals('budgets')) if (r.m === src && !r.del && r.amt > 0) { map[r.tag] = r.amt; if (r.s) sample[r.tag] = 1; }
    return { src, map, sample };
  }
  function materialize(m) {
    const { src, map, sample } = budgetsFor(m);
    /* copies of sample lines stay marked as sample, so "Clear sample data" removes them too */
    if (src && src !== m) for (const t in map) put('budgets', Object.assign({ id: m + '|' + t, m, tag: t, amt: map[t] }, sample[t] ? { s: 1 } : {}));
    if (!src || src !== m) put('budgets', { id: m + '|_', m, tag: '_', amt: 0, del: 1 }); /* marks month as having its own budget */
  }
  function setBudget(m, tagId, amt) {
    materialize(m);
    const id = m + '|' + tagId;
    const cur = S.budgets[id];
    if (cur && !cur.del && cur.amt === amt) return; /* unchanged: keep it as it is (a sample line stays sample) */
    if (amt > 0) put('budgets', { id, m, tag: tagId, amt });
    else put('budgets', { id, m, tag: tagId, amt: 0, del: 1 });
  }
  /* "Use last month's budget": this month takes last month's lines again. Lines it no longer has are
     marked deleted (not wiped), so a family member's older copy cannot bring them back. */
  function carryBudget(m) {
    const prev = budgetsFor(addMonths(m, -1));
    for (const r of vals('budgets')) if (r.m === m && !r.del && !(r.tag in prev.map)) put('budgets', { id: r.id, m, tag: r.tag, amt: 0, del: 1 });
    for (const t in prev.map) {
      const id = m + '|' + t; const cur = S.budgets[id];
      if (!cur || cur.del || cur.amt !== prev.map[t]) put('budgets', Object.assign({ id, m, tag: t, amt: prev.map[t] }, prev.sample[t] ? { s: 1 } : {}));
    }
    if (!S.budgets[m + '|_']) put('budgets', { id: m + '|_', m, tag: '_', amt: 0, del: 1 });
  }
  function replaceBudget(m, map) {
    materialize(m);
    const cur = budgetsFor(m).map;
    for (const t in cur) if (!(t in map)) setBudget(m, t, 0);
    for (const t in map) setBudget(m, t, map[t]);
  }

  /* ---------- expenses ---------- */
  function addExpense(x) {
    return put('expenses', Object.assign({ id: uid(12), by: S.device.id }, x));
  }
  function expensesIn(m) { return live('expenses').filter((e) => e.date && e.date.slice(0, 7) === m); }

  /* ---------- month summary (what the charts read) ---------- */
  function summary(m) {
    const { src, map } = budgetsFor(m);
    const xs = expensesIn(m);
    const spentBy = {};
    for (const e of xs) spentBy[e.tag] = (spentBy[e.tag] || 0) + e.amt;
    const rows = {};
    const row = (rid) => rows[rid] || (rows[rid] = { id: rid, own: 0, kidBudget: 0, budget: 0, spent: 0, kids: {} });
    for (const tid in map) {
      if (tid === '_income' || tid === '_') continue;
      const r = row(rootId(tid));
      if (r.id === tid) r.own += map[tid];
      else { r.kidBudget += map[tid]; (r.kids[tid] = r.kids[tid] || { id: tid, budget: 0, spent: 0 }).budget += map[tid]; }
    }
    for (const tid in spentBy) {
      const r = row(rootId(tid));
      r.spent += spentBy[tid];
      if (r.id !== tid) (r.kids[tid] = r.kids[tid] || { id: tid, budget: 0, spent: 0 }).spent += spentBy[tid];
    }
    let budget = 0, spent = 0;
    const list = Object.values(rows).map((r) => {
      r.budget = r.own > 0 ? r.own : r.kidBudget;
      r.kids = Object.values(r.kids).sort((a, b) => b.spent - a.spent || b.budget - a.budget);
      budget += r.budget; spent += r.spent;
      return r;
    });
    return { m, src, income: map._income || 0, budget, spent, rows: list, expenses: xs };
  }

  /* ---------- sync ---------- */
  function exportSynced() {
    const out = {};
    for (const c of SYNCED) out[c] = S[c];
    return out;
  }
  function merge(data) {
    let changed = 0;
    if (!data || typeof data !== 'object') return 0;
    for (const c of SYNCED) {
      const src = data[c];
      if (!src || typeof src !== 'object') continue;
      for (const id of Object.keys(src)) {
        const r = src[id];
        if (!ID_OK.test(id) || !r || typeof r !== 'object' || typeof r.u !== 'number') continue;
        r.id = id;
        observe(r.u);
        if (newer(r, S[c][id])) { S[c][id] = r; changed++; }
      }
    }
    if (changed) touch();
    return changed;
  }
  function unsharedCount() {
    let n = 0;
    for (const c of SYNCED) for (const r of vals(c)) if (r.d === S.device.id && r.u > (S.lastShared || 0) && c !== 'members') n++;
    return n;
  }
  function markShared(peerId, peerName) {
    S.lastShared = stamp();
    if (peerId) S.peers[peerId] = { at: Date.now(), name: peerName || '' };
    touch();
  }

  /* ---------- sample data ---------- */
  const FACTOR = { INR: 18, JPY: 100, KRW: 900, IDR: 9000, PKR: 120, BDT: 60, NGN: 800, PHP: 30, THB: 20, MXN: 10, BRL: 3, ZAR: 10, CNY: 4, AED: 3.5, SAR: 3.5, LKR: 150, NPR: 70, KES: 70, EGP: 25, TRY: 15, PLN: 2.5, SEK: 6, NOK: 6, DKK: 4.5, MYR: 2.5, HKD: 4 };
  function seedSample() {
    const f = FACTOR[getMeta('currency', 'USD')] || 1;
    const nice = (v) => { const x = v * f; const step = x >= 1000 ? 50 : x >= 100 ? 5 : 1; return Math.max(step, Math.round(x / step) * step) * 100; };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const between = (a, b) => a + (b - a) * rnd();
    const now = today(); const cur = monthOf(now);
    const plan = { 'housing.rent': 1500, utilities: 220, 'utilities.electricity': 110, 'utilities.gas': 50, 'utilities.water': 40, 'phone.phone-network': 60, 'phone.broadband': 30, 'food.groceries': 600, 'food.dining-out': 180, 'food.coffee-and-snacks': 40, transport: 260, travel: 400, leisure: 180, shopping: 250, health: 120, kids: 200, savings: 500, _income: 5600 };
    const mk = (m, p) => { for (const t in p) S.budgets[m + '|' + t] = { id: m + '|' + t, m, tag: t, amt: nice(p[t]), s: 1, u: stamp(), d: S.device.id }; };
    mk(addMonths(cur, -5), plan);
    mk(addMonths(cur, -1), Object.assign({}, plan, { 'food.groceries': 650, 'food.dining-out': 200 }));
    const by = [S.device.id];
    const x = (date, tagId, v, note) => { const id = uid(12); S.expenses[id] = { id, date, tag: tagId, amt: nice(v), note: note || '', by: by[Math.floor(rnd() * by.length)], s: 1, u: stamp(), d: S.device.id }; };
    for (let k = -5; k <= 0; k++) {
      const m = addMonths(cur, k); const dim = daysIn(m);
      const lastDay = k === 0 ? Number(now.slice(8)) : dim;
      const day = (d) => `${m}-${pad(Math.min(d, dim))}`;
      const each = (n, tagId, lo, hi, notes) => { for (let i = 0; i < n; i++) { const d = Math.ceil(between(1, dim)); if (d <= lastDay) x(day(d), tagId, between(lo, hi), notes[Math.floor(rnd() * notes.length)]); } };
      x(day(1), 'housing.rent', 1500, 'Monthly rent');
      if (lastDay >= 4) x(day(4), 'phone.phone-network', 60, 'Family mobile plan');
      if (lastDay >= 5) x(day(5), 'phone.broadband', 30, 'Fibre broadband');
      if (lastDay >= 6) x(day(6), 'utilities.electricity', between(85, 130), 'Electricity bill');
      if (lastDay >= 8) x(day(8), 'utilities.gas', between(30, 60), 'Gas bill');
      if (lastDay >= 9) x(day(9), 'utilities.water', between(32, 44), 'Water bill');
      if (lastDay >= 10) x(day(10), 'leisure.streaming', 15, 'Streaming');
      if (lastDay >= 2) x(day(2), 'savings.emergency-fund', 500, 'Monthly transfer');
      each(5, 'food.groceries', 95, 150, ['Weekly shop', 'Supermarket', 'Farmers market', 'Top-up shop']);
      each(4, 'food.dining-out', 30, 70, ['Family dinner', 'Lunch out', 'Birthday dinner']);
      each(7, 'food.coffee-and-snacks', 3, 8, ['Coffee', 'Bakery']);
      each(3, 'transport.fuel', 45, 65, ['Fuel']);
      each(2, 'transport.taxi-and-ride-hailing', 12, 30, ['Ride to airport', 'Taxi home']);
      each(3, 'leisure.movies-and-events', 20, 55, ['Cinema', 'Concert tickets', 'Museum']);
      each(2, 'shopping.clothing', 35, 110, ['School uniform', 'Winter jacket', 'Shoes']);
      each(2, 'shopping.household-supplies', 20, 45, ['Cleaning supplies', 'Kitchen items']);
      each(1, 'health.pharmacy', 15, 45, ['Pharmacy']);
      each(2, 'kids.activities', 40, 90, ['Swimming class', 'Art class']);
      if (k === -3) x(day(14), 'travel.hotel', 380, 'Weekend away');
      if (k === -2) x(day(20), 'shopping.electronics', 420, 'New laptop');
      if (k === 0) {
        if (lastDay >= 3) x(day(3), 'travel.flight', 640, 'Holiday flights');
        if (lastDay >= 7) x(day(7), 'food.groceries', 210, 'Big party shop');
      }
    }
    S.sample = true;
    touch();
  }
  function clearSample() {
    for (const c of ['expenses', 'budgets']) for (const r of vals(c)) if (r.s) delete S[c][r.id];
    S.sample = false;
    touch();
  }

  async function eraseAll() {
    S = blank();
    seedTags(S);
    await save();
    listeners.forEach((f) => f());
  }

  /* ---------- backup ---------- */
  function backup() { return JSON.stringify({ app: 'budget-tracker', v: 1, at: new Date().toISOString(), data: exportSynced() }); }
  function restoreBackup(text) {
    const o = JSON.parse(text);
    if (!o || o.app !== 'budget-tracker' || !o.data) throw new Error('This is not a Budget tracker backup file.');
    return merge(o.data);
  }

  BT.store = {
    COLORS, load, save, touch, put, remove, restore, vals, live, uid, today, monthOf, addMonths, daysIn, pad,
    get S() { return S; }, on: (f) => listeners.push(f),
    getMeta, setMeta, setMyName, memberName,
    tag, tagColor, rootId, groups, kids, tagLabel, addTag, updateTag, tagInUse, isRoot,
    budgetsFor, setBudget, replaceBudget, carryBudget, addExpense, expensesIn, summary,
    exportSynced, merge, unsharedCount, markShared, seedSample, clearSample, backup, restoreBackup, eraseAll
  };
})();
