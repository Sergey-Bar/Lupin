FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /src
# Node 26 removed Corepack. Read `packageManager` from the copied manifest so the image installs
# the same pnpm the repository names, rather than a pin written in this file going stale.
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY . .
# `<package>...` builds the package and everything it depends on, in dependency order, so the
# list cannot fall behind the code. A hand-written list did: it omitted @lupin/projects and the
# image never built. `deploy --prod` then writes the package, its built workspace dependencies and
# its production `node_modules` to /out — no Vitest, no ESLint, no TypeScript, no sources of other
# packages. `--legacy` is pnpm 11's deploy without `inject-workspace-packages`.
RUN pnpm install --frozen-lockfile \
  && pnpm --filter "@lupin/api..." build \
  && pnpm --filter "@lupin/api" --prod deploy --legacy /out


FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime
# Runtime needs Node only: remove npm's bundled dependencies (tar/glob/minimatch) and
# patch the base Alpine packages so the image scan has no fixable High finding.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ARG LUPIN_VERSION=dev
ARG LUPIN_REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/Sergey-Bar/Lupin" \
  org.opencontainers.image.title="lupin-api" \
  org.opencontainers.image.version="${LUPIN_VERSION}" \
  org.opencontainers.image.revision="${LUPIN_REVISION}"
WORKDIR /app
COPY --from=build --chown=node:node /out ./
ENV NODE_ENV=production
ENV HOST=0.0.0.0
# The artifact volume mounts here. It must be owned by `node` (uid 1000), or every artifact
# write fails at runtime — the defect `runner.Dockerfile` had already fixed for itself.
RUN mkdir -p /var/lib/lupin/artifacts \
  && chown -R node:node /var/lib/lupin
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --retries=12 CMD node -e "fetch('http://127.0.0.1:3000/api/v1/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# `dist/index.js` imports `./instrument.js` as its first statement, which preloads the Sentry
# SDK and reads `.env` before the module graph evaluates — so no `--import` flag is needed, and
# dev (`tsx src/index.ts`) and prod run the same entrypoint. `--require` would not work here:
# Node runs it on the loader thread, where the SDK never reaches the application.
CMD ["node", "dist/index.js"]
