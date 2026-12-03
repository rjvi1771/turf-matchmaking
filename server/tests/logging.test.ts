import { PassThrough } from 'node:stream';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { validateEnv, type Env } from '../src/config/env.js';
import { createLogger } from '../src/utils/logger.js';

function createLoggingTestConfig(trustProxy: string): Env {
  const result = validateEnv({
    NODE_ENV: 'production',
    PORT: '4000',
    MONGODB_URI: 'mongodb://localhost:27017/turf_test',
    CLIENT_ORIGIN: 'http://localhost:5173',
    TRUST_PROXY: trustProxy,
    RATE_LIMIT_MAX: '300',
    RATE_LIMIT_WINDOW_MINUTES: '15',
    LOG_LEVEL: 'info',
  });
  if (!result.success) {
    throw new Error(`Invalid test env fixture: ${result.errors.join(', ')}`);
  }
  return result.data;
}

function createLogCapture() {
  const stream = new PassThrough();
  let raw = '';
  stream.on('data', (chunk: Buffer | string) => {
    raw += chunk.toString();
  });
  return {
    stream,
    getLines: () =>
      raw
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    getRaw: () => raw,
  };
}

describe('Diagnostic HTTP proxy IP logging (D-034)', () => {
  it('logs ip, xffEntries, and xff accurately with TRUST_PROXY=1 and TRUST_PROXY=2', async () => {
    const xffHeader = '203.0.113.7, 198.51.100.9';

    // 1. TRUST_PROXY=1: Express trusts rightmost proxy hop -> 198.51.100.9
    const capture1 = createLogCapture();
    const app1 = createApp(
      createLoggingTestConfig('1'),
      createLogger('info', capture1.stream)
    );
    const res1 = await request(app1)
      .get('/api/v1/health')
      .set('X-Forwarded-For', xffHeader);
    expect(res1.status).toBe(200);

    const logs1 = capture1.getLines();
    expect(logs1).toHaveLength(1);
    expect(logs1[0]?.ip).toBe('198.51.100.9');
    expect(logs1[0]?.xffEntries).toBe(2);
    expect(logs1[0]?.xff).toBe(xffHeader);

    // 2. TRUST_PROXY=2: Express trusts 2 hops -> 203.0.113.7
    const capture2 = createLogCapture();
    const app2 = createApp(
      createLoggingTestConfig('2'),
      createLogger('info', capture2.stream)
    );
    const res2 = await request(app2)
      .get('/api/v1/health')
      .set('X-Forwarded-For', xffHeader);
    expect(res2.status).toBe(200);

    const logs2 = capture2.getLines();
    expect(logs2).toHaveLength(1);
    expect(logs2[0]?.ip).toBe('203.0.113.7');
    expect(logs2[0]?.xffEntries).toBe(2);
    expect(logs2[0]?.xff).toBe(xffHeader);

    // Emit captured real JSON log lines for audit visibility
    console.log('CAPTURED_LOG_TRUST_PROXY_1:', JSON.stringify(logs1[0]));
    console.log('CAPTURED_LOG_TRUST_PROXY_2:', JSON.stringify(logs2[0]));
  });

  it('logs xffEntries=0 and omits xff when X-Forwarded-For header is absent', async () => {
    const capture = createLogCapture();
    const app = createApp(
      createLoggingTestConfig('1'),
      createLogger('info', capture.stream)
    );
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);

    const logs = capture.getLines();
    expect(logs).toHaveLength(1);
    expect(typeof logs[0]?.ip).toBe('string');
    expect(logs[0]?.xffEntries).toBe(0);
    expect(logs[0]?.xff).toBeUndefined();
  });

  it('keeps authorization, cookie, and set-cookie redaction intact and never logs request bodies', async () => {
    const capture = createLogCapture();
    const logger = createLogger('info', capture.stream);
    const app = createApp(createLoggingTestConfig('1'), logger);
    const res = await request(app)
      .post('/api/v1/nonexistent')
      .set('Authorization', 'Bearer SECRET_JWT_TOKEN_XYZ')
      .set('Cookie', 'refreshToken=SECRET_COOKIE_ABC')
      .set('X-Forwarded-For', '203.0.113.7, 198.51.100.9')
      .send({ password: 'SECRET_BODY_PASSWORD' });
    expect(res.status).toBe(404);

    // Also verify response set-cookie redaction through the same logger
    logger.info(
      { res: { headers: { 'set-cookie': ['session=SECRET_SET_COOKIE_999'] } } },
      'set-cookie-redaction-check'
    );

    const raw = capture.getRaw();
    expect(raw).not.toContain('SECRET_JWT_TOKEN_XYZ');
    expect(raw).not.toContain('SECRET_COOKIE_ABC');
    expect(raw).not.toContain('SECRET_SET_COOKIE_999');
    expect(raw).not.toContain('SECRET_BODY_PASSWORD');

    const logs = capture.getLines();
    expect(logs).toHaveLength(2);
    const reqObj = logs[0]?.req as Record<string, unknown> | undefined;
    const headersObj = reqObj?.headers as Record<string, unknown> | undefined;
    expect(headersObj?.authorization).toBeUndefined();
    expect(headersObj?.cookie).toBeUndefined();
    expect(logs[0]?.ip).toBe('198.51.100.9');
    expect(logs[0]?.xffEntries).toBe(2);

    const resObj = logs[1]?.res as Record<string, unknown> | undefined;
    const resHeaders = resObj?.headers as Record<string, unknown> | undefined;
    expect(resHeaders?.['set-cookie']).toBeUndefined();
  });
});
