import {
  HttpClient,
  HttpErrorResponse,
  httpResource,
  HttpStatusCode,
} from '@angular/common/http';
import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type {
  CollectionRun,
  CollectionRunList,
  CollectionRunStarted,
  SessionResponse,
} from '@ai-native-sdlc/contracts';

/** The path of the session endpoint (contracts/dashboard-api.md). */
export const SESSION_URL = '/api/auth/session';

/**
 * The path of the collection runs: `GET` lists them, `POST` starts one
 * (contracts/dashboard-api.md).
 */
export const COLLECTION_RUNS_URL = '/api/admin/collection-runs';

/**
 * What the page knows about the session of the maintainer.
 *
 * @remarks
 * `expired` means that the session was valid when the page asked for it, and
 * that a maintainer endpoint has answered `401` since then.
 */
export type SessionState =
  'loading' | 'failed' | 'signed_out' | 'signed_in' | 'expired';

/**
 * The outcome of a manual refresh, as the page reports it.
 *
 * @remarks
 * A `401` is not an outcome: it ends the session of the page. `failed` is
 * every other answer that the page does not know; a run may have started all
 * the same (contracts/dashboard-api.md, "Audit records that cannot be
 * stored").
 */
export type RefreshOutcome =
  'started' | 'already_running' | 'collector_off' | 'failed';

/** Whether a request was refused because there is no valid session. */
function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status === HttpStatusCode.Unauthorized
  );
}

/** The outcome of a refresh whose request failed with another code than `401`. */
function outcomeOfError(error: unknown): RefreshOutcome {
  switch (error instanceof HttpErrorResponse ? error.status : undefined) {
    case HttpStatusCode.Conflict:
      return 'already_running';
    case HttpStatusCode.ServiceUnavailable:
      return 'collector_off';
    default:
      return 'failed';
  }
}

/**
 * The session, the recent collection runs, and the manual refresh of the
 * maintainer page (FR-024).
 *
 * @remarks
 * The API records every request to a maintainer endpoint without a session as
 * a refused attempt (FR-025). The service therefore asks for the session
 * first, and requests the runs only with a session. After a `401` it sends no
 * further request to a maintainer endpoint. The session cookie is not readable
 * by the page, and the session response holds no identity.
 *
 * The service is provided by the maintainer page, so its state lives as long
 * as the page.
 */
@Injectable()
export class AdminService {
  readonly #http = inject(HttpClient);
  readonly #destroyRef = inject(DestroyRef);

  readonly #session = httpResource<SessionResponse>(() => SESSION_URL);

  readonly #authenticated = computed(
    () => this.#session.hasValue() && this.#session.value().authenticated,
  );

  /** Whether a refresh was refused because the session has ended. */
  readonly #refreshUnauthorized = signal(false);

  /** Counts the requests for the list; a new value sends a new request. */
  readonly #runsRequest = signal(0);

  readonly #runsResponse = httpResource<CollectionRunList>(() => {
    this.#runsRequest();
    return this.#authenticated() && !this.#refreshUnauthorized()
      ? COLLECTION_RUNS_URL
      : undefined;
  });

  readonly #refreshing = signal(false);
  readonly #refreshOutcome = signal<RefreshOutcome | null>(null);

  /** What the page knows about the session. */
  readonly session = computed<SessionState>(() => {
    if (this.#session.isLoading()) {
      return 'loading';
    }
    if (!this.#session.hasValue()) {
      return 'failed';
    }
    if (!this.#authenticated()) {
      return 'signed_out';
    }
    return this.#refreshUnauthorized() ||
      isUnauthorized(this.#runsResponse.error())
      ? 'expired'
      : 'signed_in';
  });

  /**
   * The recent collection runs, newest first; `undefined` until they are
   * loaded, and after a request for them failed.
   *
   * @remarks
   * Kept while the list is loaded again, so that it does not disappear after
   * a refresh.
   */
  readonly runs = linkedSignal<
    { readonly loading: boolean; readonly items?: readonly CollectionRun[] },
    readonly CollectionRun[] | undefined
  >({
    source: () => ({
      loading: this.#runsResponse.isLoading(),
      items: this.#runsResponse.hasValue()
        ? this.#runsResponse.value().items
        : undefined,
    }),
    computation: ({ loading, items }, previous) =>
      items ?? (loading ? previous?.value : undefined),
  }).asReadonly();

  /** Whether the last request for the collection runs failed. */
  readonly runsFailed = computed(
    () => this.#runsResponse.error() !== undefined,
  );

  /** Whether the request of a manual refresh is still running. */
  readonly refreshing = this.#refreshing.asReadonly();

  /** The outcome of the last manual refresh; `null` before its answer. */
  readonly refreshOutcome = this.#refreshOutcome.asReadonly();

  /**
   * Asks the API to start a collection run.
   *
   * @remarks
   * Does nothing while an earlier request is still running. The list is loaded
   * again when a run has started, and also after an unknown failure, because a
   * run may have started then too.
   */
  refresh(): void {
    if (this.#refreshing()) {
      return;
    }
    this.#refreshing.set(true);
    this.#refreshOutcome.set(null);
    this.#http
      .post<CollectionRunStarted>(COLLECTION_RUNS_URL, null)
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe({
        next: () => this.#finishRefresh('started'),
        error: (error: unknown) => {
          if (isUnauthorized(error)) {
            this.#refreshing.set(false);
            this.#refreshUnauthorized.set(true);
          } else {
            this.#finishRefresh(outcomeOfError(error));
          }
        },
      });
  }

  #finishRefresh(outcome: RefreshOutcome): void {
    this.#refreshing.set(false);
    this.#refreshOutcome.set(outcome);
    if (outcome === 'started' || outcome === 'failed') {
      this.#runsRequest.update((count) => count + 1);
    }
  }
}
