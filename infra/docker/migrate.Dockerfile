FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /src
# Node 26 removed Corepack; install the pnpm named in the copied manifest instead.
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY . .
# The migration runner and the SQL it applies: `deploy --prod` keeps `packages/db/drizzle`
# beside `dist/`, which is where `migrationsFolderFor` looks (`../drizzle` from `dist/`).
RUN pnpm install --frozen-lockfile \
  && pnpm --filter "@lupin/db..." build \
  && pnpm --filter "@lupin/db" --prod deploy --legacy /out


# One migration image for both stacks. `db-migrate.Dockerfile` was this file with
# `NODE_ENV=production` added, so the dev and production stacks applied migrations from two
# images that could drift; `NODE_ENV` changes nothing the runner reads.
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ARG LUPIN_VERSION=dev
ARG LUPIN_REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/Sergey-Bar/Lupin" \
  org.opencontainers.image.title="lupin-migrate" \
  org.opencontainers.image.version="${LUPIN_VERSION}" \
  org.opencontainers.image.revision="${LUPIN_REVISION}"
WORKDIR /app
COPY --from=build --chown=node:node /out ./
ENV NODE_ENV=production
USER node
ENTRYPOINT ["node", "dist/migrate.js"]
