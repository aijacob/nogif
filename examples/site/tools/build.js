// Pretends to bundle a small web site.
import { c, print, progress } from './lib.js';

const rows = [['index.html', '2.1 kB', '0.9 kB'], ['app.js', '48.3 kB', '14.2 kB'], ['styles.css', '11.6 kB', '3.1 kB']];
const widths = [12, 8, 8];
const line = (l, m, r) => c.gray(l + widths.map((w) => '\u2500'.repeat(w + 2)).join(m) + r);
const bar = c.gray('\u2502');
const row = (cells, paint = (s) => s) => bar + cells.map((cell, i) => ' ' + paint(i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]), i) + ' ').join(bar) + bar;

await progress('Bundling', 1300, `${c.green('\u2714')} Bundled 3 files`);
print(line('\u250c', '\u252c', '\u2510'));
print(row(['File', 'Size', 'Gzip'], (s) => c.bold(s)));
print(line('\u251c', '\u253c', '\u2524'));
for (const r of rows) print(row(r, (s, i) => (i === 2 ? c.green(s) : s)));
print(line('\u2514', '\u2534', '\u2518'));
