/* Pace of play – ny modul i SafeGolf-portalen (demo).
 *
 * 3D-kartet er SafeGolf-appens banekart (banekart/index.html) i en ramme. Denne fila
 * regner ut hvor gruppene er (js/simulering.js), sender prikkene til kartet, foreslår
 * hvem som bør få beskjed, og viser køprognosen for dagen.
 */
(function () {
  'use strict';
  const S = window.SGSim, P = window.SGPortal, esc = P.esc;
  const kl = S.kl, varighet = S.varighet;

  const START_KL = 12 * 60 + 22;     // demoen åpner midt i en travel formiddag
  const DAG_FRA = 7 * 60, DAG_TIL = 21 * 60;
  const STILLE_ETTER_BESKJED = 25;   // minutter før samme gruppe foreslås på nytt
  const FARTER = [[0, 'Pause'], [1, '1×'], [10, '10×'], [60, '60×']];

  /* Det som lever så lenge siden er åpen, også når du går til en annen side og tilbake. */
  const m = {
    bane: null, dag: null, prognose: null, lastet: null,
    t: START_KL, fart: 10,
    valgt: null,            // 'g12' eller 'a1'
    hull: 0,                // hullet kartet viser, 0 = hele banen
    logg: [],               // sendte beskjeder, nyeste først
    behandlet: {},          // forslag som er sendt: id -> tidspunkt
    beskjedTil: {},         // gruppeId -> siste tidspunkt gruppa fikk beskjed
    ansatte: [],
  };
  let el = null, ramme = null, kartKlar = false, raf = 0, forrige = 0, sistTegnet = 0, sistPanel = 0;
  let ute = [], forslagNokkel = '', detaljNokkel = '';

  const minutter = (v) => Math.round(v) + ' min';
  const flertall = (n, en, flere) => n + ' ' + (n === 1 ? en : flere);

  /* ---------- Data ---------- */
  function last() {
    if (!m.lastet) {
      m.lastet = fetch('banekart/nordvegen-data.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((data) => {
        m.bane = S.lesBane(data);
        m.dag = S.lagDag(m.bane);
        m.prognose = S.prognose(m.bane, m.dag.teeliste, 60);
        const k = m.bane.klubbhus, h13 = m.bane.hull[12].linje;
        m.ansatte = [
          { id: 1, navn: 'Banevert', rolle: 'banevert', X: k[0] - 46, Z: k[1] + 34, maal: null, hull: null },
          { id: 2, navn: 'Greenkeeper', rolle: 'greenkeeper', X: h13[1][0] + 26, Z: h13[1][1] - 18, maal: null, hull: 13 },
        ];
      });
    }
    return m.lastet;
  }

  /* ---------- Forslag: hvem bør få beskjed? ---------- */
  function lagForslag() {
    const ut = [];
    const fersk = (id) => m.beskjedTil[id] !== undefined && m.t - m.beskjedTil[id] < STILLE_ETTER_BESKJED && m.t >= m.beskjedTil[id];
    const brukt = (id) => m.behandlet[id] !== undefined && m.t - m.behandlet[id] < STILLE_ETTER_BESKJED && m.t >= m.behandlet[id];

    // 1. Gruppa som holder køen: har mistet luka til gruppa foran, og andre venter bak.
    ute.filter((u) => u.status === 'ko' && !fersk(u.g.id)).forEach((u) => {
      const tapt = Math.round(u.tapt);
      ut.push({
        id: 'tempo-' + u.g.id, slag: 'tempo', klasse: 'ko', vekt: 100 + u.tapt * (1 + u.koBak),
        type: 'Be om høyere tempo',
        tittel: 'Start ' + kl(u.g.start) + ' holder igjen ' + flertall(u.koBak, 'gruppe', 'grupper'),
        hvorfor: 'Hull ' + u.hull + '. Luka til gruppa foran har vokst med ' + tapt + ' min, og gruppa ligger ' + Math.round(u.bak) + ' min bak tidsskjemaet.',
        til: 'Til ' + flertall(u.g.n, 'spiller', 'spillere') + ' i gruppa',
        tekst: 'Hei! Dere har mistet ' + tapt + ' minutter på gruppa foran, og ' + flertall(u.koBak, 'gruppe', 'grupper')
          + ' venter bak dere. Fint om dere tetter luka. Slipp gjerne gjennom gruppa bak hvis dere leter etter ball.',
        mottakere: [u.g], fokus: 'g' + u.g.id,
      });
      // 2. Står køen lenge, er det verdt å sende noen ut.
      if (u.koBak >= 3 && u.tapt >= 10 && !brukt('vert-' + u.g.id)) {
        ut.push({
          id: 'vert-' + u.g.id, slag: 'vert', klasse: 'vert', vekt: 60 + u.tapt,
          type: 'Send banevert',
          tittel: 'Banevert til hull ' + u.hull,
          hvorfor: flertall(u.koBak, 'gruppe', 'grupper') + ' står bak start ' + kl(u.g.start) + '. En banevert på stedet løser det som regel raskest.',
          til: 'Til banevert',
          tekst: 'Kan du ta en tur til hull ' + u.hull + '? Start ' + kl(u.g.start) + ' ligger ' + tapt + ' min bak gruppa foran og holder igjen '
            + flertall(u.koBak, 'gruppe', 'grupper') + '.',
          ansatt: 1, hull: u.hull, fokus: 'g' + u.g.id,
        });
      }
    });

    // 3. Kø på et teested: si fra til dem som venter, så vet de hva de går til.
    const vedTee = {};
    ute.filter((u) => u.fase === 'venter').forEach((u) => { (vedTee[u.hull] = vedTee[u.hull] || []).push(u); });
    Object.keys(vedTee).forEach((hull) => {
      const liste = vedTee[hull], lengst = Math.max(...liste.map((u) => u.ventet));
      if ((liste.length < 2 && lengst < 5) || brukt('ko-' + hull)) return;
      ut.push({
        id: 'ko-' + hull, slag: 'info', klasse: 'info', vekt: 30 + lengst + liste.length * 4,
        type: 'Si fra om ventetid',
        tittel: 'Kø på tee, hull ' + hull,
        hvorfor: flertall(liste.length, 'gruppe venter', 'grupper venter') + '. Lengste ventetid så langt: ' + minutter(lengst) + '.',
        til: 'Til ' + flertall(liste.reduce((a, u) => a + u.g.n, 0), 'spiller', 'spillere') + ' som venter',
        tekst: 'Det er litt kø på hull ' + hull + ' akkurat nå. Vi følger med og jobber med å få opp flyten. Takk for tålmodigheten!',
        mottakere: liste.map((u) => u.g), fokusHull: +hull,
      });
    });

    // 4. Prognosen: vær på plass før køen kommer.
    const p = m.prognose.topp[0];
    if (p && p.maks >= 4 && p.fra - m.t <= 90 && p.til - m.t > 30 && !brukt('prognose-' + p.hull)) {
      const startet = p.fra <= m.t;
      ut.push({
        id: 'prognose-' + p.hull, slag: 'vert', klasse: 'vert', vekt: 20 + p.maks,
        type: 'Fra køprognosen',
        tittel: startet ? 'Hull ' + p.hull + ' er dagens flaskehals nå' : 'Kø ventes på hull ' + p.hull + ' fra kl. ' + kl(p.fra),
        hvorfor: 'Prognosen viser opptil ' + minutter(p.maks) + ' ventetid på tee mellom kl. ' + kl(p.fra) + ' og ' + kl(p.til) + '.',
        til: 'Til banevert',
        tekst: 'Prognosen viser kø på hull ' + p.hull + ' fram til ca. kl. ' + kl(p.til) + '. Kan du stå ved tee og holde flyten i gang?',
        ansatt: 1, hull: p.hull, fokusHull: p.hull,
      });
    }
    return ut.sort((a, b) => b.vekt - a.vekt).slice(0, 4);
  }

  /* ---------- Sende beskjed ---------- */
  function send(b) {
    const post = { tid: m.t, tekst: b.tekst, forslag: b.id || null };
    if (b.ansatt) {
      const a = m.ansatte.find((x) => x.id === b.ansatt);
      post.til = a.navn; post.levert = 'Levert i SafeGolf-appen';
      if (b.hull) {
        const tee = m.bane.hull[b.hull - 1].linje[0];
        a.maal = [tee[0] + 9, tee[1] + 9]; a.hull = b.hull;
        post.levert += ' · på vei til hull ' + b.hull;
      }
      P.toast('Sendt til ' + a.navn.toLowerCase());
    } else {
      const spillere = b.mottakere.flatMap((g) => g.spillere), medApp = spillere.filter((s) => s.app).length;
      post.til = b.mottakere.length === 1 ? 'Start ' + kl(b.mottakere[0].start) : flertall(b.mottakere.length, 'gruppe', 'grupper') + ' på hull ' + b.fokusHull;
      post.grupper = b.mottakere.map((g) => g.id);
      post.levert = 'Levert til ' + medApp + ' av ' + flertall(spillere.length, 'spiller', 'spillere') + ' i SafeGolf-appen';
      b.mottakere.forEach((g) => { m.beskjedTil[g.id] = m.t; });
      // Demoen regner med at en gruppe som blir bedt om å øke tempoet, gjør det fra neste hull.
      if (b.slag === 'tempo') m.dag = S.medTiltak(m.dag, b.mottakere[0].id, m.t, 0.9);
      P.toast('Sendt til ' + medApp + ' av ' + flertall(spillere.length, 'spiller', 'spillere') + ' i SafeGolf-appen');
    }
    if (b.id) m.behandlet[b.id] = m.t;
    m.logg.unshift(post);
    forslagNokkel = ''; detaljNokkel = '';
    oppdater(true);
  }

  /* ---------- Kartet ---------- */
  function tilKart(melding) {
    if (ramme && ramme.contentWindow) ramme.contentWindow.postMessage(melding, location.origin);
  }
  function sendTilstand() {
    if (!kartKlar) return;
    const koer = {};
    ute.forEach((u) => { if (u.fase === 'venter' && u.ventet >= 1.5) (koer[u.hull] = koer[u.hull] || []).push(u); });
    // De som venter på samme tee står bak hverandre.
    Object.values(koer).forEach((liste) => liste.forEach((u, i) => { u.koPlass = i; }));
    tilKart({
      type: 'pace-tilstand',
      valgt: m.valgt,
      grupper: ute.map((u) => ({
        id: u.g.id, status: u.status, hull: u.hull, X: u.pos.x, Z: u.pos.z,
        tekst: 'Start ' + kl(u.g.start) + (u.status === 'ko' ? ' · holder køen' : u.status === 'bak' ? ' · ' + Math.round(u.bak) + ' min bak' : ''),
        spillere: S.spillerposisjoner(u, m.t).map((p) => [p.x, p.z]),
      })),
      ansatte: m.ansatte.map((a) => ({ id: a.id, navn: a.navn + (a.maal ? ' · på vei til hull ' + a.hull : ''), X: a.X, Z: a.Z })),
      koer: Object.keys(koer).map((hull) => {
        const tee = m.bane.hull[hull - 1].linje[0], liste = koer[hull];
        return { hull: +hull, X: tee[0], Z: tee[1], tekst: 'Kø hull ' + hull + ' · ' + minutter(Math.max(...liste.map((u) => u.ventet))) };
      }),
    });
  }
  function fokuser(n) {
    if (n && n[0] === 'g') {
      const u = ute.find((x) => 'g' + x.g.id === n);
      if (u) tilKart({ type: 'pace-fokus', X: u.pos.x, Z: u.pos.z, avstand: 380 });
    } else if (n) {
      const a = m.ansatte.find((x) => 'a' + x.id === n);
      if (a) tilKart({ type: 'pace-fokus', X: a.X, Z: a.Z, avstand: 380 });
    }
  }
  function visHull(n) {
    tilKart({ type: 'safegolf-vis', hull: n });
    if (!n) setTimeout(oversikt, 500);
  }
  /* Appens oversikt viser hele terrengmodellen. Her vil vi tettere på selve hullene. */
  function oversikt() {
    const pkt = m.bane.hull.flatMap((h) => h.linje);
    const xs = pkt.map((p) => p[0]), zs = pkt.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    tilKart({ type: 'pace-fokus', X: (x0 + x1) / 2, Z: (z0 + z1) / 2, avstand: Math.max(x1 - x0, z1 - z0) * 1.35, fra: [1, 0.5] });
  }

  function paaMelding(e) {
    if (e.origin !== location.origin || !ramme || e.source !== ramme.contentWindow) return;
    const d = e.data || {};
    if (d.type === 'pace-klar') {
      kartKlar = true;
      const l = el && el.querySelector('.laster'); if (l) l.remove();
      tilKart({ type: 'fairview:modus', modus: 'full' });
      sendTilstand();
      setTimeout(oversikt, 600);
    }
    if (d.type === 'pace-valgt') velg((d.slag === 'gruppe' ? 'g' : 'a') + d.id, false);
    if (d.type === 'safegolf-valgt') { m.hull = +d.hull || 0; tegnHullvalg(); }
  }

  function velg(n, flyKamera) {
    m.valgt = n; detaljNokkel = ''; forslagNokkel = '';
    oppdater(true);
    if (n && flyKamera) fokuser(n);
  }

  /* ---------- Tiden ---------- */
  function flyttAnsatte(dtMin) {
    m.ansatte.forEach((a) => {
      if (!a.maal) return;
      const dx = a.maal[0] - a.X, dz = a.maal[1] - a.Z, d = Math.hypot(dx, dz), steg = 230 * dtMin; // golfbil
      if (d <= steg) { a.X = a.maal[0]; a.Z = a.maal[1]; a.maal = null; a.navn = a.navn.split(' ·')[0]; } else { a.X += dx / d * steg; a.Z += dz / d * steg; }
    });
  }
  function tikk(naa) {
    raf = requestAnimationFrame(tikk);
    const dt = Math.min(1, (naa - forrige) / 1000); forrige = naa;
    if (m.fart > 0 && m.t < DAG_TIL) {
      const dtMin = dt * m.fart / 60;
      m.t = Math.min(DAG_TIL, m.t + dtMin);
      flyttAnsatte(dtMin);
    }
    if (naa - sistTegnet > (m.fart >= 10 ? 100 : 400)) { sistTegnet = naa; oppdater(false); }
  }

  /* ---------- Tegning ---------- */
  function oppdater(alt) {
    if (!el || !m.dag) return;
    ute = S.tilstand(m.dag, m.t);
    sendTilstand();
    el.querySelector('#klokke').textContent = kl(m.t);
    const skyv = el.querySelector('#tid'); if (document.activeElement !== skyv) skyv.value = Math.round(m.t);
    const naa = performance.now();
    if (alt || naa - sistPanel > 700) {
      sistPanel = naa;
      tegnTall(); tegnSidefelt(); tegnNaalinje();
    }
  }

  function tegnTall() {
    const n = (s) => ute.filter((u) => u.status === s).length;
    const venter = ute.filter((u) => u.fase === 'venter').sort((a, b) => b.ventet - a.ventet)[0];
    const spillere = ute.reduce((a, u) => a + u.g.n, 0);
    el.querySelector('#undertittel').textContent = ute.length
      ? flertall(ute.length, 'gruppe', 'grupper') + ' og ' + flertall(spillere, 'spiller', 'spillere') + ' på Nordvegen nå. Mål for runden: ' + varighet(m.dag.bane.tidspar) + '.'
      : 'Ingen på banen akkurat nå.';
    const sett = (id, v) => { const e = el.querySelector(id); if (e.innerHTML !== v) e.innerHTML = v; };
    sett('#t-ute', String(ute.length));
    sett('#t-rute', String(n('rute')));
    sett('#t-bak', String(n('bak')));
    sett('#t-ko', String(n('ko')));
    sett('#t-vent', venter && venter.ventet >= 1 ? Math.round(venter.ventet) + '<small>min</small>' : '0<small>min</small>');
    sett('#t-vent-hvor', '<i class="prikk"></i>' + (venter && venter.ventet >= 1 ? 'Lengste ventetid nå, hull ' + venter.hull : 'Ingen venter på tee'));
  }

  const STATUSNAVN = { rute: 'I rute', bak: 'Bak skjema', ko: 'Holder køen' };
  const pille = (s) => '<span class="pille ' + s + '"><i class="prikk ' + s + '"></i>' + STATUSNAVN[s] + '</span>';

  function tegnSidefelt() {
    const felt = el.querySelector('#felt');
    if (m.valgt) tegnDetalj(felt); else tegnForslag(felt);
    tegnLogg();
  }

  function tegnForslag(felt) {
    const forslag = lagForslag();
    const nokkel = 'f|' + forslag.map((f) => f.id + f.tittel + f.hvorfor).join('|');
    if (nokkel === forslagNokkel) return;
    forslagNokkel = nokkel; detaljNokkel = '';
    felt.className = 'kort felt';
    felt.innerHTML = '<h2>Forslag' + (forslag.length ? ' <span class="antall">' + forslag.length + '</span>' : '') + '</h2>'
      + '<p class="under">Hvem bør få beskjed nå, og hva bør de få vite?</p>'
      + (forslag.length ? '<ul class="forslag">' + forslag.map((f, i) =>
        '<li class="' + f.klasse + '"><span class="type">' + f.type + '</span><h3>' + esc(f.tittel) + '</h3><p class="hvorfor">' + esc(f.hvorfor) + '</p>'
        + '<blockquote><small>' + esc(f.til) + '</small>' + esc(f.tekst) + '</blockquote>'
        + '<div class="valg"><button class="knapp liten" data-send="' + i + '">Send beskjed</button>'
        + (f.fokus ? '<button class="knapp lys liten" data-apne="' + f.fokus + '">Åpne gruppa</button>' : '<button class="knapp lys liten" data-hull="' + f.fokusHull + '">Vis hullet</button>')
        + '</div></li>').join('') + '</ul>'
        : '<p class="ingen">Ingen grupper holder køen akkurat nå. Trykk på en prikk i kartet for å se en gruppe eller sende en beskjed.</p>');
    felt._forslag = forslag;
  }

  function maler(u) {
    const ut = [];
    if (u.status === 'ko') ut.push(['Øk tempoet', 'Hei! Dere har mistet ' + Math.round(u.tapt) + ' minutter på gruppa foran, og ' + flertall(u.koBak, 'gruppe', 'grupper') + ' venter bak dere. Fint om dere tetter luka.', 'tempo']);
    else if (u.bak >= 5 && !u.holdesAv) ut.push(['Øk tempoet', 'Hei! Dere ligger ' + Math.round(u.bak) + ' minutter bak tidsskjemaet. Fint om dere holder følge med gruppa foran.', 'tempo']);
    if (u.koBak >= 1) ut.push(['Slipp gjennom', 'Hei! Gruppa bak dere spiller raskere. Fint om dere slipper dem gjennom på neste teested.', 'tempo']);
    if (u.holdesAv || u.fase === 'venter') ut.push(['Kø foran', 'Det er kø foran dere akkurat nå. Vi har sagt fra til gruppa det gjelder. Takk for tålmodigheten!', 'info']);
    if (u.status === 'rute' && !u.holdesAv) ut.push(['Takk for tempoet', 'Takk for at dere holder godt tempo i dag. God runde videre!', 'info']);
    ut.push(['Egen beskjed', '', 'info']);
    return ut;
  }

  function tegnDetalj(felt) {
    const ansatt = m.valgt[0] === 'a' ? m.ansatte.find((a) => 'a' + a.id === m.valgt) : null;
    const u = ansatt ? null : ute.find((x) => 'g' + x.g.id === m.valgt);
    if (!ansatt && !u) { m.valgt = null; forslagNokkel = ''; tegnForslag(felt); return; }

    // Skallet (med skrivefeltet) bygges én gang per valg; tallene oppdateres uten å røre det du skriver.
    if (detaljNokkel !== m.valgt) {
      detaljNokkel = m.valgt; forslagNokkel = '';
      felt.className = 'kort felt detalj';
      const liste = ansatt
        ? [['Ta en tur', 'Kan du ta en tur ut på banen og se til at flyten er god?', 'info'], ['Egen beskjed', '', 'info']]
        : maler(u);
      felt._maler = liste;
      felt.innerHTML = '<div class="rad1"><button class="tilbake" data-lukk>← Alle forslag</button><span id="d-status"></span></div>'
        + '<h2>' + (ansatt ? esc(ansatt.navn.split(' ·')[0]) : 'Start ' + kl(u.g.start)) + '</h2><p class="hvor" id="d-hvor"></p>'
        + (ansatt ? '' : '<dl class="fakta"><div><dt>Tid ute</dt><dd id="d-tid"></dd></div><div><dt>Mot tidsskjema</dt><dd id="d-bak"></dd></div>'
          + '<div><dt>Luke til gruppa foran</dt><dd id="d-luke"></dd></div><div><dt>Venter bak</dt><dd id="d-bakom"></dd></div></dl>'
          + '<div id="d-holdes"></div>'
          + '<h3>Spillere</h3><ul class="spillere">' + u.g.spillere.map((s) => '<li><span>' + esc(s.navn) + ' <small>hcp ' + String(s.hcp).replace('.', ',') + '</small></span>'
            + (s.app ? '<small>SafeGolf-appen</small>' : '<small class="uten">uten appen</small>') + '</li>').join('') + '</ul>')
        + '<h3>Send beskjed</h3><div class="maler">' + liste.map((x, i) => '<button data-mal="' + i + '" aria-pressed="' + (i === 0) + '">' + x[0] + '</button>').join('') + '</div>'
        + '<textarea id="d-tekst" aria-label="Beskjed" placeholder="Skriv en beskjed …">' + esc(liste[0][1]) + '</textarea>'
        + '<div class="sendrad"><small>' + (ansatt ? 'Kommer som varsel i SafeGolf-appen.' : u.g.spillere.filter((s) => s.app).length + ' av ' + u.g.n + ' har SafeGolf-appen og får beskjeden som varsel.') + '</small>'
        + '<button class="knapp" data-sendvalgt>Send</button></div>'
        + '<div id="d-sendt"></div>';
      felt.dataset.mal = '0';
    }
    const sett = (id, v) => { const e = felt.querySelector(id); if (e && e.innerHTML !== v) e.innerHTML = v; };
    if (ansatt) {
      sett('#d-hvor', ansatt.maal ? 'På vei til hull ' + ansatt.hull : ansatt.hull ? 'Ved hull ' + ansatt.hull : 'Ved klubbhuset');
      return;
    }
    const h = m.dag.bane.hull[u.hi];
    sett('#d-status', pille(u.status));
    sett('#d-hvor', 'Hull ' + u.hull + ' · par ' + h.par + ' · ' + (u.fase === 'venter' ? 'venter på tee' + (u.ventet >= 1 ? ' (' + minutter(u.ventet) + ')' : '') : u.fase === 'gaar' ? 'på vei til neste tee' : 'spiller'));
    sett('#d-tid', varighet(Math.max(0, m.t - u.g.start)));
    sett('#d-bak', Math.abs(u.bak) < 1 ? 'I rute' : u.bak > 0 ? Math.round(u.bak) + ' min bak' : Math.round(-u.bak) + ' min foran');
    sett('#d-luke', u.luke === null ? 'Ingen foran' : minutter(u.luke));
    sett('#d-bakom', u.koBak ? flertall(u.koBak, 'gruppe', 'grupper') : 'Ingen');
    sett('#d-holdes', u.holdesAv ? '<div class="holdes"><span>Holdes igjen av start ' + kl(u.holdesAv.start) + '</span><button class="knapp lys liten" data-apne="g' + u.holdesAv.id + '">Åpne</button></div>' : '');
    const siste = m.logg.find((b) => b.grupper && b.grupper.includes(u.g.id));
    sett('#d-sendt', siste ? '<p class="merknad">Siste beskjed sendt kl. ' + kl(siste.tid) + '. '
      + (m.dag.tiltak[u.g.id] ? 'Demoen regner med at gruppa øker tempoet fra neste hull.' : '') + '</p>' : '');
  }

  function tegnLogg() {
    const boks = el.querySelector('#logg');
    const nokkel = m.logg.length + '|' + (m.logg[0] ? m.logg[0].tid : '');
    if (boks.dataset.n === nokkel) return;
    boks.dataset.n = nokkel;
    boks.innerHTML = '<h2>Sendte beskjeder</h2>' + (m.logg.length
      ? '<ul class="logg">' + m.logg.slice(0, 6).map((b) => '<li><div class="hode"><span>' + esc(b.til) + '</span><time>kl. ' + kl(b.tid) + '</time></div><span>' + esc(b.tekst) + '</span><span class="levert">✓ ' + esc(b.levert) + '</span></li>').join('') + '</ul>'
      : '<p class="ingen">Ingen beskjeder sendt i dag.</p>');
  }

  function tegnHullvalg() {
    const boks = el && el.querySelector('#hullvalg');
    if (!boks) return;
    const h = m.hull ? m.bane.hull[m.hull - 1] : null;
    boks.innerHTML = h
      ? '<span class="pille demo">Hull ' + h.nr + ' · par ' + h.par + ' · ' + h.lengde + ' m</span><button class="knapp lys liten" data-hull="0">Hele banen</button>'
      : '';
  }

  /* ---------- Køprognosen ---------- */
  const TRINN = [1, 2, 4, 6, 9];     // minutter: grensene mellom fargetrinnene
  const trinn = (v) => { let i = 0; while (i < TRINN.length && v >= TRINN[i]) i++; return i; };
  function grunn(p) {
    if (p.par === 3) return 'Par 3: neste gruppe kan ikke slå ut før green er tom, så gruppene hoper seg opp på tee.';
    if (p.blindt) return 'Blindt hull: gruppa på tee ser ikke om det er klart foran, og venter lenger enn de må.';
    return 'Gruppene kommer tettere inn på hullet enn det tar unna.';
  }
  function prognoseHtml() {
    const p = m.prognose;
    const siste = p.tider.reduce((a, t, i) => (p.vent.some((rad) => rad[i] !== null) ? i : a), 0);
    const kol = p.tider.slice(0, siste + 1);
    const topp = p.topp.filter((x) => x.maks >= 2.5).slice(0, 3);
    const midt = p.rundetid.filter((r) => r.start >= 12 * 60 && r.start < 14 * 60);
    const snitt = midt.reduce((a, r) => a + r.min, 0) / (midt.length || 1);
    return '<section class="kort prognose" aria-labelledby="prognosetittel">'
      + '<header><h2 id="prognosetittel">Køprognose for i dag</h2><p>Hvor og når ventes det kø, ut fra dagens ' + m.dag.teeliste.length + ' starttider?</p></header>'
      + '<div class="prognoseinnhold"><div>'
      + (topp.length ? '<ol class="topp">' + topp.map((x) => '<li><h3>Hull ' + x.hull + ' · par ' + x.par + '</h3>'
        + '<span class="minutter">' + Math.round(x.maks) + ' min<small>ventetid på det meste</small></span>'
        + '<span class="naar">Kl. ' + kl(x.fra) + '–' + kl(x.til) + '</span><p class="grunn">' + grunn(x) + '</p>'
        + '<button class="knapp lys liten" data-hull="' + x.hull + '">Vis hullet</button></li>').join('') + '</ol>'
        : '<p class="ingen">Prognosen viser ingen kø av betydning i dag.</p>')
      + '<div class="runde">Ventet rundetid for dem som starter kl. 12–14<b>' + varighet(snitt) + '</b>Målet er ' + varighet(p.tidspar) + '.</div></div>'
      + '<div class="varme"><h3>Ventet ventetid på tee gjennom dagen</h3><div class="rull"><table><thead><tr><th></th>'
      + kol.map((t, i) => '<th>' + (t % 120 === 60 ? kl(t) : '') + '</th>').join('') + '</tr></thead><tbody>'
      + p.vent.map((rad, hi) => { const h = m.dag.bane.hull[hi]; return '<tr><th scope="row"><button data-hull="' + h.nr + '" title="Vis hull ' + h.nr + ' i kartet"><b>Hull ' + h.nr + '</b> · par ' + h.par + '</button></th>'
        + kol.map((t, i) => rad[i] === null ? '<td class="tom"></td>'
          : '<td class="v' + trinn(rad[i]) + '" data-hull="' + h.nr + '" data-fra="' + t + '" data-v="' + rad[i].toFixed(1) + '" aria-label="Hull ' + h.nr + ', kl. ' + kl(t) + ': ' + Math.round(rad[i]) + ' min"></td>').join('') + '</tr>'; }).join('')
      + '</tbody></table><div class="naalinje" id="naalinje" hidden></div></div>'
      + '<div class="skala" aria-label="Fargeskala"><span>Ventetid:</span>'
      + ['under 1', '1–2', '2–4', '4–6', '6–9', 'over 9'].map((navn, i) => '<i style="background:var(--v' + i + ')"></i><span>' + navn + (i === 5 ? ' min' : '') + '</span>').join('')
      + '</div>'
      + '<p class="kilde">Demodata. Anslaget kommer fra dagens starttider og vanlig spilletid per hull, regnet gjennom ' + p.antall + ' ganger med tilfeldig tempo på gruppene. Tomme ruter: ingen grupper på hullet da.</p>'
      + '</div></div></section>';
  }
  function tegnNaalinje() {
    const linje = el.querySelector('#naalinje'), tabell = el.querySelector('.varme table');
    if (!linje || !tabell) return;
    const celler = tabell.querySelectorAll('tbody tr:first-child td');
    const p = m.prognose, i = (m.t - p.tider[0]) / p.binmin;
    if (!celler.length || i < 0 || i >= celler.length) { linje.hidden = true; return; }
    const c = celler[Math.floor(i)];
    linje.hidden = false;
    linje.style.left = (c.offsetLeft + c.offsetWidth * (i - Math.floor(i))) + 'px';
  }

  /* ---------- Siden ---------- */
  function vis(rot) {
    el = rot; kartKlar = false; forslagNokkel = ''; detaljNokkel = '';
    el.innerHTML = '<div class="side"><div class="sidetopp"><div><div class="overlinje">Nordvegen Golfklubb · Drift</div><h1>Pace of play</h1><p id="undertittel">Laster banen …</p></div>'
      + '<div class="klokke"><span class="pille demo" title="Spillere, starttider og beskjeder er simulert">Demodata</span><time id="klokke">' + kl(m.t) + '</time>'
      + '<div class="fart" role="group" aria-label="Hvor fort tiden går i demoen">' + FARTER.map(([f, navn]) => '<button data-fart="' + f + '" aria-pressed="' + (f === m.fart) + '">' + navn + '</button>').join('') + '</div></div></div>'
      + '<div class="tall">'
      + '<div class="kort"><b id="t-ute">–</b><span><i class="prikk drift"></i>Grupper på banen</span></div>'
      + '<div class="kort"><b id="t-rute">–</b><span><i class="prikk rute"></i>I rute</span></div>'
      + '<div class="kort"><b id="t-bak">–</b><span><i class="prikk bak"></i>Bak skjema</span></div>'
      + '<div class="kort"><b id="t-ko">–</b><span><i class="prikk ko"></i>Holder køen</span></div>'
      + '<div class="kort"><b id="t-vent">–</b><span id="t-vent-hvor"><i class="prikk"></i>Lengste ventetid nå</span></div>'
      + '</div>'
      + '<div class="pace"><section class="kort kartkort" aria-label="Banen i 3D">'
      + '<div class="korttopp"><div><h2>Banen nå</h2><p>Trykk på en prikk for å se gruppa og sende beskjed.</p></div><div class="hoyre" id="hullvalg"></div></div>'
      + '<div class="kartflate"><iframe id="kart" title="Nordvegen Golfklubb i 3D, fra SafeGolf-appen" src="banekart/index.html#nordvegen"></iframe><div class="laster">Henter 3D-banen fra SafeGolf-appen …</div></div>'
      + '<div class="kartfot"><div class="forklaring"><span><i class="prikk rute"></i>I rute</span><span><i class="prikk bak"></i>Bak skjema</span><span><i class="prikk ko"></i>Holder køen</span><span><i class="prikk ansatt"></i>Ansatt</span></div>'
      + '<label class="tidslinje"><span>Spol i dagen · ' + kl(DAG_FRA) + '</span><input type="range" id="tid" min="' + DAG_FRA + '" max="' + DAG_TIL + '" step="1" value="' + Math.round(m.t) + '" aria-label="Tidspunkt på dagen"><span>' + kl(DAG_TIL) + '</span></label></div>'
      + '</section>'
      + '<div class="sidefelt"><section class="kort felt" id="felt" aria-live="polite"></section><section class="kort felt" id="logg"></section></div></div>'
      + '<div id="prognose"></div></div>';

    ramme = el.querySelector('#kart');
    window.addEventListener('message', paaMelding);
    el.addEventListener('click', paaKlikk);
    el.querySelector('#tid').addEventListener('input', (e) => { m.t = +e.target.value; forslagNokkel = ''; oppdater(true); });
    const tips = document.getElementById('tips');
    el.addEventListener('pointermove', (e) => {
      const c = e.target.closest && e.target.closest('.varme td[data-v]');
      if (!c) { tips.hidden = true; return; }
      const fra = +c.dataset.fra;
      tips.innerHTML = '<b>Hull ' + c.dataset.hull + ' · kl. ' + kl(fra) + '–' + kl(fra + m.prognose.binmin) + '</b>Ventet ventetid på tee: ' + c.dataset.v.replace('.', ',') + ' min';
      tips.hidden = false;
      tips.style.left = Math.min(window.innerWidth - 250, e.clientX + 14) + 'px';
      tips.style.top = (e.clientY + 16) + 'px';
    });
    el.addEventListener('pointerleave', () => { tips.hidden = true; });

    last().then(() => {
      if (el !== rot) return;
      el.querySelector('#prognose').innerHTML = prognoseHtml();
      tegnHullvalg();
      oppdater(true);
      forrige = performance.now();
      raf = requestAnimationFrame(tikk);
    }).catch((feil) => {
      console.error(feil);
      el.querySelector('#undertittel').textContent = 'Kunne ikke laste banen.';
      const l = el.querySelector('.laster');
      if (l) l.innerHTML = '<span>3D-banen er ikke hentet inn ennå. Kjør <code>node verktoy/hent-banekart.cjs /sti/til/app-safegolf</code> og åpne demoen fra en nettjener. Se README.</span>';
      const k = el.querySelector('#kart'); if (k) k.remove();
    });
  }

  function paaKlikk(e) {
    const k = e.target.closest('button');
    if (!k) return;
    const felt = el.querySelector('#felt');
    if (k.dataset.fart !== undefined) {
      m.fart = +k.dataset.fart;
      el.querySelectorAll('.fart button').forEach((b) => b.setAttribute('aria-pressed', b === k));
    } else if (k.dataset.send !== undefined) {
      send(felt._forslag[+k.dataset.send]);
    } else if (k.dataset.apne) {
      velg(k.dataset.apne, true);
    } else if (k.dataset.hull !== undefined) {
      visHull(+k.dataset.hull);
      if (+k.dataset.hull) el.querySelector('.kartkort').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (k.dataset.lukk !== undefined) {
      velg(null, false);
    } else if (k.dataset.mal !== undefined) {
      felt.querySelectorAll('.maler button').forEach((b) => b.setAttribute('aria-pressed', b === k));
      felt.dataset.mal = k.dataset.mal;
      const tekst = felt.querySelector('#d-tekst');
      tekst.value = felt._maler[+k.dataset.mal][1];
      tekst.focus();
    } else if (k.dataset.sendvalgt !== undefined) {
      const tekst = felt.querySelector('#d-tekst').value.trim();
      if (!tekst) { felt.querySelector('#d-tekst').focus(); P.toast('Skriv en beskjed først'); return; }
      if (m.valgt[0] === 'a') send({ ansatt: +m.valgt.slice(1), tekst });
      else {
        const u = ute.find((x) => 'g' + x.g.id === m.valgt);
        if (u) send({ mottakere: [u.g], tekst, slag: felt._maler[+felt.dataset.mal][2], fokusHull: u.hull });
      }
    }
  }

  function skjul() {
    cancelAnimationFrame(raf);
    window.removeEventListener('message', paaMelding);
    if (el) el.removeEventListener('click', paaKlikk);
    document.getElementById('tips').hidden = true;
    el = null; ramme = null; kartKlar = false;
  }

  P.side('pace-of-play', { vis, skjul });
})();
