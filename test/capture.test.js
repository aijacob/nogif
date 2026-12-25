import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCommand, canUsePty, shellCommand, childEnv } from '../src/capture.js';

const text = (r) => r.chunks.map((c) => c.data).join('');
const hasPty = canUsePty();

test('captures what a command prints and how it ended', async () => {
  const r = await runCommand('node -e "console.log(String(6*7))"');
  assert.equal(text(r).trim(), '42');
  assert.equal(r.code, 0);
  assert.equal(r.timedOut, false);
  assert.ok(r.ms > 0);
  assert.equal(r.pty, hasPty);
});

test('lines end the way a terminal ends them', async () => {
  const r = await runCommand('node -e "console.log(String(1));console.log(String(2))"');
  assert.equal(text(r), '1\r\n2\r\n');
});

test('reports the exit code of a command that fails', async () => {
  const r = await runCommand('node -e "process.exit(3)"');
  assert.equal(r.code, 3);
});

test('a command that does not exist ends with an error code, not a crash', async () => {
  const r = await runCommand('definitely-not-a-real-command-xyz');
  assert.notEqual(r.code, 0);
  assert.ok(text(r).length > 0, 'the message of the shell is part of the output');
});

test('error output is captured as well', async () => {
  const r = await runCommand('node -e "console.error(String.fromCharCode(111,111,112,115))"');
  assert.match(text(r), /oops/);
});

test('stops a command that runs too long', async () => {
  const started = Date.now();
  const r = await runCommand('node -e "setTimeout(function(){},30000)"', { timeout: 1 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 8000);
});

test('gives the command your variables and a colour terminal', async () => {
  const r = await runCommand('node -p "[process.env.NOGIF_T,process.env.TERM,process.env.COLORTERM,process.env.NO_COLOR].join()"', { env: { NOGIF_T: 'yes' } });
  assert.equal(text(r).trim(), 'yes,xterm-256color,truecolor,');
});

test('runs in the folder it is given', async () => {
  const r = await runCommand('node -p "process.cwd()"', { cwd: process.cwd() });
  assert.equal(text(r).trim().toLowerCase(), process.cwd().toLowerCase());
});

test('inside a real terminal, programs see a terminal of the right size', { skip: hasPty ? false : 'needs Python 3 on macOS or Linux' }, async () => {
  const r = await runCommand('node -p "[process.stdout.isTTY,process.stdout.columns,process.stdout.rows].join()"', { cols: 72, rows: 18 });
  assert.equal(text(r).trim(), 'true,72,18');
  assert.equal(r.pty, true);
});

test('without a real terminal, programs are still asked for colour', async () => {
  const r = await runCommand('node -p "[!!process.stdout.isTTY,process.env.FORCE_COLOR,process.env.COLUMNS].join()"', { pty: 'off', cols: 72 });
  assert.equal(text(r).trim(), 'false,3,72');
  assert.equal(r.pty, false);
});

test('waits for text, types and presses keys', async () => {
  const program = "process.stdout.write('name? ');process.stdin.once('data',function(d){console.log('hello '+String(d).trim());process.exit(0)})";
  for (const pty of hasPty ? ['auto', 'off'] : ['off']) {
    const r = await runCommand(`node -e "${program}"`, {
      pty, timeout: 15, typing: 1,
      script: [{ do: 'wait', pattern: 'name?', regex: false }, { do: 'send', text: 'Athul' }, { do: 'key', data: '\r' }],
    });
    // With or without a real terminal, the picture shows the answer being typed.
    assert.equal(text(r), 'name? Athul\r\nhello Athul\r\n', pty);
    assert.equal(r.code, 0, pty);
  }
});

test('a wait finds its text after a great deal of other output, and each wait moves on', async () => {
  // 400,000 characters of noise, then two prompts that read the same.
  const program = "process.stdout.write(String.fromCharCode(46).repeat(400000));var n=0;process.stdout.write(' again? ');process.stdin.on('data',function(d){n++;if(n<2)process.stdout.write(' again? ');else{console.log(' done '+n);process.exit(0)}})";
  const r = await runCommand(`node -e "${program}"`, {
    timeout: 20, typing: 1, waitTimeout: 8,
    script: [{ do: 'wait', pattern: 'again?', regex: false }, { do: 'send', text: 'a' }, { do: 'key', data: '\r' }, { do: 'wait', pattern: 'again?', regex: false }, { do: 'send', text: 'b' }, { do: 'key', data: '\r' }],
  });
  assert.match(text(r).slice(-200), /done 2/);
  assert.equal(r.code, 0);
  assert.ok(r.ms < 7000, 'no wait ran into its time limit');
});

test('a wait for text that never comes gives up instead of hanging', async () => {
  const started = Date.now();
  const r = await runCommand('node -e "console.log(String(1))"', { script: [{ do: 'wait', pattern: 'never', regex: false }], waitTimeout: 1 });
  assert.equal(r.code, 0);
  assert.ok(Date.now() - started < 6000);
});

test('large and non-English output arrives whole', async () => {
  const big = await runCommand('node -e "process.stdout.write(String.fromCharCode(120).repeat(1500000))"', { timeout: 30 });
  assert.equal(text(big).length, 1500000);
  const ticks = await runCommand('node -e "process.stdout.write(String.fromCharCode(10004).repeat(60000))"', { timeout: 30 });
  assert.equal(text(ticks), '\u2714'.repeat(60000), 'characters are never cut in half between chunks');
});

test('output is stamped with the time it arrived', async () => {
  const r = await runCommand('node -e "console.log(String(1));setTimeout(function(){console.log(String(2))},300)"');
  assert.ok(r.chunks.length >= 2);
  const first = r.chunks[0].t;
  const last = r.chunks[r.chunks.length - 1].t;
  assert.ok(last - first >= 200, `the second line came ${Math.round(last - first)} ms after the first`);
  for (let i = 1; i < r.chunks.length; i++) assert.ok(r.chunks[i].t >= r.chunks[i - 1].t);
});

test('asking for a real terminal where there is none is an error message', { skip: hasPty ? 'this machine has one' : false }, async () => {
  const r = await runCommand('node -v', { pty: 'on' });
  assert.match(r.error, /needs Python 3/);
});

test('builds the right shell command for each system', () => {
  assert.deepEqual(shellCommand('bash', 'ls -la', 'linux'), { file: 'bash', args: ['-c', 'ls -la'] });
  assert.deepEqual(shellCommand('/bin/zsh', 'ls', 'darwin'), { file: '/bin/zsh', args: ['-c', 'ls'] });
  const cmd = shellCommand('', 'dir', 'win32');
  assert.equal(cmd.file, 'chcp 65001 >nul 2>&1 & dir');
  assert.equal(cmd.viaNodeShell, true);
  assert.equal(shellCommand('cmd', 'dir', 'win32').viaNodeShell, true);
  const ps = shellCommand('powershell', 'Get-ChildItem', 'win32');
  assert.equal(ps.file, 'powershell.exe');
  assert.deepEqual(ps.args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command']);
  assert.match(ps.args[4], /UTF8;Get-ChildItem$/);
  assert.equal(shellCommand('pwsh', 'ls', 'linux').file, 'pwsh');
  assert.deepEqual(shellCommand('bash', 'ls', 'win32'), { file: 'bash', args: ['-c', 'ls'] }, 'Git Bash on Windows');
  const unix = shellCommand('', 'ls', 'linux');
  assert.ok(['bash', '/bin/sh'].includes(unix.file));
  assert.deepEqual(unix.args, ['-c', 'ls']);
});

test('prepares the environment of a command', () => {
  const base = { PATH: '/bin', NO_COLOR: '1', COLUMNS: '200', GIT_CONFIG_COUNT: '2' };
  const inPty = childEnv({ MINE: 'x' }, { pty: true, cols: 80, rows: 24 }, base);
  assert.equal(inPty.NO_COLOR, undefined);
  assert.equal(inPty.PAGER, 'cat');
  assert.equal(inPty.npm_config_update_notifier, 'false');
  assert.equal(inPty.COLUMNS, undefined, 'the terminal itself says how wide it is');
  assert.equal(inPty.FORCE_COLOR, undefined);
  assert.equal(inPty.MINE, 'x');
  assert.equal(inPty.PATH, '/bin');
  const piped = childEnv({ FORCE_COLOR: '0' }, { pty: false, cols: 90, rows: 30 }, base);
  assert.equal(piped.COLUMNS, '90');
  assert.equal(piped.LINES, '30');
  assert.equal(piped.CLICOLOR_FORCE, '1');
  assert.equal(piped.FORCE_COLOR, '0', 'your own values win');
  assert.equal(piped.GIT_CONFIG_COUNT, '3');
  assert.equal(piped.GIT_CONFIG_KEY_2, 'color.ui');
  assert.equal(base.NO_COLOR, '1', 'the original is not changed');
});
