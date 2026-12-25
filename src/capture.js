// Runs a command and records what it prints and when.
//
// On macOS and Linux the command runs inside a real terminal (a pty), so it
// behaves as it does for a person. On Windows, or when Python is missing, it
// runs with its output piped and colour asked for through the usual
// environment variables.

import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { Terminal } from './term.js';

const PTY_HELPER = fileURLToPath(new URL('./ptyhelper.py', import.meta.url));
const isWindows = process.platform === 'win32';

let pythonPath;
let bashPath;

/** Name of a Python 3 that can open a pty, or null. Checked once. */
export function findPython() {
  if (pythonPath !== undefined) return pythonPath;
  pythonPath = null;
  if (isWindows) return pythonPath;
  for (const name of ['python3', 'python']) {
    try {
      const r = spawnSync(name, ['-c', 'import os,sys,fcntl,termios,select;os.openpty;print(sys.version_info[0])'], { encoding: 'utf8', timeout: 5000 });
      if (r.status === 0 && r.stdout.trim() === '3') { pythonPath = name; break; }
    } catch { /* try the next one */ }
  }
  return pythonPath;
}

/** True when commands will run inside a real terminal. */
export function canUsePty(mode = 'auto') {
  if (mode === 'off' || mode === false) return false;
  return findPython() !== null;
}

// bash where there is one, so a demo made on a Mac plays the same on a Linux
// build server, where plain sh is a much smaller shell.
function defaultUnixShell() {
  if (bashPath !== undefined) return bashPath;
  bashPath = '/bin/sh';
  try {
    const r = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8', timeout: 5000 });
    if (r.status === 0 && r.stdout.trim() === 'ok') bashPath = 'bash';
  } catch { /* sh it is */ }
  return bashPath;
}

/**
 * How to start a command in a shell.
 * @returns {{ file: string, args: string[], viaNodeShell?: boolean }}
 */
export function shellCommand(shell, command, platform = process.platform) {
  const win = platform === 'win32';
  const s = String(shell || '').toLowerCase();
  const base = s.replace(/^.*[\\/]/, '').replace(/\.exe$/, '');
  if (win && (!s || base === 'cmd')) {
    // Node builds the cmd.exe command line itself, which is the well-trodden path.
    // chcp 65001 switches the console to UTF-8 for programs that ask it. Should
    // it fail, it does so quietly and the command still runs.
    return { file: 'chcp 65001 >nul 2>&1 & ' + command, args: [], viaNodeShell: s && s !== 'cmd' ? shell : true };
  }
  if (!s) return { file: defaultUnixShell(), args: ['-c', command] };
  if (base === 'pwsh' || base === 'powershell') {
    const file = s === 'powershell' ? (win ? 'powershell.exe' : 'powershell') : shell;
    const utf8 = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;';
    return { file, args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', utf8 + command] };
  }
  return { file: shell, args: ['-c', command] };
}

/** The environment a command runs in. */
export function childEnv(extra, { pty, cols, rows }, base = process.env) {
  const env = { ...base };
  delete env.NO_COLOR;
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  // "A new version is available" has no place in a demo.
  env.NO_UPDATE_NOTIFIER = '1';
  env.npm_config_update_notifier = 'false';
  env.PYTHONUNBUFFERED = '1';
  if (pty) {
    // A demo must never stop inside a pager waiting for a key.
    env.PAGER = 'cat';
    env.GIT_PAGER = 'cat';
    delete env.COLUMNS;
    delete env.LINES;
  } else {
    // Nothing is a terminal here, so ask programs for colour in every dialect.
    env.FORCE_COLOR = '3';
    env.CLICOLOR = '1';
    env.CLICOLOR_FORCE = '1';
    env.npm_config_color = 'always';
    env.PY_COLORS = '1';
    env.CARGO_TERM_COLOR = 'always';
    env.MOCHA_COLORS = '1';
    env.PYTHONIOENCODING = 'utf-8';
    env.COLUMNS = String(cols);
    env.LINES = String(rows);
    const n = Number(env.GIT_CONFIG_COUNT) || 0;
    env.GIT_CONFIG_COUNT = String(n + 1);
    env['GIT_CONFIG_KEY_' + n] = 'color.ui';
    env['GIT_CONFIG_VALUE_' + n] = 'always';
  }
  for (const k of Object.keys(extra || {})) env[k] = extra[k];
  return env;
}

const stripAnsi = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g, '');

/**
 * Run one command.
 * @returns {Promise<{ chunks: {t:number,data:string}[], code:number|null, timedOut:boolean, pty:boolean, ms:number, error?:string }>}
 */
export function runCommand(command, opts = {}) {
  const cols = opts.cols || 80;
  const rows = opts.rows || 24;
  const timeoutMs = (opts.timeout ?? 60) * 1000;
  const script = opts.script || [];
  const usePty = canUsePty(opts.pty);
  if (opts.pty === 'on' && !usePty) {
    return Promise.resolve({ chunks: [], code: null, timedOut: false, pty: false, ms: 0, error: 'A real terminal was asked for (@pty on) but that needs Python 3 on macOS or Linux.' });
  }
  const cwd = opts.cwd || process.cwd();
  let isFolder = false;
  try { isFolder = fs.statSync(cwd).isDirectory(); } catch { /* not there */ }
  if (!isFolder) {
    return Promise.resolve({ chunks: [], code: null, timedOut: false, pty: false, ms: 0, error: `The folder to run in does not exist: ${cwd}` });
  }
  const sh = shellCommand(opts.shell, command);
  const env = childEnv(opts.env, { pty: usePty, cols, rows });
  const file = usePty ? findPython() : sh.file;
  const args = usePty ? [PTY_HELPER, String(rows), String(cols), sh.file, ...sh.args] : sh.args;
  const wantsInput = script.some((s) => s.do === 'send' || s.do === 'key');

  return new Promise((resolve) => {
    const chunks = [];
    const started = performance.now();
    let plain = ''; // what has been printed, without colour codes, for @wait
    let plainBase = 0; // how much of it has been dropped from the front
    let done = false;
    let timedOut = false;
    let child;
    try {
      child = spawn(file, args, {
        cwd,
        env,
        stdio: [usePty || wantsInput ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        windowsHide: true,
        shell: sh.viaNodeShell || false,
        detached: !isWindows,
      });
    } catch (e) {
      resolve({ chunks, code: null, timedOut: false, pty: usePty, ms: 0, error: e.message });
      return;
    }

    // Programs sometimes ask the terminal where the cursor is. Answer them.
    const live = usePty ? new Terminal({ cols, rows, onReply: (s) => { try { child.stdin.write(s); } catch { /* gone */ } } }) : null;
    const waiters = [];
    const onText = (decoder) => (buf) => {
      let data = decoder.write(buf);
      if (!data) return;
      if (!usePty) data = data.replace(/\r?\n/g, '\r\n');
      chunks.push({ t: performance.now() - started, data });
      if (live) live.write(data);
      if (script.length) {
        plain += stripAnsi(data);
        if (plain.length > 200000) { plainBase += plain.length - 100000; plain = plain.slice(-100000); }
        for (const w of waiters.splice(0)) w();
      }
    };
    child.stdout.on('data', onText(new StringDecoder('utf8')));
    child.stderr.on('data', onText(new StringDecoder('utf8')));
    if (child.stdin) child.stdin.on('error', () => {});

    const kill = () => {
      try {
        if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        else if (usePty) {
          // The helper stops the command and everything it started, then leaves.
          child.kill('SIGTERM');
          setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, 800).unref();
        } else process.kill(-child.pid, 'SIGKILL');
      } catch {
        try { child.kill('SIGKILL'); } catch { /* already gone */ }
      }
    };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);

    const finish = (code, error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const w of waiters.splice(0)) w();
      resolve({ chunks, code, timedOut, pty: usePty, ms: performance.now() - started, error });
    };
    child.on('error', (e) => finish(null, e.code === 'ENOENT' ? `Could not start ${file}: it was not found.` : e.message));
    child.on('close', (code, signal) => finish(code === null && signal ? 128 : code));

    // The interactive part: wait for text, type, press keys.
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const write = (data) => { try { if (child.stdin && !child.stdin.destroyed) child.stdin.write(data); } catch { /* gone */ } };
    // Without a real terminal there is nobody to show what is typed or to hold
    // a line back until Enter, so both are done here: typed text is added to
    // the recording, and it reaches the program when Enter is pressed.
    let line = '';
    const echo = (data) => {
      if (done) return;
      chunks.push({ t: performance.now() - started, data });
      plain += data;
    };
    const flushLine = (end = '') => {
      if (line || end) write(line + end);
      line = '';
    };
    (async () => {
      let seen = 0;
      for (const step of script) {
        if (done) break;
        if (step.do === 'sleep') await sleep(step.seconds * 1000);
        else if (step.do === 'key') {
          await sleep(180);
          if (usePty) write(step.data);
          else if (step.data === '\r') { echo('\r\n'); flushLine(isWindows ? '\r\n' : '\n'); } else { flushLine(); write(step.data); }
        } else if (step.do === 'send') {
          await sleep(120);
          for (const ch of step.text) {
            if (done) break;
            await sleep(opts.typing ?? 55);
            if (usePty) write(ch); else { echo(ch); line += ch; }
          }
        } else if (step.do === 'wait') {
          const re = step.regex ? new RegExp(step.pattern, step.flags) : null;
          const deadline = performance.now() + Math.min(timeoutMs, (opts.waitTimeout ?? 20) * 1000);
          for (;;) {
            // "seen" counts from the very start of the output, so a wait never
            // matches text that an earlier wait already used.
            const from = Math.max(0, seen - plainBase);
            const hay = plain.slice(from);
            let idx = -1;
            let len = 1;
            if (re) { const m = re.exec(hay); if (m) { idx = m.index; len = Math.max(1, m[0].length); } } else { idx = hay.indexOf(step.pattern); len = Math.max(1, step.pattern.length); }
            if (idx >= 0) { seen = plainBase + from + idx + len; break; }
            if (done || performance.now() > deadline) break;
            await Promise.race([new Promise((r) => waiters.push(r)), sleep(250)]);
          }
        }
      }
      // Nothing more to type: let programs that read to the end of input finish.
      if (!usePty) flushLine();
      if (!usePty && child.stdin && !child.stdin.destroyed) { try { child.stdin.end(); } catch { /* gone */ } }
    })();
  });
}
