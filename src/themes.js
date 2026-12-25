// Colour themes. Each one is: background, text, 16 terminal colours, and a few
// extras for the window. "auto" pairs a light and a dark theme and lets the
// reader's own light or dark setting choose.

const T = (bg, fg, colors, extra = {}) => ({ bg, fg, colors: colors.split(' ').map((c) => '#' + c), ...extra });

export const THEMES = {
  'github-light': T('#ffffff', '#1f2328',
    '24292f cf222e 116329 4d2d00 0969da 8250df 1b7c83 6e7781 57606a a40e26 1a7f37 633c01 218bff a475f9 3192aa 8c959f',
    { border: '#d0d7de', dim: '#656d76', accent: '#0969da', dark: false }),
  'github-dark': T('#0d1117', '#e6edf3',
    '484f58 ff7b72 3fb950 d29922 58a6ff bc8cff 39c5cf b1bac4 6e7681 ffa198 56d364 e3b341 79c0ff d2a8ff 56d4dd ffffff',
    { border: '#30363d', dim: '#7d8590', accent: '#58a6ff', dark: true }),
  dracula: T('#282a36', '#f8f8f2',
    '21222c ff5555 50fa7b f1fa8c bd93f9 ff79c6 8be9fd f8f8f2 6272a4 ff6e6e 69ff94 ffffa5 d6acff ff92df a4ffff ffffff',
    { border: '#44475a', dim: '#6272a4', accent: '#bd93f9', dark: true }),
  nord: T('#2e3440', '#d8dee9',
    '3b4252 bf616a a3be8c ebcb8b 81a1c1 b48ead 88c0d0 e5e9f0 4c566a bf616a a3be8c ebcb8b 81a1c1 b48ead 8fbcbb eceff4',
    { border: '#434c5e', dim: '#7b88a1', accent: '#88c0d0', dark: true }),
  'one-dark': T('#282c34', '#abb2bf',
    '3f4451 e06c75 98c379 e5c07b 61afef c678dd 56b6c2 abb2bf 5c6370 e06c75 98c379 e5c07b 61afef c678dd 56b6c2 ffffff',
    { border: '#3e4451', dim: '#5c6370', accent: '#61afef', dark: true }),
  'tokyo-night': T('#1a1b26', '#c0caf5',
    '15161e f7768e 9ece6a e0af68 7aa2f7 bb9af7 7dcfff a9b1d6 414868 f7768e 9ece6a e0af68 7aa2f7 bb9af7 7dcfff c0caf5',
    { border: '#292e42', dim: '#565f89', accent: '#7aa2f7', dark: true }),
  catppuccin: T('#1e1e2e', '#cdd6f4',
    '45475a f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 bac2de 585b70 f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 a6adc8',
    { border: '#313244', dim: '#6c7086', accent: '#cba6f7', dark: true }),
  'catppuccin-latte': T('#eff1f5', '#4c4f69',
    '5c5f77 d20f39 40a02b df8e1d 1e66f5 ea76cb 179299 acb0be 6c6f85 d20f39 40a02b df8e1d 1e66f5 ea76cb 179299 bcc0cc',
    { border: '#ccd0da', dim: '#8c8fa1', accent: '#8839ef', dark: false }),
  gruvbox: T('#282828', '#ebdbb2',
    '282828 cc241d 98971a d79921 458588 b16286 689d6a a89984 928374 fb4934 b8bb26 fabd2f 83a598 d3869b 8ec07c ebdbb2',
    { border: '#3c3836', dim: '#928374', accent: '#fabd2f', dark: true }),
  'solarized-dark': T('#002b36', '#839496',
    '073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5 586e75 cb4b16 586e75 657b83 839496 6c71c4 93a1a1 fdf6e3',
    { border: '#073642', dim: '#586e75', accent: '#268bd2', dark: true }),
  'solarized-light': T('#fdf6e3', '#657b83',
    '073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5 002b36 cb4b16 586e75 657b83 839496 6c71c4 93a1a1 fdf6e3',
    { border: '#eee8d5', dim: '#93a1a1', accent: '#268bd2', dark: false }),
  monokai: T('#272822', '#f8f8f2',
    '272822 f92672 a6e22e f4bf75 66d9ef ae81ff a1efe4 f8f8f2 75715e f92672 a6e22e f4bf75 66d9ef ae81ff a1efe4 f9f8f5',
    { border: '#3e3d32', dim: '#75715e', accent: '#a6e22e', dark: true }),
};

/** Themes that switch with the reader's light or dark setting: [light, dark]. */
export const AUTO = {
  auto: ['github-light', 'github-dark'],
  'catppuccin-auto': ['catppuccin-latte', 'catppuccin'],
  'solarized-auto': ['solarized-light', 'solarized-dark'],
};

export function themeNames() {
  return [...Object.keys(AUTO), ...Object.keys(THEMES)];
}

/**
 * Resolve a theme name or object to { light, dark } where dark may be null.
 * A custom theme is { bg, fg, colors: [16 hex strings], border?, dim?, accent? }.
 */
export function resolveTheme(theme) {
  if (theme && typeof theme === 'object') {
    if (theme.light && theme.dark) return { light: checked(theme.light), dark: checked(theme.dark) };
    return { light: checked(theme), dark: null };
  }
  const name = String(theme || 'auto').toLowerCase();
  if (AUTO[name]) return { light: THEMES[AUTO[name][0]], dark: THEMES[AUTO[name][1]] };
  if (THEMES[name]) return { light: THEMES[name], dark: null };
  throw userError(`Unknown theme "${theme}". Try one of: ${themeNames().join(', ')}`);
}

const HEX = /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/;

// An error whose message is meant for the person at the keyboard, not a bug report.
function userError(message) {
  return Object.assign(new Error(message), { userFacing: true });
}

function checked(t) {
  if (!t || !HEX.test(t.bg) || !HEX.test(t.fg) || !Array.isArray(t.colors) || t.colors.length !== 16 || !t.colors.every((c) => HEX.test(c))) {
    throw userError('A custom theme needs bg, fg and 16 colors, all as #rrggbb.');
  }
  const out = { bg: t.bg, fg: t.fg, colors: t.colors.slice() };
  out.border = HEX.test(t.border || '') ? t.border : mix(t.bg, t.fg, 0.18);
  out.dim = HEX.test(t.dim || '') ? t.dim : mix(t.bg, t.fg, 0.5);
  out.accent = HEX.test(t.accent || '') ? t.accent : t.colors[4];
  out.dark = luminance(t.bg) < 0.4;
  return out;
}

function rgb(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(a, b, t) {
  const x = rgb(a);
  const y = rgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const LEVELS = [0, 95, 135, 175, 215, 255];

/** Colours 16 to 255 of the standard 256-colour palette. */
export function color256(n) {
  if (n >= 232) {
    const v = (8 + (n - 232) * 10).toString(16).padStart(2, '0');
    return '#' + v + v + v;
  }
  const i = n - 16;
  const r = LEVELS[Math.floor(i / 36)];
  const g = LEVELS[Math.floor(i / 6) % 6];
  const b = LEVELS[i % 6];
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}
