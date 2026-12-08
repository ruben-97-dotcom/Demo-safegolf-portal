#!/usr/bin/env node
/*
 * Henter 3D-banekartet fra SafeGolf-appen inn i portaldemoen.
 *
 *   node verktoy/hent-banekart.cjs ../app-safegolf
 *
 * Kopierer filene fra appens `safegolf-app/public/banekart` til `banekart/` her.
 * `index.html` er appens egen, med to små tillegg:
 *   1. en krok (window.SG_KART) nederst i appens skript, så portalen når kameraet,
 *      modellen og hullvelgeren
 *   2. <script src="pace.js">, som tegner Pace of play-prikkene oppå modellen
 * Alt annet er uendret. Kjør skriptet på nytt når banekartet i appen endres.
 */
const fs = require('fs');
const path = require('path');

const app = process.argv[2];
if (!app) { console.error('Bruk: node verktoy/hent-banekart.cjs <sti til app-safegolf>'); process.exit(1); }
const fra = path.join(app, 'safegolf-app', 'public', 'banekart');
const til = path.join(__dirname, '..', 'banekart');
fs.mkdirSync(til, { recursive: true });

const FILER = ['three.min.js', 'OrbitControls.js', 'BufferGeometryUtils.js', 'sora-latin.woff2',
  'nordvegen-data.json', 'nordvegen-dtm.png', 'nordvegen-trees.png', 'nordvegen-turf.png'];
for (const f of FILER) fs.copyFileSync(path.join(fra, f), path.join(til, f));

let html = fs.readFileSync(path.join(fra, 'index.html'), 'utf8');
const KROK = '/* SafeGolf-portalen: krok for Pace of play (lagt til av verktoy/hent-banekart.cjs) */\n'
  + 'window.SG_KART={THREE,scene,camera,controls,renderer,moveTo,overview,selectHole,maal3d,'
  + 'get world(){return world},get sel(){return sel},get vis(){return vis}};\n';
const slutt = html.lastIndexOf('}\n</script>');
if (slutt < 0 || html.indexOf("requestAnimationFrame(()=>{hentVaer.then(()=>setCourse(k0,n0))") < 0) {
  console.error('Fant ikke slutten av appens skript – har banekartet endret form?'); process.exit(1);
}
html = html.slice(0, slutt) + KROK + '}\n</script>\n<script src="pace.js"></script>' + html.slice(slutt + '}\n</script>'.length);
fs.writeFileSync(path.join(til, 'index.html'), html);
console.log('Banekartet er hentet til', path.relative(process.cwd(), til));
