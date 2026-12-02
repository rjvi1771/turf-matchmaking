import { spawn } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '..');
const serverEntry = 'dist/server.js';

let passed = 0;
let failed = 0;

function report(ok, label, detail = '') {
  const status = ok ? 'PASS' : 'FAIL';
  const suffix = detail ? ` - ${detail}` : '';
  console.log(`${status}: ${label}${suffix}`);
  if (ok) {
    passed += 1;
  } else {
    failed += 1;
  }
}

function buildMinimalEnv(overrides = {}) {
  const env = {};
  if (process.env.PATH) env.PATH = process.env.PATH;
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  if (process.env.TEMP) env.TEMP = process.env.TEMP;
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) {
      env[key] = String(value);
    }
  }
  return env;
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not resolve free port')));
        return;
      }
      const { port } = addr;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.listen(port, () => {
      srv.close(() => resolve(true));
    });
  });
}

function runExpectExit(envVars, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], {
      cwd: serverDir,
      env: buildMinimalEnv(envVars),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    const timer = globalThis.setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out waiting for process exit (${timeoutMs}ms)`));
    }, timeoutMs);

    child.once('error', (err) => {
      globalThis.clearTimeout(timer);
      reject(err);
    });

    child.once('exit', (code) => {
      globalThis.clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function runNodeEval(script, envVars = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--input-type=module', '--eval', script],
      {
        cwd: serverDir,
        env: buildMinimalEnv(envVars),
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    const timer = globalThis.setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out waiting for node --eval (${timeoutMs}ms)`));
    }, timeoutMs);

    child.once('error', (err) => {
      globalThis.clearTimeout(timer);
      reject(err);
    });

    child.once('exit', (code) => {
      globalThis.clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function waitForChildExit(child, timeoutMs = 5000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return true;
  }
  return new Promise((resolve) => {
    const onExit = () => {
      globalThis.clearTimeout(timer);
      resolve(true);
    };
    const timer = globalThis.setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    child.once('exit', onExit);
  });
}

async function pollJson(
  url,
  expectedStatus,
  predicate,
  child,
  timeoutMs = 20000
) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'No response';

  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      return {
        ok: false,
        error: `child exited with code ${child.exitCode ?? child.signalCode}`,
      };
    }

    try {
      const res = await globalThis.fetch(url);
      const data = await res.json();
      if (res.status === expectedStatus && predicate(data)) {
        return { ok: true, status: res.status, data };
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      if (child.exitCode !== null || child.signalCode !== null) {
        return {
          ok: false,
          error: `child exited with code ${child.exitCode ?? child.signalCode}`,
        };
      }
      lastError = err instanceof Error ? err.code || err.name : 'fetch error';
    }

    await Promise.race([delay(200), waitForChildExit(child, 200)]);
  }

  return { ok: false, error: lastError };
}

function resolveMongoBinaryOptions() {
  const serverPkg = JSON.parse(
    fs.readFileSync(path.join(serverDir, 'package.json'), 'utf8')
  );
  const version = serverPkg?.config?.mongodbMemoryServer?.version ?? '8.0.4';
  const exeName = `mongod-x64-win32-${version}.exe`;
  const candidates = [
    path.resolve(serverDir, '.mongodb-binaries', exeName),
    path.resolve(serverDir, '..', '.mongodb-binaries', exeName),
  ];
  const systemBinary = candidates.find((p) => fs.existsSync(p));
  return systemBinary ? { systemBinary, version } : { version };
}

async function main() {
  // Assertion A: Missing MONGODB_URI and CLIENT_ORIGIN
  try {
    const resA = await runExpectExit({ NODE_ENV: 'production' });
    const hasMissingVars =
      resA.stderr.includes('MONGODB_URI') &&
      resA.stderr.includes('CLIENT_ORIGIN');
    if (resA.code !== 1 || !hasMissingVars) {
      throw new Error(
        `exitCode=${resA.code}, hasMissingVars=${hasMissingVars}`
      );
    }
    report(
      resA.code === 1 && hasMissingVars,
      'A. Missing MONGODB_URI and CLIENT_ORIGIN exits 1 and names both vars'
    );
  } catch (err) {
    report(
      false,
      'A. Missing MONGODB_URI and CLIENT_ORIGIN exits 1 and names both vars',
      err instanceof Error ? err.message : 'unexpected error'
    );
  }

  // Assertion B: Invalid MONGODB_URI with sentinel password
  try {
    const sentinel = 'SENTINEL_PASSWORD_123';
    const resB = await runExpectExit({
      NODE_ENV: 'production',
      TRUST_PROXY: '1',
      CLIENT_ORIGIN: 'http://localhost:5173',
      MONGODB_URI: `postgres://user:${sentinel}@localhost:5432/turf`,
    });
    const namesVar = resB.stderr.includes('MONGODB_URI');
    const leaksSentinel =
      resB.stderr.includes(sentinel) || resB.stdout.includes(sentinel);
    report(
      resB.code === 1 && namesVar && !leaksSentinel,
      'B. Invalid MONGODB_URI exits 1, names MONGODB_URI, does not leak sentinel'
    );
  } catch (err) {
    report(
      false,
      'B. Invalid MONGODB_URI exits 1, names MONGODB_URI, does not leak sentinel',
      err instanceof Error ? err.message : 'unexpected error'
    );
  }

  // Assertion C: NODE_ENV=production without TRUST_PROXY
  try {
    const dummyUri = 'mongodb://smoke-host-sentinel:27017/smoke_db_sentinel';
    const originVal = 'http://localhost:5173';
    const resC = await runExpectExit({
      NODE_ENV: 'production',
      CLIENT_ORIGIN: originVal,
      MONGODB_URI: dummyUri,
    });
    const namesTrustProxy = resC.stderr.includes('TRUST_PROXY');
    const leaksValues =
      resC.stderr.includes('smoke-host-sentinel') ||
      resC.stderr.includes('smoke_db_sentinel') ||
      resC.stderr.includes(originVal);
    report(
      resC.code === 1 && namesTrustProxy && !leaksValues,
      'C. Production env without TRUST_PROXY exits 1, names TRUST_PROXY, leaks no values'
    );
  } catch (err) {
    report(
      false,
      'C. Production env without TRUST_PROXY exits 1, names TRUST_PROXY, leaks no values',
      err instanceof Error ? err.message : 'unexpected error'
    );
  }

  // Assertions D, E, F: Live production build against in-memory MongoDB
  let mongod = null;
  let child = null;
  let port = null;

  try {
    mongod = await MongoMemoryServer.create({
      binary: resolveMongoBinaryOptions(),
    });
    const mongoUri = mongod.getUri();
    port = await findFreePort();

    child = spawn(process.execPath, [serverEntry], {
      cwd: serverDir,
      env: buildMinimalEnv({
        NODE_ENV: 'production',
        PORT: String(port),
        MONGODB_URI: mongoUri,
        CLIENT_ORIGIN: 'http://localhost:5173',
        TRUST_PROXY: '1',
        LOG_LEVEL: 'info',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout.resume();
    child.stderr.resume();

    const baseUrl = `http://127.0.0.1:${port}`;

    // D. Health liveness then readiness
    const healthPoll = await pollJson(
      `${baseUrl}/api/v1/health`,
      200,
      (d) => d?.status === 'ok',
      child,
      20000
    );
    const readyPoll = healthPoll.ok
      ? await pollJson(
          `${baseUrl}/api/v1/health/ready`,
          200,
          (d) => d?.status === 'ready',
          child,
          20000
        )
      : { ok: false, error: 'skipped because /health failed' };

    report(
      healthPoll.ok && readyPoll.ok,
      'D. Production server starts and /health -> 200 ok, /health/ready -> 200 ready',
      healthPoll.ok && readyPoll.ok
        ? ''
        : `health=${healthPoll.error ?? 'ok'}, ready=${readyPoll.error ?? 'ok'}, exitCode=${child.exitCode}`
    );

    if (healthPoll.ok && readyPoll.ok) {
      // E. Security headers, 404, and CORS
      const allowedRes = await globalThis.fetch(`${baseUrl}/api/v1/health`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      const noPoweredBy = allowedRes.headers.get('x-powered-by') === null;
      const hasNosniff =
        allowedRes.headers.get('x-content-type-options') === 'nosniff';
      const corsAllowOrigin =
        allowedRes.headers.get('access-control-allow-origin') ===
        'http://localhost:5173';
      const corsCreds =
        allowedRes.headers.get('access-control-allow-credentials') === 'true';

      const evilRes = await globalThis.fetch(`${baseUrl}/api/v1/health`, {
        headers: { Origin: 'http://evil.example' },
      });
      const evilBlocked =
        evilRes.headers.get('access-control-allow-origin') === null;

      const notFoundRes = await globalThis.fetch(
        `${baseUrl}/api/v1/nonexistent-smoke-route`
      );
      const notFoundBody = await notFoundRes.json();
      const notFoundOk =
        notFoundRes.status === 404 && notFoundBody?.error?.code === 'NOT_FOUND';

      report(
        noPoweredBy &&
          hasNosniff &&
          corsAllowOrigin &&
          corsCreds &&
          evilBlocked &&
          notFoundOk,
        'E. Security headers (nosniff, no x-powered-by), 404 NOT_FOUND, and exact CORS policy'
      );

      // F. Malformed JSON POST -> 400 standard error shape, no stack trace markers
      const malformedRes = await globalThis.fetch(`${baseUrl}/api/v1/health`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"broken":',
      });
      const rawText = await malformedRes.text();
      let parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }

      const validShape =
        malformedRes.status === 400 &&
        typeof parsed?.error?.code === 'string' &&
        parsed.error.code === 'BAD_REQUEST' &&
        typeof parsed?.error?.message === 'string' &&
        parsed.error.stack === undefined;

      const hasStackMarkers =
        rawText.includes('node_modules') ||
        rawText
          .split(/\r?\n/)
          .some((line) => line.trimStart().startsWith('at '));

      report(
        validShape && !hasStackMarkers,
        'F. Malformed JSON POST returns 400 BAD_REQUEST without stack trace markers'
      );
    } else {
      report(false, 'E. Skipped because server did not become ready');
      report(false, 'F. Skipped because server did not become ready');
    }
  } finally {
    let childExited = true;
    if (child) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
      }
      childExited = await waitForChildExit(child, 5000);
    }

    if (mongod) {
      await mongod.stop();
    }

    const portReleased = port !== null ? await isPortFree(port) : true;
    report(
      childExited && portReleased,
      'Cleanup: child exited, memory server stopped, and port is free'
    );
  }

  // Assertion G: Built @turf-matchmaking/shared works from server/ under plain Node ESM
  try {
    const inlineCheck = [
      "import { registerSchema, createBookingSchema } from '@turf-matchmaking/shared';",
      "if (!registerSchema || !createBookingSchema) throw new Error('Missing schema exports');",
      "const fakeBody = { name: 'Fake Smoke Player', email: 'fake.player@example.test', password: 'FakePassword123!' };",
      'const okRes = registerSchema.safeParse(fakeBody);',
      "if (!okRes.success) throw new Error('Valid fake body rejected');",
      'const strictRes = registerSchema.safeParse({ ...fakeBody, isAdmin: true });',
      "if (strictRes.success) throw new Error('Strict schema accepted unknown isAdmin field');",
    ].join('\n');

    const resG = await runNodeEval(inlineCheck);
    const errTag = resG.stderr.includes('ERR_MODULE_NOT_FOUND')
      ? 'ERR_MODULE_NOT_FOUND'
      : resG.stderr.split(/\r?\n/).find((l) => l.includes('Error:')) || '';
    report(
      resG.code === 0,
      'G. Built @turf-matchmaking/shared exports registerSchema & createBookingSchema and enforces strict schema',
      resG.code === 0
        ? ''
        : `exitCode=${resG.code}${errTag ? `, ${errTag.trim()}` : ''}`
    );
  } catch (err) {
    report(
      false,
      'G. Built @turf-matchmaking/shared exports registerSchema & createBookingSchema and enforces strict schema',
      err instanceof Error ? err.message : 'unexpected error'
    );
  }

  console.log(`Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

await main();
