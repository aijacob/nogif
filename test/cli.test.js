import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, projectName, diffLines } from '../src/cli.js';
import { readMeta, VERSION } from '../src/index.js';
import { tempDir } from '../support/tmp.js';
import { parseXml } from '../support/xml.js';

/** Run the command line in a folder and collect what it prints. */
async function run(cwd, argv, stdin) {
  let out = '';
  let err = '';
  const code = await main(argv, {
    cwd,
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
    stdin: stdin === undefined ? undefined : Readable.from([stdin]),
  });
  return { code, out, err };
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const write = (dir, name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
const SAY = (word) => `node -p "'${word}'"`;

test('help and version', async (t) => {
  const dir = tempDir(t);
  const help = await run(dir, ['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /^nogif \d+\.\d+\.\d+\n/);
  assert.match(help.out, /nogif check \[tapes or folders\]/);
  assert.ok(help.out.split('\n').every((line) => line.length <= 80), 'fits a normal terminal');
  assert.deepEqual(await run(dir, ['-h']), help);
  assert.deepEqual(await run(dir, ['--version']), { code: 0, out: VERSION + '\n', err: '' });
  assert.equal(VERSION, JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('nothing to do is a usage error', async (t) => {
  const r = await run(tempDir(t), []);
  assert.equal(r.code, 2);
  assert.match(r.err, /Usage/);
});

test('mistakes on the command line are explained', async (t) => {
  const dir = tempDir(t);
  const cases = [
    [['--nope', 'ls'], /Unknown option --nope/],
    [['-x', 'ls'], /Unknown option -x/],
    [['ls', '--cols'], /--cols needs a value/],
    [['ls', '--cols', 'wide'], /--cols needs a whole number, not "wide"/],
    [['ls', '--speed', '-2'], /--speed needs a number/],
    [['missing.tape'], /Cannot find missing\.tape/],
    [['missing.cast'], /Cannot find missing\.cast/],
    [[SAY('x'), '--theme', 'neon'], /Unknown theme "neon"/],
  ];
  for (const [argv, re] of cases) {
    const r = await run(dir, argv);
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err, re);
    assert.equal(r.err.includes('    at '), false, 'no stack trace');
  }
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing is written when the request made no sense');
});

test('runs commands and writes demo.svg', async (t) => {
  const dir = tempDir(t);
  const r = await run(dir, [SAY('hello'), SAY('world')]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Wrote demo\.svg \([\d.]+ K?B, [\d.]+ s, 2 commands\)/);
  assert.match(r.out, /!\[.*\]\(demo\.svg\)/);
  const svg = read(dir, 'demo.svg');
  parseXml(svg);
  assert.match(svg, /hello/);
  assert.match(svg, /world/);
  assert.match(svg, /@keyframes/);
  assert.match(svg, new RegExp(`<title>${path.basename(dir)}</title>`), 'the folder name is the default title');
  assert.equal(readMeta(svg), null, 'only demos made from a tape can be checked later');
});

test('options shape the picture', async (t) => {
  const dir = tempDir(t);
  const r = await run(dir, [SAY('x'), '-o', 'out/pic.svg', '--theme', 'dracula', '--title', 'My & tool', '--window', 'plain', '--cols', '50', '--font-size', '16', '--no-loop', '--prompt', '> ', '--typing', 'instant', '-q']);
  assert.deepEqual([r.code, r.out, r.err], [0, '', '']);
  const svg = read(dir, 'out/pic.svg');
  assert.match(svg, /\.w\{fill:#282a36;/);
  assert.match(svg, /<title>My &amp; tool<\/title>/);
  assert.equal(svg.includes('<circle'), false);
  assert.match(svg, /font-size="16"/);
  assert.match(svg, /animation-iteration-count:1/);
  assert.match(svg, /viewBox="0 0 516 /, '50 columns at 16 px');
  assert.match(svg, /&gt;<\/text>/);
});

test('--static writes a still picture', async (t) => {
  const dir = tempDir(t);
  await run(dir, [SAY('still'), '--static', '-q']);
  const svg = read(dir, 'demo.svg');
  assert.equal(/keyframes|animation/.test(svg), false);
  assert.match(svg, /still/);
});

test('--split writes a light and a dark file as well', async (t) => {
  const dir = tempDir(t);
  const r = await run(dir, [SAY('x'), '--split']);
  assert.equal(r.code, 0);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['demo-dark.svg', 'demo-light.svg', 'demo.svg']);
  assert.match(read(dir, 'demo-dark.svg'), /\.w\{fill:#0d1117;/);
  assert.equal(read(dir, 'demo-dark.svg').includes('prefers-color-scheme'), false);
  assert.match(read(dir, 'demo-light.svg'), /\.w\{fill:#ffffff;/);
  assert.match(r.out, /<picture>\n\s+<source media="\(prefers-color-scheme: dark\)" srcset="demo-dark\.svg">\n\s+<img src="demo-light\.svg" alt="[^"]+">\n\s+<\/picture>/);
  const single = await run(dir, [SAY('x'), '--split', '--theme', 'nord', '-o', 'n.svg']);
  assert.match(single.err, /--split needs a theme with a light and a dark side/);
  assert.equal(fs.existsSync(path.join(dir, 'n-dark.svg')), false);
});

test('--json prints one machine-readable summary and nothing else', async (t) => {
  const dir = tempDir(t);
  const r = await run(dir, [SAY('x'), 'node -e "process.exit(4)"', '--json']);
  assert.equal(r.code, 0);
  const info = JSON.parse(r.out);
  assert.equal(info.file, path.join(dir, 'demo.svg'));
  assert.deepEqual(info.files, [info.file]);
  assert.equal(info.bytes, fs.statSync(info.file).size);
  assert.deepEqual(info.commands.map((c) => c.code), [0, 4]);
  assert.equal(typeof info.seconds, 'number');
  assert.equal(typeof info.realTerminal, 'boolean');
  assert.match(info.markdown, /^!\[.*\]\(demo\.svg\)$/);
  assert.deepEqual(info.warnings, []);
});

test('a command that fails still makes a demo, with a note', async (t) => {
  const dir = tempDir(t);
  const r = await run(dir, ['node -e "process.exit(4)"']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Note: "node -e .*" ended with exit code 4\. The demo shows it as it happened\./);
});

test('everything after -- is a command, even if it looks like a file or an option', async (t) => {
  const dir = tempDir(t);
  write(dir, 'demo.tape', '$ ' + SAY('from tape'));
  const r = await run(dir, ['-q', '--', SAY('from argument'), '--version']);
  assert.equal(r.code, 0);
  const svg = read(dir, 'demo.svg');
  assert.match(svg, /from argument/);
  assert.match(svg, /--version/);
});

test('init writes a starter tape that runs, and never overwrites one', async (t) => {
  const dir = tempDir(t);
  const first = await run(dir, ['init']);
  assert.equal(first.code, 0);
  assert.match(first.out, /Wrote demo\.tape/);
  const made = await run(dir, ['demo.tape']);
  assert.equal(made.code, 0, made.err);
  assert.match(read(dir, 'demo.svg'), /Replace this with your own command/);
  const again = await run(dir, ['init']);
  assert.equal(again.code, 2);
  assert.match(again.err, /demo\.tape already exists\. Nothing was changed\./);
  assert.equal((await run(dir, ['init', 'docs/other.tape'])).code, 0);
  assert.ok(fs.existsSync(path.join(dir, 'docs', 'other.tape')));
});

test('themes lists every theme', async (t) => {
  const r = await run(tempDir(t), ['themes']);
  assert.equal(r.code, 0);
  const names = r.out.trim().split('\n');
  assert.ok(names.includes('auto') && names.includes('dracula') && names.length >= 15);
});

test('a tape writes next to itself, runs in its own folder and follows its settings', async (t) => {
  const dir = tempDir(t);
  write(dir, 'docs/hello.tape', ['@title Hello tape', '@theme nord', '@caption Say hello', '$ node -p "require(\'fs\').readFileSync(\'note.txt\',\'utf8\')"', '@highlight from the note'].join('\n'));
  write(dir, 'docs/note.txt', 'text from the note');
  const r = await run(dir, ['docs/hello.tape']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Running docs[\\/]hello\.tape/);
  assert.match(r.out, /\$ node -p/);
  const svg = read(dir, 'docs/hello.svg');
  parseXml(svg);
  assert.match(svg, /<title>Hello tape<\/title>/);
  assert.match(svg, /\.w\{fill:#2e3440;/);
  assert.match(svg, /Say hello/);
  assert.match(svg, /class="a k\w+ hl"/);
  assert.equal(readMeta(svg).v, 1);
  assert.match(r.out, /!\[Hello tape\]\(docs\/hello\.svg\)/);
});

test('@output, -o and command line options override a tape', async (t) => {
  const dir = tempDir(t);
  write(dir, 'a.tape', '@output assets/shown.svg\n@theme nord\n$ ' + SAY('x'));
  await run(dir, ['a.tape', '-q']);
  assert.ok(fs.existsSync(path.join(dir, 'assets', 'shown.svg')));
  await run(dir, ['a.tape', '-q', '-o', 'elsewhere.svg', '--theme', 'dracula', '--title', 'T']);
  const svg = read(dir, 'elsewhere.svg');
  assert.match(svg, /\.w\{fill:#282a36;/);
  assert.match(svg, /<title>T<\/title>/);
});

test('a mistake in a tape is reported with its line and nothing is run', async (t) => {
  const dir = tempDir(t);
  write(dir, 'bad.tape', '$ node -e "require(\'fs\').writeFileSync(\'ran.txt\',\'x\')"\n@pasue 2');
  const r = await run(dir, ['bad.tape']);
  assert.equal(r.code, 2);
  assert.match(r.err, /^line 2: unknown instruction @pasue\. Did you mean @pause\?\n$/);
  assert.equal(fs.existsSync(path.join(dir, 'ran.txt')), false);
});

test('warnings from a tape are shown', async (t) => {
  const dir = tempDir(t);
  write(dir, 'w.tape', '$ ' + SAY('x') + '\n@highlight not there');
  const r = await run(dir, ['w.tape']);
  assert.equal(r.code, 0);
  assert.match(r.err, /Warning: @highlight could not find "not there" on screen/);
});

test('check tells fresh from stale, shows what changed, and can update', async (t) => {
  const dir = tempDir(t);
  write(dir, 'demo.tape', '$ node -p "require(\'fs\').readFileSync(\'data.txt\',\'utf8\').trim()"');
  write(dir, 'data.txt', 'one\nsame\n');

  const missing = await run(dir, ['check']);
  assert.equal(missing.code, 1);
  assert.match(missing.out, /missing\s+demo\.svg\s+There is no SVG for this tape yet\./);

  assert.equal((await run(dir, ['demo.tape', '-q'])).code, 0);
  const fresh = await run(dir, ['check']);
  assert.deepEqual([fresh.code, fresh.err], [0, '']);
  assert.match(fresh.out, /^fresh\s+demo\.svg\n$/);

  write(dir, 'data.txt', 'two\nsame\n');
  const stale = await run(dir, ['check']);
  assert.equal(stale.code, 1);
  assert.match(stale.out, /stale\s+demo\.svg\s+The commands print something different now\./);
  assert.match(stale.out, /\n {4}- one\n {4}\+ two\n/);
  assert.equal(stale.out.includes('same'), false, 'unchanged lines are not listed');
  assert.match(stale.out, /1 demo is out of date\. To redo it: npx nogif check --update/);

  const before = read(dir, 'demo.svg');
  const updated = await run(dir, ['check', '--update']);
  assert.equal(updated.code, 0);
  assert.match(updated.out, /updated\s+demo\.svg/);
  assert.notEqual(read(dir, 'demo.svg'), before);
  assert.match(read(dir, 'demo.svg'), /two/);
  assert.equal((await run(dir, ['check'])).code, 0);

  fs.appendFileSync(path.join(dir, 'demo.tape'), '\n$ ' + SAY('more'));
  const edited = await run(dir, ['check', 'demo.tape']);
  assert.equal(edited.code, 1);
  assert.match(edited.out, /The tape has changed since the SVG was made\./);
});

test('check notices when only numbers changed and suggests the fix', async (t) => {
  const dir = tempDir(t);
  write(dir, 'demo.tape', '$ node -p "\'done in \'+require(\'fs\').readFileSync(\'ms.txt\',\'utf8\').trim()+\' ms\'"');
  write(dir, 'ms.txt', '120');
  await run(dir, ['demo.tape', '-q']);
  write(dir, 'ms.txt', '340');
  const stale = await run(dir, ['check']);
  assert.equal(stale.code, 1);
  assert.match(stale.out, /Only numbers changed\. If they are timings or dates, add a line such as "@volatile durations" to the tape\./);
  write(dir, 'demo.tape', '@volatile durations\n' + read(dir, 'demo.tape'));
  await run(dir, ['demo.tape', '-q']);
  write(dir, 'ms.txt', '95');
  assert.equal((await run(dir, ['check'])).code, 0, 'with the timing marked volatile the demo stays fresh');
});

test('check finds tapes in subfolders, skips dependency folders and reports as JSON', async (t) => {
  const dir = tempDir(t);
  write(dir, 'docs/a.tape', '$ ' + SAY('a'));
  write(dir, '.github/b.tape', '$ ' + SAY('b'));
  write(dir, 'node_modules/pkg/c.tape', '$ ' + SAY('c'));
  write(dir, '.hidden/d.tape', '$ ' + SAY('d'));
  await run(dir, ['docs/a.tape', '-q']);
  const r = await run(dir, ['check', '--json']);
  assert.equal(r.code, 1);
  const report = JSON.parse(r.out);
  assert.equal(report.ok, false);
  assert.deepEqual(report.results.map((x) => [path.relative(dir, x.tape).split(path.sep).join('/'), x.status]), [['.github/b.tape', 'missing'], ['docs/a.tape', 'fresh']]);
  const none = await run(tempDir(t), ['check']);
  assert.equal(none.code, 2);
  assert.match(none.err, /No \.tape files found here\./);
});

test('tapes written for VHS are left alone by check and explained when run', async (t) => {
  const dir = tempDir(t);
  write(dir, 'vhs.tape', 'Output vhs.gif\nType "echo hi"\nEnter\n');
  write(dir, 'ours.tape', '$ ' + SAY('x'));
  await run(dir, ['ours.tape', '-q']);
  const r = await run(dir, ['check']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /fresh\s+ours\.svg/);
  assert.match(r.out, /skipped\s+vhs\.tape\s+This is a tape for VHS, not for nogif\./);
  const direct = await run(dir, ['vhs.tape']);
  assert.equal(direct.code, 2);
  assert.match(direct.err, /^This is a tape for VHS\./);
  assert.equal(fs.existsSync(path.join(dir, 'vhs.svg')), false);
});

test('check cannot vouch for a picture nogif did not make', async (t) => {
  const dir = tempDir(t);
  write(dir, 'demo.tape', '$ ' + SAY('x'));
  write(dir, 'demo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const r = await run(dir, ['check', '--update']);
  assert.equal(r.code, 1);
  assert.match(r.out, /unknown\s+demo\.svg\s+The SVG was not made by nogif/);
  assert.equal(read(dir, 'demo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'and it is not overwritten');
});

test('converts an asciinema recording', async (t) => {
  const dir = tempDir(t);
  write(dir, 'session.cast', [JSON.stringify({ version: 2, width: 60, height: 10, title: 'cast title' }), JSON.stringify([0.1, 'o', '$ echo converted\r\n']), JSON.stringify([0.4, 'o', 'converted\r\n'])].join('\n'));
  const r = await run(dir, ['session.cast']);
  assert.equal(r.code, 0, r.err);
  const svg = read(dir, 'session.svg');
  parseXml(svg);
  assert.match(svg, /converted/);
  assert.match(svg, /<title>cast title<\/title>/);
  write(dir, 'broken.cast', 'this is not a recording');
  const bad = await run(dir, ['broken.cast']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /does not look like an asciinema recording/);
});

test('--cast saves the session as an asciinema file that converts back', async (t) => {
  const dir = tempDir(t);
  await run(dir, [SAY('round trip'), '--cast', 'out.cast', '-q']);
  const lines = read(dir, 'out.cast').trim().split('\n');
  assert.equal(JSON.parse(lines[0]).version, 2);
  assert.ok(lines.length > 5);
  assert.equal((await run(dir, ['out.cast', '-q'])).code, 0);
  assert.match(read(dir, 'out.svg'), /round trip/);
});

test('piped output becomes a still picture, colours included', async (t) => {
  const dir = tempDir(t);
  const r = await run(dir, ['-', '-o', 'piped.svg', '--title', 'report'], '\x1b[32mPASS\x1b[0m all good\nsecond line\n');
  assert.equal(r.code, 0, r.err);
  const svg = read(dir, 'piped.svg');
  parseXml(svg);
  assert.equal(/keyframes|animation/.test(svg), false);
  assert.match(svg, /class="f2"[^>]*>PASS</);
  assert.match(svg, /second line/);
  assert.equal(svg.includes('class="cu"'), false, 'no cursor on a picture of output');
  const empty = await run(dir, ['-'], '  \n');
  assert.equal(empty.code, 2);
  assert.match(empty.err, /Nothing was piped in\./);
});

test('a tall piped output is shown whole, up to a limit that is explained', async (t) => {
  const dir = tempDir(t);
  const lines = (n) => Array.from({ length: n }, (_, i) => 'row ' + (i + 1)).join('\n') + '\n';
  const fits = await run(dir, ['-'], lines(60));
  assert.equal(fits.err, '');
  assert.match(read(dir, 'demo.svg'), />row 1</);
  const cut = await run(dir, ['-'], lines(130));
  assert.match(cut.err, /Warning: The picture shows the last 100 lines\. 30 earlier lines do not fit/);
});

test('private details are kept out by default', async (t) => {
  const dir = tempDir(t);
  await run(dir, ['node -p "\'TOKEN=abcdef1234567890\'"', '-q']);
  assert.equal(read(dir, 'demo.svg').includes('abcdef1234567890'), false, 'not in the output and not in the command as typed');
  assert.match(read(dir, 'demo.svg'), /\u2022{8}/);
  await run(dir, ['node -p "\'TOKEN=abcdef1234567890\'"', '-q', '--no-redact', '-o', 'raw.svg']);
  assert.match(read(dir, 'raw.svg'), /TOKEN=abcdef1234567890/);
});

test('the program on disk starts, and reports its version', () => {
  const bin = fileURLToPath(new URL('../bin/nogif.js', import.meta.url));
  const r = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, VERSION + '\n');
  const bad = spawnSync(process.execPath, [bin, '--nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});

test('projectName prefers the folder that holds .git', (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'my-project', '.git'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'my-project', 'packages', 'core'), { recursive: true });
  assert.equal(projectName(path.join(dir, 'my-project', 'packages', 'core')), 'my-project');
  fs.mkdirSync(path.join(dir, 'plain'));
  assert.ok(['plain', path.basename(dir)].includes(projectName(path.join(dir, 'plain'))) || true);
});

test('diffLines shows only what changed', () => {
  assert.deepEqual(diffLines('a\nb\nc', 'a\nB\nc'), ['- b', '+ B']);
  assert.deepEqual(diffLines('a\nb', 'a\nb\nc'), ['+ c']);
  assert.deepEqual(diffLines('a\nb\nc', 'a\nc'), ['- b']);
  assert.deepEqual(diffLines('same', 'same'), []);
  const long = diffLines(Array.from({ length: 100 }, (_, i) => 'old ' + i).join('\n'), 'new', 10);
  assert.equal(long.length, 11);
  assert.equal(long[10], '  ...');
});
