# Contract: Deployment record

**Producer**: the production deploy workflow (`tools/repo-ci` → `deployment-record`) | **Consumer**: the collector | **Schema**: `libs/contracts` → `deploymentRecordSchema` | **Version**: 1

The workflow runs API does not return `workflow_dispatch` inputs. The deploy workflow therefore publishes the deployment type and the resolved incident in this record ([research.md R11](../research.md#r11-deployment-type-and-incident-link)).

## Where it appears

- Workflow artifact named **`deployment-record`**, containing exactly one file, **`deployment-record.json`**.
- Uploaded by the deploy job **after** the deploy step has succeeded.
- Retention: 90 days. The collector reads it within one collection interval and stores its content.
- Maximum file size: 16 KB.

## Fields

| Field | Type | Required | Rules |
|---|---|---|---|
| `schemaVersion` | number | yes | Must be `1`. |
| `deploymentId` | string | yes | `deploy-<runNumber>`. |
| `runNumber` | number | yes | `github.run_number` of the deploy run. Integer ≥ 1. |
| `runId` | number | yes | `github.run_id` of the deploy run. |
| `sha` | string | yes | Deployed commit, 40 lowercase hexadecimal characters, as GitHub gives it. |
| `type` | string | yes | `planned` or `unplanned`. |
| `resolvesIncident` | number or null | yes | Issue number of the incident. A number if `type` is `unplanned`; `null` if `planned`. |
| `deployedAt` | string | yes | UTC time at which the deploy step finished, ISO 8601 with `Z`. |

Unknown fields are ignored.

## Examples

```json
{
  "schemaVersion": 1,
  "deploymentId": "deploy-57",
  "runNumber": 57,
  "runId": 20481733921,
  "sha": "3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901",
  "type": "planned",
  "resolvesIncident": null,
  "deployedAt": "2026-12-29T14:03:11Z"
}
```

```json
{
  "schemaVersion": 1,
  "deploymentId": "deploy-58",
  "runNumber": 58,
  "runId": 20490112345,
  "sha": "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
  "type": "unplanned",
  "resolvesIncident": 142,
  "deployedAt": "2026-12-30T09:41:27Z"
}
```

## Obligations of the deploy workflow

1. Started with `workflow_dispatch` and two inputs: `type` (required choice: `planned`, `unplanned`) and `resolves-incident` (issue reference such as `#142`).
2. A first job, before the job that waits for approval in the `production` environment, fails the run if:
   - `type` is `unplanned` and `resolves-incident` is empty, or does not name an open incident ([repository-conventions.md, "Incident"](./repository-conventions.md#incident));
   - `type` is `planned` and `resolves-incident` is not empty;
   - `github.run_attempt` is greater than 1. A failed or finished deployment is not re-run; a new run is started, so a run number always identifies one deployment. A re-run turns a successful deploy run into a failed one, which the collector does not read ("Consumer behavior"), so a deploy run that succeeded is never re-run.
3. Inputs are passed to scripts through environment variables, not through inline expressions.
4. The run summary shows the deployment ID (`deploy-<run number>`).
5. The record is generated and validated by `tools/repo-ci` with the shared schema; an invalid record fails the run.

## Consumer behavior

The collector lists the successful runs of the deploy workflow (`DEPLOY_WORKFLOW_FILE`) that `workflow_dispatch` started on `main` of the tracked repository, and, for each run it has not yet stored with a valid record, downloads the artifact. It ignores every other run of the workflow file: a run of another event, of another branch, or whose head commit is in another repository is not stored and is not counted.

| Situation | Stored `record_status` | Counts for frequency, lead time, change fail rate | Counts for rework rate | Data-quality warning |
|---|---|---|---|---|
| Record valid; `runNumber`, `runId`, and `sha` equal the run's values | `valid` | yes | yes | no |
| Artifact missing or expired | `missing` | yes | no | `deployment_record_missing` |
| File fails validation, is too large, does not match the run, or names an incident number above 2147483647 (the largest the database stores) | `invalid` | yes | no | `deployment_record_invalid` |
| Record valid, `unplanned`, but `resolvesIncident` is not a stored incident | `valid` | yes | no | `unplanned_deployment_not_incident` |

When the record is not valid, the deployment time is the run's last update time.

The archive is read in memory. Only the entry named `deployment-record.json` is used, and nothing is written to disk. An artifact whose archive GitHub lists as larger than the maximum file size plus 4 KB for the structure of the zip archive is not downloaded, and an entry whose compressed size is larger than that is not decompressed. Decompression stops as soon as the content is larger than the maximum file size or than the size that the archive declares for the entry. Each of these cases counts as a file that is too large.
