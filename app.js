'use strict';

/* ---------- Karte aufbereiten ---------- */
const ARTIKEL = new Map();   // jede verkaufbare Sorte einzeln, in Kartenreihenfolge
const PRODUKTE = new Map();
const BEREICH = new Map();   // Produkt -> Getränke oder Essen
for (const r of KARTE) for (const g of r.gruppen) for (const p of g.produkte) {
  PRODUKTE.set(p.id, p); BEREICH.set(p.id, r.reiter);
  if (p.auswahl) {
    for (const a of p.auswahl) {
      const id = p.id + '-' + a.id;
      ARTIKEL.set(id, { id, produkt: p.id, name: a.name, kurz: a.kurz, preis: a.preis ?? p.preis });
    }
  } else {
    ARTIKEL.set(p.id, { id: p.id, produkt: p.id, name: p.name, kurz: p.name, preis: p.preis });
  }
}
const REIHENFOLGE = [...ARTIKEL.keys()];
const rang = id => { const i = REIHENFOLGE.indexOf(id); return i < 0 ? 999 : i; };
const sorten = pid => [...ARTIKEL.values()].filter(a => a.produkt === pid);
const bereichVon = artikel => BEREICH.get((ARTIKEL.get(artikel) || {}).produkt) || 'Sonstiges';
const ANZAHL_TISCHE = REIHEN.reduce((a, b) => a + b, 0);
// Reihen: Nummer -> Tische von vorne nach hinten
const REIHE = []; { let t = 1; for (const n of REIHEN) { REIHE.push(Array.from({ length: n }, () => t++)); } }
const reiheVon = t => REIHE.findIndex(r => r.includes(Number(t))) + 1;

/* ---------- Speicher ----------
   Jedes einzelne Stück ist ein eigener Eintrag, so können zwei Bedienungen gleichzeitig am selben Tisch arbeiten.
   S.basis: letzter bekannter gemeinsamer Stand
     t/<Tag>/p/<id>  offenes Stück {t Tisch, a Artikel, n Name, p Preis, no Notiz, al Allergie, g Handy, v Bedienung, ab bestellt}
     t/<Tag>/z/<id>  Zahlung {g, v, zeit, summe, tg Trinkgeld, posten: [Stücke]}, tg fehlt bei Zahlungen vor dem 28.12.2026
     t/<Tag>/aus/<Artikel>  ausverkauft
     s/<Tag>/<Handy>  Verkaufszahlen einer Bedienung {name, umsatz, stand, mengen}
     weg/<id>  Kopie von Gelöschtem {t: {Tag: ...}, s: {Tag: ...}}, wegliste/<id>  wer, wann, wie viel. Wird nie gelöscht.
   S.warte: eigene Änderungen, die noch nicht beim Server angekommen sind
   D: das, was die App anzeigt (basis mit warte obendrauf) */
const SCHLUESSEL = 'kbv-bedienung-v1';
const zufall = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join('');
const leer = () => ({ v: 2, nr: 1, name: '', geraet: zufall(), abend: null, team: '', basis: {}, warte: [], archiv: [], trink: {}, ansicht: 'reihen' });
const kopie = x => JSON.parse(JSON.stringify(x));

function laden() {
  let roh = null;
  try {
    roh = localStorage.getItem(SCHLUESSEL);
    if (!roh) return leer();
    const s = JSON.parse(roh);
    return s.v === 2 ? Object.assign(leer(), s) : umziehen(s);
  } catch (e) {
    // Beschädigte Daten nicht wegwerfen, sondern zur Seite legen
    try { if (roh) localStorage.setItem(SCHLUESSEL + '-defekt', roh); } catch (_) {}
    return leer();
  }
}
let speicherFehler = false;
function speichern() {
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(S)); speicherFehler = false; }
  catch (e) { speicherFehler = true; }
}

// Wert an einem Pfad wie "t/2026-12-26/p/abc" lesen und setzen, null löscht
const teile = pfad => pfad.split('/').filter(Boolean);
const hole = (o, pfad) => teile(pfad).reduce((x, k) => (x == null ? undefined : x[k]), o);
function setze(o, pfad, wert) {
  const k = teile(pfad), ende = k.pop();
  const weg = [];
  for (const s of k) {
    if (o[s] == null || typeof o[s] !== 'object') { if (wert == null) return; o[s] = {}; }
    weg.push([o, s]); o = o[s];
  }
  if (wert == null) {
    delete o[ende];
    for (const [v, s] of weg.reverse()) if (!Object.keys(v[s]).length) delete v[s]; else break;
  } else o[ende] = kopie(wert);
}

// Nach Mitternacht zählt noch zum Abend davor
const tagAus = ms => { const d = new Date(ms - 6 * 3600e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let idNr = 0;
const neueId = () => Date.now().toString(36) + (idNr = (idNr + 1) % 1296).toString(36).padStart(2, '0') + zufall(3);

// Daten der ersten Fassung (24. und 25.12.2026) übernehmen
function umziehen(alt) {
  const s = Object.assign(leer(), { name: alt.name || '', geraet: alt.geraet || zufall() });
  const zahlung = (z, name) => {
    const id = neueId();
    if (z.trinkgeld) s.trink[id] = z.trinkgeld;
    return [id, { g: s.geraet, v: name || 'Bedienung', zeit: z.zeit, summe: z.summe,
      posten: z.posten.flatMap(p => Array.from({ length: p.menge }, () => stueckAus({ t: z.tisch, a: p.artikel, n: p.name, p: p.preis, no: p.notiz, al: p.allergie, ab: true, g: s.geraet, v: name })).map(u => ({ id: neueId(), ...u }))) }];
  };
  const proTag = {};
  for (const a of alt.archiv || []) {
    const tag = tagAus(a.start), e = proTag[tag] || (proTag[tag] = { tag, name: a.name || s.name, zahlungen: {} });
    for (const z of a.zahlungen) { const [id, x] = zahlung(z, e.name); e.zahlungen[id] = x; }
  }
  if (alt.abend) {
    const tag = tagAus(alt.abend.start);
    s.abend = { start: alt.abend.start, tag };
    const da = proTag[tag]; delete proTag[tag];
    for (const [id, x] of [...Object.entries(da ? da.zahlungen : {}), ...(alt.zahlungen || []).map(z => zahlung(z, s.name))]) setze(s.basis, `t/${tag}/z/${id}`, x);
    for (const [t, liste] of Object.entries(alt.tische || {})) for (const z of liste) for (let i = 0; i < z.menge; i++) {
      setze(s.basis, `t/${tag}/p/${neueId()}`, stueckAus({ t: Number(t), a: z.artikel, n: z.name, p: z.preis, no: z.notiz, al: z.allergie, ab: z.abgegeben, g: s.geraet, v: s.name }));
    }
    for (const a of Object.keys(alt.aus || {})) setze(s.basis, `t/${tag}/aus/${a}`, true);
    const eigen = Object.values(hole(s.basis, `t/${tag}/z`) || {});
    if (eigen.length) setze(s.basis, `s/${tag}/${s.geraet}`, zahlenAus(eigen, s.name));
  }
  s.archiv = Object.values(proTag);
  for (const a of s.archiv) setze(s.basis, `s/${a.tag}/${s.geraet}`, zahlenAus(Object.values(a.zahlungen), a.name));
  for (const f of Object.values(alt.fremd || {})) setze(s.basis, `s/${tagAus(f.start)}/${f.geraet}`, { name: f.name, umsatz: f.umsatz, stand: f.stand, mengen: f.mengen });
  return s;
}
// Leere Felder weglassen, das spart Datenverkehr
function stueckAus({ t, a, n, p, no, al, ab, g, v }) {
  const u = { t, a, n, p, g, v: v || 'Bedienung' };
  if (no) u.no = no;
  if (al) u.al = true;
  if (ab) u.ab = true;
  return u;
}
function zahlenAus(zahlungen, name) {
  const mengen = {};
  let umsatz = 0;
  for (const z of zahlungen) { umsatz += z.summe; for (const u of Object.values(z.posten || {})) mengen[u.a] = (mengen[u.a] || 0) + 1; }
  return { name, umsatz, stand: Date.now(), mengen };
}

let S = laden();

/* Jede eigene Zahlung liegt zusätzlich hier, unabhängig vom Server. Verschwindet sie dort, meldet sich die App.
   Eigener Speicherplatz, weil sich hier nur beim Kassieren etwas ändert. {id: {tag, z, egal}} */
const SICHER_SCHLUESSEL = 'kbv-bedienung-sicher';
let SICHER = {};
function sicherLaden() {
  try { SICHER = JSON.parse(localStorage.getItem(SICHER_SCHLUESSEL)); } catch (_) { SICHER = null; }
  if (SICHER) return;
  // Erstes Mal: übernehmen, was auf dem Handy noch da ist
  SICHER = {};
  const da = { t: kopie(S.basis.t || {}) };
  for (const w of S.warte) for (const [k, v] of Object.entries(w.patch)) if (k.startsWith('t/')) setze(da, k, v);
  const nimm = (tag, id, z) => { if (z && z.posten && z.g === S.geraet) SICHER[id] = { tag, z: { ...z, tg: z.tg ?? (S.trink[id] || 0) } }; };
  for (const a of S.archiv) for (const [id, z] of Object.entries(a.zahlungen || {})) nimm(a.tag, id, z);
  for (const [tag, d] of Object.entries(da.t || {})) for (const [id, z] of Object.entries(d.z || {})) nimm(tag, id, z);
  sicherSpeichern();
}
function sicherSpeichern() { try { localStorage.setItem(SICHER_SCHLUESSEL, JSON.stringify(SICHER)); } catch (_) { speicherFehler = true; } }
function sicherMerken(patch) {
  let neu = false;
  for (const [k, v] of Object.entries(patch)) {
    const m = /^t\/([^/]+)\/z\/([^/]+)$/.exec(k);
    if (!m) continue;
    if (v && v.g === S.geraet) { SICHER[m[2]] = { tag: m[1], z: kopie(v) }; neu = true; } else if (!v && SICHER[m[2]]) { delete SICHER[m[2]]; neu = true; }
  }
  if (neu) sicherSpeichern();
}
sicherLaden();
speichern(); // damit die Kennung gleich beim ersten Öffnen feststeht

let D = {}, O = [];   // O: alle offenen Stücke des Abends
const abendDaten = () => (S.abend && hole(D, 't/' + S.abend.tag)) || {};
const zahlungen = () => Object.entries(abendDaten().z || {}).map(([id, z]) => ({ id, ...z, posten: Object.values(z.posten || {}) })).sort((a, b) => a.zeit - b.zeit);
const eigeneZahlungen = () => zahlungen().filter(z => z.g === S.geraet);
const ausverkauft = a => !!(abendDaten().aus || {})[a];
function neuBerechnen() {
  D = kopie(S.basis);
  for (const w of S.warte) for (const [k, v] of Object.entries(w.patch)) setze(D, k, v);
  // Was schon bezahlt ist, ist nie mehr offen, auch wenn ein anderes Handy es verspätet nochmal schickt
  const bezahlt = new Set(zahlungen().flatMap(z => z.posten.map(u => u.id)));
  O = Object.entries(abendDaten().p || {}).filter(([id, u]) => u && u.a && u.t && !bezahlt.has(id))
    .map(([id, u]) => ({ id, ...u })).sort((a, b) => (a.id < b.id ? -1 : 1));
}

let vorher = null;
// patch: { Pfad: neuer Wert oder null }. Alles in einem patch gilt zusammen oder gar nicht.
function aendern(patch, meldung) {
  if (!Object.keys(patch).length) return;
  const zurueck = Object.fromEntries(Object.keys(patch).map(k => [k, kopie(hole(D, k) ?? null)]));
  anwenden(patch);
  vorher = meldung ? zurueck : null;
  zeichnen();
  if (meldung) toast(meldung); else toastWeg();
}
function anwenden(patch) {
  sicherMerken(patch);
  if (S.team && SERVER) S.warte.push({ nr: S.nr++, patch: kopie(patch) });
  else for (const [k, v] of Object.entries(patch)) setze(S.basis, k, v);
  neuBerechnen(); speichern(); senden();
}
const pf = rest => `t/${S.abend.tag}/${rest}`;
// Nach jeder Zahlung die eigenen Verkaufszahlen für die Übersicht mitschreiben
function mitZahlen(patch) {
  const alle = kopie(abendDaten().z || {});
  for (const [k, v] of Object.entries(patch)) if (k.startsWith(pf('z/'))) { const id = teile(k).pop(); if (v) alle[id] = v; else delete alle[id]; }
  const eigen = Object.values(alle).filter(z => z.g === S.geraet);
  return { ...patch, [`s/${S.abend.tag}/${S.geraet}`]: eigen.length ? zahlenAus(eigen, S.name) : null };
}

/* ---------- Gemeinsamer Stand über das Internet ----------
   Änderungen gehen der Reihe nach zum Server, der schickt sie sofort an alle anderen Handys.
   Ohne Netz läuft alles weiter und wird nachgeschickt. */
const wurzel = () => `${SERVER}/abende/${S.team}`;
let sendet = false, sendePause = 0, sendeUhr = 0, codeFalsch = false;
async function senden() {
  clearTimeout(sendeUhr);
  if (sendet || !S.team || !SERVER || !S.warte.length) return;
  sendet = true;
  const w = S.warte[0];
  const abbruch = new AbortController(), uhr = setTimeout(() => abbruch.abort(), 10000);
  let ok = false;
  try {
    const r = await fetch(`${wurzel()}.json?print=silent`, { method: 'PATCH', body: JSON.stringify(w.patch), signal: abbruch.signal });
    ok = r.ok;
    if (r.ok) codeFalsch = false; else if (r.status === 401 || r.status === 403) codeFalsch = true;
  } catch (_) {}
  clearTimeout(uhr);
  sendet = false;
  if (ok) {
    sendePause = 0;
    if (S.warte[0] && S.warte[0].nr === w.nr) {
      S.warte.shift();
      for (const [k, v] of Object.entries(w.patch)) if (!k.startsWith('weg')) setze(S.basis, k, v);
      speichern();
    }
    if (S.warte.length) senden(); else netzZeigen();
  } else {
    sendePause = Math.min(sendePause ? sendePause * 2 : 1000, 15000);
    sendeUhr = setTimeout(senden, sendePause);
    netzZeigen();
  }
}

async function vomServer(pfad) {
  const r = await fetch(`${wurzel()}/${pfad}.json`, { signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
  if (!r.ok) throw new Error('Server ' + r.status);
  return r.json();
}
async function zumServer(patch) {
  const r = await fetch(`${wurzel()}.json?print=silent`, { method: 'PATCH', body: JSON.stringify(patch), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
  if (!r.ok) throw new Error('Server ' + r.status);
}

let stroeme = [], verbundenMit = '', letztesZeichen = 0, neuUhr = 0;
const wasHoeren = () => (S.team && SERVER ? ['s', ...(S.abend ? ['t/' + S.abend.tag] : [])] : []);
const verbunden = () => stroeme.length > 0 && stroeme.every(s => s.da);
function verbinden(neu = false) {
  const ziel = S.team + '|' + wasHoeren().join('|');
  if (!neu && ziel === verbundenMit) return;
  verbundenMit = ziel;
  clearTimeout(neuUhr);
  stroeme.forEach(s => s.es.close());
  letztesZeichen = Date.now();
  stroeme = wasHoeren().map(pfad => {
    const s = { es: new EventSource(`${wurzel()}/${pfad}.json`), da: false };
    const lebt = () => { letztesZeichen = Date.now(); };
    const neues = art => ev => {
      lebt();
      const { path, data } = JSON.parse(ev.data);
      if (art === 'put') setze(S.basis, pfad + path, data);
      else for (const [k, v] of Object.entries(data || {})) setze(S.basis, `${pfad}/${path}/${k}`, v);
      if (!s.da) { s.da = true; codeFalsch = false; if (S.warte.length) { sendePause = 0; senden(); } netzZeigen(); }
      vonAussen();
    };
    s.es.addEventListener('put', neues('put'));
    s.es.addEventListener('patch', neues('patch'));
    s.es.addEventListener('keep-alive', lebt);
    const aus = () => {
      s.da = false; netzZeigen();
      if (s.es.readyState === 2) { clearTimeout(neuUhr); neuUhr = setTimeout(() => { codePruefen(S.team).then(e => { codeFalsch = e === 'falsch'; netzZeigen(); }); verbinden(true); }, 5000); }
    };
    s.es.addEventListener('cancel', aus);
    s.es.onerror = aus;
    return s;
  });
  netzZeigen();
}
// Der Server meldet sich alle 30 Sekunden. Bleibt er still, ist die Verbindung tot (z. B. nach Handysperre).
function lebtNoch() { if (stroeme.length && document.visibilityState === 'visible' && Date.now() - letztesZeichen > 45000) verbinden(true); }
setInterval(lebtNoch, 10000);
window.addEventListener('online', () => { sendePause = 0; senden(); if (!verbunden()) verbinden(true); });
window.addEventListener('offline', () => { stroeme.forEach(s => { s.da = false; }); netzZeigen(); });

async function codePruefen(code) {
  try {
    const r = await fetch(`${SERVER}/abende/${code}/s.json?shallow=true`, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
    return r.ok ? 'gut' : r.status === 401 || r.status === 403 ? 'falsch' : 'netz';
  } catch (_) { return 'netz'; }
}
const codeAus = text => { const m = /team\/([A-Za-z0-9]{12})(?![A-Za-z0-9])/.exec(text), c = (m ? m[1] : text.replace(/[^A-Za-z0-9]/g, '')).toUpperCase(); return c.length === 12 ? c : null; };
const codeSchoen = c => c.match(/.{4}/g).join(' ');
const teamLink = () => location.href.split(/[?#]/)[0] + '#team/' + S.team;
// Was bisher nur auf diesem Handy war, kommt mit in den gemeinsamen Stand
function teamSetzen(code) {
  const mit = {};
  for (const [tag, d] of Object.entries(S.basis.t || {})) for (const [art, e] of Object.entries(d)) for (const [id, x] of Object.entries(e)) mit[`t/${tag}/${art}/${id}`] = x;
  for (const [tag, e] of Object.entries(S.basis.s || {})) for (const [g, x] of Object.entries(e)) mit[`s/${tag}/${g}`] = x;
  S.team = code; codeFalsch = false;
  if (Object.keys(mit).length) S.warte.push({ nr: S.nr++, patch: mit });
  neuBerechnen(); speichern(); verbinden(); senden();
}
async function teamBeitreten(text, danach) {
  const code = codeAus(text);
  if (!code) return 'Der Team-Code hat 12 Zeichen.';
  if (code !== S.team) {
    if (await codePruefen(code) === 'falsch') return 'Dieser Team-Code stimmt nicht.';
    teamSetzen(code);
  }
  danach();
  return '';
}

// Neues von den anderen: kurz sammeln und nie mitten in einem Fingertipp neu zeichnen, sonst geht der Tipp verloren
let druck = false, aussenUhr = 0;
function vonAussen() {
  if (aussenUhr) return;
  const los = () => {
    if (druck) { aussenUhr = setTimeout(los, 60); return; }
    aussenUhr = 0;
    neuBerechnen(); speichern(); zeichnen(); if (dlg.open && dlgLebt) neuZeichnen();
  };
  aussenUhr = setTimeout(los, 80);
}
let druckUhr = 0;
document.addEventListener('pointerdown', () => { druck = true; clearTimeout(druckUhr); druckUhr = setTimeout(() => { druck = false; }, 1500); }, true);
for (const e of ['pointerup', 'pointercancel']) document.addEventListener(e, () => { clearTimeout(druckUhr); druckUhr = setTimeout(() => { druck = false; }, 40); }, true);

let netzUhr = 0;
function netzZeigen() {
  const e = $('#netz'), zeig = text => { clearTimeout(netzUhr); netzUhr = 0; e.textContent = text; e.hidden = !text; document.documentElement.style.setProperty('--netz', e.offsetHeight + 'px'); };
  if (!S.team || !SERVER) return zeig('');
  if (codeFalsch) return zeig('Der Team-Code stimmt nicht mehr. Unter „Mein Abend“ neu eingeben.');
  const weg = () => !verbunden() || sendePause > 0;
  if (!weg()) return zeig('');
  // Kurze Aussetzer nicht melden. Läuft die Uhr schon, nicht neu stellen, sonst käme der Hinweis nie.
  if (!netzUhr && e.hidden) netzUhr = setTimeout(() => zeig(weg() ? 'Kein Netz. Einfach weiterschreiben, die anderen sehen es, sobald wieder Internet da ist.' : ''), 3000);
}

/* ---------- Helfer ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const euro = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
const eingabe = c => (c / 100).toFixed(2).replace('.', ',');
function cent(text) {
  const t = String(text).replace('€', '').trim();
  return /^\d{1,4}([.,]\d{0,2})?$/.test(t) ? Math.round(Number(t.replace(',', '.')) * 100) : null;
}
const datum = ms => new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const uhr = ms => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const summe = stuecke => stuecke.reduce((s, u) => s + u.p, 0);
const vonTisch = t => O.filter(u => u.t === t);
const tischeAus = stuecke => [...new Set(stuecke.map(u => u.t))].sort((a, b) => a - b);
const meins = u => u.g === S.geraet;
const tischText = t => 'Tisch ' + t.join(', ');

function platz(t) { return `Reihe ${reiheVon(t)}, Platz ${(t - 1) * PLAETZE_PRO_TISCH + 1} bis ${t * PLAETZE_PRO_TISCH}`; }

// Gleiche Stücke zu einer Zeile zusammenfassen
function gruppen(stuecke, felder = ['t', 'a', 'n', 'p', 'no', 'al', 'ab', 'g']) {
  const m = new Map();
  for (const u of stuecke) {
    const key = felder.map(f => u[f] ?? '').join('|');
    const g = m.get(key) || { ...u, key, ids: [], menge: 0, tische: new Set() };
    g.ids.push(u.id); g.menge++; g.tische.add(u.t); m.set(key, g);
  }
  return [...m.values()].sort((a, b) => rang(a.a) - rang(b.a));
}
const kurzliste = stuecke => gruppen(stuecke, ['a', 'n', 'no', 'al']).map(z => `${z.menge}× ${esc(z.n)}${z.al ? ' <span class="allergie">(ALLERGIE' + (z.no ? ': ' + esc(z.no) : '') + ')</span>' : z.no ? ` (${esc(z.no)})` : ''}`).join(', ');
const namen = stuecke => [...new Set(stuecke.map(u => u.v))].map(esc).join(' und ');

/* ---------- Bestellung ändern ---------- */
const dazu = (t, x, menge = 1) => Object.fromEntries(Array.from({ length: menge }, () => [pf('p/' + neueId()), stueckAus({ ...x, t, g: S.geraet, v: S.name })]));
const loeschen = ids => Object.fromEntries(ids.map(id => [pf('p/' + id), null]));
const meineNeuen = (t, passt) => vonTisch(t).filter(u => meins(u) && !u.ab && passt(u.a));
function einsWeniger(t, artikel) {
  const k = meineNeuen(t, a => a === artikel).reverse();
  const u = k.find(u => !u.no && !u.al) || k[0];
  return u ? loeschen([u.id]) : {};
}

/* ---------- Ansichten ---------- */
let tippen = '';        // Ziffern auf der Tischwahl
let tippHinweis = '';
let reiter = 0;
let gewaehlt = new Set(); // Kassieren: ausgewählte Stücke
let zeitraum = 'heute';
let wessen = 'ich';     // Ausschank: ich, alle oder Reihennummer
let abgehakt = new Set(); // Ausschank: ausgewählte Stücke, leer heißt alles

const weg_ = () => location.hash.replace(/^#/, '').split('/');
const geh = h => { location.hash = h; };

function zeichnen() {
  const [seite, nr, unter] = weg_();
  const t = Number(nr);
  let html;
  if (seite === 'alle') { sonstigesHolen(true); html = seiteAlle(); }
  else if (seite === 'reihen') { const tag = reihenTagJetzt(); if (!geholtVon(tag)) reihenHolen(tag); html = seiteReihen(); }
  else if (!S.abend) html = seiteStart();
  else if (seite === 't' && t >= 1 && t <= ANZAHL_TISCHE) html = unter === 'k' ? seiteKassieren([t], 't/' + t) : seiteTisch(t);
  else if (seite === 'r' && t >= 1 && t <= REIHE.length) html = unter === 'k' ? seiteKassieren(REIHE[t - 1], 'r/' + t, t) : seiteReihe(t);
  else if (seite === 'ausschank') html = seiteAusschank();
  else if (seite === 'abend') html = seiteAbend();
  else html = seiteTische();

  const a = document.activeElement;
  const merk = a && a.dataset && a.dataset.a ? `[data-a="${a.dataset.a}"]` + (a.dataset.v ? `[data-v="${CSS.escape(a.dataset.v)}"]` : '') : null;
  $('#app').innerHTML = (speicherFehler
    ? '<div class="zeile kasten-rot" style="margin:12px">Speichern klappt gerade nicht. Bitte auf dem Block weiterschreiben.</div>' : '') + html;
  if (!S.abend || ['tische', 'abend', ''].includes(seite)) { const m = $('#app main'); if (m) m.insertAdjacentHTML('afterbegin', fehltText()); }
  if (merk) { const e = $('#app').querySelector(merk); if (e) e.focus({ preventScroll: true }); }
  toastPlatz();
}

// Eigene Zahlungen, die auf dem Server fehlen, je Tag. Nur wenn sicher ist, was der Server hat.
function fehlend() {
  if (!S.team || !SERVER || S.warte.length || !verbunden()) return [];
  const m = new Map();
  for (const [id, e] of Object.entries(SICHER)) {
    if (e.egal || (S.abend && e.tag === S.abend.tag ? hole(D, `t/${e.tag}/z/${id}`) : hole(D, `s/${e.tag}/${S.geraet}`))) continue;
    m.set(e.tag, (m.get(e.tag) || 0) + e.z.summe);
  }
  return [...m].sort();
}
const fehltText = () => fehlend().map(([tag, betrag]) => `<div class="zeile kasten-rot fehltkasten"><span class="name"><b>Zahlungen vom ${tagName(tag)} fehlen beim Team: ${euro(betrag)}</b><br>Vielleicht hat jemand den Abend gelöscht. Auf diesem Handy sind sie noch da.</span>
  <div class="knoepfe"><button data-a="fehltEgal" data-v="${tag}">Nicht nötig</button><button class="haupt" data-a="fehltHoch" data-v="${tag}">Wieder hochladen</button></div></div>`).join('');

function nav(aktiv) {
  const neu = O.filter(u => meins(u) && !u.ab).length;
  const k = (h, text) => `<button data-a="geh" data-v="${h}" ${aktiv === h ? 'aria-current="page"' : ''}>${text}</button>`;
  return `<nav class="fuss nav">${k('tische', 'Tische')}${k('ausschank', 'Ausschank' + (neu ? ` <span class="marke">${neu}</span>` : ''))}${k('abend', 'Mein Abend')}</nav>`;
}
const kopf = (titel, rechts = '', zurueck = '', drunter = '') => `<header class="kopf"><div class="kopfzeile">
  ${zurueck ? `<button class="zurueck" data-a="geh" data-v="${zurueck}" aria-label="Zurück">‹</button>` : ''}
  ${zurueck ? '' : '<img class="logo" src="logo.png" alt="">'}<h1>${titel}</h1><div class="rechts">${rechts}</div></div>${drunter}</header>`;

function seiteStart() {
  return `<header class="start"><img src="logo.png" alt="Wappen Katholischer Burschenverein Großaitingen e.V.">
      <h1>Bedienung</h1><p class="leise">Burschentheater Großaitingen</p></header><main>
    <label class="feld" for="name">Dein Name</label>
    <input id="name" autocomplete="off" maxlength="30" value="${esc(S.name)}">
    ${SERVER && !S.team ? `<label class="feld" for="code">Team-Code</label>
      <input id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="200" placeholder="z. B. ABCD EFGH JKLM">
      <p class="leise" style="margin-top:6px">Damit sehen alle Handys dieselben Bestellungen.</p>` : ''}
    <p class="hinweis" id="starthinweis"></p>
    <div class="knoepfe"><button class="haupt" data-a="abendStarten">Abend starten</button></div>
    <button class="breit" style="margin-top:10px" data-a="geh" data-v="alle">Übersicht aller Bedienungen</button>
    <button class="breit" style="margin-top:8px" data-a="geh" data-v="reihen">Abrechnung nach Reihen</button>
    ${S.archiv.length ? '<p class="leise" style="margin-top:16px">Deine früheren Abende bleiben gespeichert.</p>' : ''}
  </main>`;
}

function seiteTische() {
  const alt = Date.now() - S.abend.start > 12 * 3600e3;
  const taste = z => `<button data-a="ziffer" data-v="${z}">${z}</button>`;
  const k = (v, text) => `<button data-a="ansicht" data-v="${v}" aria-pressed="${S.ansicht === v}">${text}</button>`;
  const tisch = t => {
    const u = vonTisch(t);
    return `<button class="${u.length ? 'belegt' : ''} ${u.some(x => !x.ab) ? 'neu' : ''}" data-a="geh" data-v="t/${t}" aria-label="Tisch ${t}${u.length ? ', offen ' + euro(summe(u)) : ''}"><b>${t}</b>${u.length ? `<span class="zahl">${Math.round(summe(u) / 100)} €</span>` : ''}</button>`;
  };
  const offen = tischeAus(O);
  return `${kopf('Tische', `<span class="leise">${esc(S.name)}</span>`, '', `<div class="reiter">${k('reihen', 'Reihen')}${k('nummer', 'Nummer eintippen')}</div>`)}<main>
    ${alt ? `<div class="zeile" style="margin-bottom:8px"><span class="name">Es läuft noch der Abend vom ${datum(S.abend.start)}.</span><button data-a="abendEnde">Neuer Abend</button></div>` : ''}
    ${S.ansicht === 'reihen' ? REIHE.map((r, i) => {
      const u = O.filter(x => r.includes(x.t));
      return `<section class="reihe"><button class="reihenkopf" data-a="geh" data-v="r/${i + 1}"><b>Reihe ${i + 1}</b><span class="zahl">${u.length ? euro(summe(u)) : ''} ›</span></button>
        <div class="tischreihe">${r.map(tisch).join('')}</div></section>`;
    }).join('') : `
    <div class="anzeige" aria-live="polite">${tippen || '<span class="leer">Tischnummer eintippen</span>'}</div>
    <div class="hinweis">${tippHinweis}</div>
    <div class="tasten">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(taste).join('')}
      <button data-a="ziffer" data-v="weg" aria-label="Letzte Ziffer löschen">⌫</button>${taste(0)}
      <button class="haupt" data-a="tischAuf" ${tippen ? '' : 'disabled'}>Öffnen</button></div>
    ${offen.length ? `<h2>Offene Tische</h2><div class="offen">${offen.map(t => `
      <button class="${vonTisch(t).some(u => !u.ab) ? 'neu' : ''}" data-a="geh" data-v="t/${t}"><b>${t}</b><span class="leise zahl">${euro(summe(vonTisch(t)))}</span></button>`).join('')}</div>` : ''}`}
  </main>${nav('tische')}`;
}

function seiteReihe(r) {
  const tische = REIHE[r - 1], u = O.filter(x => tische.includes(x.t)), kassiert = nachReihe(zahlungenVon(S.abend.tag)).find(x => x.nr === r);
  const block = t => {
    const x = vonTisch(t), neu = x.filter(y => !y.ab), alt = x.filter(y => y.ab);
    return `<button class="wahl" data-a="geh" data-v="t/${t}"><b class="tischnr">${t}</b><span class="name">${!x.length ? '<span class="leise">nichts offen</span>' :
      (neu.length ? `<span class="art">Neu</span> ${kurzliste(neu)} <span class="wer">${namen(neu)}</span>` : '') + (neu.length && alt.length ? '<br>' : '') +
      (alt.length ? `<span class="art bestellt">Bestellt</span> ${kurzliste(alt)} <span class="wer">${namen(alt)}</span>` : '')}</span>${x.length ? `<span class="zahl">${euro(summe(x))}</span>` : ''}</button>`;
  };
  return `${kopf('Reihe ' + r, `<b class="zahl">${euro(summe(u))}</b>`, 'tische', `<p class="leise">Tisch ${tische[0]} bis ${tische[tische.length - 1]}. Antippen zum Bestellen.</p>`)}
    <main><div class="liste">${tische.map(block).join('')}</div>
    ${kassiert ? `<button class="wahl" style="margin-top:14px" data-a="reiheZeigen" data-v="${S.abend.tag}/${r}"><span class="name">Heute schon kassiert<br><span class="leise">${kassiert.stueck} Stück</span></span><b class="zahl">${euro(kassiert.umsatz)} ›</b></button>` : ''}</main>
    <div class="fuss"><button data-a="geh" data-v="ausschank">Ausschank</button>
    <button class="haupt" data-a="geh" data-v="r/${r}/k" ${u.length ? '' : 'disabled'}>Kassieren</button></div>`;
}

// Lange Woerter auf den Kacheln an der richtigen Stelle trennen
const trennen = s => esc(s).replace(/(schmalz|brot|schorle|suppe|streifen|patzen)/g, '&shy;$1');
function kachel(t, p) {
  const s = sorten(p.id);
  const n = meineNeuen(t, a => s.some(x => x.id === a)).length;
  const aus = s.every(x => ausverkauft(x.id));
  const preise = [...new Set(s.map(x => x.preis))];
  const preis = (preise.length > 1 ? 'ab ' : '') + euro(Math.min(...preise));
  return `<div class="kachel ${n ? 'drin' : ''} ${aus ? 'aus' : ''}">
    <button data-a="${p.auswahl ? 'auswahl' : 'plus'}" data-v="${p.id}" ${aus ? 'disabled' : ''}><span>${trennen(p.name)}</span>
      <span class="preis zahl">${aus ? 'ausverkauft' : preis}</span></button>
    ${n ? `<span class="anzahl" aria-label="${n} neu">${n}×</span><button class="minus" data-a="${p.auswahl ? 'auswahl' : 'minus'}" data-v="${p.id}" aria-label="${esc(p.name)} weniger">−</button>` : ''}
  </div>`;
}

function seiteTisch(t) {
  const z = vonTisch(t), neu = z.filter(u => meins(u) && !u.ab).length;
  const reiterNamen = [...KARTE.map(r => r.reiter), 'Bestellt'];
  const tabs = `<div class="reiter">${reiterNamen.map((n, i) => `<button data-a="reiter" data-v="${i}" aria-pressed="${reiter === i}">${n}${i === KARTE.length && z.length ? ` <span class="zahl">(${z.length})</span>` : ''}</button>`).join('')}</div>`;
  let inhalt;
  if (reiter < KARTE.length) {
    const andere = z.filter(u => !meins(u));
    inhalt = (andere.length ? `<button class="wahl andere" data-a="reiter" data-v="${KARTE.length}"><span class="name"><b>${namen(andere)}</b> hat hier schon: ${kurzliste(andere)}</span></button>` : '') +
      KARTE[reiter].gruppen.map(g => `${g.titel ? `<h2>${esc(g.titel)}</h2>` : ''}<div class="raster">${g.produkte.map(p => kachel(t, p)).join('')}</div>`).join('') +
      `<button class="breit" style="margin-top:8px" data-a="sonstiges">Sonstiges mit eigenem Betrag</button>`;
  } else {
    const zeile = x => `<div class="zeile"><span class="name">${esc(x.n)}${notiz(x) || '<br>'}<span class="leise zahl">${euro(x.p * x.menge)}</span>${meins(x) ? '' : ` <span class="wer">${esc(x.v)}</span>`}</span>
      ${x.ab ? '' : `<button data-a="notiz" data-v="${esc(x.key)}">Notiz</button>`}
      <button class="rund" data-a="zeileMinus" data-v="${esc(x.key)}" aria-label="weniger">−</button><span class="menge zahl">${x.menge}</span>
      ${x.ab ? '' : `<button class="rund" data-a="zeilePlus" data-v="${esc(x.key)}" aria-label="mehr">+</button>`}</div>`;
    const g = gruppen(z), a = g.filter(x => !x.ab), b = g.filter(x => x.ab);
    const bezahlt = zahlungen().filter(x => x.posten.some(u => u.t === t)).reverse();
    inhalt = (!z.length ? '<p class="leise">Hier ist nichts offen.</p>' : '') +
      (a.length ? `<h2>Neu, noch nicht am Ausschank bestellt</h2><div class="liste">${a.map(zeile).join('')}</div>` : '') +
      (b.length ? `<h2>Bestellt, noch nicht kassiert</h2><div class="liste">${b.map(zeile).join('')}</div>` : '') +
      (bezahlt.length ? `<h2>Schon bezahlt</h2><div class="liste">${bezahlt.map(x => { const u = x.posten.filter(u => u.t === t);
        return `<div class="zeile"><span class="name">${kurzliste(u)}<br><span class="leise">${uhr(x.zeit)} Uhr bei ${esc(x.v)}</span></span><span class="zahl leise">${euro(summe(u))}</span></div>`; }).join('')}</div>` : '') +
      (z.length ? `<button class="breit gefahr" style="margin-top:20px" data-a="leeren">Tisch leeren</button>` : '');
  }
  return `${kopf('Tisch ' + t, `<b class="zahl">${euro(summe(z))}</b>`, S.ansicht === 'reihen' && vonReihe ? 'r/' + reiheVon(t) : 'tische', `<p class="leise">${platz(t)}</p>${tabs}`)}
    <main>${inhalt}</main>
    <div class="fuss"><button data-a="geh" data-v="ausschank" ${neu ? '' : 'disabled'}>Ausschank${neu ? ` <span class="marke">${neu}</span>` : ''}</button>
    <button class="haupt" data-a="geh" data-v="t/${t}/k" ${z.length ? '' : 'disabled'}>Kassieren</button></div>`;
}
const notiz = z => z.no || z.al ? `<span class="notiz ${z.al ? 'allergie' : ''}">${z.al ? 'ALLERGIE' + (z.no ? ': ' : '') : ''}${esc(z.no || '')}</span>` : '';

/* Alles Neue über alle Tische zusammengezählt, zum Vorlesen am Ausschank */
const passtWessen = u => wessen === 'alle' || (wessen === 'ich' ? meins(u) : reiheVon(u.t) === Number(wessen));
const ausschankGruppen = stuecke => gruppen(stuecke, ['al', 'a', 'n', 'no']);
const blockVon = z => (z.al ? 'Allergie' : bereichVon(z.a));
const ausschankNeu = () => O.filter(u => !u.ab && passtWessen(u));
function seiteAusschank() {
  const neuAlle = O.filter(u => !u.ab);
  const reihen = [...new Set(neuAlle.map(u => reiheVon(u.t)))].sort((a, b) => a - b);
  if (wessen !== 'ich' && wessen !== 'alle' && !reihen.includes(Number(wessen))) reihen.push(Number(wessen));
  const chip = (v, text, n) => `<button data-a="wessen" data-v="${v}" aria-pressed="${wessen === String(v)}">${text}${n ? ` <span class="zahl">(${n})</span>` : ''}</button>`;
  const wahl = O.some(u => !meins(u)) || wessen !== 'ich' ? `<div class="chips" style="margin-bottom:12px">${chip('ich', 'Von mir', neuAlle.filter(meins).length)}${reihen.map(r => chip(r, 'Reihe ' + r, neuAlle.filter(u => reiheVon(u.t) === r).length)).join('')}${chip('alle', 'Alle', neuAlle.length)}</div>` : '';
  const neu = neuAlle.filter(passtWessen), unterwegs = O.filter(u => u.ab && passtWessen(u));
  const wahl2 = neu.filter(u => abgehakt.has(u.id));
  const zeile = z => {
    const n = z.ids.filter(id => abgehakt.has(id)).length;
    return `<div class="wahlzeile"><button class="wahl ${n ? 'an' : ''} ${z.al ? 'kasten-rot' : ''}" data-a="abhaken" data-v="${esc(z.key)}" aria-pressed="${n === z.menge}">
      <span class="menge zahl">${z.menge}</span><span class="name">${esc(z.n)}${notiz(z)}${z.al ? `<span class="leise">${tischText([...z.tische])}</span>` : ''}</span>
      ${n ? `<span class="haken zahl">${n < z.menge ? `${n} von ${z.menge}` : '✓'}</span>` : ''}</button>
      ${n && z.menge > 1 ? `<button class="rund" data-a="abhakenMinus" data-v="${esc(z.key)}" aria-label="eins weniger">−</button>` : ''}</div>`;
  };
  // Allergien zuerst, dann Getränke und Essen getrennt, weil die Getränke früher fertig sind
  const alle = ausschankGruppen(neu);
  const bloecke = ['Allergie', ...KARTE.map(r => r.reiter), 'Sonstiges'].map(b => [b, alle.filter(z => blockVon(z) === b)]).filter(([, z]) => z.length);
  const proTisch = (liste, ziel) => tischeAus(liste).map(t => { const u = liste.filter(x => x.t === t); return `
    <button class="wahl" data-a="geh" data-v="t/${t}${ziel}"><b style="min-width:70px;white-space:nowrap">Tisch ${t}</b><span>${kurzliste(u)}${u.every(meins) ? '' : ` <span class="wer">${namen(u)}</span>`}</span></button>`; }).join('');
  return `${kopf('Ausschank', neu.length ? `<b class="zahl">${neu.length} Stück</b>` : '')}<main>${wahl}
    ${alle.length ? `<p class="leise">Antippen, was du einzeln abhaken willst, oder unten alles auf einmal.</p>
      ${bloecke.map(([b, z]) => `<div class="tischkopf"><h2>${b}</h2>${bloecke.length > 1 ? `<button data-a="abhakenBlock" data-v="${b}">Alles hier</button>` : ''}</div><div class="liste vorlesen">${z.map(zeile).join('')}</div>`).join('')}
      <h2>Wohin es kommt</h2><div class="liste">${proTisch(neu, '')}</div>`
    : '<p class="leise">Nichts Neues zum Bestellen.</p>'}
    ${unterwegs.length ? `<h2>Zum Bringen und Kassieren</h2><div class="liste">${proTisch(unterwegs, '/k')}</div>` : ''}
  </main><div class="unten">${alle.length ? `<button class="haupt" data-a="bestellt">${wahl2.length && wahl2.length < neu.length ? `${wahl2.length} Stück bestellt` : 'Alles bestellt'}</button>` : ''}${nav('ausschank')}</div>`;
}

const auswahl = () => O.filter(u => gewaehlt.has(u.id));
const zahlGruppen = stuecke => gruppen(stuecke, ['t', 'a', 'n', 'p', 'no', 'al', 'ab']);
function seiteKassieren(tische, zurueck, reihe = 0) {
  const titel = reihe ? 'Reihe ' + reihe : 'Tisch ' + tische[0];
  const z = O.filter(u => tische.includes(u.t));
  if (!z.length) return `${kopf(titel, '', zurueck)}<main><p class="leise">Hier ist nichts offen.</p></main>`;
  const wahl = auswahl();
  const zeile = x => {
    const n = x.ids.filter(id => gewaehlt.has(id)).length;
    return `<div class="wahlzeile"><button class="wahl ${n ? 'an' : ''}" data-a="waehlen" data-v="${esc(x.key)}">
      <b class="zahl" style="min-width:58px">${x.menge > 1 ? `${n} von ${x.menge}` : n ? '✓' : '1×'}</b>
      <span class="name" style="flex:1">${esc(x.n)}${notiz(x)}${reihe && !x.ab ? '<span class="leise">noch nicht am Ausschank bestellt</span>' : ''}</span><span class="zahl leise">${euro(x.p)}</span></button>
      ${x.menge > 1 && n ? `<button class="rund" data-a="abwaehlen" data-v="${esc(x.key)}" aria-label="eins weniger">−</button>` : ''}</div>`;
  };
  const a = z.filter(x => x.ab), b = z.filter(x => !x.ab);
  const inhalt = reihe ? tischeAus(z).map(t => { const u = z.filter(x => x.t === t); return `<div class="tischkopf"><h2>Tisch ${t}</h2><button data-a="alles" data-v="${t}">Ganzer Tisch</button></div><div class="liste">${zahlGruppen(u).map(zeile).join('')}</div>`; }).join('')
    : `<button class="breit" data-a="alles" data-v="${tische[0]}" style="margin-bottom:12px">${a.length && b.length ? 'Alles Bestellte auswählen' : 'Alles auswählen'}</button>
      ${a.length ? `<div class="liste">${zahlGruppen(a).map(zeile).join('')}</div>` : ''}
      ${b.length ? `<h2>Noch nicht am Ausschank bestellt</h2><div class="liste">${zahlGruppen(b).map(zeile).join('')}</div>` : ''}
      ${O.some(u => u.t !== tische[0] && reiheVon(u.t) === reiheVon(tische[0])) ? `<button class="breit" style="margin-top:20px" data-a="zurReihe" data-v="${reiheVon(tische[0])}">Gruppe sitzt an mehreren Tischen</button>` : ''}`;
  return `${kopf(titel, `<span class="leise">offen</span> <b class="zahl">${euro(summe(z))}</b>`, zurueck)}<main>
    <p class="leise" style="margin-bottom:8px">Antippen, was ${reihe ? 'zusammen gezahlt wird, auch über mehrere Tische' : 'dieser Gast zahlt'}.</p>
    ${inhalt}
  </main><div class="fuss"><button class="haupt" data-a="zahlen" ${wahl.length ? '' : 'disabled'}>${wahl.length ? `<span class="zahl">${euro(summe(wahl))}</span> kassieren` : 'Nichts ausgewählt'}</button></div>`;
}

/* ---------- Statistik ---------- */
// Sonstiges zählt nach dem eingetippten Namen. „Bmi“ und „BMI“ sind dasselbe, gezeigt wird die Schreibweise mit mehr Großbuchstaben.
const SONST = new Map(); // Kennung -> Name
const AUCH = new Map([...PRODUKTE.values()].filter(p => !p.auswahl).flatMap(p => [p.name, ...(p.auch || [])].map(n => [n.toLowerCase(), p.id]))); // eingetippt, gibt es aber als Taste
function sonstId(name) {
  const n = String(name || 'Sonstiges').trim().replace(/\s+/g, ' '), id = 'sonstiges:' + n.toLowerCase(), gross = x => (x.match(/\p{Lu}/gu) || []).length;
  if (AUCH.has(n.toLowerCase())) return AUCH.get(n.toLowerCase());
  if (!SONST.has(id) || gross(n) > gross(SONST.get(id))) SONST.set(id, n);
  return id;
}
const artikelName = (id, sonst) => SONST.get(id) || (id === 'sonstiges' ? 'Sonstiges' : (ARTIKEL.get(id) || { name: sonst }).name);
// Trinkgeld einer Zahlung. undefined: mit der alten Fassung auf einem anderen Handy kassiert, dann weiß es nur dieses
const trinkVon = z => z.tg ?? (z.g === S.geraet ? S.trink[z.id] || 0 : undefined);
function auswerten(liste0) {
  const arten = new Map();
  let umsatz = 0, trinkgeld = 0, stueck = 0;
  for (const z of liste0) {
    umsatz += z.summe; trinkgeld += trinkVon(z) || 0;
    for (const u of Object.values(z.posten || {})) {
      const id = u.a === 'sonstiges' ? sonstId(u.n) : u.a, e = arten.get(id) || { artikel: id, menge: 0, betrag: 0 };
      e.name = artikelName(id, u.n); stueck++; e.menge++; e.betrag += u.p; arten.set(id, e);
    }
  }
  const liste = [...arten.values()].sort((a, b) => rang(a.artikel) - rang(b.artikel));
  return { umsatz, trinkgeld, stueck, liste };
}
// Sorten zu Produkten zusammenfassen: Weizen 5 (hell 3, dunkel 2)
const PLATZ = new Map([...PRODUKTE.keys()].map((p, i) => [p, i]));
function nachProdukt(liste) {
  const m = new Map();
  for (const e of liste) {
    const a = ARTIKEL.get(e.artikel), id = a ? a.produkt : e.artikel;
    const p = m.get(id) || { id, name: a ? PRODUKTE.get(id).name : e.name, menge: 0, betrag: 0, sorten: [] };
    p.menge += e.menge; p.betrag += e.betrag || 0;
    if (a && PRODUKTE.get(id).auswahl) p.sorten.push({ kurz: a.kurz, menge: e.menge, betrag: e.betrag || 0, rang: rang(e.artikel) });
    m.set(id, p);
  }
  for (const p of m.values()) p.sorten.sort((a, b) => a.rang - b.rang);
  return [...m.values()].sort((a, b) => (PLATZ.get(a.id) ?? 999) - (PLATZ.get(b.id) ?? 999) || a.name.localeCompare(b.name, 'de'));
}
const tabelleVerkauft = (liste, betrag = true) => `<table><thead><tr class="leise"><th>Was</th><th>Stück</th>${betrag ? '<th>Betrag</th>' : ''}</tr></thead><tbody>${nachProdukt(liste).map(p => {
  const zeile = (name, e, k) => `<tr class="${k}"><td>${esc(name)}</td><td class="zahl">${k.includes('unter') ? e.menge : `<b>${e.menge}</b>`}</td>${betrag ? `<td class="zahl">${euro(e.betrag)}</td>` : ''}</tr>`;
  return zeile(p.name, p, p.sorten.length ? 'gruppe' : '') + p.sorten.map((s, i) => zeile(s.kurz, s, 'unter' + (i === p.sorten.length - 1 ? ' letzte' : ''))).join('');
}).join('')}</tbody></table>`;
const eigeneAbende = () => [...S.archiv.map(a => ({ ...a, zahlungen: Object.entries(a.zahlungen).map(([id, z]) => ({ id, ...z })) })),
  ...(S.abend ? [{ tag: S.abend.tag, name: S.name, zahlungen: eigeneZahlungen() }] : [])].sort((a, b) => (a.tag < b.tag ? -1 : 1));
function seiteAbend() {
  const heute = zeitraum === 'heute';
  const abende = eigeneAbende(), eigene = eigeneZahlungen();
  const w = auswerten(heute ? eigene : abende.flatMap(a => a.zahlungen));
  const offen = tischeAus(O.filter(meins));
  const aus = Object.keys(abendDaten().aus || {}).length;
  const tabs = `<div class="reiter"><button data-a="zeitraum" data-v="heute" aria-pressed="${heute}">Dieser Abend</button><button data-a="zeitraum" data-v="alle" aria-pressed="${!heute}">Alle Abende</button></div>`;
  return `${kopf(esc(S.name), `<span class="leise">${heute ? datum(S.abend.start) : abende.length + (abende.length === 1 ? ' Abend' : ' Abende')}</span>`, '', tabs)}<main>
    <div class="werte">
      <div class="gross"><span class="leise">Umsatz für den Kassierer</span><b class="zahl">${euro(w.umsatz)}</b>
        ${heute && offen.length ? `<span class="notiz">Von dir noch offen: ${tischText(offen)}</span>` : ''}</div>
      <div><span class="leise">Trinkgeld</span><b class="zahl">${euro(w.trinkgeld)}</b></div>
      <div><span class="leise">Verkaufte Stück</span><b class="zahl">${w.stueck}</b></div>
    </div>
    <button class="breit" style="margin-top:10px" data-a="geh" data-v="alle">Übersicht aller Bedienungen</button>
    <button class="breit" style="margin-top:8px" data-a="geh" data-v="reihen">Abrechnung nach Reihen</button>
    <h2>Verkauft</h2>
    ${w.liste.length ? tabelleVerkauft(w.liste) : '<p class="leise">Noch nichts kassiert.</p>'}
    ${heute ? `${eigene.length ? `<h2>Letzte Zahlungen</h2><div class="liste">${eigene.slice(-5).reverse().map(z =>
      `<div class="zeile"><span class="name">${tischText(tischeAus(z.posten))}, ${uhr(z.zeit)} Uhr<br><span class="zahl">${euro(z.summe)}</span></span><button data-a="storno" data-v="${z.id}">Zurücknehmen</button></div>`).join('')}</div>` : ''}
      <h2>Einstellungen</h2><div class="liste">
        ${SERVER ? `<button data-a="team">${S.team ? 'Team-Code zeigen' : 'Mit dem Team verbinden'}</button>` : ''}
        <button data-a="ausverkauft">Ausverkauft markieren${aus ? ` (${aus})` : ''}</button>
        <button data-a="abendEnde">Abend beenden</button>
        ${S.team ? '<button class="gefahr" data-a="testLoeschen">Diesen Abend bei allen löschen</button>' : ''}
        <button class="gefahr" data-a="allesLoeschen">${S.team ? 'Dieses Handy zurücksetzen' : 'Alle Daten löschen'}</button></div>`
    : `<h2>Abende</h2><table><thead><tr class="leise"><th>Tag</th><th>Stück</th><th>Umsatz</th></tr></thead><tbody>${abende.slice().reverse().map(a => {
        const e = auswerten(a.zahlungen); return `<tr><td>${tagName(a.tag)}</td><td class="zahl">${e.stueck}</td><td class="zahl">${euro(e.umsatz)}</td></tr>`; }).join('')}</tbody></table>`}
  </main>${nav('abend')}`;
}

/* ---------- Übersicht aller Bedienungen ---------- */
const alleAbende = () => Object.entries(D.s || {}).flatMap(([tag, e]) => Object.entries(e).filter(([, x]) => x && x.mengen).map(([geraet, x]) => ({ tag, geraet, ...x, name: String(x.name || 'Bedienung') })));
const personId = e => e.name.trim().toLowerCase();
const tagName = t => new Date(t + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const alsListe = mengen => Object.entries(mengen).map(([artikel, menge]) => ({ artikel, menge,
  name: artikelName(artikel, 'Nicht mehr auf der Karte') }));

// In den Verkaufszahlen steht nur, wie viel Sonstiges es war. Was genau, steht in den Zahlungen.
function mengenGenau(e) {
  const { sonstiges: rest = 0, ...m } = e.mengen;
  let offen = rest;
  if (rest) for (const z of zahlungenVon(e.tag)) if (z.g === e.geraet) for (const u of z.posten) if (u.a === 'sonstiges' && offen > 0) { const id = sonstId(u.n); m[id] = (m[id] || 0) + 1; offen--; }
  if (offen) m.sonstiges = offen; // Zahlungen noch nicht geladen
  return m;
}
const sonstigesHolen = nurNeu => { for (const tag of new Set(alleAbende().filter(e => e.mengen.sonstiges).map(e => e.tag))) if (!nurNeu || !geholtVon(tag)) reihenHolen(tag); };

function personen(abende) {
  const m = new Map();
  for (const e of abende) {
    const id = personId(e);
    const p = m.get(id) || { id, name: e.name, umsatz: 0, stueck: 0, mengen: {}, abende: [] };
    p.umsatz += e.umsatz; p.abende.push(e);
    for (const [a, n] of Object.entries(mengenGenau(e))) { p.mengen[a] = (p.mengen[a] || 0) + n; p.stueck += n; }
    m.set(id, p);
  }
  return [...m.values()].sort((a, b) => b.stueck - a.stueck || a.name.localeCompare(b.name, 'de'));
}
// Je Produkt: wer hat wie viel, die Besten zuerst
function rangliste(leute) {
  const m = new Map();
  for (const p of leute) for (const e of nachProdukt(alsListe(p.mengen))) {
    const r = m.get(e.id) || { id: e.id, name: e.name, menge: 0, leute: [] };
    r.menge += e.menge; r.leute.push({ name: p.name, menge: e.menge, sorten: e.sorten }); m.set(e.id, r);
  }
  for (const r of m.values()) r.leute.sort((a, b) => b.menge - a.menge || a.name.localeCompare(b.name, 'de'));
  return [...m.values()].sort((a, b) => (PLATZ.get(a.id) ?? 999) - (PLATZ.get(b.id) ?? 999) || a.name.localeCompare(b.name, 'de'));
}
const KRONE = '<svg class="krone" viewBox="0 0 24 18" aria-hidden="true"><path d="M2 17 0 4l6 5 6-9 6 9 6-5-2 13z"/></svg>';
const beste = r => r.leute.filter(l => l.menge === r.leute[0].menge);

let tagWahl = 'alle';
const gefiltert = () => alleAbende().filter(e => tagWahl === 'alle' || e.tag === tagWahl);
const tageVon = p => new Set(p.abende.map(e => e.tag)).size;
function seiteAlle() {
  const tage = [...new Set(alleAbende().map(e => e.tag))].sort();
  if (!tage.includes(tagWahl)) tagWahl = 'alle';
  const leute = personen(gefiltert());
  const knopf = (v, text) => `<button data-a="tag" data-v="${v}" aria-pressed="${tagWahl === v}">${text}</button>`;
  return `${kopf('Alle Bedienungen', '', S.abend ? 'abend' : 'tische', reiterAlle('alle'))}<main>
    ${tage.length > 1 ? `<div class="chips" style="margin-bottom:12px">${knopf('alle', 'Alle Abende')}${tage.map(t => knopf(t, tagName(t))).join('')}</div>` : ''}
    ${leute.length ? `<div class="werte">
      <div><span class="leise">Umsatz</span><b class="zahl">${euro(leute.reduce((s, p) => s + p.umsatz, 0))}</b></div>
      <div><span class="leise">Verkaufte Stück</span><b class="zahl">${leute.reduce((s, p) => s + p.stueck, 0)}</b></div></div>
    <h2>Bedienungen</h2><div class="liste">${leute.map(p => `<button class="wahl" data-a="person" data-v="${esc(p.id)}"><span class="name"><b>${esc(p.name)}</b><br>
      <span class="leise">${tageVon(p)} ${tageVon(p) === 1 ? 'Abend' : 'Abende'}</span></span>
      <span class="rechtsb zahl"><b>${p.stueck} Stück</b><br><span class="leise">${euro(p.umsatz)}</span></span></button>`).join('')}</div>
    <h2>Wer hat am meisten verkauft?</h2><div class="liste">${rangliste(leute).map(r => `<button class="wahl" data-a="rang" data-v="${esc(r.id)}"><span class="name"><b>${esc(r.name)}</b><br>
      <span class="leise zahl">${r.menge} insgesamt</span></span>
      <span class="rechtsb">${KRONE}${beste(r).map(l => esc(l.name)).join(', ')} <b class="zahl">${r.leute[0].menge}</b></span></button>`).join('')}</div>`
    : '<p>Noch keine Zahlen da.</p>'}
    ${SERVER && S.team ? '<button class="breit" style="margin-top:20px" data-a="wegListe">Gelöschtes zurückholen</button>' : ''}
    ${SERVER && !S.team ? '<p class="leise" style="margin-top:16px">Ohne Team-Code siehst du hier nur dich selbst.</p>' : ''}
  </main>`;
}
/* ---------- Abrechnung nach Reihen ----------
   Der laufende Abend kommt live. Frühere Abende werden beim Öffnen der Seite geholt, nicht bei jeder Änderung, das spart Datenverkehr. */
let reihenTag = '';
const geholt = {}; // Tag -> {team, z, merkmal, laedt, fehler}
const geholtVon = tag => (geholt[tag] && geholt[tag].team === S.team ? geholt[tag] : undefined);
const merkmal = tag => Object.entries(hole(D, 's/' + tag) || {}).map(([g, x]) => g + x.stand).sort().join();
function zahlungenVon(tag) {
  let z;
  if (S.abend && S.abend.tag === tag) z = abendDaten().z;
  else if (!S.team || !SERVER) z = (S.archiv.find(a => a.tag === tag) || {}).zahlungen;
  else {
    const o = { z: kopie((geholtVon(tag) || {}).z || {}) }; // was noch auf Internet wartet, zählt schon mit
    for (const w of S.warte) for (const [k, v] of Object.entries(w.patch)) if (k.startsWith(`t/${tag}/z/`)) setze(o, k.slice(`t/${tag}/`.length), v);
    z = o.z;
  }
  // Wer aus der Übersicht entfernt wurde, zählt auch hier nicht
  const da = hole(D, 's/' + tag) || {};
  return Object.entries(z || {}).filter(([, x]) => x && x.posten && da[x.g]).map(([id, x]) => ({ id, ...x, posten: Object.values(x.posten) }));
}
async function reihenHolen(tag, neu = false) {
  if (!tag || !S.team || !SERVER || (S.abend && S.abend.tag === tag)) return;
  const alt = geholtVon(tag);
  if (alt && (alt.laedt || (!neu && alt.merkmal === merkmal(tag)))) return;
  const e = geholt[tag] = { team: S.team, z: alt && alt.z, merkmal: alt && alt.merkmal, laedt: true }, m = merkmal(tag);
  try {
    const r = await fetch(`${wurzel()}/t/${tag}/z.json`, { signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
    if (!r.ok) throw 0;
    e.z = (await r.json()) || {}; e.merkmal = m;
  } catch (_) { e.fehler = true; }
  e.laedt = false;
  if (['reihen', 'alle'].includes(weg_()[0])) vonAussen();
}
// Jedes Stück zählt bei der Reihe seines Tisches, das Trinkgeld bei der Reihe, in der kassiert wurde
function nachReihe(liste) {
  return REIHE.map((_, i) => ({ nr: i + 1, ...auswerten(liste.filter(z => reiheVon(z.posten[0].t) === i + 1)) })).filter(r => r.stueck);
}
const dreiZahlen = e => `<dl class="drei"><div><dt>Bruttoumsatz</dt><dd class="zahl">${euro(e.umsatz + e.trinkgeld)}</dd></div>
  <div><dt>Umsatz ohne Trinkgeld</dt><dd class="zahl">${euro(e.umsatz)}</dd></div><div><dt>Nur Trinkgeld</dt><dd class="zahl">${euro(e.trinkgeld)}</dd></div></dl>`;
const tageMitZahlen = () => [...new Set(alleAbende().map(e => e.tag))].sort();
const reiterAlle = seite => `<div class="reiter"><button data-a="geh" data-v="alle" aria-pressed="${seite === 'alle'}">Bedienungen</button><button data-a="geh" data-v="reihen" aria-pressed="${seite === 'reihen'}">Reihen</button></div>`;
const reihenTagJetzt = () => { const t = tageMitZahlen(); return t.includes(reihenTag) ? reihenTag : t[t.length - 1] || ''; };
function seiteReihen() {
  const tage = tageMitZahlen(), tag = reihenTagJetzt();
  const seite = inhalt => `${kopf('Nach Reihen', '', S.abend ? 'abend' : 'tische', reiterAlle('reihen'))}<main>
    ${tage.length > 1 ? `<div class="chips" style="margin-bottom:12px">${tage.slice().reverse().map(t => `<button data-a="reihenTag" data-v="${t}" aria-pressed="${tag === t}">${tagName(t)}</button>`).join('')}</div>` : tag ? `<p class="leise" style="margin-bottom:8px">${tagName(tag)}</p>` : ''}${inhalt}</main>`;
  if (!tag) return seite('<p>Noch nichts kassiert.</p>');
  const live = !S.team || !SERVER || (S.abend && S.abend.tag === tag), g = live ? {} : geholtVon(tag) || { laedt: true };
  const nochmal = text => `<div class="zeile" style="margin-bottom:12px"><span class="name">${text}</span><button data-a="reihenNeu">Aktualisieren</button></div>`;
  if (!live && !g.z) return seite(g.laedt ? '<p class="leise">Wird geladen …</p>' : nochmal('Dafür braucht es kurz Internet.'));
  const liste = zahlungenVon(tag), alt = !live && g.merkmal !== merkmal(tag), alles = auswerten(liste), reihen = nachReihe(liste);
  const ohne = liste.filter(z => trinkVon(z) === undefined).length;
  // Gegenprobe mit der Übersicht der Bedienungen, damit der Kassierer sich auf die Summe verlassen kann
  const anders = alt ? [] : Object.entries(hole(D, 's/' + tag) || {}).map(([geraet, e]) => [e.name, e.umsatz - liste.filter(z => z.g === geraet).reduce((s, z) => s + z.summe, 0)]).filter(([, d]) => d);
  return seite(`${alt ? nochmal(g.laedt ? 'Wird aktualisiert …' : g.fehler ? 'Kein Internet, das ist ein älterer Stand.' : 'Inzwischen hat sich etwas geändert.') : ''}
    ${anders.map(([name, d]) => `<div class="zeile kasten-rot" style="margin-bottom:12px"><span class="name">Bei ${esc(name)} ${d > 0 ? 'fehlen in den Reihen' : 'stehen in den Reihen zu viel'}: ${euro(Math.abs(d))}</span></div>`).join('')}
    <h2 style="margin-top:0">Ganzer Abend, ${alles.stueck} Stück</h2><div class="zeile">${dreiZahlen(alles)}</div>
    ${ohne ? `<p class="notiz" style="margin-top:8px">Bei ${ohne} ${ohne === 1 ? 'Zahlung' : 'Zahlungen'} fehlt das Trinkgeld, da lief noch die alte App.</p>` : ''}
    <h2>Reihen, antippen für alle Produkte</h2><div class="liste">${reihen.map(r => `<button class="wahl reihenkarte" data-a="reiheZeigen" data-v="${tag}/${r.nr}">
      <span class="oben"><b>Reihe ${r.nr}</b><span class="zahl">${r.stueck} Stück ›</span></span>${dreiZahlen(r)}</button>`).join('')}</div>`);
}
function fensterReihe(tag, nr) {
  fenster(() => { const r = nachReihe(zahlungenVon(tag)).find(r => r.nr === nr);
    return `<h1>Reihe ${nr}, ${tagName(tag)}</h1>${r ? `${dreiZahlen(r)}<h2>Verkauft, ${r.stueck} Stück</h2>${tabelleVerkauft(r.liste)}` : '<p>Hier ist noch nichts kassiert.</p>'}
      <button class="haupt breit" style="margin-top:14px" data-a="zu">Fertig</button>`; }, true);
}
function fensterRang(id) {
  const r = rangliste(personen(gefiltert())).find(r => r.id === id);
  if (!r) return;
  fenster(() => `<h1>${esc(r.name)}</h1><div class="liste">${r.leute.map(l => { const vorn = l.menge === r.leute[0].menge; return `<div>
    <div class="summe"><span>${vorn ? KRONE : ''}${esc(l.name)}</span><span class="zahl">${l.menge}</span></div>
    <span class="balken ${vorn ? 'erster' : ''}" style="width:${Math.max(4, Math.round(l.menge / r.leute[0].menge * 100))}%"></span>
    ${l.sorten.length ? `<span class="leise">${l.sorten.map(s => `${esc(s.kurz)} ${s.menge}`).join(', ')}</span>` : ''}</div>`; }).join('')}</div>
    <button class="haupt breit" data-a="zu">Fertig</button>`);
}
function fensterPerson(id) {
  const p = personen(gefiltert()).find(p => p.id === id);
  if (!p) return;
  fenster(() => `<h1>${esc(p.name)}</h1><p class="leise" style="margin-bottom:8px">${p.stueck} Stück, ${euro(p.umsatz)}</p>${tabelleVerkauft(alsListe(p.mengen), false)}
    <h2>Abende</h2><div class="liste">${p.abende.slice().sort((a, b) => (a.tag < b.tag ? -1 : 1)).map(e => `<div class="zeile"><span class="name">${tagName(e.tag)}<br>
      <span class="leise">letzte Zahlung ${uhr(e.stand)} Uhr</span></span><span class="zahl">${euro(e.umsatz)}</span></div>`).join('')}</div>
    <div class="knoepfe"><button class="gefahr" data-a="personWeg" data-v="${esc(p.id)}">Entfernen</button><button class="haupt" data-a="zu">Fertig</button></div>`);
}

/* ---------- Gelöschtes zurückholen ---------- */
const werBinIch = () => S.name || 'einem Handy ohne Namen';
const wegEintrag = (was, stueck, umsatz) => ({ was, wer: werBinIch(), g: S.geraet, zeit: Date.now(), stueck, umsatz });
const zeitpunkt = ms => `${new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${uhr(ms)} Uhr`;
async function fensterWeg() {
  fenster(() => '<h1>Gelöschtes</h1><p class="leise">Wird geladen …</p>');
  let liste;
  try { liste = Object.entries((await vomServer('wegliste')) || {}).map(([id, e]) => ({ id, ...e })).sort((a, b) => b.zeit - a.zeit); }
  catch (_) { return melden('Gelöschtes', 'Dafür braucht es kurz Internet.'); }
  fenster(() => `<h1>Gelöschtes</h1>${liste.length ? `<div class="liste">${liste.map(e => `<div class="zeile"><span class="name"><b>${esc(e.was)}</b><br>${e.stueck} Stück, <span class="zahl">${euro(e.umsatz)}</span><br>
      <span class="leise">Gelöscht von ${esc(e.wer)}, ${zeitpunkt(e.zeit)}${e.zurueck ? `<br>Zurückgeholt von ${esc(e.zurueck.wer)}, ${zeitpunkt(e.zurueck.zeit)}` : ''}</span></span>
      ${e.zurueck ? '' : `<button data-a="zurueckholen" data-v="${esc(e.id)}">Zurückholen</button>`}</div>`).join('')}</div>` : '<p style="margin-bottom:12px">Bisher wurde nichts gelöscht.</p>'}
    <button class="haupt breit" data-a="zu">Fertig</button>`);
}
// Was seit dem Löschen dazukam, bleibt stehen. Die Verkaufszahlen werden aus allen Zahlungen neu gerechnet.
async function zurueckholen(id) {
  const k = await vomServer('weg/' + id), patch = {};
  if (!k) throw new Error('Kopie fehlt');
  const tage = [...new Set([...Object.keys(k.t || {}), ...Object.keys(k.s || {})])];
  for (const tag of tage) {
    const alt = (k.t || {})[tag] || {}, altS = (k.s || {})[tag] || {};
    const [z, s] = await Promise.all([vomServer(`t/${tag}/z`), vomServer(`s/${tag}`)]);
    for (const art of ['p', 'z', 'aus']) for (const [i, x] of Object.entries(alt[art] || {})) if (art !== 'z' || !(z && z[i])) patch[`t/${tag}/${art}/${i}`] = x;
    const alle = Object.values({ ...(alt.z || {}), ...(z || {}) });
    for (const g of Object.keys(altS)) {
      const eigen = alle.filter(x => x.g === g), jetzt = (s || {})[g];
      patch[`s/${tag}/${g}`] = eigen.length ? { ...zahlenAus(eigen, (jetzt || altS[g]).name), stand: Math.max(...eigen.map(x => x.zeit)) } : jetzt || altS[g];
    }
  }
  patch[`wegliste/${id}/zurueck`] = { wer: werBinIch(), zeit: Date.now() };
  await zumServer(patch);
  for (const tag of tage) delete geholt[tag];
}

function fensterTeam() {
  if (!S.team) return fenster(() => `<h1>Mit dem Team verbinden</h1><label class="feld" for="code">Team-Code oder Team-Link</label><input id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="200">
    <p class="hinweis" id="cfehler"></p><div class="knoepfe"><button data-a="zu">Abbrechen</button><button class="haupt" data-a="teamFertig">Verbinden</button></div>`);
  const bild = qrSvg(teamLink());
  fenster(() => `<h1>Team-Code</h1><p class="code">${codeSchoen(S.team)}</p>
    <p class="leise">Wer den Code hat, sieht und ändert alle Bestellungen. Nur an die Bedienungen und den Kassierer geben.</p><div class="qr">${bild}</div>
    <div class="knoepfe"><button data-a="teilen">Link schicken</button><button class="haupt" data-a="zu">Fertig</button></div>
    <button class="breit" style="margin-top:10px" data-a="codeAendern">Anderen Code eingeben</button>`);
}
async function teilen() {
  const link = teamLink();
  if (navigator.share) { try { await navigator.share({ title: 'KBV Bedienung', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(link); melden('Link kopiert', 'Du kannst ihn jetzt verschicken.'); }
  catch (_) { fenster(() => `<h1>Link kopieren</h1><input readonly value="${esc(link)}"><div class="knoepfe"><button class="haupt" data-a="zu">Fertig</button></div>`); }
}

/* ---------- Fenster ---------- */
const dlg = $('#dlg');
let dlgZeichnen = null, dlgLebt = false; // dlgLebt: Fenster ohne Eingabefelder, darf sich von außen aktualisieren
function fenster(fn, lebt = false) { dlgZeichnen = fn; dlgLebt = lebt; dlg.innerHTML = fn(); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
const neuZeichnen = () => { if (dlg.open && dlgZeichnen) dlg.innerHTML = dlgZeichnen(); };
const aufraeumen = () => { dlg.innerHTML = ''; dlgZeichnen = null; dlgLebt = false; bestaetigt = null; };
const zu = () => { if (dlg.open) dlg.close(); aufraeumen(); };
// Das close-Ereignis kommt verzögert. Ist schon das nächste Fenster offen, nicht anfassen.
dlg.addEventListener('close', () => { if (!dlg.open) aufraeumen(); });
dlg.addEventListener('click', e => { if (e.target === dlg) zu(); });

let bestaetigt = null;
function frage(titel, text, knopf, fn) {
  fenster(() => `<h1>${titel}</h1><p>${text}</p><div class="knoepfe"><button data-a="zu">Abbrechen</button><button class="gefahr" data-a="ja">${knopf}</button></div>`);
  bestaetigt = fn;
}
const melden = (titel, text) => fenster(() => `<h1>${titel}</h1><p>${text}</p><div class="knoepfe"><button class="haupt" data-a="zu">Alles klar</button></div>`);

function fensterAuswahl(t, pid) {
  const p = PRODUKTE.get(pid);
  fenster(() => `<h1>${esc(p.name)}</h1><div class="liste">${sorten(pid).map(a => {
    const n = meineNeuen(t, x => x === a.id).length, aus = ausverkauft(a.id);
    return `<div class="wahlzeile"><button class="wahl ${n ? 'an' : ''}" data-a="plus" data-v="${a.id}" ${aus ? 'disabled' : ''}><b class="zahl" style="min-width:34px">${n ? n + '×' : ''}</b>
      <span style="flex:1">${esc(a.kurz)}</span><span class="zahl leise">${aus ? 'ausverkauft' : euro(a.preis)}</span></button>
      ${n ? `<button class="rund" data-a="minus" data-v="${a.id}" aria-label="eins weniger">−</button>` : ''}</div>`;
  }).join('')}</div><button class="haupt breit" data-a="zu">Fertig</button>`, true);
}

let N = null; // Notiz in Arbeit
function fensterNotiz(t, key) {
  const z = gruppen(vonTisch(t)).find(z => z.key === key);
  if (!z) return;
  N = { ids: z.ids, menge: 1, max: z.menge, text: z.no || '', allergie: !!z.al };
  fenster(() => `<h1>Notiz zu ${esc(z.n)}</h1>
    <div class="chips">${SCHNELLNOTIZEN.map(s => `<button data-a="schnellnotiz" data-v="${esc(s)}" aria-pressed="${N.text.includes(s)}">${esc(s)}</button>`).join('')}
      <button data-a="allergie" aria-pressed="${N.allergie}">Allergie</button></div>
    <label class="feld" for="notiztext">Eigene Notiz</label><input id="notiztext" maxlength="80" autocomplete="off" value="${esc(N.text)}">
    ${N.max > 1 ? `<div class="zeile" style="margin-top:12px"><span class="name">Gilt für</span><button class="rund" data-a="notizMenge" data-v="-1" aria-label="weniger">−</button>
      <span class="menge zahl">${N.menge}</span><button class="rund" data-a="notizMenge" data-v="1" aria-label="mehr">+</button><span class="leise">von ${N.max}</span></div>` : ''}
    <div class="knoepfe"><button data-a="zu">Abbrechen</button><button class="haupt" data-a="notizFertig">Speichern</button></div>`);
}

function fensterSonstiges() {
  fenster(() => `<h1>Sonstiges</h1><label class="feld" for="sname">Was?</label><input id="sname" maxlength="40" autocomplete="off">
    <label class="feld" for="spreis">Betrag in Euro</label><input id="spreis" inputmode="decimal" autocomplete="off" placeholder="z. B. 3,50">
    <p class="hinweis" id="sfehler"></p>
    <div class="knoepfe"><button data-a="zu">Abbrechen</button><button class="haupt" data-a="sonstigesFertig">Dazu</button></div>`);
}

let Z = null; // Zahlung in Arbeit
function fensterZahlen() {
  const posten = auswahl();
  if (!posten.length) return;
  const s = summe(posten);
  Z = { posten, summe: s };
  const glatt = [...new Set([Math.ceil(s / 100) * 100, Math.ceil(s / 100) * 100 + 100, Math.ceil(s / 500) * 500])].filter(x => x > s).sort((a, b) => a - b).slice(0, 3);
  fenster(() => `<div class="summe"><span>${tischText(tischeAus(posten))}, zu zahlen</span><b class="zahl">${euro(s)}</b></div>
    <label class="feld" for="gibt">Gast gibt</label>
    <div class="chips">${[...new Set([500, 1000, 2000, 5000, 10000].map(x => Math.ceil(s / x) * x))].sort((a, b) => a - b).map(x => `<button data-a="gibt" data-v="${x}">${x / 100} €</button>`).join('')}</div>
    <input id="gibt" inputmode="decimal" autocomplete="off" placeholder="passend">
    <label class="feld" for="macht">Mit Trinkgeld, „mach …“</label>
    <div class="chips">${glatt.map(x => `<button data-a="macht" data-v="${x}">${x / 100} €</button>`).join('')}<button data-a="stimmtSo">Stimmt so</button></div>
    <input id="macht" inputmode="decimal" autocomplete="off" placeholder="kein Trinkgeld">
    <div class="rueckgeld"><span id="rtext">Rückgeld</span><b id="rgeld" class="zahl">0,00 €</b></div>
    <div class="knoepfe"><button data-a="zu">Abbrechen</button><button class="haupt" data-a="bezahlt">Bezahlt</button></div>`);
  rechnen();
}
function rechnen() {
  const g = $('#gibt').value.trim(), m = $('#macht').value.trim();
  const macht = m ? cent(m) : Z.summe;
  const gibt = g ? cent(g) : macht;
  let text = 'Rückgeld', wert = '', ok = true;
  if (macht === null || gibt === null) { ok = false; text = 'Betrag bitte wie 12,50 eingeben'; }
  else if (macht < Z.summe) { ok = false; text = 'Weniger als die Rechnung, es fehlen'; wert = euro(Z.summe - macht); }
  else if (gibt < macht) { ok = false; text = 'Es fehlen'; wert = euro(macht - gibt); }
  else { wert = euro(gibt - macht); if (macht > Z.summe) text = `Rückgeld (Trinkgeld ${euro(macht - Z.summe)})`; }
  $('#rtext').textContent = text; $('#rgeld').textContent = wert;
  $('.rueckgeld').classList.toggle('fehlt', !ok);
  dlg.querySelector('[data-a="bezahlt"]').disabled = !ok;
  Object.assign(Z, { ok, trinkgeld: ok ? macht - Z.summe : 0 });
}

function fensterAus() {
  fenster(() => `<h1>Ausverkauft markieren</h1><p class="leise" style="margin-bottom:12px">${S.team ? 'Gilt für alle Bedienungen.' : 'Gilt nur auf diesem Handy.'}</p>
    <div class="chips">${[...ARTIKEL.values()].map(a => `<button data-a="aus" data-v="${a.id}" aria-pressed="${ausverkauft(a.id)}">${esc(a.name)}</button>`).join('')}</div>
    <button class="haupt breit" data-a="zu">Fertig</button>`, true);
}

/* ---------- Meldung mit Rückgängig ---------- */
let toastUhr = 0;
function toast(text) {
  clearTimeout(toastUhr);
  $('#toast').innerHTML = `<span>${esc(text)}</span><button data-a="rueckgaengig">Rückgängig</button>`;
  $('#toast').hidden = false; toastPlatz();
  toastUhr = setTimeout(toastWeg, 7000);
}
// Immer über den Knöpfen unten, auch nach einem Seitenwechsel. Sonst trifft man beim Weitertippen „Rückgängig“.
function toastPlatz() { const unten = $('#app .unten') || $('#app .fuss'); $('#toast').style.bottom = (unten ? unten.offsetHeight : 0) + 12 + 'px'; }
function toastWeg() { clearTimeout(toastUhr); $('#toast').hidden = true; vorher = null; }

/* ---------- Aktionen ---------- */
const tischJetzt = () => Number(weg_()[1]);
let vonReihe = false; // Tisch aus der Reihe geöffnet, dann führt Zurück wieder dorthin
const zeileMit = v => gruppen(vonTisch(tischJetzt())).find(z => z.key === v);
// Alles auswählen, oder abwählen, wenn schon alles ausgewählt ist
const umschalten = (menge, ids) => { const an = !ids.every(id => menge.has(id)); for (const id of ids) if (an) menge.add(id); else menge.delete(id); };
let loescht = false;
const summeVon = zahlungen => zahlungen.reduce((n, z) => n + z.summe, 0);
const AKTION = {
  geh: v => geh(v),
  zu: () => zu(),
  ja: () => { const f = bestaetigt; zu(); if (f) f(); },
  rueckgaengig: () => { if (!vorher) return; const p = vorher; anwenden(p); toastWeg(); gewaehlt.clear(); zeichnen(); },

  abendStarten: async () => {
    const name = $('#name').value.trim(), code = $('#code') ? $('#code').value.trim() : '';
    const hinweis = t => { const e = $('#starthinweis'); if (e) e.textContent = t; };
    if (!name) { hinweis('Bitte deinen Namen eintragen.'); return $('#name').focus(); }
    if (code) { hinweis('Code wird geprüft …'); const fehler = await teamBeitreten(code, () => {}); if (fehler) return hinweis(fehler); }
    const start = Date.now(), tag = tagAus(start);
    S.name = name; S.abend = { start, tag };
    // Am selben Tag schon mal beendet: dort weitermachen
    const da = S.archiv.find(a => a.tag === tag);
    if (da) { S.archiv = S.archiv.filter(a => a !== da); for (const [id, z] of Object.entries(da.zahlungen)) setze(S.basis, `t/${tag}/z/${id}`, z); }
    neuBerechnen(); speichern(); verbinden(); toastWeg(); zeichnen();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    wachBleiben();
    geh('tische');
  },
  ansicht: v => { S.ansicht = v; tippen = ''; tippHinweis = ''; speichern(); zeichnen(); scrollTo(0, 0); },
  ziffer: v => {
    tippHinweis = '';
    if (v === 'weg') tippen = tippen.slice(0, -1);
    else {
      const neu = tippen + v;
      if (Number(neu) >= 1 && Number(neu) <= ANZAHL_TISCHE) tippen = neu;
      else tippHinweis = `Es gibt nur Tisch 1 bis ${ANZAHL_TISCHE}.`;
    }
    zeichnen();
  },
  tischAuf: () => { if (tippen) { const t = tippen; tippen = ''; tippHinweis = ''; reiter = 0; geh('t/' + t); } },

  reiter: v => { reiter = Number(v); zeichnen(); scrollTo(0, 0); },
  plus: v => { const a = ARTIKEL.get(v); if (ausverkauft(v)) return; aendern(dazu(tischJetzt(), { a: a.id, n: a.name, p: a.preis })); neuZeichnen(); },
  minus: v => { aendern(einsWeniger(tischJetzt(), v)); neuZeichnen(); },
  auswahl: v => fensterAuswahl(tischJetzt(), v),
  zeilePlus: v => { const z = zeileMit(v); if (z) aendern(dazu(tischJetzt(), z)); },
  zeileMinus: v => {
    const z = zeileMit(v);
    if (z) aendern(loeschen(z.ids.slice(-1)), z.menge === 1 || z.ab || !meins(z) ? `1 ${z.n} gelöscht` : '');
  },
  leeren: () => {
    const t = tischJetzt(), z = vonTisch(t), andere = z.filter(u => !meins(u));
    frage(`Tisch ${t} leeren?`, `Offen sind ${euro(summe(z))}${andere.length ? `, auch von ${namen(andere)}` : ''}. Das wird gelöscht und nicht als verkauft gezählt.`, 'Leeren',
      () => aendern(loeschen(vonTisch(t).map(u => u.id)), `Tisch ${t} geleert`));
  },

  notiz: v => fensterNotiz(tischJetzt(), v),
  schnellnotiz: v => {
    const teile = $('#notiztext').value.split(',').map(s => s.trim()).filter(Boolean);
    N.text = (teile.includes(v) ? teile.filter(s => s !== v) : [...teile, v]).join(', ');
    neuZeichnen();
  },
  allergie: () => { N.text = $('#notiztext').value; N.allergie = !N.allergie; neuZeichnen(); },
  notizMenge: v => { N.text = $('#notiztext').value; N.menge = Math.max(1, Math.min(N.max, N.menge + Number(v))); neuZeichnen(); },
  notizFertig: () => {
    const text = $('#notiztext').value.trim(), patch = {};
    for (const id of N.ids.filter(id => O.some(u => u.id === id)).slice(0, N.menge)) { patch[pf(`p/${id}/no`)] = text || null; patch[pf(`p/${id}/al`)] = N.allergie || null; }
    zu(); aendern(patch);
  },

  sonstiges: () => fensterSonstiges(),
  sonstigesFertig: () => {
    const name = $('#sname').value.trim() || 'Sonstiges', preis = cent($('#spreis').value);
    if (!preis) { $('#sfehler').textContent = 'Betrag bitte wie 3,50 eingeben.'; return; }
    zu(); aendern(dazu(tischJetzt(), { a: 'sonstiges', n: name, p: preis }));
  },

  wessen: v => { wessen = v; abgehakt.clear(); zeichnen(); scrollTo(0, 0); },
  abhaken: v => { const z = ausschankGruppen(ausschankNeu()).find(z => z.key === v); if (z) umschalten(abgehakt, z.ids); zeichnen(); },
  abhakenMinus: v => { const z = ausschankGruppen(ausschankNeu()).find(z => z.key === v), id = z && z.ids.filter(id => abgehakt.has(id)).pop(); if (id) abgehakt.delete(id); zeichnen(); },
  abhakenBlock: v => { umschalten(abgehakt, ausschankGruppen(ausschankNeu()).filter(z => blockVon(z) === v).flatMap(z => z.ids)); zeichnen(); },
  bestellt: () => {
    const neu = ausschankNeu(), wahl = neu.filter(x => abgehakt.has(x.id));
    const u = wahl.length ? wahl : neu, andere = u.filter(x => !meins(x));
    const los = () => { abgehakt.clear(); aendern(Object.fromEntries(u.filter(x => O.some(y => y.id === x.id)).map(x => [pf(`p/${x.id}/ab`), true])), `${u.length} Stück bestellt`); };
    if (andere.length) frage('Auch für die anderen bestellt?', `Von den ${u.length} Stück hat ${namen(andere)} ${andere.length} aufgenommen. Sie gelten dann bei allen als bestellt.`, 'Ja, bestellt', los); else los();
  },

  waehlen: v => {
    const z = zahlGruppen(O).find(z => z.key === v);
    if (!z) return;
    const frei = z.ids.find(id => !gewaehlt.has(id));
    if (frei) gewaehlt.add(frei); else if (z.menge === 1) gewaehlt.delete(z.ids[0]);
    zeichnen();
  },
  abwaehlen: v => { const z = zahlGruppen(O).find(z => z.key === v), id = z && z.ids.filter(id => gewaehlt.has(id)).pop(); if (id) gewaehlt.delete(id); zeichnen(); },
  alles: v => {
    const z = vonTisch(Number(v)), a = z.filter(x => x.ab), ziel = a.length ? a : z;
    const an = !ziel.every(u => gewaehlt.has(u.id));
    for (const u of ziel) if (an) gewaehlt.add(u.id); else gewaehlt.delete(u.id);
    zeichnen();
  },
  zurReihe: v => { behalten = true; geh(`r/${v}/k`); },
  zahlen: () => fensterZahlen(),
  gibt: v => { $('#gibt').value = eingabe(Number(v)); rechnen(); },
  macht: v => { $('#macht').value = eingabe(Number(v)); rechnen(); },
  stimmtSo: () => { const g = cent($('#gibt').value); if (g !== null && g >= Z.summe) { $('#macht').value = eingabe(g); rechnen(); } else $('#gibt').focus(); },
  bezahlt: () => {
    if (!Z || !Z.ok) return;
    const z = Z; Z = null;
    const da = new Set(O.map(u => u.id));
    const fehlt = z.posten.filter(u => !da.has(u.id));
    if (fehlt.length) {
      const wer = zahlungen().find(x => x.posten.some(u => u.id === fehlt[0].id));
      return melden('Hat sich gerade geändert', `${kurzliste(fehlt)} ${wer ? `hat ${esc(wer.v)} inzwischen kassiert` : 'wurde inzwischen gelöscht'}. Bitte die Auswahl nochmal prüfen.`), zeichnen();
    }
    gewaehlt.clear(); zu();
    const id = neueId(), tische = tischeAus(z.posten);
    if (z.trinkgeld) S.trink[id] = z.trinkgeld;
    const patch = { [pf('z/' + id)]: { g: S.geraet, v: S.name, zeit: Date.now(), summe: z.summe, tg: z.trinkgeld, posten: z.posten }, ...loeschen(z.posten.map(u => u.id)) };
    aendern(mitZahlen(patch), `${tischText(tische)}: ${euro(z.summe)} bezahlt`);
    const [seite, nr] = weg_(), hier = seite === 'r' ? REIHE[nr - 1] : [Number(nr)];
    if (!O.some(u => hier.includes(u.t))) geh('tische');
  },
  storno: v => {
    const z = eigeneZahlungen().find(z => z.id === v);
    if (!z) return;
    frage('Zahlung zurücknehmen?', `${euro(z.summe)} von ${tischText(tischeAus(z.posten))}. Die Sachen stehen dann wieder offen am Tisch.`, 'Zurücknehmen', () =>
      aendern(mitZahlen({ [pf('z/' + z.id)]: null, ...Object.fromEntries(z.posten.map(({ id, ...u }) => [pf('p/' + id), { ...u, ab: true }])) }), 'Zahlung zurückgenommen'));
  },

  zeitraum: v => { zeitraum = v; zeichnen(); },
  team: () => fensterTeam(),
  teamFertig: async () => { const fehler = await teamBeitreten($('#code').value, () => { zu(); zeichnen(); }); const e = $('#cfehler'); if (fehler && e) e.textContent = fehler; },
  codeAendern: () => {
    if (S.warte.length) return melden('Noch nicht alles verschickt', 'Es warten noch Änderungen auf Internet. Bitte erst wieder ins Netz gehen.');
    frage('Anderen Code eingeben?', 'Dieses Handy zeigt dann die Bestellungen des anderen Teams. Beim alten Team bleibt alles, wie es ist.', 'Weiter',
      () => { S.team = ''; S.basis = {}; neuBerechnen(); speichern(); verbinden(); zeichnen(); fensterTeam(); });
  },
  teilen: () => teilen(),
  tag: v => { tagWahl = v; zeichnen(); },
  reihenTag: v => { reihenTag = v; reihenHolen(v); zeichnen(); },
  reihenNeu: () => { reihenHolen(reihenTagJetzt(), true); zeichnen(); },
  reiheZeigen: v => { const [tag, nr] = v.split('/'); fensterReihe(tag, Number(nr)); },
  rang: v => fensterRang(v),
  person: v => fensterPerson(v),
  personWeg: v => {
    const p = personen(gefiltert()).find(p => p.id === v);
    if (p) frage(`${esc(p.name)} entfernen?`, `Die Verkaufszahlen verschwinden aus der Übersicht${S.team ? ', bei allen' : ''} (${tagWahl === 'alle' ? 'alle Abende' : tagName(tagWahl)}).`, 'Entfernen',
      () => {
        const patch = Object.fromEntries(p.abende.map(e => [`s/${e.tag}/${e.geraet}`, null]));
        if (S.team) {
          const id = neueId(), kopieS = {};
          for (const e of p.abende) setze(kopieS, `${e.tag}/${e.geraet}`, hole(D, `s/${e.tag}/${e.geraet}`));
          patch['weg/' + id] = { s: kopieS };
          patch['wegliste/' + id] = wegEintrag(`${p.name}, ${tagWahl === 'alle' ? 'alle Abende' : tagName(tagWahl)}`, p.stueck, p.umsatz);
        }
        aendern(patch, `${p.name} entfernt`);
      });
  },
  ausverkauft: () => fensterAus(),
  aus: v => { aendern({ [pf('aus/' + v)]: ausverkauft(v) ? null : true }); neuZeichnen(); },
  abendEnde: () => {
    const offen = tischeAus(S.team ? O.filter(meins) : O);
    if (offen.length && !S.team) return melden('Noch offene Tische', `${tischText(offen)} erst kassieren oder leeren.`);
    const eigene = eigeneZahlungen();
    frage('Abend beenden?', `${offen.length ? `<b class="notiz">Von dir ist noch offen: ${tischText(offen)}. Die anderen sehen das weiter.</b>` : ''}Umsatz ${euro(auswerten(eigene).umsatz)}. Rechne am besten vorher mit dem Kassierer ab. Der Abend bleibt unter „Alle Abende“ gespeichert.`, 'Beenden', () => {
      if (eigene.length) S.archiv.push({ tag: S.abend.tag, name: S.name, zahlungen: Object.fromEntries(eigene.map(({ id, ...z }) => [id, z])) });
      S.abend = null; delete S.basis.t;
      zeitraum = 'heute'; wessen = 'ich';
      neuBerechnen(); speichern(); verbinden(); toastWeg();
      geh('alle'); zeichnen(); scrollTo(0, 0);
    });
  },
  testLoeschen: () => {
    fenster(() => `<h1>Diesen Abend bei allen löschen?</h1><p>Alle Bestellungen, Zahlungen und Verkaufszahlen von heute verschwinden auf allen Handys, auch die der anderen. Nur zum Aufräumen nach dem Testen.</p><p class="leise" style="margin-top:8px">Dein Name wird dazu gespeichert. Zurückholen geht in der Übersicht aller Bedienungen.</p>
      <label class="feld" for="sicher">Zum Bestätigen LÖSCHEN eintippen</label><input id="sicher" autocomplete="off" autocapitalize="characters"><p class="hinweis" id="lhinweis"></p>
      <div class="knoepfe"><button class="haupt" data-a="zu">Abbrechen</button><button class="gefahr" data-a="testWeg">Bei allen löschen</button></div>`);
  },
  testWeg: async () => {
    const hinweis = t => { const e = $('#lhinweis'); if (e) e.textContent = t; };
    if ($('#sicher').value.trim().toUpperCase() !== 'LÖSCHEN') return hinweis('Bitte LÖSCHEN eintippen.');
    if (S.warte.length || !verbunden()) return hinweis('Dafür braucht es Internet. Bitte gleich nochmal versuchen.');
    if (loescht) return;
    loescht = true; hinweis('Wird gesichert und gelöscht …');
    const tag = S.abend.tag, id = neueId();
    try {
      // Erst die Kopie vom Server, dann Sichern und Löschen in einem Schritt: beides klappt oder keins
      const [t, sz] = await Promise.all([vomServer('t/' + tag), vomServer('s/' + tag)]);
      const z = Object.values((t && t.z) || {});
      if (t || sz) await zumServer({ ['weg/' + id]: { t: { [tag]: t }, s: { [tag]: sz } }, ['wegliste/' + id]: wegEintrag('Abend ' + tagName(tag), z.reduce((n, x) => n + Object.keys(x.posten || {}).length, 0), z.reduce((n, x) => n + x.summe, 0)), ['t/' + tag]: null, ['s/' + tag]: null });
      for (const e of Object.values(SICHER)) if (e.tag === tag) e.egal = true;
      sicherSpeichern(); toastWeg(); geh('tische');
      setTimeout(() => melden('Abend gelöscht', 'Zurückholen geht unter „Übersicht aller Bedienungen“, ganz unten.'), 150);
    } catch (_) { hinweis('Das hat nicht geklappt. Bitte Internet prüfen und nochmal versuchen.'); }
    loescht = false;
  },
  wegListe: () => fensterWeg(),
  zurueckholen: v => frage('Wieder herstellen?', 'Alles davon steht dann wieder bei allen. Was seitdem dazugekommen ist, bleibt.', 'Zurückholen', async () => {
    fenster(() => '<h1>Wird zurückgeholt …</h1>');
    try { await zurueckholen(v); zeichnen(); melden('Zurückgeholt', 'Alle sehen es wieder.'); }
    catch (_) { melden('Hat nicht geklappt', 'Bitte Internet prüfen und nochmal versuchen. Die Kopie ist weiter da.'); }
  }),
  fehltHoch: v => {
    const eigen = Object.entries(SICHER).filter(([, e]) => e.tag === v && !e.egal), z = eigen.map(([, e]) => e.z);
    if (!z.length) return;
    aendern({ ...Object.fromEntries(eigen.map(([id, e]) => [`t/${v}/z/${id}`, e.z])), [`s/${v}/${S.geraet}`]: { ...zahlenAus(z, z[z.length - 1].v), stand: Math.max(...z.map(x => x.zeit)) } }, `${euro(summeVon(z))} wieder hochgeladen`);
  },
  fehltEgal: v => frage('Wirklich nicht nötig?', `Deine Zahlungen vom ${tagName(v)} fehlen dann weiter in der Abrechnung. Das passt, wenn es nur ein Test war.`, 'War nur ein Test', () => { for (const e of Object.values(SICHER)) if (e.tag === v) e.egal = true; sicherSpeichern(); zeichnen(); }),
  allesLoeschen: () => frage(S.team ? 'Dieses Handy zurücksetzen?' : 'Wirklich alles löschen?', S.team
    ? `Name, Team-Code und deine Abende sind auf diesem Handy dann weg. Bei den anderen bleibt alles stehen.${S.warte.length ? ' Achtung: Es warten noch Änderungen auf Internet, die gehen verloren.' : ''}`
    : 'Alle Abende, Zahlungen und offenen Tische auf diesem Handy sind dann weg. Das lässt sich nicht rückgängig machen.', S.team ? 'Zurücksetzen' : 'Alles löschen',
    () => { S = leer(); SICHER = {}; sicherSpeichern(); neuBerechnen(); speichern(); verbinden(); toastWeg(); geh('tische'); zeichnen(); }),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b && !b.disabled) AKTION[b.dataset.a](b.dataset.v);
});
document.addEventListener('input', e => { if (e.target.id === 'gibt' || e.target.id === 'macht') rechnen(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  const b = (dlg.open ? dlg : $('#app')).querySelector('.haupt');
  if (b && !b.disabled) { e.preventDefault(); b.click(); }
});
let letzteSeite = weg_(), behalten = false;
window.addEventListener('hashchange', () => {
  zu();
  if (behalten) behalten = false; else gewaehlt.clear();
  abgehakt.clear();
  if (weg_()[0] === 'team') return linkAnnehmen();
  const [seite, nr] = weg_();
  // Jeder andere Tisch startet wieder bei den Getränken
  if (seite === 't' && !(letzteSeite[0] === 't' && letzteSeite[1] === nr)) { reiter = 0; vonReihe = letzteSeite[0] === 'r'; }
  letzteSeite = weg_();
  if (seite === 'reihen') reihenHolen(reihenTagJetzt());
  if (seite === 'alle') sonstigesHolen();
  zeichnen(); scrollTo(0, 0);
});
window.addEventListener('storage', e => { if (e.key === SCHLUESSEL) { S = laden(); sicherLaden(); neuBerechnen(); toastWeg(); zeichnen(); verbinden(); } });
async function linkAnnehmen() {
  const text = location.hash;
  try { history.replaceState(null, '', '#tische'); } catch (_) { location.hash = 'tische'; }
  letzteSeite = weg_(); zeichnen();
  if (!SERVER) return;
  const code = codeAus(text);
  if (S.team && code && code !== S.team) return melden('Anderer Team-Code', 'Dieses Handy ist schon mit einem anderen Team verbunden. Ändern geht unter „Mein Abend“, „Team-Code zeigen“.');
  const fehler = await teamBeitreten(text, () => { zeichnen(); melden('Mit dem Team verbunden', S.abend ? 'Du siehst jetzt alle Bestellungen.' : 'Jetzt nur noch deinen Namen eintragen und den Abend starten.'); });
  if (fehler) melden('Team-Link stimmt nicht', fehler);
}

/* ---------- Bildschirm anlassen, offline ---------- */
let wach = null;
async function wachBleiben() {
  if (!('wakeLock' in navigator) || !S.abend || document.visibilityState !== 'visible' || (wach && !wach.released)) return;
  try { wach = await navigator.wakeLock.request('screen'); } catch (_) {}
}
document.addEventListener('visibilitychange', () => {
  wachBleiben();
  if (document.visibilityState !== 'visible') return;
  sendePause = 0; senden(); lebtNoch();
  if (dienst) dienst.update().catch(() => {});
});
document.addEventListener('click', wachBleiben);
let dienst = null;
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const schonDa = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => { dienst = r; }).catch(() => {});
  // Neue Fassung geladen: gleich übernehmen, aber nicht mitten in einem offenen Fenster oder einer Eingabe
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!schonDa) return;
    const los = () => { if (dlg.open || druck || gewaehlt.size || abgehakt.size || !S.abend && document.activeElement.tagName === 'INPUT') setTimeout(los, 1000); else location.reload(); };
    los();
  });
}

neuBerechnen();
if (weg_()[0] === 'team') linkAnnehmen(); else zeichnen();
verbinden(); senden();
wachBleiben();
