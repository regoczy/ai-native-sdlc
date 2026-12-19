# ADR-0001: The collector is a scheduled module of the API, with an advisory lock and one transaction per run

- Status: Accepted
- Date: 2026-12-19

## Context

The dashboard reads its data from PostgreSQL. A collector has to copy changes, reviews, deployments, incidents, and the traceability report from GitHub at a configurable interval, once per hour by default ([spec 001](../../specs/001-delivery-metrics/spec.md), FR-017). The maintainer can also start a run by hand (FR-024). Four properties must hold:

- A repeated run creates no duplicates (FR-018).
- A failed run leaves the last good data in place (FR-020), and a rate limit of GitHub never leads to a partial result that looks complete (spec, "Edge Cases").
- Every run is recorded, failed runs included (FR-025).
- No credential reaches a log or an error message (FR-023).

Two runs can overlap: a scheduled and a manual one, or the runs of two containers during a restart. A process can also stop in the middle of a run.

The decision was made in [research.md R2](../../specs/001-delivery-metrics/research.md#r2-collector-placement-overlap-protection-atomic-runs); this ADR records it with the details of the implementation.

## Decision

The collector is a module of the API application, started by `@nestjs/schedule`. `CollectionRunService` (`apps/api/src/collector/collection-run.service.ts`) does one run; the scheduler and the maintainer endpoint both call it.

1. **Lock.** The run takes a session-level advisory lock (`pg_try_advisory_lock`) on a database connection of its own, outside the connection pool. If the lock is held, the run does not start and leaves no row in `collection_run`.
2. **Record.** The run marks every row that is still `running` as `failed`: it holds the lock, so these rows belong to processes that stopped. It then inserts its own row as `running`, outside the data transaction. Both statements use the connection of the lock, so a run that has lost its lock cannot mark the run that took it over.
3. **Fetch.** It reads and validates everything from GitHub in memory. Nothing is written in this step.
4. **Write.** One transaction writes all facts and marks the run `succeeded` with its item counts. It commits only if the row of the run is still `running`.
5. **Failure.** On any error the transaction is rolled back and the run is marked `failed`. The error summary and the log hold only the classes and codes of the errors and the messages that the API writes itself, for example the status of a GitHub response. They never hold the message of a foreign error.

A run has a time limit of 10 minutes. At the limit, the requests to GitHub are aborted, or the write transaction is cancelled in the database and rolled back. The run fails in the same way if the connection of the lock is lost, because another run can start from that moment.

## Alternatives considered

- **A separate worker container or a queue.** More to deploy and to monitor, with no benefit for one repository and one hourly job (constitution, Principle VIII).
- **A scheduled GitHub Actions workflow that pushes the data.** It needs a write endpoint and a secret on the public service.
- **Webhooks.** They need a public endpoint for untrusted input, signature checks, and a catch-up job for missed events.
- **A lock row in a table.** It needs a timeout and a cleanup after a crash. PostgreSQL releases the advisory lock when its connection ends.
- **The lock on a connection of the pool.** The connection would go back to the pool after the run, and a missed unlock would keep the lock for as long as the pool keeps the connection. The driver also ends the process when a reserved connection is lost while it is idle and nobody listens for the error. A connection of its own avoids both.
- **Writing while fetching.** It means a transaction that is open for minutes, or partial data after a failure.

## Consequences

- There is one application to deploy. A crash or a restart of the API also ends a run in progress.
- "Last updated" is never newer than the data, because both are committed together.
- A run that was interrupted by a crash stays `running` in the list of runs until the next run starts.
- A refused start leaves no trace in `collection_run`. A refused manual start is in the audit records instead (contracts/dashboard-api.md, "Maintainer endpoints").
- All data of the 120-day horizon is in memory during a run. This fits a repository with a few hundred pull requests in the horizon; a much larger one would need another design.
- A run uses one database connection in addition to the pool.
- The lock belongs to the database, so any number of API instances can share one database, and only one of them collects at a time.
