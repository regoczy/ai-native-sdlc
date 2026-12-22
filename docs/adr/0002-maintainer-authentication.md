# ADR-0002: The maintainer signs in with a GitHub OAuth App without scopes, and nobody gets access without an audit record

- Status: Accepted
- Date: 2026-12-21

## Context

The dashboard is public and read-only ([spec 001](../../specs/001-delivery-metrics/spec.md), FR-027). A few actions are not: a manual refresh, and reading the lists of collection runs and audit records. Only an authenticated maintainer may use them (FR-024), and every administrative action and every refused attempt is recorded (FR-025). No credential reaches the browser, a log, or an error message (FR-023).

There is one maintainer, who already has a GitHub account. The application should therefore hold no passwords and no user accounts of its own, and a mistake in the sign-in should not give access to the repository.

The database that stores the audit records can fail. The application then has to choose between serving a request without a record and refusing it.

The sign-in was decided in [research.md R1](../../specs/001-delivery-metrics/research.md#r1-maintainer-authentication). The maintainer decided the rule for an audit record that cannot be stored on 2026-12-21; the specification and [dashboard-api.md](../../specs/001-delivery-metrics/contracts/dashboard-api.md#audit-records-that-cannot-be-stored) state it. This ADR records both, with the details of the implementation.

## Decision

### Sign-in

The maintainer signs in through a GitHub OAuth App that is separate from the GitHub App of the collector. `OAuthService` (`apps/api/src/auth/oauth.service.ts`) does the sign-in with two requests to GitHub.

1. **No scopes.** The authorization URL asks for no scope, so the token of the sign-in can read public profile data only.
2. **State.** `GET /api/auth/login` creates 256 random bits, sends them to GitHub as `state`, and stores them in the cookie `__Host-oauth-state` for 10 minutes. The callback accepts only a request whose `state` equals the cookie, so nobody can finish in the browser of the maintainer a sign-in that was started somewhere else. The callback clears the cookie on every outcome. The cookie is `HttpOnly`, `Secure`, and `SameSite=Lax`: with `Strict`, the browser would not send it when GitHub sends the user back.
3. **Code exchange.** The server exchanges the code for an access token and reads the user with `GET /user`. Both requests share a time limit of 10 seconds and do not follow a redirect. They use a `fetch` function that tests replace, so no test uses the network.
4. **Allowlist.** The numeric `id` of the user is compared with `MAINTAINER_GITHUB_USER_IDS`. A login name can be renamed and later taken over by someone else; the ID never changes.
5. **Token discarded.** The access token is used for that one request. It is not stored, logged, or sent to the browser.
6. **Session.** A maintainer gets a signed token (JWT, HS256) in the cookie `__Host-session`. It is valid for 30 minutes and is not renewed.
7. **Audit record.** Every request to the callback writes one `auth.login` record. Its detail is a fixed text of the code, never a value of the request or of an answer of GitHub:

   | Outcome | Actor | Detail |
   |---|---|---|
   | On the allowlist | `maintainer:<id>`, `allowed` | none |
   | Not on the allowlist | `github:<id>`, `refused` | `not_on_allowlist` |
   | `state` missing or different | `anonymous`, `refused` | `invalid_state` |
   | No code, for example because the user cancelled at GitHub | `anonymous`, `refused` | `missing_code` |
   | The code exchange fails | `anonymous`, `refused` | `code_exchange_failed` |
   | `GET /user` fails or returns no valid ID | `anonymous`, `refused` | `user_request_failed` |

The browser always goes to `/admin` or to `/admin?error=access_denied`, never to a target from the request. The redirect of a refused sign-in does not tell the reason.

### An audit record that cannot be stored

**Nobody gets access without an audit record.** An action of a maintainer who already has access keeps its effect, and the answer reports the error:

| Request | Answer | Effect |
|---|---|---|
| Sign-in | Redirect to `/admin?error=access_denied` | No session is set. The record is written before the cookie, and the error is logged, because the redirect does not show it. |
| A request that the guard refuses with `401` or `403` | `500` | The request stays refused. |
| Sign-out | `500` | The session cookie is cleared all the same. |
| Manual refresh | `500` | A run that was started goes on. |

The reasons:

- **A sign-in gives access**, so it is the point where a missing record matters most. Refusing it costs the maintainer a second attempt.
- **A refused request changes nothing.** The `500` makes the missing record visible to the client and in the log, where a `401` would hide it.
- **A sign-out that is refused would keep a session open** that the maintainer wants to end. That is worse than a sign-out without a record.
- **The record of a manual refresh holds the ID of the run**, so the run starts first. The run is still visible in `collection_run` with the trigger `manual`. Stopping it would discard good data to hide a failed write to another table.

The sign-in is implemented with this ADR (task T096), the guard and the sign-out in T097, and the manual refresh in T098.

## Alternatives considered

- **A static admin token in a header.** It gives no identity for the audit record, and it is a long-lived secret to protect.
- **User authorization through the GitHub App of the collector.** It mixes the read access to the repository with the sign-in, and the two could not be rotated independently.
- **Passport or an authentication service.** More parts than two HTTP requests justify (constitution, Principle VIII).
- **Sessions stored on the server.** They could be revoked, but they need a table and a cleanup for a session of 30 minutes.
- **Serve the request and only log that the record is missing.** Someone could then have access that no audit record shows (constitution, Principle VI).
- **Refuse every administrative request while a record cannot be stored, the sign-out included.** The rule is simpler, but the maintainer could not end a session.

## Consequences

- A leaked token of the sign-in gives no access to any repository.
- Nobody can sign in while the database or GitHub is not available. The public dashboard does not need the sign-in.
- A session cannot be revoked one by one. It ends after 30 minutes at the latest, or when `SESSION_SECRET` is replaced, which ends every session. A user who is removed from the allowlist keeps a running session until it expires.
- The discarded access token stays valid at GitHub until GitHub or the user revokes it. Without a scope it reads only what is public.
- The callback URL of the OAuth App is `<origin of PUBLIC_BASE_URL>/api/auth/callback`.
- Two sign-ins that are started in one browser share one `state` cookie, so only the later one can finish.
- An anonymous client can create `auth.login` records by calling the callback, and each such call that carries a `code` and passes the `state` check makes the server send one token request to GitHub with the client ID and the client secret. The `state` check cannot prevent this, because any client can get a `state` from the sign-in. The rate limit of the proxy bounds how many of both ([research.md R20](../../specs/001-delivery-metrics/research.md#r20-deployment-of-the-application)).
