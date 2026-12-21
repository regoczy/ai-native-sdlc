import {
  type AuditRecordList,
  type CollectionRunList,
  type CollectionRunStarted,
  listQuerySchema,
  MAX_LIST_LIMIT,
} from '@ai-native-sdlc/contracts';
import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { type AuditEntry, AuditService } from '../audit/audit.service';
import {
  MaintainerGuard,
  type MaintainerRequest,
} from '../auth/maintainer.guard';
import {
  CollectionRunService,
  type CollectionRunStart,
  CollectorDisabledError,
} from '../collector/collection-run.service';
import { AdminRepository } from './admin.repository';

/**
 * The maintainer endpoints, `/api/admin/*`.
 *
 * @remarks
 * Rules: specs/001-delivery-metrics/contracts/dashboard-api.md, "Maintainer
 * endpoints". The {@link MaintainerGuard} lets only a signed-in maintainer
 * through and records every request that it refuses; it runs before the
 * parameters are checked. An allowed read is not an administrative action, so
 * it is not recorded.
 */
@Controller('admin')
@UseGuards(MaintainerGuard)
export class AdminController {
  /**
   * @param runs - Starts a collection run.
   * @param audit - Records the manual refresh.
   * @param repository - Reads the collection runs and the audit records.
   */
  constructor(
    private readonly runs: CollectionRunService,
    private readonly audit: AuditService,
    private readonly repository: AdminRepository,
  ) {}

  /**
   * Starts a manual collection run and answers without waiting for its end.
   *
   * @remarks
   * The audit record holds the ID of the run, so the run starts before the
   * record is written. If the record cannot be stored, the answer is `500` and
   * the run goes on (contracts/dashboard-api.md, "Audit records that cannot be
   * stored").
   *
   * @param request - The request that the guard has let through.
   * @returns The ID of the run, with `202`.
   * @throws ConflictException (`409`) while another run is in progress.
   * @throws ServiceUnavailableException (`503`) if the collector is switched
   * off.
   * @throws The error of the database (`500`) if the run cannot be started or
   * the audit record cannot be stored.
   */
  @Post('collection-runs')
  @HttpCode(HttpStatus.ACCEPTED)
  async startCollectionRun(
    @Req() request: MaintainerRequest,
  ): Promise<CollectionRunStarted> {
    const record = (outcome: AuditEntry['outcome'], detail: string) =>
      this.audit.record({
        action: 'collection.trigger',
        actor: `maintainer:${request.maintainer.githubUserId}`,
        outcome,
        detail,
      });

    let start: CollectionRunStart;
    try {
      start = await this.runs.start('manual');
    } catch (error) {
      if (!(error instanceof CollectorDisabledError)) {
        throw error;
      }
      await record('refused', 'collector_disabled');
      throw new ServiceUnavailableException('The collector is switched off', {
        cause: error,
      });
    }
    if (start.status === 'already_running') {
      await record('refused', 'run_already_in_progress');
      throw new ConflictException('A collection run is already in progress');
    }
    // `start.finished` never rejects, so nobody has to wait for it.
    await record('allowed', String(start.runId));
    return { runId: start.runId };
  }

  /**
   * The latest collection runs, newest first.
   *
   * @param query - The query parameters; see {@link parseLimit}.
   * @throws BadRequestException (`400`) if `limit` is invalid.
   */
  @Get('collection-runs')
  async collectionRuns(@Query() query: unknown): Promise<CollectionRunList> {
    return { items: await this.repository.collectionRuns(parseLimit(query)) };
  }

  /**
   * The latest audit records, newest first.
   *
   * @param query - The query parameters; see {@link parseLimit}.
   * @throws BadRequestException (`400`) if `limit` is invalid.
   */
  @Get('audit-records')
  async auditRecords(@Query() query: unknown): Promise<AuditRecordList> {
    return { items: await this.repository.auditRecords(parseLimit(query)) };
  }
}

/**
 * Reads `limit` from the query parameters of a list.
 *
 * @param query - The query parameters, unchecked.
 * @returns The limit, or the default when the parameter is missing.
 * @throws BadRequestException (`400`) for any other value than a whole number
 * from 1 to {@link MAX_LIST_LIMIT}.
 */
function parseLimit(query: unknown): number {
  const parsed = listQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw new BadRequestException(
      `limit must be a whole number from 1 to ${MAX_LIST_LIMIT}`,
    );
  }
  return parsed.data.limit;
}
