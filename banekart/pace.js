/* Pace of play-prikkene oppå SafeGolf-appens 3D-banekart.
 *
 * Lastes etter appens eget skript (se verktoy/hent-banekart.cjs). Portalen sender
 * gruppene og hvor spillerne står; her tegnes de som prikker i appens stil, og et
 * trykk på en prikk meldes tilbake til portalen.
 *
 *   portal -> kart   pace-tilstand { grupper, ansatte, koer, valgt }
 *                    pace-fokus    { X, Z, avstand, fra? }   fra = retningen kameraet ser fra
 *   kart -> portal   pace-klar, pace-valgt { slag, id }
 */
(function () {
  'use strict';

  // Appens banekart henter prikker og kameraer fra appens eget API. Det finnes ikke
  // i portaldemoen, så svaret er tomt – prikkene her kommer fra portalen.
  const ekteFetch = window.fetch.bind(window);
  window.fetch = (adresse, valg) => (String(adresse).startsWith('/api/baner/')
    ? Promise.resolve(new Response('{"personer":[],"kameraer":[]}', { headers: { 'Content-Type': 'application/json' } }))
    : ekteFetch(adresse, valg));

  // «I rute» har appens spillerblå; de to andre er varselfarger.
  const FARGE = { rute: '#2f7de1', bak: '#f0b429', ko: '#e0483a', ansatt: '#0e3b2c' };
  const TREFF_PX = 20;
  let K = null, THREE = null;
  let tilstand = { grupper: [], ansatte: [], koer: [], valgt: null };
  let lag = null, pekt = null;
  const prikker = new Map();   // nøkkel -> sprite
  const merker = new Map();    // nøkkel -> { el, v }
  const mat = {};

  const merkelag = document.createElement('div');
  merkelag.id = 'paceMerker';
  document.body.appendChild(merkelag);
  const stil = document.createElement('style');
  stil.textContent = '#paceMerker{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:4}'
    + '#paceMerker div{position:absolute;left:0;top:0;font:600 12px/1 Sora,ui-sans-serif,system-ui,sans-serif;'
    + 'padding:6px 9px;border-radius:999px;white-space:nowrap;background:#08121ce6;color:#f3f6f8;box-shadow:0 3px 10px #0003}'
    + '#paceMerker div.ko{background:#e0483a;color:#fff}#paceMerker div.bak{background:#f0b429;color:#08121c}'
    + '#paceMerker div.valgt{background:#f3f6f8;color:#08121c;outline:2px solid #0e3b2c}'
    + '#paceMerker div.tee{background:#fff;color:#8a1f14;border:1.5px solid #e0483a;font-weight:700}';
  document.head.appendChild(stil);

  function materiale(slag, valgt) {
    const n = slag + (valgt ? '-v' : '');
    if (mat[n]) return mat[n];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    if (valgt) { x.beginPath(); x.arc(32, 32, 29, 0, 7); x.fillStyle = '#0e3b2c'; x.fill(); }
    x.beginPath(); x.arc(32, 32, 21, 0, 7); x.fillStyle = FARGE[slag]; x.fill();
    x.lineWidth = 6; x.strokeStyle = '#fff'; x.stroke();
    if (slag === 'ansatt') { x.fillStyle = '#d9f23a'; x.beginPath(); x.arc(32, 32, 9, 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    return (mat[n] = new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, transparent: true }));
  }
  function ringmateriale(farge) {
    const n = 'ring' + farge;
    if (mat[n]) return mat[n];
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.beginPath(); x.arc(64, 64, 56, 0, 7); x.lineWidth = 7; x.strokeStyle = farge; x.stroke();
    x.beginPath(); x.arc(64, 64, 56, 0, 7); x.fillStyle = farge + '2e'; x.fill();
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    return (mat[n] = new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, transparent: true }));
  }

  // Når et hull er skåret ut som egen modell, vises bare det som står på hullet.
  function innenfor(X, Z) {
    const w = K.world, R = K.sel && w.hg ? w.ramme : null;
    if (Math.abs(X) > w.W / 2 || Math.abs(Z) > w.H / 2) return false;
    if (!R) return true;
    const u = (X - R.s[0]) * R.dx + (Z - R.s[1]) * R.dz, v = (X - R.s[0]) * R.nx + (Z - R.s[1]) * R.nz;
    return u >= R.a0 && u <= R.a1 && v >= R.b0 && v <= R.b1;
  }

  function sprite(nokkel, materialet, X, Z, storrelse, loft, data) {
    let s = prikker.get(nokkel);
    if (!s) { s = new THREE.Sprite(materialet); s.userData.fri = true; lag.add(s); prikker.set(nokkel, s); }
    s.material = materialet;
    s.position.set(X, K.world.hAt(X, Z) + loft, Z);
    s.scale.set(storrelse, storrelse, 1);
    s.renderOrder = data && data.ring ? 19 : 20 + (data && data.valgt ? 2 : 0);
    s.visible = innenfor(X, Z);
    s.userData.pace = data || null;
    s.userData.sett = true;
    return s;
  }
  function merke(nokkel, tekst, klasse, X, Z, loft) {
    let m = merker.get(nokkel);
    if (!m) { m = { el: document.createElement('div'), v: new THREE.Vector3() }; merkelag.appendChild(m.el); merker.set(nokkel, m); }
    if (m.el.textContent !== tekst || m.el.className !== klasse) { m.el.textContent = tekst; m.el.className = klasse; m.b = 0; }
    m.vekt = { valgt: 4, ko: 2, tee: 1 }[klasse] || 3;   // uten klasse: gruppa du peker på
    m.v.set(X, K.world.hAt(X, Z) + loft, Z);
    m.synlig = innenfor(X, Z);
    m.sett = true;
  }

  function tegn() {
    const w = K.world;
    if (!w) return;
    if (!lag || lag.parent !== w.group) {
      // banen er bygget på nytt: start med blanke ark
      lag = new THREE.Group(); lag.userData.fri = true; w.group.add(lag); prikker.clear();
    }
    prikker.forEach((s) => { s.userData.sett = false; });
    merker.forEach((m) => { m.sett = false; });

    tilstand.grupper.forEach((g) => {
      const valgt = tilstand.valgt === 'g' + g.id;
      if (valgt || g.status === 'ko') {
        sprite('ring' + g.id, ringmateriale(valgt ? '#ffffff' : FARGE.ko), g.X, g.Z, 0.075, 2.2, { ring: true, puls: !valgt });
      }
      g.spillere.forEach((p, i) => {
        sprite('g' + g.id + '-' + i, materiale(g.status, valgt), p[0], p[1], valgt ? 0.027 : 0.022, 2.5,
          { slag: 'gruppe', id: g.id, valgt });
      });
      const vis = valgt || pekt === 'g' + g.id || g.status === 'ko';
      if (vis) merke('g' + g.id, g.tekst, valgt ? 'valgt' : g.status === 'ko' ? 'ko' : g.status === 'bak' ? 'bak' : '', g.X, g.Z, 14);
    });
    tilstand.ansatte.forEach((a) => {
      const valgt = tilstand.valgt === 'a' + a.id;
      sprite('a' + a.id, materiale('ansatt', valgt), a.X, a.Z, 0.026, 2.5, { slag: 'ansatt', id: a.id, valgt });
      if (valgt || pekt === 'a' + a.id) merke('a' + a.id, a.navn, valgt ? 'valgt' : '', a.X, a.Z, 14);
    });
    tilstand.koer.forEach((k) => merke('k' + k.hull, k.tekst, 'tee', k.X, k.Z, 9));

    prikker.forEach((s, n) => { if (!s.userData.sett) { lag.remove(s); prikker.delete(n); } });
    merker.forEach((m, n) => { if (!m.sett) { m.el.remove(); merker.delete(n); } });
  }

  const v3 = { v: null };
  function plasser(naa) {
    requestAnimationFrame(plasser);
    if (!K || !K.world || K.vis === '2d') { merkelag.style.display = 'none'; return; }
    merkelag.style.display = '';
    K.controls.autoRotate = false;      // i portalen skal kartet ligge stille
    const puls = 0.075 * (1 + 0.22 * Math.sin(naa / 260));
    prikker.forEach((s) => { if (s.userData.pace && s.userData.pace.puls) s.scale.set(puls, puls, 1); });
    // Merkene skal ikke ligge oppå hverandre: de viktigste får plassen sin først,
    // resten flyttes litt opp eller ned, og skjules hvis det fortsatt er trangt.
    const satt = [];
    [...merker.values()].sort((a, b) => b.vekt - a.vekt).forEach((m) => {
      v3.v.copy(m.v).project(K.camera);
      if (!m.synlig || v3.v.z > 1) { m.el.style.display = 'none'; return; }
      if (m.el.style.display === 'none') m.el.style.display = '';
      if (!m.b) { m.b = m.el.offsetWidth; m.h = m.el.offsetHeight; }
      const x = (v3.v.x * 0.5 + 0.5) * innerWidth, y = (-v3.v.y * 0.5 + 0.5) * innerHeight;
      const forsok = [0, -(m.h + 4), m.h + 26, -2 * (m.h + 4)];
      let plass = null;
      for (const dy of forsok) {
        const r = [x - m.b / 2 - 3, y + dy - m.h - 3, x + m.b / 2 + 3, y + dy + 3];
        if (!satt.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1])) { plass = r; m.dy = dy; break; }
      }
      if (!plass) { m.el.style.display = 'none'; return; }
      satt.push(plass);
      m.el.style.transform = 'translate(' + x + 'px,' + (y + m.dy) + 'px) translate(-50%,-100%)';
    });
  }

  /* Hvilken prikk ligger nærmest pekeren? */
  function treff(e) {
    if (!K || !K.world) return null;
    const r = K.renderer.domElement.getBoundingClientRect();
    let best = null, bd = TREFF_PX;
    prikker.forEach((s) => {
      const d = s.userData.pace;
      if (!d || d.ring || !s.visible) return;
      v3.v.copy(s.position).project(K.camera);
      if (v3.v.z > 1) return;
      const a = Math.hypot((v3.v.x * 0.5 + 0.5) * r.width + r.left - e.clientX, (-v3.v.y * 0.5 + 0.5) * r.height + r.top - e.clientY);
      if (a < bd) { bd = a; best = d; }
    });
    return best;
  }

  function fokus(m) {
    if (!K || !K.world) return;
    if (K.sel) K.selectHole(0);
    const y = K.world.hAt(m.X, m.Z), maal = new THREE.Vector3(m.X, y, m.Z);
    const retning = m.fra ? new THREE.Vector3(m.fra[0], 0, m.fra[1]) : K.camera.position.clone().sub(K.controls.target).setY(0);
    if (retning.lengthSq() < 1e-6) retning.set(1, 0, 0.2);
    retning.normalize();
    const a = m.avstand || 420;
    K.moveTo(maal.clone().addScaledVector(retning, a * 0.78).add(new THREE.Vector3(0, a * 0.62, 0)), maal, 1100);
  }

  function start() {
    K = window.SG_KART; THREE = K.THREE; v3.v = new THREE.Vector3();
    const el = K.renderer.domElement;
    let ned = null;
    el.addEventListener('pointerdown', (e) => { ned = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (!ned || Math.hypot(e.clientX - ned[0], e.clientY - ned[1]) > 6) { ned = null; return; }
      ned = null;
      const t = treff(e);
      if (!t) return;
      // Appen måler avstand der du trykker i et hull; et trykk på en prikk er ikke en måling.
      setTimeout(() => K.maal3d.rydd(), 0);
      parent.postMessage({ type: 'pace-valgt', slag: t.slag, id: t.id }, location.origin);
    });
    el.addEventListener('pointermove', (e) => {
      const t = treff(e), n = t ? (t.slag === 'gruppe' ? 'g' : 'a') + t.id : null;
      el.style.cursor = t ? 'pointer' : '';
      if (n !== pekt) { pekt = n; tegn(); }
    });
    el.addEventListener('pointerleave', () => { if (pekt) { pekt = null; tegn(); } });

    addEventListener('message', (e) => {
      if (e.origin !== location.origin || e.source !== parent) return;
      const m = e.data || {};
      if (m.type === 'pace-tilstand') {
        tilstand = { grupper: m.grupper || [], ansatte: m.ansatte || [], koer: m.koer || [], valgt: m.valgt || null };
        tegn();
      }
      if (m.type === 'pace-fokus') fokus(m);
    });
    // Hullvalg bygger om det som vises; tegn prikkene på nytt når det skjer.
    let forrigeHull = -1;
    setInterval(() => { const n = K.sel ? K.sel.n : 0; if (n !== forrigeHull) { forrigeHull = n; setTimeout(tegn, 0); } }, 150);

    const vent = () => {
      if (K.world && window.__ready) { parent.postMessage({ type: 'pace-klar' }, location.origin); requestAnimationFrame(plasser); }
      else setTimeout(vent, 80);
    };
    vent();
  }

  if (window.SG_KART && window.top !== window) start();
})();
