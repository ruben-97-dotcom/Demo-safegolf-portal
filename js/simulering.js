/* Pace of play – demomodell.
 *
 * Portalen har ikke posisjoner for hele banen ennå, så demoen regner ut en hel
 * spilledag: starttider, hvor lang tid hver gruppe bruker på hvert hull, og hvor
 * de må vente fordi gruppa foran er innen rekkevidde. Den samme modellen kjøres
 * mange ganger med tilfeldig tempo for å anslå hvor køen oppstår (prognosen).
 *
 * Alle tider er minutter etter midnatt. Posisjoner er meter i banens lokale plan.
 */
(function () {
  'use strict';

  const TEEINTERVALL = 10;
  const FORSTE_START = 7 * 60;
  const SISTE_START = 16 * 60 + 50;
  const GANGFART = 78;              // meter i minuttet mellom green og neste tee
  /* Spilletid for en firball på hullet, uten ventetid. */
  const GRUNNTID = { 3: 9.2, 4: 12.5, 5: 15.5 };
  /* Hvor stor del av hullet gruppa foran må ha lagt bak seg før neste kan slå ut.
     På par 3 må gruppa foran være på vei av green. Hull 8 er blindt: der venter man lenger. */
  const KLARERING = { 3: 0.84, 4: 0.55, 5: 0.42 };
  const STORRELSE = { 1: 0.62, 2: 0.76, 3: 0.89, 4: 1 };
  /* Innspillet må vente til green er tom: så stor del av hullets tid skiller to grupper inn på green. */
  const LUKE_GREEN = 0.36;

  const FORNAVN = ['Anders', 'Kari', 'Ole', 'Ingrid', 'Lars', 'Marit', 'Jon', 'Silje', 'Per', 'Hilde', 'Tor', 'Anne',
    'Eirik', 'Liv', 'Magnus', 'Nina', 'Svein', 'Ida', 'Geir', 'Tone', 'Knut', 'Maria', 'Arne', 'Kristin', 'Håkon',
    'Berit', 'Stian', 'Camilla', 'Terje', 'Solveig', 'Morten', 'Elin', 'Odd', 'Randi', 'Kjetil', 'Guro'];
  const ETTERNAVN = ['Haugen', 'Berg', 'Lie', 'Moen', 'Solheim', 'Bakke', 'Strand', 'Dahl', 'Nygård', 'Vik', 'Aasen',
    'Sandvik', 'Tveit', 'Eide', 'Hovland', 'Myhre', 'Rønning', 'Lunde', 'Fjeld', 'Sæther', 'Bråten', 'Ødegård'];

  /* Lite, raskt slumptallverk med frø, så dagen blir lik hver gang siden lastes. */
  function slump(fro) {
    let a = fro >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normal(r) {
    return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  }

  /* ---------- Banen ----------
     Hullene kommer fra SafeGolf-appens banekart (banekart/nordvegen-data.json):
     nummer, par, lengde fra hvit tee og spillelinja i modellens meter. */
  function lesBane(data) {
    const { D, E } = data;
    return {
      navn: D.name,
      hull: D.holes.map((h) => {
        const linje = E.hp[h[0]].map((p) => [p[0], p[1]]);
        if (E.pin && E.pin[h[0]]) linje[linje.length - 1] = E.pin[h[0]];
        return { nr: h[0], par: h[1], indeks: h[2], lengde: h[3][0], lengder: h[3], linje };
      }),
      teer: D.tees.map((t) => t[0]),
      klubbhus: E.club,
    };
  }

  function forberedBane(bane) {
    const hull = bane.hull.map((h) => {
      const p = h.linje;
      const kum = [0];
      for (let i = 1; i < p.length; i++) kum.push(kum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
      return { nr: h.nr, par: h.par, lengde: h.lengde, linje: p, kum, total: kum[kum.length - 1], blindt: h.nr === 8 };
    });
    hull.forEach((h, i) => {
      const neste = hull[i + 1];
      const g = h.linje[h.linje.length - 1];
      h.gange = neste ? 0.6 + Math.hypot(neste.linje[0][0] - g[0], neste.linje[0][1] - g[1]) / GANGFART : 0;
      h.grunntid = GRUNNTID[h.par] + (h.lengde - { 3: 150, 4: 300, 5: 430 }[h.par]) / 110;
      h.klarering = h.blindt ? 0.62 : KLARERING[h.par];
    });
    /* Tidspar: hvor langt en firball i normalt tempo skal ha kommet. */
    let sum = 0;
    hull.forEach((h) => { h.tidsparFor = sum; sum += h.grunntid + h.gange; });
    return { hull, tidspar: sum };
  }

  function punktLangs(h, andel) {
    const d = Math.max(0, Math.min(1, andel)) * h.total;
    let i = 1;
    while (i < h.kum.length - 1 && h.kum[i] < d) i++;
    const a = h.linje[i - 1], b = h.linje[i];
    const t = (d - h.kum[i - 1]) / ((h.kum[i] - h.kum[i - 1]) || 1);
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return { x: a[0] + dx * t, z: a[1] + dz * t, rx: dx / l, rz: dz / l };
  }

  /* ---------- Starttidene (bookingen) ---------- */
  function lagTeeliste(fro) {
    const r = slump(fro);
    const liste = [];
    let id = 1;
    for (let t = FORSTE_START; t <= SISTE_START; t += TEEINTERVALL) {
      const time = t / 60;
      const fylt = time < 8 ? 0.55 : time < 9 ? 0.85 : time < 13.5 ? 0.97 : time < 15 ? 0.8 : 0.5;
      if (r() > fylt) continue;
      const v = r();
      const n = v < 0.46 ? 4 : v < 0.78 ? 3 : v < 0.97 ? 2 : 1;
      const spillere = [];
      for (let i = 0; i < n; i++) {
        spillere.push({
          navn: FORNAVN[Math.floor(r() * FORNAVN.length)] + ' ' + ETTERNAVN[Math.floor(r() * ETTERNAVN.length)],
          hcp: Math.round((4 + r() * r() * 42) * 10) / 10,
          app: r() < 0.82,
        });
      }
      liste.push({ id: id++, start: t, n, spillere });
    }
    return liste;
  }

  /* ---------- En hel dag ----------
     tempo: tall per gruppe (1 = normalt). tiltak: { [gruppeId]: { fra, faktor } } –
     en beskjed fra klubben som gjør at gruppa øker tempoet fra neste hull. */
  function spillDag(b, teeliste, tempo, r, tiltak) {
    const grupper = [];
    let forrige = null;
    teeliste.forEach((tee, gi) => {
      const g = { ...tee, tempo: tempo[gi], hull: [] };
      let ankomst = tee.start;
      b.hull.forEach((h, hi) => {
        const f = forrige ? forrige.hull[hi] : null;
        let fart = g.tempo;
        const t = tiltak && tiltak[g.id];
        if (t && ankomst >= t.fra) fart = Math.min(fart, t.faktor);
        const varighet = h.grunntid * STORRELSE[g.n] * fart * (1 + 0.05 * normal(r));
        let start = ankomst;
        if (f) start = Math.max(start, f.start + (f.slutt - f.start) * h.klarering + (h.par === 3 ? 0.4 : 0));
        let slutt = start + varighet;
        let holdt = 0;
        const luke = h.par === 3 ? 2 : varighet * LUKE_GREEN;
        if (f && slutt < f.slutt + luke) { holdt = f.slutt + luke - slutt; slutt += holdt; }
        g.hull.push({ ankomst, start, slutt, vent: start - ankomst, holdt });
        ankomst = slutt + h.gange * (0.9 + 0.2 * r());
      });
      g.ferdig = g.hull[g.hull.length - 1].slutt;
      grupper.push(g);
      forrige = g;
    });
    return grupper;
  }

  function trekkTempo(teeliste, r, trege) {
    return teeliste.map((tee) => {
      if (trege && trege[tee.start] !== undefined) return trege[tee.start];
      const treg = r() < 0.09;
      return Math.max(0.86, 1 + 0.06 * normal(r) + (treg ? 0.13 + 0.08 * r() : 0));
    });
  }

  /* Dagen demoen viser. To grupper er satt til å være trege, så det er noe å se. */
  function lagDag(bane, valg) {
    valg = valg || {};
    const b = forberedBane(bane);
    const teeliste = valg.teeliste || lagTeeliste(valg.fro || 2611);
    const r = slump((valg.fro || 2611) + 7);
    const trege = {};
    const naer = (t) => teeliste.reduce((a, c) => (Math.abs(c.start - t) < Math.abs(a.start - t) ? c : a)).start;
    trege[naer(9 * 60 + 40)] = 1.17;
    trege[naer(11 * 60 + 10)] = 1.26;
    const tempo = valg.tempo || trekkTempo(teeliste, r, trege);
    const r2 = slump((valg.fro || 2611) + 99);
    return { bane: b, teeliste, tempo, grupper: spillDag(b, teeliste, tempo, r2, valg.tiltak), tiltak: valg.tiltak || {} };
  }

  /* Samme dag på nytt, med en gruppe som har fått beskjed om å øke tempoet. */
  function medTiltak(dag, gruppeId, fra, faktor) {
    const tiltak = { ...dag.tiltak, [gruppeId]: { fra, faktor: faktor || 0.9 } };
    const r2 = slump(2611 + 99);
    return { ...dag, tiltak, grupper: spillDag(dag.bane, dag.teeliste, dag.tempo, r2, tiltak) };
  }

  /* ---------- Hvor er alle akkurat nå? ---------- */
  function tilstand(dag, t) {
    const b = dag.bane;
    const ute = [];
    dag.grupper.forEach((g, gi) => {
      if (t < g.start - 4 || t > g.ferdig) return;
      let hi = 0;
      while (hi < 17 && t > g.hull[hi].slutt && t >= g.hull[hi + 1].ankomst) hi++;
      const s = g.hull[hi], h = b.hull[hi];
      let fase, pos, andel = 0;
      if (t < s.start) {
        fase = 'venter'; pos = punktLangs(h, 0);
      } else if (t <= s.slutt) {
        fase = 'spiller'; andel = (t - s.start) / (s.slutt - s.start); pos = punktLangs(h, andel);
      } else {
        // på vei fra green til neste tee
        fase = 'gaar';
        const neste = b.hull[hi + 1];
        const a = punktLangs(h, 1), c = punktLangs(neste, 0);
        const k = Math.min(1, (t - s.slutt) / Math.max(0.1, g.hull[hi + 1].ankomst - s.slutt));
        pos = { x: a.x + (c.x - a.x) * k, z: a.z + (c.z - a.z) * k, rx: a.rx, rz: a.rz };
        andel = 1;
      }
      // minutter bak tidsparet
      const maal = h.tidsparFor + (fase === 'venter' ? 0 : Math.min(1, andel) * h.grunntid) + (fase === 'gaar' ? h.gange * 0.5 : 0);
      const bak = (t - g.start) - maal;
      ute.push({ g, gi, hi, hull: h.nr, fase, andel, pos, bak, ventet: fase === 'venter' ? t - s.ankomst : 0 });
    });

    // Luke til gruppa foran, og hvem som blir holdt igjen bak.
    ute.forEach((u, i) => {
      const foran = u.gi > 0 ? dag.grupper[u.gi - 1] : null;
      const s = u.g.hull[u.hi];
      u.foran = foran && t <= foran.ferdig ? foran : null;
      if (foran) {
        const lukeStart = u.g.start - foran.start;
        const lukeNaa = (u.fase === 'venter' ? t : s.start) - foran.hull[u.hi].start;
        u.tapt = Math.max(0, lukeNaa - lukeStart);
        u.luke = lukeNaa;
      } else { u.tapt = Math.max(0, u.bak); u.luke = null; }
      // nylig ventetid: dette hullet og det forrige
      u.nyligVent = s.vent + s.holdt + (u.hi > 0 ? u.g.hull[u.hi - 1].vent + u.g.hull[u.hi - 1].holdt : 0);
    });
    ute.forEach((u, i) => {
      let ko = 0;
      for (let j = i + 1; j < ute.length; j++) {
        const bakom = ute[j];
        if (bakom.gi !== ute[j - 1].gi + 1) break;
        if (bakom.nyligVent < 1.5 && bakom.fase !== 'venter') break;
        if (ute[j - 1].hi - bakom.hi > 1) break;
        ko++;
      }
      u.koBak = ko;
      // «Holder køen»: bak eget tidsskjema, mistet luka til gruppa foran, og noen venter bak.
      u.status = u.tapt >= 6 && u.bak >= 5 && u.koBak >= 1 && u.fase !== 'venter' ? 'ko' : u.bak >= 8 ? 'bak' : 'rute';
      u.holdesAv = null;
    });
    // Hvem er det egentlig som holder deg igjen? Nærmeste røde gruppe foran i samme kø.
    ute.forEach((u, i) => {
      if (u.status === 'ko') return;
      for (let j = i - 1; j >= 0; j--) {
        if (ute[j].gi !== ute[j + 1].gi - 1) break;
        if (ute[j].status === 'ko' && ute[j].koBak >= i - j) { u.holdesAv = ute[j].g; break; }
      }
    });
    return ute;
  }

  /* Hvor står hver spiller i gruppa? Samlet på tee og green, spredt i fairway. */
  function spillerposisjoner(u, t) {
    const ut = [];
    const { pos, g } = u;
    const nx = -pos.rz, nz = pos.rx; // vinkelrett på spilleretningen
    for (let i = 0; i < g.n; i++) {
      const fase = g.id * 1.7 + i * 2.4;
      let langs, side;
      if (u.fase === 'venter') {
        // i kø ved siden av teestedet
        langs = -6 - 2.2 * (i % 2) - (u.koPlass || 0) * 9;
        side = 7 + 2.4 * Math.floor(i / 2) + (i % 2);
      } else if (u.fase === 'gaar') {
        langs = -2.2 * i; side = 1.2 * Math.sin(fase);
      } else {
        const spredning = Math.sin(Math.PI * Math.min(1, u.andel * 1.05));   // 0 på tee og green
        side = (4 + 15 * spredning) * Math.sin(fase + u.andel * 5) + (i - (g.n - 1) / 2) * 2.2;
        langs = 9 * spredning * Math.cos(fase * 1.3 + u.andel * 3) - 2;
      }
      ut.push({ x: pos.x + pos.rx * langs + nx * side, z: pos.z + pos.rz * langs + nz * side });
    }
    return ut;
  }

  /* ---------- Køprognose ----------
     Kjører dagens starttider mange ganger med tilfeldig tempo, og ser hvor lenge
     gruppene i snitt må vente på hvert teested gjennom dagen. */
  const BINMIN = 30, BINFRA = 7 * 60, BINTIL = 21 * 60;
  function prognose(bane, teeliste, antall) {
    antall = antall || 60;
    const b = forberedBane(bane);
    const nb = (BINTIL - BINFRA) / BINMIN;
    const sum = b.hull.map(() => new Float64Array(nb));
    const tell = b.hull.map(() => new Float64Array(nb));
    const runde = new Map();
    for (let k = 0; k < antall; k++) {
      const r = slump(9000 + k * 131);
      const grupper = spillDag(b, teeliste, trekkTempo(teeliste, r), r);
      grupper.forEach((g) => {
        g.hull.forEach((s, hi) => {
          const bin = Math.floor((s.ankomst - BINFRA) / BINMIN);
          if (bin < 0 || bin >= nb) return;
          sum[hi][bin] += s.vent + s.holdt; tell[hi][bin]++;
        });
        const liste = runde.get(g.start) || []; liste.push(g.ferdig - g.start); runde.set(g.start, liste);
      });
    }
    const vent = sum.map((rad, hi) => Array.from(rad, (v, i) => (tell[hi][i] >= antall * 0.5 ? v / tell[hi][i] : null)));
    const tider = []; for (let i = 0; i < nb; i++) tider.push(BINFRA + i * BINMIN);
    // De verste hullene: høyest topp, med tidsrommet der ventetiden er over halvparten av toppen.
    const topp = vent.map((rad, hi) => {
      // bare tidsrom med nok grupper til at snittet betyr noe
      let maks = 0, mi = -1;
      rad.forEach((v, i) => { if (v !== null && tell[hi][i] >= antall * 1.5 && v > maks) { maks = v; mi = i; } });
      if (mi < 0) return null;
      let a = mi, c = mi;
      while (a > 0 && rad[a - 1] !== null && rad[a - 1] >= Math.max(2, maks * 0.5)) a--;
      while (c < nb - 1 && rad[c + 1] !== null && rad[c + 1] >= Math.max(2, maks * 0.5)) c++;
      return { hull: b.hull[hi].nr, par: b.hull[hi].par, blindt: b.hull[hi].blindt, maks, fra: tider[a], til: tider[c] + BINMIN, naar: tider[mi] };
    }).filter(Boolean).sort((x, y) => y.maks - x.maks);
    const rundetid = Array.from(runde, ([start, l]) => ({ start, min: l.reduce((x, y) => x + y, 0) / l.length })).sort((x, y) => x.start - y.start);
    return { tider, binmin: BINMIN, vent, topp, rundetid, tidspar: b.tidspar, antall };
  }

  const kl = (min) => {
    const m = Math.round(min);
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  };
  const varighet = (min) => {
    const m = Math.round(min);
    return Math.floor(m / 60) + ' t ' + String(m % 60).padStart(2, '0') + ' min';
  };

  window.SGSim = { lesBane, lagDag, medTiltak, tilstand, spillerposisjoner, prognose, lagTeeliste, forberedBane, punktLangs, kl, varighet, TEEINTERVALL };
})();
