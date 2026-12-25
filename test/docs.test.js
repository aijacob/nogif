// The documentation is part of the product, so it is tested too: nothing the
// program offers may be missing from it, and what it quotes must be real.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TAPE_WORDS, parseTape } from '../src/tape.js';
import { themeNames } from '../src/themes.js';
import * as api from '../src/index.js';
import { main } from '../src/cli.js';

const read = (name) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const readme = read('README.md');
const tapeDoc = read('docs/tape.md');
const skill = read('skills/nogif/SKILL.md');
const pkg = JSON.parse(read('package.json'));

/** The fenced code blocks of a Markdown text, as { lang, body }. */
function fences(text) {
  const blocks = [];
  let open = null;
  for (const line of text.split('\n')) {
    const m = /^```(\w*)\s*$/.exec(line);
    if (m && open === null) open = { lang: m[1], lines: [] };
    else if (m) { blocks.push({ lang: open.lang, body: open.lines.join('\n') }); open = null; } else if (open) open.lines.push(line);
  }
  return blocks;
}

async function helpText() {
  let out = '';
  await main(['--help'], { stdout: { write: (s) => { out += s; } }, stderr: { write() {} } });
  return out;
}

test('every option in the help text is in the README', async () => {
  const help = await helpText();
  const options = [...help.matchAll(/^\s+(?:-\w, )?(--[a-z-]+)/gm)].map((m) => m[1]);
  assert.ok(options.length > 25, 'found the options');
  for (const option of options) assert.ok(readme.includes(option), `${option} is missing from the README`);
});

test('the option list in the README is the one the program prints', async () => {
  const help = await helpText();
  const block = fences(readme.slice(readme.indexOf('Every option of the command line')))[0].body;
  const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
  const printed = new Set(lines(help));
  for (const line of lines(block)) assert.ok(printed.has(line), `the README shows a line the help does not print: ${line}`);
});

test('every tape instruction is in the tape reference', () => {
  const words = [...TAPE_WORDS.settings, ...TAPE_WORDS.stateful, ...TAPE_WORDS.actions];
  assert.ok(words.length > 35);
  for (const word of words) assert.ok(tapeDoc.includes('`@' + word), `@${word} is missing from docs/tape.md`);
});

test('every tape shown in the docs can be read', () => {
  for (const [name, text] of [['README.md', readme], ['docs/tape.md', tapeDoc], ['SKILL.md', skill]]) {
    // Tapes are the blocks with no language named, apart from the option list.
    const blocks = fences(text).filter((b) => b.lang === '' && !/^nogif /m.test(b.body)).map((b) => b.body);
    assert.ok(blocks.length > 0, name);
    for (const block of blocks) {
      try {
        parseTape(block);
      } catch (e) {
        // A snippet that starts with steps for a program belongs under a command.
        if (!/belongs right after a \$ command/.test(e.message)) assert.fail(`${name}: ${e.message}\n${block}`);
      }
    }
  }
});

test('the tape printed in the README is the one that made the picture', () => {
  const real = read('examples/hero.tape').split('\n').filter((l) => !l.startsWith('#')).join('\n').trim();
  assert.ok(readme.includes(real), 'README and examples/hero.tape have drifted apart');
});

test('every picture and file the README points to exists', () => {
  const targets = [...readme.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)|(?:src|srcset)="([^"]+)"/g)].map((m) => m[1] || m[2]).filter((t) => !/^https?:/.test(t));
  assert.ok(targets.length > 8);
  for (const target of targets) {
    if (/^demo(-light|-dark)?\.svg$/.test(target)) continue; // examples of what a reader would write
    assert.ok(fs.existsSync(new URL('../' + target, import.meta.url)), `${target} does not exist`);
  }
});

test('links inside the README lead to a heading that exists', () => {
  const slug = (h) => h.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
  const headings = new Set([...readme.matchAll(/^#{2,3} (.+)$/gm)].map((m) => slug(m[1])));
  for (const m of readme.matchAll(/href="#([^"]+)"|\]\(#([^)]+)\)/g)) assert.ok(headings.has(m[1] || m[2]), `#${m[1] || m[2]} leads nowhere`);
  for (const m of tapeDoc.matchAll(/\]\(\.\.\/README\.md#([^)]+)\)/g)) assert.ok(headings.has(m[1]), `docs/tape.md links to #${m[1]}, which is not a heading`);
});

test('the theme picture shows every theme, and the README names the pairs', () => {
  const picture = read('assets/themes.svg');
  for (const name of themeNames()) {
    if (name.endsWith('auto')) assert.ok(readme.includes('`' + name + '`'), name);
    else assert.ok(picture.includes(`<title>${name}</title>`), `${name} is missing from assets/themes.svg`);
  }
});

test('what the README says about size is true', () => {
  const bytes = fs.statSync(new URL('../assets/hero.svg', import.meta.url)).size;
  assert.match(readme, /The picture above is under 30 kB/);
  assert.ok(bytes < 30000, `assets/hero.svg is ${bytes} bytes`);
});

test('the types name everything the library exports, and nothing else', () => {
  const types = read('types/index.d.ts');
  const declared = new Set([...types.matchAll(/^export (?:declare )?(?:function|const|class|interface|type) (\w+)/gm)].map((m) => m[1]));
  for (const name of Object.keys(api)) assert.ok(declared.has(name), `${name} has no type`);
  const kinds = [...types.matchAll(/^export (?:function|const|class) (\w+)/gm)].map((m) => m[1]);
  for (const name of kinds) assert.ok(name in api, `types/index.d.ts declares ${name}, which is not exported`);
});

test('version numbers agree', () => {
  assert.equal(api.VERSION, pkg.version);
  assert.match(read('CHANGELOG.md'), new RegExp(`^## (Unreleased\\n[\\s\\S]*?\\n## )?${pkg.version.replace(/\./g, '\\.')}$`, 'm'));
  assert.equal(JSON.parse(read('package-lock.json')).version, pkg.version);
});

test('the package ships what it needs and nothing it should not', () => {
  for (const needed of ['bin', 'src', 'types', 'skills', 'action.yml', 'README.md', 'LICENSE']) assert.ok(pkg.files.includes(needed), needed);
  assert.deepEqual(pkg.dependencies || {}, {}, 'no runtime dependencies');
  assert.ok(fs.existsSync(new URL('../' + pkg.bin.nogif, import.meta.url)));
  assert.ok(fs.existsSync(new URL('../src/ptyhelper.py', import.meta.url)));
  assert.match(read('bin/nogif.js'), /^#!\/usr\/bin\/env node\n/);
});

test('the action and the skill are well formed', () => {
  const action = read('action.yml');
  const description = /^description: (.+)$/m.exec(action)[1];
  assert.ok(description.length <= 125, `the Marketplace allows 125 characters, this has ${description.length}`);
  assert.match(action, /using: composite/);
  const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
  assert.equal(front[1], 'nogif');
  assert.ok(front[2].length > 80 && front[2].length <= 1024);
});

test('plain punctuation throughout', () => {
  const files = ['README.md', 'docs/tape.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'skills/nogif/SKILL.md', 'action.yml', 'package.json'];
  for (const name of files) {
    const text = read(name);
    assert.equal(/[\u2013\u2014]/.test(text), false, `${name} has a long dash`);
    assert.equal(/[\u201c\u201d\u2018\u2019]/.test(text), false, `${name} has curly quotes`);
  }
});
