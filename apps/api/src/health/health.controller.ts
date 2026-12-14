import { Controller, Get } from '@nestjs/common';

/** Liveness for the container platform (`contracts/dashboard-api.md`). */
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
