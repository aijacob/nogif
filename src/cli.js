// The command line. See `nogif --help`.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTape, TapeError, isVhsTape } from './tape.js';
import { runTape, tapeFromCommands } from './director.js';
import { fromCast, toCast } from './cast.js';
import { themeNames, AUTO } from './themes.js';
import { render, makeMeta, check, VERSION } from './index.js';

const HELP = `nogif ${VERSION}
Terminal demos as a small animated SVG. No screen recording, no ffmpeg, no GIF.

Usage
  nogif "npm test"                 run a command, write demo.svg
  nogif "git status" "git log -3"  several commands, one after another
  nogif demo.tape                  run a tape (a short script for the demo)
  nogif session.cast               convert an asciinema recording
  mytool | nogif -                 a still image of piped output
  nogif init                       write a starter demo.tape
  nogif check [tapes or folders]   fail if a demo no longer matches its commands
  nogif themes                     list the themes

Options
  -o, --out <file>      where to write the SVG
  --theme <name>        auto (default, follows light or dark), dracula, nord ...
  --window <style>      mac (default), plain or none
  --title <text>        text in the title bar
  --cols <n>            width in characters (default 80)
  --rows <n|auto>       height in lines (default auto: as tall as the output)
  --max-rows <n>        tallest picture when the height is auto (default 30)
  --font-size <px>      default 14
  --padding <px>        space around the text
  --prompt <text>       default "$ "
  --prompt-color <name> magenta (default), green, cyan ... or none
  --typing <ms>         time per key (default 55), or "instant"
  --speed <x>           play real output faster or slower (default 1)
  --max-idle <s>        longest silent wait to keep (default 1)
  --hold <s>            how long the last frame stays (default 2.5)
  --no-loop             play once
  --no-progress         hide the thin progress line
  --no-cursor           hide the cursor
  --static              one still image of the final screen
  --split               also write -light and -dark files for <picture>
  --cast <file>         also save the session as an asciinema file
  --update              with check: rewrite demos that are out of date
  --no-redact           keep home folder paths and things that look like keys
  --pty <auto|on|off>   run inside a real terminal (macOS and Linux)
  --shell <name>        bash, sh, zsh, pwsh, powershell, cmd or a path
  --timeout <s>         stop a command after this long (default 60)
  --cwd <dir>           run commands in this folder
  --json                print a summary for scripts
  -q, --quiet           print nothing but errors
  -h, --help            this text
  -v, --version         version

A tape runs commands on your machine, exactly like a shell script.
Read a tape before you run one you did not write.
`;

const STARTER = `# A tape is the script for your demo. Run it with: npx nogif demo.tape
# Lines starting with $ are typed and run for real. Lines with @ are settings.

@title my-tool
@size 80xauto

@caption Say what the viewer is about to see
$ echo "Replace this with your own command"

@pause 2
`;

const FLAGS = {
  out: 'string', theme: 'string', window: 'string', title: 'string', cols: 'int', rows: 'rows',
  'font-size': 'number', padding: 'number', prompt: 'string', 'prompt-color': 'string', typing: 'typing',
  speed: 'number', 'max-idle': 'number', hold: 'number', loop: 'bool', progress: 'bool', cursor: 'bool',
  static: 'flag', split: 'flag', cast: 'string', update: 'flag', redact: 'bool', pty: 'string',
  shell: 'string', timeout: 'number', cwd: 'string', json: 'flag', quiet: 'flag', help: 'flag', version: 'flag',
  'max-rows': 'int',
};
const SHORT = { o: 'out', q: 'quiet', h: 'help', v: 'version' };
const STATE_KEYS = ['prompt', 'promptColor', 'typing', 'speed', 'maxIdle', 'shell', 'timeout'];
const SETTING_KEYS = ['title', 'cols', 'rows', 'hold', 'redact', 'pty', 'theme', 'window', 'fontSize', 'padding', 'loop', 'progress', 'cursor', 'maxRows'];

class UsageError extends Error {}

function parseArgs(argv) {
  const flags = {};
  const inputs = [];
  let literal = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { inputs.push(...argv.slice(i + 1)); literal = true; break; }
    if (a === '-' || !a.startsWith('-')) { inputs.push(a); continue; }
    let name;
    let val;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      name = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) val = a.slice(eq + 1);
    } else {
      name = SHORT[a.slice(1)];
      if (!name) throw new UsageError(`Unknown option ${a}. See nogif --help.`);
    }
    let negated = false;
    if (name.startsWith('no-') && FLAGS[name.slice(3)] === 'bool') { negated = true; name = name.slice(3); }
    const kind = FLAGS[name];
    if (!kind) throw new UsageError(`Unknown option --${name}. See nogif --help.`);
    const key = name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (kind === 'flag') { flags[key] = true; continue; }
    if (kind === 'bool') {
      if (negated) flags[key] = false;
      else if (val === undefined) flags[key] = true;
      else flags[key] = !['off', 'no', 'false', '0'].includes(val.toLowerCase());
      continue;
    }
    if (val === undefined) {
      val = argv[++i];
      if (val === undefined) throw new UsageError(`--${name} needs a value.`);
    }
    if (kind === 'string') flags[key] = val;
    else if (kind === 'rows') flags[key] = val.toLowerCase() === 'auto' ? 'auto' : toNumber(val, name, true);
    else if (kind === 'typing') flags[key] = ['instant', 'off'].includes(val.toLowerCase()) ? 0 : toNumber(val, name, false);
    else flags[key] = toNumber(val, name, kind === 'int');
  }
  return { flags, inputs, literal };
}

function toNumber(val, name, whole) {
  const n = Number(val);
  if (val.trim() === '' || !Number.isFinite(n) || n < 0 || (whole && !Number.isInteger(n))) {
    throw new UsageError(`--${name} needs a ${whole ? 'whole ' : ''}number, not "${val}".`);
  }
  return n;
}

function pick(flags, keys) {
  const out = {};
  for (const k of keys) if (flags[k] !== undefined) out[k] = flags[k];
  return out;
}

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const kb = (n) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`);

function markdownFor(file, title) {
  const rel = file.split(path.sep).join('/');
  return `![${(title || 'Terminal demo').replace(/[[\]]/g, '')}](${/[\s()]/.test(rel) ? `<${rel}>` : rel})`;
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, content);
}

function outputFor(tapePath, settings) {
  if (settings && settings.output) return path.resolve(path.dirname(tapePath), settings.output);
  return tapePath.replace(/\.[^.\\/]+$/, '') + '.svg';
}

const splitName = (file, which) => file.replace(/(\.svg)?$/i, `-${which}.svg`);

/** The name of the project a folder belongs to: the folder that holds .git, or the folder itself. */
export function projectName(dir) {
  const start = path.resolve(dir);
  let d = start;
  for (let i = 0; i < 16; i++) {
    if (fs.existsSync(path.join(d, '.git'))) return path.basename(d);
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  if (start === path.resolve(os.homedir())) return '~';
  return path.basename(start);
}

/**
 * @param {string[]} argv arguments after the program name
 * @param {object} io { stdout, stderr, stdin, cwd }
 * @returns {Promise<number>} exit code: 0 fine, 1 a demo is out of date, 2 the request made no sense
 */
export async function main(argv, io = {}) {
  const out = io.stdout || process.stdout;
  const err = io.stderr || process.stderr;
  const cwd = io.cwd || process.cwd();
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (e) {
    err.write(e.message + '\n');
    return 2;
  }
  const { flags, inputs, literal } = parsed;
  const say = (line = '') => { if (!flags.quiet && !flags.json) out.write(line + '\n'); };
  const warn = (line) => { if (!flags.json) err.write(line + '\n'); };
  // A little colour for a person at a terminal, none for files, pipes and scripts.
  const colourful = Boolean(out.isTTY) && !process.env.NO_COLOR;
  const paint = (code, text) => (colourful ? `\x1b[${code}m${text}\x1b[0m` : text);

  try {
    if (flags.help) { out.write(HELP); return 0; }
    if (flags.version) { out.write(VERSION + '\n'); return 0; }
    if (inputs.length === 0) { err.write(HELP); return 2; }

    if (!literal) {
      if (inputs[0] === 'themes' && inputs.length === 1) {
        out.write(themeNames().join('\n') + '\n');
        return 0;
      }
      if (inputs[0] === 'init' && inputs.length <= 2) {
        const file = path.resolve(cwd, inputs[1] || 'demo.tape');
        const rel = path.relative(cwd, file) || file;
        if (fs.existsSync(file)) { err.write(`${rel} already exists. Nothing was changed.\n`); return 2; }
        writeFile(file, STARTER);
        say(`Wrote ${rel}. Edit it, then run: npx nogif ${rel}`);
        return 0;
      }
      if (inputs[0] === 'check') {
        // Each argument is a tape, or a folder to look for tapes in.
        const tapes = [];
        for (const p of inputs.slice(1)) {
          const full = path.resolve(cwd, p);
          if (fs.existsSync(full) && fs.statSync(full).isDirectory()) tapes.push(...findTapes(full));
          else tapes.push(full);
        }
        return await runCheck(inputs.length > 1 ? tapes : findTapes(cwd), { flags, say, warn, out, cwd, paint });
      }
    }

    const state = pick(flags, STATE_KEYS);
    const first = inputs[0];
    const isFile = (p, ext) => p.toLowerCase().endsWith(ext) && fs.existsSync(path.resolve(cwd, p));
    const onStep = (step) => { if (step.type === 'cmd') say(`  $ ${step.command}`); };
    let recording;
    let outFile;
    let tapeText = null;
    let look = pick(flags, ['theme', 'window', 'fontSize', 'padding', 'loop', 'progress', 'cursor', 'maxRows']);

    if (first === '-' && inputs.length === 1 && !literal) {
      const data = await readAll(io.stdin || process.stdin);
      if (!data.trim()) throw new UsageError('Nothing was piped in.');
      recording = {
        cols: flags.cols || 80, rows: flags.rows === 'auto' ? null : flags.rows || null, title: flags.title || '',
        events: [{ t: 0, type: 'o', data: data.replace(/\r?\n/g, '\r\n').replace(/(\r\n)+$/, '') }],
        duration: 1, commands: [], warnings: [], settings: {},
      };
      flags.static = true;
      if (flags.cursor === undefined) look = { ...look, cursor: false };
      // A still picture has no way to scroll, so it is allowed to be tall.
      if (flags.maxRows === undefined) look = { ...look, maxRows: 100 };
      outFile = path.resolve(cwd, flags.out || 'demo.svg');
    } else if (inputs.length === 1 && !literal && isFile(first, '.cast')) {
      const file = path.resolve(cwd, first);
      recording = fromCast(fs.readFileSync(file, 'utf8'), { speed: flags.speed, maxIdle: flags.maxIdle, hold: flags.hold, markers: true });
      if (flags.cols) recording.cols = flags.cols;
      if (flags.rows) recording.rows = flags.rows === 'auto' ? null : flags.rows;
      if (flags.title !== undefined) recording.title = flags.title;
      recording.settings = {};
      recording.warnings = [];
      outFile = path.resolve(cwd, flags.out || file.replace(/\.cast$/i, '.svg'));
    } else if (inputs.length === 1 && !literal && isFile(first, '.tape')) {
      const file = path.resolve(cwd, first);
      tapeText = fs.readFileSync(file, 'utf8');
      const tape = parseTape(tapeText);
      const runDir = flags.cwd ? path.resolve(cwd, flags.cwd) : path.dirname(file);
      outFile = flags.out ? path.resolve(cwd, flags.out) : outputFor(file, tape.settings);
      say(`Running ${path.relative(cwd, file) || file}`);
      recording = await runTape(tape, { cwd: runDir, overrides: tapeOverrides(tape, flags, runDir), state, onStep });
    } else {
      if (!literal) {
        for (const p of inputs) {
          if (/\.(tape|cast)$/i.test(p) && !/\s/.test(p)) throw new UsageError(`Cannot find ${p}.`);
        }
      }
      const runDir = flags.cwd ? path.resolve(cwd, flags.cwd) : cwd;
      const settings = pick(flags, SETTING_KEYS);
      if (settings.title === undefined) settings.title = projectName(runDir);
      outFile = path.resolve(cwd, flags.out || 'demo.svg');
      recording = await runTape(tapeFromCommands(inputs, settings), { cwd: runDir, state, onStep });
    }

    const notes = [];
    const options = {
      ...look,
      static: flags.static ? true : undefined,
      meta: tapeText !== null ? makeMeta(tapeText, recording) : undefined,
      onWarning: (text) => notes.push(text),
    };
    const svg = render(recording, options);
    writeFile(outFile, svg);
    const written = [outFile];
    if (flags.split) {
      const themeName = String(look.theme || recording.settings.theme || 'auto').toLowerCase();
      const pair = AUTO[themeName];
      if (!pair) warn(`--split needs a theme with a light and a dark side (${Object.keys(AUTO).join(', ')}). "${themeName}" has one side.`);
      else {
        for (const [which, name] of [['light', pair[0]], ['dark', pair[1]]]) {
          const f = splitName(outFile, which);
          writeFile(f, render(recording, { ...options, theme: name, meta: undefined, onWarning: undefined }));
          written.push(f);
        }
      }
    }
    if (flags.cast) writeFile(path.resolve(cwd, flags.cast), toCast(recording));

    const warnings = [...(recording.warnings || []), ...notes];
    for (const w of warnings) warn('Warning: ' + w);
    const shown = (recording.commands || []).filter((c) => !c.hidden);
    const failed = shown.filter((c) => c.code !== 0 && c.code !== null);
    const rel = path.relative(cwd, outFile) || outFile;
    const bytes = Buffer.byteLength(svg);
    const title = recording.title || '';
    if (flags.json) {
      out.write(JSON.stringify({
        file: outFile, files: written, bytes, seconds: Math.round(recording.duration * 10) / 10,
        cols: recording.cols, commands: recording.commands || [], warnings,
        realTerminal: Boolean(recording.usedPty), markdown: markdownFor(rel, title),
      }, null, 2) + '\n');
    } else {
      const bits = [kb(bytes)];
      if (!flags.static) bits.push(`${Math.round(recording.duration * 10) / 10} s`);
      if (shown.length) bits.push(`${shown.length} command${shown.length === 1 ? '' : 's'}`);
      say(`Wrote ${rel} (${bits.join(', ')})`);
      for (const f of written.slice(1)) say(`Wrote ${path.relative(cwd, f) || f}`);
      const relOf = (f) => (path.relative(cwd, f) || f).split(path.sep).join('/');
      if (flags.cast) say(`Wrote ${flags.cast}`);
      for (const c of failed) say(`Note: "${c.command}" ended with exit code ${c.code}. The demo shows it as it happened.`);
      if (shown.length && !recording.usedPty && recording.ptyAvailable === false) {
        say(process.platform === 'win32'
          ? 'Note: on Windows commands run without a real terminal, so some spinners and progress bars will not move. WSL or the GitHub Action records them fully.'
          : 'Note: Python 3 was not found, so commands ran without a real terminal. Spinners and progress bars may be missing.');
      }
      if (bytes > 600 * 1024) say('Note: this is a large file for a README. A higher --speed, fewer commands or --static will shrink it.');
      say('');
      say('Put it in your README:');
      if (written.length === 3) {
        // GitHub's own way to show one picture in light mode and another in dark.
        const alt = escapeHtml((title || 'Terminal demo'));
        say('  <picture>');
        say(`    <source media="(prefers-color-scheme: dark)" srcset="${escapeHtml(relOf(written[2]))}">`);
        say(`    <img src="${escapeHtml(relOf(written[1]))}" alt="${alt}">`);
        say('  </picture>');
      } else say('  ' + markdownFor(rel, title));
    }
    return 0;
  } catch (e) {
    if (e instanceof UsageError || e instanceof TapeError) { err.write(e.message + '\n'); return 2; }
    if (e && e.code === 'ENOENT') { err.write(`Cannot find ${e.path}.\n`); return 2; }
    if (e && e.code === 'EISDIR') { err.write(`${e.path || 'That'} is a folder, not a file.\n`); return 2; }
    if (e && e.userFacing) { err.write(e.message + '\n'); return 2; }
    throw e;
  }
}

function tapeOverrides(tape, flags, runDir) {
  const overrides = pick(flags, SETTING_KEYS);
  if (overrides.title === undefined && tape.settings.title === undefined) overrides.title = projectName(runDir);
  return overrides;
}

async function runCheck(tapes, { flags, say, warn, out, cwd, paint }) {
  if (!tapes.length) { warn('No .tape files found here.'); return 2; }
  let stale = 0;
  const results = [];
  const label = { stale: paint('1;31', 'stale  '), missing: paint('1;33', 'missing'), unknown: paint('1;33', 'unknown') };
  for (const tapePath of tapes) {
    const rel = path.relative(cwd, tapePath) || tapePath;
    if (!fs.existsSync(tapePath)) { warn(`Cannot find ${rel}.`); return 2; }
    const tapeText = fs.readFileSync(tapePath, 'utf8');
    if (isVhsTape(tapeText)) {
      // Not ours to judge: the same file ending is used by VHS.
      say(`${paint('2', 'skipped')}  ${rel}  This is a tape for VHS, not for nogif.`);
      results.push({ tape: tapePath, svg: null, status: 'skipped', reason: 'This is a tape for VHS, not for nogif.' });
      continue;
    }
    const tape = parseTape(tapeText);
    const runDir = flags.cwd ? path.resolve(cwd, flags.cwd) : path.dirname(tapePath);
    const svgPath = flags.out && tapes.length === 1 ? path.resolve(cwd, flags.out) : outputFor(tapePath, tape.settings);
    const svgRel = path.relative(cwd, svgPath) || svgPath;
    const svg = fs.existsSync(svgPath) ? fs.readFileSync(svgPath, 'utf8') : null;
    const runOpts = { cwd: runDir, overrides: tapeOverrides(tape, flags, runDir), state: pick(flags, STATE_KEYS) };
    const result = await check(tapeText, svg, runOpts);
    const entry = { tape: tapePath, svg: svgPath, status: result.status, reason: result.reason };
    results.push(entry);
    if (result.status === 'fresh') { say(`${paint('1;32', 'fresh  ')}  ${svgRel}`); continue; }
    if (flags.update && result.status !== 'unknown') {
      const recording = result.recording || await runTape(tape, runOpts);
      writeFile(svgPath, render(recording, { ...pick(flags, ['theme', 'window', 'fontSize', 'padding', 'loop', 'progress', 'cursor', 'maxRows']), meta: makeMeta(tapeText, recording) }));
      say(`${paint('1;36', 'updated')}  ${svgRel}  ${paint('2', result.reason)}`);
      entry.status = 'updated';
      continue;
    }
    stale++;
    say(`${label[result.status] || result.status}  ${svgRel}  ${result.reason}`);
    if (result.before !== undefined && result.after !== undefined) {
      for (const line of diffLines(result.before, result.after)) say('    ' + paint(line[0] === '-' ? '31' : line[0] === '+' ? '32' : '2', line));
      if (result.before.replace(/\d+/g, '0') === result.after.replace(/\d+/g, '0')) {
        say('    Only numbers changed. If they are timings or dates, add a line such as "@volatile durations" to the tape.');
      }
    }
  }
  if (flags.json) out.write(JSON.stringify({ ok: stale === 0, results }, null, 2) + '\n');
  if (stale) say(`\n${stale} demo${stale === 1 ? ' is' : 's are'} out of date. To redo ${stale === 1 ? 'it' : 'them'}: npx nogif check --update`);
  return stale ? 1 : 0;
}

function findTapes(dir) {
  const found = [];
  const skip = new Set(['node_modules', 'dist', 'build', 'vendor', 'target', 'venv']);
  const walk = (d, depth) => {
    if (depth > 6 || found.length >= 200) return;
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) {
        // .github is the one hidden folder where demos commonly live.
        if (skip.has(e.name) || (e.name.startsWith('.') && e.name !== '.github')) continue;
        walk(path.join(d, e.name), depth + 1);
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.tape')) found.push(path.join(d, e.name));
    }
  };
  walk(dir, 0);
  return found.sort();
}

/** A short line by line comparison: what the SVG shows against what the commands print now. */
export function diffLines(before, after, limit = 24) {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = a.length;
  const m = b.length;
  if (n * m > 4_000_000) return ['(the output is too long to compare line by line)'];
  // Longest common subsequence, then walk it.
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { i++; j++; continue; }
    if (out.length >= limit) { out.push('  ...'); break; }
    if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) out.push('- ' + a[i++]);
    else out.push('+ ' + b[j++]);
  }
  return out;
}

function readAll(stream) {
  return new Promise((resolve, reject) => {
    let data = '';
    stream.setEncoding('utf8');
    stream.on('data', (c) => {
      data += c;
      if (data.length > 5_000_000) { stream.destroy(); reject(new UsageError('That is more than 5 MB of output. Pipe a smaller part of it.')); }
    });
    stream.on('end', () => resolve(data));
    stream.on('error', reject);
  });
}
