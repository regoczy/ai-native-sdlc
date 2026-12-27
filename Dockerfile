# The production image of the dashboard: the NestJS application, which also
# serves the build of the Angular page (research.md R20 of spec 001).
#
#   docker build -t delivery-metrics .
#
# The build takes no build argument and no secret. The container gets its
# whole configuration from its environment; the image sets no default for it.

# The version is the one of .node-version, which the build checks below. Docker
# pulls the digest and ignores the tag, so a tag that moves cannot change the
# image; the tag tells a reader the version (as in ADR-0014).
FROM node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS base

# ---- The workspace with pnpm and the files that decide the dependencies
FROM base AS workspace
WORKDIR /workspace
COPY .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Corepack is not shipped with Node.js 26: install the pnpm version pinned in
# packageManager, as the workflows do.
RUN test "$(node --version)" = "v$(cat .node-version)" \
      || { echo "The base image and .node-version name different versions of Node.js" >&2; exit 1; } \
    && npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"

# ---- The packages that the running application needs
FROM workspace AS runtime-packages
# The Angular packages are dependencies of the workspace, but the build of the
# page already contains their code, and nothing in the image loads them. A
# package can hold an environment file of its authors: the image has none.
RUN pnpm install --frozen-lockfile --prod \
    && rm -rf node_modules/@angular node_modules/.pnpm/@angular+* \
    && find node_modules \( -name '.env*' -o -name '*.env' \) -type f -delete

# ---- The builds of the page and of the API
FROM workspace AS build
ENV NX_DAEMON=false NG_CLI_ANALYTICS=false
RUN pnpm install --frozen-lockfile
COPY . .
# No network: a build that downloads something would not be reproducible.
RUN --network=none pnpm nx run-many -t build -p api web
# The source maps hold the source, and migrate.cjs is a command for
# development: the application applies the migrations when it starts.
RUN rm apps/api/dist/*.map apps/api/dist/migrate.cjs

# ---- The image
FROM base
ENV NODE_ENV=production
WORKDIR /app
# The files belong to root, so the application cannot change its own code.
# The API finds the page from the place of its bundle, so both keep their
# places in the workspace.
COPY --from=runtime-packages /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
COPY --from=build /workspace/apps/web/dist ./apps/web/dist
USER node
EXPOSE 3000
# The exec form: node is the main process and gets the SIGTERM of `docker stop`.
CMD ["node", "apps/api/dist/main.cjs"]
