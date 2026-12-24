#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = '1.0.12';
export const FULL_ARCHIVE = `HarnessShare-release-macOS-${VERSION}.zip`;
export const EXPECTED_FULL_SHA256 = '71f4be71ab87b223b8292c98ed395b546545dd2b92b6594d95f35e75acc4019e';
const EXPECTED_INNER_SHA256 = {
  [`dsh-harness-share-${VERSION}.tgz`]: '8401dca08d91d80e75099318d0bf12953b9288eb075adcc5836a8ce90663e489',
  [`HarnessShare-native-macOS-${VERSION}.zip`]: 'e5893e24c445c45d0f37553b27b42ecb76d9f2b6c12d78bc673c915f3d3982a5',
};

export const CHECKS = Object.freeze({
  packageIntegrity: { label: '安装包哈希完整', automatic: true },
  cleanInstall: { label: '非构建机 clean install' },
  hostHealthClean: { label: 'clean install 双端健康', automatic: true },
  smokeClean: { label: 'clean install 未发送 smoke 草稿', automatic: true },
  finderClean: { label: 'clean install 真实 Finder 分享', screenshot: true },
  wechatClean: { label: 'clean install 真实微信分享', screenshot: true },
  reinstall: { label: '同包 reinstall' },
  hostHealthReinstall: { label: 'reinstall 双端健康', automatic: true },
  smokeReinstall: { label: 'reinstall 未发送 smoke 草稿', automatic: true },
  finderReinstall: { label: 'reinstall 真实 Finder 分享', screenshot: true },
  wechatReinstall: { label: 'reinstall 真实微信分享', screenshot: true },
  attachmentActions: { label: '附件 Open / Finder 操作', screenshot: true },
  noAutoSend: { label: '不自动发送或启动 Agent', screenshot: true, requiredEvidence: ['logs/05-no-auto-send-timeline.md', 'logs/05-native-events.log'] },
  noReplay: { label: '重启 DSH 不重放', screenshot: true },
  archivedSessions: { label: '归档会话隐藏与恢复', screenshot: true },
  repeatShare: { label: '同会话第二次附件进入 Composer', screenshot: true },
  sameNameSequence: { label: '同名快捷卡序号与长名后缀', screenshot: true },
  dismissActionCard: { label: '关闭快捷卡不影响原生 ZIP', screenshot: true },
  keyboardFocus: { label: '关闭按钮与焦点转移', screenshot: true },
  privacyReview: { label: '证据隐私复核' },
});
export const OPTIONAL_CHECKS = Object.freeze({
  voiceOver: { label: 'VoiceOver 快捷卡提示（建议）', screenshot: true },
});
const ALL_CHECKS = { ...CHECKS, ...OPTIONAL_CHECKS };
const AUTOMATIC = new Set(Object.entries(CHECKS).filter(([, value]) => value.automatic).map(([key]) => key));

function usage() {
  return `Harness Share ${VERSION} 实机证据采集

用法：
  real-machine-evidence.mjs init --kit <目录> --evidence <目录> --operator-alias <公开别名> --confirm-non-build
  real-machine-evidence.mjs snapshot --evidence <目录> --phase clean|reinstall [--smoke]
  real-machine-evidence.mjs record --evidence <目录> --key <检查键> --status PASS|FAIL|NOT_RUN --note <说明> [--evidence-file <相对路径>]...
  real-machine-evidence.mjs status --evidence <目录>
  real-machine-evidence.mjs finalize --evidence <目录>

真实 UI 项目只能由执行 Agent 在实际观察后 record；脚本不会把 PENDING 自动变成 PASS。`;
}

function parseArgs(argv) {
  const result = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) { result._.push(item); continue; }
    const key = item.slice(2);
    if (key === 'confirm-non-build' || key === 'smoke') { result[key] = true; continue; }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`缺少参数值：${item}`);
    if (key === 'evidence-file') {
      (result.evidenceFiles ||= []).push(value);
    } else {
      if (result[key] !== undefined) throw new Error(`重复参数：${item}`);
      result[key] = value;
    }
    index += 1;
  }
  return result;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeout ?? 180000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...(options.env || {}) },
    cwd: options.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runCapture(command, args, options = {}) {
  try {
    return { code: 0, output: run(command, args, options) };
  } catch (error) {
    return {
      code: typeof error.status === 'number' ? error.status : 1,
      output: `${error.stdout || ''}${error.stderr || ''}${error.message || ''}`,
    };
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function nowStamp() {
  return new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
}

function ensureInsideEvidence(evidenceDir, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\')) {
    throw new Error(`证据路径必须是证据目录内的相对路径：${relative}`);
  }
  const normalized = path.normalize(relative);
  if (normalized === '.' || normalized.startsWith(`..${path.sep}`) || normalized === '..' || normalized.startsWith('work/')) {
    throw new Error(`不允许的证据路径：${relative}`);
  }
  const absolute = path.resolve(evidenceDir, normalized);
  if (!absolute.startsWith(`${path.resolve(evidenceDir)}${path.sep}`)) throw new Error(`证据路径越界：${relative}`);
  return { relative: normalized.split(path.sep).join('/'), absolute };
}

function inspectEvidenceFile(evidenceDir, relative) {
  const target = ensureInsideEvidence(evidenceDir, relative);
  const stat = fs.lstatSync(target.absolute);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('证据必须是证据目录内的普通文件。');
  return target;
}

function statePath(evidenceDir) { return path.join(evidenceDir, 'state.json'); }
function readState(evidenceDir) {
  const state = JSON.parse(fs.readFileSync(statePath(evidenceDir), 'utf8'));
  if (state.version !== VERSION || !state.checks) throw new Error('证据目录版本或结构不匹配。');
  return state;
}
function writeState(evidenceDir, state) {
  const target = statePath(evidenceDir);
  const temporary = `${target}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}
`, { mode: 0o600 });
  fs.renameSync(temporary, target);
}

export function sanitizeText(input, home = os.homedir(), username = '') {
  let text = String(input);
  if (home) text = text.split(home).join('~');
  if (username) text = text.split(username).join('<redacted-user>');
  text = text.replace(new RegExp('/' + 'Users' + '/[^/' + String.fromCharCode(10) + ']+', 'g'), '/<redacted-home>');
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/-]{16,}/gi, 'Bearer [REDACTED]');
  text = text.replace(/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/gi, '[REDACTED-UUID]');
  text = text.replace(/("(?:token|authorization|password|verificationCode)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2');
  return text;
}

function containsSensitiveText(text) {
  const homePattern = new RegExp('/' + 'Users' + '/[^/' + String.fromCharCode(10) + ']+');
  const secretField = /"(?:token|authorization|password|verificationCode)"\s*:\s*"([^"]*)"/gi;
  const exposedSecret = Array.from(text.matchAll(secretField)).some((match) => match[1] !== '[REDACTED]');
  return homePattern.test(text) || /Bearer\s+[A-Za-z0-9._~+/-]{16,}/i.test(text) ||
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i.test(text) || exposedSecret;
}

function assertSafeNote(note) {
  if (typeof note !== 'string' || note.trim().length < 2) throw new Error('--note 必须记录实际观察或失败原因。');
  if (containsSensitiveText(note)) throw new Error('备注含本机路径、会话标识或凭证样式内容，请先脱敏。');
}

function writeSanitizedLog(evidenceDir, relative, text) {
  const target = ensureInsideEvidence(evidenceDir, relative);
  fs.mkdirSync(path.dirname(target.absolute), { recursive: true });
  const username = (() => { try { return run('id', ['-un']).trim(); } catch { return ''; } })();
  fs.writeFileSync(target.absolute, sanitizeText(text, os.homedir(), username), { mode: 0o600 });
  return target.relative;
}

function initialChecks() {
  return Object.fromEntries(Object.entries(ALL_CHECKS).map(([key]) => [key, {
    status: 'PENDING', evidence: [], note: '', updatedAt: null,
  }]));
}

function setCheck(state, key, status, evidence = [], note = '') {
  if (!ALL_CHECKS[key]) throw new Error(`未知检查键：${key}`);
  if (!['PASS', 'FAIL', 'NOT_RUN', 'PENDING'].includes(status)) throw new Error(`无效状态：${status}`);
  state.checks[key] = { status, evidence, note, updatedAt: new Date().toISOString() };
}

function commandInit(args) {
  if (process.platform !== 'darwin') throw new Error('本检测包只支持 macOS。');
  if (!args.kit || !args.evidence || !args['operator-alias'] || !args['confirm-non-build']) {
    throw new Error(`init 需要 --kit、--evidence、--operator-alias 和 --confirm-non-build。
${usage()}`);
  }
  const machine = run('uname', ['-m']).trim();
  if (machine !== 'arm64') throw new Error(`需要真实 Apple Silicon Mac，当前 uname -m=${machine}`);
  const kitDir = path.resolve(args.kit);
  const archive = path.join(kitDir, FULL_ARCHIVE);
  if (!fs.existsSync(archive)) throw new Error(`检测包内缺少 ${FULL_ARCHIVE}`);
  const actualHash = sha256(archive);
  if (actualHash !== EXPECTED_FULL_SHA256) {
    throw new Error(`最终安装合集 SHA-256 不匹配：${actualHash}；预期 ${EXPECTED_FULL_SHA256}`);
  }
  const evidenceDir = path.resolve(args.evidence);
  if (fs.existsSync(evidenceDir)) {
    if (fs.readdirSync(evidenceDir).length > 0) throw new Error('证据目录已存在且非空；请换一个新目录，避免覆盖或拼接不同机器的材料。');
  }
  fs.mkdirSync(path.join(evidenceDir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(evidenceDir, 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(evidenceDir, 'work'), { recursive: true });
  fs.mkdirSync(path.join(evidenceDir, 'validation'), { recursive: true });
  fs.copyFileSync(new URL(import.meta.url), path.join(evidenceDir, 'validation', 'real-machine-evidence.mjs'));
  const workRelease = path.join(evidenceDir, 'work', 'release');
  run('ditto', ['-x', '-k', archive, workRelease]);
  const fullDir = path.join(workRelease, `HarnessShare-release-macOS-${VERSION}`);
  const integrity = [];
  for (const [name, expected] of Object.entries(EXPECTED_INNER_SHA256)) {
    const file = path.join(fullDir, name);
    if (!fs.existsSync(file)) throw new Error(`完整合集内缺少 ${name}`);
    const actual = sha256(file);
    if (actual !== expected) throw new Error(`${name} SHA-256 不匹配：${actual}`);
    integrity.push(`${name}: OK (${actual})`);
  }
  const integrityLog = writeSanitizedLog(evidenceDir, 'logs/00-package-integrity.log', [
    `Harness Share ${VERSION} package integrity`,
    `${FULL_ARCHIVE}: OK (${actualHash})`,
    ...integrity,
    'These checks do not prove real-machine UI behavior.',
  ].join(String.fromCharCode(10)));
  let dshVersion = 'UNVERIFIED';
  const electron = '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness';
  if (fs.existsSync(electron)) {
    const result = runCapture(electron, ['-e', "process.stdout.write(require('/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/package.json').version)"], {
      env: { ELECTRON_RUN_AS_NODE: '1' }, timeout: 30000,
    });
    if (result.code === 0 && result.output.trim()) dshVersion = result.output.trim();
  }
  const environment = {
    capturedAt: new Date().toISOString(),
    macOS: run('sw_vers', ['-productVersion']).trim(),
    hardwareModel: run('sysctl', ['-n', 'hw.model']).trim(),
    architecture: machine,
    dshVersion,
    operatorAlias: args['operator-alias'],
    nonBuildMachineAttestation: '操作者确认此机不是构建机；脚本无法独立验证该声明。',
    serialNumber: 'NOT_COLLECTED',
    hostname: 'NOT_COLLECTED',
  };
  writeSanitizedLog(evidenceDir, 'logs/00-environment.json', JSON.stringify(environment, null, 2));
  writeSanitizedLog(evidenceDir, 'logs/99-privacy-review-template.md', [
    '# 证据隐私复核',
    '',
    '- [ ] 所有截图只含虚构测试文件、测试项目和测试会话。',
    '- [ ] 不含真实微信聊天、联系人、头像、客户或案件信息。',
    '- [ ] 不含 config.json、bearer token、账号密码、验证码或真实会话 UUID。',
    '- [ ] 不含 Mac 序列号、完整用户名、主目录路径或个人浏览器资料。',
    '- [ ] 不包含 work/、incoming/、原生 ZIP 内容或任何真实分享文件。',
    '- [ ] 已检查终端输出与截图边角、通知、窗口标题和其他应用。',
    '',
    '复核人公开别名：',
    '复核日期：',
    '仍需遮盖或删除的材料：',
  ].join(String.fromCharCode(10)));
  const state = {
    schemaVersion: 1,
    version: VERSION,
    fixture: process.env.HARNESS_SHARE_EVIDENCE_FIXTURE === '1',
    createdAt: new Date().toISOString(),
    operatorAlias: args['operator-alias'],
    nonBuildMachineConfirmed: true,
    fullArchiveSha256: actualHash,
    checks: initialChecks(),
  };
  setCheck(state, 'packageIntegrity', 'PASS', [integrityLog], '最终合集及两个内部文件的 SHA-256 均匹配。');
  writeState(evidenceDir, state);
  process.stdout.write(`EVIDENCE_INIT_PASS
EVIDENCE_DIR=${evidenceDir}
FULL_DIR=${fullDir}
下一步：按指南完成 clean install，再运行 snapshot --phase clean --smoke。
`);
}

function appSnapshot() {
  const app = '/Applications/Harness Share.app';
  const extension = `${app}/Contents/PlugIns/HarnessShareExtension.appex`;
  const result = { appPresent: fs.existsSync(app), extensionPresent: fs.existsSync(extension) };
  if (!result.appPresent || !result.extensionPresent) return result;
  result.appVersion = run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', `${app}/Contents/Info.plist`]).trim();
  result.extensionVersion = run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', `${extension}/Contents/Info.plist`]).trim();
  result.signature = runCapture('codesign', ['--verify', '--deep', '--strict', app]);
  result.arm64 = runCapture('sh', ['-c', `lipo -info ${JSON.stringify(`${app}/Contents/MacOS/HarnessShare`)} | grep -q arm64`]).code === 0;
  result.x86_64 = runCapture('sh', ['-c', `lipo -info ${JSON.stringify(`${app}/Contents/MacOS/HarnessShare`)} | grep -q x86_64`]).code === 0;
  const entitlements = runCapture('sh', ['-c', `codesign -d --entitlements :- ${JSON.stringify(extension)} 2>/dev/null | plutil -extract 'com\\.apple\\.security\\.app-sandbox' raw -`]);
  result.appSandbox = entitlements.code === 0 && entitlements.output.trim() === 'true';
  const pluginkit = runCapture('pluginkit', ['-m', '-A', '-D']);
  result.extensionRegistration = pluginkit.output.split(String.fromCharCode(10)).filter((line) => line.includes('dev.harness-share.macos.share-extension')).join(String.fromCharCode(10)) || 'NOT_FOUND';
  result.extensionEnabled = result.extensionRegistration.trimStart().startsWith('+');
  return result;
}

function commandSnapshot(args) {
  if (!args.evidence || !['clean', 'reinstall'].includes(args.phase)) throw new Error('snapshot 需要 --evidence 和 --phase clean|reinstall。');
  const evidenceDir = path.resolve(args.evidence);
  const state = readState(evidenceDir);
  const phaseTitle = args.phase === 'clean' ? 'Clean' : 'Reinstall';
  const fullDir = path.join(evidenceDir, 'work', 'release', `HarnessShare-release-macOS-${VERSION}`);
  if (!fs.existsSync(path.join(fullDir, 'scripts', 'verify-installation.sh'))) throw new Error('找不到解包后的 verify-installation.sh，请重新 init。');
  const verifyArgs = ['scripts/verify-installation.sh'];
  if (args.smoke) verifyArgs.push('--smoke');
  const started = new Date().toISOString();
  const result = runCapture('bash', verifyArgs, { cwd: fullDir, timeout: 240000 });
  const snapshot = appSnapshot();
  const logRelative = args.phase === 'clean' ? 'logs/01-clean-install-health.log' : 'logs/02-reinstall-health.log';
  const log = writeSanitizedLog(evidenceDir, logRelative, [
    `Phase: ${args.phase}`,
    `Started: ${started}`,
    `Command: bash ${verifyArgs.join(' ')}`,
    `Exit: ${result.code}`,
    '--- verify-installation output ---',
    result.output,
    '--- native snapshot ---',
    JSON.stringify(snapshot, null, 2),
  ].join(String.fromCharCode(10)));
  const healthKey = `hostHealth${phaseTitle}`;
  const smokeKey = `smoke${phaseTitle}`;
  const healthPass = result.code === 0 && result.output.includes('DSH_HOST_HEALTH_PASS') && result.output.includes('INSTALLATION_VERIFICATION_PASS') &&
    snapshot.appVersion === VERSION && snapshot.extensionVersion === VERSION && snapshot.signature.code === 0 &&
    snapshot.arm64 && snapshot.x86_64 && snapshot.appSandbox && snapshot.extensionEnabled;
  setCheck(state, healthKey, healthPass ? 'PASS' : 'FAIL', [log], healthPass ? '版本、签名、沙盒、扩展启用和 Host health 均通过。' : '健康检查或扩展状态未通过，请查看日志。');
  if (args.smoke) {
    const smokePass = healthPass && result.output.includes('UNSENT_DRAFT_SMOKE_PASS');
    setCheck(state, smokeKey, smokePass ? 'PASS' : 'FAIL', [log], smokePass ? '脚本创建未发送 smoke 草稿；真实附件卡片仍需 UI 验收。' : 'smoke 未形成可确认的草稿。');
  } else {
    setCheck(state, smokeKey, 'PENDING', [], '本次 snapshot 未请求 --smoke；旧的 smoke 结果不能沿用，需重新执行带 --smoke 的验证。');
  }
  writeState(evidenceDir, state);
  process.stdout.write(`${healthPass ? 'HOST_SNAPSHOT_PASS' : 'HOST_SNAPSHOT_FAIL'} phase=${args.phase}
${args.smoke ? `${state.checks[smokeKey].status === 'PASS' ? 'SMOKE_SNAPSHOT_PASS' : 'SMOKE_SNAPSHOT_FAIL'} phase=${args.phase}
` : ''}LOG=${log}
`);
  if (!healthPass || (args.smoke && state.checks[smokeKey].status !== 'PASS')) process.exitCode = 1;
}

function commandRecord(args) {
  if (!args.evidence || !args.key || !args.status || !args.note) throw new Error(`record 参数不足。
${usage()}`);
  const evidenceDir = path.resolve(args.evidence);
  const state = readState(evidenceDir);
  if (!ALL_CHECKS[args.key]) throw new Error(`未知检查键：${args.key}`);
  if (AUTOMATIC.has(args.key)) throw new Error(`${args.key} 只能由 init/snapshot 自动记录，不能手工改写。`);
  if (!['PASS', 'FAIL', 'NOT_RUN'].includes(args.status)) throw new Error('--status 只能是 PASS、FAIL 或 NOT_RUN。');
  assertSafeNote(args.note);
  const evidenceFiles = args.evidenceFiles || [];
  if (args.status === 'PASS' && evidenceFiles.length === 0) throw new Error('PASS 必须附至少一个证据文件；没有实测材料时使用 NOT_RUN。');
  const checked = evidenceFiles.map((item) => {
    try {
      return inspectEvidenceFile(evidenceDir, item).relative;
    } catch {
      throw new Error(`证据文件不存在或不是普通文件：${item}`);
    }
  });
  if (args.status === 'PASS' && ALL_CHECKS[args.key].screenshot) {
    const visual = checked.some((item) => /\.(png|jpe?g|webp|gif|mov|mp4)$/i.test(item));
    if (!visual) throw new Error(`${args.key} 为真实 UI 项目，PASS 必须附截图或录屏。`);
  }
  if (args.status === 'PASS') {
    const missing = (ALL_CHECKS[args.key].requiredEvidence || []).filter((item) => !checked.includes(item));
    if (missing.length) throw new Error(`${args.key} 的 PASS 缺少必需证据：${missing.join('、')}`);
  }
  setCheck(state, args.key, args.status, checked, args.note.trim());
  writeState(evidenceDir, state);
  process.stdout.write(`RECORDED ${args.key}=${args.status}
`);
}

function revalidatePassEvidence(evidenceDir, state) {
  const issues = [];
  for (const [key, definition] of Object.entries(ALL_CHECKS)) {
    const check = state.checks[key];
    if (check?.status !== 'PASS') continue;
    const listed = Array.isArray(check.evidence) ? check.evidence : [];
    const valid = [];
    let invalid = listed.length === 0;
    for (const item of listed) {
      try { valid.push(inspectEvidenceFile(evidenceDir, item).relative); }
      catch { invalid = true; }
    }
    const before = issues.length;
    if (invalid) issues.push(`${key}: 部分或全部 PASS 证据缺失、越界或不是普通文件`);
    if (valid.length === 0) issues.push(`${key}: PASS 没有可用证据`);
    else if (definition.screenshot && !valid.some((item) => /\.(png|jpe?g|webp|gif|mov|mp4)$/i.test(item))) {
      issues.push(`${key}: 真实 UI 项目缺少有效截图或录屏`);
    }
    const missingRequiredEvidence = (definition.requiredEvidence || []).filter((item) => !valid.includes(item));
    if (missingRequiredEvidence.length) issues.push(`${key}: PASS 缺少必需证据 ${missingRequiredEvidence.join('、')}`);
    if (issues.length > before) {
      setCheck(state, key, 'NOT_RUN', valid, '最终归档复核未找到原 PASS 所需的有效证据；请重新附加材料并 record。');
    }
  }
  return issues;
}

export function computeVerdict(state) {
  if (state.fixture) return 'FIXTURE';
  const entries = Object.entries(state.checks);
  if (entries.some(([, check]) => check.status === 'FAIL')) return 'FAIL';
  const missing = Object.keys(CHECKS).filter((key) => state.checks[key]?.status !== 'PASS');
  return missing.length === 0 ? 'PASS' : 'NOT_READY';
}

function missingRequired(state) {
  return Object.keys(CHECKS).filter((key) => state.checks[key]?.status !== 'PASS');
}

function walkFiles(root, directory = root) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    if (relative === 'work' || relative.startsWith('work/') || entry.name === '.DS_Store') return [];
    if (entry.isDirectory()) return walkFiles(root, absolute);
    return entry.isFile() ? [{ absolute, relative }] : [];
  });
}

function renderReport(state, verdict) {
  const lines = [
    `# Harness Share ${state.version} 非构建机实机检测报告`,
    '',
    `最终结论：**${verdict}**`,
    '',
    `- 操作者公开别名：${state.operatorAlias}`,
    `- 创建时间：${state.createdAt}`,
    `- 报告生成时间：${new Date().toISOString()}`,
    `- 最终安装合集 SHA-256：${state.fullArchiveSha256}`,
    '- 机器声明：操作者确认这是一台非构建机 Apple Silicon Mac；脚本只校验 arm64，不能独立证明机器角色。',
    '- 证据性质：脚本校验哈希、材料存在性和报告完整性；真实 UI 项目由执行 Agent 按实际观察记录，本报告不替代发布者复核。',
    '',
    '| 检查项 | 状态 | 证据 | 实际观察 / 原因 |',
    '|---|---|---|---|',
  ];
  for (const [key, definition] of Object.entries(ALL_CHECKS)) {
    const check = state.checks[key];
    const required = OPTIONAL_CHECKS[key] ? '（建议）' : '';
    lines.push(`| ${definition.label}${required} | ${check.status} | ${check.evidence.map((item) => `\`${item}\``).join('<br>') || '—'} | ${check.note || '—'} |`);
  }
  const missing = missingRequired(state);
  lines.push('', '## 发布门槛', '');
  if (verdict === 'PASS') {
    lines.push('所有必需项均为 PASS，且证据文本扫描未发现已定义的凭证或本机路径模式。可以将本报告和脱敏证据 ZIP 交给发布者复核；这不等于已经发布。');
  } else if (verdict === 'FIXTURE') {
    lines.push('这是脚本测试材料，不是实机证据，禁止用于发布。');
  } else {
    lines.push('**不可作为发布通过证明。** 必须继续实测或修复，不得将 PENDING / NOT_RUN 当成 PASS。');
    if (missing.length) lines.push('', `未完成必需项：${missing.map((key) => `\`${key}\``).join('、')}`);
  }
  lines.push('', '## 不得公开的内容', '', 'config.json、bearer token、真实微信聊天或联系人、真实会话内容、Mac 序列号、完整用户名或主目录、账号密码、验证码、work/、incoming/ 及真实分享文件。');
  return `${lines.join(String.fromCharCode(10))}
`;
}

function textPrivacyFindings(evidenceDir) {
  const findings = [];
  for (const file of walkFiles(evidenceDir)) {
    if (!/\.(json|md|log|txt)$/i.test(file.relative) || file.relative === 'evidence-manifest.json' || file.relative === 'SHA256SUMS') continue;
    const text = fs.readFileSync(file.absolute, 'utf8');
    if (containsSensitiveText(text)) findings.push(file.relative);
  }
  return findings;
}

function commandStatus(evidenceDir) {
  const state = readState(evidenceDir);
  for (const [key, definition] of Object.entries(ALL_CHECKS)) {
    process.stdout.write(`${state.checks[key].status.padEnd(8)} ${key.padEnd(24)} ${definition.label}
`);
  }
  process.stdout.write(`VERDICT=${computeVerdict(state)}
`);
}

function commandFinalize(args) {
  if (!args.evidence) throw new Error('finalize 需要 --evidence。');
  const evidenceDir = path.resolve(args.evidence);
  const state = readState(evidenceDir);
  const evidenceIssues = revalidatePassEvidence(evidenceDir, state);
  if (evidenceIssues.length) writeState(evidenceDir, state);
  writeSanitizedLog(evidenceDir, 'logs/97-finalize-evidence-check.log', evidenceIssues.length
    ? `以下 PASS 已在最终复核时降级为 NOT_RUN：${String.fromCharCode(10)}${evidenceIssues.join(String.fromCharCode(10))}${String.fromCharCode(10)}`
    : `所有 PASS 的证据文件与真实 UI 截图/录屏要求已在最终归档时重新核验。${String.fromCharCode(10)}`);
  let verdict = computeVerdict(state);
  const privacyFindings = textPrivacyFindings(evidenceDir);
  if (privacyFindings.length && verdict === 'PASS') verdict = 'FAIL';
  writeSanitizedLog(evidenceDir, 'logs/98-finalize-privacy-scan.log', privacyFindings.length
    ? `以下文本仍需脱敏：
${privacyFindings.join(String.fromCharCode(10))}
`
    : `文本扫描未发现已定义的本机路径或 bearer 凭证模式；截图仍须人工复核。${String.fromCharCode(10)}`);
  fs.writeFileSync(path.join(evidenceDir, 'REAL-MACHINE-REPORT.md'), renderReport(state, verdict), { mode: 0o600 });
  const summary = verdict === 'PASS'
    ? [`# Harness Share ${VERSION} 实机验收摘要`, '', `- 非构建机 clean install / reinstall：PASS`, '- Finder 与微信真实分享：PASS（详见逐项证据）', '- 归档过滤、重复分享、快捷卡、附件动作与重启不重放：PASS', '- 证据隐私复核：PASS', '', `完整报告：REAL-MACHINE-REPORT.md`, '', '本摘要须与证据 ZIP 一并复核；不代表已自动发布 GitHub。', ''].join(String.fromCharCode(10))
    : [`# Harness Share ${VERSION} 实机验收摘要`, '', `结论：${verdict}`, '', '**不可作为发布通过证明。**', '', `未完成必需项：${missingRequired(state).join(', ') || '无（但存在失败项或隐私扫描问题）'}`, '', '请按 REAL-MACHINE-REPORT.md 继续实测或修复。', ''].join(String.fromCharCode(10));
  fs.writeFileSync(path.join(evidenceDir, 'PUBLIC-RELEASE-SUMMARY.md'), summary, { mode: 0o600 });
  const manifestFiles = walkFiles(evidenceDir).filter((file) => !['evidence-manifest.json', 'SHA256SUMS'].includes(file.relative));
  const manifest = {
    version: VERSION,
    generatedAt: new Date().toISOString(),
    verdict,
    excludedDirectories: ['work/'],
    files: manifestFiles.map((file) => ({ path: file.relative, bytes: fs.statSync(file.absolute).size, sha256: sha256(file.absolute) })),
  };
  fs.writeFileSync(path.join(evidenceDir, 'evidence-manifest.json'), `${JSON.stringify(manifest, null, 2)}
`, { mode: 0o600 });
  const sums = walkFiles(evidenceDir).filter((file) => file.relative !== 'SHA256SUMS').map((file) => `${sha256(file.absolute)}  ${file.relative}`).join(String.fromCharCode(10));
  fs.writeFileSync(path.join(evidenceDir, 'SHA256SUMS'), `${sums}
`, { mode: 0o600 });
  const zipPath = path.join(path.dirname(evidenceDir), `HarnessShare-validation-${VERSION}-${nowStamp()}.zip`);
  run('/usr/bin/zip', ['-q', '-r', zipPath, '.', '-x', 'work/*', 'work/*/*'], { cwd: evidenceDir });
  const zipCheck = run('unzip', ['-tq', zipPath]);
  const result = { verdict, report: path.join(evidenceDir, 'REAL-MACHINE-REPORT.md'), summary: path.join(evidenceDir, 'PUBLIC-RELEASE-SUMMARY.md'), evidenceZip: zipPath, evidenceZipSha256: sha256(zipPath), zipCheck: zipCheck.trim() };
  process.stdout.write(`${JSON.stringify(result, null, 2)}
`);
  if (verdict !== 'PASS' && !state.fixture) process.exitCode = 2;
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (!command || command === 'help' || args.help) { process.stdout.write(`${usage()}
`); return; }
  if (command === 'init') return commandInit(args);
  if (command === 'snapshot') return commandSnapshot(args);
  if (command === 'record') return commandRecord(args);
  if (command === 'status') {
    if (!args.evidence) throw new Error('status 需要 --evidence。');
    return commandStatus(path.resolve(args.evidence));
  }
  if (command === 'finalize') return commandFinalize(args);
  throw new Error(`未知命令：${command}
${usage()}`);
}

function isDirectInvocation() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectInvocation()) {
  try { main(); } catch (error) {
    process.stderr.write(`REAL_MACHINE_EVIDENCE_ERROR: ${error.message}
`);
    process.exitCode = 1;
  }
}
