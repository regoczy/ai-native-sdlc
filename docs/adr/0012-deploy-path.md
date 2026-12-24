# ADR-0012: The deploy job updates the server itself, with a key that can redeploy one stack

- Status: Accepted
- Date: 2026-12-24

## Context

The dashboard goes to production in phase 7 of [spec 001](../../specs/001-delivery-metrics/tasks.md). The [constitution](../../.specify/memory/constitution.md) fixes the delivery: GitHub Actions, the image in GHCR, Docker Compose behind Traefik on the VPS of the project. Three things were open until the first task of the phase: the public address, how a run of the deploy workflow reaches the server, and which image the server runs.

**The server is shared.** The VPS runs other applications of the maintainer. A separate infrastructure repository of the maintainer manages it: the proxy, the firewall, and the way an application is deployed. Three of its rules matter here:

- No image is built on the server. An image is built in CI and pulled.
- CI never gets a key that opens a shell. A key of CI is bound to one command of the server, `deploy <stack> <digest>`. The command checks the name of the stack against a list, pulls the images of that stack, starts it again, and compares the digest it was given with the digest of the image that then runs in the container that has the name of the stack.
- The stack of an application follows a tag that moves. The digest is a check, and it does not select the image.

**The other applications deploy in two steps.** Their CI pushes an image and sends an event to the infrastructure repository, and a workflow there connects to the server.

**A run of the deploy workflow is the deployment.** The [deployment record](../../specs/001-delivery-metrics/contracts/deployment-record.md) is written directly after the deploy step, and the collector counts every successful run of the workflow that `workflow_dispatch` started on `main`. A deploy step that ends before the server runs the new image would make the dashboard count a deployment that may not have happened.

## Decision

The maintainer decided the three parts on 2026-12-24.

### The public address

The dashboard is public at `https://sdlc.regoczy.dev`. The address is configuration (`PUBLIC_BASE_URL`, [research.md](../../specs/001-delivery-metrics/research.md) R6), so no build depends on it.

### The deploy job connects to the server itself

- The deploy job of [deploy.yml](../../.github/workflows/deploy.yml) builds the image, pushes it, and then calls the deploy command of the server over SSH with the digest of the image it pushed. It sends no event to another repository.
- The step succeeds only when the command reports that the stack runs that digest, and when `GET /api/health` at the public address then answers `200`. Only then is the deployment record written.
- The key is a key of its own for this repository. On the server it is bound to the deploy command, and the command accepts from it the stack of this application only. It cannot open a shell and cannot redeploy another application.
- The key is a secret of the `production` environment, not of the repository ([ADR-0011](0011-write-access-trust-boundary.md), "Write access is the trust boundary"). The environment has a required reviewer and takes deployments from `main` only, so a job reads the key only after the maintainer has approved the run.
- The host key of the server is pinned in a variable of the environment. The job never connects with the host key check turned off.

### Two tags for one image

- Every deployment pushes the image with two tags: the full commit SHA, and `production`.
- The stack on the server follows `production`. The commit tag stays in the registry and names the image of each deployment.
- The digest that the deploy command compares is the proof that the server runs the image of this run.

## Alternatives considered

- **An event to the infrastructure repository, as the other applications do.** The run in this repository would end green when the event is sent, before the server has changed. The deployment record would state a time and a success that nobody has checked, and a deployment that failed on the server would still count. It also needs a token in this repository that can write to the infrastructure repository.
- **The stack follows the commit tag.** The deploy job would have to change a file on the server, so the key would need more than one fixed command. The moving tag with the digest check gives the same certainty about what runs.
- **The key that the infrastructure repository already uses.** That key can redeploy every application on the server. This repository is public, and a mistake in its deploy workflow would then reach applications that have nothing to do with it.
- **Build the image on the server.** The rule of the server forbids it, and the server would need the source and the build tools.

## Consequences

- The deploy step fails when the server runs another digest or the health check fails. Such a run is not a deployment for the dashboard, which is what the contract asks.
- The production setup needs changes outside this repository, and the infrastructure repository holds them: the stack and its name in the list of the deploy command, the key, the DNS records of the host name, and the environment file. The production setup guide `deploy/README.md` (task T119) says what a server must offer, so that a team with another server can adopt the kit.
- `deploy/compose.yml` (task T117) is the source of the stack. It takes the names that belong to the proxy of the server from the environment file, so that the server runs it unchanged.
- The deploy command pulls every image of the stack at every deployment. An image of the database that is named by a tag could move and restart the database. The Compose file names it by digest.
- The server must be able to pull the image: the package in GHCR is public, or the server has a login that can read it. The setup guide names both ways.
- A key that leaks can start the current `production` image of this application again and nothing else. The maintainer replaces it on the server and in the environment.
