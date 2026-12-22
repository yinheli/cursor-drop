#!/usr/bin/env bun
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WINDOWS = process.platform === 'win32';
const MACOS = process.platform === 'darwin';
const BIN = path.join(ROOT, 'target', 'debug', WINDOWS ? 'cursordrop.exe' : 'cursordrop');
const LOG = path.join(ROOT, 'target', 'debug', 'cursordrop.log');
const DEFAULT_IDENTITY = 'Cursor Drop Dev';
const SIGN_IDENTITY = process.env.CURSORDROP_SIGN_IDENTITY?.trim();
const LOGIN_KEYCHAIN = path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');

function fail(message: string): never {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function listSigningIdentities(): string[] {
  const result = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (result.status !== 0) return [];
  const identities: string[] = [];
  for (const line of result.stdout.split('\n')) {
    const match = line.match(/^\s*\d+\)\s+[0-9A-Fa-f]{40}\s+"(.*)"\s*$/);
    if (match) identities.push(match[1]);
  }
  return identities;
}

function runQuiet(command: string, args: string[]): void {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' });
  if (result.error) throw new Error(result.error.message);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`${command} exited with ${result.status ?? result.signal}${detail ? `: ${detail}` : ''}`);
  }
}

function createLocalIdentity(): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cursordrop-signing-'));
  try {
    const config = path.join(dir, 'openssl.cnf');
    const key = path.join(dir, 'key.pem');
    const cert = path.join(dir, 'cert.pem');
    const bundle = path.join(dir, 'identity.p12');
    const password = randomBytes(24).toString('base64url');
    fs.writeFileSync(
      config,
      `[req]
distinguished_name = dn
x509_extensions = v3_codesign
prompt = no

[dn]
CN = ${DEFAULT_IDENTITY}

[v3_codesign]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
`,
    );
    runQuiet('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '3650',
      '-config',
      config,
    ]);
    runQuiet('openssl', [
      'pkcs12',
      '-export',
      '-inkey',
      key,
      '-in',
      cert,
      '-name',
      DEFAULT_IDENTITY,
      '-out',
      bundle,
      '-passout',
      `pass:${password}`,
    ]);
    runQuiet('security', [
      'import',
      bundle,
      '-k',
      LOGIN_KEYCHAIN,
      '-P',
      password,
      '-T',
      '/usr/bin/codesign',
    ]);
    runQuiet('security', [
      'add-trusted-cert',
      '-r',
      'trustRoot',
      '-p',
      'codeSign',
      '-k',
      LOGIN_KEYCHAIN,
      cert,
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function manualSigningHelp(): string {
  return `Create a Code Signing certificate named "${DEFAULT_IDENTITY}" in Keychain Access (Certificate Assistant → Create a Certificate…, Self Signed Root, Code Signing), set it to Always Trust, or set CURSORDROP_SIGN_IDENTITY to an existing identity.`;
}

function resolveSigningIdentity(): string {
  if (SIGN_IDENTITY) {
    if (!listSigningIdentities().includes(SIGN_IDENTITY)) {
      fail(`Signing identity "${SIGN_IDENTITY}" was not found or is not valid.`);
    }
    return SIGN_IDENTITY;
  }
  const identities = listSigningIdentities();
  if (identities.includes(DEFAULT_IDENTITY)) return DEFAULT_IDENTITY;
  const apple = identities.find(
    (name) => name === 'Apple Development' || name.startsWith('Apple Development:'),
  );
  if (apple) return apple;
  console.log(`No signing identity found; creating local "${DEFAULT_IDENTITY}" certificate...`);
  try {
    createLocalIdentity();
  } catch (error) {
    fail(
      `Could not create local signing identity "${DEFAULT_IDENTITY}": ${error instanceof Error ? error.message : String(error)}\n${manualSigningHelp()}`,
    );
  }
  if (!listSigningIdentities().includes(DEFAULT_IDENTITY)) {
    fail(
      `Created "${DEFAULT_IDENTITY}" but it is not listed as a valid code signing identity.\n${manualSigningHelp()}`,
    );
  }
  return DEFAULT_IDENTITY;
}

function signDebugBinary(identity: string): void {
  const sign = spawnSync(
    'codesign',
    [
      '--force',
      '--sign',
      identity,
      '--identifier',
      'io.github.yinheli.cursordrop',
      '--timestamp=none',
      BIN,
    ],
    { cwd: ROOT, stdio: 'inherit' },
  );
  if (sign.status !== 0) process.exit(sign.status ?? 1);
  const verify = spawnSync('codesign', ['--verify', '--strict', BIN], { cwd: ROOT, stdio: 'inherit' });
  if (verify.status !== 0) process.exit(verify.status ?? 1);
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function runningPids(): number[] {
  if (WINDOWS) return [];
  const result = spawnSync('pgrep', ['-x', 'cursordrop'], { encoding: 'utf8' });
  if (result.status !== 0) return [];
  return result.stdout
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

function stopRunning(): void {
  if (WINDOWS) {
    spawnSync('taskkill', ['/IM', 'cursordrop.exe', '/F'], { stdio: 'ignore' });
    return;
  }
  const pids = runningPids();
  if (pids.length === 0) return;
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {}
  }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && pids.some(alive)) sleep(50);
  for (const pid of pids) {
    if (!alive(pid)) continue;
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
  const killDeadline = Date.now() + 1000;
  while (Date.now() < killDeadline && pids.some(alive)) sleep(25);
}

const build = spawnSync('cargo', ['build', '--locked', '-p', 'cursordrop'], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);

if (MACOS) signDebugBinary(resolveSigningIdentity());

stopRunning();

const logFd = fs.openSync(LOG, 'w');
const child = spawn(BIN, [], {
  cwd: ROOT,
  detached: true,
  stdio: ['ignore', logFd, logFd],
});
fs.closeSync(logFd);
child.unref();

sleep(500);
if (!child.pid || !alive(child.pid)) {
  console.error(`Failed to start debug build. Log: ${path.relative(ROOT, LOG)}`);
  process.exit(1);
}
console.log(`Cursor Drop debug running (pid ${child.pid})`);
console.log(`Log: ${path.relative(ROOT, LOG)}`);
