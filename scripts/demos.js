// Makes every picture in the README again from the tapes in examples/.
//
//   npm run demos          make them all again
//   npm run demos:check    fail if a tape now prints something different,
//                          or if the theme picture is no longer up to date
//
// This is nogif used on itself: the README can only show what really happens.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli.js';
import { record, render, themeNames, THEMES } from '../src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const examples = path.join(root, 'examples');
const checking = process.argv.includes('--check');

// The same few lines for every theme. Nothing is run: lines starting with >
// are only printed, so this picture is the same on every machine.
const THEME_TAPE = String.raw`
@size 36xauto
@window plain
@end-prompt off
> \e[1;35m$\e[0m \e[1mnpm test\e[0m
> \e[32m✓\e[0m cart.test.js       \e[2m12 tests\e[0m
> \e[32m✓\e[0m checkout.test.js   \e[2m 8 tests\e[0m
> \e[31m✗\e[0m invoice.test.js    \e[33m 1 failed\e[0m
> \e[34m→\e[0m report in \e[36mcoverage/index.html\e[0m
`;

/** One picture with every single-palette theme side by side. */
async function themeGallery() {
  const recording = await record(THEME_TAPE, { cwd: examples });
  const names = themeNames().filter((name) => THEMES[name]);
  const perRow = 3;
  const gap = 14;
  let cellW = 0;
  let cellH = 0;
  const stills = names.map((name) => {
    const svg = render(recording, { theme: name, static: true, title: name, cursor: false });
    const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
    cellW = Number(m[1]);
    cellH = Number(m[2]);
    return svg.trim();
  });
  const rows = Math.ceil(names.length / perRow);
  const W = perRow * cellW + (perRow - 1) * gap;
  const H = rows * cellH + (rows - 1) * gap;
  let body = '';
  stills.forEach((svg, i) => {
    const x = (i % perRow) * (cellW + gap);
    const y = Math.floor(i / perRow) * (cellH + gap);
    body += svg.replace('<svg ', `<svg x="${x}" y="${y}" `);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="The same terminal output in each of the ${names.length} themes">`
    + `<title>The ${names.length} themes of nogif</title>${body}</svg>\n`;
}

const galleryFile = path.join(root, 'assets', 'themes.svg');
const gallery = await themeGallery();
let failed = 0;

if (checking) {
  failed = await main(['check', 'examples'], { cwd: root });
  const current = fs.existsSync(galleryFile) ? fs.readFileSync(galleryFile, 'utf8') : '';
  if (current !== gallery) {
    console.log('stale    assets/themes.svg  Run "npm run demos" to make it again.');
    failed = failed || 1;
  } else console.log('fresh    assets/themes.svg');
} else {
  const tapes = fs.readdirSync(examples).filter((f) => f.endsWith('.tape')).sort();
  for (const tape of tapes) {
    const code = await main([path.join('examples', tape)], { cwd: root });
    if (code !== 0) failed = code;
    console.log('');
  }
  fs.writeFileSync(galleryFile, gallery);
  console.log(`Wrote assets/themes.svg (${Math.round(gallery.length / 1024)} KB)`);
}
process.exitCode = failed;
