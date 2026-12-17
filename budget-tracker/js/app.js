/* Budget tracker — screens and interactions. */
var BT = window.BT || (window.BT = {});
(function () {
  const st = BT.store, sy = BT.sync, ch = BT.charts, esc = ch.esc;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const VIEWS = ['overview', 'expenses', 'budget', 'tags', 'family'];
  const ui = { view: 'overview', month: st.today().slice(0, 7), open: {}, q: '', fg: '', sort: 'used', pendingB: [], charts: null };
  let S, NF0, NF2, NFC, SYM = '$';
  let cleanup = [];
  let installEvt = null;

  /* ---------------- money & dates ---------------- */
  const REGION = { US: 'USD', IN: 'INR', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', SG: 'SGD', AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', JP: 'JPY', CN: 'CNY', HK: 'HKD', KR: 'KRW', PK: 'PKR', BD: 'BDT', LK: 'LKR', NP: 'NPR', MY: 'MYR', ID: 'IDR', PH: 'PHP', TH: 'THB', VN: 'VND', ZA: 'ZAR', NG: 'NGN', KE: 'KES', EG: 'EGP', TR: 'TRY', BR: 'BRL', MX: 'MXN', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', IE: 'EUR', PT: 'EUR', FI: 'EUR', GR: 'EUR' };
  const CURRENCIES = Array.from(new Set(['USD', 'EUR', 'GBP', 'INR'].concat(Object.values(REGION)))).sort();
  function guessCurrency() {
    const parts = (navigator.language || 'en-US').split('-');
    return REGION[(parts[parts.length - 1] || '').toUpperCase()] || 'USD';
  }
  function setupFmt() {
    const cur = st.getMeta('currency', 'USD');
    const mk = (o) => { try { return new Intl.NumberFormat(undefined, Object.assign({ style: 'currency', currency: cur }, o)); } catch (e) { return new Intl.NumberFormat(undefined, Object.assign({ style: 'currency', currency: 'USD' }, o)); } };
    NF0 = mk({ minimumFractionDigits: 0, maximumFractionDigits: 0 });
    NF2 = mk({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
    NFC = mk({ notation: 'compact', maximumFractionDigits: 1 });
    try { SYM = NF0.formatToParts(0).find((p) => p.type === 'currency').value; } catch (e) { SYM = cur; }
  }
  const fmt = (c) => (Math.round(c) % 100 ? NF2 : NF0).format(c / 100);
  const short = (c) => (Math.abs(c) >= 1000000 ? NFC : NF0).format(c / 100);
  function parseAmt(v) {
    let s = String(v == null ? '' : v).trim().replace(/[^\d.,]/g, '');
    if (!s) return 0;
    if (/,\d{1,2}$/.test(s) && !s.includes('.')) s = s.replace(',', '.');
    else s = s.replace(/,/g, '');
    const n = parseFloat(s);
    return isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
  }
  const plain = (c) => (c ? String(Math.round(c) % 100 ? (c / 100).toFixed(2) : c / 100) : '');
  function mLabel(m, opt) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, opt || { month: 'long', year: 'numeric' }); }
  function dLabel(date, opt) { const [y, mo, d] = date.split('-').map(Number); return new Date(y, mo - 1, d).toLocaleDateString(undefined, opt || { weekday: 'short', day: 'numeric', month: 'short' }); }
  const col = (id) => { const c = st.tagColor(st.tag(id)); return /^#[0-9a-f]{6}$/i.test(c) ? c : '#8a96a6'; };
  function ago(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  /* ---------------- icons ---------------- */
  const ICON = {
    ok: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 8.3l2 2 4-4.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    near: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l6.6 11.7H1.4z" fill="currentColor"/><path d="M8 6v3.6M8 11.4v.1" stroke="#10223a" stroke-width="1.6" stroke-linecap="round"/></svg>',
    over: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="currentColor"/><path d="M8 11.5V4.8M5.2 7.4L8 4.6l2.8 2.8" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

  /* ---------------- sheet, ask, toast ---------------- */
  function sheet(html, mount) {
    closeSheet();
    const el = $('#sheet');
    el.innerHTML = `<div class="scrim" data-act="close"></div><div class="panel" role="dialog" aria-modal="true"><button class="x" data-act="close" aria-label="Close">×</button>${html}</div>`;
    el.hidden = false;
    document.body.classList.add('locked');
    const p = $('.panel', el);
    if (mount) mount(p);
    setTimeout(() => { const f = $('[autofocus]', p); if (f) f.focus(); }, 60);
    return p;
  }
  function closeSheet() {
    cleanup.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
    cleanup = [];
    const el = $('#sheet'); el.hidden = true; el.innerHTML = '';
    document.body.classList.remove('locked');
  }
  function ask(title, body, ok, danger) {
    return new Promise((res) => {
      sheet(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="btns"><button class="${danger ? 'danger' : 'pri'}" id="ask-ok">${esc(ok)}</button><button id="ask-no">Cancel</button></div>`, (p) => {
        /* answer first, then close: closing runs cleanup, which answers "no" for a box dismissed any other way */
        $('#ask-ok', p).onclick = () => { res(true); closeSheet(); };
        $('#ask-no', p).onclick = () => { res(false); closeSheet(); };
        cleanup.push(() => res(false));
      });
    });
  }
  let toastTimer;
  function toast(msg, undo) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button id="undo">Undo</button>' : ''}`;
    t.hidden = false;
    if (undo) $('#undo', t).onclick = () => { undo(); t.hidden = true; render(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 6000 : 3500);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta); ta.select(); let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      ta.remove(); return ok;
    }
  }
  function download(name, text) {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      return true;
    } catch (e) { return false; }
  }
  async function share(title, text, filename) {
    try {
      if (filename && navigator.canShare) {
        const f = new File([text], filename, { type: 'text/plain' });
        if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title }); return 'shared'; }
      }
      if (navigator.share) { await navigator.share({ title, text }); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    return (await copy(text)) ? 'copied' : 'failed';
  }
  function readFile(input) {
    return new Promise((res, rej) => {
      const f = input.files && input.files[0]; if (!f) return res('');
      const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(f);
    });
  }

  /* ---------------- tag picker ---------------- */
  function recentTags() {
    const seen = []; const xs = st.live('expenses').sort((a, b) => b.u - a.u);
    for (const e of xs) { const t = st.tag(e.tag); if (t && !t.del && !t.arch && !seen.includes(e.tag)) seen.push(e.tag); if (seen.length >= 6) break; }
    return seen;
  }
  /* opts: isOn(id), onPick(id), recent, multi */
  function picker(box, opts) {
    let open = opts.open || null; let q = '';
    box.innerHTML = `<input class="search" id="${box.id}-q" type="search" placeholder="Search or create a tag" autocomplete="off" aria-label="Search tags"><div class="pick"></div>`;
    const res = $('.pick', box); const qi = $('input', box);
    const chip = (id, label, extra) => {
      const on = opts.isOn(id); const hasKids = !st.tag(id).parent && st.kids(id).length;
      return `<button type="button" class="chip${on ? ' on' : ''}${extra || ''}" data-p="pick" data-id="${esc(id)}" aria-pressed="${on}"><i style="background:${col(id)}"></i>${esc(label)}${hasKids ? '<span class="caret" aria-hidden="true"></span>' : ''}</button>`;
    };
    function draw() {
      let h = '';
      if (q) {
        const ql = q.toLowerCase();
        const hits = st.live('tags').filter((t) => !t.arch && st.tagLabel(t.id).toLowerCase().includes(ql)).sort((a, b) => st.tagLabel(a.id).localeCompare(st.tagLabel(b.id))).slice(0, 40);
        h += `<div class="chips">${hits.map((t) => chip(t.id, st.tagLabel(t.id))).join('')}<button type="button" class="chip add" data-p="new">+ Create “${esc(q.slice(0, 30))}”</button></div>`;
      } else {
        if (opts.recent) { const rec = recentTags(); if (rec.length) h += `<p class="sub">Recent</p><div class="chips">${rec.map((id) => chip(id, st.tagLabel(id))).join('')}</div>`; }
        h += `<p class="sub">All tags</p><div class="chips">${st.groups().map((g) => chip(g.id, g.name, open === g.id ? ' open' : '')).join('')}<button type="button" class="chip add" data-p="new">+ New tag</button></div>`;
        if (open && st.tag(open)) {
          const ks = st.kids(open);
          h += `<div class="kidrow"><p class="sub">${esc(st.tag(open).name)}: ${ks.length ? 'pick a sub-tag, or keep the whole group' : 'no sub-tags yet'}</p><div class="chips">${ks.map((k) => chip(k.id, k.name)).join('')}<button type="button" class="chip add" data-p="new-sub">+ Sub-tag</button></div></div>`;
        }
      }
      res.innerHTML = h;
    }
    function newForm(parent) {
      const groups = st.groups();
      res.innerHTML = `<div class="newtag"><label>Tag name<input id="nt-name" maxlength="40" value="${esc(q)}" autocomplete="off"></label>
        <label>Put it under<select id="nt-parent"><option value="">Nothing (a new group)</option>${groups.map((g) => `<option value="${esc(g.id)}"${g.id === parent ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <div class="btns"><button type="button" class="pri" data-p="create">Add tag</button><button type="button" data-p="cancel">Cancel</button></div></div>`;
      $('#nt-name', res).focus();
    }
    qi.addEventListener('input', () => { q = qi.value.trim(); draw(); });
    box.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-p]'); if (!b) return;
      const p = b.dataset.p;
      if (p === 'pick') {
        const id = b.dataset.id; const t = st.tag(id);
        if (t && !t.parent) open = open === id && opts.isOn(id) ? null : id;
        opts.onPick(id); draw();
      } else if (p === 'new') newForm(open);
      else if (p === 'new-sub') newForm(open);
      else if (p === 'cancel') draw();
      else if (p === 'create') {
        const name = $('#nt-name', res).value.trim();
        if (!name) { $('#nt-name', res).focus(); return; }
        const parent = $('#nt-parent', res).value || null;
        const t = st.addTag(name, parent);
        open = parent || t.id; q = ''; qi.value = '';
        opts.onPick(t.id); draw();
        toast(`Tag “${name}” added`);
      }
    });
    draw();
    return { redraw: draw };
  }

  /* ---------------- expense sheet ---------------- */
  function members() {
    const list = [{ id: S.device.id, name: st.memberName(S.device.id) + ' (this phone)' }];
    for (const m of st.live('members')) if (m.id !== S.device.id) list.push({ id: m.id, name: m.name || 'Family member' });
    return list;
  }
  function expenseSheet(id) {
    const e = id ? S.expenses[id] : null;
    let tagSel = e ? e.tag : '';
    const def = ui.month === st.today().slice(0, 7) ? st.today() : ui.month + '-01';
    sheet(`<form id="xf" class="form" novalidate>
      <h2>${e ? 'Edit expense' : 'Add expense'}</h2>
      <label class="amtbox"><span class="sym">${esc(SYM)}</span><input id="x-amt" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="Amount" value="${e ? plain(e.amt) : ''}" ${e ? '' : 'autofocus'}></label>
      <div class="field"><p class="lbl">Tag</p><div id="x-tags"></div></div>
      <div class="two"><label>Date<input type="date" id="x-date" value="${esc(e ? e.date : def)}" required></label>
      <label>Paid by<select id="x-by">${members().map((m) => `<option value="${esc(m.id)}"${(e ? e.by : S.device.id) === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label></div>
      <label>Note<input id="x-note" maxlength="80" placeholder="Optional, e.g. weekly shop" value="${esc(e ? e.note || '' : '')}"></label>
      <p class="err" id="x-err" role="alert"></p>
      <div class="btns"><button class="pri" type="submit">${e ? 'Save changes' : 'Save expense'}</button>${e ? '<button type="button" class="danger" id="x-del">Delete</button>' : ''}</div>
    </form>`, (p) => {
      picker($('#x-tags', p), { recent: true, open: tagSel ? st.rootId(tagSel) : null, isOn: (tid) => tid === tagSel, onPick: (tid) => { tagSel = tid; } });
      $('#xf', p).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const amt = parseAmt($('#x-amt', p).value);
        const date = $('#x-date', p).value;
        const err = $('#x-err', p);
        if (!amt) { err.textContent = 'Enter an amount.'; $('#x-amt', p).focus(); return; }
        if (!tagSel) { err.textContent = 'Pick a tag.'; return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { err.textContent = 'Pick a date.'; return; }
        const rec = { amt, tag: tagSel, date, note: $('#x-note', p).value.trim(), by: $('#x-by', p).value };
        if (e) st.put('expenses', Object.assign({}, e, rec)); else st.addExpense(rec);
        closeSheet();
        ui.month = date.slice(0, 7);
        render();
        toast(e ? 'Expense updated' : `${fmt(amt)} added to ${st.tagLabel(tagSel)}`);
      });
      if (e) $('#x-del', p).onclick = () => {
        const old = st.remove('expenses', e.id); closeSheet(); render();
        toast('Expense deleted', () => st.restore('expenses', old));
      };
    });
  }

  /* ---------------- overview ---------------- */
  function status(budget, spent) {
    if (!budget) return 'none';
    const r = spent / budget;
    return r > 1 ? 'over' : r >= 0.85 && r < 1 ? 'near' : 'ok';
  }
  function meter(name, color, budget, spent, scale, small) {
    const s = status(budget, spent);
    const w = budget ? Math.min(spent / budget / scale, 1) * 100 : 0;
    const note = s === 'none' ? '<span class="st none">No budget set</span>'
      : s === 'over' ? `<span class="st over">${ICON.over}Over by ${fmt(spent - budget)}</span>`
        : spent === budget ? `<span class="st ok">${ICON.ok}Fully used</span>`
          : `<span class="st ${s}">${ICON[s]}${fmt(budget - spent)} left${s === 'near' ? ' · near limit' : ''}</span>`;
    return `<div class="mrow${small ? ' small' : ''}">
      <div class="mtop"><span class="nm"><i style="background:${color}"></i>${esc(name)}</span><span class="amt">${fmt(spent)}${budget ? ` <span class="mut">of ${fmt(budget)}</span>` : ''}</span></div>
      ${budget ? `<div class="meter" role="img" aria-label="${esc(name)}: ${Math.round((spent / budget) * 100)}% of budget used"><i class="${s}" style="width:${w.toFixed(1)}%"></i><s style="left:${(100 / scale).toFixed(1)}%"></s></div>` : ''}
      <div class="mbot">${note}${budget ? `<span class="pct">${Math.round((spent / budget) * 100)}%</span>` : ''}</div></div>`;
  }
  function vOverview() {
    const m = ui.month, sm = st.summary(m), N = st.daysIn(m), td = st.today(), cm = td.slice(0, 7);
    const isCur = m === cm, isPast = m < cm;
    const dayNo = isCur ? Number(td.slice(8)) : isPast ? N : 0;
    const daily = Array(N).fill(0);
    for (const e of sm.expenses) { const d = Number(e.date.slice(8)); if (d >= 1 && d <= N) daily[d - 1] += e.amt; }
    /* Projection: what is spent so far, plus what this family usually spends in
       the rest of a month (average of the last 3 months with data). With no
       history yet, extend today's everyday rate, leaving out big one-offs. */
    let projected = 0, projBy = '';
    if (isCur && sm.spent > 0 && dayNo < N) {
      let rest = 0, months = 0;
      for (let k = 1; k <= 3; k++) {
        const xs = st.expensesIn(st.addMonths(m, -k)); if (!xs.length) continue;
        months++; for (const e of xs) if (Number(e.date.slice(8)) > dayNo) rest += e.amt;
      }
      if (months) { projected = sm.spent + rest / months; projBy = 'history'; }
      else {
        const big = sm.budget > 0 ? sm.budget * 0.1 : Infinity; let small = 0;
        for (const e of sm.expenses) if (e.amt < big) small += e.amt;
        projected = sm.spent + (small / dayNo) * (N - dayNo); projBy = 'rate';
      }
      projected = Math.round(projected / 100) * 100;
    }
    const rowsB = sm.rows.filter((r) => r.budget > 0);
    const nOver = rowsB.filter((r) => r.spent > r.budget).length;
    const nNear = rowsB.filter((r) => r.spent < r.budget && r.spent >= 0.85 * r.budget).length;
    let title;
    if (!sm.budget && !sm.spent) title = isCur || !isPast ? 'Nothing logged this month yet' : 'Nothing was logged this month';
    else if (!sm.budget) title = `${fmt(sm.spent)} spent, no budget set`;
    else if (sm.spent > sm.budget) title = `Over budget by ${fmt(sm.spent - sm.budget)}`;
    else if (isCur && projected > sm.budget) title = `On course to overspend by ${fmt(projected - sm.budget)}`;
    else if (isCur) title = `On track, ${fmt(sm.budget - sm.spent)} left for ${N - dayNo + 1} days`;
    else if (isPast) title = `Finished ${fmt(sm.budget - sm.spent)} under budget`;
    else title = `${fmt(sm.budget)} budgeted, month not started`;
    const ratio = sm.budget ? sm.spent / sm.budget : 0;
    const elapsed = Math.round((dayNo / N) * 100);
    const hs = status(sm.budget, sm.spent);
    const hscale = Math.max(1, Math.min(ratio, 1.5));

    let banners = '';
    if (S.sample) banners += `<div class="note sample"><span>You are looking at sample data so you can try things out.</span><button data-act="clear-sample">Clear sample data</button></div>`;
    if (S.family && st.unsharedCount() > 0) banners += `<div class="note"><span>${st.unsharedCount()} change${st.unsharedCount() > 1 ? 's' : ''} on this phone not yet shared with ${esc(S.family.name)}.</span><a class="btnlink" href="#family">Sync</a></div>`;

    const scale = Math.max(1, Math.min(1.5, ...sm.rows.map((r) => (r.budget ? r.spent / r.budget : 0))));
    const sorted = sm.rows.slice().sort(ui.sort === 'used'
      ? (a, b) => (b.budget ? b.spent / b.budget : -1) - (a.budget ? a.spent / a.budget : -1) || b.spent - a.spent
      : (a, b) => b.spent - a.spent || b.budget - a.budget);
    const rows = sorted.map((r) => {
      const t = st.tag(r.id); const name = t ? t.name : 'Untagged';
      const open = ui.open[r.id];
      const kidsHtml = open ? `<div class="kids">${r.kids.map((k) => meter(st.tag(k.id) ? st.tag(k.id).name : 'Other', col(k.id), k.budget, k.spent, scale, true)).join('') || '<p class="mut small">No sub-tag detail for this group.</p>'}${!r.budget ? `<button class="btnlink" data-act="go-budget" data-id="${esc(r.id)}">Set a budget for ${esc(name)}</button>` : ''}</div>` : '';
      return `<div class="grp${open ? ' isopen' : ''}"><button class="rowbtn" data-act="toggle" data-id="${esc(r.id)}" aria-expanded="${!!open}">${meter(name, col(r.id), r.budget, r.spent, scale)}</button>${kidsHtml}</div>`;
    }).join('');

    const trendMonths = [];
    for (let k = -5; k <= 0; k++) {
      const mm = st.addMonths(m, k); const s2 = k === 0 ? sm : st.summary(mm);
      trendMonths.push({ m: mm, label: mLabel(mm), short: mLabel(mm, { month: 'short' }), spent: s2.spent, budget: s2.budget, current: k === 0 });
    }
    ui.charts = {
      burn: { days: N, daily, budget: sm.budget, upto: dayNo - 1, projected, fmt, short, dayLabel: (d) => dLabel(`${m}-${st.pad(d)}`) },
      trend: { months: trendMonths, fmt, short }
    };

    const payers = {};
    for (const e of sm.expenses) payers[e.by] = (payers[e.by] || 0) + e.amt;
    const pids = Object.keys(payers);
    let who = '';
    if (pids.length > 1) {
      const all = Array.from(new Set([S.device.id].concat(Object.keys(S.members)))).sort();
      const color = (id) => SERIES[Math.max(0, all.indexOf(id)) % SERIES.length];
      pids.sort((a, b) => payers[b] - payers[a]);
      who = `<section class="sec"><h3>Who paid</h3><div class="seg">${pids.map((id) => `<i style="width:${((payers[id] / sm.spent) * 100).toFixed(2)}%;background:${color(id)}" title="${esc(st.memberName(id))}"></i>`).join('')}</div>
        <ul class="legend">${pids.map((id) => `<li><i style="background:${color(id)}"></i>${esc(st.memberName(id))}<b>${fmt(payers[id])}</b><span class="mut">${Math.round((payers[id] / sm.spent) * 100)}%</span></li>`).join('')}</ul></section>`;
    }

    return `${banners}
    <section class="band hero">
      <p class="when">${isCur ? `Day ${dayNo} of ${N}` : isPast ? 'Month closed' : 'Upcoming month'}${sm.src && sm.src !== m ? ` · budget carried from ${esc(mLabel(sm.src, { month: 'long' }))}` : ''}</p>
      <h2>${esc(title)}</h2>
      <div class="big"><span class="num">${fmt(sm.spent)}</span><span class="of">${sm.budget ? `spent of ${fmt(sm.budget)}` : 'spent'}</span></div>
      ${sm.budget ? `<div class="meter hm" role="img" aria-label="${Math.round(ratio * 100)}% of the monthly budget used, ${elapsed}% of the month gone"><i class="${hs}" style="width:${(Math.min(ratio / hscale, 1) * 100).toFixed(1)}%"></i>${isCur ? `<b class="pace" style="left:${(elapsed / hscale).toFixed(1)}%"></b>` : ''}<s style="left:${(100 / hscale).toFixed(1)}%"></s></div>
      <div class="hfoot"><span>${Math.round(ratio * 100)}% of budget used</span>${isCur ? `<span><b class="pk"></b>${elapsed}% of the month gone</span>` : ''}</div>` : `<button class="pri onband" data-act="go-budget">Set this month’s budget</button>`}
      ${nOver || nNear ? `<p class="flags">${nOver ? `<span class="st over">${ICON.over}${nOver} tag${nOver > 1 ? 's' : ''} over budget</span>` : ''}${nNear ? `<span class="st near">${ICON.near}${nNear} near the limit</span>` : ''}</p>` : ''}
    </section>
    <section class="sec">
      <div class="sh"><h3>Budget vs. spent by tag</h3><div class="toggle" role="group" aria-label="Sort tags"><button data-act="sort" data-v="used" aria-pressed="${ui.sort === 'used'}">Most used</button><button data-act="sort" data-v="spent" aria-pressed="${ui.sort === 'spent'}">Biggest spend</button></div></div>
      ${rows || '<p class="empty">No budget or spending yet. Add an expense with the + button, or set a budget.</p>'}
      ${rows ? '<p class="cap">Tap a tag to see its sub-tags. The tick on each bar marks 100% of its budget.</p>' : ''}
    </section>
    <section class="sec">
      <h3>Spending through the month</h3>
      <p class="cap">Running total against an even path to the budget${projBy === 'history' ? '. The dotted line adds what you usually spend in the rest of a month' : projBy === 'rate' ? '. The dotted line extends your everyday spending to month end, leaving out big one-off payments' : ''}.</p>
      <div class="chartbox"><svg id="burn" class="chart" role="img" aria-label="Cumulative spending through the month compared with the budget"></svg></div>
    </section>
    <section class="sec">
      <h3>Last 6 months</h3>
      <p class="cap">Columns show spending; dashed caps show that month’s budget. Red columns went over.</p>
      <div class="chartbox"><svg id="trend" class="chart" role="img" aria-label="Spending and budget for the last six months"></svg></div>
    </section>
    ${who}`;
  }
  function drawCharts() {
    if (!ui.charts) return;
    const b = $('#burn'), t = $('#trend');
    if (b) ch.burn(b, ui.charts.burn);
    if (t) ch.trend(t, ui.charts.trend);
  }

  /* ---------------- expenses ---------------- */
  function expenseList() {
    const q = ui.q.toLowerCase();
    const xs = st.expensesIn(ui.month).filter((e) => (!ui.fg || st.rootId(e.tag) === ui.fg) && (!q || (st.tagLabel(e.tag) + ' ' + (e.note || '') + ' ' + st.memberName(e.by)).toLowerCase().includes(q)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
    if (!xs.length) return '<p class="empty">No expenses match. Tap + to add one.</p>';
    const total = xs.reduce((s, e) => s + e.amt, 0);
    let h = `<p class="cap">${xs.length} expense${xs.length > 1 ? 's' : ''} · ${fmt(total)}</p>`; let day = '';
    for (const e of xs) {
      if (e.date !== day) {
        day = e.date;
        const dt = xs.filter((x) => x.date === day).reduce((s, x) => s + x.amt, 0);
        h += `<h4 class="day"><span>${esc(dLabel(day))}</span><span>${fmt(dt)}</span></h4>`;
      }
      h += `<button class="xrow" data-act="edit-x" data-id="${esc(e.id)}"><i style="background:${col(e.tag)}"></i><span class="xt"><b>${esc(st.tagLabel(e.tag))}</b><span class="mut">${esc([e.note, st.memberName(e.by)].filter(Boolean).join(' · '))}</span></span><span class="xa">${fmt(e.amt)}</span></button>`;
    }
    return h;
  }
  function vExpenses() {
    const present = Array.from(new Set(st.expensesIn(ui.month).map((e) => st.rootId(e.tag))));
    const gs = st.groups(true).filter((g) => present.includes(g.id));
    return `<section class="band small"><h2>Expenses in ${esc(mLabel(ui.month))}</h2>
      <input id="xq" class="search" type="search" placeholder="Search notes, tags or people" value="${esc(ui.q)}" aria-label="Search expenses">
      <div class="chips filt"><button class="chip${!ui.fg ? ' on' : ''}" data-act="fg" data-id="">All</button>${gs.map((g) => `<button class="chip${ui.fg === g.id ? ' on' : ''}" data-act="fg" data-id="${esc(g.id)}"><i style="background:${col(g.id)}"></i>${esc(g.name)}</button>`).join('')}</div></section>
      <section class="sec" id="xlist">${expenseList()}</section>`;
  }

  /* ---------------- budget ---------------- */
  function budgetTotals() {
    const { src, map } = st.budgetsFor(ui.month);
    const sm = st.summary(ui.month);
    return { src, map, alloc: sm.budget, income: map._income || 0, rows: sm.rows };
  }
  function vBudget() {
    const m = ui.month; const { src, map, alloc, income } = budgetTotals();
    const lines = {};
    for (const t in map) if (t !== '_income') lines[st.rootId(t)] = true;
    ui.pendingB.forEach((t) => { lines[st.rootId(t)] = true; });
    const gids = Object.keys(lines).filter((g) => st.tag(g)).sort((a, b) => (st.tag(a).order ?? 999) - (st.tag(b).order ?? 999));
    const input = (tid, val, ph) => `<input class="bin" id="b-${esc(tid)}" data-tag="${esc(tid)}" inputmode="decimal" autocomplete="off" value="${plain(val || 0)}" placeholder="${esc(ph || '0')}" aria-label="Budget for ${esc(st.tagLabel(tid))}">`;
    const body = gids.map((g) => {
      const kidIds = Object.keys(map).filter((t) => t !== g && st.rootId(t) === g).concat(ui.pendingB.filter((t) => t !== g && st.rootId(t) === g && !(t in map)));
      return `<div class="bl"><div class="blh"><span class="nm"><i style="background:${col(g)}"></i>${esc(st.tag(g).name)}</span><label class="money"><span>${esc(SYM)}</span>${input(g, map[g], kidIds.length ? 'Auto' : '0')}</label><button class="rm" data-act="rm-b" data-id="${esc(g)}" aria-label="Remove ${esc(st.tag(g).name)} from budget">×</button></div>
        ${kidIds.map((k) => `<div class="blk"><span class="nm">${esc(st.tag(k) ? st.tag(k).name : k)}</span><label class="money"><span>${esc(SYM)}</span>${input(k, map[k])}</label><button class="rm" data-act="rm-b" data-id="${esc(k)}" aria-label="Remove ${esc(st.tagLabel(k))} from budget">×</button></div>`).join('')}
        <p class="bsub" id="bs-${esc(g)}">${subNote(g)}</p></div>`;
    }).join('');
    return `<section class="band small">
      <h2>Budget for ${esc(mLabel(m))}</h2>
      <div class="kpis">
        <label class="kpi"><span>Monthly income</span><span class="money"><span>${esc(SYM)}</span>${input('_income', income, 'Optional')}</span></label>
        <div class="kpi"><span>Allocated</span><b id="b-alloc">${fmt(alloc)}</b></div>
        <div class="kpi"><span id="b-leftl">${income && alloc > income ? 'Over-allocated' : 'Left to allocate'}</span><b id="b-left" class="${income && alloc > income ? 'neg' : ''}">${income ? fmt(Math.abs(income - alloc)) : '—'}</b></div>
      </div>
      <p class="note-inline" id="b-note">${src && src !== m ? `Carried over from ${esc(mLabel(src))}. Changes here apply from ${esc(mLabel(m))} onward.` : src ? 'This budget repeats every month until you change it.' : 'No budget yet. Pick tags below and give each an amount.'}</p>
      <div class="btns"><button data-act="suggest">Suggest from last 3 months</button>${src === m && st.budgetsFor(st.addMonths(m, -1)).src ? '<button data-act="reset-b">Use last month’s budget</button>' : ''}</div>
    </section>
    <section class="sec"><h3>Budget lines</h3>${body || '<p class="empty">Nothing budgeted yet. Tap tags below to add them.</p>'}</section>
    <section class="sec"><h3>Add tags to the budget</h3><p class="cap">Tap a group to budget it as a whole, then optionally split it across its sub-tags.</p><div id="b-pick"></div></section>`;
  }
  function subNote(g) {
    const { map } = st.budgetsFor(ui.month);
    let kidSum = 0; for (const t in map) if (t !== g && t !== '_income' && st.rootId(t) === g) kidSum += map[t];
    if (!kidSum) return '';
    if (!map[g]) return `Group total ${fmt(kidSum)} (sum of sub-tags)`;
    return kidSum > map[g] ? `<span class="neg">Sub-tags add up to ${fmt(kidSum)}, more than the group’s ${fmt(map[g])}</span>` : `${fmt(kidSum)} of ${fmt(map[g])} split into sub-tags`;
  }
  function updBudget() {
    const { src, alloc, income } = budgetTotals();
    $('#b-alloc').textContent = fmt(alloc);
    const over = income && alloc > income;
    $('#b-left').textContent = income ? fmt(Math.abs(income - alloc)) : '—';
    $('#b-left').className = over ? 'neg' : '';
    $('#b-leftl').textContent = over ? 'Over-allocated' : 'Left to allocate';
    if (src === ui.month) $('#b-note').textContent = 'This budget repeats every month until you change it.';
    $$('.bsub').forEach((p) => { p.innerHTML = subNote(p.id.slice(3)); });
  }
  function mountBudget() {
    const box = $('#b-pick'); if (!box) return;
    const has = (id) => id in st.budgetsFor(ui.month).map || ui.pendingB.includes(id);
    picker(box, {
      isOn: has,
      onPick: (id) => {
        if (!has(id)) ui.pendingB.push(id);
        const y = scrollY; render(); scrollTo(0, y);
        const i = $('#b-' + CSS.escape(id)); if (i) i.focus({ preventScroll: true });
      }
    });
  }

  /* ---------------- tags ---------------- */
  function vTags() {
    const gs = st.groups();
    const archived = st.live('tags').filter((t) => t.arch);
    return `<section class="band small"><h2>Tags</h2><p>Groups like Utilities hold sub-tags like Gas, Water and Electricity. Rename, recolour or move any tag. Tag changes sync to your family.</p>
      <div class="btns"><button class="pri" data-act="new-tag">New group</button></div></section>
      <section class="sec">${gs.map((g) => `<div class="tg"><button class="tgh" data-act="edit-tag" data-id="${esc(g.id)}"><i style="background:${col(g.id)}"></i><b>${esc(g.name)}</b><span class="mut">Edit</span></button>
        <div class="chips">${st.kids(g.id).map((k) => `<button class="chip" data-act="edit-tag" data-id="${esc(k.id)}">${esc(k.name)}</button>`).join('')}<button class="chip add" data-act="new-tag" data-id="${esc(g.id)}">+ Sub-tag</button></div></div>`).join('')}</section>
      ${archived.length ? `<section class="sec"><h3>Archived</h3><p class="cap">Hidden from pickers; past expenses keep them.</p><div class="chips">${archived.map((t) => `<button class="chip" data-act="edit-tag" data-id="${esc(t.id)}">${esc(st.tagLabel(t.id))}</button>`).join('')}</div></section>` : ''}`;
  }
  function tagSheet(id, parentForNew) {
    const t = id ? st.tag(id) : null;
    const isGroup = t ? st.isRoot(t) : !parentForNew;
    const hasKids = t && st.kids(t.id, true).length;
    let color = t ? (t.color || st.tagColor(t)) : st.COLORS[st.groups(true).length % st.COLORS.length];
    const used = t && st.tagInUse(t.id);
    sheet(`<form id="tf" class="form" novalidate><h2>${t ? 'Edit tag' : parentForNew ? 'New sub-tag' : 'New group'}</h2>
      <label>Name<input id="t-name" maxlength="40" value="${esc(t ? t.name : '')}" autocomplete="off" autofocus></label>
      <label>Put it under<select id="t-parent"${hasKids ? ' disabled' : ''}><option value="">Nothing (it is a group)</option>${st.groups().filter((g) => !t || g.id !== t.id).map((g) => `<option value="${esc(g.id)}"${(t ? t.parent : parentForNew) === g.id ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      ${hasKids ? '<p class="cap">This group has sub-tags, so it stays a group.</p>' : ''}
      <div class="field" id="t-colors"${isGroup ? '' : ' hidden'}><p class="lbl">Colour</p><div class="sw">${st.COLORS.map((c) => `<button type="button" class="swb${c === color ? ' on' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c === color}"></button>`).join('')}</div></div>
      <p class="err" id="t-err" role="alert"></p>
      <div class="btns"><button class="pri" type="submit">${t ? 'Save' : 'Add tag'}</button>
      ${t ? (t.arch ? '<button type="button" id="t-arch">Unarchive</button>' : used ? '<button type="button" id="t-arch">Archive</button>' : '<button type="button" class="danger" id="t-del">Delete</button>') : ''}</div>
      ${t && used && !t.arch ? '<p class="cap">This tag has expenses or a budget, so it can be archived but not deleted.</p>' : ''}</form>`, (p) => {
      const par = $('#t-parent', p);
      par.onchange = () => { $('#t-colors', p).hidden = !!par.value; };
      $$('.swb', p).forEach((b) => b.onclick = () => { color = b.dataset.c; $$('.swb', p).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); });
      $('#tf', p).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const name = $('#t-name', p).value.trim();
        if (!name) { $('#t-err', p).textContent = 'Give the tag a name.'; return; }
        const parent = hasKids ? null : par.value || null;
        if (t) st.updateTag(t.id, { name, parent, color: parent ? t.color : color });
        else st.addTag(name, parent, color);
        closeSheet(); render(); toast(t ? 'Tag saved' : `Tag “${name}” added`);
      });
      const a = $('#t-arch', p);
      if (a) a.onclick = () => { st.updateTag(t.id, { arch: t.arch ? 0 : 1 }); closeSheet(); render(); toast(t.arch ? 'Tag restored' : 'Tag archived'); };
      const d = $('#t-del', p);
      if (d) d.onclick = () => {
        const old = st.remove('tags', t.id); const kidsOld = st.kids(t.id, true).map((k) => st.remove('tags', k.id));
        closeSheet(); render();
        toast('Tag deleted', () => { st.restore('tags', old); kidsOld.forEach((k) => st.restore('tags', k)); });
      };
    });
  }

  /* ---------------- family & sync ---------------- */
  function vFamily() {
    const fam = S.family; const n = st.unsharedCount();
    const others = st.live('members').filter((m) => m.id !== S.device.id);
    const ua = navigator.userAgent;
    const iOS = /iphone|ipad|ipod/i.test(ua);
    const firefox = /Firefox\/|FxiOS/.test(ua);
    const samsung = /SamsungBrowser/.test(ua);
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    return `<section class="band small"><h2>Family and sync</h2>
      <p>Everything is stored on this phone and works without internet. It is shared only with phones you add to your family, and only in encrypted form.</p></section>
    <section class="sec"><h3>This phone</h3>
      <div class="two"><label>Your name<input id="f-name" maxlength="30" placeholder="e.g. Asha" value="${esc(S.device.name || '')}" autocomplete="off"></label>
      <label>Currency<select id="f-cur">${CURRENCIES.map((c) => `<option${c === st.getMeta('currency', 'USD') ? ' selected' : ''}>${c}</option>`).join('')}</select></label></div>
      <p class="cap">Your name shows on the expenses you add. Currency is shared with your family.</p></section>
    <section class="sec"><h3>${fam ? esc(fam.name) : 'Family'}</h3>
      ${fam ? `<ul class="people"><li><b>${esc(S.device.name || 'Me')}</b><span class="mut">this phone</span></li>${others.map((m) => `<li><b>${esc(m.name || 'Family member')}</b><span class="mut">${S.peers[m.id] ? 'last synced ' + esc(ago(S.peers[m.id].at)) : 'synced through others'}</span></li>`).join('')}</ul>
        <div class="btns"><button data-act="invite">Invite a family member</button></div>`
        : `<p>Create a family on one phone, then add the others by scanning its invite code. Each phone keeps working offline and catches up when you sync.</p>
        <div class="btns"><button class="pri" data-act="fam-create">Create a family</button><button data-act="fam-join">Join with an invite code</button></div>`}
    </section>
    ${fam ? `<section class="sec"><h3>Sync now</h3>
      <p class="status-line">${n ? `<span class="st near">${ICON.near}${n} change${n > 1 ? 's' : ''} on this phone not yet shared</span>` : `<span class="st ok">${ICON.ok}Everything on this phone has been shared</span>`}</p>
      <div class="opts">
        <div class="opt"><h4>Live sync, phone to phone</h4><p>Both phones on the same Wi-Fi, or one phone’s hotspot. No internet needed. Each phone scans the other’s QR code once.</p><button class="pri" data-act="live">Sync now</button></div>
        <div class="opt"><h4>Send or receive an update</h4><p>An encrypted file or message. Pass it by AirDrop, Nearby Share, Bluetooth or any chat app. Only your family can open it.</p><div class="btns"><button data-act="send">Send update</button><button data-act="recv">Receive update</button></div></div>
      </div></section>` : ''}
    <section class="sec"><h3>Install on your phone</h3>
      ${standalone ? '<p>Installed. Budget tracker opens from your home screen and works offline.</p>' : iOS ? '<p>In Safari, tap Share, then Add to Home Screen. Use the home screen icon from then on: it keeps its own data, separate from Safari.</p>' : firefox ? '<p>In Firefox, tap the ⋮ menu, then Add app to Home screen (or Add to Home screen), then Add. Keep “Delete browsing data on quit” switched off in Firefox settings, or your budget is erased each time Firefox closes.</p>'
        : samsung ? '<p>In Samsung Internet, tap the menu, then Add page to, then Home screen.</p>'
          : '<p>Open your browser’s menu and choose Install app or Add to Home screen. It then works offline like any other app.</p>'}
      ${installEvt ? '<div class="btns"><button class="pri" data-act="install">Install app</button></div>' : ''}
      <h4 class="offh">Works without the website?</h4>
      <p class="status-line" id="offl">Checking this phone’s offline copy…</p></section>
    <section class="sec"><h3>Backup</h3><p>A plain, unencrypted copy of everything, to keep somewhere safe or move to a new phone.</p>
      <div class="btns"><button data-act="backup">Export backup</button><button data-act="restore">Restore backup</button></div></section>
    <section class="sec"><h3>Start over</h3>
      <div class="btns">${S.sample ? '<button data-act="clear-sample">Clear sample data</button>' : fam ? '' : '<button data-act="load-sample">Load sample data</button>'}${fam ? '<button class="danger" data-act="fam-leave">Leave family</button>' : ''}<button class="danger" data-act="erase">Erase this phone</button></div></section>`;
  }
  /* Is the whole app saved on this phone, so it runs with no website and no internet? */
  const OFFLINE_FILES = ['index.html', 'manifest.webmanifest', 'css/app.css', 'js/vendor/qrcode.js', 'js/vendor/jsqr.js', 'js/store.js', 'js/sync.js', 'js/charts.js', 'js/app.js', 'fonts/outfit-600.woff2', 'fonts/inter-400.woff2', 'fonts/inter-600.woff2', 'icons/icon.svg'];
  async function offlineStatus() {
    try {
      if (!('caches' in window) || !('serviceWorker' in navigator)) return { ok: false, why: 'This browser view cannot keep an offline copy. Open the app from its home-screen icon.' };
      const reg = await navigator.serviceWorker.getRegistration();
      const names = (await caches.keys()).filter((k) => /^bt-v\d+$/.test(k)).sort((a, b) => Number(b.slice(4)) - Number(a.slice(4)));
      if (!reg || !reg.active || !names.length) return { ok: false, why: 'Not saved yet. Open the app from its home-screen icon once while online, then check again.' };
      const cache = await caches.open(names[0]);
      const missing = [];
      for (const f of OFFLINE_FILES) if (!(await cache.match(new URL(f, location.href).href))) missing.push(f);
      if (missing.length) return { ok: false, why: `Only partly saved (${missing.length} file${missing.length > 1 ? 's' : ''} missing). Open the app once more while online, then check again.` };
      return { ok: true, version: names[0].slice(4) };
    } catch (e) { return { ok: false, why: 'Could not check the offline copy here.' }; }
  }
  async function showOffline() {
    const el = $('#offl'); if (!el) return;
    const r = await offlineStatus();
    if (!document.body.contains(el)) return;
    el.innerHTML = r.ok
      ? `<span class="st ok">${ICON.ok}Yes. The full app (version ${esc(r.version)}) is saved on this phone and runs with no internet and no website.</span>`
      : `<span class="st near">${ICON.near}Not yet. ${esc(r.why)}</span>`;
  }
  function mountFamily() {
    const nm = $('#f-name'); if (!nm) return;
    showOffline();
    nm.addEventListener('change', () => { st.setMyName(nm.value.trim().slice(0, 30)); toast('Name saved'); });
    $('#f-cur').addEventListener('change', (e) => { st.setMeta('currency', e.target.value); setupFmt(); render(); toast('Currency set to ' + e.target.value); });
  }
  function familyGuard() {
    if (!sy.hasCrypto()) { toast('Sync needs a secure (https) page. Open the installed app.'); return false; }
    return true;
  }
  function famCreate() {
    if (!familyGuard()) return;
    sheet(`<form id="fc" class="form"><h2>Create a family</h2><label>Family name<input id="fc-name" maxlength="40" placeholder="e.g. The Sharmas" autofocus autocomplete="off"></label>
      ${S.device.name ? '' : '<label>Your name<input id="fc-me" maxlength="30" placeholder="e.g. Asha" autocomplete="off"></label>'}
      <p class="cap">This phone creates a secret family key. It never leaves your family’s phones.${S.sample ? ' Sample data will be cleared first.' : ''}</p>
      <div class="btns"><button class="pri" type="submit">Create</button></div></form>`, (p) => {
      $('#fc', p).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const me = $('#fc-me', p); if (me && me.value.trim()) st.setMyName(me.value.trim());
        if (!S.device.name) st.setMyName('Me');
        if (S.sample) st.clearSample();
        sy.createFamily($('#fc-name', p).value.trim() || 'Our family');
        render(); inviteSheet();
      });
    });
  }
  function scanBlock(target, after) {
    if (!sy.scanner.supported()) return { html: '', mount() {} };
    return {
      html: `<button type="button" class="scanbtn">Scan QR code</button><div class="scanbox" hidden><video playsinline muted></video><p class="cap">Point the camera at the code on the other phone.</p></div>`,
      mount(p) {
        const b = $('.scanbtn', p), box = $('.scanbox', p), v = $('video', p);
        b.onclick = async () => {
          box.hidden = false; b.hidden = true;
          try {
            const stop = await sy.scanner.run(v, (code) => { box.hidden = true; b.hidden = false; target.value = code; after && after(); });
            cleanup.push(stop);
          } catch (e) { box.hidden = true; b.hidden = false; toast('Camera not available. Paste the code instead.'); }
        };
      }
    };
  }
  function famJoin() {
    if (!familyGuard()) return;
    const sc = { html: '', mount() {} };
    const p = sheet(`<form id="fj" class="form"><h2>Join a family</h2><p>On a phone that is already in the family, open Family › Invite a family member. Scan its QR code or paste its invite code here.</p>
      <label>Invite code<textarea id="fj-code" rows="3" placeholder="BTF1-…" autocomplete="off" spellcheck="false"></textarea></label><div id="fj-scan"></div>
      ${S.device.name ? '' : '<label>Your name<input id="fj-me" maxlength="30" placeholder="e.g. Rahul" autocomplete="off"></label>'}
      <p class="err" id="fj-err" role="alert"></p><div class="btns"><button class="pri" type="submit">Join</button></div></form>`);
    const ta = $('#fj-code', p);
    const s2 = scanBlock(ta, () => $('#fj').requestSubmit()); $('#fj-scan', p).innerHTML = s2.html; s2.mount(p); void sc;
    $('#fj', p).addEventListener('submit', (ev) => {
      ev.preventDefault();
      try {
        sy.readInvite(ta.value);
        const me = $('#fj-me', p); if (me && me.value.trim()) st.setMyName(me.value.trim());
        if (!S.device.name) st.setMyName('Me');
        if (S.sample) st.clearSample();
        const fam = sy.joinFamily(ta.value);
        render();
        sheet(`<h2>You joined ${esc(fam.name)}</h2><p>Now sync once with the phone that invited you to get the family’s budget and tags.</p><div class="btns"><button class="pri" data-act="live">Sync now</button><button data-act="recv">Receive an update</button></div>`);
      } catch (e) { $('#fj-err', p).textContent = e.message; }
    });
  }
  function inviteSheet() {
    const code = sy.inviteCode(S.family);
    sheet(`<h2>Invite to ${esc(S.family.name)}</h2><p>On the new phone: open Budget tracker › Family › Join with an invite code, then scan this QR code or paste the code.</p>
      <div class="qrwrap">${sy.qrSvg(code)}</div>
      <textarea readonly rows="3" id="inv" spellcheck="false">${esc(code)}</textarea>
      <div class="btns"><button class="pri" id="inv-copy">Copy invite code</button><button id="inv-share">Share…</button></div>
      <p class="warnline">${ICON.near}Anyone with this code can read and change your family budget. Share it in person or in a private chat, never in a group or post.</p>`, (p) => {
      $('#inv-copy', p).onclick = async () => toast((await copy(code)) ? 'Invite code copied' : 'Select the code and copy it');
      $('#inv-share', p).onclick = async () => { const r = await share('Budget tracker family invite', code); if (r === 'copied') toast('Invite code copied'); };
    });
  }
  async function sendSheet() {
    if (!familyGuard()) return;
    let code;
    try { code = await sy.makePackage(); } catch (e) { toast(e.message); return; }
    const fname = `budget-update-${st.today()}.txt`;
    sheet(`<h2>Send an update</h2><p>This is everything on this phone, encrypted with your family key (${Math.ceil(code.length / 1024)} KB). Send it to a family member any way you like. They open Family › Receive update.</p>
      <div class="btns"><button class="pri" id="s-share">Share file…</button><button id="s-copy">Copy as text</button><button id="s-dl">Save file</button></div>
      <details><summary>Show the update text</summary><textarea readonly rows="4" spellcheck="false">${esc(code)}</textarea></details>`, (p) => {
      const done = (how) => { st.markShared(); toast(how); render(); };
      $('#s-share', p).onclick = async () => { const r = await share('Budget tracker update', code, fname); if (r === 'shared') done('Update shared'); else if (r === 'copied') done('Sharing is not available here, so the update was copied'); };
      $('#s-copy', p).onclick = async () => { if (await copy(code)) done('Update copied. Paste it in a chat to a family member.'); else toast('Copy failed. Open “Show the update text” and copy it.'); };
      $('#s-dl', p).onclick = () => { if (download(fname, code)) done('Update file saved'); else toast('Saving files is blocked here. Use Copy instead.'); };
    });
  }
  function recvSheet() {
    if (!familyGuard()) return;
    const p = sheet(`<form id="rf" class="form"><h2>Receive an update</h2><p>Open the update file, or paste the update text a family member sent you. Updates merge: nothing on this phone is lost.</p>
      <label>Update file<input type="file" id="r-file" accept=".txt,text/plain"></label>
      <label>Or paste the update text<textarea id="r-text" rows="4" placeholder="BTS1-…" spellcheck="false"></textarea></label>
      <p class="err" id="r-err" role="alert"></p><div class="btns"><button class="pri" type="submit">Apply update</button></div></form>`);
    $('#r-file', p).onchange = async (e) => { $('#r-text', p).value = await readFile(e.target); };
    $('#rf', p).addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const r = await sy.applyPackage($('#r-text', p).value);
        closeSheet(); render();
        toast(`Update from ${r.from ? r.from.name : 'family'} applied: ${r.changed} change${r.changed === 1 ? '' : 's'}`);
      } catch (e) { $('#r-err', p).textContent = e.message; }
    });
  }
  function liveSheet() {
    if (!familyGuard()) return;
    if (!sy.live.supported()) { toast('Live sync is not available in this browser. Use Send update instead.'); return; }
    const canScan = sy.scanner.supported();
    const p = sheet(`<h2>Sync now</h2>
      <div id="l-intro"><p>Both phones on the same Wi-Fi, or one phone’s hotspot. Open this screen on both phones, then tap <b>Start</b> on one and <b>Join</b> on the other.</p>
      <div class="btns" id="l-choose"><button class="pri" id="l-start">Start</button><button id="l-join">Join</button></div>
      ${canScan ? '<p class="cap">Tap Allow when asked for the camera. The phones scan each other’s codes, and the camera being on lets the browser share this phone’s Wi-Fi address, so the other phone can find it. This matters most on the phone that taps Start. Nothing is recorded.</p>' : ''}
      <details class="more"><summary>More options</summary><label class="check"><input type="checkbox" id="l-net"> Phones are not on the same network: connect over the internet (data stays encrypted)</label></details></div>
      <div id="l-body"></div><p id="l-status" class="status" role="status"></p><div id="l-after"></div>
      <details class="more" id="l-dbg" hidden><summary>Troubleshooting details</summary><p class="cap">If syncing fails, open this on both phones and send the text to whoever is helping you. It holds only the phones’ addresses on your Wi-Fi: no budget data and no family key.</p><pre class="diag" id="l-diag"></pre><div class="btns"><button id="l-dcopy">Copy details</button></div></details>`);
    const body = $('#l-body', p), stat = $('#l-status', p);
    const dbg = $('#l-dbg', p);
    const fillDbg = async () => {
      const vs = ('caches' in window) ? (await caches.keys().catch(() => [])).filter((k) => /^bt-v\d+$/.test(k)).join(',') : '';
      const ua = navigator.userAgent.replace(/^Mozilla\/5\.0 /, '');
      $('#l-diag', p).textContent = 'Budget tracker ' + (vs || '?') + '\nBrowser: ' + ua + '\nCamera on: ' + (cam ? 'yes' : 'no') + '\n' + await sy.live.details();
    };
    dbg.addEventListener('toggle', () => { if (dbg.open) fillDbg(); });
    $('#l-dcopy', p).onclick = async () => { await fillDbg(); toast((await copy($('#l-diag', p).textContent)) ? 'Details copied' : 'Select the text and copy it'); };
    const say = (s) => { stat.textContent = s; };
    let cam = null, stopWatch = null;
    const camOff = () => { if (stopWatch) stopWatch(); stopWatch = null; sy.scanner.stop(cam); cam = null; const v = $('video', body); if (v) v.srcObject = null; };
    const camOn = async () => {
      if (!canScan) return null;
      const req = sy.scanner.camera();
      /* if the camera question is never answered, carry on with copy and paste */
      try { cam = await Promise.race([req, new Promise((r) => setTimeout(() => r(null), 30000))]); } catch (e) { cam = null; }
      if (!cam) req.then((s) => sy.scanner.stop(s), () => {});
      return cam;
    };
    const noCamStart = canScan ? 'The camera was not allowed, so the other phone may not be able to find this one. Tap Start on the other phone instead, or allow the camera for this app in the browser’s site settings. You can still copy and paste the codes below.' : '';
    const noCamJoin = canScan ? 'The camera was not allowed, so paste the start code below.' : '';
    sy.live.onstatus = (s, extra) => {
      if (s === 'connecting') say('Connecting…');
      else if (s === 'connected') say('Connected. Swapping updates…');
      else if (s === 'waiting') say('Waiting for the other phone to scan…');
      else if (s === 'failed') { say(extra || 'Something went wrong. Try again.'); dbg.hidden = false; if (dbg.open) fillDbg(); }
      else if (s === 'closed') say('The connection closed before finishing. Try again.');
      else if (s === 'done') {
        camOff(); body.innerHTML = '';
        say(`Synced with ${extra.from ? extra.from.name : 'family'}. ${extra.changed} change${extra.changed === 1 ? '' : 's'} received.`);
        $('#l-after', p).innerHTML = '<div class="btns"><button class="pri" data-act="close">Done</button></div>';
        render();
      }
    };
    cleanup.push(() => { camOff(); sy.live.onstatus = null; sy.live.reset(); });
    const viewfinder = '<div class="scanbox"><video playsinline muted></video></div>';
    const qr = (code) => `<div class="qrwrap sm">${sy.qrSvg(code)}</div>`;
    const copyBlock = (code, label) => `<textarea readonly rows="3" spellcheck="false" class="lcode">${esc(code)}</textarea><div class="btns"><button class="lc-copy">Copy ${label}</button><button class="lc-share">Share…</button></div>`;
    const wireCopy = (code) => {
      $('.lc-copy', body).onclick = async () => toast((await copy(code)) ? 'Copied' : 'Select the code and copy it');
      $('.lc-share', body).onclick = () => share('Budget tracker sync code', code);
    };
    const wrong = { O: 'That is a reply code. Scan the code on the phone that tapped Start.', A: 'That is a start code. Scan the code that appeared on the other phone.' };
    const scanFor = (kind, go) => {
      const v = $('video', body); if (!cam || !v) return;
      stopWatch = sy.scanner.watch(v, cam, async (t) => {
        if (/BTF1-/.test(t)) { say('That is a family invite, not a sync code.'); return false; }
        if (!new RegExp('BT' + kind + '1-').test(t)) { say(/BT[OA]1-/.test(t) ? wrong[kind] : 'That QR code is not from Budget tracker.'); return false; }
        return go(t);
      });
    };

    /* Phone A: show a code, then scan the reply */
    $('#l-start', p).onclick = async () => {
      $('#l-intro', p).hidden = true; say('Preparing…');
      await camOn(); /* on before the code is made, so the code carries this phone's Wi-Fi address */
      try {
        const code = await sy.live.start($('#l-net', p).checked);
        body.innerHTML = `<ol class="steps"><li>Let the other phone scan this code.${qr(code)}</li>
          <li>Then scan the code that appears on the other phone.${cam ? viewfinder : ''}
          <details class="more" ${cam ? '' : 'open'}><summary>Can’t scan? Copy and paste instead</summary>
            <p class="cap">Send this start code to the other phone:</p>${copyBlock(code, 'start code')}
            <label>Paste the reply code here<textarea id="l-reply" rows="3" placeholder="BTA1-…" spellcheck="false"></textarea></label>
            <div class="btns"><button class="pri" id="l-go">Connect</button></div></details></li></ol>`;
        wireCopy(code); say(cam ? '' : noCamStart); dbg.hidden = false;
        const accept = async (text) => { try { await sy.live.accept(text); camOff(); return true; } catch (e) { say(e.message); return false; } };
        scanFor('A', accept);
        $('#l-go', body).onclick = () => accept($('#l-reply', body).value);
      } catch (e) { camOff(); say(e.message || 'Could not start. Try again.'); $('#l-intro', p).hidden = false; }
    };

    /* Phone B: scan, then show the reply */
    $('#l-join', p).onclick = async () => {
      $('#l-intro', p).hidden = true;
      await camOn(); /* stays on until the reply code is made, so the reply carries this phone's Wi-Fi address */
      body.innerHTML = `<p class="steplead">Scan the code on the phone that tapped Start.</p>${cam ? viewfinder : ''}
        <details class="more" ${cam ? '' : 'open'}><summary>Can’t scan? Paste the code instead</summary>
          <label>Start code from the other phone<textarea id="l-code" rows="3" placeholder="BTO1-…" spellcheck="false"></textarea></label>
          <div class="btns"><button class="pri" id="l-ans">Make reply code</button></div></details>`;
      say(cam ? '' : noCamJoin);
      let busy = false;
      const reply = async (text) => {
        if (busy) return false; busy = true; say('Preparing reply…');
        try {
          const code = await sy.live.answer(text, $('#l-net', p).checked);
          camOff();
          body.innerHTML = `<p class="steplead">Now let the other phone scan this code. Keep this screen open.</p>${qr(code)}
            <details class="more"><summary>Can’t scan? Copy the reply code</summary>${copyBlock(code, 'reply code')}</details>`;
          wireCopy(code); dbg.hidden = false;
          return true;
        } catch (e) { say(e.message); busy = false; return false; }
      };
      scanFor('O', reply);
      $('#l-ans', body).onclick = () => reply($('#l-code', body).value);
    };
  }
  function backupSheet() {
    const text = st.backup(); const fname = `budget-backup-${st.today()}.json`;
    sheet(`<h2>Export backup</h2><p>This file is not encrypted. Keep it somewhere private.</p>
      <div class="btns"><button class="pri" id="bk-dl">Save file</button><button id="bk-share">Share…</button><button id="bk-copy">Copy</button></div>`, (p) => {
      $('#bk-dl', p).onclick = () => { if (!download(fname, text)) toast('Saving files is blocked here. Use Copy instead.'); };
      $('#bk-share', p).onclick = () => share('Budget tracker backup', text, fname);
      $('#bk-copy', p).onclick = async () => toast((await copy(text)) ? 'Backup copied' : 'Copy failed');
    });
  }
  function restoreSheet() {
    const p = sheet(`<form id="rs" class="form"><h2>Restore backup</h2><p>The backup merges into what is on this phone. Newer changes win.</p>
      <label>Backup file<input type="file" id="rs-file" accept=".json,application/json,text/plain"></label>
      <label>Or paste the backup text<textarea id="rs-text" rows="4" spellcheck="false"></textarea></label>
      <p class="err" id="rs-err" role="alert"></p><div class="btns"><button class="pri" type="submit">Restore</button></div></form>`);
    $('#rs-file', p).onchange = async (e) => { $('#rs-text', p).value = await readFile(e.target); };
    $('#rs', p).addEventListener('submit', (ev) => {
      ev.preventDefault();
      try { const n = st.restoreBackup($('#rs-text', p).value); closeSheet(); render(); toast(`Backup restored: ${n} records`); } catch (e) { $('#rs-err', p).textContent = e.message || 'That is not a valid backup.'; }
    });
  }

  /* ---------------- actions ---------------- */
  const ACT = {
    close: closeSheet,
    toggle: (b) => { ui.open[b.dataset.id] = !ui.open[b.dataset.id]; render(); },
    sort: (b) => { ui.sort = b.dataset.v; render(); },
    'go-budget': (b) => { if (b.dataset.id) ui.pendingB.push(b.dataset.id); location.hash = 'budget'; },
    'edit-x': (b) => expenseSheet(b.dataset.id),
    fg: (b) => { ui.fg = b.dataset.id; render(); },
    'rm-b': (b) => {
      const id = b.dataset.id;
      const { map } = st.budgetsFor(ui.month);
      const kidsIds = st.tag(id) && !st.tag(id).parent ? Object.keys(map).filter((t) => t !== id && st.rootId(t) === id) : [];
      ui.pendingB = ui.pendingB.filter((t) => t !== id && !kidsIds.includes(t));
      if (id in map) st.setBudget(ui.month, id, 0);
      kidsIds.forEach((k) => st.setBudget(ui.month, k, 0));
      render();
    },
    suggest: async () => {
      const sums = {}; let months = 0;
      for (let k = 1; k <= 3; k++) {
        const s = st.summary(st.addMonths(ui.month, -k)); if (s.spent) months++;
        for (const r of s.rows) sums[r.id] = (sums[r.id] || 0) + r.spent;
      }
      if (!months) { toast('No spending in the last 3 months to learn from.'); return; }
      if (!(await ask('Replace this month’s budget?', `Each group gets its average spend over the last ${months} month${months > 1 ? 's' : ''}, rounded up. Sub-tag splits are removed. Income stays.`, 'Replace budget'))) return;
      const map = {}; const inc = st.budgetsFor(ui.month).map._income; if (inc) map._income = inc;
      for (const id in sums) { if (id === '_none') continue; const avg = sums[id] / months; const stp = avg >= 100000 ? 5000 : avg >= 10000 ? 1000 : 100; map[id] = Math.ceil(avg / stp) * stp; }
      st.replaceBudget(ui.month, map); ui.pendingB = []; render(); toast('Budget suggested from your spending');
    },
    'reset-b': async () => {
      if (!(await ask('Use last month’s budget?', 'This month’s own changes are dropped and last month’s budget carries over again.', 'Use last month’s'))) return;
      st.carryBudget(ui.month); ui.pendingB = []; render(); toast('Last month’s budget is back');
    },
    'new-tag': (b) => tagSheet(null, b.dataset.id || null),
    'edit-tag': (b) => tagSheet(b.dataset.id),
    'fam-create': famCreate,
    'fam-join': famJoin,
    invite: inviteSheet,
    send: sendSheet,
    recv: recvSheet,
    live: liveSheet,
    backup: backupSheet,
    restore: restoreSheet,
    install: async () => { if (installEvt) { installEvt.prompt(); await installEvt.userChoice.catch(() => null); installEvt = null; render(); } },
    'clear-sample': async () => { if (await ask('Clear sample data?', 'Sample expenses and budgets are removed. Your tags and anything you added stay.', 'Clear sample data', true)) { st.clearSample(); render(); toast('Sample data cleared'); } },
    'load-sample': () => { st.seedSample(); render(); toast('Sample data loaded'); },
    'fam-leave': async () => { if (await ask('Leave the family?', 'This phone keeps its data but stops syncing. You can rejoin with a new invite.', 'Leave family', true)) { sy.leaveFamily(); render(); } },
    erase: async () => { if (await ask('Erase everything on this phone?', 'All expenses, budgets, tags and the family key on this phone are deleted. Family members keep their copies.', 'Erase this phone', true)) { await st.eraseAll(); ui.pendingB = []; render(); toast('This phone was erased'); } }
  };

  /* ---------------- render & boot ---------------- */
  function render() {
    S = st.S;
    const v = $('#view');
    $('#mlabel').textContent = mLabel(ui.month);
    document.body.dataset.view = ui.view;
    $$('.tabs a').forEach((a) => a.setAttribute('aria-current', a.dataset.v === ui.view ? 'page' : 'false'));
    const n = S.family ? st.unsharedCount() : 0;
    const badge = $('#badge'); badge.hidden = !n; badge.textContent = n > 99 ? '99+' : n;
    ui.charts = null;
    v.innerHTML = { overview: vOverview, expenses: vExpenses, budget: vBudget, tags: vTags, family: vFamily }[ui.view]();
    if (ui.view === 'overview') requestAnimationFrame(drawCharts);
    if (ui.view === 'budget') mountBudget();
    if (ui.view === 'family') mountFamily();
  }
  function route() {
    const h = location.hash.slice(1);
    ui.view = VIEWS.includes(h) ? h : 'overview';
    if (ui.view !== 'budget') ui.pendingB = [];
    closeSheet(); render(); scrollTo(0, 0);
  }

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (b && ACT[b.dataset.act]) { ev.preventDefault(); ACT[b.dataset.act](b); }
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'xq') { ui.q = ev.target.value; $('#xlist').innerHTML = expenseList(); }
  });
  document.addEventListener('change', (ev) => {
    const i = ev.target;
    if (i.classList && i.classList.contains('bin')) {
      const amt = parseAmt(i.value);
      st.setBudget(ui.month, i.dataset.tag, amt);
      if (amt) i.value = plain(amt);
      updBudget();
    }
  });
  addEventListener('hashchange', route);
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') st.save(); });
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (ui.view === 'family') render(); });
  addEventListener('online', () => document.body.classList.remove('offline'));
  addEventListener('offline', () => document.body.classList.add('offline'));

  async function boot() {
    $('#prev').onclick = () => { ui.month = st.addMonths(ui.month, -1); render(); };
    $('#next').onclick = () => { ui.month = st.addMonths(ui.month, 1); render(); };
    $('#fab').onclick = () => expenseSheet();
    const fresh = await st.load();
    S = st.S;
    if (fresh) { st.setMeta('currency', guessCurrency()); st.seedSample(); }
    setupFmt();
    if (!navigator.onLine) document.body.classList.add('offline');
    const ro = new ResizeObserver(() => { if (ui.view === 'overview') drawCharts(); });
    ro.observe($('#view'));
    route();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* not allowed here */ }
    try {
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      }
    } catch (e) { /* sandboxed preview: no offline cache */ }
  }
  boot();
})();
