FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app
# Node 26 removed Corepack. Read `packageManager` from the copied manifest so the image installs
# the same pnpm the repository names, rather than a pin written in this file going stale.
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter "@lupin/unified-web..." build


FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8 AS runtime
ARG LUPIN_VERSION=dev
ARG LUPIN_REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/Sergey-Bar/Lupin" \
  org.opencontainers.image.title="lupin-web" \
  org.opencontainers.image.version="${LUPIN_VERSION}" \
  org.opencontainers.image.revision="${LUPIN_REVISION}"
# Unprivileged nginx: the stock image runs as root and writes to
# /var/cache/nginx, /var/run and the pid file. Running as `nginx` with the
# listen port moved to 8080 means the process needs no capabilities at all.
# The pid line is matched by shape and then checked: nginx 1.27 writes `/run/nginx.pid`, the
# old literal `/var/run/nginx.pid` matched nothing, and a read-only container then failed to
# start (ledger MNT-23). `grep -q` fails the build if the rewrite ever stops matching.
RUN apk upgrade --no-cache \
  && chown -R nginx:nginx /var/cache/nginx /var/run /etc/nginx/conf.d \
  && sed -i -E 's|^pid[[:space:]]+[^;]+;|pid /tmp/nginx.pid;|' /etc/nginx/nginx.conf \
  && grep -q '^pid /tmp/nginx.pid;' /etc/nginx/nginx.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infra/nginx/web.conf /etc/nginx/conf.d/default.conf
# 8080, not 80: binding a port below 1024 is the only reason the stock image runs
# as root, and dropping to `nginx` removes the reason entirely.
EXPOSE 8080
USER nginx
# `/` is the app shell (`try_files … /index.html`), so a 200 here means nginx is up and the
# bundle is in place (ledger MNT-197). busybox `wget` ships in the alpine image.
HEALTHCHECK --interval=10s --timeout=5s --retries=12 CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
