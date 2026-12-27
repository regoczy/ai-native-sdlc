# ADR-0014: CI pulls the database image from a copy in GHCR, named by digest

- Status: Accepted
- Date: 2026-12-27

## Context

Two jobs of `.github/workflows/ci.yml`, "Lint, type check, test" and "End-to-end tests", run PostgreSQL as a service container. GitHub pulls the image in the step "Initialize containers", before the first step of the job. When the registry refuses the pull, the job fails before any test runs. On a push to `main` the job "Traceability report" is then skipped, and that commit of `main` gets no report ([docs/reviews/001-phase-6-review.md](../reviews/001-phase-6-review.md), finding 001/PH6-5).

The image is the Docker Official Image `postgres:18-alpine`. Both public registries that serve it have refused the shared GitHub-hosted runners:

- **Docker Hub.** From 2026-12-16 20:32 UTC every run failed in "Initialize containers" with `429 Too Many Requests` and "authentication required". Commit `63c53b3` moved both jobs on 2026-12-17 to the mirror of the same image on Amazon ECR Public, `public.ecr.aws/docker/library/postgres:18-alpine`.
- **Amazon ECR Public.** It answers the pull with `Data limit exceeded`. The anonymous limit of ECR Public is a volume of data per month, counted for each source IP address, and the shared runners share their addresses with every other workflow on them. The refusals come and go and do not depend on what this repository does. The phase 6 review counted the runs since 2026-12-22: 51005710387, 51076730878, and 51616414534 on `main`, 51607614190 of a pull request, and the first attempt of 51292591458. Later runs failed the same way: 51664163868 (2026-12-24) on `main`, 51771331479 and the first attempt of 51865359598 (2026-12-25) of pull requests, and on 2026-12-26 the runs 51923506382 and 51923577302 on `main`, 51924125453 of a pull request, and the first attempt of 51925543017 of a pull request.

An anonymous pull from a public registry is limited per address on every registry that serves the shared runners. The fix is a pull that the registry counts for this repository and not for the address.

## Decision

The maintainer decided on 2026-12-26.

- **A copy of the image in GHCR.** The package `ghcr.io/regoczy/postgres` in the GitHub Container Registry, under the account of the maintainer, holds the image with the tag `18-alpine`. It is private. The maintainer copied it with `crane copy`, which keeps the manifests unchanged, so the copy has the digest of the official image: the index digest `sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5` is the digest of `postgres:18-alpine` on Docker Hub and of `public.ecr.aws/docker/library/postgres:18-alpine` at the time of the copy.
- **Named by digest.** Both jobs name the image as `ghcr.io/regoczy/postgres:18-alpine@sha256:<digest>`. Docker pulls the digest and ignores the tag; the tag stays only so that a reader sees the version. A tag that moves in the package cannot change what CI runs.
- **Read with the token of the job.** The service container has `credentials` with `${{ github.actor }}` and `${{ secrets.GITHUB_TOKEN }}`, the form of the GitHub documentation for an image in GHCR. The two jobs get the permission `packages: read` next to `contents: read`, in a `permissions` block of their own; the other jobs keep the read-only default of the workflow. The repository has read access to the package under "Manage Actions access", which the maintainer set. No new secret, account, or action is needed.

### The base image of the application

The maintainer decided on 2026-12-27 that the deploy job gets the Node.js image the same way. The job builds the application image on a shared runner, so an anonymous pull from Docker Hub can stop a deployment.

- The package `ghcr.io/regoczy/node` holds a copy of the Docker Official Image that the `Dockerfile` names, with the same tag and the same digest. It is private, and this repository has read access under "Manage Actions access".
- The `Dockerfile` keeps the name of the official image, so that everyone can build it. The deploy job reads the name and the digest from the `Dockerfile` and replaces the image with the copy (`docker buildx build --build-context`). The digest is written in one place only.
- The permission `packages: write`, which the job has to push the application image, includes the read access.

## Alternatives considered

- **An authenticated pull from ECR Public.** The limit of an authenticated pull counts for an AWS account and not for the address. It needs an AWS account for this repository, a role that the workflow assumes with OIDC, and a step that gets a registry token. That token lasts 12 hours and exists only after a step has run, but `services.<id>.credentials` takes values before the first step, so the database would have to be started by hand in a step.
- **An authenticated pull from Docker Hub.** It needs a personal access token of a Docker account as a new repository secret, and its own limit.
- **A step that starts the database and falls back to the second registry.** Both registries are still pulled anonymously, and both have refused the runners; the fallback lowers the chance of a failure without removing it. The step would replace the service container with a shell script of its own for the start, the health check, and the stop.
- **Running the failed job again, or retrying the pull in the tests.** A retry makes a run pass by luck and hides the failure; a job that passes without its database would weaken a gate. Neither is a fix (AGENTS.md, "Do not weaken a gate").

## Consequences

- A new version of the image is a decision, not a drift. The maintainer copies the new digest of the official image into the package with `crane copy postgres:18-alpine ghcr.io/regoczy/postgres:18-alpine` (or names the new digest), and a pull request changes the digest in every job of `ci.yml` that names it. Its CI is the test of the new image.
- The job "Production image" of `ci.yml` builds the image with the same copy in every pull request, and it runs the database image as the test jobs do.
- A new version of Node.js needs its copy before the pull request that changes the `Dockerfile`: `crane copy node:<tag>@<digest> ghcr.io/regoczy/node:<tag>`. Without it the job "Production image" fails. A deployment would fail too, before the tag `production` moves.
- Anyone can check that the copy is the official image: `crane digest postgres:18-alpine` (or `docker buildx imagetools inspect postgres:18-alpine`) prints the index digest of the official image, and the digest in `ci.yml` must be the same, as long as the tag has not moved. An older digest can be checked against the history of the tag in the Docker Official Images repository (`docker-library/repo-info`). A pull by digest also verifies the content: Docker refuses an image whose content does not match the digest.
- A job without `packages: read`, or a repository that loses the access under "Manage Actions access", fails in "Initialize containers" with a refused pull. The failure is visible and stops the run; it never makes a job pass.
- **Pull requests from forks.** The GitHub documentation says that the token of a pull request from a fork gets read access to the parent repository, and that forks of a public repository with access to a private package may be able to read that package. Whether the pull works for a fork has not been tried: this repository takes no pull requests from forks in practice. If it does not work, the test jobs of such a pull request fail at the pull, as above, and the maintainer decides then. The package holds only a copy of a public image, so a fork that can read it learns nothing.
- `deploy/compose.dev.yml` still names `postgres:18-alpine` on Docker Hub by tag. It is for local development, where the limit of an address is not shared, and it is not changed here. ADR-0012 has the Compose file of production name its database image by digest ([ADR-0012](0012-deploy-path.md), "Consequences").
