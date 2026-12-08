import { PassThrough } from 'node:stream';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { validateEnv, type Env } from '../src/config/env.js';
import { createLogger } from '../src/utils/logger.js';

function createLoggingTestConfig(): Env {
  const result = validateEnv({
    NODE_ENV: 'production',
    PORT: '4000',
    MONGODB_URI: 'mongodb://localhost:27017/turf_test',
    CLIENT_ORIGIN: 'http://localhost:5173',
    TRUST_PROXY: '4',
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

describe('HTTP logging redaction (D-028)', () => {
  it('redacts authorization, cookie, and set-cookie headers and never logs request bodies', async () => {
    const capture = createLogCapture();
    const logger = createLogger('info', capture.stream);
    const app = createApp(createLoggingTestConfig(), logger);

    const res = await request(app)
      .post('/api/v1/nonexistent')
      .set('Authorization', 'Bearer SECRET_JWT_TOKEN_XYZ')
      .set('Cookie', 'refreshToken=SECRET_COOKIE_ABC')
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

    const resObj = logs[1]?.res as Record<string, unknown> | undefined;
    const resHeaders = resObj?.headers as Record<string, unknown> | undefined;
    expect(resHeaders?.['set-cookie']).toBeUndefined();
  });
});
