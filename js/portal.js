/* Portalskallet: sidemenyen, sidene og «Alle kameraer» slik portalen ser ut i dag.
   Pace of play ligger i paceofplay.js og melder seg inn med SGPortal.side(). */
(function () {
  'use strict';

  const IKON = {
    liste: '<path d="M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    naal: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
    kart: '<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Zm0 0v14m6-12v14"/>',
    stolper: '<path d="M4 20h16M7 20v-7m5 7V5m5 15v-10"/>',
    kasse: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12v9m0-9L4 7.5"/>',
    pluss: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/>',
    kode: '<path d="m8.5 7.5-4.5 4.5 4.5 4.5m7-9 4.5 4.5-4.5 4.5M13.5 5l-3 14"/>',
    bjelle: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2Zm4 4.5h4"/>',
    qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5z"/>',
    folk: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.400 1.800 6 5M15.500 5.700a3.200 3.200 0 0 1 0 5.600m2.200 3.700c1.700.700 2.900 2.200 3.300 4.500"/>',
    tempo: '<circle cx="12" cy="13" r="7.5"/><path d="M12 13V8.500M9.500 2.800h5M12 2.800v2.700m6.200.700 1.300-1.300"/>',
  };
  const ikon = (navn) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IKON[navn] + '</svg>';

  const MENY = [
    ['Drift', [
      ['kameraer', 'Alle kameraer', 'liste', '<span class="merke" title="1 kamera uten kontakt">1</span>'],
      ['live', 'Live på banen', 'naal'],
      ['pace-of-play', 'Pace of play', 'tempo', '<span class="ny">Ny</span>'],
      ['kart', 'Kart', 'kart'],
      ['innsikt', 'Innsikt', 'stolper'],
      ['enheter', 'Enheter og statistikk', 'stolper'],
    ]],
    ['Lager', [
      ['lager', 'Lager og registrering', 'kasse'],
      ['oppsett', 'Sett opp kamera', 'pluss'],
      ['pi', 'Pi-programvare', 'kode'],
    ]],
    ['Klubber', [
      ['varsler', 'Varsler', 'bjelle'],
      ['tee-skilt', 'Tee-skilt', 'qr'],
      ['brukere', 'Brukere', 'folk'],
    ]],
  ];
  const NAVN = Object.fromEntries(MENY.flatMap(([, s]) => s.map(([id, navn]) => [id, navn])));

  const sider = {};
  let aktiv = null;
  const hoved = document.getElementById('hoved');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function tegnMeny(side) {
    document.getElementById('meny').innerHTML =
      '<div class="logo"><img src="merke/safegolf-liggende-farge.svg" alt="SafeGolf"><span aria-hidden="true">«</span></div>'
      + '<div class="klubbkort"><i>S</i><div><b>Syntriq</b><small>Drift · alle golfklubber</small></div></div>'
      + MENY.map(([tittel, lenker]) => '<h2>' + tittel + '</h2>' + lenker.map(([id, navn, ik, ekstra]) =>
        '<a href="#/' + id + '"' + (id === side ? ' aria-current="page"' : '') + (id === 'pace-of-play' || id === 'kameraer' ? ' class="viktig"' : '') + '>'
        + ikon(ik) + '<span>' + navn + '</span>' + (ekstra || '') + '</a>').join('')).join('')
      + '<div class="bruker"><i>D</i><div><b>demo@syntriq.no</b><small>Syntriq-ansatt</small></div></div>';
  }

  /* ---------- Alle kameraer (som i portalen i dag) ---------- */
  const KAMERAER = [
    { klubb: 'Nordvegen Golfklubb', navn: 'hull 1', modell: 'Eagle Eye 55 · hull 1', status: 'kontakt', tekst: 'Ingen kontakt', nett: 'IP-kamera via bro · 127 ms · 211 MB i dag over 4G', sett: '5 døgn siden', serie: 'SG800-2611-0099' },
    { klubb: 'Nordvegen Golfklubb', navn: 'hull 8', modell: 'Bird Watcher 110 · hull 8', status: 'drift', tekst: 'I drift', nett: 'IP-kamera via bro · 372 ms · 355 MB i dag over 4G', sett: 'nå nettopp', serie: 'SG000-2600-000001' },
  ];
  sider.kameraer = {
    vis(el) {
      el.innerHTML = '<div class="side">'
        + '<div class="sidetopp"><div><div class="overlinje">Syntriq · Drift</div><h1>Alle kameraer</h1><p>2 kameraer hos 1 klubber.</p></div>'
        + '<div class="bryter" role="group" aria-label="Visning"><button aria-pressed="true">Liste</button><button aria-pressed="false">Kart</button></div></div>'
        + '<div class="tall">'
        + [['1', 'drift', 'I drift'], ['0', 'tilsyn', 'Trenger tilsyn'], ['1', 'kontakt', 'Ingen kontakt'], ['0', 'av', 'Slått av'], ['0', 'tom', 'Ikke satt opp']]
          .map(([n, k, t]) => '<div class="kort"><b>' + n + '</b><span><i class="prikk ' + k + '"></i>' + t + '</span></div>').join('')
        + '</div>'
        + '<div class="filter"><input type="search" id="sok" placeholder="Søk på navn, serienummer, modell, klubb …" aria-label="Søk i kameraer">'
        + '<select aria-label="Klubb"><option>Alle klubber</option><option>Nordvegen Golfklubb</option></select>'
        + '<select aria-label="Status"><option>Alle statuser</option><option>I drift</option><option>Ingen kontakt</option></select></div>'
        + '<div class="kort"><table class="liste"><thead><tr><th>Klubb</th><th>Kamera</th><th>Status</th><th>Batteri · temp. · signal</th><th>Sist sett</th><th>Serienr.</th></tr></thead><tbody id="kamerarader"></tbody></table></div>'
        + '</div>';
      const rader = (q) => KAMERAER.filter((k) => !q || Object.values(k).join(' ').toLowerCase().includes(q)).map((k) =>
        '<tr><td>' + esc(k.klubb) + '</td><td><b>' + esc(k.navn) + '</b><small>' + esc(k.modell) + '</small></td>'
        + '<td><span class="pille ' + k.status + '"><i class="prikk ' + k.status + '"></i>' + k.tekst + '</span></td>'
        + '<td class="dempet">' + esc(k.nett) + '</td><td>' + k.sett + '</td><td><code>' + k.serie + '</code></td></tr>').join('')
        || '<tr><td colspan="6" class="dempet">Ingen kameraer passer med søket.</td></tr>';
      const tb = el.querySelector('#kamerarader');
      tb.innerHTML = rader('');
      el.querySelector('#sok').addEventListener('input', (e) => { tb.innerHTML = rader(e.target.value.trim().toLowerCase()); });
    },
  };

  function tomSide(id) {
    return {
      vis(el) {
        el.innerHTML = '<div class="side"><div class="sidetopp"><div><div class="overlinje">Syntriq · Drift</div><h1>' + esc(NAVN[id] || 'Siden finnes ikke') + '</h1></div></div>'
          + '<div class="kort tomside"><h2>Ikke med i denne demoen</h2><p>Demoen viser den nye modulen <a href="#/pace-of-play">Pace of play</a>.</p></div></div>';
      },
    };
  }

  function rute() {
    const id = (location.hash.replace(/^#\/?/, '') || 'pace-of-play').split('?')[0];
    if (aktiv && sider[aktiv] && sider[aktiv].skjul) sider[aktiv].skjul();
    aktiv = id;
    tegnMeny(id);
    (sider[id] || tomSide(id)).vis(hoved);
    document.title = (NAVN[id] || 'SafeGolf') + ' · SafeGolf-portalen (demo)';
    window.scrollTo(0, 0);
  }

  let toastTid = 0;
  function toast(tekst) {
    const el = document.getElementById('toast');
    el.textContent = tekst; el.hidden = false;
    clearTimeout(toastTid); toastTid = setTimeout(() => { el.hidden = true; }, 3600);
  }

  window.SGPortal = { side(id, s) { sider[id] = s; }, ikon, toast, esc };
  window.addEventListener('hashchange', rute);
  window.addEventListener('DOMContentLoaded', rute);
})();
