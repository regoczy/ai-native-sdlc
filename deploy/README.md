# Production setup

This guide sets up the production system once, from top to bottom: the accounts and settings at GitHub, the server, and the first deployment. Follow the order, because later steps need the results of the earlier ones. A step with a number, such as step 6, is always the section with that number.

It is written for the maintainer of this repository, whose dashboard is `https://sdlc.regoczy.dev`, and for a team that runs the kit on a server of its own. It holds no value of a server or of an account. A text in angle brackets, such as `<stack>`, stands for a value of yours.

| Files                                | Purpose                                                           |
| ------------------------------------ | ----------------------------------------------------------------- |
| [compose.yml](./compose.yml)         | The production stack: the application `app` and its database `db` |
| [compose.dev.yml](./compose.dev.yml) | The database for local development. It is not part of this guide  |

Three names appear in several steps. Decide them first:

- **The host name** of the dashboard, for example a subdomain of a domain that you control. The public address is `https://` plus this name.
- **The name of the stack**, `<stack>`: lowercase letters, digits, `-`, and `_`, with a letter or a digit first. It is the project name of Docker Compose, the name of the container of the application, and part of the name of the database volume. No other container on the server may have it. A stack that starts under another name later starts with an empty database.
- **The tracked repository**, `<owner>/<repository>`: the repository whose pull requests, deployments, and incidents the dashboard shows. It is also the repository whose deploy workflow this guide sets up.

The commands with `gh` use the [GitHub CLI](https://cli.github.com/), signed in as an administrator of the repository.

## 1. Labels

Two labels mark data for the metrics ([repository-conventions.md](../specs/001-delivery-metrics/contracts/repository-conventions.md)):

- `incident` marks an issue as a failure in production. The [issue form](../.github/ISSUE_TEMPLATE/incident.yml) adds it, but GitHub adds only a label that exists. Without it, an incident is not counted.
- `ai-assisted` marks a pull request that was made with AI assistance and has no commit that says so.

The names must be exact, in lowercase. Create both before the first incident and the first such pull request:

```bash
gh label create incident --repo <owner>/<repository> --description "A failure in production that a deployment caused"
gh label create ai-assisted --repo <owner>/<repository> --description "Made with AI assistance, without a commit trailer"
```

## 2. GitHub App for the collector

The collector reads the repository through a GitHub App of its own. It can read this one repository and change nothing ([research.md R13](../specs/001-delivery-metrics/research.md#r13-github-access-for-collection)).

1. [Register a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app) under the account that owns the repository:
   - The homepage URL can be the public address of the dashboard.
   - Turn off "Active" under "Webhook". Enter no callback URL, and do not request user authorization.
   - Under the repository permissions, set exactly these five to "Read-only": **Metadata**, **Contents**, **Pull requests**, **Issues**, and **Actions**. Set no other permission.
   - Allow the installation only on this account.
2. Note the **App ID** on the page of the App. It is a number and not the client ID.
3. Generate a private key on the same page. The browser downloads a `.pem` file. It is a secret: step 6 brings it to the server.
4. Install the App and choose "Only select repositories" with the tracked repository as the only one.
5. Note the **installation ID**: the number at the end of the address of the settings page of the installation.

If you use the AI review of this kit, its reviewer is another GitHub App, with other permissions. Do not use one App for both.

## 3. OAuth App for the maintainer sign-in

The dashboard is public. Only the maintainer page needs a sign-in, which uses an OAuth App that is separate from the GitHub App of step 2 ([ADR-0002](../docs/adr/0002-maintainer-authentication.md)).

1. [Create an OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app):
   - Homepage URL: the public address.
   - Authorization callback URL: the public address plus `/api/auth/callback`.
   - Leave the device flow off.
2. Note the **client ID** and generate a **client secret**. GitHub shows the secret only once. Keep it in a password manager until step 6.

There is no scope to choose: an application asks for scopes at the sign-in, and this one asks for none. The page of GitHub at the first sign-in must therefore ask for access to public data only.

## 4. DNS records

Create the DNS records of the host name before the stack starts for the first time. Traefik asks for the certificate as soon as it sees the application, and a certificate authority that cannot find the name refuses. Repeated failures can use up its limits.

- An `A` record with the public IPv4 address of the server.
- An `AAAA` record only if Traefik can be reached over IPv6 at that address.
- No proxy of the DNS provider in front of the server: the records name the server itself. Step 5 says why.

Check from another machine that the name leads to the server before you go on.

## 5. The server

### What it must offer

- **An x86-64 processor.** The deploy job builds the image on a GitHub-hosted runner of this type.
- **Docker Engine 25 or later with Docker Compose 2.24 or later.** The health checks of the stack need them.
- **Memory.** The two containers may take up to 512 MiB each.
- **A size limit for container logs** in the [configuration of the Docker daemon](https://docs.docker.com/engine/logging/configure/). The Compose file sets none, and without one the logs grow until the disk is full. The setting applies only to containers that are created after it.
- **Access to the internet** for the Docker daemon, which pulls from `ghcr.io` and Docker Hub, and for the application, which calls the GitHub API and the sign-in of GitHub.
- **SSH that GitHub-hosted runners can reach.** Their addresses change, so a firewall cannot list them in a simple way. The deploy step has no variable for a port, so the server listens on the default port of SSH, 22.

### Traefik

The stack publishes no port. Traefik is the only way in, and it must offer:

- **Version 3.2 or later**, with the Docker provider. The rules of the stack use a path rule that version 2 does not have and an option of the rate limit that came with 3.2.
- **A Docker network that exists before the stack** and that Traefik is on. Containers on it must be able to reach the internet, so it is not an `internal` network: the application calls GitHub through it.
- **An entry point for HTTPS** and **a certificate resolver**. The stack has no router for plain HTTP. A redirect from HTTP to HTTPS is a setting of Traefik.
- **No other proxy in front of it**, such as a content delivery network. Traefik limits the requests of each address that connects to it. Behind another proxy all visitors have one address, and one of them can use up the limit of the maintainer.

### Access log of Traefik

Traefik limits the requests to the sign-in and to the administrative endpoints. The application records every administrative action and every refused attempt that reaches it. A request that the limit rejects never reaches it, and **the access log of Traefik is the only record of such a request** ([spec](../specs/001-delivery-metrics/spec.md), "Rate limit on sign-in and administrative requests"). It is off by default.

- Turn it on with the option [`accesslog`](https://doc.traefik.io/traefik/reference/install-configuration/observability/logs-and-accesslogs/) in the install configuration of Traefik. If you filter it by status code, keep `429`, the answer to a rejected request.
- Without a file path the log goes to the output of the Traefik container, and the size limit for container logs decides how far back it reaches. Traefik does not rotate a file.
- The log holds the addresses of visitors. Decide who can read it and how long it is kept.
- The log also holds the query of each address, and the callback of the sign-in has a code of GitHub in it that can be used once. Set `accesslog.fields.queryparameters.defaultmode` to `drop` to leave queries out. Traefik has this option from 3.6.19 and, in the 3.7 line, from 3.7.3.

## 6. The stack and its environment file

1. Create a folder for the stack on the server and copy [compose.yml](./compose.yml) from `main` into it, unchanged. A deployment does not send this file: when it changes in the repository, copy it again before you deploy.
2. Give the stack its name. Compose takes the name of the folder, or the value of `-p` or of `COMPOSE_PROJECT_NAME`. The deploy command and every command by hand must use the same name.
3. Create the environment file `.env` next to `compose.yml`, readable only by its owner. The owner is the user who runs the deploy command (step 7). Run this command and the commands of items 4 and 6 of this list as that user, in the folder of the stack:

   ```bash
   touch .env && chmod 600 .env
   ```

4. Add the two secrets that you generate and the private key of the GitHub App. These commands show no secret and leave none in the history of the shell. Run each one once:

   ```bash
   printf "POSTGRES_PASSWORD='%s'\n" "$(openssl rand -hex 32)" >> .env
   printf "SESSION_SECRET='%s'\n" "$(openssl rand -hex 32)" >> .env
   printf "GITHUB_APP_PRIVATE_KEY='%s'\n" "$(cat <private key file>)" >> .env
   ```

   Copy the `.pem` file to the server with `scp` before you run the last of these three commands, and delete it afterwards on the server and on your own machine. If the key is lost, generate a new one.

5. Add the other variables of the table under [Variables](#variables) with an editor, the client secret of the OAuth App too. Do not write a secret into a command.
6. Check the file. The command prints nothing when every required variable has a value, and otherwise the name of a missing one. Without `--quiet` it prints every secret.

   ```bash
   docker compose config --quiet
   ```

   It does not check the form of a value. The application does that when it starts: it stops and logs the names of the wrong variables, never their values.

Do not start the stack yet. Its image does not exist before the first deployment.

### Variables

Every variable is required, also while the collector is off, except `COLLECT_INTERVAL_MINUTES`.

| Variable                     | Meaning                                                                                                                         | Form                                                                                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `APP_IMAGE`                  | The image of the application, which the deploy job pushes to GHCR                                                               | `ghcr.io/<owner>/<image>:production`, in lowercase. The tag is always `production`, and the name is the one that the [deploy workflow](../.github/workflows/deploy.yml) pushes |
| `APP_HOST`                   | The host name of the dashboard                                                                                                  | The name only, without `https://`, port, or path                                                                                                                               |
| `TRAEFIK_NETWORK`            | The Docker network that Traefik shares with the applications                                                                    | The name of the network                                                                                                                                                        |
| `TRAEFIK_ENTRYPOINT`         | The entry point of Traefik for HTTPS                                                                                            | Its name in the configuration of Traefik                                                                                                                                       |
| `TRAEFIK_CERT_RESOLVER`      | The certificate resolver of Traefik                                                                                             | Its name in the configuration of Traefik                                                                                                                                       |
| `POSTGRES_PASSWORD`          | **Secret.** The password of the database. The database reads it only when its volume is empty ([Changes later](#changes-later)) | Any text. Item 4 of step 6 generates it                                                                                                                                        |
| `PRODUCT_NAME`               | The name that the page shows                                                                                                    | Text                                                                                                                                                                           |
| `GITHUB_REPOSITORY`          | The tracked repository                                                                                                          | `<owner>/<repository>`                                                                                                                                                         |
| `SESSION_SECRET`             | **Secret.** The key that signs the session of the maintainer                                                                    | At least 32 bytes. Item 4 of step 6 generates it                                                                                                                               |
| `MAINTAINER_GITHUB_USER_IDS` | The accounts that may sign in as maintainer                                                                                     | Numeric account IDs, separated by commas                                                                                                                                       |
| `GITHUB_OAUTH_CLIENT_ID`     | The client ID of the OAuth App (step 3)                                                                                         | As GitHub shows it                                                                                                                                                             |
| `GITHUB_OAUTH_CLIENT_SECRET` | **Secret.** The client secret of the OAuth App (step 3)                                                                         | As GitHub shows it                                                                                                                                                             |
| `COLLECTOR_ENABLED`          | Whether the application collects data from GitHub                                                                               | `true` or `false`. Production needs `true`: with `false` the dashboard gets no data                                                                                            |
| `COLLECT_INTERVAL_MINUTES`   | Optional. The time between two collection runs                                                                                  | A whole number of minutes. Without it, 60                                                                                                                                      |
| `GITHUB_APP_ID`              | The App ID of the GitHub App (step 2)                                                                                           | A number                                                                                                                                                                       |
| `GITHUB_APP_INSTALLATION_ID` | The ID of its installation (step 2)                                                                                             | A number                                                                                                                                                                       |
| `GITHUB_APP_PRIVATE_KEY`     | **Secret.** The private key of the GitHub App (step 2)                                                                          | PEM: over several lines in quotes, as item 4 of step 6 writes it, or on one line with `\n` for each line break                                                                 |
| `AGENT_ACCOUNT_ID`           | The account that opens the pull requests of the coding agent                                                                    | A numeric account ID                                                                                                                                                           |
| `AI_REVIEWER_ACCOUNT_ID`     | The account that submits the AI reviews                                                                                         | A numeric account ID. For a GitHub App it is the ID of its bot account, not the App ID                                                                                         |
| `DEPLOY_WORKFLOW_FILE`       | The production deploy workflow, whose successful runs count as deployments                                                      | A file name in `.github/workflows/`, without a path                                                                                                                            |
| `CI_WORKFLOW_FILE`           | The CI workflow, which publishes the traceability report                                                                        | A file name in `.github/workflows/`, without a path                                                                                                                            |

These commands print the numeric ID of an account, and of the bot account of a GitHub App:

```bash
gh api users/<login> --jq .id
gh api 'users/<name of the App in its address>[bot]' --jq .id
```

Rules for the file:

- Put a value with a space, `$`, `#`, or a double quote into single quotes. Compose would otherwise replace what follows a `$`.
- A variable of the shell that runs Compose takes precedence over the file. The deploy command must not set one of these names.
- `APP_ENV`, `DATABASE_URL`, `PUBLIC_BASE_URL`, `POSTGRES_USER`, and `POSTGRES_DB` do not belong into the file. The Compose file sets them.

## 7. The deploy command and its key

A run of the deploy workflow updates the server through one command, over SSH. [ADR-0012](../docs/adr/0012-deploy-path.md) records why. The command belongs to the server and is not part of this repository.

### What the command must do

It gets the name of the stack and the digest of the image that the run has pushed (`sha256:` and 64 hexadecimal characters). It then does the following, in this order:

1. It refuses a call without a digest, and a name of a stack that it does not know.
2. It pulls the images of the stack.
3. It compares the digest of the pulled image of `app` with the digest it was given. **When they differ, it starts nothing and fails.** The tag `production` can be moved without an approval, so the tag alone must never decide what starts.
4. It starts the stack.
5. It compares the digest of the image that runs in the container with the name `<stack>` with the digest it was given.

It ends with the exit code 0 only when the server runs that digest, and with another code in every other case. The deploy step relies on it: a run that succeeds counts as a deployment.

Two other codes have a fixed meaning, because the summary of a failed run says whether the server has started anything:

- **2**: it refused the call and touched nothing.
- **4**: the pull failed or brought another image, and it started nothing.

With every other code, the summary says that the state of the server is not known.

The user who runs the command needs access to Docker and to the environment file.

### Its key

The key is used by this repository only and opens nothing but this command, for this stack.

1. Create the key pair on your own machine, without a passphrase, because the deploy job cannot enter one:

   ```bash
   ssh-keygen -t ed25519 -N '' -C '<stack> deploy' -f <key file>
   ```

2. Add the public half to the `authorized_keys` of the user who runs the deploy command, bound to the command. `restrict` turns off forwarding and the terminal:

   ```text
   restrict,command="<deploy command>" <content of the .pub file>
   ```

   SSH then starts this command whatever the caller asks for, and puts the request of the caller into `SSH_ORIGINAL_COMMAND`. The command reads the name and the digest from it as data. It accepts from this key only the name of this stack, compares the digest with its form, and never passes the text to a shell.

3. Keep the private half for step 8.

## 8. The `production` environment

The deploy job runs in the environment `production` of GitHub. The environment makes it wait for a human, and it holds the key ([ADR-0011](../docs/adr/0011-write-access-trust-boundary.md)).

1. Open "Settings", "Environments" in the repository and create `production`. If it exists already, check every rule below: GitHub creates an environment without any rule when a workflow names one that does not exist.
2. Turn on **"Required reviewers"** and add the person who approves deployments. Leave "Prevent self-review" off if the same person starts and approves a run.
3. Turn off **"Allow administrators to bypass configured protection rules"**, so that no run reaches the key without an approval.
4. Under **"Deployment branches and tags"**, choose "Selected branches and tags" and add one rule for the branch `main`.
5. Add the secret and the variables below **to the environment, not to the repository**. A workflow on any branch can read a secret of the repository.

In a private repository, some of these rules need a paid plan of GitHub ([availability](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)). Without the required reviewer the setup is not complete.

| Name                     | Kind     | Meaning                                                                    | Form                                                                                                      |
| ------------------------ | -------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `DEPLOY_SSH_KEY`         | Secret   | The private half of the key of step 7                                      | The whole file                                                                                            |
| `DEPLOY_SSH_USER`        | Variable | The user who runs the deploy command                                       | A user name of the server                                                                                 |
| `DEPLOY_SSH_HOST`        | Variable | The server, as the deploy job connects to it                               | A host name or an address                                                                                 |
| `DEPLOY_SSH_KNOWN_HOSTS` | Variable | The host key of the server. The job connects to no server with another key | A line of a `known_hosts` file: `<host> <type> <key>`. `<host>` is exactly the value of `DEPLOY_SSH_HOST` |
| `DEPLOY_STACK`           | Variable | The name of the stack                                                      | `<stack>`, the same as in step 6                                                                          |
| `PUBLIC_BASE_URL`        | Variable | The public address, where the last step of the run checks the application  | `https://` plus the value of `APP_HOST`                                                                   |

The variables are not secret: the log of a run can show them, and in a public repository everyone can read it.

The environment file has no variable `PUBLIC_BASE_URL`. The application has one of the same name, which the Compose file builds from `APP_HOST`.

Set the secret from the file, and then delete the file:

```bash
gh secret set DEPLOY_SSH_KEY --env production --repo <owner>/<repository> < <key file>
```

Set each variable with its value:

```bash
gh variable set <name> --env production --repo <owner>/<repository> --body '<value>'
```

Read the host key on the server itself, in a session that you trust. A key that `ssh-keyscan` fetches over the network could be the key of someone else. This prints the type and the key; put `<host>` in front:

```bash
cut -d ' ' -f 1,2 /etc/ssh/ssh_host_ed25519_key.pub
```

## 9. The first deployment

### How the server gets the image

The deploy job pushes the image to the GitHub Container Registry (GHCR). The package does not exist before the first push. Choose one way before the first run:

- **A public package.** The server needs no login, and everyone can pull the image. The image holds no secret: its whole configuration comes from the environment file. A public package cannot be made private again. This way fits a public repository.
- **A login on the server.** The package can stay private. Create a [personal access token (classic)](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) with the scope `read:packages` only, for an account that can read the package. Log in as the user who runs the deploy command, and enter the token when Docker asks for the password:

  ```bash
  docker login ghcr.io --username <login>
  ```

  The token reads every package that its account can read. Docker keeps it in the home directory of the user, unencrypted if no credential helper is set. When the token expires, deployments fail at the pull.

**With a public package, the first run can fail.** The documentation of GitHub is not clear about whether the first push from a workflow of a public repository creates a public or a private package. If it is private, the server cannot pull it: the run fails after the push, and the server has started nothing. Open the settings of the package, change its visibility to public, and start a new run.

### Before the first run

- [ ] The labels exist (step 1).
- [ ] The host name leads to the server (step 4).
- [ ] The access log of Traefik is on (step 5).
- [ ] The network of Traefik exists, and the folder of the stack holds `compose.yml` and the complete `.env` (steps 5 and 6).
- [ ] The deploy command knows the stack and refuses a call without a digest (step 7).
- [ ] The environment `production` has its three rules, the secret, and the five variables (step 8).
- [ ] The server has a login for GHCR, if the package stays private.
- [ ] The repository can read the package with the copy of the Node.js image ("The run" below).

### The run

The build takes the Node.js image from a copy in GHCR and not from Docker Hub, which can refuse the shared runners of GitHub ([ADR-0014](../docs/adr/0014-ci-database-image-in-ghcr.md)). The repository needs read access to the package with the copy, under "Manage Actions access" in the settings of the package. If you run the kit in a repository of your own, make your own copy with the same digest and change `BASE_IMAGE_COPIES` in the [deploy workflow](../.github/workflows/deploy.yml).

1. Open "Actions", "Deploy", "Run workflow". Choose the branch `main` and the type `planned`, and leave the incident empty.
2. Approve the run when it waits for the environment `production`. Look at its commit first: a run that waited while a newer one was deployed brings the older commit back. Reject it, unless you want that.
3. The run builds the image, pushes it with the commit SHA and with `production` as tags, and calls the deploy command. The server pulls the image and starts the stack. The application creates its tables when it starts.
4. Read the summary of the run. It shows the deployment ID, which an incident names later, and the outcome of the check of `/api/health`, which waits up to two minutes for the application to start. This check only warns: a run can be green while the application does not answer.

Never re-run a failed run: start a new one, before other work. The summary says how far the failed run came, and [ADR-0012](../docs/adr/0012-deploy-path.md#a-run-that-fails) says what that means for the server.

### After it

1. Go through "[Production checks after deployment](../specs/001-delivery-metrics/quickstart.md#production-checks-after-deployment)". The first collection run starts 30 seconds after the application.
2. Check that the rate limit works and that the access log shows it. This sends 30 requests to an endpoint that changes nothing and writes no audit record:

   ```bash
   for i in $(seq 30); do curl -s -o /dev/null -w '%{http_code}\n' https://<host name>/api/auth/session; done
   ```

   The first answers are `200` and the last ones `429`. The access log shows each `429` with the router `<stack>-limited@docker`.

## Changes later

- **A value in the environment file.** Edit the file and create the containers again, in the folder of the stack and with its name. `docker compose restart` does not read the file.

  ```bash
  docker compose up -d --pull never
  ```

  Do this only when the last run of the deploy workflow succeeded. After a failed run, the tag `production` on the server can name an image that was never approved, and this command would start it. Start a new run instead.

- **The password of the database.** Change it in the database first. The command asks for the new password. Then change `POSTGRES_PASSWORD` in the file and create the containers again.

  ```bash
  docker compose exec db psql -U metrics -d metrics -c '\password'
  ```

- **`SESSION_SECRET`.** A new value ends every session. The maintainer signs in again.
- **The deploy key.** If it leaks, replace it on the server and in the environment `production`.
- **The database volume**, `<stack>_db-data`, holds the audit records and the collection runs. The application never deletes them, which meets the 90 days that the spec asks for. `docker compose down --volumes` deletes the volume. The stack makes no backup: the collector can read the recent data from GitHub again, but not the audit records.
