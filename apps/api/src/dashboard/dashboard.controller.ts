import {
  windowQuerySchema,
  type DashboardResponse,
} from '@ai-native-sdlc/contracts';
import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { PublicCacheInterceptor } from '../http/public-cache.interceptor';
import { DashboardService } from './dashboard.service';

/**
 * The public dashboard endpoint, `GET /api/v1/dashboard`.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md. The endpoint
 * is public and read-only and needs no sign-in (FR-027). Express adds a weak
 * `ETag` to every response and answers a matching `If-None-Match` with `304`;
 * {@link PublicCacheInterceptor} sets `Cache-Control`: public on success,
 * `no-store` on an error.
 */
@Controller('v1/dashboard')
export class DashboardController {
  /** @param service - Builds the response. */
  constructor(private readonly service: DashboardService) {}

  /**
   * Everything the dashboard page shows, for one window.
   *
   * @param query - The query parameters; `window` is `7`, `30`, or `90`, and
   * 30 when it is missing (FR-002).
   * @returns The dashboard response.
   * @throws BadRequestException (`400`) if `window` is any other value, empty,
   * or repeated.
   */
  @Get()
  @UseInterceptors(PublicCacheInterceptor)
  async dashboard(@Query() query: unknown): Promise<DashboardResponse> {
    const parsed = windowQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException('window must be 7, 30, or 90');
    }
    return this.service.dashboard(parsed.data.window);
  }
}
