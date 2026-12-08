# SafeGolf-portalen – demo av Pace of play

En klikkbar demo av en ny modul i SafeGolf-portalen: **Pace of play** for Nordvegen Golfklubb.

- 3D-banen er SafeGolf-appens eget banekart, vist i portalen.
- Spillerne vises som prikker, slik som i appen. Trykk på en prikk for å se gruppa og sende en beskjed.
- Portalen foreslår hvem som bør få beskjed om å øke tempoet, og hva beskjeden bør si.
- Køprognosen viser hvor og når det ventes kø i løpet av dagen.

Resten av portalen (menyen og «Alle kameraer») er et skall rundt modulen, laget etter dagens portal.

## Slik åpner du demoen

Demoen er rene filer uten byggesteg, men den må åpnes fra en nettjener. Åpnet rett fra filsystemet får ikke 3D-kartet lastet banen.

```bash
python3 -m http.server 8000
```

Åpne deretter <http://localhost:8000/>. GitHub Pages eller en annen statisk nettjener fungerer like godt.

## Hva er ekte, og hva er demodata?

| Del | Kilde |
|---|---|
| 3D-banen, hullene, par og lengder | SafeGolf-appen (`safegolf-app/public/banekart`) |
| Spillere, starttider, posisjoner | Simulert i `js/simulering.js` |
| Beskjeder | Sendes ingen steder, de bare loggføres i demoen |
| Køprognosen | Regnet ut fra den simulerte startlista, 60 gjennomkjøringer av dagen |

At en gruppe øker tempoet etter en beskjed, er en antakelse i simuleringen (10 % raskere fra neste hull).

## Filene

| Fil | Innhold |
|---|---|
| `index.html`, `css/portal.css`, `js/portal.js` | Portalskallet: meny, sider, «Alle kameraer» |
| `js/paceofplay.js` | Pace of play-siden: kart, forslag, beskjeder, køprognose |
| `js/simulering.js` | Spilledagen: startliste, tempo per gruppe, kø, prognose |
| `banekart/` | Appens 3D-banekart, kopiert hit, pluss `pace.js` som tegner prikkene |
| `verktoy/hent-banekart.cjs` | Henter banekartet fra appen på nytt |

## Oppdatere 3D-banen fra appen

```bash
node verktoy/hent-banekart.cjs /sti/til/app-safegolf
```

Skriptet kopierer banekartet fra appen og gjør to små tillegg i `banekart/index.html`: én linje som gir `pace.js` tilgang til kartet, og en `<script>`-tagg som laster `pace.js`. Appens egen kode endres ellers ikke.

## Fra demo til ekte modul

Det som må byttes ut for å gå fra demo til produksjon:

1. `SGSim.tilstand()` erstattes med ekte posisjoner fra appen (samme kilde som «Live på banen»).
2. `send()` i `js/paceofplay.js` kobles til appens varsler.
3. Køprognosen mates med klubbens faktiske startliste og målte spilletider per hull.
