// Turns a tape into a recording: runs each command for real, then lays the
// typing, the output and the pauses out on one clock so the result reads at a
// comfortable pace whatever the speed of the machine it was made on.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Terminal } from './term.js';
import { runCommand, canUsePty } from './capture.js';
import { defaultRules, userRules, replaceInChunks, replaceInText } from './redact.js';
import { parseTape } from './tape.js';

const COLORS = { black: 30, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36, white: 37, gray: 90, grey: 90 };

const PRESET_VOLATILE = {
  durations: /\b\d+(?:[.,]\d+)?\s?(?:ms|s|sec|secs|seconds|m|min|mins|minutes)\b/g,
  dates: /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b|\b\d{1,2}:\d{2}:\d{2}(?:\s?[AP]M)?\b/g,
  hashes: /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/g,
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function colorCode(c) {
  const s = String(c || '').toLowerCase().trim();
  if (!s || s === 'none') return '';
  if (COLORS[s]) return String(COLORS[s]);
  const bright = /^bright[- ]?(\w+)$/.exec(s);
  if (bright && COLORS[bright[1]] && COLORS[bright[1]] < 40) return String(COLORS[bright[1]] + 60);
  if (/^#[0-9a-f]{6}$/.test(s)) return `38;2;${parseInt(s.slice(1, 3), 16)};${parseInt(s.slice(3, 5), 16)};${parseInt(s.slice(5, 7), 16)}`;
  if (/^\d{1,3}$/.test(s) && Number(s) < 256) return `38;5;${Number(s)}`;
  return '35';
}

// The same text always gets the same typing rhythm, so a demo does not
// change between two runs just because of the typing.
function rhythm(seedText) {
  let a = 2166136261;
  for (let i = 0; i < seedText.length; i++) { a ^= seedText.charCodeAt(i); a = Math.imul(a, 16777619); }
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const visibleLength = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|[\x00-\x1f]/g, '').replace(/\s+/g, ' ').length;

// Long enough to read what appeared, short enough not to drag.
const readingTime = (chars) => Math.max(0.8, Math.min(3.2, 0.6 + chars / 110));

/**
 * Run a tape.
 * @param {string|object} tape  tape text, or the result of parseTape
 * @param {object} opts { cwd, overrides, state, onStep, dryRun }
 *   overrides: settings that win over the tape's own (title, cols, rows ...)
 *   state: starting values for prompt, typing, speed and the like
 * @returns {Promise<object>} recording
 */
export async function runTape(tape, opts = {}) {
  const parsed = typeof tape === 'string' ? parseTape(tape) : tape;
  const s = { ...parsed.settings, ...(opts.overrides || {}) };
  const cols = Math.max(20, Math.min(300, Math.trunc(s.cols) || 80));
  const fixedRows = Number(s.rows) > 0 ? Math.max(2, Math.min(100, Math.trunc(Number(s.rows)))) : null;
  const captureRows = fixedRows || 24;
  const baseDir = opts.cwd || process.cwd();
  const rules = [...userRules(s.replace), ...(s.redact !== false ? defaultRules() : [])];
  // Everything that reaches the screen passes through the same rules, the
  // commands as they are typed included. What actually runs is never changed.
  const shownText = (text) => replaceInText(String(text), rules);
  const volatile = (s.volatile || []).map((v) => (v.preset
    ? PRESET_VOLATILE[v.preset]
    : new RegExp(v.regex ? v.pattern : escapeRe(v.pattern), (v.flags || '').replace(/g/g, '') + 'g')));

  // Things a tape can change part of the way through.
  const st = {
    prompt: '$ ', promptColor: 'magenta', typing: 55, speed: 1, maxIdle: 1,
    shell: '', cwd: baseDir, timeout: 60, gap: 1, env: {},
  };
  for (const [k, v] of Object.entries(opts.state || {})) if (v !== undefined && k in st && k !== 'env' && k !== 'cwd') st[k] = v;

  const steps = parsed.steps;
  const live = new Terminal({ cols, rows: 60 });
  const events = [];
  const commands = [];
  const transcript = [];
  const warnings = [];
  const openHighlights = [];
  let t = 0; // when the screen last changed
  let holdUntil = 0.6; // nothing new happens before this
  let autoHold = false; // the wait in progress was chosen by nogif, not by @pause
  let pendingCaption = null;
  let outChars = 0;
  let hidden = false;
  let first = true; // nothing has been shown on this screen yet
  let promptShown = false;
  let previousDir = ''; // for "cd -"
  let started = false; // something has been typed or printed
  let visibleLines = 0; // command lines the viewer has seen typed
  let usedPty = false;

  const emit = (data) => { events.push({ t, type: 'o', data }); live.write(data); };
  const settle = () => { t = Math.max(t, holdUntil); autoHold = false; };
  const hold = (seconds) => { holdUntil = t + seconds; autoHold = true; };
  // The moment an instruction written at this point in the tape takes effect.
  const now = () => (autoHold ? t : Math.max(t, holdUntil));
  const flushCaption = () => {
    if (pendingCaption !== null) {
      // The caption for the very first thing shown is there from the first frame.
      events.push({ t: started ? t : 0, type: 'caption', text: pendingCaption });
      pendingCaption = null;
    }
    started = true;
  };
  const closeHighlights = () => { for (const h of openHighlights.splice(0)) h.until = t; };
  const freshLine = () => { if (live.x !== 0 || live.wrapPending) emit('\r\n'); };

  const ensurePrompt = (look = st) => {
    if (promptShown) return;
    freshLine();
    if (!first && look.gap > 0) emit('\r\n'.repeat(Math.min(3, look.gap)));
    first = false;
    const code = colorCode(look.promptColor);
    const prompt = String(look.prompt);
    const body = prompt.replace(/\s+$/, '');
    emit('\x1b[0m' + (code ? `\x1b[1;${code}m${body}\x1b[0m` : body) + prompt.slice(body.length));
    promptShown = true;
  };

  // A real shell shows its next prompt the moment a command ends. This says
  // whether, after step i, the next thing on screen is a prompt, and if so
  // what that prompt looks like: a tape may change it in between.
  const nextPrompt = (i) => {
    let h = hidden;
    const look = { prompt: st.prompt, promptColor: st.promptColor, gap: st.gap };
    for (let j = i + 1; j < steps.length; j++) {
      const step = steps[j];
      const k = step.type;
      if (k === 'set') { if (step.key in look) look[step.key] = step.value; continue; }
      if (k === 'hide') h = true;
      else if (k === 'show') h = false;
      else if (h) continue;
      else if (k === 'clear') return null;
      else if (k === 'cmd' || k === 'type') return look;
      else if (k === 'out') return null;
    }
    return i >= 0 && s.endPrompt !== false && visibleLines > 0 ? look : null;
  };
  const promptIfNext = (i) => {
    const look = nextPrompt(i);
    if (look) ensurePrompt(look);
    return Boolean(look);
  };

  // A caption written just above a command introduces that command, so it
  // appears as the typing starts. Any other caption appears straight away.
  const introducesNext = (i) => {
    for (let j = i + 1; j < steps.length; j++) {
      const k = steps[j].type;
      if (k === 'set' || k === 'env' || k === 'show') continue;
      return k === 'cmd' || k === 'type';
    }
    return false;
  };

  const typeText = (text) => {
    const rand = rhythm(text);
    t += 0.35;
    if (st.typing <= 0) { emit('\x1b[1m' + text + '\x1b[0m'); t += 0.3; return; }
    for (const ch of text) {
      let d = st.typing * (0.55 + rand() * 0.9);
      if (ch === ' ') d *= 1.25;
      else if (/[-/|.&]/.test(ch)) d *= 1.4;
      t += d / 1000;
      emit('\x1b[1m' + ch + '\x1b[0m');
    }
    t += 0.3;
  };

  // Start a visible command line: wait out what came before, then prompt.
  const beginLine = () => {
    settle();
    closeHighlights();
    flushCaption();
    ensurePrompt();
    visibleLines++;
  };
  // After something finished printing: time to read it, with the next prompt already showing.
  const endOutput = (i, chars) => {
    freshLine();
    promptShown = false;
    if (nextPrompt(i)) { t += 0.03; promptIfNext(i); }
    hold(readingTime(chars));
  };

  promptIfNext(-1);

  for (let si = 0; si < steps.length; si++) {
    const step = steps[si];
    if (opts.onStep) opts.onStep(step);
    switch (step.type) {
      case 'set':
        if (step.key === 'cwd') st.cwd = path.resolve(baseDir, step.value);
        else st[step.key] = step.value;
        break;
      case 'env': st.env[step.name] = step.value; break;
      case 'hide': hidden = true; break;
      case 'show': hidden = false; break;
      case 'pause':
        // After a command, @pause replaces the wait nogif would have chosen. Otherwise it adds.
        if (autoHold) { holdUntil = t + step.seconds; autoHold = false; } else holdUntil = Math.max(t, holdUntil) + step.seconds;
        break;
      case 'caption':
        if (hidden) break;
        if (introducesNext(si)) pendingCaption = shownText(step.text);
        else { pendingCaption = null; events.push({ t: now() + 0.02, type: 'caption', text: shownText(step.text) }); }
        break;
      case 'highlight': {
        if (hidden) break;
        const h = { t: now() + 0.04, type: 'highlight', pattern: step.pattern, regex: step.regex, flags: step.flags, until: Infinity };
        events.push(h);
        openHighlights.push(h);
        break;
      }
      case 'clear':
        if (hidden) break;
        settle();
        closeHighlights();
        started = true;
        emit('\x1b[0m\x1b[H\x1b[2J');
        first = true;
        promptShown = false;
        promptIfNext(si);
        break;
      case 'type':
        if (hidden) break;
        beginLine();
        typeText(shownText(step.text));
        emit('\r\n');
        endOutput(si, 0);
        hold(0.5);
        break;
      case 'out': {
        if (hidden) break;
        // Lines printed one after another arrive together, like real output.
        if (steps[si - 1] && steps[si - 1].type === 'out') t += 0.04;
        else { settle(); closeHighlights(); flushCaption(); freshLine(); promptShown = false; t += 0.08; outChars = 0; }
        first = false;
        const line = shownText(step.text);
        emit(line.replace(/\r?\n/g, '\r\n') + '\x1b[0m\r\n');
        outChars += visibleLength(line);
        if (steps[si + 1] && steps[si + 1].type === 'out') hold(readingTime(outChars));
        else endOutput(si, outChars);
        break;
      }
      case 'cmd': {
        const shown = shownText(step.command);
        if (!hidden) {
          beginLine();
          typeText(shown);
          emit('\r\n');
          promptShown = false;
        }
        const quiet = () => {
          commands.push({ command: step.command, code: 0, pty: false, ms: 0, hidden: hidden || undefined });
          if (!hidden) { transcript.push({ command: shown, output: '' }); endOutput(si, 0); hold(0.4); }
        };
        // Each command gets its own shell, so changes of folder and plain
        // "export NAME=value" lines are remembered here instead.
        const cd = /^cd(?:\s+("[^"$`\\]*"|'[^']*'|[^\s"'$`;&|<>()]+))?$/.exec(step.command);
        if (cd && step.script.length === 0) {
          const arg = (cd[1] || '~').replace(/^(["'])(.*)\1$/, '$2');
          let target;
          if (arg === '-') target = previousDir || st.cwd;
          else if (arg === '~') target = os.homedir();
          else if (arg.startsWith('~/') || arg.startsWith('~\\')) target = path.join(os.homedir(), arg.slice(2));
          else target = path.resolve(st.cwd, arg);
          let isFolder = false;
          try { isFolder = fs.statSync(target).isDirectory(); } catch { /* not there */ }
          if (isFolder) {
            previousDir = st.cwd;
            st.cwd = target;
            quiet();
            break;
          }
          // Not a folder: let the shell run it, so the viewer sees its own complaint.
        }
        const exported = /^export\s+([A-Za-z_][A-Za-z0-9_]*)=("[^"$`\\]*"|'[^']*'|[^\s"'$`\\;&|<>()]*)$/.exec(step.command);
        if (exported && step.script.length === 0) {
          st.env[exported[1]] = exported[2].replace(/^(["'])(.*)\1$/, '$2');
          quiet();
          break;
        }

        let result;
        if (opts.dryRun) result = { chunks: [], code: 0, timedOut: false, pty: false, ms: 0 };
        else {
          result = await runCommand(step.command, {
            cwd: st.cwd, env: st.env, shell: st.shell, cols, rows: captureRows,
            timeout: st.timeout, pty: s.pty || 'auto', script: step.script, typing: st.typing || 30,
          });
        }
        if (result.pty) usedPty = true;
        if (result.error) warnings.push(`line ${step.line}: ${result.error}`);
        if (result.timedOut) warnings.push(`line ${step.line}: "${step.command}" was stopped after ${st.timeout} seconds. Raise the limit with @timeout if it needs longer.`);
        commands.push({ command: step.command, code: result.code, pty: result.pty, ms: Math.round(result.ms), timedOut: result.timedOut || undefined, hidden: hidden || undefined });
        // What is hidden is not in the picture, so it is not part of what gets checked either.
        if (hidden) {
          // But when a hidden step fails, the picture is probably wrong, and
          // nobody can see why. So say why.
          if (result.code !== 0 && result.code !== null && !result.timedOut) {
            const said = new Terminal({ cols: 200, rows: 200 });
            for (const c of result.chunks) said.write(c.data);
            const tail = said.text().split('\n').filter((l) => l.trim()).slice(-6).map((l) => '    ' + l).join('\n');
            warnings.push(`line ${step.line}: the hidden command "${step.command}" ended with exit code ${result.code}.${tail ? ' It printed:\n' + tail : ''}`);
          }
          break;
        }
        const chunks = replaceInChunks(result.chunks, rules);

        // What the output finally reads as, for the freshness check.
        const flat = new Terminal({ cols, rows: 200 });
        for (const c of chunks) flat.write(c.data);
        let text = flat.text();
        for (const re of volatile) text = text.replace(re, '~');
        transcript.push({ command: shown, output: text });

        // Real timing, with silences capped and the whole thing scaled by @speed.
        const speed = st.speed > 0 ? st.speed : 1;
        const idle = Math.max(0.05, st.maxIdle) * 1000;
        let prev = 0;
        let chars = 0;
        t += 0.08;
        for (const c of chunks) {
          t += Math.min(Math.max(0, c.t - prev), idle) / speed / 1000;
          prev = c.t;
          emit(c.data);
          chars += visibleLength(c.data);
        }
        t += Math.min(Math.max(0, result.ms - prev), idle) / speed / 1000;
        // A program that was stopped part way can leave colours on, the cursor
        // hidden or the full-screen view open. Put the terminal back in order.
        emit((live.buf !== live.main ? '\x1b[?1049l' : '') + '\x1b[!p');
        endOutput(si, chars);
        break;
      }
      default: break;
    }
  }

  settle();
  flushCaption();
  // A highlight still showing stays for the last frame.
  const lastHold = Number.isFinite(s.hold) ? Math.max(0, s.hold) : 2.5;
  const duration = t + lastHold;
  for (const e of events) if (e.type === 'highlight' && e.until === Infinity) e.until = duration;

  const outHash = createHash('sha256').update(JSON.stringify(transcript)).digest('hex').slice(0, 32);
  return {
    cols, rows: fixedRows, captureRows, title: s.title !== undefined ? String(s.title) : '',
    events, duration, commands, warnings, usedPty,
    ptyAvailable: canUsePty(s.pty || 'auto'),
    transcript, outHash, settings: s,
  };
}

/** Build a tape from plain commands, for `nogif "npm test"`. */
export function tapeFromCommands(commands, settings = {}) {
  return { settings: { ...settings }, steps: commands.map((c, i) => ({ type: 'cmd', command: String(c), script: [], line: i + 1 })) };
}

/** Plain text of a transcript, used in messages and the freshness check. */
export function transcriptText(transcript) {
  return transcript.map((x) => '$ ' + x.command + (x.output ? '\n' + x.output : '')).join('\n');
}
