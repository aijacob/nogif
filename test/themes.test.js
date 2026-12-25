import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, AUTO, themeNames, resolveTheme, color256 } from '../src/themes.js';

const HEX = /^#[0-9a-f]{6}$/;
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every theme is complete', () => {
  for (const [name, t] of Object.entries(THEMES)) {
    assert.match(t.bg, HEX, name);
    assert.match(t.fg, HEX, name);
    assert.equal(t.colors.length, 16, name);
    for (const c of [...t.colors, t.border, t.dim, t.accent]) assert.match(c, HEX, name);
    assert.equal(typeof t.dark, 'boolean');
    assert.equal(t.dark, lum(t.bg) < 0.2, `${name} is labelled ${t.dark ? 'dark' : 'light'}`);
  }
});

test('text is readable on every theme', () => {
  for (const [name, t] of Object.entries(THEMES)) {
    assert.ok(contrast(t.fg, t.bg) >= 4, `${name}: text contrast ${contrast(t.fg, t.bg).toFixed(2)}`);
    // Red, green, yellow, blue, magenta, cyan: the colours programs print in.
    // Yellow on a light background is weak in every palette, so the bar is
    // set to catch a wrong value, not to judge the palette.
    for (const i of [1, 2, 3, 4, 5, 6]) {
      assert.ok(contrast(t.colors[i], t.bg) >= 2, `${name}: colour ${i} contrast ${contrast(t.colors[i], t.bg).toFixed(2)}`);
    }
  }
});

test('the paired themes name a light and a dark side', () => {
  for (const [name, [light, dark]] of Object.entries(AUTO)) {
    assert.equal(THEMES[light].dark, false, name);
    assert.equal(THEMES[dark].dark, true, name);
    const r = resolveTheme(name);
    assert.equal(r.light, THEMES[light]);
    assert.equal(r.dark, THEMES[dark]);
  }
});

test('the default is the pair that follows GitHub light and dark', () => {
  assert.deepEqual(resolveTheme(undefined), { light: THEMES['github-light'], dark: THEMES['github-dark'] });
  assert.deepEqual(resolveTheme(''), resolveTheme('auto'));
  assert.deepEqual(resolveTheme('Dracula'), { light: THEMES.dracula, dark: null });
});

test('themeNames lists pairs first, then single themes', () => {
  const names = themeNames();
  assert.equal(names[0], 'auto');
  assert.equal(names.length, Object.keys(THEMES).length + Object.keys(AUTO).length);
  assert.equal(new Set(names).size, names.length);
});

test('an unknown theme is refused with the list of real ones', () => {
  assert.throws(() => resolveTheme('neon'), (e) => e.userFacing === true && /Unknown theme "neon"\. Try one of: auto, /.test(e.message));
});

test('a custom theme fills in what it leaves out', () => {
  const colors = Array.from({ length: 16 }, (_, i) => '#' + (i * 17).toString(16).padStart(2, '0').repeat(3));
  const r = resolveTheme({ bg: '#000000', fg: '#ffffff', colors });
  assert.equal(r.dark, null);
  assert.equal(r.light.accent, colors[4]);
  assert.match(r.light.border, HEX);
  assert.match(r.light.dim, HEX);
  assert.equal(r.light.dark, true);
  const pair = resolveTheme({ light: { bg: '#fff', fg: '#000', colors }, dark: { bg: '#000', fg: '#fff', colors } });
  assert.equal(pair.light.bg, '#fff');
  assert.equal(pair.dark.bg, '#000');
  for (const bad of [{ bg: '#000', fg: '#fff' }, { bg: 'black', fg: '#fff', colors }, { bg: '#000', fg: '#fff', colors: colors.slice(1) }, { bg: '#000', fg: '#fff', colors: colors.map(() => 'red') }]) {
    assert.throws(() => resolveTheme(bad), (e) => e.userFacing === true);
  }
});

test('the 256 colour palette follows the standard', () => {
  assert.equal(color256(16), '#000000');
  assert.equal(color256(21), '#0000ff');
  assert.equal(color256(46), '#00ff00');
  assert.equal(color256(196), '#ff0000');
  assert.equal(color256(208), '#ff8700');
  assert.equal(color256(231), '#ffffff');
  assert.equal(color256(232), '#080808');
  assert.equal(color256(255), '#eeeeee');
});
