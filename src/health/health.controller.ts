import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { HealthService } from './health.service.js';

/**
 * Public status for uptime monitors. The body is only {"status":"..."}: the
 * endpoint is unauthenticated, so details stay in the server logs.
 */
@Controller('health')
// Not rate limited: a request only reads the cached result, with no body
// parsing and no outbound call, so it is cheap to serve, and a monitor must
// never see a 429 because other clients share its IP.
@SkipThrottle()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** 200 for ok and degraded, 503 for down. Express answers HEAD from this too. */
  @Get()
  check(@Res() res: Response): void {
    const status = this.health.status();
    res
      .status(
        status === 'down' ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.OK,
      )
      .set({
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
      })
      // res.end rather than res.json: Express would add an ETag, and a
      // conditional request could then get a 304, which monitors count as
      // a failure.
      .end(JSON.stringify({ status }));
  }
}
