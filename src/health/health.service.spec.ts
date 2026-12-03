import { Logger } from '@nestjs/common';
import type { Mock } from 'vitest';
import {
  TelegramApiError,
  type TelegramService,
} from '../telegram/telegram.service.js';
import {
  HEALTH_CHECK_INTERVAL_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  HealthService,
} from './health.service.js';

const TOKEN = '123456789:unit-test-token';

describe('HealthService', () => {
  let getMe: Mock<TelegramService['getMe']>;
  let service: HealthService;
  let log: Mock;
  let warn: Mock;
  let error: Mock;

  beforeEach(() => {
    getMe = vi.fn<TelegramService['getMe']>().mockResolvedValue(undefined);
    service = new HealthService({ getMe } as unknown as TelegramService);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('calls getMe with the short health check timeout', async () => {
    await service.check();

    expect(getMe).toHaveBeenCalledWith(HEALTH_CHECK_TIMEOUT_MS);
    expect(service.status()).toBe('ok');
  });

  it('checks at start and then once per interval, until shut down', async () => {
    vi.useFakeTimers();

    service.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(getMe).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS);
    expect(getMe).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(5 * HEALTH_CHECK_INTERVAL_MS);
    expect(getMe).toHaveBeenCalledTimes(2);
  });

  it('keeps checking after a failed check', async () => {
    vi.useFakeTimers();
    getMe.mockRejectedValueOnce(
      new TelegramApiError('network_error', 'Could not reach Telegram'),
    );

    service.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.status()).toBe('degraded');

    await vi.advanceTimersByTimeAsync(HEALTH_CHECK_INTERVAL_MS);
    expect(getMe).toHaveBeenCalledTimes(2);
    expect(service.status()).toBe('ok');
  });

  it('logs a failure once, not on every check, and logs the recovery', async () => {
    getMe.mockRejectedValue(
      new TelegramApiError('server_error', 'Telegram server error (HTTP 502)'),
    );
    await service.check();
    await service.check();
    getMe.mockResolvedValue(undefined);
    await service.check();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'Telegram health check failed: Telegram server error (HTTP 502); /health reports degraded',
    );
    expect(log).toHaveBeenCalledWith(
      'Telegram health check passed again; /health reports ok',
    );
  });

  it('logs a rejected bot token as an error', async () => {
    getMe.mockRejectedValue(
      new TelegramApiError('unauthorized', 'Telegram rejected the bot token'),
    );
    await service.check();

    expect(service.status()).toBe('down');
    expect(error).toHaveBeenCalledWith(
      'Telegram health check failed: Telegram rejected the bot token; /health reports down',
    );
  });

  it('never logs the message of an unexpected error, which could contain the token', async () => {
    getMe.mockRejectedValue(new Error(`request to /bot${TOKEN}/getMe failed`));
    await service.check();

    expect(service.status()).toBe('degraded');
    expect(warn).toHaveBeenCalledWith(
      'Telegram health check failed: unexpected error; /health reports degraded',
    );
  });
});
