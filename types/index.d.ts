// Types for the nogif library. The command line is documented in the README.

export const VERSION: string;

/** A colour palette. All colours are "#rrggbb". */
export interface Theme {
  bg: string;
  fg: string;
  /** The 16 terminal colours: black, red, green, yellow, blue, magenta, cyan, white, then their bright versions. */
  colors: string[];
  /** Window outline. Worked out from bg and fg when left out. */
  border?: string;
  /** Title text. Worked out when left out. */
  dim?: string;
  /** Highlights and the progress line. Defaults to blue. */
  accent?: string;
}

/** A theme name such as "auto" or "dracula", one palette, or a light and dark pair. */
export type ThemeChoice = string | Theme | { light: Theme; dark: Theme };

export const THEMES: Record<string, Required<Theme> & { dark: boolean }>;
export function themeNames(): string[];

/** One thing that happens in a recording. Times are in seconds. */
export type RecordingEvent =
  | { t: number; type: 'o'; data: string }
  | { t: number; type: 'caption'; text: string }
  | { t: number; type: 'highlight'; pattern: string; regex?: boolean; flags?: string; until?: number };

export interface CommandResult {
  command: string;
  /** Exit code, or null when the command could not be started. */
  code: number | null;
  /** True when it ran inside a real terminal (a pty). */
  pty: boolean;
  ms: number;
  timedOut?: boolean;
  hidden?: boolean;
}

export interface Recording {
  cols: number;
  /** A fixed height in lines, or null to fit the output. */
  rows: number | null;
  captureRows?: number;
  title: string;
  events: RecordingEvent[];
  /** Length in seconds, including the hold on the last frame. */
  duration: number;
  commands?: CommandResult[];
  warnings?: string[];
  usedPty?: boolean;
  ptyAvailable?: boolean;
  /** What each visible command printed, as plain text. */
  transcript?: { command: string; output: string }[];
  /** Fingerprint of the transcript, used by check(). */
  outHash?: string;
  settings?: TapeSettings;
}

export interface TapeSettings {
  title?: string;
  output?: string;
  theme?: ThemeChoice;
  window?: 'mac' | 'plain' | 'none';
  cols?: number;
  rows?: number | 'auto';
  fontSize?: number;
  padding?: number;
  hold?: number;
  loop?: boolean;
  progress?: boolean;
  cursor?: boolean;
  pty?: 'auto' | 'on' | 'off';
  redact?: boolean;
  endPrompt?: boolean;
  maxRows?: number;
  replace?: { pattern: string; regex: boolean; flags: string; to: string }[];
  volatile?: ({ preset: 'durations' | 'dates' | 'hashes' } | { pattern: string; regex: boolean; flags: string })[];
}

/** Values a tape can change part of the way through. */
export interface TapeState {
  prompt?: string;
  promptColor?: string;
  /** Milliseconds per key. 0 types a command in one go. */
  typing?: number;
  speed?: number;
  maxIdle?: number;
  shell?: string;
  timeout?: number;
  gap?: number;
}

export interface Tape {
  settings: TapeSettings;
  steps: { type: string; line?: number; [key: string]: unknown }[];
}

export class TapeError extends Error {
  line?: number;
}

export function parseTape(text: string): Tape;
/** True when the text is a tape for VHS (the GIF recorder), which nogif does not read. */
export function isVhsTape(text: string): boolean;
export function tapeFromCommands(commands: string[], settings?: TapeSettings): Tape;
export function transcriptText(transcript: { command: string; output: string }[]): string;

export interface RunOptions {
  /** Folder the commands run in. Defaults to the current one. */
  cwd?: string;
  /** Settings that win over the tape's own. */
  overrides?: TapeSettings;
  state?: TapeState;
  onStep?: (step: Tape['steps'][number]) => void;
  /** Lay the demo out without running any command. */
  dryRun?: boolean;
}

/** Run a tape (text or parsed) and return the recording. This runs the tape's commands on this machine. */
export function runTape(tape: string | Tape, options?: RunOptions): Promise<Recording>;

/**
 * Run commands, or a tape given as text, and return the recording.
 * This runs the commands on this machine, exactly as a shell script would.
 */
export function record(
  input: string | string[],
  options?: { cwd?: string; settings?: TapeSettings; state?: TapeState; onStep?: RunOptions['onStep'] },
): Promise<Recording>;

export interface RenderOptions {
  theme?: ThemeChoice;
  fontSize?: number;
  padding?: number;
  window?: 'mac' | 'plain' | 'none';
  title?: string;
  loop?: boolean;
  progress?: boolean;
  cursor?: boolean;
  /** true for a still image of the last frame, or a number of seconds for a still image of that moment. */
  static?: boolean | number;
  /** Tallest picture, in lines, when the recording has no fixed height. Default 30. */
  maxRows?: number;
  /** From makeMeta(): lets check() tell later whether the picture is still true. */
  meta?: object;
  /** Called with a sentence for anything that could not be shown as asked. */
  onWarning?: (message: string) => void;
}

/** Draw a recording as an SVG. */
export function render(recording: Recording, options?: RenderOptions): string;

export function makeMeta(tapeText: string, recording: Recording): { v: number; tape: string; out: string; text?: string };
export function readMeta(svg: string): { v: number; tape: string; out: string; text?: string } | null;

export interface CheckResult {
  status: 'fresh' | 'stale' | 'missing' | 'unknown';
  reason: string;
  recording?: Recording;
  /** The transcript stored in the SVG and the one the commands give now. */
  before?: string;
  after?: string;
}

/** Run the tape again and say whether the SVG still shows what the commands print. */
export function check(tapeText: string, svg: string | null, options?: RunOptions): Promise<CheckResult>;

/** Read an asciinema recording (.cast, versions 1 to 3). */
export function fromCast(text: string, options?: { speed?: number; maxIdle?: number; hold?: number; markers?: boolean }): Recording;
/** Write a recording as an asciinema version 2 file. */
export function toCast(recording: Recording): string;

/** Width of a string in terminal cells. */
export function stringWidth(text: string): number;

export interface Timeline {
  cols: number;
  rows: number;
  duration: number;
  title: string;
  finalText: string;
  [key: string]: unknown;
}
export function buildTimeline(recording: Recording, options?: { minFrame?: number; minRows?: number; maxRows?: number; onMissedHighlight?: (pattern: string) => void }): Timeline;
export function renderSvg(timeline: Timeline, options?: Omit<RenderOptions, 'maxRows' | 'onWarning'> & { description?: string; stats?: { icons?: string[] } }): string;

/** The terminal emulator nogif draws from. */
export class Terminal {
  constructor(options?: { cols?: number; rows?: number; onReply?: (data: string) => void });
  cols: number;
  rows: number;
  x: number;
  y: number;
  title: string;
  cursorVisible: boolean;
  readonly cursorX: number;
  write(data: string): void;
  /** The screen as plain text, without trailing spaces or trailing empty lines. */
  text(): string;
  rowText(y: number): string;
  rowCells(y: number): { ch: string; w: number; style: { fg: string; bg: string; flags: number } }[];
}
