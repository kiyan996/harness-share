import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const appRoot = option('--app-root');
const bundle = option('--bundle');
const rounds = Number(option('--rounds', '2'));
const runtime = process.execPath;
const desktop = process.env.DSH_DESKTOP_NODE_EXECUTABLE;
if (!appRoot || !bundle || !desktop || !existsSync(bundle) || !Number.isInteger(rounds) || rounds < 1 || rounds > 5) {
  throw new Error('A valid --app-root, --bundle, desktop executable and 1–5 rounds are required.');
}
const main = join(appRoot, 'node_modules/@deepseek-ai/dsh/lib/bin.js');
const packageResult = spawnSync('tar', ['-xOf', bundle, 'package/package.json'], { encoding: 'utf8' });
if (packageResult.status !== 0) throw new Error('The bundle does not contain a readable package/package.json.');
const expectedVersion = JSON.parse(packageResult.stdout).version;
const pnpmScript = process.env.DSH_PNPM_SCRIPT || join(homedir(), '.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs');
for (const path of [main, pnpmScript, desktop]) if (!existsSync(path)) throw new Error(`Missing DSH runtime component: ${path}`);
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const run = (command, commandArgs, env) => {
  const result = spawnSync(command, commandArgs, { env, encoding: 'utf8', stdio: 'pipe' });
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${command} ${commandArgs.join(' ')}\n${result.stderr || result.stdout}`);
};
const getJson = async (url, token) => {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).pathname}`);
  return response.json();
};

for (let round = 1; round <= rounds; round += 1) {
  const root = mkdtempSync(join(tmpdir(), 'harness-share-fresh-'));
  const home = join(root, 'home');
  const bin = join(root, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  const profile = `share-public-${round}-${process.pid}`;
  const shareHome = join(root, 'share-home');
  const env = {
    ...process.env,
    HOME: home,
    DSH_HOME: join(home, '.dsh'),
    PATH: `${bin}:${process.env.PATH || '/usr/bin:/bin'}`,
    DSH_DESKTOP_NODE_EXECUTABLE: desktop,
    HARNESS_SHARE_HOME: shareHome,
  };
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\nexec ${quote(runtime)} ${quote(pnpmScript)} "$@"\n`, { mode: 0o755 });
  let child;
  try {
    // Copy the shipped web template, then install the exact public archive.
    run(runtime, [main, '--profile', profile, '--from-default-profile', 'web', '--dump-config'], env);
    run(runtime, [main, 'plugin', '--profile', profile, 'add', bundle], env);
    const port = await freePort();
    let serverLog = '';
    child = spawn(runtime, [main, '--profile', profile, '--host', '127.0.0.1', '--port', String(port), '--no-open'], {
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => { serverLog = `${serverLog}${chunk}`.slice(-6000); });
    child.stderr.on('data', (chunk) => { serverLog = `${serverLog}${chunk}`.slice(-6000); });
    child.unref();
    let healthy = false;
    let sharedConfig;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if (child.exitCode !== null) throw new Error(`The fresh DSH process exited (${child.exitCode}).\n${serverLog}`);
      try {
        sharedConfig = JSON.parse(readFileSync(join(shareHome, 'config.json'), 'utf8'));
        await getJson(`http://127.0.0.1:${sharedConfig.port}/health`, sharedConfig.token);
        healthy = true;
        break;
      } catch {}
      await sleep(500);
    }
    if (!healthy) throw new Error(`The fresh profile did not become healthy within 40 seconds.\n${serverLog}`);
    const health = await getJson(`http://127.0.0.1:${sharedConfig.port}/health`, sharedConfig.token);
    const targetsResponse = await fetch(`http://127.0.0.1:${sharedConfig.port}/v1/targets`, {
      headers: { authorization: `Bearer ${sharedConfig.token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!targetsResponse.ok) throw new Error(`Targets returned HTTP ${targetsResponse.status}.`);
    const targets = await targetsResponse.json();
    const validTargetSchema = Array.isArray(targets.workspaces) && targets.workspaces.every((workspace) =>
      typeof workspace.id === 'string' && typeof workspace.title === 'string'
      && typeof workspace.path === 'string' && Array.isArray(workspace.sessions)
    );
    if (health.ok !== true || health.version !== expectedVersion || health.mode !== 'draft' || targets.version !== 1 || !validTargetSchema) {
      throw new Error('The fresh profile returned an unexpected public health/target contract.');
    }
    console.log(`FRESH_PROFILE_PASS ${JSON.stringify({ round, version: health.version, mode: health.mode, targetVersion: targets.version, workspaceCount: targets.workspaces.length })}`);
  } finally {
    if (child?.pid) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
    if (!root.startsWith(join(tmpdir(), 'harness-share-fresh-'))) throw new Error('Unsafe cleanup path.');
    rmSync(root, { recursive: true, force: true });
  }
}
console.log(`FRESH_PROFILE_SERIES_PASS ${JSON.stringify({ rounds })}`);
