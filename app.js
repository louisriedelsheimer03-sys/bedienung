'use strict';

/* ---------- Karte aufbereiten ---------- */
const ARTIKEL = new Map();   // jede verkaufbare Sorte einzeln, in Kartenreihenfolge
const PRODUKTE = new Map();
for (const r of KARTE) for (const g of r.gruppen) for (const p of g.produkte) {
  PRODUKTE.set(p.id, p);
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
const ANZAHL_TISCHE = REIHEN.reduce((a, b) => a + b, 0);

/* ---------- Speicher ---------- */
const SCHLUESSEL = 'kbv-bedienung-v1';
const zufall = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => (b % 36).toString(36)).join('');
// geraet: zufällige Kennung dieses Handys, fremd: Abende der anderen Bedienungen für die Übersicht
const leer = () => ({ nr: 1, name: '', geraet: zufall(), abend: null, tische: {}, zahlungen: [], aus: {}, archiv: [], fremd: {} });

function laden() {
  let roh = null;
  try {
    roh = localStorage.getItem(SCHLUESSEL);
    return roh ? Object.assign(leer(), JSON.parse(roh)) : leer();
  } catch (e) {
    // Beschädigte Daten nicht wegwerfen, sondern zur Seite legen
    try { if (roh) localStorage.setItem(SCHLUESSEL + '-defekt', roh); } catch (_) {}
    return leer();
  }
}
let S = laden();
let speicherFehler = false;

function speichern() {
  S.stand = Date.now(); // auch nach Storno ist der letzte Stand der gültige
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(S)); speicherFehler = false; }
  catch (e) { speicherFehler = true; }
}
speichern(); // damit die Kennung gleich beim ersten Öffnen feststeht

let vorher = null;
function aendern(fn, meldung) {
  const alt = JSON.stringify(S);
  fn();
  speichern();
  vorher = meldung ? alt : null;
  zeichnen();
  if (meldung) toast(meldung); else toastWeg();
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
const summe = zeilen => zeilen.reduce((s, z) => s + z.preis * z.menge, 0);
const stueck = zeilen => zeilen.reduce((s, z) => s + z.menge, 0);
const zeilen = t => S.tische[t] || [];
const offeneTische = () => Object.keys(S.tische).filter(t => S.tische[t].length).map(Number).sort((a, b) => a - b);

function platz(t) {
  let bis = 0;
  for (let r = 0; r < REIHEN.length; r++) {
    bis += REIHEN[r];
    if (t <= bis) return `Reihe ${r + 1}, Platz ${(t - 1) * PLAETZE_PRO_TISCH + 1} bis ${t * PLAETZE_PRO_TISCH}`;
  }
  return '';
}

/* ---------- Bestellung ändern ---------- */
function dazu(t, neu, menge = 1) {
  const liste = S.tische[t] || (S.tische[t] = []);
  const gleich = liste.find(z => z.artikel === neu.artikel && z.name === neu.name && z.preis === neu.preis &&
    !!z.abgegeben === !!neu.abgegeben && (z.notiz || '') === (neu.notiz || '') && !!z.allergie === !!neu.allergie);
  if (gleich) gleich.menge += menge;
  else liste.push({ id: S.nr++, artikel: neu.artikel, name: neu.name, preis: neu.preis, menge,
    notiz: neu.notiz || '', allergie: !!neu.allergie, abgegeben: !!neu.abgegeben });
}
function weg(t, id, menge = 1) {
  const z = zeilen(t).find(z => z.id === id);
  if (!z) return;
  z.menge -= menge;
  if (z.menge <= 0) S.tische[t] = zeilen(t).filter(x => x !== z);
  if (!zeilen(t).length) delete S.tische[t];
}
const neueMenge = (t, passt) => stueck(zeilen(t).filter(z => !z.abgegeben && passt(z.artikel)));
function einsWeniger(t, artikel) {
  const k = zeilen(t).filter(z => z.artikel === artikel && !z.abgegeben);
  const z = k.find(z => !z.notiz && !z.allergie) || k[0];
  if (z) weg(t, z.id);
}

/* ---------- Ansichten ---------- */
let tippen = '';        // Ziffern auf der Tischwahl
let tippHinweis = '';
let reiter = 0;
let gewaehlt = {};      // Kassieren: Zeilen-ID -> Menge
let zeitraum = 'heute';

const weg_ = () => location.hash.replace(/^#/, '').split('/');
const geh = h => { location.hash = h; };

function zeichnen() {
  const [seite, nr, unter] = weg_();
  const t = Number(nr);
  let html;
  if (seite === 'alle') html = seiteAlle();
  else if (!S.abend) html = seiteStart();
  else if (seite === 't' && t >= 1 && t <= ANZAHL_TISCHE) html = unter === 'k' ? seiteKassieren(t) : seiteTisch(t);
  else if (seite === 'abgeben') html = seiteAbgeben();
  else if (seite === 'abend') html = seiteAbend();
  else html = seiteTische();

  const a = document.activeElement;
  const merk = a && a.dataset && a.dataset.a ? `[data-a="${a.dataset.a}"]` + (a.dataset.v ? `[data-v="${CSS.escape(a.dataset.v)}"]` : '') : null;
  $('#app').innerHTML = (speicherFehler
    ? '<div class="zeile kasten-rot" style="margin:12px">Speichern klappt gerade nicht. Bitte auf dem Block weiterschreiben.</div>' : '') + html;
  if (merk) { const e = $('#app').querySelector(merk); if (e) e.focus({ preventScroll: true }); }
}

function nav(aktiv) {
  const neu = offeneTische().reduce((s, t) => s + neueMenge(t, () => true), 0);
  const k = (h, text) => `<button data-a="geh" data-v="${h}" ${aktiv === h ? 'aria-current="page"' : ''}>${text}</button>`;
  return `<nav class="fuss nav">${k('tische', 'Tische')}${k('abgeben', 'Abgeben' + (neu ? ` <span class="marke">${neu}</span>` : ''))}${k('abend', 'Mein Abend')}</nav>`;
}
const kopf = (titel, rechts = '', zurueck = '', drunter = '') => `<header class="kopf"><div class="kopfzeile">
  ${zurueck ? `<button class="zurueck" data-a="geh" data-v="${zurueck}" aria-label="Zurück">‹</button>` : ''}
  ${zurueck ? '' : '<img class="logo" src="logo.png" alt="">'}<h1>${titel}</h1><div class="rechts">${rechts}</div></div>${drunter}</header>`;

function seiteStart() {
  return `<header class="start"><img src="logo.png" alt="Wappen Katholischer Burschenverein Großaitingen e.V.">
      <h1>Bedienung</h1><p class="leise">Burschentheater Großaitingen</p></header><main>
    <label class="feld" for="name">Dein Name</label>
    <input id="name" autocomplete="off" maxlength="30" value="${esc(S.name)}">
    <div class="knoepfe"><button class="haupt" data-a="abendStarten">Abend starten</button></div>
    <button class="breit" style="margin-top:10px" data-a="geh" data-v="alle">Übersicht aller Bedienungen</button>
    ${S.archiv.length ? '<p class="leise" style="margin-top:16px">Deine früheren Abende bleiben gespeichert.</p>' : ''}
  </main>`;
}

function seiteTische() {
  const alt = Date.now() - S.abend.start > 12 * 3600e3;
  const offen = offeneTische();
  const taste = z => `<button data-a="ziffer" data-v="${z}">${z}</button>`;
  return `${kopf('Tische', `<span class="leise">${esc(S.name)}</span>`)}<main>
    ${alt ? `<div class="zeile" style="margin-bottom:8px"><span class="name">Es läuft noch der Abend vom ${datum(S.abend.start)}.</span><button data-a="abendEnde">Neuer Abend</button></div>` : ''}
    <div class="anzeige" aria-live="polite">${tippen || '<span class="leer">Tischnummer eintippen</span>'}</div>
    <div class="hinweis">${tippHinweis}</div>
    <div class="tasten">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(taste).join('')}
      <button data-a="ziffer" data-v="weg" aria-label="Letzte Ziffer löschen">⌫</button>${taste(0)}
      <button class="haupt" data-a="tischAuf" ${tippen ? '' : 'disabled'}>Öffnen</button></div>
    ${offen.length ? `<h2>Offene Tische</h2><div class="offen">${offen.map(t => `
      <button class="${neueMenge(t, () => true) ? 'neu' : ''}" data-a="geh" data-v="t/${t}"><b>${t}</b><span class="leise zahl">${euro(summe(zeilen(t)))}</span></button>`).join('')}</div>` : ''}
  </main>${nav('tische')}`;
}

// Lange Woerter auf den Kacheln an der richtigen Stelle trennen
const trennen = s => esc(s).replace(/(schmalz|brot|schorle|suppe|streifen)/g, '&shy;$1');
function kachel(t, p) {
  const s = sorten(p.id);
  const n = neueMenge(t, a => s.some(x => x.id === a));
  const aus = s.every(x => S.aus[x.id]);
  const preise = [...new Set(s.map(x => x.preis))];
  const preis = (preise.length > 1 ? 'ab ' : '') + euro(Math.min(...preise));
  return `<div class="kachel ${n ? 'drin' : ''} ${aus ? 'aus' : ''}">
    <button data-a="${p.auswahl ? 'auswahl' : 'plus'}" data-v="${p.id}" ${aus ? 'disabled' : ''}><span>${trennen(p.name)}</span>
      <span class="preis zahl">${aus ? 'ausverkauft' : preis}</span></button>
    ${n ? `<span class="anzahl" aria-label="${n} neu">${n}×</span><button class="minus" data-a="${p.auswahl ? 'auswahl' : 'minus'}" data-v="${p.id}" aria-label="${esc(p.name)} weniger">−</button>` : ''}
  </div>`;
}

function seiteTisch(t) {
  const z = zeilen(t), neu = neueMenge(t, () => true);
  const namen = [...KARTE.map(r => r.reiter), 'Bestellt'];
  const tabs = `<div class="reiter">${namen.map((n, i) => `<button data-a="reiter" data-v="${i}" aria-pressed="${reiter === i}">${n}${i === KARTE.length && z.length ? ` <span class="zahl">(${stueck(z)})</span>` : ''}</button>`).join('')}</div>`;
  let inhalt;
  if (reiter < KARTE.length) {
    inhalt = KARTE[reiter].gruppen.map(g => `${g.titel ? `<h2>${esc(g.titel)}</h2>` : ''}<div class="raster">${g.produkte.map(p => kachel(t, p)).join('')}</div>`).join('') +
      `<button class="breit" style="margin-top:8px" data-a="sonstiges">Sonstiges mit eigenem Betrag</button>`;
  } else {
    const zeile = x => `<div class="zeile"><span class="name">${esc(x.name)}${notiz(x)}<span class="leise zahl">${euro(x.preis * x.menge)}</span></span>
      ${x.abgegeben ? '' : `<button data-a="notiz" data-v="${x.id}">Notiz</button>`}
      <button class="rund" data-a="zeileMinus" data-v="${x.id}" aria-label="weniger">−</button><span class="menge zahl">${x.menge}</span>
      ${x.abgegeben ? '' : `<button class="rund" data-a="zeilePlus" data-v="${x.id}" aria-label="mehr">+</button>`}</div>`;
    const a = z.filter(x => !x.abgegeben), b = z.filter(x => x.abgegeben);
    inhalt = !z.length ? '<p class="leise">Noch nichts bestellt.</p>' :
      (a.length ? `<h2>Neu, noch nicht abgegeben</h2><div class="liste">${a.map(zeile).join('')}</div>` : '') +
      (b.length ? `<h2>Abgegeben, noch nicht kassiert</h2><div class="liste">${b.map(zeile).join('')}</div>` : '') +
      `<button class="breit gefahr" style="margin-top:20px" data-a="leeren">Tisch leeren</button>`;
  }
  return `${kopf('Tisch ' + t, `<b class="zahl">${euro(summe(z))}</b>`, 'tische', `<p class="leise">${platz(t)}</p>${tabs}`)}
    <main>${inhalt}</main>
    <div class="fuss"><button data-a="geh" data-v="abgeben" ${neu ? '' : 'disabled'}>Abgeben${neu ? ` <span class="marke">${neu}</span>` : ''}</button>
    <button class="haupt" data-a="geh" data-v="t/${t}/k" ${z.length ? '' : 'disabled'}>Kassieren</button></div>`;
}
const notiz = z => z.notiz || z.allergie ? `<span class="notiz ${z.allergie ? 'allergie' : ''}">${z.allergie ? 'ALLERGIE' + (z.notiz ? ': ' : '') : ''}${esc(z.notiz)}</span>` : '';

function seiteAbgeben() {
  const neu = [], unterwegs = [];
  for (const t of offeneTische()) for (const z of zeilen(t)) (z.abgegeben ? unterwegs : neu).push({ ...z, tisch: t });
  // gleiche Sachen über alle Tische zusammenzählen, Notizen bleiben getrennt
  const zusammen = new Map();
  for (const z of neu) {
    const k = [z.allergie ? 1 : 0, z.artikel, z.name, z.notiz].join('|');
    const e = zusammen.get(k) || { ...z, menge: 0, tische: new Set() };
    e.menge += z.menge; e.tische.add(z.tisch); zusammen.set(k, e);
  }
  const alle = [...zusammen.values()].sort((a, b) => b.allergie - a.allergie || rang(a.artikel) - rang(b.artikel));
  const proTisch = (liste, ziel) => [...new Set(liste.map(z => z.tisch))].map(t => `
    <button class="wahl" data-a="geh" data-v="t/${t}${ziel}"><b style="min-width:70px;white-space:nowrap">Tisch ${t}</b><span>${liste.filter(z => z.tisch === t).sort((a, b) => rang(a.artikel) - rang(b.artikel))
      .map(z => `${z.menge}× ${esc(z.name)}${z.allergie ? ' <span class="allergie">(ALLERGIE' + (z.notiz ? ': ' + esc(z.notiz) : '') + ')</span>' : z.notiz ? ` (${esc(z.notiz)})` : ''}`).join(', ')}</span></button>`).join('');
  return `${kopf('Abgeben')}<main>
    ${alle.length ? `<div class="liste vorlesen">${alle.map(z => `<div class="zeile ${z.allergie ? 'kasten-rot' : ''}"><span class="menge zahl">${z.menge}</span>
        <span class="name">${esc(z.name)}${notiz(z)}${z.allergie ? `<span class="leise">Tisch ${[...z.tische].join(', ')}</span>` : ''}</span></div>`).join('')}</div>
      <h2>Neu, nach Tisch</h2><div class="liste">${proTisch(neu, '')}</div>`
    : '<p class="leise">Nichts Neues zum Abgeben.</p>'}
    ${unterwegs.length ? `<h2>Zum Bringen und Kassieren</h2><div class="liste">${proTisch(unterwegs, '/k')}</div>` : ''}
  </main><div class="unten">${alle.length ? '<button class="haupt" data-a="abgegeben">Alles abgegeben</button>' : ''}${nav('abgeben')}</div>`;
}

function auswahlZeilen(t) {
  return zeilen(t).filter(z => gewaehlt[z.id]).map(z => ({ ...z, menge: Math.min(gewaehlt[z.id], z.menge) }));
}
function seiteKassieren(t) {
  const z = zeilen(t).slice().sort((a, b) => rang(a.artikel) - rang(b.artikel));
  if (!z.length) return `${kopf('Tisch ' + t, '', 't/' + t)}<main><p class="leise">Hier ist nichts offen.</p></main>`;
  const a = z.filter(x => x.abgegeben), b = z.filter(x => !x.abgegeben);
  const wahl = auswahlZeilen(t);
  const zeile = x => {
    const n = Math.min(gewaehlt[x.id] || 0, x.menge);
    return `<div class="wahlzeile"><button class="wahl ${n ? 'an' : ''}" data-a="waehlen" data-v="${x.id}">
      <b class="zahl" style="min-width:58px">${x.menge > 1 ? `${n} von ${x.menge}` : n ? '✓' : '1×'}</b>
      <span class="name" style="flex:1">${esc(x.name)}${notiz(x)}</span><span class="zahl leise">${euro(x.preis)}</span></button>
      ${x.menge > 1 && n ? `<button class="rund" data-a="abwaehlen" data-v="${x.id}" aria-label="eins weniger">−</button>` : ''}</div>`;
  };
  const beide = a.length && b.length;
  return `${kopf('Tisch ' + t, `<span class="leise">offen</span> <b class="zahl">${euro(summe(z))}</b>`, 't/' + t)}<main>
    <p class="leise" style="margin-bottom:8px">Antippen, was dieser Gast zahlt.</p>
    <button class="breit" data-a="alles" style="margin-bottom:12px">${beide ? 'Alles Abgegebene auswählen' : 'Alles auswählen'}</button>
    ${a.length ? `<div class="liste">${a.map(zeile).join('')}</div>` : ''}
    ${b.length ? `<h2>Noch nicht abgegeben</h2><div class="liste">${b.map(zeile).join('')}</div>` : ''}
  </main><div class="fuss"><button class="haupt" data-a="zahlen" ${wahl.length ? '' : 'disabled'}>${wahl.length ? `<span class="zahl">${euro(summe(wahl))}</span> kassieren` : 'Nichts ausgewählt'}</button></div>`;
}

/* ---------- Statistik ---------- */
function auswerten(zahlungen) {
  const arten = new Map();
  let umsatz = 0, trinkgeld = 0, stueck = 0;
  for (const z of zahlungen) {
    umsatz += z.summe; trinkgeld += z.trinkgeld;
    for (const p of z.posten) {
      const e = arten.get(p.artikel) || { artikel: p.artikel, name: p.artikel === 'sonstiges' ? 'Sonstiges' : (ARTIKEL.get(p.artikel) || p).name, menge: 0, betrag: 0 };
      stueck += p.menge; e.menge += p.menge; e.betrag += p.menge * p.preis; arten.set(p.artikel, e);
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
  return [...m.values()].sort((a, b) => (PLATZ.get(a.id) ?? 999) - (PLATZ.get(b.id) ?? 999));
}
const tabelleVerkauft = (liste, betrag = true) => `<table><thead><tr class="leise"><th>Was</th><th>Stück</th>${betrag ? '<th>Betrag</th>' : ''}</tr></thead><tbody>${nachProdukt(liste).map(p => {
  const zeile = (name, e, k) => `<tr class="${k}"><td>${esc(name)}</td><td class="zahl">${k.includes('unter') ? e.menge : `<b>${e.menge}</b>`}</td>${betrag ? `<td class="zahl">${euro(e.betrag)}</td>` : ''}</tr>`;
  return zeile(p.name, p, p.sorten.length ? 'gruppe' : '') + p.sorten.map((s, i) => zeile(s.kurz, s, 'unter' + (i === p.sorten.length - 1 ? ' letzte' : ''))).join('');
}).join('')}</tbody></table>`;
function seiteAbend() {
  const heute = zeitraum === 'heute';
  const abende = eigeneAbende();
  const w = auswerten(heute ? S.zahlungen : abende.flatMap(a => a.zahlungen));
  const offen = offeneTische();
  const tabs = `<div class="reiter"><button data-a="zeitraum" data-v="heute" aria-pressed="${heute}">Dieser Abend</button><button data-a="zeitraum" data-v="alle" aria-pressed="${!heute}">Alle Abende</button></div>`;
  return `${kopf(esc(S.name), `<span class="leise">${heute ? datum(S.abend.start) : abende.length + (abende.length === 1 ? ' Abend' : ' Abende')}</span>`, '', tabs)}<main>
    <div class="werte">
      <div class="gross"><span class="leise">Umsatz für den Kassierer</span><b class="zahl">${euro(w.umsatz)}</b>
        ${heute && offen.length ? `<span class="notiz">Noch nicht kassiert: Tisch ${offen.join(', ')}</span>` : ''}</div>
      <div><span class="leise">Trinkgeld</span><b class="zahl">${euro(w.trinkgeld)}</b></div>
      <div><span class="leise">Verkaufte Stück</span><b class="zahl">${w.stueck}</b></div>
    </div>
    <div class="liste" style="margin-top:10px">
      <button data-a="code" data-v="${S.abend.start}" ${S.zahlungen.length ? '' : 'disabled'}>Meinen Abend für die Übersicht zeigen</button>
      <button data-a="geh" data-v="alle">Übersicht aller Bedienungen</button></div>
    <h2>Verkauft</h2>
    ${w.liste.length ? tabelleVerkauft(w.liste) : '<p class="leise">Noch nichts kassiert.</p>'}
    ${heute ? `${S.zahlungen.length ? `<h2>Letzte Zahlungen</h2><div class="liste">${S.zahlungen.slice(-5).reverse().map(z =>
      `<div class="zeile"><span class="name">Tisch ${z.tisch}, ${uhr(z.zeit)} Uhr<br><span class="zahl">${euro(z.summe)}</span></span><button data-a="storno" data-v="${z.id}">Zurücknehmen</button></div>`).join('')}</div>` : ''}
      <h2>Einstellungen</h2><div class="liste">
        <button data-a="ausverkauft">Ausverkauft markieren${Object.keys(S.aus).length ? ` (${Object.keys(S.aus).length})` : ''}</button>
        <button data-a="abendEnde">Abend beenden</button>
        <button class="gefahr" data-a="allesLoeschen">Alle Daten löschen</button></div>`
    : `<h2>Abende</h2><table><thead><tr class="leise"><th>Tag</th><th>Stück</th><th>Umsatz</th></tr></thead><tbody>${abende.slice().reverse().map(a => {
        const e = auswerten(a.zahlungen); return `<tr><td>${datum(a.start)}</td><td class="zahl">${e.stueck}</td><td class="zahl">${euro(e.umsatz)}</td></tr>`; }).join('')}</tbody></table>`}
  </main>${nav('abend')}`;
}

/* ---------- Übersicht aller Bedienungen ----------
   Die Handys sind nicht verbunden. Jede Bedienung zeigt ihren Abend als QR-Code (oder schickt ihn als Link),
   das andere Handy öffnet damit die App und merkt sich die Zahlen. Trinkgeld und Tische sind nicht dabei. */
const eigeneAbende = () => [...S.archiv, ...(S.abend ? [{ start: S.abend.start, name: S.name, stand: S.stand, zahlungen: S.zahlungen }] : [])];
function eigenerEintrag(a) {
  const w = auswerten(a.zahlungen);
  return { geraet: S.geraet, name: a.name || S.name, start: a.start, stand: a.stand || a.zahlungen[a.zahlungen.length - 1].zeit,
    umsatz: w.umsatz, mengen: Object.fromEntries(w.liste.map(e => [e.artikel, e.menge])) };
}
const alleAbende = () => [...eigeneAbende().filter(a => a.zahlungen.length).map(eigenerEintrag), ...Object.values(S.fremd)];
const personId = e => e.geraet + '|' + e.name.toLowerCase();
// Nach Mitternacht zählt noch zum Abend davor
const tagVon = e => { const d = new Date(e.start - 6 * 3600e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tagName = t => new Date(t + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const alsListe = mengen => Object.entries(mengen).map(([artikel, menge]) => ({ artikel, menge,
  name: artikel === 'sonstiges' ? 'Sonstiges' : (ARTIKEL.get(artikel) || { name: 'Nicht mehr auf der Karte' }).name }));

function personen(abende) {
  const m = new Map();
  for (const e of abende) {
    const id = personId(e);
    const p = m.get(id) || { id, name: e.name, eigen: e.geraet === S.geraet, umsatz: 0, stueck: 0, mengen: {}, abende: [] };
    p.umsatz += e.umsatz; p.abende.push(e);
    for (const [a, n] of Object.entries(e.mengen)) { p.mengen[a] = (p.mengen[a] || 0) + n; p.stueck += n; }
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
  return [...m.values()].sort((a, b) => (PLATZ.get(a.id) ?? 999) - (PLATZ.get(b.id) ?? 999));
}
const KRONE = '<svg class="krone" viewBox="0 0 24 18" aria-hidden="true"><path d="M2 17 0 4l6 5 6-9 6 9 6-5-2 13z"/></svg>';
const beste = r => r.leute.filter(l => l.menge === r.leute[0].menge);

let tagWahl = 'alle';
const gefiltert = () => alleAbende().filter(e => tagWahl === 'alle' || tagVon(e) === tagWahl);
function seiteAlle() {
  const tage = [...new Set(alleAbende().map(tagVon))].sort();
  if (!tage.includes(tagWahl)) tagWahl = 'alle';
  const leute = personen(gefiltert());
  const knopf = (v, text) => `<button data-a="tag" data-v="${v}" aria-pressed="${tagWahl === v}">${text}</button>`;
  return `${kopf('Alle Bedienungen', '', S.abend ? 'abend' : 'tische')}<main>
    ${tage.length > 1 ? `<div class="chips" style="margin-bottom:12px">${knopf('alle', 'Alle Abende')}${tage.map(t => knopf(t, tagName(t))).join('')}</div>` : ''}
    ${leute.length ? `<div class="werte">
      <div><span class="leise">Umsatz</span><b class="zahl">${euro(leute.reduce((s, p) => s + p.umsatz, 0))}</b></div>
      <div><span class="leise">Verkaufte Stück</span><b class="zahl">${leute.reduce((s, p) => s + p.stueck, 0)}</b></div></div>
    <h2>Bedienungen</h2><div class="liste">${leute.map(p => `<button class="wahl" data-a="person" data-v="${esc(p.id)}"><span class="name"><b>${esc(p.name)}</b><br>
      <span class="leise">${p.abende.length} ${p.abende.length === 1 ? 'Abend' : 'Abende'}</span></span>
      <span class="rechtsb zahl"><b>${p.stueck} Stück</b><br><span class="leise">${euro(p.umsatz)}</span></span></button>`).join('')}</div>
    <h2>Wer hat am meisten verkauft?</h2><div class="liste">${rangliste(leute).map(r => `<button class="wahl" data-a="rang" data-v="${esc(r.id)}"><span class="name"><b>${esc(r.name)}</b><br>
      <span class="leise zahl">${r.menge} insgesamt</span></span>
      <span class="rechtsb">${KRONE}${beste(r).map(l => esc(l.name)).join(', ')} <b class="zahl">${r.leute[0].menge}</b></span></button>`).join('')}</div>`
    : '<p>Noch keine Zahlen da.</p>'}
    <h2>Bedienung dazuholen</h2>
    <p class="leise">Die Bedienung öffnet „Mein Abend“ und tippt auf „Meinen Abend für die Übersicht zeigen“. Dann mit der Kamera von diesem Handy den Code scannen. Doppelt scannen macht nichts, es zählt der neueste Stand.</p>
    <button class="breit" style="margin-top:10px" data-a="einfuegen">Link einfügen</button>
    ${Object.keys(S.fremd).length ? '<button class="breit gefahr" style="margin-top:10px" data-a="uebersichtLeeren">Übersicht leeren</button>' : ''}
  </main>`;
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
    <h2>Abende</h2><div class="liste">${p.abende.slice().sort((a, b) => a.start - b.start).map(e => `<div class="zeile"><span class="name">${tagName(tagVon(e))}<br>
      <span class="leise">letzter Stand ${uhr(e.stand)} Uhr</span></span><span class="zahl">${euro(e.umsatz)}</span>${p.eigen ? `<button data-a="code" data-v="${e.start}">Code</button>` : ''}</div>`).join('')}</div>
    <div class="knoepfe">${p.eigen ? '' : `<button class="gefahr" data-a="personWeg" data-v="${esc(p.id)}">Entfernen</button>`}<button class="haupt" data-a="zu">Fertig</button></div>`);
}

/* Der Abend als Text im Link: 1.Handy.Beginn.Stand.Umsatz.Name.Artikel-Artikel */
const b36 = n => Math.round(n).toString(36);
function kuerzel(id) {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return (h % 46656).toString(36).padStart(3, '0');
}
const KUERZEL = new Map([...REIHENFOLGE, 'sonstiges'].map(id => [kuerzel(id), id]));
function codeLink(e) {
  const artikel = Object.entries(e.mengen).map(([a, n]) => kuerzel(a) + b36(n)).join('-');
  return location.href.split(/[?#]/)[0] + '#dazu/' + ['1', e.geraet, b36(e.start / 1000), b36(e.stand / 1000), b36(e.umsatz), encodeURIComponent(e.name.replace(/\./g, ' ').trim()), artikel].join('.');
}
function codeLesen(text) {
  const m = /dazu\/1\.([a-z0-9]{8})\.([a-z0-9]{5,7})\.([a-z0-9]{5,7})\.([a-z0-9]{1,6})\.([^.\s]{1,200})\.((?:[a-z0-9]{4,6})(?:-[a-z0-9]{4,6})*)/.exec(text);
  if (!m) return null;
  const zahl = t => parseInt(t, 36);
  let name;
  try { name = decodeURIComponent(m[5]).slice(0, 30); } catch (_) { return null; }
  const mengen = {};
  for (const t of m[6].split('-')) { const k = t.slice(0, 3), id = KUERZEL.get(k) || '?' + k; mengen[id] = (mengen[id] || 0) + zahl(t.slice(3)); }
  return { geraet: m[1], start: zahl(m[2]) * 1000, stand: zahl(m[3]) * 1000, umsatz: zahl(m[4]), name, mengen };
}
function uebernehmen(text) {
  const e = codeLesen(text);
  if (!e) return melden('Code nicht lesbar', 'Bitte nochmal scannen oder den Link neu schicken lassen.');
  if (e.geraet === S.geraet) return melden('Das bist du selbst', 'Deine eigenen Abende sind in der Übersicht schon dabei.');
  const k = e.geraet + '-' + e.start, alt = S.fremd[k];
  if (alt && alt.stand > e.stand) return melden('Schon neuer da', `Von ${esc(e.name)} ist für diesen Abend schon ein neuerer Stand in der Übersicht.`);
  aendern(() => { S.fremd[k] = e; }, `${e.name}, ${tagName(tagVon(e))}: übernommen`);
}
function linkAnnehmen() {
  const text = location.hash;
  try { history.replaceState(null, '', '#alle'); } catch (_) { location.hash = 'alle'; }
  zeichnen(); uebernehmen(text);
}

let teilLink = '';
function fensterCode(start) {
  const a = eigeneAbende().find(a => a.start === start);
  if (!a || !a.zahlungen.length) return;
  const e = eigenerEintrag(a), offline = location.protocol !== 'https:';
  teilLink = codeLink(e);
  const bild = qrSvg(teilLink);
  fenster(() => `<h1>${esc(e.name)}, ${tagName(tagVon(e))}</h1>
    <p>Das Handy mit der Übersicht scannt diesen Code mit der normalen Kamera.</p><div class="qr">${bild}</div>
    <p class="leise">Im Code stehen Name, Umsatz (${euro(e.umsatz)}) und Stückzahlen. Dein Trinkgeld steht nicht drin.</p>
    ${offline ? '<p class="notiz" style="margin-top:8px">Scannen klappt erst, wenn die App im Internet liegt. Zum Testen geht der Link.</p>' : ''}
    <div class="knoepfe"><button data-a="teilen">Link schicken</button><button class="haupt" data-a="zu">Fertig</button></div>`);
}
async function teilen() {
  const link = teilLink;
  if (navigator.share) { try { await navigator.share({ title: 'Mein Abend', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(link); melden('Link kopiert', 'Du kannst ihn jetzt verschicken oder in der Übersicht unter „Link einfügen“ eintragen.'); }
  catch (_) { fenster(() => `<h1>Link kopieren</h1><input readonly value="${esc(link)}"><div class="knoepfe"><button class="haupt" data-a="zu">Fertig</button></div>`); }
}

/* ---------- Fenster ---------- */
const dlg = $('#dlg');
let dlgZeichnen = null;
function fenster(fn) { dlgZeichnen = fn; dlg.innerHTML = fn(); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
const neuZeichnen = () => { if (dlg.open && dlgZeichnen) dlg.innerHTML = dlgZeichnen(); };
const aufraeumen = () => { dlg.innerHTML = ''; dlgZeichnen = null; bestaetigt = null; };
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
    const n = neueMenge(t, x => x === a.id);
    return `<div class="wahlzeile"><button class="wahl ${n ? 'an' : ''}" data-a="plus" data-v="${a.id}" ${S.aus[a.id] ? 'disabled' : ''}><b class="zahl" style="min-width:34px">${n ? n + '×' : ''}</b>
      <span style="flex:1">${esc(a.kurz)}</span><span class="zahl leise">${S.aus[a.id] ? 'ausverkauft' : euro(a.preis)}</span></button>
      ${n ? `<button class="rund" data-a="minus" data-v="${a.id}" aria-label="eins weniger">−</button>` : ''}</div>`;
  }).join('')}</div><button class="haupt breit" data-a="zu">Fertig</button>`);
}

let N = null; // Notiz in Arbeit
function fensterNotiz(t, id) {
  const z = zeilen(t).find(z => z.id === id);
  if (!z) return;
  N = { t, id, menge: 1, max: z.menge, text: z.notiz, allergie: z.allergie };
  fenster(() => `<h1>Notiz zu ${esc(z.name)}</h1>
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
function fensterZahlen(t) {
  const posten = auswahlZeilen(t);
  if (!posten.length) return;
  const s = summe(posten);
  Z = { t, posten, summe: s };
  const glatt = [...new Set([Math.ceil(s / 100) * 100, Math.ceil(s / 100) * 100 + 100, Math.ceil(s / 500) * 500])].filter(x => x > s).sort((a, b) => a - b).slice(0, 3);
  fenster(() => `<div class="summe"><span>Tisch ${t}, zu zahlen</span><b class="zahl">${euro(s)}</b></div>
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
  fenster(() => `<h1>Ausverkauft markieren</h1><p class="leise" style="margin-bottom:12px">Gilt nur auf diesem Handy.</p>
    <div class="chips">${[...ARTIKEL.values()].map(a => `<button data-a="aus" data-v="${a.id}" aria-pressed="${!!S.aus[a.id]}">${esc(a.name)}</button>`).join('')}</div>
    <button class="haupt breit" data-a="zu">Fertig</button>`);
}

/* ---------- Meldung mit Rückgängig ---------- */
let toastUhr = 0;
function toast(text) {
  clearTimeout(toastUhr);
  $('#toast').innerHTML = `<span>${esc(text)}</span><button data-a="rueckgaengig">Rückgängig</button>`;
  $('#toast').hidden = false;
  toastUhr = setTimeout(toastWeg, 7000);
}
function toastWeg() { clearTimeout(toastUhr); $('#toast').hidden = true; vorher = null; }

/* ---------- Aktionen ---------- */
const tischJetzt = () => Number(weg_()[1]);
const AKTION = {
  geh: v => geh(v),
  zu: () => zu(),
  ja: () => { const f = bestaetigt; zu(); if (f) f(); },
  rueckgaengig: () => { if (!vorher) return; S = JSON.parse(vorher); speichern(); toastWeg(); gewaehlt = {}; zeichnen(); },

  abendStarten: () => {
    const name = $('#name').value.trim() || 'Bedienung';
    aendern(() => { S.name = name; S.abend = { start: Date.now() }; });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    wachBleiben();
    geh('tische');
  },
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
  plus: v => { const a = ARTIKEL.get(v); aendern(() => dazu(tischJetzt(), { artikel: a.id, name: a.name, preis: a.preis })); neuZeichnen(); },
  minus: v => { aendern(() => einsWeniger(tischJetzt(), v)); neuZeichnen(); },
  auswahl: v => fensterAuswahl(tischJetzt(), v),
  zeilePlus: v => aendern(() => { const z = zeilen(tischJetzt()).find(z => z.id === Number(v)); if (z) z.menge++; }),
  zeileMinus: v => {
    const t = tischJetzt(), z = zeilen(t).find(z => z.id === Number(v));
    if (z) aendern(() => weg(t, z.id), z.menge === 1 || z.abgegeben ? `1 ${z.name} gelöscht` : '');
  },
  leeren: () => {
    const t = tischJetzt();
    frage(`Tisch ${t} leeren?`, `Offen sind ${euro(summe(zeilen(t)))}. Das wird gelöscht und nicht als verkauft gezählt.`, 'Leeren',
      () => { aendern(() => { delete S.tische[t]; }, `Tisch ${t} geleert`); });
  },

  notiz: v => fensterNotiz(tischJetzt(), Number(v)),
  schnellnotiz: v => {
    const teile = $('#notiztext').value.split(',').map(s => s.trim()).filter(Boolean);
    N.text = (teile.includes(v) ? teile.filter(s => s !== v) : [...teile, v]).join(', ');
    neuZeichnen();
  },
  allergie: () => { N.text = $('#notiztext').value; N.allergie = !N.allergie; neuZeichnen(); },
  notizMenge: v => { N.text = $('#notiztext').value; N.menge = Math.max(1, Math.min(N.max, N.menge + Number(v))); neuZeichnen(); },
  notizFertig: () => {
    const text = $('#notiztext').value.trim(), n = N;
    aendern(() => {
      const z = zeilen(n.t).find(z => z.id === n.id);
      if (!z) return;
      const neu = { ...z, notiz: text, allergie: n.allergie };
      if (neu.notiz === z.notiz && neu.allergie === z.allergie) return;
      weg(n.t, z.id, n.menge);
      dazu(n.t, neu, n.menge);
    });
    zu();
  },

  sonstiges: () => fensterSonstiges(),
  sonstigesFertig: () => {
    const name = $('#sname').value.trim() || 'Sonstiges', preis = cent($('#spreis').value);
    if (!preis) { $('#sfehler').textContent = 'Betrag bitte wie 3,50 eingeben.'; return; }
    aendern(() => dazu(tischJetzt(), { artikel: 'sonstiges', name, preis }));
    zu();
  },

  abgegeben: () => aendern(() => {
    for (const t of offeneTische()) {
      const alt = S.tische[t];
      S.tische[t] = alt.filter(z => z.abgegeben);
      for (const z of alt) if (!z.abgegeben) dazu(t, { ...z, abgegeben: true }, z.menge);
    }
  }, 'Abgegeben'),

  waehlen: v => {
    const z = zeilen(tischJetzt()).find(z => z.id === Number(v));
    if (!z) return;
    const n = Math.min(gewaehlt[z.id] || 0, z.menge);
    gewaehlt[z.id] = z.menge === 1 ? (n ? 0 : 1) : Math.min(n + 1, z.menge);
    zeichnen();
  },
  abwaehlen: v => { gewaehlt[v] = Math.max(0, (gewaehlt[v] || 0) - 1); zeichnen(); },
  alles: () => {
    const z = zeilen(tischJetzt()), a = z.filter(x => x.abgegeben);
    gewaehlt = Object.fromEntries((a.length ? a : z).map(x => [x.id, x.menge]));
    zeichnen();
  },
  zahlen: () => fensterZahlen(tischJetzt()),
  gibt: v => { $('#gibt').value = eingabe(Number(v)); rechnen(); },
  macht: v => { $('#macht').value = eingabe(Number(v)); rechnen(); },
  stimmtSo: () => { const g = cent($('#gibt').value); if (g !== null && g >= Z.summe) { $('#macht').value = eingabe(g); rechnen(); } else $('#gibt').focus(); },
  bezahlt: () => {
    if (!Z || !Z.ok) return;
    const z = Z; Z = null; gewaehlt = {};
    zu();
    aendern(() => {
      for (const p of z.posten) weg(z.t, p.id, p.menge);
      S.zahlungen.push({ id: S.nr++, zeit: Date.now(), tisch: z.t, summe: z.summe, trinkgeld: z.trinkgeld,
        posten: z.posten.map(({ artikel, name, preis, menge, notiz, allergie }) => ({ artikel, name, preis, menge, notiz, allergie })) });
    }, `Tisch ${z.t}: ${euro(z.summe)} bezahlt`);
    if (!zeilen(z.t).length) geh('tische');
  },
  storno: v => {
    const z = S.zahlungen.find(z => z.id === Number(v));
    if (!z) return;
    frage('Zahlung zurücknehmen?', `${euro(z.summe)} von Tisch ${z.tisch}. Die Sachen stehen dann wieder offen am Tisch.`, 'Zurücknehmen', () => aendern(() => {
      S.zahlungen = S.zahlungen.filter(x => x.id !== z.id);
      for (const p of z.posten) dazu(z.tisch, { ...p, abgegeben: true }, p.menge);
    }, 'Zahlung zurückgenommen'));
  },

  zeitraum: v => { zeitraum = v; zeichnen(); },
  code: v => fensterCode(Number(v)),
  teilen: () => teilen(),
  tag: v => { tagWahl = v; zeichnen(); },
  rang: v => fensterRang(v),
  person: v => fensterPerson(v),
  personWeg: v => {
    const p = personen(alleAbende()).find(p => p.id === v);
    if (p) frage(`${esc(p.name)} entfernen?`, 'Nur aus dieser Übersicht. Auf dem anderen Handy bleibt alles da, der Code kann nochmal gescannt werden.', 'Entfernen',
      () => aendern(() => { for (const k of Object.keys(S.fremd)) if (personId(S.fremd[k]) === v) delete S.fremd[k]; }, `${p.name} entfernt`));
  },
  uebersichtLeeren: () => frage('Übersicht leeren?', 'Die Zahlen der anderen Bedienungen verschwinden von diesem Handy. Deine eigenen Abende bleiben.', 'Leeren',
    () => aendern(() => { S.fremd = {}; }, 'Übersicht geleert')),
  einfuegen: () => fenster(() => `<h1>Link einfügen</h1><label class="feld" for="link">Den Link, den dir die Bedienung geschickt hat</label><input id="link" autocomplete="off">
    <p class="hinweis" id="lfehler"></p><div class="knoepfe"><button data-a="zu">Abbrechen</button><button class="haupt" data-a="einfuegenFertig">Dazu</button></div>`),
  einfuegenFertig: () => { const t = $('#link').value; if (!codeLesen(t)) { $('#lfehler').textContent = 'Das ist kein Link aus der App.'; return; } zu(); uebernehmen(t); },
  ausverkauft: () => fensterAus(),
  aus: v => { aendern(() => { if (S.aus[v]) delete S.aus[v]; else S.aus[v] = true; }); neuZeichnen(); },
  abendEnde: () => {
    const offen = offeneTische();
    if (offen.length) return melden('Noch offene Tische', `Tisch ${offen.join(', ')} erst kassieren oder leeren.`);
    const start = S.abend.start, verkauft = S.zahlungen.length;
    frage('Abend beenden?', `Umsatz ${euro(auswerten(S.zahlungen).umsatz)}. Rechne am besten vorher mit dem Kassierer ab. Der Abend bleibt unter „Alle Abende“ gespeichert.`, 'Beenden', () => {
      aendern(() => {
        if (S.zahlungen.length) S.archiv.push({ start, name: S.name, stand: Date.now(), zahlungen: S.zahlungen });
        S.zahlungen = []; S.aus = {}; S.abend = null;
      });
      zeitraum = 'heute'; scrollTo(0, 0);
      if (verkauft) fensterCode(start);
    });
  },
  allesLoeschen: () => frage('Wirklich alles löschen?', 'Alle Abende, Zahlungen, offenen Tische und die Übersicht auf diesem Handy sind dann weg. Das lässt sich nicht rückgängig machen.', 'Alles löschen',
    () => { aendern(() => { S = leer(); }); geh('tische'); }),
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
let letzterTisch = weg_()[1];
window.addEventListener('hashchange', () => {
  zu(); gewaehlt = {};
  if (weg_()[0] === 'dazu') return linkAnnehmen();
  // Jeder andere Tisch startet wieder bei den Getränken
  const t = weg_()[1];
  if (t && t !== letzterTisch) { reiter = 0; letzterTisch = t; }
  zeichnen(); scrollTo(0, 0);
});
window.addEventListener('storage', e => { if (e.key === SCHLUESSEL) { S = laden(); toastWeg(); zeichnen(); } });

/* ---------- Bildschirm anlassen, offline ---------- */
let wach = null;
async function wachBleiben() {
  if (!('wakeLock' in navigator) || !S.abend || document.visibilityState !== 'visible' || (wach && !wach.released)) return;
  try { wach = await navigator.wakeLock.request('screen'); } catch (_) {}
}
document.addEventListener('visibilitychange', wachBleiben);
document.addEventListener('click', wachBleiben);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

if (weg_()[0] === 'dazu') linkAnnehmen(); else zeichnen();
wachBleiben();
