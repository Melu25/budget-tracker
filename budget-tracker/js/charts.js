/* Budget tracker — charts (plain SVG, drawn at the element's real width). */
var BT = window.BT || (window.BT = {});
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function niceStep(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }
  function scaleMax(v, n = 4) { const s = niceStep(v / n); return { max: Math.max(s, Math.ceil(v / s) * s), step: s }; }

  /* ---- shared tooltip ---- */
  let tip = null;
  function showTip(html, x, y) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'status'); document.body.appendChild(tip); }
    tip.innerHTML = html; tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y - r.height - 12;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (left < 8) left = 8;
    if (top < 8) top = y + 18;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }
  function hideTip() { if (tip) tip.hidden = true; }
  addEventListener('scroll', hideTip, { passive: true });

  function el(name, attrs, parent) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function text(parent, x, y, s, cls, anchor) {
    const t = el('text', { x, y, class: cls || 'ax', 'text-anchor': anchor || 'start' }, parent);
    t.textContent = s;
    return t;
  }

  /* ---- Month burn-up: cumulative spend vs. an even path to the budget ---- */
  function burn(svg, o) {
    const W = Math.max(280, svg.clientWidth || svg.parentNode.clientWidth || 320);
    const H = 220, L = 46, R = 10, T = 20, B = 28;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', H);
    svg.innerHTML = '';
    const N = o.days;
    const cum = []; let run = 0;
    for (let i = 0; i < N; i++) { run += o.daily[i] || 0; cum.push(run); }
    const shown = o.upto; /* index of last day to draw, -1 if month not started */
    const top = Math.max(o.budget, shown >= 0 ? cum[shown] : 0, o.projected || 0, 1);
    const { max, step } = scaleMax(top * 1.05);
    const x = (d) => L + (d / N) * (W - L - R);
    const y = (v) => T + (1 - v / max) * (H - T - B);

    const g = el('g', {}, svg);
    for (let v = 0; v <= max + 1e-9; v += step) {
      el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? 'base' : 'grid' }, g);
      text(g, L - 8, y(v) + 4, o.short(v), 'ax', 'end');
    }
    const ticks = [1, 8, 15, 22, N].filter((d, i, a) => d <= N && a.indexOf(d) === i && !(d !== N && N - d < 4));
    ticks.forEach((d) => text(g, x(d - 0.5), H - 8, String(d), 'ax', 'middle'));

    if (o.budget > 0) {
      el('line', { x1: x(0), y1: y(0), x2: x(N), y2: y(o.budget), class: 'ref' }, g);
    }
    const labels = [];
    if (o.budget > 0) labels.push({ y: y(o.budget), s: 'Budget ' + o.short(o.budget), cls: 'lab2' });

    if (shown >= 0) {
      let d = `M${x(0)} ${y(0)}`;
      for (let i = 0; i <= shown; i++) d += ` L${x(i + 1)} ${y(cum[i])}`;
      el('path', { d: d + ` L${x(shown + 1)} ${y(0)} Z`, class: 'wash' }, g);
      el('path', { d, class: 'spent' }, g);
      if (o.projected && shown < N - 1) {
        el('line', { x1: x(shown + 1), y1: y(cum[shown]), x2: x(N), y2: y(o.projected), class: 'proj' }, g);
        labels.push({ y: y(o.projected), s: 'Projected ' + o.short(o.projected), cls: 'lab2' });
      } else {
        labels.push({ y: y(cum[shown]), s: 'Spent ' + o.short(cum[shown]), cls: 'lab' });
      }
      const dot = el('circle', { cx: x(shown + 1), cy: y(cum[shown]), r: 4.5, class: 'dot' }, g);
      if (shown < N - 1) {
        const lx = Math.min(Math.max(x(shown + 1), L + 30), W - R - 120);
        const ly = y(cum[shown]) - 12 < T + 6 ? y(cum[shown]) + 22 : y(cum[shown]) - 12;
        const t = text(g, lx, ly, o.short(cum[shown]), 'lab', 'middle');
        t.setAttribute('paint-order', 'stroke');
      }
      void dot;
    }
    /* keep end labels apart */
    labels.forEach((l) => { l.y = Math.max(l.y - 8, T + 4); });
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 17) labels[i].y = labels[i - 1].y + 17;
    labels.forEach((l) => text(g, W - R, Math.min(l.y, H - B - 6), l.s, l.cls, 'end'));

    /* hover: crosshair + tooltip */
    const hair = el('line', { y1: T, y2: H - B, class: 'hair', visibility: 'hidden' }, svg);
    const hdot = el('circle', { r: 4.5, class: 'dot', visibility: 'hidden' }, svg);
    const hit = el('rect', { x: L, y: 0, width: W - L - R, height: H, fill: 'transparent' }, svg);
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = (ev.clientX - r.left) * (W / r.width);
      const day = Math.min(N, Math.max(1, Math.ceil(((px - L) / (W - L - R)) * N)));
      const i = day - 1;
      hair.setAttribute('x1', x(day)); hair.setAttribute('x2', x(day)); hair.setAttribute('visibility', 'visible');
      const pace = o.budget ? (o.budget * day) / N : 0;
      let h = `<b>${esc(o.dayLabel(day))}</b>`;
      if (i <= shown) {
        hdot.setAttribute('cx', x(day)); hdot.setAttribute('cy', y(cum[i])); hdot.setAttribute('visibility', 'visible');
        h += `<div>Spent so far <b>${esc(o.fmt(cum[i]))}</b></div><div>Spent that day ${esc(o.fmt(o.daily[i] || 0))}</div>`;
      } else hdot.setAttribute('visibility', 'hidden');
      if (o.budget) h += `<div class="mut">Even pace ${esc(o.fmt(pace))}</div>`;
      showTip(h, ev.clientX, ev.clientY);
    };
    const out = () => { hair.setAttribute('visibility', 'hidden'); hdot.setAttribute('visibility', 'hidden'); hideTip(); };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', out);
  }

  /* ---- Six-month trend: spend columns with each month's budget as a dashed cap ---- */
  function trend(svg, o) {
    const W = Math.max(280, svg.clientWidth || svg.parentNode.clientWidth || 320);
    const H = 190, L = 46, R = 12, T = 22, B = 28;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', H);
    svg.innerHTML = '';
    const ms = o.months;
    const top = Math.max(1, ...ms.map((m) => Math.max(m.spent, m.budget)));
    const { max, step } = scaleMax(top * 1.08, 3);
    const band = (W - L - R) / ms.length;
    const bw = Math.min(24, band * 0.45);
    const y = (v) => T + (1 - v / max) * (H - T - B);
    const g = el('g', {}, svg);
    for (let v = 0; v <= max + 1e-9; v += step) {
      el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? 'base' : 'grid' }, g);
      text(g, L - 8, y(v) + 4, o.short(v), 'ax', 'end');
    }
    ms.forEach((m, i) => {
      const cx = L + band * (i + 0.5);
      const h = y(0) - y(m.spent);
      if (m.spent > 0) {
        const r = Math.min(4, h, bw / 2);
        const x0 = cx - bw / 2, y0 = y(m.spent);
        el('path', { d: `M${x0} ${y(0)} V${y0 + r} Q${x0} ${y0} ${x0 + r} ${y0} H${x0 + bw - r} Q${x0 + bw} ${y0} ${x0 + bw} ${y0 + r} V${y(0)} Z`, class: m.budget && m.spent > m.budget ? 'col over' : 'col' }, g);
      }
      if (m.budget) el('line', { x1: cx - bw / 2 - 5, x2: cx + bw / 2 + 5, y1: y(m.budget), y2: y(m.budget), class: 'cap' }, g);
      text(g, cx, H - 8, m.short, m.current ? 'ax cur' : 'ax', 'middle');
      if (m.current && m.spent > 0) text(g, cx, Math.min(y(m.spent), m.budget ? y(m.budget) : 1e9) - 7, o.short(m.spent), 'lab', 'middle');
      const hit = el('rect', { x: cx - band / 2, y: T - 10, width: band, height: H - T - B + 10, fill: 'transparent' }, svg);
      const show = (ev) => {
        let h = `<b>${esc(m.label)}</b><div>Spent <b>${esc(o.fmt(m.spent))}</b></div>`;
        h += m.budget ? `<div class="mut">Budget ${esc(o.fmt(m.budget))}</div>` : '<div class="mut">No budget set</div>';
        if (m.budget) h += `<div>${m.spent > m.budget ? 'Over by ' + esc(o.fmt(m.spent - m.budget)) : 'Under by ' + esc(o.fmt(m.budget - m.spent))}</div>`;
        showTip(h, ev.clientX, ev.clientY);
      };
      hit.addEventListener('pointermove', show);
      hit.addEventListener('pointerdown', show);
      hit.addEventListener('pointerleave', hideTip);
    });
  }

  BT.charts = { burn, trend, showTip, hideTip, esc };
})();
