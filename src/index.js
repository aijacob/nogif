// nogif: terminal demos as animated SVG.
//
//   import { record, render } from 'nogif';
//   const recording = await record(['npm test']);
//   const svg = render(recording, { theme: 'dracula' });

import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { parseTape } from './tape.js';
import { runTape, tapeFromCommands, transcriptText } from './director.js';
import { buildTimeline } from './timeline.js';
import { renderSvg } from './svg.js';

export { Terminal } from './term.js';
export { parseTape, TapeError, isVhsTape } from './tape.js';
export { runTape, tapeFromCommands, transcriptText } from './director.js';
export { buildTimeline } from './timeline.js';
export { renderSvg } from './svg.js';
export { fromCast, toCast } from './cast.js';
export { THEMES, themeNames } from './themes.js';
export { stringWidth } from './width.js';

export const VERSION = '1.0.0';

/**
 * Run commands, or a tape, and return a recording.
 * @param {string|string[]} input tape text, or a list of commands
 * @param {object} [opts] { cwd, settings, state }
 */
export async function record(input, opts = {}) {
  const tape = Array.isArray(input) ? tapeFromCommands(input, opts.settings) : parseTape(input);
  return runTape(tape, { cwd: opts.cwd, overrides: Array.isArray(input) ? undefined : opts.settings, state: opts.state, onStep: opts.onStep });
}

/**
 * Draw a recording.
 * @param {object} recording from record(), runTape() or fromCast()
 * @param {object} [options] theme, fontSize, padding, window, title, loop, progress, cursor, static, maxRows, meta,
 *   and onWarning(text), called for anything in the picture that could not be shown as asked
 * @returns {string} SVG
 */
export function render(recording, options = {}) {
  const s = { ...(recording.settings || {}), ...options };
  const warn = typeof options.onWarning === 'function' ? options.onWarning : () => {};
  const timeline = buildTimeline(recording, {
    maxRows: s.maxRows,
    minRows: s.minRows,
    onMissedHighlight: (p) => warn(`@highlight could not find "${p}" on screen, so nothing is highlighted.`),
  });
  const still = options.static !== undefined && options.static !== false && options.static !== null;
  if (still && timeline.finalShift > 0) {
    const n = timeline.finalShift;
    warn(`The picture shows the last ${timeline.rows} lines. ${n} earlier line${n === 1 ? ' does' : 's do'} not fit; a larger --max-rows or --rows includes ${n === 1 ? 'it' : 'them'}.`);
  }
  const stats = {};
  const svg = renderSvg(timeline, {
    stats,
    theme: s.theme,
    fontSize: s.fontSize,
    padding: s.padding,
    window: s.window,
    title: options.title !== undefined ? options.title : recording.title,
    loop: s.loop,
    progress: s.progress,
    cursor: s.cursor,
    static: options.static,
    meta: options.meta,
  });
  if (stats.icons.length) {
    const n = stats.icons.length;
    warn(`${n} icon character${n === 1 ? '' : 's'} from a patched font (a "Nerd Font") cannot travel inside an image, so ${n === 1 ? 'it is' : 'they are'} left blank.`);
  }
  return svg;
}

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/** The note nogif leaves inside an SVG so it can later tell whether the demo is still true. */
export function makeMeta(tapeText, recording) {
  const meta = { v: 1, tape: sha(normalizeTape(tapeText)), out: recording.outHash };
  const text = transcriptText(recording.transcript || []);
  if (text.length <= 20000) meta.text = deflateRawSync(Buffer.from(text, 'utf8')).toString('base64');
  return meta;
}

/** Read that note back. Returns null when the SVG was not made by nogif. */
export function readMeta(svg) {
  const m = /<!--nogif:([A-Za-z0-9+/=]+)-->/.exec(String(svg));
  if (!m) return null;
  try {
    const meta = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    if (meta && typeof meta.text === 'string') {
      try { meta.text = inflateRawSync(Buffer.from(meta.text, 'base64')).toString('utf8'); } catch { delete meta.text; }
    }
    return meta;
  } catch {
    return null;
  }
}

function normalizeTape(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
}

/**
 * Is the SVG still what the tape produces?
 * @returns {Promise<{ status: 'fresh'|'stale'|'missing'|'unknown', reason: string, recording?: object, before?: string, after?: string }>}
 */
export async function check(tapeText, svg, opts = {}) {
  if (!svg) return { status: 'missing', reason: 'There is no SVG for this tape yet.' };
  const meta = readMeta(svg);
  if (!meta) return { status: 'unknown', reason: 'The SVG was not made by nogif, or its note was removed, so it cannot be checked.' };
  if (meta.tape !== sha(normalizeTape(tapeText))) return { status: 'stale', reason: 'The tape has changed since the SVG was made.' };
  const recording = await runTape(parseTape(tapeText), { cwd: opts.cwd, overrides: opts.overrides, state: opts.state, onStep: opts.onStep });
  if (recording.outHash === meta.out) return { status: 'fresh', reason: 'The commands still print what the SVG shows.', recording };
  return {
    status: 'stale',
    reason: 'The commands print something different now.',
    recording,
    before: meta.text,
    after: transcriptText(recording.transcript),
  };
}
