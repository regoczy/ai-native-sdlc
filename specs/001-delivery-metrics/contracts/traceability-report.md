# Contract: Traceability report

**Producer**: the CI workflow on main (`tools/repo-ci` → `traceability-report`) | **Consumer**: the collector | **Schema**: `libs/contracts` → `traceabilityReportSchema` | **Version**: 1

The report is the source for scenario coverage (FR-013): the share of acceptance scenarios covered by at least one automated test. It describes main at one commit; it is a snapshot, not a history ([research.md R3](../research.md#r3-test-names-and-acceptance-scenarios)).

## Where it appears

- Workflow artifact named **`traceability-report`**, containing exactly one file, **`traceability-report.json`**.
- Produced by the CI workflow (`CI_WORKFLOW_FILE`) on every push to main, after the unit, integration, and end-to-end test jobs.
- Maximum file size: 1 MB.

## How the producer builds it

**Scenarios** come from every `specs/<NNN>-<name>/spec.md`:

- `<NNN>` is the three-digit prefix of the directory name.
- Two such files whose directories have the same prefix, such as `001-a` and `001-b`, fail the producer, and no report is written: a scenario ID starts with the prefix, so their IDs would name no single spec.
- A heading `### User Story <N> - …` starts user story `N`.
- Under the line `**Acceptance Scenarios**:` of that story, each item of the numbered list is one scenario. Item `K` has the ID `<NNN>/US<N>-AS<K>`.

**Tests** come from the JSON reports of the Vitest and Playwright runs of the same CI run:

- The full name of a test is its suite titles and its own title joined with ` > `.
- A test covers a scenario if its full name contains the scenario ID as a whole token (not followed by another digit).
- Only tests with the result **passed** are used. Skipped, pending, and failed tests cover nothing.
- A test that is expected to fail covers nothing, in both runners. The Vitest report cannot show that a test is marked as expected to fail (`it.fails`), so a test that names a scenario ID is never marked as expected to fail.

IDs that look like scenario IDs in test names but match no scenario in any spec are listed in `unknownScenarioIds`.

## Fields

| Field | Type | Required | Rules |
|---|---|---|---|
| `schemaVersion` | number | yes | Must be `1`. |
| `commitSha` | string | yes | Commit of main the report describes, 40 lowercase hexadecimal characters, as GitHub gives it. |
| `generatedAt` | string | yes | UTC time, ISO 8601 with `Z`. |
| `scenarios` | array | yes | One entry per acceptance scenario, sorted by `id` in character code order (`001/US10-AS1` comes before `001/US2-AS1`). Up to 2,000 entries. |
| `scenarios[].id` | string | yes | Matches `^\d{3}/US\d+-AS\d+$`. Unique in the report. |
| `scenarios[].spec` | string | yes | The three-digit prefix of `id`. |
| `scenarios[].tests` | array of strings | yes | Full names of passed tests that cover the scenario. Each up to 300 characters; up to 50 entries. Empty if not covered. |
| `unknownScenarioIds` | array of strings | yes | Same pattern as `scenarios[].id`. Empty if none. |

Unknown fields are ignored.

## Example

```json
{
  "schemaVersion": 1,
  "commitSha": "3f9c2a7d1e4b5a6978c0d1e2f3a4b5c6d7e8f901",
  "generatedAt": "2026-12-29T13:52:40Z",
  "scenarios": [
    {
      "id": "001/US1-AS1",
      "spec": "001",
      "tests": [
        "dashboard > 001/US1-AS1 shows the five delivery metrics with sample sizes"
      ]
    },
    {
      "id": "001/US1-AS2",
      "spec": "001",
      "tests": []
    }
  ],
  "unknownScenarioIds": ["001/US7-AS1"]
}
```

## Consumer behavior

The collector takes the latest successful run of the CI workflow on main (push event) and downloads the artifact.

| Situation | Effect |
|---|---|
| Report valid and `commitSha` equals the run's commit | `acceptance_scenario` is replaced; `traceability_snapshot` is updated |
| The run is the one already stored: its commit is the commit of the stored snapshot | Nothing is downloaded; the stored report counts as available |
| No successful run, artifact missing or expired, file invalid, `commitSha` does not match, or a test name contains the character U+0000, which the database cannot store | The stored snapshot is kept; data-quality warning `traceability_report_unavailable`; the collection run still succeeds |
| `unknownScenarioIds` is not empty | Data-quality warning `unknown_scenario_id_in_tests` |

The dashboard shows the commit and time of the snapshot next to the coverage value. Test names are shown as plain text.

The archive is read in memory. Only the entry named `traceability-report.json` is used, and nothing is written to disk. An artifact whose archive GitHub lists as larger than the maximum file size plus 4 KB for the structure of the zip archive is not downloaded, and an entry whose compressed size is larger than that is not decompressed. Decompression stops as soon as the content is larger than the maximum file size or than the size that the archive declares for the entry. Each of these cases counts as an invalid file.
