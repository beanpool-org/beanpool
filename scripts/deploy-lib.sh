#!/bin/bash
# Helpers for deploy.sh, kept in their own file so scripts/test-deploy-health.sh can exercise them without
# touching a node.
#
# WHY THESE EXIST. 2026-09-19 the qld host (40 GB, also running live mullum, bindarrabi and bris) hit 100%
# disk: every DEPLOY_TAG pull left a TAGGED 1.2 GB image behind, and deploy.sh's cleanup (image prune -f,
# system prune -f) only ever removes dangling images, so it printed "reclaimed 0B" every time. The new test
# container then crash-looped on SQLITE_IOERR_SHMSIZE and deploy.sh still printed "✅ test deployed!",
# because it only read the image label back. Hence: check disk before touching a node, call a node deployed
# only when it answers, and prune tagged images once it does.

# --- Remote side. deploy.sh ships these to the host with declare -f, so they run THERE, not here. ---

# Free KB on the filesystem that holds docker's images.
docker_free_kb() {
  local root
  root=$(sudo docker info -f '{{.DockerRootDir}}' 2>/dev/null)
  [ -n "$root" ] || root=/var/lib/docker
  df -Pk "$root" 2>/dev/null | awk 'NR==2 {print $4}'
}

# disk_preflight <need_mb> <label> [no-prune]
# Succeeds when the docker filesystem has at least need_mb free. When it is short, removes every image no
# container uses (images of running AND stopped containers are kept, other nodes' included) and checks again.
# Pass no-prune once the new image is pulled but not yet running: a prune then would delete it.
disk_preflight() {
  local need_mb=$1 label=$2 mode=${3:-} free_kb
  free_kb=$(docker_free_kb)
  free_kb=${free_kb:-0}
  echo "💽 Disk preflight ($label): $((free_kb / 1024)) MB free on the docker filesystem, need $need_mb MB"
  [ "$free_kb" -ge $((need_mb * 1024)) ] && return 0
  [ "$mode" = "no-prune" ] && return 1
  echo "   Short of space — removing images no container uses (docker image prune -a -f)..."
  sudo docker image prune -a -f 2>&1 | grep -i 'reclaimed' || true
  free_kb=$(docker_free_kb)
  free_kb=${free_kb:-0}
  echo "   After prune: $((free_kb / 1024)) MB free, need $need_mb MB"
  [ "$free_kb" -ge $((need_mb * 1024)) ]
}

# FLEET SECRETS (sensitive-data report A8, 2026-09-28). deploy.sh used to hand every server four values from the Mac's .env:
# a Cloudflare token that can rewrite DNS for the whole beanpool.org zone and its zone id (a server uses them only for its own
# certificate, and no tunnel of ours checks that certificate), the one admin password all our servers shared (read only on a
# server's first start), and the fleet's tunnel token, written to data/tunnel-token (its tunnel no longer exists). A break-in
# at any one server could have repointed global.beanpool.org. deploy.sh sends none of them now, and these remove what earlier
# deploys and hand edits left. scripts/test-deploy-no-fleet-secrets.sh fails the build if deploy.sh sends one again.

# The names, in one place for the functions below and for the test.
fleet_secret_names() {
  echo "CF_API_TOKEN CF_ZONE_ID ADMIN_PASSWORD CF_TUNNEL_TOKEN"
}

# sha256 of stdin, as lowercase hex. sha256sum on the servers and in CI, shasum on a Mac.
sha256_hex() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | awk '{print $1}'
}

# strip_fleet_secrets_env <env file>
# Deletes the lines of a server's preserved .env that set one of fleet_secret_names, in each form docker compose reads
# (NAME=, NAME:, export NAME=, a bare NAME, spaces around), and nothing else: every other line, comments included, stays as
# it was. docker compose reads that file too, so a line left there would still reach the container. Prints the names it
# removed, never a value. The file keeps its owner and mode: it is rewritten through a copy made with cp -p, then renamed.
strip_fleet_secrets_env() {
  local env_file=$1 re removed tmp
  sudo test -f "$env_file" || return 0
  re="^[[:space:]]*(export[[:space:]]+)?($(fleet_secret_names | tr ' ' '|'))[[:space:]]*([=:]|$)"
  # LC_ALL=C on all three: in a UTF-8 locale GNU grep drops a line holding an invalid byte (deleting an unrelated line, or
  # missing a secret), and a UTF-8 sed stops .* at that byte and would print the tail of a value.
  removed=$(sudo env LC_ALL=C grep -aE "$re" "$env_file" | LC_ALL=C sed -E 's/^[[:space:]]*(export[[:space:]]+)?([A-Z_]+).*/\2/' | sort -u | tr '\n' ' ')
  [ -n "$removed" ] || return 0
  tmp="$env_file.fleet-strip"
  # grep -v exits 1 when it keeps no line at all, which is a result, not a failure; 2 is a failure.
  if ! sudo cp -p "$env_file" "$tmp" \
    || ! sudo sh -c 'LC_ALL=C grep -avE "$1" "$2" > "$3"; [ $? -le 1 ]' _ "$re" "$env_file" "$tmp" \
    || ! sudo mv -f "$tmp" "$env_file"; then
    sudo rm -f "$tmp"
    echo "⚠️  Could not remove ${removed% } from $env_file: the file is as it was. Delete those lines by hand."
    return 1
  fi
  echo "🧹 Removed ${removed% } from $env_file (values not shown): deploy.sh no longer gives servers the fleet's secrets."
}

# remove_fleet_tunnel_token <token file> <sha256 of the fleet tunnel token, or empty>
# Deletes data/tunnel-token only when it holds the fleet's copy that earlier deploys wrote there. A server's OWN token, written
# by public-address-agent.ts for a registrar-managed address, is a different token and is kept. The two are compared by
# sha256, so the fleet token itself never leaves the Mac. deploy.sh wrote the token with a newline and the agent writes it
# without one, so whitespace is left out of the hash on both sides.
remove_fleet_tunnel_token() {
  local file=$1 fleet_sha=$2 sha
  sudo test -f "$file" || return 0
  if [ -z "$fleet_sha" ]; then
    echo "ℹ️  Kept $file: this Mac's .env has no CF_TUNNEL_TOKEN to tell the fleet's copy from this server's own."
    return 0
  fi
  sha=$(sudo cat "$file" | tr -d '[:space:]' | sha256_hex)
  if [ "$sha" != "$fleet_sha" ]; then
    echo "ℹ️  Kept $file: it is this server's own tunnel token, not the fleet's."
    return 0
  fi
  if sudo rm -f "$file"; then
    echo "🧹 Removed $file: it held the fleet's tunnel token, which deploy.sh no longer sends."
  else
    echo "⚠️  Could not remove $file, which holds the fleet's tunnel token. Delete it by hand."
    return 1
  fi
}

# first_password_notice <data dir> <ssh target>
# Run just before the container starts. A server with no locked admin password (no local-config.json yet, or one that is not
# locked) is a new install: it makes no admin password and ignores ADMIN_PASSWORD (initAdminPassword in
# apps/server/src/config/local-config.ts). Its first owner claims it with a one-time claim code, which `beanpool claim` shows
# (address first, then the code and a QR code). This says how, never the code. A server that has a password, or is having
# one rotated, says nothing, as initAdminPassword decides it: a hash (locked, or as a take-over or a sealed restore writes
# one, without isLocked), or joinedAt (when its password was set: rotate-node-env.sh drops the hash and keeps it; Wipe &
# Reset clears it).
# A server whose admin password an owner retired (passwordRetired) makes none, locked or not (after Wipe & Reset it is not):
# it says so instead, before either of the others, as initAdminPassword checks it first. A server locked with no hash behind
# the lock (an older one, locked with its own password, that took over a community with none: isLocked is per-server) has
# no password either and makes none: it says so, never "nothing", as only the hash counts as having one.
first_password_notice() {
  local data_dir=$1 target=$2
  if sudo test -f "$data_dir/local-config.json" \
    && sudo grep -qE '"passwordRetired"[[:space:]]*:[[:space:]]*\{' "$data_dir/local-config.json"; then
    echo "🔒 This server's admin password is retired: it makes none, and ADMIN_PASSWORD is ignored. Owners sign in with their phone."
    return 0
  fi
  if sudo test -f "$data_dir/local-config.json" \
    && sudo grep -qE '"adminHash"[[:space:]]*:[[:space:]]*"[^"]' "$data_dir/local-config.json"; then
    return 0
  fi
  if sudo test -f "$data_dir/local-config.json" \
    && sudo grep -qE '"isLocked"[[:space:]]*:[[:space:]]*true' "$data_dir/local-config.json"; then
    echo "🔒 This server has no admin password: its community has none, and ADMIN_PASSWORD is ignored. Owners sign in with their phone."
    return 0
  fi
  if sudo test -f "$data_dir/local-config.json" \
    && sudo grep -qE '"joinedAt"[[:space:]]*:[[:space:]]*[0-9]' "$data_dir/local-config.json"; then
    return 0
  fi
  echo "🔑 This is a new install: it has no admin password, and ignores ADMIN_PASSWORD. Its first owner claims it with a one-time claim code."
  echo "   Once it is up, run:"
  echo "     ssh -t $target 'cd $(dirname "$data_dir") && sudo docker compose exec beanpool-node beanpool claim'"
  echo "   It sets the community's address, then shows the claim code and a QR code: scan it with your phone, or open BeanPool, then Find a community, type the address and tap Claim ‹name›."
}

# PORTS ON 127.0.0.1 (Marty, 30 Nov 2026; scratch/fable-design/DESIGN-proxy-trust-safe-default-fable.md section 10). A server
# reached through a tunnel on its own host (cloudflared dialling 127.0.0.1:<port>) sees that tunnel arrive from Docker's
# gateway, and so does anyone who reaches a port published on every address (over IPv6, or from another container). A target
# line in deploy-targets.conf that ends in a 7th field, `loopback`, says that server is reached only through its host's own
# tunnel: deploy.sh then puts every published port on 127.0.0.1 and, only once the file it is about to start says so for
# every port, tells the server in docker-compose.override.yml (BEANPOOL_PORTS_ON_LOOPBACK=yes). It never creates or edits a
# .env for this, so a server with no .env needs none. Without the field, deploy.sh does what it always did, byte for byte.
# scripts/test-deploy-loopback-ports.sh holds deploy.sh to that, branch by branch.

# target_loopback_field <target line>
# The line's 7th field: prints `loopback` or nothing. Anything else there, or an 8th field, returns 1, so a typo stops the
# deploy before any server is contacted instead of leaving the ports open on a server its operator thinks is closed.
target_loopback_field() {
  local field rest
  field=$(printf '%s\n' "$1" | cut -d: -f7 | tr -d '[:space:]')
  rest=$(printf '%s\n' "$1" | cut -d: -f8-)
  [ -z "$rest" ] || return 1
  case "$field" in
    ''|loopback) printf '%s' "$field" ;;
    *) return 1 ;;
  esac
}

# The awk below runs on the servers (mawk on Ubuntu) as well as here, so it keeps to POSIX awk: [ \t] for blanks, no {n}.
# A port line is a list item under a `ports:` key; its value is what follows the dash, without quotes or a trailing comment.
# The list may be indented under the key or sit at the key's own indent (YAML's compact form, `ports:` then `- "80:8080"`
# straight below it), so a line at the key's indent that starts with a dash is still in the list. The list ends only at a
# line indented less than the key, or at the key's indent with no dash. Both awks use that same rule, word for word, so the
# rewrite reaches every line the check reads.

# ports_on_loopback <compose file>
# Every published port pair without an address ("8082:8080", '8082:8080' or 8082:8080, with /tcp or /udp, ranges too) gains
# 127.0.0.1: in place, under every ports: key in the file; every other byte stays as it was. A port that already names an
# address keeps it. Then the file is checked (compose_ports_all_loopback): returns 0 only if every port it publishes is on
# 127.0.0.1, and otherwise prints why and returns 1.
ports_on_loopback() {
  local file=$1 tmp
  [ -f "$file" ] || { echo "   $file is not there."; return 1; }
  tmp="$file.loopback-tmp"
  if ! cp -p "$file" "$tmp" || ! awk '
      function code_of(s) { sub(/^[ \t]*#.*/, "", s); sub(/[ \t]+#.*$/, "", s); return s }
      function indent_of(s) { match(s, /^[ \t]*/); return RLENGTH }
      {
        line = $0; code = code_of(line)
        if (inports && code !~ /^[ \t]*$/ && (indent_of(code) < portsind || (indent_of(code) == portsind && code !~ /^[ \t]*-/))) inports = 0
        if (inports && code ~ /^[ \t]*-[ \t]+/) {
          val = code; sub(/^[ \t]*-[ \t]+/, "", val); sub(/[ \t]+$/, "", val)
          q = substr(val, 1, 1)
          if ((q == "\"" || q == "'\''") && length(val) >= 2 && substr(val, length(val), 1) == q) val = substr(val, 2, length(val) - 2)
          else q = ""
          if (val ~ /^[0-9]+(-[0-9]+)?:[0-9]+(-[0-9]+)?(\/(tcp|udp|sctp))?$/) {
            match(line, /^[ \t]*-[ \t]+/); at = RLENGTH + length(q)
            line = substr(line, 1, at) "127.0.0.1:" substr(line, at + 1)
          }
        }
        if (code ~ /^[ \t]*["'\'']?ports["'\'']?[ \t]*:/) { inports = 1; portsind = indent_of(code) }
        print line
      }' "$file" > "$tmp" || ! mv -f "$tmp" "$file"; then
    rm -f "$tmp"
    echo "   Could not rewrite the ports in $file."
    return 1
  fi
  compose_ports_all_loopback "$file"
}

# compose_ports_all_loopback <compose file>
# Only reads. Returns 0 when every port the file publishes is on 127.0.0.1 (no port at all counts: then nothing reaches the
# server through Docker's gateway but its own host). It reads only the block-style shapes the repo's docker-compose.yml is
# made of, so it fails closed on every line it does not positively recognise, and prints it with its line number:
#   - a comment or a blank line;
#   - a key (plain, quoted, or the merge key <<), then nothing, an anchor, an alias or one scalar (plain with no blank,
#     or quoted as a whole);
#   - a list item holding one scalar, or under environment: a NAME=... item, which runs to the end of its line.
# Not read, so refused: any flow collection ({ } or [ ], but for `ports: []`), a variable anywhere but in image: and an
# environment item (elsewhere one can name the host's own network), a value on the line after its key, an explicit ? key,
# block scalars, tags, a tab, a carriage return or a byte outside plain ASCII, and any escape in a double-quoted name or
# value (an escape can spell any word this check looks for). Among the shapes it reads it also refuses a port on another
# address or none, a port in a form it does not know (long syntax, a variable, an alias, a tag), network_mode or the host's
# own network (host networking publishes everything), and extends or include (ports from another file).
# The comment cut is sound because flow style is refused: in block style a ' #' ends a plain scalar where YAML ends it, and
# one inside a quoted value leaves that quote open, which no shape here reads.
compose_ports_all_loopback() {
  local file=$1
  [ -f "$file" ] || { echo "   $file is not there."; return 1; }
  LC_ALL=C awk '
    function code_of(s) { sub(/^[ \t]*#.*/, "", s); sub(/[ \t]+#.*$/, "", s); return s }
    function indent_of(s) { match(s, /^[ \t]*/); return RLENGTH }
    function bad(why) { printf "   line %d: %s: %s\n", NR, why, $0; failed = 1 }
    # One scalar as the repo writes them: plain (no blank, nothing YAML reads as an indicator first, no colon last), or
    # quoted as a whole.
    function scalar(v) {
      return v ~ /^[A-Za-z0-9_.\/]([A-Za-z0-9_.\/@+=:-]*[A-Za-z0-9_.\/@+=-])?$/ || v ~ /^"[^"]*"$/ || v ~ /^'\''([^'\'']|'\'''\'')*'\''$/
    }
    # A line with each variable (${...}, $NAME, $$) made a plain letter: what is left is what YAML reads around them.
    function novars(s) { gsub(/[$][$]/, "v", s); gsub(/[$][A-Za-z_][A-Za-z0-9_]*/, "v", s); while (sub(/[$][{][^${}]*[}]/, "v", s)) ; return s }
    {
      code = code_of($0)
      if (code ~ /^[ \t]*$/) next
      if (code ~ /[^ -~]/) { bad("a tab, a carriage return or a byte outside plain ASCII, which this check does not read"); next }
      if (code ~ /"[^"]*\\/) { bad("an escape in quotes, which can spell a word this check looks for"); next }
      if (inports && (indent_of(code) < portsind || (indent_of(code) == portsind && code !~ /^[ \t]*-/))) inports = 0
      if (inenv && (indent_of(code) < envind || (indent_of(code) == envind && code !~ /^[ \t]*-/))) inenv = 0
      if (inports) {
        if (code !~ /^[ \t]*-[ \t]+/) { bad("not a port this check can read"); next }
        val = code; sub(/^[ \t]*-[ \t]+/, "", val); sub(/[ \t]+$/, "", val)
        q = substr(val, 1, 1)
        if ((q == "\"" || q == "'\''") && length(val) >= 2 && substr(val, length(val), 1) == q) val = substr(val, 2, length(val) - 2)
        if (val !~ /^127\.0\.0\.1:[0-9]+(-[0-9]+)?:[0-9]+(-[0-9]+)?(\/(tcp|udp|sctp))?$/) bad("a port not on 127.0.0.1")
        next
      }
      if (code ~ /^[ \t]*["'\'']?ports["'\'']?[ \t]*:/) {
        rest = code; sub(/^[ \t]*["'\'']?ports["'\'']?[ \t]*:[ \t]*/, "", rest)
        if (rest != "" && rest != "[]") bad("ports given in a form this check can read only as a list")
        inports = 1; portsind = indent_of(code); next
      }
      if (code ~ /(^|[^A-Za-z0-9_])ports([^A-Za-z0-9_]|$)/) { bad("ports named where this check cannot read them"); next }
      if (code ~ /(^|[^A-Za-z0-9_])(network_mode|extends|include)([^A-Za-z0-9_]|$)/) { bad("this can publish ports this file does not list"); next }
      # `network: host` is only the network of the build (compose refuses `network` on a service). Any other host is the
      # network or a namespace of the host itself, which a service can join through networks: as well as network_mode.
      if (code ~ /^[ \t]*["'\'']?network["'\'']?[ \t]*:[ \t]*["'\'']?host["'\'']?[ \t]*$/) next
      if (code ~ /(^|[^A-Za-z0-9_.-])host([^A-Za-z0-9_.-]|$)/) { bad("the network of the host itself, where no port is held to 127.0.0.1"); next }
      # A variable only where the repo has them: image: and an environment item. Anywhere else one can name anything, the
      # host'\''s own network included, and YAML hides it however the line is spelled.
      isimage = (code ~ /^[ \t]*("image"|'\''image'\''|image):[ \t]/)
      isenv = (inenv && code ~ /^[ \t]*-[ \t]+[A-Za-z_][A-Za-z0-9_]*=/)
      t = code
      if (t ~ /[$]/) {
        if (!isimage && !isenv) { bad("a variable outside image: and environment items, where it can name the host'\''s own network"); next }
        t = novars(t)
        if (t ~ /[$]/) { bad("a variable this check does not read"); next }
      }
      if (t ~ /[{}]/ || index(t, "[") || index(t, "]")) { bad("a flow collection ({ } or [ ]), which this check does not read"); next }
      # From here, only the block-style shapes the repo'\''s docker-compose.yml is made of.
      if (match(t, /^[ \t]*(<<|[A-Za-z0-9_][A-Za-z0-9_.-]*|"[A-Za-z0-9_][A-Za-z0-9_.-]*"|'\''[A-Za-z0-9_][A-Za-z0-9_.-]*'\''):([ \t]|$)/)) {
        key = t; sub(/^[ \t]*/, "", key); sub(/:.*$/, "", key); gsub(/["'\'']/, "", key)
        val = substr(t, RSTART + RLENGTH); sub(/^[ \t]+/, "", val); sub(/[ \t]+$/, "", val)
        # A colon and a blank inside a variable on the image: line: YAML reads its own way there, so it is not read.
        raw = code; sub(/^[^:]*:/, "", raw)
        if (t != code && raw ~ /:([ \t]|$)/) { bad("a variable this check does not read"); next }
        if (val != "" && val !~ /^[&*][A-Za-z0-9_.-]+$/ && !scalar(val)) { bad("a value this check does not read"); next }
        if (key == "environment" && val == "") { inenv = 1; envind = indent_of(code) }
        next
      }
      if (t ~ /^[ \t]*-[ \t]+/) {
        val = t; sub(/^[ \t]*-[ \t]+/, "", val); sub(/[ \t]+$/, "", val)
        if (isenv) {
          raw = code; sub(/^[ \t]*-[ \t]+/, "", raw)
          if (raw ~ /:([ \t]|$)/) bad("an environment item YAML reads as a key")
          next
        }
        if (!scalar(val)) bad("a list item this check does not read")
        next
      }
      bad("a line this check does not read")
    }
    END { exit failed ? 1 : 0 }' "$file"
}

# write_loopback_override <project dir>
# Writes <project dir>/docker-compose.override.yml, which docker compose reads beside docker-compose.yml, holding only
# BEANPOOL_PORTS_ON_LOOPBACK=yes for beanpool-node. deploy.sh calls it only after ports_on_loopback passed on the file it is
# about to start. It never replaces an override that is already there (the repo tracks none; one that came with the code
# would need this step to add to it instead): it says so and returns 1, and the server is told nothing.
# The same when docker compose might start from another file than the one that was checked: another compose file in the
# folder (compose.yaml wins over docker-compose.yml, and the first override found is the one read), or a .env that names
# COMPOSE_FILE (or that it cannot read), as compose takes COMPOSE_FILE from the folder's .env, or a COMPOSE_FILE in this
# shell's own environment (deploy.sh starts compose with sudo -E, which keeps it).
write_loopback_override() {
  local f="$1/docker-compose.override.yml" tmp other
  if [ -n "${COMPOSE_FILE:-}" ]; then
    echo "   COMPOSE_FILE is set where docker compose starts: it could start from other files than the one that was checked."
    return 1
  fi
  for other in compose.yaml compose.yml docker-compose.yaml compose.override.yml compose.override.yaml docker-compose.override.yaml; do
    if [ -e "$1/$other" ] || [ -L "$1/$other" ]; then
      echo "   $1/$other is there too: docker compose could start from it instead of the file that was checked."
      return 1
    fi
  done
  if [ -e "$1/.env" ] || [ -L "$1/.env" ]; then
    sudo grep -q COMPOSE_FILE "$1/.env"
    case $? in
      1) ;;
      0) echo "   $1/.env names COMPOSE_FILE: docker compose could start from other files than the one that was checked."; return 1 ;;
      *) echo "   Could not read $1/.env to see whether it names COMPOSE_FILE."; return 1 ;;
    esac
  fi
  if [ -e "$f" ] || [ -L "$f" ]; then
    echo "   $f is already there: deploy.sh neither replaces it nor adds to it."
    return 1
  fi
  tmp="$1/.docker-compose.override.yml.loopback-tmp"
  if ! printf '%s\n' \
      '# Written by deploy.sh at this deploy, after it put every port in docker-compose.yml on 127.0.0.1 and checked it.' \
      'services:' \
      '  beanpool-node:' \
      '    environment:' \
      '      - BEANPOOL_PORTS_ON_LOOPBACK=yes' > "$tmp" || ! mv -f "$tmp" "$f"; then
    rm -f "$tmp"
    echo "   Could not write $f."
    return 1
  fi
}

# COPIES OF A NODE'S DATA. deploy.sh parks data/ at <home>/beanpool-data-backup-<DIR> and .env at
# <home>/beanpool-env-backup-<DIR> while it replaces the project dir, and moves both back before the node starts. On
# 2026-09-28 two deploys of test ran at once: the first parked data/; the second took the parked copy for a leftover, set it
# aside as .stale ("the live data/ is authoritative"), found no data/ to keep, and the node started a new, empty community.
# The next deploy down that path would have rm -rf'd the .stale copy, the only one left. So a deploy never guesses now: a
# parked copy with nothing in its place IS the node's and is put back; a parked copy AND something in its place stop the
# deploy before anything changes; and no copy is ever deleted. Older deploy.sh used the same parked names, so what an older
# deploy left behind is found too.

# check_data_copies <home> <DIR> <project dir>
# Run on the server before anything there changes. Says what it found; returns 1 when the deploy must not go on:
#   - data/ and a parked copy both exist: one of them is the community and deploy.sh will not pick. Both are described.
#   - neither exists, but a copy was set aside earlier (<parked>.<anything>, such as the .stale an older deploy.sh made):
#     starting now would make a new, empty community beside it.
#   - .env and a parked .env both exist.
# A parked copy with nothing in its place is fine: this deploy puts it back.
check_data_copies() {
  local home=$1 dir=$2 project=$3 parked parked_env stamp p rc=0
  local aside=()
  parked="$home/beanpool-data-backup-$dir"
  parked_env="$home/beanpool-env-backup-$dir"
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  if [ -e "$parked" ] || [ -L "$parked" ]; then
    if [ -e "$project/data" ] || [ -L "$project/data" ]; then
      echo "🛑 FATAL: this node's data is in two places, and deploy.sh will not choose between them. Nothing was changed."
      echo "   data/ now:   $project/data"
      describe_data_copy "$project/data"
      echo "   parked copy: $parked"
      describe_data_copy "$parked"
      echo "   A deploy parks data/ there while it replaces the code and moves it back before the node starts, so finding both"
      echo "   means an earlier deploy stopped part-way or two ran at once. One of them is your community. It is normally the one"
      echo "   founded long ago whose state.db and state.db-wal changed last; one founded minutes ago is a new, empty community a"
      echo "   node made on an empty data/. Set the OTHER one aside under a dated name (never delete it until the node runs well"
      echo "   on the right one), then deploy again:"
      echo "     if data/ is your community:      sudo mv $parked $parked.set-aside-$stamp"
      echo "     if the parked copy is:           sudo mv $project/data $parked.set-aside-$stamp"
      echo "   (after the second, the next deploy finds the parked copy with nothing in its place and puts it back)."
      rc=1
    else
      echo "♻️  $parked is this node's data, parked by a deploy that did not finish. This deploy puts it back."
    fi
  elif ! [ -e "$project/data" ] && ! [ -L "$project/data" ]; then
    for p in "$parked".*; do
      if [ -e "$p" ] || [ -L "$p" ]; then aside+=("$p"); fi
    done
    if [ ${#aside[@]} -gt 0 ]; then
      echo "🛑 FATAL: $project/data is missing, and a copy of this node's data was set aside beside it. Nothing was changed."
      for p in "${aside[@]}"; do
        echo "   $p"
        describe_data_copy "$p"
      done
      echo "   Starting now would make a new, empty community. If one of these is your community, move it to where a deploy"
      echo "   puts data/ back from, and deploy again:  sudo mv <that copy> $parked"
      echo "   If you do want a new, empty community here, make the empty folder first:  sudo mkdir -p $project/data"
      echo "   Either way the other copies stay where they are."
      rc=1
    fi
  fi
  if [ -e "$parked_env" ] || [ -L "$parked_env" ]; then
    if [ -e "$project/.env" ] || [ -L "$project/.env" ]; then
      echo "🛑 FATAL: this node's .env is in two places, and deploy.sh will not choose between them. Nothing was changed."
      echo "   .env now:    $project/.env"
      data_copy_file_line ".env        " "$project/.env"
      echo "   parked copy: $parked_env"
      data_copy_file_line ".env        " "$parked_env"
      if sudo cmp -s "$project/.env" "$parked_env"; then
        echo "   They are the same."
      else
        echo "   They differ; compare them with:  sudo diff $parked_env $project/.env"
      fi
      echo "   Set the one that is not this node's aside under a dated name, then deploy again, e.g.:"
      echo "     sudo mv $parked_env $parked_env.set-aside-$stamp"
      rc=1
    else
      echo "♻️  $parked_env is this node's .env, parked by a deploy that did not finish. This deploy puts it back."
    fi
  fi
  return $rc
}

# describe_data_copy <dir>
# What tells two copies of a node's data apart, for someone choosing between them: when state.db and its write-ahead file
# last changed and how big they are, the community in genesis.json (its id, and when it was founded), and a fingerprint of
# community.key: the first 16 hex digits of its sha256, which names the key without showing it.
describe_data_copy() {
  local dir=$1 id born
  data_copy_file_line "state.db    " "$dir/state.db"
  data_copy_file_line "state.db-wal" "$dir/state.db-wal"
  if sudo test -f "$dir/genesis.json"; then
    id=$(sudo sed -n 's/.*"communityId"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$dir/genesis.json" | head -n1)
    born=$(sudo sed -n 's/.*"createdAt"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$dir/genesis.json" | head -n1)
    echo "      community   : ${id:-?}, founded ${born:-?}"
  else
    echo "      community   : no genesis.json"
  fi
  if sudo test -f "$dir/community.key"; then
    echo "      community.key fingerprint: $(sudo cat "$dir/community.key" | sha256_hex | cut -c1-16)"
  else
    echo "      community.key: none"
  fi
}

# data_copy_file_line <label> <file> — "<label>: modified <when>, <n> bytes", or "none". GNU stat on the servers; BSD stat
# (a Mac) for the tests.
data_copy_file_line() {
  local label=$1 file=$2 when size
  if ! sudo test -e "$file"; then
    echo "      $label: none"
    return 0
  fi
  if when=$(sudo stat -c '%y' "$file" 2>/dev/null); then
    size=$(sudo stat -c '%s' "$file")
  else
    when=$(sudo stat -f '%Sm' -t '%Y-%m-%d %H:%M:%S' "$file")
    size=$(sudo stat -f '%z' "$file")
  fi
  echo "      $label: modified ${when%%.*}, $size bytes"
}

# containers_using <dir>
# The names of the running containers that have <dir> (or a folder inside it) bind-mounted, one per line. Docker keeps the
# path a mount was given, and a bind mount follows its folder when that is moved, so a container listed here would go on
# writing into wherever <dir> is moved to (test, 2026-09-28).
containers_using() {
  local dir=$1 id
  for id in $(sudo docker ps -q 2>/dev/null); do
    if sudo docker inspect -f '{{range .Mounts}}{{println .Source}}{{end}}' "$id" 2>/dev/null \
      | awk -v d="$dir" '$0 == d || index($0, d "/") == 1 { found = 1 } END { exit !found }'; then
      sudo docker inspect -f '{{.Name}}' "$id" 2>/dev/null | sed 's|^/||'
    fi
  done
}

# --- Local side. ---

# http_status <url> — the HTTP status code, or 000 when nothing answered.
http_status() {
  local code
  code=$(curl -s -o /dev/null -m "${HEALTH_CURL_TIMEOUT:-10}" -w '%{http_code}' "$1" 2>/dev/null)
  echo "${code:-000}"
}

# http_code_answers <code> — did the NODE answer? 000 is nothing at all; 5xx is the proxy or tunnel answering
# for a node that is not there (502 while the container crash-loops, 530 when the tunnel has no origin).
# Any 2xx-4xx is the node itself; 401 is normal because read auth is on by default.
http_code_answers() {
  case "$1" in
    000|5??|'') return 1 ;;
    *) return 0 ;;
  esac
}

# wait_node_healthy <name> <url> <timeout_s> <state_fn>
# state_fn prints "<container status> <restart count>" (e.g. "running 0"). Healthy means: running, never
# restarted, and the URL answers — on HEALTH_STREAK consecutive checks, so a container that answers once
# on the way into a crash loop is not called healthy. A restart count above 0 fails at once: it never goes
# back down. Leaves HEALTH_STATUS, HEALTH_RESTARTS and HEALTH_CODE set for the caller's report.
wait_node_healthy() {
  local name=$1 url=$2 timeout=$3 state_fn=$4
  local interval=${HEALTH_INTERVAL:-5} need=${HEALTH_STREAK:-3}
  local deadline=$((SECONDS + timeout)) streak=0 state
  echo "🩺 Waiting up to ${timeout}s for $name to answer at $url ..."
  while :; do
    state=$($state_fn 2>/dev/null) || true
    HEALTH_STATUS=$(echo "$state" | awk '{print $1}')
    HEALTH_RESTARTS=$(echo "$state" | awk '{print $2}')
    HEALTH_STATUS=${HEALTH_STATUS:-unknown}
    HEALTH_RESTARTS=${HEALTH_RESTARTS:-?}
    HEALTH_CODE=$(http_status "$url")
    echo "   container=$HEALTH_STATUS restarts=$HEALTH_RESTARTS http=$HEALTH_CODE"
    if [[ "$HEALTH_RESTARTS" =~ ^[0-9]+$ ]] && [ "$HEALTH_RESTARTS" -gt 0 ]; then
      echo "   $name has restarted $HEALTH_RESTARTS time(s) — crash loop, not waiting any longer."
      return 1
    fi
    if [ "$HEALTH_STATUS" = "running" ] && [ "$HEALTH_RESTARTS" = "0" ] && http_code_answers "$HEALTH_CODE"; then
      streak=$((streak + 1))
      [ "$streak" -ge "$need" ] && return 0
    else
      streak=0
    fi
    [ "$SECONDS" -ge "$deadline" ] && return 1
    sleep "$interval"
  done
}
