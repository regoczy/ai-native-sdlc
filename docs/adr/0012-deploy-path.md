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
- For the stack of this application, the deploy command is stricter than for the other applications. It refuses a call without a digest. After the pull it compares the digest of the pulled image of the application with the digest it was given, and it starts the stack only when the two are equal. After the start it compares the digest of the running image, as it does for every stack.
- The deploy step succeeds only when the command reports that the stack runs that digest. The deployment record is written directly after it.
- After the record is uploaded, a last step reads `GET /api/health` at the public address and writes the outcome into the run summary. Every outcome that is not the answer `200` gives a warning: another status, no answer in time, and an error of the name, of the connection, or of the certificate. No outcome of this step fails the run. The server runs the new image at that point, so the deployment has happened, and a deployment that breaks production must count as one: the maintainer opens an incident that names it ([repository-conventions.md](../../specs/001-delivery-metrics/contracts/repository-conventions.md), "Incident").
- The key is a key of its own for this repository. On the server it is bound to the deploy command, and the command accepts from it the stack of this application only. It cannot open a shell and cannot redeploy another application.
- The key is a secret of the `production` environment, not of the repository ([ADR-0011](0011-write-access-trust-boundary.md), "Write access is the trust boundary"). The environment has a required reviewer and takes deployments from `main` only, so a job reads the key only after the maintainer has approved the run.
- The host key of the server is pinned in a variable of the environment. The job never connects with the host key check turned off.

### Two tags for one image

- Every deployment pushes the image with two tags: the full commit SHA, and `production`.
- The stack on the server follows `production`. The commit tag stays in the registry and names the image of each deployment.
- The tag says where the server finds the image, and it decides nothing. Every workflow run of this repository that may write packages can move `production`, so every account with write access can, and without the approval of the `production` environment. The server therefore starts an image only when its digest is the one that the approved job sent.
- The digest that the deploy command compares is the proof that the server runs the image of this run.

### A run that fails

The tag `production` moves before the server is asked, because the server pulls what the tag names. A run can therefore fail at four points, and they differ:

- **Before the tag moves** (the build or the push fails): nothing has changed. The server runs the image of the last deployment, and `production` names it.
- **After the tag has moved and before the stack starts** (the connection, the pull, or the comparison of the pulled image fails): the server has started nothing and runs the image of the last deployment. Only the tag has changed: `production` names an image that does not run.
- **At the start of the stack** (the start fails, or the running image has another digest): the state of the server is not known from the run. It may run the old image, the new one, or none.
- **After the server has confirmed the image** (the deployment record cannot be written or uploaded): the server runs the image of the run.

In all four cases the run is not a deployment: the collector ignores a run that failed. The rule for the last three: the maintainer starts a new run before other work, and no failed run is the last run. A failed run is not run again (deployment-record.md, obligation 2). The new run deploys `main`, which holds the commit of the failed run, so every change of that commit gets its deployment with the new run. The run summary of the failed run says which of the cases it is.

Two limits remain for the last two cases, and this decision does not remove them:

- Between the two runs, production may run an image that no deployment ID names. The lead time of its changes ends with the new run, so the dashboard shows it longer than it was, never shorter.
- An incident in that time has no stored deployment to name. The collector warns (`incident_unknown_deployment`) and leaves it out of the change fail rate and of the recovery time. The contracts have this limit for every deploy step that can fail after it has changed the server; `TODO-27` holds it.

## Alternatives considered

- **An event to the infrastructure repository, as the other applications do.** The run in this repository would end green when the event is sent, before the server has changed. The deployment record would state a time and a success that nobody has checked, and a deployment that failed on the server would still count. It also needs a token in this repository that can write to the infrastructure repository.
- **The stack follows the commit tag.** The deploy job would have to change a file on the server, so the key would need more than one fixed command. The moving tag with the digest check gives the same certainty about what runs.
- **The key that the infrastructure repository already uses.** That key can redeploy every application on the server. This repository is public, and a mistake in its deploy workflow would then reach applications that have nothing to do with it.
- **A health check that fails the run.** The check runs after the server has started the new image. A run that fails there would leave a broken image in production without a deployment ID, and the incident could not name its cause. As a warning, the check tells the maintainer the same thing and keeps the deployment in the data.
- **Move `production` back when a run fails.** The server may already run the new image, so the tag would then name another image than the one that runs. A new run brings both to a known state.
- **Build the image on the server.** The rule of the server forbids it, and the server would need the source and the build tools.

## Consequences

- The deploy step fails when the server does not run the digest of the run. Such a run is not a deployment for the dashboard, which is what the contract asks, and "A run that fails" says what follows.
- A run can be green while the health check warns. The maintainer reads the run summary after every deployment.
- The production setup needs changes outside this repository, and the infrastructure repository holds them: the stack and its name in the list of the deploy command, the key, the DNS records of the host name, and the environment file. The production setup guide `deploy/README.md` (task T119) says what a server must offer, so that a team with another server can adopt the kit.
- `deploy/compose.yml` (task T117) is the source of the stack. It takes the names that belong to the proxy of the server from the environment file, so that the server runs it unchanged.
- The deploy command pulls every image of the stack at every deployment. An image of the database that is named by a tag could move and restart the database. The Compose file names it by digest.
- The server must be able to pull the image: the package in GHCR is public, or the server has a login that can read it. The setup guide names both ways.
- Neither the key nor write access alone brings another image to production. With the key alone, a caller can only start the image that `production` already names, and must know its digest. With write access alone, an account can move `production`, and the server does not follow the tag: it pulls only when the deploy command is called, and it starts only the digest of the caller. Someone who has both can deploy any image. Write access is the trust boundary ([ADR-0011](0011-write-access-trust-boundary.md)), and the key is read only after the approval of the maintainer.
- When the key leaks, the maintainer replaces it on the server and in the environment.
- The stricter deploy command is a change of the infrastructure repository, like the key. The first deployment (task T121) needs both.
