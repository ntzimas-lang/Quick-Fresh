// Ελέγχει ότι κάθε tr('ελληνικό κείμενο') έχει αγγλική μετάφραση στο i18n-gr-en.js. Αποτυγχάνει το build αν λείπει κάποια.
import fs from 'fs';
import path from 'path';
const src = path.resolve('src');
const en = fs.readFileSync(path.join(src, 'i18n-gr-en.js'), 'utf8');
const have = new Set([...en.matchAll(/^ {2}'((?:[^'\\]|\\.)*)':/gm)].map((m) => m[1]));
const missing = new Map();
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const f = path.join(d, e.name);
  if (e.isDirectory()) return walk(f);
  if (!/\.jsx?$/.test(e.name) || /i18n/.test(e.name)) return;
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)) {
    if (/[Α-Ωα-ωά-ώ]/.test(m[1]) && !have.has(m[1])) { if (!missing.has(f)) missing.set(f, new Set()); missing.get(f).add(m[1]); }
  }
});
walk(src);
if (missing.size) {
  console.error('\n✗ Λείπουν αγγλικές μεταφράσεις (i18n-gr-en.js):');
  missing.forEach((set, f) => { console.error(' ' + path.relative(src, f)); set.forEach((k) => console.error('    - ' + k)); });
  process.exit(1);
}
console.log('✓ i18n: όλα τα tr() έχουν αγγλική μετάφραση');
