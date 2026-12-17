/* Budget tracker — family sync.
 *
 * A family shares one secret 256-bit key, created on the first phone and
 * handed to each member once, in person (invite QR code / invite code).
 * Everything that leaves a phone is encrypted with it (AES-GCM), so only
 * phones in the family can read or merge an update — the messenger, cloud
 * drive or Wi-Fi network carrying it sees only ciphertext.
 *
 * Two transports, both serverless:
 *   1. Update packages — an encrypted text/file you hand over any way you like:
 *      AirDrop, Nearby Share, Bluetooth, USB, WhatsApp, email, a USB stick.
 *   2. Live sync — a direct phone-to-phone WebRTC data channel over the same
 *      Wi-Fi or a phone hotspot. No internet needed: the two phones swap
 *      encrypted connection codes (QR or copy/paste), then talk directly.
 */
var BT = window.BT || (window.BT = {});
(function () {
  const st = () => BT.store;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function b64u(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(str) {
    str = str.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    const bin = atob(str); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function pipe(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  async function pack(obj) {
    const raw = enc.encode(JSON.stringify(obj));
    if (typeof CompressionStream === 'undefined') return concat([0], raw);
    return concat([1], await pipe(raw, new CompressionStream('deflate')));
  }
  async function unpack(bytes) {
    const body = bytes.subarray(1);
    const raw = bytes[0] === 1 ? await pipe(body, new DecompressionStream('deflate')) : body;
    return JSON.parse(dec.decode(raw));
  }
  function concat(a, b) { const o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; }

  /* ---------- family key ---------- */
  function hasCrypto() { return !!(window.crypto && crypto.subtle); }
  async function keyOf(fam) {
    return crypto.subtle.importKey('raw', unb64u(fam.key), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async function seal(fam, kind, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('BT1|' + fam.id + '|' + kind) }, await keyOf(fam), await pack(obj)));
    return 'BT' + kind + '1-' + b64u(concat(iv, ct));
  }
  /* Find a code in pasted text. Words around it are ignored; if the code was
     wrapped onto several lines, the line breaks are removed as a fallback. */
  function findCode(text, re) {
    const raw = String(text || '');
    const out = [];
    const a = re.exec(raw); if (a) out.push(a);
    const b = re.exec(raw.replace(/\s+/g, '')); if (b && (!a || b[0] !== a[0])) out.push(b);
    return out;
  }
  async function unseal(fam, text, want) {
    const found = findCode(text, /BT([SOA])1-([A-Za-z0-9_-]{24,})/);
    if (!found.length) throw new Error('No Budget tracker code found in that text.');
    let lastErr;
    for (const m of found) {
      try { return await unsealOne(fam, m, want); } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }
  async function unsealOne(fam, m, want) {
    if (want && m[1] !== want) {
      const names = { S: 'an update package', O: 'a start code', A: 'a reply code' };
      throw new Error('That is ' + names[m[1]] + ', not ' + names[want] + '.');
    }
    const bytes = unb64u(m[2]);
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode('BT1|' + fam.id + '|' + m[1]) }, await keyOf(fam), bytes.subarray(12));
    } catch (e) {
      throw new Error('This code belongs to a different family, or it was cut off while copying.');
    }
    return { kind: m[1], body: await unpack(new Uint8Array(plain)) };
  }

  function createFamily(name) {
    const k = crypto.getRandomValues(new Uint8Array(32));
    const fam = { id: st().uid(10), name: (name || 'Our family').trim().slice(0, 40), key: b64u(k), joined: Date.now() };
    st().S.family = fam;
    st().touch();
    return fam;
  }
  function inviteCode(fam) {
    return 'BTF1-' + b64u(enc.encode(JSON.stringify({ n: fam.name, i: fam.id, k: fam.key })));
  }
  function readInvite(text) {
    const found = findCode(text, /BTF1-([A-Za-z0-9_-]{40,})/);
    if (!found.length) throw new Error('That is not a family invite code. It starts with BTF1-.');
    let o = null;
    for (const m of found) { try { o = JSON.parse(dec.decode(unb64u(m[1]))); break; } catch (e) { o = null; } }
    if (!o) throw new Error('The invite code looks incomplete. Copy it again.');
    if (!o || !/^[a-z0-9]{6,20}$/.test(o.i) || typeof o.k !== 'string' || unb64u(o.k).length !== 32) throw new Error('The invite code looks incomplete. Copy it again.');
    return { id: o.i, name: String(o.n || 'Family').slice(0, 40), key: o.k };
  }
  function joinFamily(text) {
    const f = readInvite(text);
    st().S.family = { id: f.id, name: f.name, key: f.key, joined: Date.now() };
    st().touch();
    return st().S.family;
  }
  function leaveFamily() { st().S.family = null; st().S.peers = {}; st().touch(); }

  /* ---------- update packages ---------- */
  function me() { const S = st().S; return { id: S.device.id, name: S.device.name || 'A family member' }; }
  async function makePackage() {
    const S = st().S;
    if (!S.family) throw new Error('Create or join a family first.');
    return seal(S.family, 'S', { v: 1, from: me(), at: Date.now(), data: st().exportSynced() });
  }
  async function applyPackage(text) {
    const S = st().S;
    if (!S.family) throw new Error('Create or join a family first.');
    const { body } = await unseal(S.family, text, 'S');
    const n = st().merge(body.data);
    if (body.from && body.from.id !== S.device.id) st().S.peers[body.from.id] = { at: Date.now(), name: body.from.name };
    st().touch();
    return { changed: n, from: body.from };
  }

  /* ---------- live sync: WebRTC data channel, no server ---------- */
  /* A live sync code carries only what the other phone needs to reach this one: its addresses,
     a one-time password and the fingerprint of its encryption key. That is about 250 characters
     instead of 1,000+, so it fits a small QR code that scans easily. The rest of the connection
     description is the same for every phone and is rebuilt on arrival. */
  function shrinkSdp(sdp) {
    const L = sdp.split(/\r?\n/);
    const val = (k) => { const l = L.find((x) => x.startsWith('a=' + k + ':')); return l ? l.slice(k.length + 3).trim() : ''; };
    const [alg, hex] = val('fingerprint').split(' ');
    const c = [];
    for (const l of L) {
      if (!l.startsWith('a=candidate:')) continue;
      const f = l.slice(12).split(' ');
      if (f[1] === '1' && /^udp$/i.test(f[2]) && f[6] === 'typ') c.push(f[4] + ' ' + f[5] + ' ' + f[7]);
    }
    /* home Wi-Fi and hotspot addresses first, so they are never the ones left out */
    const rank = (x) => { const a = x.split(' ')[0]; return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a) ? 0 : /^\d+\.\d+\.\d+\.\d+$/.test(a) ? 1 : /\.local$/i.test(a) ? 2 : 3; };
    c.sort((x, y) => rank(x) - rank(y));
    return { u: val('ice-ufrag'), p: val('ice-pwd'), a: alg, f: b64u(Uint8Array.from(hex.split(':'), (x) => parseInt(x, 16))), s: val('setup'), m: val('mid') || '0', c: c.slice(0, 10) };
  }
  function growSdp(b) {
    if (b.sdp) return b.sdp; /* code from an older version */
    if (!b.u || !b.p || !b.f || !Array.isArray(b.c)) throw new Error('That code is damaged. Make a new one.');
    const hex = Array.from(unb64u(b.f), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':');
    const prio = { host: 2122252543, prflx: 1845501695, srflx: 1686052607, relay: 41885439 };
    const cand = b.c.map((x, i) => {
      const [addr, port, typ] = String(x).split(' ');
      if (!/^[\w.:-]+$/.test(addr) || !/^\d+$/.test(port) || !(typ in prio)) throw new Error('That code is damaged. Make a new one.');
      return `a=candidate:${i + 1} 1 UDP ${prio[typ] - i} ${addr} ${port} typ ${typ}` + (typ === 'host' ? '' : ' raddr 0.0.0.0 rport 0');
    });
    const safe = (v) => String(v).replace(/[\r\n]/g, '');
    return ['v=0', `o=- ${Date.now()} 2 IN IP4 127.0.0.1`, 's=-', 't=0 0', `a=group:BUNDLE ${safe(b.m)}`,
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
      `a=ice-ufrag:${safe(b.u)}`, `a=ice-pwd:${safe(b.p)}`, `a=fingerprint:${safe(b.a || 'sha-256')} ${hex}`,
      `a=setup:${safe(b.s || 'actpass')}`, `a=mid:${safe(b.m)}`, 'a=sctp-port:5000', 'a=max-message-size:65536',
      ...cand, ''].join('\r\n'); /* no end-of-candidates: if this phone cannot reach those addresses it keeps
      waiting, so the other phone (still scanning the reply) can reach it instead */
  }

  const CHUNK = 15000;
  const UNREACHABLE = 'The phones could not reach each other. Start again, and on the phone that taps Start, tap Allow when it asks for the camera. Check both phones are on the same Wi-Fi: guest Wi-Fi often keeps phones apart, so a hotspot from one phone works better. If it still fails, use Send update instead.';
  const live = {
    pc: null, dc: null, onstatus: null, peer: null, sentDone: false, gotDone: false, finished: false, merged: 0,
    status(s, extra) { this.last = s; if (this.onstatus) this.onstatus(s, extra); },
    supported() { return typeof RTCPeerConnection === 'function'; },
    reset() {
      /* Detach handlers first: closing our own channel makes some browsers
         (Firefox) fire "close" afterwards, which must not read as a failure. */
      if (this.dc) this.dc.onopen = this.dc.onmessage = this.dc.onclose = null;
      if (this.pc) this.pc.onconnectionstatechange = this.pc.ondatachannel = null;
      try { this.dc && this.dc.close(); } catch (e) { /* closed */ }
      try { this.pc && this.pc.close(); } catch (e) { /* closed */ }
      this.pc = this.dc = this.peer = null; this.sentDone = this.gotDone = this.finished = this.opened = false; this.merged = 0; this.last = '';
    },
    make(internet) {
      this.reset();
      const pc = new RTCPeerConnection({ iceServers: internet ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] });
      this.dlog = []; this.t0 = Date.now(); this.mine = []; this.theirs = []; this.role = '';
      this.note('new connection' + (internet ? ' (internet helper on)' : ''));
      pc.oniceconnectionstatechange = () => { if (this.pc === pc) this.note('ice: ' + pc.iceConnectionState); };
      pc.onconnectionstatechange = () => {
        if (this.pc !== pc) return;
        this.note('connection: ' + pc.connectionState);
        if (this.finished) return;
        if (pc.connectionState === 'failed') this.status('failed', UNREACHABLE);
      };
      this.pc = pc;
      return pc;
    },
    /* To connect with no internet, each phone puts its Wi-Fi address in its code. Browsers hide that
       address behind a made-up name (….local) that the other phone has to look up on the Wi-Fi, and that
       look-up often fails (Firefox for Android especially). Firefox and Safari put the real address in
       while the page is using the camera, which it is anyway while scanning the other phone's code. */
    note(t) { if (this.dlog) this.dlog.push(((Date.now() - this.t0) / 1000).toFixed(1) + 's ' + t); },
    cands(sdp) {
      return sdp.split(/\r?\n/).filter((l) => l.startsWith('a=candidate:')).map((l) => { const f = l.slice(12).split(' '); return f[2].toLowerCase() + ' ' + f[4] + ':' + f[5] + ' ' + f[7]; });
    },
    /* Plain-text report for troubleshooting: addresses each code carried and what was tried.
       Holds only the phones' addresses on the local network, no budget data and no keys. */
    async details() {
      const pc = this.pc; const out = [];
      out.push('Role: ' + (this.role || 'not started'));
      out.push('Real address in this phone\'s code: ' + (this.shown ? 'yes' : 'no'));
      out.push('This phone found: ' + (this.mine.length ? this.mine.join(', ') : 'nothing'));
      out.push('Other phone\'s code had: ' + (this.theirs.length ? this.theirs.join(', ') : '(not received yet)'));
      if (pc) {
        out.push('States: gathering ' + pc.iceGatheringState + ', ice ' + pc.iceConnectionState + ', connection ' + pc.connectionState + ', channel ' + (this.dc ? this.dc.readyState : 'none'));
        try {
          const st = await pc.getStats(); const by = {}; st.forEach((r) => { by[r.id] = r; });
          const ad = (c) => c ? (c.address || c.ip || '?') + ':' + c.port + ' ' + c.candidateType : '?';
          st.forEach((r) => {
            if (r.type !== 'candidate-pair') return;
            const x = ['requestsSent', 'responsesReceived', 'requestsReceived'].filter((k) => r[k] != null).map((k) => k.replace(/[a-z]+([A-Z])/, '$1').toLowerCase() + r[k]).join(' ');
            out.push('Pair ' + ad(by[r.localCandidateId]) + ' -> ' + ad(by[r.remoteCandidateId]) + ': ' + r.state + (r.nominated ? ' nominated' : '') + (x ? ' (' + x + ')' : ''));
          });
        } catch (e) { out.push('Stats unavailable: ' + e.message); }
      }
      out.push('Log: ' + (this.dlog || []).join(' | '));
      return out.join('\n');
    },
    showsAddress(sdp) {
      return sdp.split(/\r?\n/).some((l) => { const f = l.split(' '); return /^a=candidate:/.test(l) && f[7] === 'host' && !/\.local$/i.test(f[4]); });
    },
    gathered(pc) {
      return new Promise((res) => {
        if (pc.iceGatheringState === 'complete') return res();
        const t = setTimeout(res, 4000);
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
      });
    },
    wire(dc) {
      this.dc = dc;
      const parts = [];
      dc.onopen = async () => {
        this.opened = true; this.note('channel open');
        this.status('connected');
        const text = await makePackage();
        const n = Math.ceil(text.length / CHUNK);
        for (let i = 0; i < n; i++) dc.send(JSON.stringify({ t: 'c', i, n, s: text.slice(i * CHUNK, (i + 1) * CHUNK) }));
      };
      dc.onmessage = async (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.t === 'c') {
          parts[msg.i] = msg.s;
          if (parts.filter((x) => x != null).length === msg.n) {
            try {
              const r = await applyPackage(parts.join(''));
              this.merged = r.changed; this.peer = r.from;
              dc.send(JSON.stringify({ t: 'done' })); this.sentDone = true;
              this.finish();
            } catch (e) { this.status('failed', e.message); }
          }
        } else if (msg.t === 'done') { this.gotDone = true; this.finish(); }
      };
      dc.onclose = () => {
        if (this.dc !== dc || this.finished || this.last === 'failed') return;
        if (this.opened) this.status('closed'); else this.status('failed', UNREACHABLE);
      };
    },
    finish() {
      if (!(this.sentDone && this.gotDone) || this.finished) return;
      this.finished = true;
      st().markShared(this.peer && this.peer.id, this.peer && this.peer.name);
      this.status('done', { changed: this.merged, from: this.peer });
      setTimeout(() => this.reset(), 800);
    },
    /* Phone A */
    async start(internet) {
      const fam = st().S.family;
      const pc = this.make(internet);
      this.wire(pc.createDataChannel('budget-sync'));
      await pc.setLocalDescription(await pc.createOffer());
      await this.gathered(pc);
      const sdp = pc.localDescription.sdp;
      this.shown = this.showsAddress(sdp); this.role = 'Start'; this.mine = this.cands(sdp);
      const body = shrinkSdp(sdp);
      this.note('start code made, gathering ' + pc.iceGatheringState + ', ' + body.c.length + ' address(es) in code');
      return seal(fam, 'O', body);
    },
    /* Phone B */
    async answer(code, internet) {
      const fam = st().S.family;
      const { body } = await unseal(fam, code, 'O');
      const pc = this.make(internet);
      this.role = 'Join'; this.theirs = (body.c || []).map(String);
      pc.ondatachannel = (e) => this.wire(e.channel);
      await pc.setRemoteDescription({ type: 'offer', sdp: growSdp(body) });
      await pc.setLocalDescription(await pc.createAnswer());
      await this.gathered(pc);
      const sdp = pc.localDescription.sdp;
      this.shown = this.showsAddress(sdp); this.mine = this.cands(sdp);
      const reply = shrinkSdp(sdp);
      this.note('reply code made, gathering ' + pc.iceGatheringState + ', ' + reply.c.length + ' address(es) in code');
      this.status('waiting');
      return seal(fam, 'A', reply);
    },
    /* Phone A, last step */
    async accept(code) {
      const fam = st().S.family;
      if (!this.pc) throw new Error('Start again: this phone is no longer waiting.');
      const { body } = await unseal(fam, code, 'A');
      this.theirs = (body.c || []).map(String); this.note('reply code read');
      this.status('connecting');
      await this.pc.setRemoteDescription({ type: 'answer', sdp: growSdp(body) });
    }
  };

  /* ---------- QR as SVG (vendored qrcode-generator, MIT) ---------- */
  function qrSvg(text) {
    if (typeof qrcode !== 'function') return '';
    const q = qrcode(0, 'L'); q.addData(text, 'Byte'); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
    return `<svg class="qr" viewBox="0 0 ${n + 4} ${n + 4}" role="img" aria-label="QR code" shape-rendering="crispEdges"><rect width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#10223a"/></svg>`;
  }

  /* ---------- QR scanning with the camera ----------
     Uses the browser's own QR reader where there is one, otherwise the bundled jsQR
     (Firefox and Safari have none). Everything runs on the phone, offline. */
  const scanner = {
    supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && ('BarcodeDetector' in window || typeof jsQR === 'function'); },
    camera() { return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }); },
    stop(stream) { if (stream) stream.getTracks().forEach((t) => t.stop()); },
    /* Shows the stream in the video and calls onCode(text) for each new QR code seen, until
       onCode returns (or resolves to) true, or the returned stop function is called. */
    watch(video, stream, onCode) {
      video.muted = true; video.setAttribute('playsinline', ''); video.srcObject = stream;
      const pl = video.play(); if (pl && pl.catch) pl.catch(() => {});
      let stopped = false, last = '';
      const det = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
      const cv = document.createElement('canvas'); const cx = cv.getContext('2d', { willReadFrequently: true });
      const read = async () => {
        if (video.paused) { const pp = video.play(); if (pp && pp.catch) pp.catch(() => {}); }
        if (det) { const c = await det.detect(video); return c.length ? c[0].rawValue : ''; }
        const w = video.videoWidth, h = video.videoHeight; if (!w || !h) return '';
        const s = Math.min(w, h), side = Math.min(s, 640);
        cv.width = cv.height = side;
        cx.drawImage(video, (w - s) / 2, (h - s) / 2, s, s, 0, 0, side, side);
        const r = jsQR(cx.getImageData(0, 0, side, side).data, side, side, { inversionAttempts: 'dontInvert' });
        return r ? r.data : '';
      };
      const tick = async () => {
        if (stopped) return;
        try {
          const t = await read();
          if (t && t !== last) { last = t; if ((await onCode(t)) === true) { stopped = true; return; } }
        } catch (e) { /* frame not ready */ }
        if (!stopped) setTimeout(tick, 150);
      };
      tick();
      return () => { stopped = true; };
    },
    async run(video, onCode) {
      const stream = await this.camera();
      const stopWatch = this.watch(video, stream, (t) => { stopAll(); onCode(t); return true; });
      const stopAll = () => { stopWatch(); this.stop(stream); };
      return stopAll;
    }
  };

  BT.sync = { hasCrypto, createFamily, inviteCode, readInvite, joinFamily, leaveFamily, makePackage, applyPackage, live, qrSvg, scanner };
})();
