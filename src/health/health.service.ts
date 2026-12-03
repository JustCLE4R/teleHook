import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  TelegramApiError,
  TelegramService,
} from '../telegram/telegram.service.js';

/** How often Telegram is checked in the background. */
export const HEALTH_CHECK_INTERVAL_MS = 60_000;

/** Short, so a slow Telegram is reported well before the next check is due. */
export const HEALTH_CHECK_TIMEOUT_MS = 5_000;

/**
 * A result older than this means the checks themselves have stopped, so the
 * state of Telegram is unknown.
 */
export const HEALTH_CHECK_STALE_AFTER_MS = 3 * HEALTH_CHECK_INTERVAL_MS;

/**
 * - ok: Telegram accepts the bot token.
 * - degraded: teleHook accepts requests, but Telegram is unreachable, slow or
 *   failing, or its state is unknown.
 * - down: teleHook cannot deliver anything, e.g. the bot token is rejected.
 */
export type HealthStatus = 'ok' | 'degraded' | 'down';

/**
 * Checks Telegram with getMe in the background and keeps the last result, so
 * that answering /health never makes an outbound request.
 */
@Injectable()
export class HealthService implements OnModuleDestroy {
  private readonly logger = new Logger(HealthService.name);
  private last: { status: HealthStatus; at: number } | undefined;
  /** Logged only when it changes, so an outage adds one line, not one per check. */
  private lastProblem: string | undefined;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(private readonly telegram: TelegramService) {}

  /** Runs the first check now, then one every HEALTH_CHECK_INTERVAL_MS. */
  start(): void {
    void this.checkAndReschedule();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** The status for /health, from the last background check. */
  status(): HealthStatus {
    if (
      this.last === undefined ||
      Date.now() - this.last.at > HEALTH_CHECK_STALE_AFTER_MS
    ) {
      return 'degraded';
    }
    return this.last.status;
  }

  /** Checks Telegram once and records the result. Never throws. */
  async check(): Promise<void> {
    let status: HealthStatus = 'ok';
    let problem: string | undefined;
    try {
      await this.telegram.getMe(HEALTH_CHECK_TIMEOUT_MS);
    } catch (error) {
      // Only TelegramApiError messages are safe to log: other errors could
      // carry the request URL, which contains the bot token.
      const isApiError = error instanceof TelegramApiError;
      problem = isApiError ? error.message : 'unexpected error';
      status =
        isApiError && error.reason === 'unauthorized' ? 'down' : 'degraded';
    }
    this.last = { status, at: Date.now() };
    this.logChange(status, problem);
  }

  private async checkAndReschedule(): Promise<void> {
    await this.check();
    if (!this.stopped) {
      // Scheduled after each check rather than with setInterval, so a slow
      // check never overlaps the next one. unref() lets the process exit.
      this.timer = setTimeout(
        () => void this.checkAndReschedule(),
        HEALTH_CHECK_INTERVAL_MS,
      ).unref();
    }
  }

  private logChange(status: HealthStatus, problem: string | undefined): void {
    if (problem === this.lastProblem) {
      return;
    }
    this.lastProblem = problem;
    if (problem === undefined) {
      this.logger.log('Telegram health check passed again; /health reports ok');
    } else if (status === 'down') {
      this.logger.error(
        `Telegram health check failed: ${problem}; /health reports down`,
      );
    } else {
      this.logger.warn(
        `Telegram health check failed: ${problem}; /health reports degraded`,
      );
    }
  }
}
