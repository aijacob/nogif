import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../src/timeline.js';
import { renderSvg, escapeXml } from '../src/svg.js';
import { render, makeMeta, readMeta } from '../src/index.js';
import { themeNames } from '../src/themes.js';
import { parseXml } from '../support/xml.js';

const E = '\x1b[';
const o = (t, data) => ({ t, type: 'o', data });
const base = (events, extra = {}) => ({ cols: 40, rows: null, events, duration: 4, title: 'demo', ...extra });
const draw = (events, options = {}, extra = {}) => renderSvg(buildTimeline(base(events, extra)), options);

const BUSY = [
  o(0, `${E}1;35m$${E}0m `), o(0.2, 'n'), o(0.3, 'p'), o(0.4, 'm test\r\n'),
  o(1, `${E}32m\u2714${E}0m 12 passed ${E}2m(0.4s)${E}0m\r\n`),
  o(1.2, `${E}44;97m INFO ${E}0m \u65e5\u672c\u8a9e \u{1f680} caf\u00e9\r\n`),
  o(1.4, '\u250c\u2500\u2500\u2510\r\n\u2502ok\u2502\r\n\u2514\u2500\u2500\u2518\r\n'),
  o(1.6, `${E}38;5;208morange${E}0m ${E}38;2;1;2;3mrgb${E}0m ${E}4munder${E}0m ${E}9mstrike${E}0m ${E}3mital${E}0m ${E}7minv${E}0m\r\n`),
  o(1.8, '\u2588\u2588\u2588\u2591\u2591 60%\r\n'),
  { t: 1, type: 'caption', text: 'Run the tests' },
  { t: 1.9, type: 'highlight', pattern: '12 passed', until: 3 },
];

test('writes well-formed XML with one root and unique ids', () => {
  for (const options of [{}, { static: true }, { theme: 'dracula' }, { window: 'none' }, { window: 'plain', loop: false }, { progress: false, cursor: false }]) {
    const svg = draw(BUSY, options);
    const { elements } = parseXml(svg);
    assert.equal(elements[0].name, 'svg');
    assert.match(elements[0].attrs.viewBox, /^0 0 [\d.]+ [\d.]+$/);
    assert.equal(elements[0].attrs.role, 'img');
  }
});

test('needs nothing from outside the file and runs no code', () => {
  const svg = draw(BUSY);
  const withoutNamespace = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
  for (const banned of ['http', '<script', 'javascript:', '@import', '<foreignObject', '<animate', '<set ', '<image', 'url(h', 'url("h', 'onload', 'onclick', '<a ']) {
    assert.equal(withoutNamespace.includes(banned), false, banned);
  }
});

test('the same recording always gives the same bytes', () => {
  assert.equal(draw(BUSY), draw(BUSY));
  assert.equal(draw(BUSY, { static: true }), draw(BUSY, { static: true }));
});

test('an animated picture moves with CSS only and honours reduced motion', () => {
  const svg = draw(BUSY);
  assert.match(svg, /@keyframes/);
  assert.match(svg, /animation-timing-function:step-end/);
  assert.match(svg, /animation-iteration-count:infinite/);
  assert.match(svg, /@media\(prefers-reduced-motion:reduce\)\{[^}]*animation:none/);
});

test('a still picture has no animation in it at all', () => {
  const svg = draw(BUSY, { static: true });
  assert.equal(/keyframes|animation/.test(svg), false);
  assert.match(svg, /12 passed/);
});

test('a still picture can be taken at any moment', () => {
  const early = draw(BUSY, { static: 0.35 });
  assert.match(early, />np</);
  assert.equal(early.includes('12 passed'), false);
  assert.equal(early.includes('Run the tests'), false, 'the caption has not started yet');
  assert.match(draw(BUSY, { static: 1.5 }), /Run the tests/);
});

test('playing once is possible', () => {
  const svg = draw(BUSY, { loop: false });
  assert.match(svg, /animation-iteration-count:1/);
  assert.match(svg, /animation-fill-mode:forwards/);
  assert.equal(svg.includes('class="p"'), false, 'no progress line on something that does not loop');
});

test('the default look follows the light or dark setting of the reader', () => {
  const svg = draw(BUSY);
  assert.match(svg, /@media\(prefers-color-scheme:dark\)/);
  assert.match(svg, /\.w\{fill:#ffffff;/);
  assert.match(svg, /\.w\{fill:#0d1117;/);
  const fixed = draw(BUSY, { theme: 'nord' });
  assert.equal(fixed.includes('prefers-color-scheme'), false);
  assert.match(fixed, /\.w\{fill:#2e3440;/);
});

test('every theme draws', () => {
  for (const name of themeNames()) parseXml(draw(BUSY, { theme: name }));
  const colors = Array.from({ length: 16 }, () => '#123456');
  assert.match(draw(BUSY, { theme: { bg: '#101010', fg: '#fafafa', colors } }), /\.w\{fill:#101010;/);
});

test('only the colours that are used are defined', () => {
  const svg = draw([o(0, `${E}32mgreen${E}0m plain`)]);
  assert.match(svg, /\.f2\{fill:#116329\}/);
  assert.match(svg, /@media\(prefers-color-scheme:dark\)\{[^@]*\.f2\{fill:#3fb950\}/);
  assert.equal(/\.f1\{|\.f3\{|\.f9\{/.test(svg), false);
});

test('colours are written out, so converters that are not browsers can read them', () => {
  const svg = draw(BUSY.concat([o(2, '\u256d\u2500\u256e \x1b[35m\u2570\u2500\u256f\x1b[0m')]));
  assert.equal(svg.includes('var('), false);
  assert.equal(svg.includes('--'), false);
  assert.match(svg, /\.qf\{stroke:#1f2328\}/, 'rounded corners in the text colour');
  assert.match(svg, /\.q5\{stroke:#8250df\}/, 'and in a palette colour');
  assert.match(svg, /<path class="q q5" d="M/);
});

test('a row stored once and shown in several places keeps its colours', () => {
  // Styles reach a <use> copy only through the root of what it copies.
  const long = `${E}1;32m${'same long green line '.repeat(3)}${E}0m`;
  const svg = draw([o(0, long + '\r\n' + long + '\r\n' + long)], {}, { cols: 80 });
  const id = /<svg[^>]* class="(n[a-z0-9]+)"/.exec(svg)[1];
  assert.equal((svg.match(/<use /g) || []).length, 3);
  assert.match(svg, new RegExp(`<g id="${id}r0" class="${id}"><text[^>]* class="f2 b"`));
  parseXml(svg);
});

test('window styles', () => {
  assert.equal((draw(BUSY).match(/<circle/g) || []).length, 3);
  assert.equal((draw(BUSY, { window: 'plain' }).match(/<circle/g) || []).length, 0);
  assert.match(draw(BUSY, { window: 'plain' }), /class="ti"/);
  const none = draw(BUSY, { window: 'none' });
  assert.equal(none.includes('<circle') || none.includes('class="ti"'), false);
  const height = (svg) => Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)[1]);
  assert.ok(height(none) < height(draw(BUSY)));
});

test('text that looks like markup is shown as text', () => {
  const nasty = '<script>alert("x")</script> & <b>bold</b> \'quoted\' ]]> <!-- -->';
  const svg = draw([o(0, nasty + '\r\n'), { t: 0.5, type: 'caption', text: nasty }], {}, { title: nasty });
  parseXml(svg);
  assert.equal(svg.includes('<script'), false);
  assert.equal(svg.includes('<b>'), false);
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /aria-label="&lt;script&gt;alert\(&quot;x&quot;\)/);
});

test('characters XML cannot hold are dropped, not written', () => {
  const tl = buildTimeline(base([o(0, 'ok')], { title: 'a\u0000b\u0008c\ud800d\uffffe' }));
  const svg = renderSvg(tl, {});
  parseXml(svg);
  assert.match(svg, /<title>abcde<\/title>/);
  assert.equal(escapeXml('a\u0001\u001b[1m<&>'), 'a[1m&lt;&amp;&gt;');
});

test('carries a text version for people who cannot see the picture', () => {
  const svg = draw(BUSY);
  assert.match(svg, /<title>demo<\/title>/);
  assert.match(svg, /<desc>demo\. Terminal session:\n\$ npm test\n\u2714 12 passed \(0\.4s\)/);
});

test('letters are pinned to the grid so any font lines up', () => {
  const svg = draw([o(0, 'hello world')], { fontSize: 14 });
  assert.match(svg, /<text x="0" y="[\d.]+" textLength="92\.4"[^>]*>hello world<\/text>/);
});

test('text after a wide gap starts on its own column', () => {
  const svg = draw([o(0, 'name      size')]);
  assert.match(svg, />name<\/text>/);
  assert.match(svg, /<text x="84" [^>]*>size<\/text>/);
});

test('wide characters and symbols are centred in their cells', () => {
  const svg = draw([o(0, 'a\u4e16b \u2714')]);
  assert.match(svg, /<text x="16\.8" y="[\d.]+" class="m">\u4e16<\/text>/);
  assert.match(svg, /<text x="46\.2" y="[\d.]+" class="m">\u2714<\/text>/);
  assert.match(svg, /\.m\{text-anchor:middle\}/);
});

test('scripts whose letters join are handed over a word at a time', () => {
  const svg = draw([o(0, '\u0645\u0631\u062d\u0628\u0627 ok')]);
  assert.match(svg, /lengthAdjust="spacingAndGlyphs"[^>]*>\u0645\u0631\u062d\u0628\u0627<\/text>/);
});

test('box and block characters are drawn as shapes, not letters', () => {
  const svg = draw([o(0, '\u250c\u2500\u2510 \u2588\u2588')]);
  assert.equal(/[\u2500-\u259f]<\/text>/.test(svg), false);
  assert.match(svg, /<path d="M/);
  assert.equal(draw([o(0, 'a \u2571 b')]).includes('\u2571</text>'), true, 'diagonals are left to the font');
});

test('icon-font characters are left out and reported', () => {
  const stats = {};
  const svg = renderSvg(buildTimeline(base([o(0, 'a \uf115 b \ue0a0 c \uf115')])), { stats });
  assert.deepEqual(stats.icons, ['\uf115']);
  assert.equal(svg.includes('\uf115</text>'), false);
  const none = {};
  renderSvg(buildTimeline(base([o(0, 'plain')])), { stats: none });
  assert.deepEqual(none.icons, []);
});

test('hidden text is not written into the file', () => {
  const svg = draw([o(0, `user ${E}8mhunter2${E}0m done`)]);
  assert.equal(svg.includes('hunter2</text>'), false);
});

test('two different pictures never share ids, so both can sit in one page', () => {
  const idOf = (svg) => /<svg[^>]* class="(n[a-z0-9]+)"/.exec(svg)[1];
  const a = draw([o(0, 'first')]);
  const b = draw([o(0, 'second')]);
  assert.notEqual(idOf(a), idOf(b));
  assert.notEqual(idOf(a), idOf(draw([o(0, 'first')], { theme: 'nord' })));
  const { ids } = parseXml(a);
  for (const id of ids) assert.ok(id.startsWith(idOf(a)), id);
  assert.match(a, new RegExp(`@keyframes ${idOf(a)}k0|${idOf(a)}p`));
});

test('captions add a band under the screen and long ones are cut with an ellipsis', () => {
  const height = (svg) => Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)[1]);
  const plain = draw([o(0, 'x')]);
  const captioned = draw([o(0, 'x'), { t: 1, type: 'caption', text: 'word '.repeat(60) }]);
  assert.ok(height(captioned) > height(plain));
  assert.match(captioned, /class="a k\w+ cp"[^>]*>(word )+word\u2026<\/text>|class="a k\w+ cp"[^>]*>[^<]*\u2026<\/text>/);
});

test('the note for the freshness check survives being written and read', () => {
  const recording = { transcript: [{ command: 'echo hi', output: 'hi' }], outHash: 'abc123' };
  const meta = makeMeta('$ echo hi\n', recording);
  const svg = renderSvg(buildTimeline(base([o(0, 'hi')])), { meta });
  parseXml(svg);
  const back = readMeta(svg);
  assert.equal(back.v, 1);
  assert.equal(back.out, 'abc123');
  assert.equal(back.text, '$ echo hi\nhi');
  assert.equal(back.tape, makeMeta('$ echo hi   \r\n\r\n', recording).tape, 'spaces at line ends and the kind of line ending do not matter');
  assert.notEqual(back.tape, makeMeta('$ echo ho\n', recording).tape);
  assert.equal(readMeta('<svg></svg>'), null);
  assert.equal(readMeta('<!--nogif:not base64 json-->'), null);
});

test('render() reports what could not be shown as asked', () => {
  const notes = [];
  const lines = Array.from({ length: 40 }, (_, i) => 'line ' + i).join('\r\n');
  render(base([o(0, lines + ' \uf115'), { t: 1, type: 'highlight', pattern: 'absent' }]), { static: true, onWarning: (w) => notes.push(w) });
  assert.equal(notes.length, 3);
  assert.match(notes[0], /@highlight could not find "absent"/);
  assert.match(notes[1], /shows the last 30 lines\. 10 earlier lines do not fit/);
  assert.match(notes[2], /1 icon character from a patched font/);
  const quiet = [];
  render(base([o(0, 'fine')]), { onWarning: (w) => quiet.push(w) });
  assert.deepEqual(quiet, []);
});

test('settings saved with a recording are used, and options win over them', () => {
  const recording = base([o(0, 'x')], { settings: { theme: 'nord', window: 'none', fontSize: 20 } });
  const svg = render(recording);
  assert.match(svg, /\.w\{fill:#2e3440;/);
  assert.equal(svg.includes('<circle'), false);
  assert.match(svg, /font-size="20"/);
  assert.match(render(recording, { theme: 'dracula' }), /\.w\{fill:#282a36;/);
  assert.match(render(recording, { title: 'other' }), /<title>other<\/title>/);
});

test('sizes that make no sense are brought back into range', () => {
  for (const fontSize of [0, -5, 1000, NaN, 'big']) parseXml(draw([o(0, 'x')], { fontSize }));
  for (const padding of [-10, 100000, NaN]) parseXml(draw([o(0, 'x')], { padding }));
  parseXml(draw([], {}));
});
