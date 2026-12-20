#!/bin/sh
# Lupin — start, stop and update a local install.
#
#   ./start.sh                     start (first run creates .env with random secrets)
#   ./start.sh --profile NAME      start, recording the deployment profile in .env
#   ./start.sh --remote cloudflare start, and reach it from anywhere through Cloudflare Tunnel
#   ./start.sh stop                stop the containers; data is kept
#   ./start.sh status              show the containers
#   ./start.sh logs                follow the logs
#   ./start.sh update [--version X]  move to the latest (or a given) release; data is kept
#   ./start.sh uninstall [--purge] remove the containers; --purge also deletes all data
#   ./start.sh backup [--keep N]   write the database, artifacts and secrets to backups/;
#                                  --keep N then removes all but the newest N backups
#   ./start.sh restore FOLDER      check a backup, then replace this install's data with it
#   ./start.sh doctor              check this machine and this install, and name each fix
#
# Settings, read from the environment or from .env:
#   LUPIN_PROFILE   solo (default: this machine, no login), startup, team or enterprise
#   LUPIN_PORT      the port to open (default 8080)
#   LUPIN_BIND      the address to listen on (default 127.0.0.1, this machine only)
#   LUPIN_LAN_MODE  1 to serve other machines on your network, with sign-in required
set -eu

cd "$(dirname "$0")"

DOCKER="${LUPIN_DOCKER:-docker}"
PROJECT="${LUPIN_PROJECT:-lupin}"
RELEASES_URL="${LUPIN_RELEASES_URL:-https://api.github.com/repos/Sergey-Bar/Lupin/releases/latest}"
READY_TIMEOUT="${LUPIN_READY_TIMEOUT:-180}"

say() { printf '%s\n' "$*"; }
fail() { printf 'lupin: %s\n' "$*" >&2; exit 1; }

usage() {
  say "Usage: ./start.sh [--profile solo|startup|team|enterprise] [--remote cloudflare] [--with-runner [--repo PATH]] | stop|status|logs|update [--version X]|uninstall [--purge]|lan-cert|backup [--keep N]|restore FOLDER|doctor"
}

# Docker, running, with Compose v2 — each missing piece named, with what to do about it.
require_docker() {
  command -v "$DOCKER" >/dev/null 2>&1 \
    || fail "Docker is not installed. Install Docker Desktop (or Docker Engine) from https://docs.docker.com/get-docker/ and run this again."
  "$DOCKER" info >/dev/null 2>&1 \
    || fail "Docker is not running. Start Docker Desktop (or the Docker service) and run this again."
  "$DOCKER" compose version >/dev/null 2>&1 \
    || fail "Docker Compose v2 is required ('docker compose'). Update Docker Desktop, or install the compose plugin."
}

# 48 hex characters: over the 32-character floor every secret has.
secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  else
    od -An -N24 -tx1 /dev/urandom | tr -d ' \n'
  fi
}

access_key() {
  printf 'AK%s' "$(secret | cut -c1-18 | tr 'a-f' 'A-F')"
}

# Written once. A second run never overwrites it: the secrets sign sessions and encrypt
# the vault, so new values would lock the install out of its own data.
ensure_env() {
  [ -f .env ] && return 0
  umask 077
  {
    say "# Created by start.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ). Keep it: the secrets below"
    say "# sign sessions and encrypt stored credentials."
    say "POSTGRES_PASSWORD=$(secret)"
    say "COOKIE_SECRET=$(secret)"
    say "VAULT_SECRET=$(secret)"
    say "LUPIN_API_KEY=$(secret)"
    say "LUPIN_INSTALLATION_KEY=$(secret)"
    say "REPORTER_SECRET=$(secret)"
    say "RUNNER_REGISTRATION_SECRET=$(secret)"
    say "OBJECT_STORE_BUCKET=lupin-artifacts"
    say "OBJECT_STORE_REGION=us-east-1"
    say "OBJECT_STORE_ACCESS_KEY_ID=$(access_key)"
    say "OBJECT_STORE_SECRET_ACCESS_KEY=$(secret)"
  } > .env
  say "Created .env with new random secrets."
}

# Replace one key in .env, or append it. Rewritten rather than edited in place because
# `sed -i` differs between macOS and GNU, and .env is the install's only copy of its secrets.
set_env() {
  key="$1"
  value="$2"
  [ -f .env ] || : > .env
  awk -v k="$key" -v v="$value" '
    BEGIN { done = 0 }
    $0 ~ "^" k "=" { print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }
  ' .env > .env.next && mv .env.next .env
}

# The local runner: a folder on this machine, mounted at /repos in the runner container,
# and the map from the path the API stores to the path the runner sees.
set_local_runner() {
  repo="${1:-$PWD}"
  [ -d "$repo" ] || fail "The --repo folder does not exist: $repo"
  repo="$(cd "$repo" && pwd)"
  base="$(basename "$repo")"
  # A path with a quote is not a path this map can carry, and would be a broken JSON file.
  case "$repo" in
    *\"*|*\\*) fail "The --repo path contains a quote or a trailing backslash, which RUNNER_REPO_MAP cannot carry. Move the repository to a plain path and try again." ;;
  esac
  set_env LUPIN_REPO_PATH "$repo"
  set_env RUNNER_REPO_ROOT "/repos"
  set_env RUNNER_REPO_MAP "{\"$repo\":\"/repos/$base\"}"
  say "Local runner: $repo is mounted at /repos/$base for the runner."
}

# A value from the environment first, then .env, then the default.
setting() {
  name="$1"
  default="$2"
  value="$(printenv "$name" 2>/dev/null || true)"
  if [ -z "$value" ] && [ -f .env ]; then
    value="$(sed -n "s/^$name=//p" .env | tail -n 1)"
  fi
  printf '%s' "${value:-$default}"
}

compose() {
  # The tunnel's profile, when this install is remote, so start, status and logs include it.
  if [ "$(setting LUPIN_REMOTE '')" = cloudflare ]; then
    "$DOCKER" compose -p "$PROJECT" --env-file .env -f compose.yml --profile cloudflare "$@"
  else
    "$DOCKER" compose -p "$PROJECT" --env-file .env -f compose.yml "$@"
  fi
}

# The tunnel's profile always, for stop and uninstall: a tunnel an earlier --remote cloudflare
# started has `restart: unless-stopped`, so it outlives the setting until a command names it.
compose_all() {
  "$DOCKER" compose -p "$PROJECT" --env-file .env -f compose.yml --profile cloudflare "$@"
}

# Sets NAME=VALUE in .env, replacing the line that is there. Written without sed so a value
# carrying `/`, `&` or `=` — a tunnel token does — is kept exactly. The new file is owner-only,
# as the first write made .env: it holds every secret, and the tunnel token.
set_env_value() {
  rm -f .env.tmp
  (
    umask 077
    grep -v "^$1=" .env > .env.tmp || true
    printf '%s=%s\n' "$1" "$2" >> .env.tmp
  )
  mv .env.tmp .env
}

# `--remote cloudflare`: the three values a tunnel needs, from the environment or .env, kept
# in .env so the next plain start still has them. The token is never printed.
set_remote() {
  [ "$1" = cloudflare ] || fail "--remote takes one value: cloudflare."
  missing=""
  for name in TUNNEL_TOKEN CF_ACCESS_TEAM_DOMAIN CF_ACCESS_AUD; do
    [ -n "$(setting "$name" '')" ] || missing="$missing $name"
  done
  [ -z "$missing" ] || fail "--remote cloudflare needs${missing}. Create a tunnel and an Access application in the Cloudflare Zero Trust dashboard, then set them (see the remote access guide)."
  for name in TUNNEL_TOKEN CF_ACCESS_TEAM_DOMAIN CF_ACCESS_AUD; do
    value="$(setting "$name" '')"
    grep -q "^$name=" .env && [ "$(sed -n "s/^$name=//p" .env | tail -n 1)" = "$value" ] \
      || set_env_value "$name" "$value"
  done
  set_env_value LUPIN_REMOTE cloudflare
}

http_ok() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -o /dev/null "$1" 2>/dev/null
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O /dev/null "$1" 2>/dev/null
  else
    return 2
  fi
}

wait_ready() {
  url="$1/api/v1/ready"
  say "Waiting for Lupin to be ready (up to ${READY_TIMEOUT}s)..."
  elapsed=0
  while [ "$elapsed" -lt "$READY_TIMEOUT" ]; do
    if http_ok "$url"; then return 0; fi
    [ $? -eq 2 ] && { say "Neither curl nor wget is installed, so readiness cannot be checked."; return 0; }
    sleep 2
    elapsed=$((elapsed + 2))
  done
  fail "Lupin did not become ready in ${READY_TIMEOUT}s. Run './start.sh logs' to see why."
}

open_browser() {
  [ "${LUPIN_NO_BROWSER:-}" = "1" ] && return 0
  if command -v open >/dev/null 2>&1; then open "$1" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$1" >/dev/null 2>&1 || true
  fi
}

is_loopback() {
  case "$1" in
    127.*|localhost|::1|'[::1]') return 0 ;;
    *) return 1 ;;
  esac
}

lan_mode() {
  case "$(setting LUPIN_LAN_MODE '')" in
    1|true|yes) return 0 ;;
    *) return 1 ;;
  esac
}

# The deployment profile (ADR-014): solo, startup, team or enterprise. Empty is unset, which
# the API reads as solo, or as startup when LAN mode is on.
profile() {
  setting LUPIN_PROFILE ''
}

check_profile_name() {
  case "$1" in
    ''|solo|startup|team|enterprise) return 0 ;;
    *) fail "LUPIN_PROFILE=$1 is not a profile. Use solo, startup, team or enterprise." ;;
  esac
}

# What to do next, per profile. Printed after a start so the first run ends with an action.
next_step() {
  case "$1" in
    startup) say "Next step: sign in with the key below, then pair devices or issue access tokens on the Access page." ;;
    team|enterprise) say "Next step: sign in with the key below, then open Map > Deployment to see what this profile turns on." ;;
    *) say "Next step: open a project, or send test results from CI with the lupin CLI." ;;
  esac
}

# Writes LUPIN_PROFILE into .env, replacing the line that is there. Nothing else in .env
# is touched: the secrets in it sign sessions and encrypt the vault.
set_profile() {
  check_profile_name "$1"
  [ -n "$1" ] || fail "--profile needs a value: solo, startup, team or enterprise."
  set_env_value LUPIN_PROFILE "$1"
}

# A reachable install with no login is refused, not warned about. The API refuses the same
# bind at startup (apps/api/src/startup-policy.ts); saying it here means the operator reads
# it at the prompt, before anything is downloaded.
check_exposure() {
  bind="$(setting LUPIN_BIND 127.0.0.1)"
  chosen="$(profile)"
  check_profile_name "$chosen"
  if [ "$chosen" = solo ] && lan_mode; then
    fail "LUPIN_PROFILE=solo keeps Lupin on this machine, and LUPIN_LAN_MODE is on. Set LUPIN_PROFILE=startup to serve other people with sign-in."
  fi
  is_loopback "$bind" && return 0
  if [ "$chosen" = solo ]; then
    fail "LUPIN_PROFILE=solo keeps Lupin on this machine, and LUPIN_BIND=$bind would make it reachable. Set LUPIN_PROFILE=startup to serve other people with sign-in, or unset LUPIN_BIND."
  fi
  if ! lan_mode && [ -z "$chosen" ]; then
    fail "LUPIN_BIND=$bind would make Lupin reachable from other machines with no login. Set LUPIN_LAN_MODE=1 (or LUPIN_PROFILE=startup) to serve your network with sign-in and device pairing, or unset LUPIN_BIND to keep it on this machine."
  fi
  port="$(setting LUPIN_PORT 8080)"
  say ""
  if lan_mode; then
    say "LAN mode: other machines on your network can reach Lupin on port $port, after signing in."
  else
    say "Profile $chosen: other machines can reach Lupin on port $port, after signing in."
  fi
  say "If they cannot connect, allow the port through this machine's firewall (not done for you):"
  say "  ufw:       sudo ufw allow $port/tcp"
  say "  firewalld: sudo firewall-cmd --add-port=$port/tcp --permanent && sudo firewall-cmd --reload"
  say "  macOS:     System Settings > Network > Firewall > allow incoming connections for Docker"
  say ""
}

# PostgreSQL 18 changed the data directory to the mount parent. A running PostgreSQL 16
# container still mounts /var/lib/postgresql/data; dump it before the new stack replaces it,
# restore into the new 18 volume and leave the old volume untouched for rollback.
upgrade_postgres() {
  legacy="$(compose ps -q postgres 2>/dev/null | head -n 1 || true)"
  [ -n "$legacy" ] || return 0
  mounts="$("$DOCKER" inspect --format '{{range .Mounts}}{{.Destination}} {{end}}' "$legacy" 2>/dev/null || true)"
  case "$mounts" in
    *"/var/lib/postgresql/data"*) ;;
    *) return 0 ;;
  esac
  say "Upgrading PostgreSQL 16 data to 18 (the old volume is kept for rollback)..."
  mkdir -p backups
  dump="backups/.postgres-upgrade.dump"
  compose stop api worker runner web edge migrate >/dev/null 2>&1 || true
  compose exec -T postgres pg_dump -U lupin -d lupin -Fc -f /tmp/lupin-upgrade.dump
  compose cp postgres:/tmp/lupin-upgrade.dump "$dump"
  compose exec -T postgres rm -f /tmp/lupin-upgrade.dump >/dev/null 2>&1 || true
  compose stop postgres >/dev/null 2>&1 || true
  compose up -d postgres
  tries=0
  while ! compose exec -T postgres pg_isready -U lupin -d lupin >/dev/null 2>&1; do
    tries=$((tries + 1))
    if [ "$tries" -ge 30 ]; then
      fail "The new PostgreSQL 18 database did not become ready; the old PostgreSQL 16 volume is untouched."
    fi
    sleep 2
  done
  compose cp "$dump" postgres:/tmp/lupin-upgrade.dump
  compose exec -T postgres pg_restore -U lupin -d lupin --no-owner --exit-on-error /tmp/lupin-upgrade.dump
  compose exec -T postgres rm -f /tmp/lupin-upgrade.dump >/dev/null 2>&1 || true
  rm -f "$dump"
  say "PostgreSQL 18 is ready with the PostgreSQL 16 data. The old volume is kept for rollback."
}

start() {
  require_docker
  ensure_env
  while [ $# -gt 0 ]; do
    case "$1" in
      --profile) set_profile "${2:-}"; shift 2 || shift ;;
      --profile=*) set_profile "${1#--profile=}"; shift ;;
      --remote) remote_wanted="${2:-}"; shift 2 || shift ;;
      --remote=*) remote_wanted="${1#--remote=}"; shift ;;
      --with-runner) with_runner=1; shift ;;
      --repo) set_local_runner "${2:-}"; shift 2 || shift ;;
      --repo=*) set_local_runner "${1#--repo=}"; shift ;;
      *) usage; exit 2 ;;
    esac
  done
  # `--with-runner` with no folder is this folder: `cd` into the repository and run it.
  if [ "${with_runner:-0}" = 1 ] && [ -z "$(setting LUPIN_REPO_PATH '')" ]; then
    set_local_runner "$PWD"
  fi
  # After the profile, so `--profile solo --remote cloudflare` is refused by name below.
  if [ -n "${remote_wanted:-}" ]; then
    [ "$(profile)" = solo ] && fail "LUPIN_PROFILE=solo keeps Lupin on this machine, and --remote cloudflare publishes it through a tunnel. Use --profile startup (or larger)."
    set_remote "$remote_wanted"
  fi
  check_exposure
  # Remote access turned off: the tunnel an earlier start left running is removed, or it would
  # go on publishing the install. Nothing to remove is the usual case, so it is quiet.
  if [ "$(setting LUPIN_REMOTE '')" != cloudflare ]; then
    compose_all rm --stop --force cloudflared >/dev/null 2>&1 || true
  fi
  upgrade_postgres
  port="$(setting LUPIN_PORT 8080)"
  base="http://localhost:$port"
  say "Downloading the Lupin images (the first run takes a few minutes)..."
  # Images already here keep working offline; a tag that is missing still fails in 'up'.
  compose pull --ignore-pull-failures
  compose up -d
  wait_ready "http://127.0.0.1:$port"
  chosen="$(profile)"
  say ""
  say "Lupin is running at $base"
  say "Profile: ${chosen:-solo}"
  if [ "$(setting LUPIN_REMOTE '')" = cloudflare ]; then
    say "Remote: through Cloudflare Tunnel, at the public hostname you gave the tunnel. Cloudflare Access decides who reaches it."
  fi
  say "Sign in with this key: $(setting LUPIN_INSTALLATION_KEY '')"
  say "(it is also in .env as LUPIN_INSTALLATION_KEY)"
  if [ -n "$(setting LUPIN_REPO_PATH '')" ]; then
    say "Local runner: $(setting LUPIN_REPO_PATH '') is mounted at /repos for the runner."
    say "Register that same folder in Setup; the runner maps its path for you."
  fi
  next_step "$chosen"
  open_browser "$base"
}

latest_version() {
  if command -v curl >/dev/null 2>&1; then body="$(curl -fsSL "$RELEASES_URL")"
  elif command -v wget >/dev/null 2>&1; then body="$(wget -q -O - "$RELEASES_URL")"
  else fail "curl or wget is needed to find the latest release. Use: ./start.sh update --version X"
  fi
  printf '%s' "$body" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"v\{0,1\}\([^"]*\)".*/\1/p' | head -n 1
}

set_version() {
  set_env_value LUPIN_VERSION "$1"
}

update() {
  version=""
  if [ "${1:-}" = "--version" ]; then version="${2:-}"; fi
  [ -n "$version" ] || version="$(latest_version)"
  [ -n "$version" ] || fail "Could not read the latest release version. Use: ./start.sh update --version X"
  require_docker
  ensure_env
  set_version "$version"
  say "Updating to Lupin $version. Your data is kept; migrations run on start."
  start
}

# Every name and address this machine answers to on the network, comma-separated, for the
# certificate's subjectAltName. LUPIN_TLS_NAMES adds more (a DNS name your router hands
# out, a second interface).
lan_names() {
  host="$(hostname 2>/dev/null || printf 'lupin')"
  ips="$( { hostname -I 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || true; } | tr ' \n' ',,')"
  printf '%s' "lupin.local,$host,$host.local,localhost,127.0.0.1,$ips,$(setting LUPIN_TLS_NAMES '')" \
    | tr -s ',' | sed 's/^,//; s/,$//'
}

lan_cert() {
  require_docker
  ensure_env
  mkdir -p certs
  names="$(lan_names)"
  say "Issuing a LAN certificate for: $names"
  compose run --rm --no-deps --user 0 --entrypoint lupin-lan-cert edge "$names"
  say ""
  say "Done. Trust certs/ca.crt once on each device that opens Lupin, then restart:"
  say "  ./start.sh stop && ./start.sh"
  say "How to trust it on Windows, macOS, Linux, iPhone and Android: docs on LAN mode."
}

# A file's sha256, lowercase hex. sha256sum on Linux and Git for Windows, shasum on macOS.
# Read from stdin: given a name with a backslash in it, sha256sum escapes the name and
# prefixes the digest with one.
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum < "$1" | cut -d' ' -f1
  else shasum -a 256 < "$1" | cut -d' ' -f1
  fi
}

# A string's sha256. Used for the vault key, so a backup can say which key it needs
# without holding the key in its manifest.
sha256_text() {
  if command -v sha256sum >/dev/null 2>&1; then printf '%s' "$1" | sha256sum | cut -d' ' -f1
  else printf '%s' "$1" | shasum -a 256 | cut -d' ' -f1
  fi
}

# How many migrations the database has applied: the schema a backup was taken at.
migration_count() {
  compose exec -T postgres psql -U lupin -d lupin -tAc \
    'SELECT count(*) FROM drizzle.__drizzle_migrations' 2>/dev/null | tr -d '[:space:]'
}

# Whether dotted version $1 is newer than $2. A pre-release suffix is ignored.
version_newer() {
  awk -v a="${1%%-*}" -v b="${2%%-*}" 'BEGIN {
    n = split(a, x, "."); m = split(b, y, "."); k = n > m ? n : m
    for (i = 1; i <= k; i++) { if (x[i] + 0 > y[i] + 0) exit 0; if (x[i] + 0 < y[i] + 0) exit 1 }
    exit 1
  }'
}

manifest_value() {
  sed -n "s/^$2=//p" "$1/manifest.env" | tail -n 1
}

# The release this install runs: LUPIN_VERSION once `update` has written it, otherwise the
# tag compose.yml pins by default. An install never updated has no LUPIN_VERSION at all, and
# reading only that left its backups with no release and its restores with no release check.
installed_version() {
  pinned="$(sed -n 's/.*lupin-api:\${LUPIN_VERSION:-\([^}]*\)}.*/\1/p' compose.yml 2>/dev/null | head -n 1)"
  setting LUPIN_VERSION "$pinned"
}

# SQL against the maintenance database, for what cannot run inside the database it changes:
# creating, dropping and renaming databases. PostgreSQL refuses those while anyone else is
# connected, so other sessions on the three a restore touches are ended first. Stops at the
# first error.
admin_sql() {
  compose exec -T postgres psql -U lupin -d postgres -v ON_ERROR_STOP=1 -tAq \
    -c 'SET client_min_messages = warning' \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('lupin', 'lupin_restore', 'lupin_previous') AND pid <> pg_backend_pid()" \
    "$@" >/dev/null
}

# The backup's database, loaded into lupin_restore: a new database beside this install's,
# so no table a newer release added here can block it. One transaction, so a load that fails
# part-way leaves it empty.
load_database() {
  admin_sql -c 'DROP DATABASE IF EXISTS lupin_restore' -c 'CREATE DATABASE lupin_restore' \
    && compose cp "$1/database.dump" postgres:/tmp/lupin-restore.dump \
    && compose exec -T postgres pg_restore -U lupin -d lupin_restore --no-owner \
      --single-transaction /tmp/lupin-restore.dump
}

# A restore that stopped before the swap. This install's own database was never touched, so
# the copy is dropped and Lupin starts again on its own data rather than staying down.
restore_failed() {
  compose exec -T postgres rm -f /tmp/lupin-restore.dump >/dev/null 2>&1 || true
  admin_sql -c 'DROP DATABASE IF EXISTS lupin_restore' 2>/dev/null || true
  compose up -d || fail "$1 Nothing was replaced, but Lupin could not be started again: run ./start.sh."
  fail "$1 Nothing was replaced: Lupin is started again on its own data. The output above says why."
}

# The database, the stored artifacts and .env, each with a digest, into backups/. The
# database is dumped consistently by pg_dump; artifact bytes are written once and never
# changed, so a copy taken while the install runs is whole for every finished upload.
backup() {
  keep=''
  keep_given=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --keep) keep_given=1; keep="${2:-}"; shift; [ $# -gt 0 ] && shift ;;
      --keep=*) keep_given=1; keep="${1#--keep=}"; shift ;;
      *) fail "Unknown backup option '$1'. Use ./start.sh backup [--keep N]." ;;
    esac
  done
  if [ "$keep_given" = 1 ]; then
    case "$keep" in
      ''|*[!0-9]*|0*) fail "--keep needs a whole number of backups to keep, 1 or more, like --keep 7." ;;
    esac
  fi
  [ -f .env ] || fail "There is nothing to back up yet: no .env here. Run ./start.sh first."
  require_docker
  count="$(migration_count)"
  case "$count" in
    ''|*[!0-9]*) fail "Could not read the database's migrations. Is Lupin running? (./start.sh status)" ;;
  esac
  umask 077
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  folder="backups/lupin-$stamp"
  [ ! -e "$folder" ] || fail "$folder already exists. Run the backup again in a second."
  # Written under a hidden name and renamed once the manifest is in it, so a backup that fails
  # part-way never leaves a folder that --keep counts. A failed one is removed: it holds a
  # copy of the database.
  work="backups/.lupin-$stamp.partial"
  rm -rf -- "$work"
  mkdir -p "$work"
  trap 'rm -rf -- "$work"' EXIT
  say "Backing up the database..."
  compose exec -T postgres pg_dump -U lupin -d lupin -Fc -f /tmp/lupin-backup.dump
  compose cp postgres:/tmp/lupin-backup.dump "$work/database.dump"
  compose exec -T postgres rm -f /tmp/lupin-backup.dump
  say "Backing up stored artifacts..."
  compose exec -T objectstore tar -C /data -cf /tmp/lupin-objects.tar .
  compose cp objectstore:/tmp/lupin-objects.tar "$work/objects.tar"
  compose exec -T objectstore rm -f /tmp/lupin-objects.tar
  cp .env "$work/env"
  for part in database.dump objects.tar env; do
    printf '%s  %s\n' "$(sha256_of "$work/$part")" "$part"
  done > "$work/SHA256SUMS"
  {
    say "format=1"
    say "created=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    say "version=$(installed_version)"
    say "migrations=$count"
    say "vault=$(sha256_text "$(setting VAULT_SECRET '')")"
  } > "$work/manifest.env"
  mv "$work" "$folder"
  trap - EXIT
  say "Backup written to $folder"
  say "It holds your secrets (the env file): store it like a password, and off this machine."
  [ -n "$keep" ] && prune_backups "$keep"
  return 0
}

# Removes the oldest backups beyond the newest N. Only folders named the way backup names
# them are counted or removed, never a hidden .partial one; anything else in backups/ is left
# alone.
prune_backups() {
  # The names sort by time, so the newest are last.
  old="$(find backups -mindepth 1 -maxdepth 1 -type d -name 'lupin-[0-9]*T[0-9]*Z' 2>/dev/null \
    | sort | awk -v keep="$1" '{ names[NR] = $0 } END { for (i = 1; i <= NR - keep; i++) print names[i] }')"
  removed=0
  for stale in $old; do
    rm -rf -- "$stale"
    removed=$((removed + 1))
  done
  [ "$removed" -gt 0 ] && say "Removed $removed older backup(s), keeping the newest $1."
  return 0
}

# Checks everything before it changes anything: every digest, the vault key, the release
# and the schema. Then the install stops, the backup's database is loaded beside this one and
# swapped in, the objects are replaced, and it starts again. An older backup is fine: the
# newer release's migrations run forward on start.
restore() {
  folder="${1:-}"
  { [ -n "$folder" ] && [ -f "$folder/manifest.env" ] && [ -f "$folder/SHA256SUMS" ]; } \
    || fail "There is no backup at '$folder'. Pass the folder './start.sh backup' wrote, like backups/lupin-20261027T120000Z."
  [ -f .env ] || fail "Restore into an install: copy $folder/env to .env before its first start, start it (./start.sh), then run this again."
  [ "$(manifest_value "$folder" format)" = 1 ] \
    || fail "$folder was written by a newer start script. Update first: ./start.sh update"
  for part in database.dump objects.tar env; do
    expected="$(sed -n "s/^\([0-9a-f]*\)  $part\$/\1/p" "$folder/SHA256SUMS")"
    [ -f "$folder/$part" ] || fail "$folder/$part is missing. Nothing was restored."
    [ -n "$expected" ] && [ "$(sha256_of "$folder/$part")" = "$expected" ] \
      || fail "$folder/$part does not match its digest in SHA256SUMS: the backup is damaged. Nothing was restored."
  done
  # Only the vault key: this install's database keeps the POSTGRES_PASSWORD it was first started
  # with and the dump carries no roles, so the backup's whole env over .env locks it out.
  [ "$(manifest_value "$folder" vault)" = "$(sha256_text "$(setting VAULT_SECRET '')")" ] \
    || fail "This backup was made with a different VAULT_SECRET, so the credentials stored in it could not be read. On this install, keep a copy of .env, then set only VAULT_SECRET in it to the value in $folder/env and run the restore again; the rest of .env stays, because this install's database keeps the POSTGRES_PASSWORD it was first started with. On a new host, copy $folder/env to .env before the first start."
  taken="$(manifest_value "$folder" version)"
  current="$(installed_version)"
  if [ -n "$taken" ] && [ -n "$current" ] && version_newer "$taken" "$current"; then
    fail "This backup is from Lupin $taken, which is newer than this install ($current). Update first: ./start.sh update --version $taken"
  fi
  require_docker
  wanted="$(manifest_value "$folder" migrations)"
  have="$(migration_count)"
  case "$wanted" in ''|*[!0-9]*) fail "$folder/manifest.env records no migration count. Nothing was restored." ;; esac
  case "$have" in
    ''|*[!0-9]*) fail "Could not read this install's migrations. Start Lupin first (./start.sh), then restore." ;;
  esac
  [ "$wanted" -le "$have" ] \
    || fail "This backup has $wanted migrations and this install has $have: its schema is newer. Update first: ./start.sh update"
  say "Restoring $folder. Lupin stops while it runs."
  compose stop api worker runner web edge objectstore \
    || restore_failed "Lupin could not be stopped for the restore."
  load_database "$folder" || restore_failed "The database in $folder could not be restored."
  compose exec -T postgres rm -f /tmp/lupin-restore.dump >/dev/null 2>&1 || true
  # Both renames in one statement, so in one transaction: either the restored database is
  # lupin, or nothing moved.
  admin_sql -c 'DROP DATABASE IF EXISTS lupin_previous' \
    -c 'ALTER DATABASE lupin RENAME TO lupin_previous; ALTER DATABASE lupin_restore RENAME TO lupin' \
    || restore_failed "The restored database could not be swapped in."
  say "The database it replaced is kept as lupin_previous, until the next restore. Once this one is right, drop it from this folder:"
  say "  docker compose -p $PROJECT exec postgres psql -U lupin -d postgres -c \"DROP DATABASE lupin_previous\""
  # The objects belong to the restored database, so they are replaced only once it is in.
  compose run --rm --no-deps -T -v "$(cd "$folder" && pwd):/backup:ro" --entrypoint sh objectstore \
    -c 'find /data -mindepth 1 -delete && tar -C /data -xf /backup/objects.tar' \
    || fail "The database is restored from $folder, but its stored artifacts could not be put back, so Lupin is left stopped. The output above says why."
  compose up -d
  port="$(setting LUPIN_PORT 8080)"
  wait_ready "http://127.0.0.1:$port"
  say "Restored $folder. Migrations newer than the backup ran on start."
}

# Checks this host and this install, one line each, and names the fix for anything wrong.
# Changes nothing. Exits 1 when something needs fixing, so a script can run it first.
doctor() {
  problems=0
  ok() { say "  ok    $1"; }
  bad() { say "  FIX   $1"; say "        $2"; problems=$((problems + 1)); }
  say "Checking this machine for Lupin..."
  if ! command -v "$DOCKER" >/dev/null 2>&1; then
    bad "Docker is not installed" "Install Docker Desktop or Docker Engine: https://docs.docker.com/get-docker/"
  elif ! "$DOCKER" info >/dev/null 2>&1; then
    bad "Docker is not running" "Start Docker Desktop (or the Docker service), then run this again."
  elif ! "$DOCKER" compose version >/dev/null 2>&1; then
    bad "Docker Compose v2 is missing" "Update Docker Desktop, or install the compose plugin."
  else
    ok "Docker and Compose v2"
  fi
  if [ -f .env ]; then ok ".env with this install's secrets"; else
    bad "No .env yet" "Run ./start.sh once; it creates one with new random secrets."
  fi
  free_kb="$(df -Pk . 2>/dev/null | awk 'NR == 2 { print $4 }')"
  case "$free_kb" in
    ''|*[!0-9]*) ok "Disk space (could not be read here)" ;;
    *) if [ "$free_kb" -lt 5242880 ]; then
         bad "Less than 5 GB free here" "Free some space: images, the database and artifacts need it."
       else ok "Disk space: $((free_kb / 1048576)) GB free"; fi ;;
  esac
  port="$(setting LUPIN_PORT 8080)"
  if http_ok "http://127.0.0.1:$port/api/v1/ready"; then
    ok "Lupin answers at http://127.0.0.1:$port"
  else
    bad "Lupin is not answering on port $port" "Run ./start.sh, or ./start.sh logs to see why it stopped."
  fi
  repo="$(setting LUPIN_REPO_PATH '')"
  if [ -n "$repo" ]; then
    if [ -d "$repo" ]; then
      ok "Local runner folder: $repo"
    else
      bad "The local runner folder is gone ($repo)" "Move it back, or run ./start.sh --with-runner --repo the-new-path."
    fi
  fi
  newest="$(find backups -mindepth 1 -maxdepth 1 -type d -name 'lupin-[0-9]*T[0-9]*Z' 2>/dev/null | sort | tail -n 1)"
  if [ -z "$newest" ]; then
    bad "No backup yet" "Run ./start.sh backup, and schedule it (see Run it for an organisation)."
  elif [ -n "$(find "$newest" -maxdepth 0 -mtime +7 2>/dev/null)" ]; then
    bad "The newest backup is over a week old ($newest)" "Run ./start.sh backup."
  else
    ok "Backup: $newest"
  fi
  if [ "$problems" -eq 0 ]; then say "All good."; return 0; fi
  say "$problems thing(s) to fix, each with what to do above."
  return 1
}

uninstall() {
  require_docker
  [ -f .env ] || : > .env
  if [ "${1:-}" = "--purge" ]; then
    compose_all down -v --remove-orphans
    rm -f .env
    say "Lupin is removed, with all of its data."
  else
    compose_all down --remove-orphans
    say "Lupin is removed. Your data and .env are kept; run ./start.sh to start again."
  fi
}

command="${1:-start}"
[ $# -gt 0 ] && shift
case "$command" in
  start) start "$@" ;;
  --profile|--profile=*|--remote|--remote=*|--with-runner|--repo|--repo=*) start "$command" "$@" ;;
  stop) require_docker; compose_all stop ;;
  status) require_docker; compose ps ;;
  logs) require_docker; compose logs --tail 200 -f ;;
  update) update "$@" ;;
  uninstall) uninstall "$@" ;;
  lan-cert) lan_cert ;;
  backup) backup "$@" ;;
  restore) restore "$@" ;;
  doctor) doctor ;;
  -h|--help|help) usage ;;
  *) usage; exit 2 ;;
esac
