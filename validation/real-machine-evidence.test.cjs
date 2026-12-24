const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'validation', 'real-machine-evidence.mjs');
const releaseDir = path.join(root, 'release');
const moduleUrl = require('node:url').pathToFileURL(script).href;

function cli(args, options = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...(options.env || {}) },
    timeout: 180000,
  });
}

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'harness-share-evidence-test-')); }
function initFixture(parent) {
  const evidence = path.join(parent, 'evidence');
  const result = cli(['init', '--kit', releaseDir, '--evidence', evidence, '--operator-alias', 'fixture', '--confirm-non-build'], {
    env: { HARNESS_SHARE_EVIDENCE_FIXTURE: '1' },
  });
  assert.equal(result.status, 0, result.stderr);
  return evidence;
}

test('verdict requires every real check and never treats optional NOT_RUN as a pass blocker', async () => {
  const { CHECKS, OPTIONAL_CHECKS, computeVerdict } = await import(moduleUrl);
  const checks = Object.fromEntries([...Object.keys(CHECKS), ...Object.keys(OPTIONAL_CHECKS)].map((key) => [key, { status: 'PASS' }]));
  const state = { fixture: false, checks };
  checks.voiceOver.status = 'NOT_RUN';
  assert.equal(computeVerdict(state), 'PASS');
  checks.finderClean.status = 'NOT_RUN';
  assert.equal(computeVerdict(state), 'NOT_READY');
  checks.finderClean.status = 'FAIL';
  assert.equal(computeVerdict(state), 'FAIL');
  state.fixture = true;
  assert.equal(computeVerdict(state), 'FIXTURE');
});

test('sanitizer removes home paths, usernames, bearer tokens and request UUIDs', async () => {
  const { sanitizeText } = await import(moduleUrl);
  const home = path.join(path.sep, 'Users', 'example');
  const input = `${home}/file Bearer abcdefghijklmnopqrstuvwxyz123456 123e4567-e89b-12d3-a456-426614174000`;
  const output = sanitizeText(input, home, 'example');
  assert.equal(output.includes(home), false);
  assert.equal(output.includes('abcdefghijklmnopqrstuvwxyz123456'), false);
  assert.equal(output.includes('123e4567-e89b-12d3-a456-426614174000'), false);
  assert.equal(output.includes('[REDACTED]'), true);
});

test('real kit initializes fixture evidence and finalizes a clearly non-publishable ZIP', () => {
  const parent = tempDir();
  try {
    const evidence = initFixture(parent);
    const state = JSON.parse(fs.readFileSync(path.join(evidence, 'state.json'), 'utf8'));
    assert.equal(state.fixture, true);
    assert.equal(state.checks.packageIntegrity.status, 'PASS');
    assert.equal(state.checks.finderClean.status, 'PENDING');
    const finalized = cli(['finalize', '--evidence', evidence]);
    assert.equal(finalized.status, 0, finalized.stderr);
    const result = JSON.parse(finalized.stdout);
    assert.equal(result.verdict, 'FIXTURE');
    const report = fs.readFileSync(path.join(evidence, 'REAL-MACHINE-REPORT.md'), 'utf8');
    assert.match(report, /禁止用于发布/);
    const entries = spawnSync('unzip', ['-Z1', result.evidenceZip], { encoding: 'utf8' });
    assert.equal(entries.status, 0, entries.stderr);
    assert.equal(entries.stdout.split('\n').some((item) => item.startsWith('work/')), false);
    assert.equal(fs.existsSync(path.join(evidence, 'evidence-manifest.json')), true);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('manual PASS requires evidence and sensitive notes are rejected', () => {
  const parent = tempDir();
  try {
    const evidence = initFixture(parent);
    const missing = cli(['record', '--evidence', evidence, '--key', 'finderClean', '--status', 'PASS', '--note', '没有附截图']);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /PASS 必须附至少一个证据文件/);
    fs.writeFileSync(path.join(evidence, 'screenshots', 'fixture.png'), 'fixture only');
    const unsafeNote = path.join(path.sep, 'Users', 'someone', 'secret.png');
    const unsafe = cli(['record', '--evidence', evidence, '--key', 'finderClean', '--status', 'PASS', '--note', unsafeNote, '--evidence-file', 'screenshots/fixture.png']);
    assert.notEqual(unsafe.status, 0);
    assert.match(unsafe.stderr, /请先脱敏/);
    const uuidNote = cli(['record', '--evidence', evidence, '--key', 'finderClean', '--status', 'PASS', '--note', '123e4567-e89b-12d3-a456-426614174000', '--evidence-file', 'screenshots/fixture.png']);
    assert.notEqual(uuidNote.status, 0);
    assert.match(uuidNote.stderr, /请先脱敏/);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('finalize revalidates PASS evidence and removes screenshots invalidate a prior pass', async () => {
  const parent = tempDir();
  try {
    const evidence = path.join(parent, 'evidence');
    const initialized = cli(['init', '--kit', releaseDir, '--evidence', evidence, '--operator-alias', 'evidence-recheck', '--confirm-non-build'], {
      env: { HARNESS_SHARE_EVIDENCE_FIXTURE: '0' },
    });
    assert.equal(initialized.status, 0, initialized.stderr);
    const { CHECKS } = await import(moduleUrl);
    const stateFile = path.join(evidence, 'state.json');
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    fs.writeFileSync(path.join(evidence, 'logs', 'recheck.log'), 'controlled test evidence');
    fs.writeFileSync(path.join(evidence, 'screenshots', 'recheck.png'), 'controlled test image');
    for (const [key, definition] of Object.entries(CHECKS)) {
      state.checks[key] = {
        status: 'PASS',
        evidence: [definition.screenshot ? 'screenshots/recheck.png' : 'logs/recheck.log'],
        note: 'controlled final revalidation test',
        updatedAt: new Date().toISOString(),
      };
    }
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    fs.rmSync(path.join(evidence, 'screenshots', 'recheck.png'));
    const finalized = cli(['finalize', '--evidence', evidence]);
    assert.equal(finalized.status, 2, finalized.stderr);
    const result = JSON.parse(finalized.stdout);
    assert.equal(result.verdict, 'NOT_READY');
    const reread = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(reread.checks.finderClean.status, 'NOT_RUN');
    assert.equal(reread.checks.packageIntegrity.status, 'PASS');
    assert.match(fs.readFileSync(path.join(evidence, 'logs', '97-finalize-evidence-check.log'), 'utf8'), /降级为 NOT_RUN/);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('snapshot without --smoke clears stale smoke PASS evidence', () => {
  const parent = tempDir();
  try {
    const evidence = initFixture(parent);
    const stateFile = path.join(evidence, 'state.json');
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    state.checks.smokeClean = {
      status: 'PASS', evidence: ['logs/stale-smoke.log'], note: 'stale test result', updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(evidence, 'logs', 'stale-smoke.log'), 'stale test only');
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    cli(['snapshot', '--evidence', evidence, '--phase', 'clean']);
    const reread = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(reread.checks.smokeClean.status, 'PENDING');
    assert.deepEqual(reread.checks.smokeClean.evidence, []);
    assert.match(reread.checks.smokeClean.note, /未请求 --smoke/);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('noAutoSend PASS requires and revalidates the 60 second observation timeline', () => {
  const parent = tempDir();
  try {
    const evidence = path.join(parent, 'evidence');
    const initialized = cli(['init', '--kit', releaseDir, '--evidence', evidence, '--operator-alias', 'timeline-test', '--confirm-non-build'], {
      env: { HARNESS_SHARE_EVIDENCE_FIXTURE: '0' },
    });
    assert.equal(initialized.status, 0, initialized.stderr);
    fs.writeFileSync(path.join(evidence, 'screenshots', '06-no-auto-send.png'), 'controlled image only');
    fs.writeFileSync(path.join(evidence, 'logs', '05-no-auto-send-timeline.md'), 'controlled timeline only');
    const base = ['record', '--evidence', evidence, '--key', 'noAutoSend', '--status', 'PASS', '--note', '60秒无输入观察测试'];
    const missing = cli([...base, '--evidence-file', 'screenshots/06-no-auto-send.png']);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /缺少必需证据.*05-no-auto-send-timeline\.md/);
    const missingNativeLog = cli([...base, '--evidence-file', 'screenshots/06-no-auto-send.png', '--evidence-file', 'logs/05-no-auto-send-timeline.md']);
    assert.notEqual(missingNativeLog.status, 0);
    assert.match(missingNativeLog.stderr, /缺少必需证据.*05-native-events\.log/);
    fs.writeFileSync(path.join(evidence, 'logs', '05-native-events.log'), 'controlled HarnessShare viewDidLoad only');
    const recorded = cli([...base, '--evidence-file', 'screenshots/06-no-auto-send.png', '--evidence-file', 'logs/05-no-auto-send-timeline.md', '--evidence-file', 'logs/05-native-events.log']);
    assert.equal(recorded.status, 0, recorded.stderr);
    fs.rmSync(path.join(evidence, 'logs', '05-no-auto-send-timeline.md'));
    const finalized = cli(['finalize', '--evidence', evidence]);
    assert.equal(finalized.status, 2, finalized.stderr);
    const state = JSON.parse(fs.readFileSync(path.join(evidence, 'state.json'), 'utf8'));
    assert.equal(state.checks.noAutoSend.status, 'NOT_RUN');
    assert.match(fs.readFileSync(path.join(evidence, 'logs', '97-finalize-evidence-check.log'), 'utf8'), /noAutoSend: PASS 缺少必需证据/);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('CLI main runs through a symlinked script path', () => {
  const parent = tempDir();
  try {
    const linkedScript = path.join(parent, 'real-machine-evidence.mjs');
    fs.symlinkSync(script, linkedScript);
    const result = cli([]);
    assert.equal(result.status, 0, result.stderr);
    const linked = spawnSync(process.execPath, [linkedScript, 'help'], {
      encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 30000,
    });
    assert.equal(linked.status, 0, linked.stderr);
    assert.match(linked.stdout, /init --kit/);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('a modified nested install archive is rejected before evidence creation', () => {
  const parent = tempDir();
  try {
    const kit = path.join(parent, 'kit');
    fs.mkdirSync(kit);
    const name = 'HarnessShare-release-macOS-1.0.12.zip';
    fs.writeFileSync(path.join(kit, name), 'not the verified archive');
    const result = cli(['init', '--kit', kit, '--evidence', path.join(parent, 'evidence'), '--operator-alias', 'fixture', '--confirm-non-build']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SHA-256 不匹配/);
    assert.equal(fs.existsSync(path.join(parent, 'evidence', 'state.json')), false);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});
