'use strict';
// Erzeugt QR-Codes als SVG, ohne Internet. Verfahren nach ISO 18004: Byte-Modus, Fehlerkorrektur L.
const qrSvg = (() => {
  const ECC = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
  const BLOECKE = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
  const MASKEN = [
    (x, y) => (x + y) % 2, (x, y) => y % 2, (x, y) => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3,
    (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2,
  ];
  const bit = (z, i) => ((z >>> i) & 1) !== 0;

  function rohBits(v) {
    let r = (16 * v + 128) * v + 64;
    if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
    return r;
  }
  const datenBytes = v => Math.floor(rohBits(v) / 8) - ECC[v - 1] * BLOECKE[v - 1];

  function mal(a, b) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((b >>> i) & 1) * a; }
    return z;
  }
  function teiler(grad) {
    const t = new Array(grad).fill(0); t[grad - 1] = 1;
    let w = 1;
    for (let i = 0; i < grad; i++) {
      for (let j = 0; j < grad; j++) { t[j] = mal(t[j], w); if (j + 1 < grad) t[j] ^= t[j + 1]; }
      w = mal(w, 2);
    }
    return t;
  }
  function rest(daten, t) {
    const r = t.map(() => 0);
    for (const b of daten) { const f = b ^ r.shift(); r.push(0); t.forEach((k, i) => { r[i] ^= mal(k, f); }); }
    return r;
  }

  function codewoerter(text) {
    const bytes = [...new TextEncoder().encode(text)];
    let v = 1;
    while (v <= 40 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > datenBytes(v) * 8) v++;
    if (v > 40) throw new Error('Text zu lang für einen QR-Code');
    const bits = [], dazu = (wert, n) => { for (let i = n - 1; i >= 0; i--) bits.push((wert >>> i) & 1); };
    dazu(4, 4); dazu(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => dazu(b, 8));
    const platz = datenBytes(v) * 8;
    dazu(0, Math.min(4, platz - bits.length)); dazu(0, (8 - bits.length % 8) % 8);
    for (let p = 0xEC; bits.length < platz; p ^= 0xEC ^ 0x11) dazu(p, 8);
    const daten = [];
    for (let i = 0; i < bits.length; i += 8) daten.push(parseInt(bits.slice(i, i + 8).join(''), 2));

    const n = BLOECKE[v - 1], e = ECC[v - 1], roh = Math.floor(rohBits(v) / 8);
    const kurze = n - roh % n, laenge = Math.floor(roh / n), t = teiler(e), bloecke = [];
    for (let i = 0, k = 0; i < n; i++) {
      const d = daten.slice(k, k + laenge - e + (i < kurze ? 0 : 1)); k += d.length;
      const r = rest(d, t);
      if (i < kurze) d.push(0);
      bloecke.push(d.concat(r));
    }
    const aus = [];
    for (let i = 0; i < bloecke[0].length; i++) bloecke.forEach((b, j) => { if (i !== laenge - e || j >= kurze) aus.push(b[i]); });
    return { v, aus };
  }

  function strafe(m) {
    const g = m.length;
    let s = 0, dunkel = 0;
    const reihe = holen => {
      for (let a = 0; a < g; a++) {
        let z = '';
        for (let b = 0; b < g; b++) z += holen(a, b) ? '1' : '0';
        for (const l of z.match(/0{5,}|1{5,}/g) || []) s += l.length - 2;
        for (const muster of ['00001011101', '10111010000']) for (let i = z.indexOf(muster); i >= 0; i = z.indexOf(muster, i + 1)) s += 40;
      }
    };
    reihe((a, b) => m[a][b]); reihe((a, b) => m[b][a]);
    for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) {
      if (m[y][x]) dunkel++;
      if (x + 1 < g && y + 1 < g && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) s += 3;
    }
    return s + Math.floor(Math.abs(dunkel * 20 - g * g * 10) / (g * g)) * 10;
  }

  function matrix(text) {
    const { v, aus } = codewoerter(text), g = v * 4 + 17;
    const m = Array.from({ length: g }, () => new Array(g).fill(false)), fest = m.map(r => r.slice());
    const setze = (x, y, d) => { m[y][x] = d; fest[y][x] = true; };

    for (let i = 0; i < g; i++) { setze(6, i, i % 2 === 0); setze(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [g - 4, 3], [3, g - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < g && y >= 0 && y < g) setze(x, y, d !== 2 && d !== 4);
    }
    if (v > 1) {
      const n = Math.floor(v / 7) + 2, schritt = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, pos = [6];
      for (let p = g - 7; pos.length < n; p -= schritt) pos.splice(1, 0, p);
      pos.forEach((x, i) => pos.forEach((y, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setze(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }));
    }
    const format = maske => {
      const d = (1 << 3) | maske;
      let r = d;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412;
      for (let i = 0; i <= 5; i++) setze(8, i, bit(b, i));
      setze(8, 7, bit(b, 6)); setze(8, 8, bit(b, 7)); setze(7, 8, bit(b, 8));
      for (let i = 9; i < 15; i++) setze(14 - i, 8, bit(b, i));
      for (let i = 0; i < 8; i++) setze(g - 1 - i, 8, bit(b, i));
      for (let i = 8; i < 15; i++) setze(8, g - 15 + i, bit(b, i));
      setze(8, g - 8, true);
    };
    format(0);
    if (v >= 7) {
      let r = v;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      const b = (v << 12) | r;
      for (let i = 0; i < 18; i++) { const x = g - 11 + i % 3, y = Math.floor(i / 3); setze(x, y, bit(b, i)); setze(y, x, bit(b, i)); }
    }
    let i = 0;
    for (let rechts = g - 1; rechts >= 1; rechts -= 2) {
      if (rechts === 6) rechts = 5;
      for (let k = 0; k < g; k++) for (let j = 0; j < 2; j++) {
        const x = rechts - j, y = ((rechts + 1) & 2) === 0 ? g - 1 - k : k;
        if (!fest[y][x] && i < aus.length * 8) { m[y][x] = bit(aus[i >>> 3], 7 - (i & 7)); i++; }
      }
    }
    const maskieren = f => { for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) if (!fest[y][x] && f(x, y) === 0) m[y][x] = !m[y][x]; };
    let beste = 0, wenig = Infinity;
    MASKEN.forEach((f, k) => { maskieren(f); format(k); const s = strafe(m); if (s < wenig) { wenig = s; beste = k; } maskieren(f); });
    maskieren(MASKEN[beste]); format(beste);
    return m;
  }

  return text => {
    const m = matrix(text), g = m.length + 8;
    let d = '';
    m.forEach((r, y) => r.forEach((an, x) => { if (an) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
    return `<svg viewBox="0 0 ${g} ${g}" shape-rendering="crispEdges" role="img" aria-label="QR-Code"><path fill="#fff" d="M0 0h${g}v${g}H0z"/><path fill="#000" d="${d}"/></svg>`;
  };
})();
