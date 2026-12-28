import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRules, userRules, replaceInChunks, replaceInText } from '../src/redact.js';

const MASK = '\u2022'.repeat(8);
const rules = defaultRules({ home: '/Users/athul' });
const clean = (text) => replaceInText(text, rules);

test('the home folder becomes ~', () => {
  assert.equal(clean('cd /Users/athul/code/app && ls /Users/athul'), 'cd ~/code/app && ls ~');
  assert.equal(replaceInText('C:\\Users\\athul\\app and C:/Users/athul/app', defaultRules({ home: 'C:\\Users\\athul' })), '~\\app and ~/app');
});

test('a very short home folder is left alone', () => {
  assert.equal(replaceInText('/ and /r here', defaultRules({ home: '/r' })).includes('~'), false);
});

test('well-known kinds of keys are masked', () => {
  const samples = [
    'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8',
    'github_pat_' + '11ABCDEFG0abcdefghijkl_mnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV',
    'sk-' + 'proj-abcdefghijklmnopqrstuvwxyz123456',
    'AKIA' + 'IOSFODNN7EXAMPLE',
    'xoxb-' + '123456789012-abcdefghijkl',
    'npm_' + 'abcdefghijklmnopqrstuvwxyz0123456789',
    'sk_' + 'live_a1B2c3D4e5F6g7H8i9J0k1L2',
    'rk_' + 'test_a1B2c3D4e5F6g7H8i9J0k1L2',
    'whsec_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6',
    'glpat-' + 'a1B2c3D4e5F6g7H8i9J0',
    'hf_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7',
    'SG.' + 'a1B2c3D4e5F6g7H8i9J0k1.' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0u1V',
    'GOCSPX-' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4',
    'ASIA' + 'IOSFODNN7EXAMPLE',
    'xapp-' + '1-A0123456789-1234567890-abcdef0123',
    'eyJhbGciOiJIUzI1NiJ9.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0.' + 'dozjgNryP4J3jVmNHl0w5N',
  ];
  for (const s of samples) {
    const out = clean(`using ${s} now`);
    assert.equal(out, `using ${MASK} now`, s);
  }
});

test('values next to a name that says secret are masked, and the name stays', () => {
  assert.equal(clean('API_KEY=abcdef123456'), 'API_KEY=' + MASK);
  assert.equal(clean('export STRIPE_SECRET="sk_live_abcdef"'), 'export STRIPE_SECRET="' + MASK + '"');
  assert.equal(clean('password: hunter2hunter2'), 'password: ' + MASK);
  assert.equal(clean('"token": "abc123def456"'), '"token": "' + MASK + '"');
  assert.equal(clean('DB_PASSWORD=s3cr3t-value other=fine'), 'DB_PASSWORD=' + MASK + ' other=fine');
});

test('a password inside an address is masked, and the rest stays', () => {
  assert.equal(clean('postgres://admin:hunter2@db.example.test:5432/app'), `postgres://admin:${MASK}@db.example.test:5432/app`);
  assert.equal(clean('redis://:hunter2@localhost:6379'), `redis://:${MASK}@localhost:6379`);
  assert.equal(clean('git clone https://me:abc123@example.test/a.git'), `git clone https://me:${MASK}@example.test/a.git`);
  assert.equal(clean('https://hooks.slack.com/' + 'services/T0123/B0123/a1B2c3D4e5'), `https://hooks.slack.com/services/${MASK}`);
});

test('the key in an authorization header is masked, and its kind stays', () => {
  assert.equal(clean('curl -H "Authorization: Bearer a1b2c3d4e5f6g7h8i9"'), `curl -H "Authorization: Bearer ${MASK}"`);
  assert.equal(clean('authorization: Basic dXNlcjpwYXNzd29yZA=='), `authorization: Basic ${MASK}`);
  assert.equal(clean('sent bearer a1b2c3d4e5f6g7h8i9 to the server'), `sent bearer ${MASK} to the server`);
  assert.equal(clean('token: Bearer a1b2c3d4e5f6g7h8i9').includes('a1b2'), false);
});

test('ordinary text is not touched', () => {
  for (const s of ['12 tests passed in 0.4s', 'token expired, please log in', 'password: ', 'key=ab', 'commit 3f2a9c1 by sk-8', 'https://example.test/a?b=c', 'secret santa list', 'tokens: 12',
    'http://localhost:3000/@me/app', 'https://example.test:8080/a@b', 'git@github.com:me/app.git', 'ssh://git@example.test:22/app',
    'Bearer authentication-required', 'curl -H "Authorization: Bearer $GITHUB_TOKEN"', 'postgres://me:$DB_PASSWORD@localhost/app', 'basic internationalization', 'hf_hub_download', 'sk_live_', 'see hooks.slack.com/services']) {
    assert.equal(clean(s), s, s);
  }
});

test('a match that is split between chunks is still found, and timing is kept', () => {
  const chunks = [{ t: 0, data: 'path /Users/a' }, { t: 50, data: 'thul/app\r\nAPI_' }, { t: 90, data: 'KEY=abcdef' }, { t: 120, data: '123456 ok' }];
  const out = replaceInChunks(chunks, rules);
  assert.equal(out.map((c) => c.data).join(''), `path ~/app\r\nAPI_KEY=${MASK} ok`);
  // The replacement lands where the match began; a chunk left empty is dropped.
  assert.deepEqual(out.map((c) => [c.t, c.data]), [[0, 'path ~'], [50, `/app\r\nAPI_KEY=${MASK}`], [120, ' ok']]);
});

test('chunks are left exactly alone when nothing matches', () => {
  const chunks = [{ t: 0, data: 'hello ' }, { t: 10, data: 'world' }];
  assert.deepEqual(replaceInChunks(chunks, rules), chunks);
});

test('your own replacements work as plain text and as patterns', () => {
  const mine = userRules([
    { pattern: 'acme-prod-7', regex: false, flags: '', to: 'my-server' },
    { pattern: 'user-(\\d+)', regex: true, flags: '', to: 'user-$1-x' },
    { pattern: 'a.b', regex: false, flags: '', to: '$1' },
  ]);
  assert.equal(replaceInText('ssh acme-prod-7 as user-42 then a.b and axb', mine), 'ssh my-server as user-42-x then $1 and axb');
});
