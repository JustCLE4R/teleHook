import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Mock } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  HEALTH_CHECK_STALE_AFTER_MS,
  HealthService,
} from '../src/health/health.service.js';

// Matches the environment in vitest.config.e2e.ts.
const TOKEN = '123456789:e2e-test-token';
const RATE_LIMIT = 5;

function telegramResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const botInfo = () =>
  telegramResponse(200, { ok: true, result: { id: 123456789, is_bot: true } });

const failure = (code: number, description: string) =>
  telegramResponse(code, { ok: false, error_code: code, description });

const connectionRefused = () =>
  Object.assign(new TypeError(`fetch failed for /bot${TOKEN}/getMe`), {
    cause: { code: 'ECONNREFUSED' },
  });

describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;
  let health: HealthService;
  let fetchMock: Mock<typeof fetch>;

  const get = () => request(app.getHttpServer()).get('/health');

  /** Runs one background check with Telegram answering as given. */
  async function checkWith(answer: () => Response | Promise<never>) {
    fetchMock.mockImplementationOnce(async () => answer());
    await health.check();
  }

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    fetchMock = vi.fn<typeof fetch>(async () => {
      throw new Error('Unexpected Telegram call');
    });
    vi.stubGlobal('fetch', fetchMock);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    health = app.get(HealthService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('reports ok when Telegram accepts the bot token', async () => {
    await checkWith(botInfo);

    const res = await get().expect(200);

    expect(res.text).toBe('{"status":"ok"}');
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.etag).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://api.telegram.org/bot${TOKEN}/getMe`,
    );
  });

  it('never calls Telegram to answer a request', async () => {
    await checkWith(botInfo);
    fetchMock.mockClear();

    await get().expect(200);
    await get().expect(200);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports degraded before the first check has finished', async () => {
    const res = await get().expect(200);

    expect(res.text).toBe('{"status":"degraded"}');
  });

  it.each([
    ['Telegram is unreachable', () => Promise.reject(connectionRefused())],
    ['Telegram has a server error', () => failure(502, 'Bad Gateway')],
    [
      'Telegram rate limits the bot',
      () => failure(429, 'Too Many Requests: retry after 5'),
    ],
  ])('reports degraded when %s', async (_case, answer) => {
    await checkWith(answer);

    const res = await get().expect(200);

    expect(res.text).toBe('{"status":"degraded"}');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('reports degraded when Telegram does not answer in time', async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new DOMException('The operation timed out', 'TimeoutError');
    });
    await health.check();

    const res = await get().expect(200);

    expect(res.text).toBe('{"status":"degraded"}');
  });

  it('reports down with 503 when Telegram rejects the bot token', async () => {
    await checkWith(() => failure(401, 'Unauthorized'));

    const res = await get().expect(503);

    expect(res.text).toBe('{"status":"down"}');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('goes back to ok when Telegram recovers', async () => {
    await checkWith(() => failure(502, 'Bad Gateway'));
    await checkWith(botInfo);

    const res = await get().expect(200);

    expect(res.text).toBe('{"status":"ok"}');
  });

  it('reports degraded when the last check is older than three intervals', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await checkWith(botInfo);

    vi.advanceTimersByTime(HEALTH_CHECK_STALE_AFTER_MS);
    expect((await get().expect(200)).text).toBe('{"status":"ok"}');

    vi.advanceTimersByTime(1);
    expect((await get().expect(200)).text).toBe('{"status":"degraded"}');
  });

  it('reveals nothing about the failure in the body or headers', async () => {
    await checkWith(() => failure(401, 'Unauthorized'));

    const res = await get().expect(503);

    expect(res.body).toEqual({ status: 'down' });
    const headers = JSON.stringify(res.headers);
    for (const secret of [TOKEN, 'Unauthorized', 'Telegram', 'telegram']) {
      expect(res.text).not.toContain(secret);
      expect(headers).not.toContain(secret);
    }
  });

  it('needs no credentials and accepts requests from browsers on other sites', async () => {
    await checkWith(botInfo);

    await get()
      .set('Origin', 'https://status.example.com')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('User-Agent', 'Atlas/1.0 (+https://status.yudistira.dev)')
      .expect(200, '{"status":"ok"}');
  });

  it('answers HEAD with the status code and no body', async () => {
    await checkWith(() => failure(401, 'Unauthorized'));

    const res = await request(app.getHttpServer()).head('/health').expect(503);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).toBeUndefined();
  });

  it('answers directly at /health, without a redirect', async () => {
    await checkWith(botInfo);

    const res = await get().redirects(0);

    expect(res.status).toBe(200);
    expect(res.headers.location).toBeUndefined();
  });

  it('accepts only GET and HEAD', async () => {
    await request(app.getHttpServer()).post('/health').expect(404);
  });

  it('is not rate limited and does not count toward the /api/send limit', async () => {
    await checkWith(botInfo);

    // Far more than the /api/send limit of the e2e environment.
    for (let i = 0; i < RATE_LIMIT * 20; i++) {
      const res = await get().expect(200);
      expect(res.headers).not.toHaveProperty('x-ratelimit-limit');
    }

    fetchMock.mockImplementationOnce(async () =>
      telegramResponse(200, { ok: true, result: { message_id: 1 } }),
    );
    const res = await request(app.getHttpServer())
      .post('/api/send')
      .send({ chat_ids: ['123456789'], message: 'still allowed' })
      .expect(200);
    expect(res.headers['x-ratelimit-remaining']).toBe(String(RATE_LIMIT - 1));
  });
});
