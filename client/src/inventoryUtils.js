// Απογραφή: καθαρές συναρτήσεις (ποσότητες, σύνολα, εξαγωγές).
export const isKg = (u) => ['ΚΙΛ', 'KG', 'ΚΓ', 'ΚΙΛΑ'].includes(String(u || '').trim().toUpperCase());
export const isLt = (u) => ['ΛΙΤ', 'ΛΙΤΡΑ', 'LT', 'L'].includes(String(u || '').trim().toUpperCase());
export const r3 = (n) => Math.round(n * 1000) / 1000;
export const r2 = (n) => Math.round(n * 100) / 100;
export const monthKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
export const prevMonth = (m) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 2, 1); return monthKey(d); };
export const cmpCode = (a, b) => String(a).localeCompare(String(b), 'el', { numeric: true });

// Ασφαλής υπολογισμός πράξεων (+ - * / και παρενθέσεις), χωρίς eval. Κόμμα ή τελεία. Κενό = null, άκυρο ή αρνητικό = NaN.
export function parseQty(input) {
  const s = String(input == null ? '' : input).trim().replace(/,/g, '.').replace(/\s/g, '');
  if (s === '') return null;
  if (!/^[0-9.+\-*/()]+$/.test(s)) return NaN;
  let i = 0;
  const peek = () => s[i];
  function num() {
    const st = i; while (i < s.length && /[0-9.]/.test(s[i])) i++;
    const t = s.slice(st, i); if (!t || (t.match(/\./g) || []).length > 1) throw new Error('n');
    return parseFloat(t);
  }
  function factor() {
    if (peek() === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('p'); i++; return v; }
    if (peek() === '-') { i++; return -factor(); }
    return num();
  }
  function term() { let v = factor(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const f = factor(); v = o === '*' ? v * f : v / f; } return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const t = term(); v = o === '+' ? v + t : v - t; } return v; }
  try { const v = expr(); if (i !== s.length || !Number.isFinite(v) || v < 0) return NaN; return r3(v); } catch (e) { return NaN; }
}

// lines: { [roomId]: { [code]: qty } }, negRooms: { [roomId]: true }
export function totalOf(code, lines, negRooms) {
  let t = 0;
  Object.keys(lines).forEach((rid) => { const q = lines[rid][code]; if (q !== undefined) t += (negRooms[rid] ? -1 : 1) * q; });
  return r3(t);
}
export function allTotals(lines, negRooms) {
  const out = {};
  Object.keys(lines).forEach((rid) => Object.keys(lines[rid]).forEach((code) => { out[code] = (out[code] || 0) + (negRooms[rid] ? -1 : 1) * lines[rid][code]; }));
  Object.keys(out).forEach((c) => { out[c] = r3(out[c]); });
  return out;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Ετικέτες ραφιού (HTML έτοιμο για εκτύπωση). sections: [[όνομα δωματίου, [είδη ERP]]]
export function labelsHtml(title, sections, jsBarcodeSrc, T) {
  const label = (x, rn) => '<div class="l">' + (rn ? '<div class="r">' + esc(rn) + '</div>' : '') + '<div class="d">' + esc(x.description) + '</div>'
    + '<svg class="bc" jsbarcode-value="' + esc(x.code) + '" jsbarcode-format="CODE128" jsbarcode-height="42" jsbarcode-width="1.6" jsbarcode-fontsize="13" jsbarcode-margin="0" jsbarcode-font="monospace"></svg>'
    + '<div class="u">' + esc(x.unit) + '</div></div>';
  const body = sections.map(([n, xs]) => '<section>' + (n ? '<h2>' + esc(title) + ' · ' + esc(n) + ' <small>' + xs.length + ' ' + T.labels + '</small></h2>' : '') + '<div class="g">' + xs.map((x) => label(x, n)).join('') + '</div></section>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(T.title) + '</title><style>@page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}section+section{break-before:page}h2{font-size:13pt;margin:0 0 3mm}h2 small{font-weight:400;color:#666;font-size:9pt}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:2mm}.l{border:1px dashed #999;padding:2mm;text-align:center;break-inside:avoid}.r{font-size:8pt;color:#555}.d{font-size:9pt;font-weight:700;height:2.6em;overflow:hidden}.u{font-size:8pt;color:#555}svg{max-width:100%}</style></head><body>' + body
    + '<script>' + jsBarcodeSrc + '</script><script>window.onload=function(){try{JsBarcode(".bc").init()}catch(e){}}</script></body></html>';
}
