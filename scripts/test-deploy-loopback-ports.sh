#!/bin/bash
# Does deploy.sh put a node's ports on 127.0.0.1, and tell the node so, exactly when its target line says loopback?
#
# WHY THIS EXISTS. Our servers are reached through a tunnel on their own host, which dials 127.0.0.1:<port> and so arrives
# from Docker's gateway. With the ports published on every address, a stranger over IPv6 or from another container arrives
# from the same place and can forge a visitor's address. Marty, 30 Nov 2026: deploy.sh may publish our nodes' ports on
# 127.0.0.1 only (scratch/fable-design/DESIGN-proxy-trust-safe-default-fable.md section 10). The rule this holds deploy.sh to:
#
#   deploy.sh sets BEANPOOL_PORTS_ON_LOOPBACK=yes for a node if and only if every port that node publishes is on 127.0.0.1,
#   checked on the very file it is about to start. Without the 7th field, nothing changes, byte for byte.
#
# The table: every per-node port branch deploy.sh has, a node with no branch (the default four ports) and the branch that
# removes every port, x the 7th field (loopback, empty) x the node's .env (with TRUSTED_PROXIES, without it, no .env). Each
# cell RUNS deploy.sh with ssh and scp stubbed and a .invalid host (no server is contacted), takes the script it would have
# sent, runs that script's port step on a stand-in project folder holding the repo's docker-compose.yml, and checks: the
# ports as `docker compose config` reads the folder (the file itself where compose is missing), the override and exactly what
# it holds, the .env unchanged or still absent, and the whole compose file against what today's deploy.sh makes.
#
#   bash scripts/test-deploy-loopback-ports.sh
#   DEPLOY_SH=/path/to/an/older/deploy.sh bash scripts/test-deploy-loopback-ports.sh   # uses the scripts/deploy-lib.sh beside it
#   COMPOSE_SRC=/path/to/another/docker-compose.yml bash scripts/test-deploy-loopback-ports.sh   # e.g. a branch's own
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEPLOY_SH="${DEPLOY_SH:-$ROOT/deploy.sh}"
DEPLOY_LIB="$(cd "$(dirname "$DEPLOY_SH")" && pwd)/scripts/deploy-lib.sh"
COMPOSE_SRC="${COMPOSE_SRC:-$ROOT/docker-compose.yml}"
SB="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$SB"' EXIT
run=0; passed=0
assert() { run=$((run+1)); if [ "$2" = "$3" ]; then passed=$((passed+1)); echo "✓ $1"; else echo "✗ $1"; echo "    expected: $3"; echo "    got:      $2"; fi; }

# The rows. Each: name:folder:what deploy.sh makes of the repo's four ports, each orig=new, or orig=- when it deletes the line.
# This IS today's deploy.sh (origin/main d30b9f36), written out, so an empty 7th field is checked against it byte for byte.
ROWS=(
  "test:BeanPool-Review:80:8080=8083:8080 443:8443=8447:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Castlemaine:80:8080=8081:8080 443:8443=8445:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Bris:80:8080=80:8080 443:8443=8443:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Mullum:80:8080=8081:8080 443:8443=8445:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Test:80:8080=8082:8080 443:8443=8446:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Gippsland:80:8080=8084:8080 443:8443=8448:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-EastGippy:80:8080=8085:8080 443:8443=8450:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Bindarrabi:80:8080=8086:8080 443:8443=8451:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-ApolloBay:80:8080=8087:8080 443:8443=8452:8443 8080:8080=- 8443:8443=-"
  "test:BeanPool-Riverside:80:8080=80:8080 443:8443=443:8443 8080:8080=8080:8080 8443:8443=8443:8443"
  "mullum1:BeanPool-Riverside:80:8080=- 443:8443=- 8080:8080=- 8443:8443=-"
)
row_name() { echo "$1" | cut -d: -f1; }
row_dir() { echo "$1" | cut -d: -f2; }
row_map() { echo "$1" | cut -d: -f3-; }
OVERRIDE_WANT="$(printf '%s\n' \
  '# Written by deploy.sh at this deploy, after it put every port in docker-compose.yml on 127.0.0.1 and checked it.' \
  'services:' \
  '  beanpool-node:' \
  '    environment:' \
  '      - BEANPOOL_PORTS_ON_LOOPBACK=yes')"

echo "--- deploy.sh as written: $DEPLOY_SH ---"
# The step's awk runs on the servers (mawk on Ubuntu); say which awk this run had.
echo "ℹ️  awk here: $( (awk -W version 2>/dev/null || awk --version 2>/dev/null) | head -n1 | grep . || echo 'the BSD one-true-awk')"
# Every branch deploy.sh has gets a row: a new branch fails here until it is added above.
have=$(grep -oE '"\$DIR" = "BeanPool-[A-Za-z]+"' "$DEPLOY_SH" | sed -E 's/.*"(BeanPool-[A-Za-z]+)"/\1/' | sort -u | tr '\n' ' ')
want=$(for r in "${ROWS[@]}"; do row_dir "$r"; done | grep -v Riverside | sort -u | tr '\n' ' ')
assert "a row for every folder branch in deploy.sh's port lines" "$have" "$want"
assert "and for the name branch that removes every port" "$(grep -cE '"\$NAME" = "mullum1" \]; then$' "$DEPLOY_SH")" "1"
assert "the repo's docker-compose.yml publishes the four ports the rows start from" \
  "$(grep -oE '^ *- "[0-9]+:[0-9]+"' "$COMPOSE_SRC" | sed -E 's/.*"(.*)"/\1/' | tr '\n' ' ')" "80:8080 443:8443 8080:8080 8443:8443 "
assert "the repo tracks no docker-compose.override.yml (one would need this step to add to it)" \
  "$(git -C "$ROOT" ls-files docker-compose.override.yml | wc -l | tr -d ' ')" "0"

# --- the stubbed deploy ---
APP="$SB/app"; BIN="$SB/bin"; SRV="$SB/srv"
mkdir -p "$APP/scripts" "$BIN" "$SRV"
cp "$DEPLOY_SH" "$APP/deploy.sh"
cp "$DEPLOY_LIB" "$APP/scripts/deploy-lib.sh"
: > "$APP/deploy-targets.conf"
: > "$APP/.deploy-package.tar.gz"   # GNU tar: "file changed as we read it" when gzip creates it mid-read
git -C "$APP" -c init.defaultBranch=main init -q
git -C "$APP" add -f deploy.sh scripts/deploy-lib.sh deploy-targets.conf
cat > "$BIN/ssh" << 'STUB'
#!/bin/bash
# The script piped to a remote bash is kept in $CAP; the health probe's container query answers "running 0".
printf '%s\n' "$*" >> "$CAP/ssh-args.log"
if [ "${!#}" = "/bin/bash" ]; then
  n=$(ls "$CAP" | grep -c '^remote-')
  cat > "$CAP/remote-$n.sh"
  exit 0
fi
case "$*" in *"docker ps -aq"*"docker inspect"*) echo "running 0" ;; esac
exit 0
STUB
printf '#!/bin/bash\nprintf "%%s\\n" "$*" >> "$CAP/scp-args.log"\nexit 0\n' > "$BIN/scp"
printf '#!/bin/bash\necho 401\n' > "$BIN/curl"
printf '#!/bin/bash\nexit 1\n' > "$BIN/docker"
printf '#!/bin/bash\ncase "$*" in */tmp/beanpool-deploy.tar.gz*) exit 0 ;; esac\nexec /bin/rm "$@"\n' > "$BIN/rm"
chmod +x "$BIN"/*

# deploy_capture <target line> <capture dir>: runs deploy.sh for that one line; its output is <capture dir>/deploy.log.
deploy_capture() {
  mkdir -p "$2"
  printf '%s\n' "$1" > "$APP/deploy-targets.conf"
  CAP="$2" PATH="$BIN:$PATH" HEALTH_INTERVAL=0 HEALTH_STREAK=1 HEALTH_TIMEOUT=5 bash "$APP/deploy.sh" 1 > "$2/deploy.log" 2>&1
}

# cell_script <remote script> <project dir> <out file>: the remote script's helpers (its declare -f prelude) and its port step,
# from the folder's data/ to the "Public IP" line, run on the stand-in folder. Ends by saying the step got to its end, as the
# start commands come right after it.
cell_script() {
  local remote=$1 proj=$2
  {
    echo 'sudo() { "$@"; }'
    # GNU sed on the servers; a Mac's sed needs an empty suffix after -i.
    echo 'if ! command sed --version >/dev/null 2>&1; then sed() { if [ "$1" = "-i" ]; then shift; command sed -i "" "$@"; else command sed "$@"; fi; }; fi'
    awk '/^[[:space:]]*trap '\''rm -f/ {exit} {print}' "$remote"
    echo "cd \"/home/bpfake/$(basename "$proj")\" || exit 9"
    awk -v start="sudo mkdir -p /home/bpfake/$(basename "$proj")/data" '
      index($0, start) && $0 ~ /data$/ { inside = 1 }
      inside && /echo "Public IP: / { exit }
      inside { print }' "$remote"
    echo 'echo "STEP-END"'
  } | sed "s#/home/bpfake#$SRV/home/bpfake#g" > "$3"
}

HAVE_COMPOSE=0
if docker compose version >/dev/null 2>&1; then HAVE_COMPOSE=1; else echo "ℹ️  docker compose not found: the ports are read from the file itself"; fi
# published <project dir>: the ports as `docker compose config` reads the folder (the override included), one per line as
# [address:]published:target, sorted; then "env=<BEANPOOL_PORTS_ON_LOOPBACK as the container gets it>".
published() {
  if [ "$HAVE_COMPOSE" = "1" ]; then
    local json
    if ! json=$(cd "$1" && docker compose -p loopbackguard config --format json 2>/dev/null); then echo "compose refuses the folder"; return; fi
    printf '%s' "$json" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const svc = JSON.parse(s).services["beanpool-node"];
        const ports = (svc.ports || []).map((p) => `${p.host_ip ? p.host_ip + ":" : ""}${p.published}:${p.target}`).sort();
        const env = svc.environment || {};
        console.log([...ports, `env=${env.BEANPOOL_PORTS_ON_LOOPBACK ?? ""}`].join("\n"));
      });'
  else
    awk '/^ *ports:/ {p = 1; next} p && /^ *- / {v = $0; sub(/^ *- */, "", v); sub(/ +#.*$/, "", v); gsub(/["'\'']/, "", v); print v; next} p {p = 0}' \
      "$1/docker-compose.yml" | sort
    if [ -f "$1/docker-compose.override.yml" ]; then
      echo "env=$(sed -n 's/^ *- BEANPOOL_PORTS_ON_LOOPBACK=//p' "$1/docker-compose.override.yml")"
    else
      echo "env="
    fi
  fi
}
# expected_compose <map> <prefix>: the repo's docker-compose.yml with each of its four port lines made into what the map says.
expected_compose() {
  awk -v map="$1" -v pre="$2" '
    BEGIN { n = split(map, kv, " "); for (i = 1; i <= n; i++) { split(kv[i], p, "="); to[p[1]] = p[2] } }
    /^[ \t]*- "[0-9]+:[0-9]+"/ { for (k in to) if (index($0, "\"" k "\"")) { if (to[k] == "-") next; sub("\"" k "\"", "\"" pre to[k] "\""); break } }
    { print }' "$COMPOSE_SRC"
}
# expected_published <map> <prefix> <env>
# The branch that deletes every port leaves `ports:` with no entries, which docker compose refuses ("ports must be a array"):
# that is today's deploy.sh, with or without this step (a fault of that old branch, left as it is: this test only pins it).
expected_published() {
  local kv
  if [ "$HAVE_COMPOSE" = "1" ] && ! echo "$1" | grep -qE '=[0-9]'; then echo "compose refuses the folder"; return; fi
  for kv in $1; do [ "${kv#*=}" = "-" ] || echo "$2${kv#*=}"; done | sort
  echo "env=$3"
}
sum() { if [ -e "$1" ]; then sha256sum "$1" 2>/dev/null || shasum -a 256 "$1"; else echo absent; fi | awk '{print $1}'; }

echo ""
echo "--- the table: branch x 7th field x .env ---"
i=0
for r in "${ROWS[@]}"; do
  NAME=$(row_name "$r"); DIR=$(row_dir "$r"); MAP=$(row_map "$r")
  for FIELD in "" loopback; do
    i=$((i+1)); C="$SB/cap-$i"
    deploy_capture "1:$NAME:loopback-guard.invalid:$NAME.loopback-guard.invalid:bpfake:$DIR${FIELD:+:$FIELD}" "$C"
    rc=$?
    label="$NAME/$DIR, 7th field '${FIELD}'"
    if [ "$rc" != "0" ] || ! [ -s "$C/remote-0.sh" ]; then
      assert "$label: the stubbed deploy ran and sent its script" "rc=$rc $(ls "$C" | tr '\n' ' ')" "rc=0 with remote-0.sh"
      tail -10 "$C/deploy.log" | sed 's/^/    | /'
      continue
    fi
    if [ -n "$FIELD" ]; then
      assert "$label: the run lists the node as on 127.0.0.1" "$(grep -c "^   $NAME (loopback-guard.invalid) → $NAME.loopback-guard.invalid (ports on 127.0.0.1)$" "$C/deploy.log")" "1"
      PRE="127.0.0.1:"; ENVWANT="yes"; OVWANT="$OVERRIDE_WANT"
    else
      assert "$label: the run lists the node as it always did" "$(grep -c "^   $NAME (loopback-guard.invalid) → $NAME.loopback-guard.invalid$" "$C/deploy.log")" "1"
      PRE=""; ENVWANT=""; OVWANT="absent"
    fi
    assert "$label: the script it sends is valid bash" "$(bash -n "$C/remote-0.sh" 2>&1 && echo ok)" "ok"
    for ENVSTATE in with-line without-line none; do
      PROJ="$SRV/home/bpfake/$DIR"; rm -rf "$SRV/home"; mkdir -p "$PROJ"
      cp "$COMPOSE_SRC" "$PROJ/docker-compose.yml"
      case "$ENVSTATE" in
        with-line) printf 'NODE_PROFILE=\nTRUSTED_PROXIES=docker-host\n' > "$PROJ/.env" ;;
        without-line) printf 'NODE_PROFILE=\nDIRECTORY_UNLISTED=1\n' > "$PROJ/.env" ;;
      esac
      envsum=$(sum "$PROJ/.env")
      cell_script "$C/remote-0.sh" "$PROJ" "$C/cell-$ENVSTATE.sh"
      out=$(bash "$C/cell-$ENVSTATE.sh" 2>&1)
      cl="$label, .env $ENVSTATE"
      assert "$cl: the step ran to its end, where the node starts" "$(echo "$out" | tail -1)" "STEP-END"
      assert "$cl: published ports, as compose reads the folder" "$(published "$PROJ")" "$(expected_published "$MAP" "$PRE" "$ENVWANT")"
      assert "$cl: docker-compose.yml is what today's deploy.sh makes$([ -n "$FIELD" ] && echo ', each port on 127.0.0.1')" \
        "$(sum "$PROJ/docker-compose.yml")" "$(expected_compose "$MAP" "$PRE" | sum /dev/stdin)"
      assert "$cl: the override" "$([ -e "$PROJ/docker-compose.override.yml" ] && cat "$PROJ/docker-compose.override.yml" || echo absent)" "$OVWANT"
      assert "$cl: the .env is untouched$([ "$ENVSTATE" = none ] && echo ' (still absent)')" "$(sum "$PROJ/.env")" "$envsum"
      assert "$cl: nothing else appears in the folder" "$(ls -A "$PROJ" | grep -vxE 'docker-compose.yml|docker-compose.override.yml|data|\.env' | tr '\n' ' ')" ""
    done
  done
done

echo ""
echo "--- when the check fails, the node is told nothing and still starts ---"
# test's own line, with loopback, on a folder whose compose file has a port on another address that the step must not touch.
C="$SB/cap-fail"
deploy_capture "1:test:loopback-guard.invalid:test.loopback-guard.invalid:bpfake:BeanPool-Test:loopback" "$C"
PROJ="$SRV/home/bpfake/BeanPool-Test"; rm -rf "$SRV/home"; mkdir -p "$PROJ"
awk '{print} /^ *- "8443:8443"/ {print "      - \"0.0.0.0:9443:8443\""}' "$COMPOSE_SRC" > "$PROJ/docker-compose.yml"
cell_script "$C/remote-0.sh" "$PROJ" "$C/cell.sh"
out=$(bash "$C/cell.sh" 2>&1)
assert "a port on 0.0.0.0: no override" "$([ -e "$PROJ/docker-compose.override.yml" ] && echo there || echo absent)" "absent"
assert "and one loud line naming the node" "$(echo "$out" | grep -c '^🛑 test: NOT TOLD ITS PORTS ARE ON 127.0.0.1')" "1"
assert "and the line it could not accept" "$(echo "$out" | grep -c 'a port not on 127.0.0.1:.*"0.0.0.0:9443:8443"')" "1"
assert "and the step still runs to its end, where the node starts" "$(echo "$out" | tail -1)" "STEP-END"
assert "and the server is not told, as compose reads the folder" "$(published "$PROJ" | tail -1)" "env="
# An override already in the folder (the repo tracks none): never replaced, never added to, and the node is told nothing.
cp "$COMPOSE_SRC" "$PROJ/docker-compose.yml"
printf 'services:\n  beanpool-node:\n    environment:\n      - SOMETHING_ELSE=1\n' > "$PROJ/docker-compose.override.yml"
before=$(sum "$PROJ/docker-compose.override.yml")
out=$(bash "$C/cell.sh" 2>&1)
assert "an override that came with the code is left exactly as it was" "$(sum "$PROJ/docker-compose.override.yml")" "$before"
assert "and the node is not told, and the step still ends" "$(echo "$out" | grep -c 'NOT TOLD')|$(echo "$out" | tail -1)" "1|STEP-END"

echo ""
echo "--- the repo's docker-compose.yml reformatted, its ports list at the key's own indent ---"
# YAML's compact form (`ports:` then `- "80:8080"` straight below it), as a formatter may write it. The same test line.
rm -rf "$SRV/home"; mkdir -p "$PROJ"
sed -E 's/^      - "([0-9]+:[0-9]+)"/    - "\1"/' "$COMPOSE_SRC" > "$PROJ/docker-compose.yml"
assert "the reformat put the four port lines at the indent of ports:" "$(grep -cE '^    - "[0-9]+:[0-9]+"' "$PROJ/docker-compose.yml")|$(grep -cE '^    ports:$' "$PROJ/docker-compose.yml")" "4|1"
out=$(bash "$C/cell.sh" 2>&1)
assert "every port on 127.0.0.1, and the node told, as compose reads the folder" "$(published "$PROJ" | tr '\n' ' ')" \
  "$(expected_published "80:8080=8082:8080 443:8443=8446:8443 8080:8080=- 8443:8443=-" "127.0.0.1:" yes | tr '\n' ' ')"
assert "and the step ran to its end" "$(echo "$out" | tail -1)" "STEP-END"

echo ""
echo "--- a 7th field deploy.sh does not know stops before any server is contacted ---"
for bad in "Loopback" "loopbak" "loopback:extra"; do
  C="$SB/cap-bad-$bad"
  deploy_capture "1:test:loopback-guard.invalid:test.loopback-guard.invalid:bpfake:BeanPool-Test:$bad" "$C"
  rc=$?
  assert "'$bad': deploy.sh stops (exit 1), saying so" "$rc|$(grep -c 'has a 7th field deploy.sh does not know' "$C/deploy.log")" "1|1"
  assert "'$bad': no ssh or scp was run" "$(cat "$C/ssh-args.log" "$C/scp-args.log" 2>/dev/null | wc -l | tr -d ' ')" "0"
done
C="$SB/cap-blank"
deploy_capture "1:test:loopback-guard.invalid:test.loopback-guard.invalid:bpfake:BeanPool-Test:" "$C"
rc=$?
assert "an empty 7th field (a trailing colon) is no field: deployed as always" "$rc|$(grep -c 'ports on 127.0.0.1' "$C/deploy.log")" "0|0"

echo ""
echo "--- the helpers: one table of compose layouts ---"
# shellcheck source=deploy-lib.sh
. "$DEPLOY_LIB"
sudo() { "$@"; }   # write_loopback_override reads a .env through sudo, as on the servers
if ! declare -F ports_on_loopback >/dev/null; then
  assert "deploy-lib.sh has ports_on_loopback, compose_ports_all_loopback and write_loopback_override" "missing" "present"
else
  # Each row: `@@ <rc> <compose> <flags> | <name>`, then the file. {L} marks where the rewrite must put 127.0.0.1:, so the
  # file before is the text without {L} and the file after is the text with 127.0.0.1: there. <rc> is what ports_on_loopback
  # returns (0 = every port on 127.0.0.1, and the server may be told so). <compose> is how `docker compose config` reads the
  # file after (closed: every port of every service has host_ip 127.0.0.1, or there is none; open: one has another address
  # or none, or a service shares the host's network; invalid: compose refuses the file, so nothing starts from it).
  # Flags: crlf (every line ends in CR LF), or -. The folder compose reads also holds other.yml, a service with port 80
  # open on every address, for the rows that pull it in.
  # THE INVARIANT, row by row: rc 0 only where compose reads closed or invalid, never open.
  ROWS_FILE="$SB/rows.txt"
  cat > "$ROWS_FILE" << 'ROWS'
@@ 0 closed - | indented list: quoted, single-quoted, bare, /udp and a range, with a comment
services:
  a:
    image: x
    ports:
      - "{L}80:8080"   # web
      - '{L}53:53/udp'
      - {L}9000-9002:9000-9002
    restart: unless-stopped
@@ 0 closed - | compact list (at the key's own indent): quoted, single-quoted, bare, /udp and a range, with a comment
services:
  a:
    image: x
    ports:
    - "{L}80:8080"   # web
    - '{L}53:53/udp'
    - {L}9000-9002:9000-9002
    restart: unless-stopped
@@ 0 closed - | compact list as the last key of a service, then a service with an indented list
services:
  a:
    image: x
    ports:
    - "{L}80:8080"
  b:
    image: x
    ports:
      - "{L}81:8081"
@@ 0 closed - | compact list with a comment line and a blank line between its items
services:
  a:
    image: x
    ports:
    - "{L}80:8080"
    # the next one is for HTTPS

    - "{L}443:8443"
    volumes:
    - ./data:/data
@@ 0 closed - | compact list under a quoted key
services:
  a:
    image: x
    "ports":
    - "{L}80:8080"
@@ 0 closed - | indented list, every port already on 127.0.0.1
services:
  a:
    image: x
    ports:
      - "127.0.0.1:80:8080"
@@ 0 closed - | compact list, every port already on 127.0.0.1
services:
  a:
    image: x
    ports:
    - "127.0.0.1:80:8080"
    - 127.0.0.1:443:8443
@@ 0 closed - | a compact list in an anchored block that a service merges in
x-common: &common
  ports:
  - "{L}80:8080"
services:
  a:
    image: x
    <<: *common
@@ 0 closed - | the build's own network: host, as the repo's file has it
services:
  a:
    image: x
    build:
      context: .
      network: host
    ports:
      - "{L}80:8080"
@@ 0 invalid - | no ports at all (an empty key, which compose refuses)
services:
  a:
    image: x
    ports:
    restart: unless-stopped
@@ 0 closed - | an empty inline list
services:
  a:
    image: x
    ports: []
@@ 0 closed - | the word ports in a comment
# ports: ["80:8080"]
services:
  a:
    image: x # no ports here
@@ 1 open - | indented list with one port on 0.0.0.0 (the bare ones still gain 127.0.0.1:)
services:
  a:
    image: x
    ports:
      - "{L}80:8080"
      - "0.0.0.0:443:8443"
      - {L}8080:8080
@@ 1 open - | compact list with one port on 0.0.0.0 (the bare ones still gain 127.0.0.1:)
services:
  a:
    image: x
    ports:
    - "{L}80:8080"
    - "0.0.0.0:443:8443"
    - {L}8080:8080
@@ 1 open - | indented list with a container port alone (a random port on every address)
services:
  a:
    image: x
    ports:
      - "{L}80:8080"
      - "8443"
@@ 1 open - | compact list with a container port alone (a random port on every address)
services:
  a:
    image: x
    ports:
    - "{L}80:8080"
    - "8443"
@@ 1 open - | a port on [::]
services:
  a:
    image: x
    ports:
      - "[::]:80:8080"
@@ 1 open - | indented long syntax
services:
  a:
    image: x
    ports:
      - target: 8080
        published: 80
@@ 1 open - | compact long syntax
services:
  a:
    image: x
    ports:
    - target: 8080
      published: 80
@@ 1 open - | indented dash with its value on the next line
services:
  a:
    image: x
    ports:
      -
        "80:8080"
@@ 1 open - | compact dash with its value on the next line
services:
  a:
    image: x
    ports:
    -
      "80:8080"
@@ 1 open - | an inline list
services:
  a:
    image: x
    ports: ["80:8080"]
@@ 1 open - | a flow sequence on the line after the key
services:
  a:
    image: x
    ports:
      ["80:8080"]
@@ 1 open - | a port from a variable
services:
  a:
    image: x
    ports:
      - "${P:-80}:8080"
@@ 1 open - | an alias for the whole list
x-ports: &p
  - "80:8080"
services:
  a:
    image: x
    ports: *p
@@ 1 closed - | a !override tag on the list (the rewrite still reaches its items)
services:
  a:
    image: x
    ports: !override
      - "{L}80:8080"
@@ 1 open - | ports in a flow mapping
services:
  a: {image: x, ports: ["80:8080"]}
@@ 1 open - | ports as an explicit key
services:
  a:
    image: x
    ? ports
    : - "80:8080"
@@ 1 open - | ports spelled with an escape in a quoted key
services:
  a:
    image: x
    "p\x6Frts":
      - "80:8080"
@@ 1 open crlf | every line ending in CR LF
services:
  a:
    image: x
    ports:
      - "80:8080"
@@ 1 closed - | a random port on 127.0.0.1 (127.0.0.1::8080), a form the check does not take
services:
  a:
    image: x
    ports:
      - "127.0.0.1::8080"
@@ 1 open - | host networking
services:
  a:
    image: x
    network_mode: host
@@ 1 open - | host networking in a flow mapping
services:
  a: {image: x, network_mode: host}
@@ 1 open - | the host's network joined through networks:
services:
  a:
    image: x
    networks:
      - hostnet
networks:
  hostnet:
    name: host
    external: true
@@ 1 open - | the host's network named through a variable
services:
  a:
    image: x
    networks:
      - n
networks:
  n:
    name: ${N:-host}
    external: true
@@ 1 open - | ports from another file (extends)
services:
  a:
    image: x
    extends:
      file: other.yml
      service: o
@@ 1 open - | ports from another file (extends in a flow mapping)
services:
  a: {image: x, extends: {file: other.yml, service: o}}
@@ 1 open - | ports from another file (include)
include:
  - other.yml
services:
  a:
    image: x
@@ 0 invalid - | network: host on a service, which compose refuses (the check lets it by: nothing starts)
services:
  a:
    image: x
    network: host
    ports:
      - "{L}80:8080"
@@ 1 open - | ports in a flow mapping, behind a ' #' inside a quoted value
services:
  beanpool-node: { image: "nginx #", ports: ["8082:8080"] }
@@ 1 open - | host networking in a flow mapping, behind a ' #' inside a quoted value
services:
  beanpool-node: { image: 'nginx #', network_mode: host }
@@ 1 open - | the host's network named through a variable in a flow mapping
services:
  beanpool-node:
    image: nginx
    ports:
      - "{L}8082:8080"
    networks: [h]
networks: { h: { external: true, name: "${N:-host}" } }
@@ 1 open - | the host's network named through a variable on the line after name:
services:
  beanpool-node:
    image: nginx
    ports:
      - "{L}8082:8080"
    networks:
      - h
networks:
  h:
    external: true
    name:
      "${N:-host}"
@@ 1 open - | the host's network named through a variable behind an explicit ? name
services:
  beanpool-node:
    image: nginx
    ports:
      - "{L}8082:8080"
    networks:
      - h
networks:
  h:
    external: true
    ? name
    : "${N:-host}"
@@ 0 closed - | a variable in image: and in environment items, indented and compact, as the repo's file has them
services:
  a:
    image: ghcr.io/x/y:${TAG:-latest}
    ports:
      - "{L}80:8080"
    environment:
      - A=${A:-}
      - B=--x=${B:-512} --y=/data --z
  b:
    image: x
    environment:
    - C=${C:-}
@@ 1 closed - | a variable anywhere else (a volume), which the check does not read
services:
  a:
    image: x
    ports:
      - "{L}80:8080"
    volumes:
      - ${D:-./data}:/data
@@ 1 closed - | a value on the line after its key, which the check does not read
services:
  a:
    image:
      x
    ports:
      - "{L}80:8080"
@@ 1 closed - | a block scalar, which the check does not read
services:
  a:
    image: x
    command: |
      run
    ports:
      - "{L}80:8080"
@@ 0 invalid - | an empty file
ROWS
  # The repo's own docker-compose.yml, as it is: every port gains 127.0.0.1: and it passes, as the deploy cells above say.
  { echo "@@ 0 closed - | the repo's own docker-compose.yml"; sed -E 's/^( *- ")([0-9]+:[0-9]+")/\1{L}\2/' "$COMPOSE_SRC"; } >> "$ROWS_FILE"
  # Read the rows into arrays.
  R_RC=(); R_CV=(); R_FL=(); R_NAME=(); R_BODY=(); n=-1
  while IFS= read -r l; do
    if [[ "$l" == "@@ "* ]]; then
      n=$((n+1)); read -r _ hrc hcv hfl _ <<< "${l%% | *}"; R_RC[$n]=$hrc; R_CV[$n]=$hcv; R_FL[$n]=$hfl; R_NAME[$n]=${l#* | }; R_BODY[$n]=""
    else
      R_BODY[$n]+="$l"$'\n'
    fi
  done < "$ROWS_FILE"
  F="$SB/ports.yml"; CDIR="$SB/compose-table"; mkdir -p "$CDIR"
  printf '%s\n' 'services:' '  o:' '    image: x' '    ports:' '      - "80:8080"' > "$CDIR/other.yml"
  # compose_reads <file>: closed, open or invalid, as `docker compose config` reads that file beside other.yml.
  compose_reads() {
    local json
    cp "$1" "$CDIR/docker-compose.yml"
    if ! json=$(cd "$CDIR" && docker compose -p loopbacktable config --format json 2>/dev/null); then echo invalid; return; fi
    printf '%s' "$json" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const c = JSON.parse(s); let open = false;
        for (const svc of Object.values(c.services || {})) {
          if (svc.network_mode && svc.network_mode !== "none") open = true;
          for (const p of svc.ports || []) if (p.host_ip !== "127.0.0.1") open = true;
        }
        for (const net of Object.values(c.networks || {})) if (net.name === "host") open = true;
        console.log(open ? "open" : "closed");
      });'
  }
  told_while_open=""
  for i in $(seq 0 "$n"); do
    before="$SB/row-before.yml"; want="$SB/row-want.yml"
    printf '%s' "${R_BODY[$i]}" | sed 's/{L}//g' > "$before"
    printf '%s' "${R_BODY[$i]}" | sed 's/{L}/127.0.0.1:/g' > "$want"
    if [ "${R_FL[$i]}" = crlf ]; then
      for x in "$before" "$want"; do awk '{printf "%s\r\n", $0}' "$x" > "$x.crlf" && mv "$x.crlf" "$x"; done
    fi
    cp "$before" "$F"
    ports_on_loopback "$F" > "$SB/why" 2>&1; rc=$?
    lbl="${R_NAME[$i]}"
    assert "$lbl: $([ "${R_RC[$i]}" = 0 ] && echo 'every port on 127.0.0.1' || echo 'refused')" "$rc" "${R_RC[$i]}"
    assert "$lbl: the file after, byte for byte" "$(sum "$F")" "$(sum "$want")"
    [ "$rc" = 0 ] || assert "$lbl: names the line it refused" "$(grep -cE '^   line [0-9]+: ' "$SB/why" | awk '{print ($1 > 0) ? "yes" : "no"}')" "yes"
    cp "$F" "$SB/row-once.yml"
    ports_on_loopback "$F" > /dev/null 2>&1; rc2=$?
    assert "$lbl: a second run agrees and changes nothing" "$rc2|$(sum "$F")" "$rc|$(sum "$SB/row-once.yml")"
    if [ "$HAVE_COMPOSE" = "1" ]; then
      cv=$(compose_reads "$F")
      assert "$lbl: docker compose reads the file after as ${R_CV[$i]}" "$cv" "${R_CV[$i]}"
      if [ "$rc" = 0 ] && [ "$cv" = open ]; then told_while_open+="'$lbl' "; fi
    fi
  done
  assert "the table read every row" "$((n+1))" "$(grep -c '^@@ ' "$ROWS_FILE")"
  if [ "$HAVE_COMPOSE" = "1" ]; then
    assert "THE INVARIANT: no row passes that docker compose reads as open" "$told_while_open" ""
  fi
  # The two awks end a ports list by the same rule, word for word (the rewrite must reach every line the check reads).
  assert "both awks end a ports list by the same rule" \
    "$(grep -cF '(indent_of(code) < portsind || (indent_of(code) == portsind && code !~ /^[ \t]*-/))) inports = 0' "$DEPLOY_LIB")" "2"
  rm -f "$F"
  assert "a missing file is refused" "$(ports_on_loopback "$F" > /dev/null 2>&1; echo $?)" "1"

  echo ""
  echo "--- the override, and the folder compose starts from ---"
  rm -rf "$SB/ov"; mkdir -p "$SB/ov"
  assert "write_loopback_override writes exactly the one variable" "$(write_loopback_override "$SB/ov" && cat "$SB/ov/docker-compose.override.yml")" "$OVERRIDE_WANT"
  assert "and leaves no temp file" "$(ls -A "$SB/ov" | tr '\n' ' ')" "docker-compose.override.yml "
  assert "a second write refuses to replace it" "$(write_loopback_override "$SB/ov" > /dev/null; echo $?)" "1"
  for other in compose.yaml compose.yml docker-compose.yaml compose.override.yml compose.override.yaml docker-compose.override.yaml; do
    rm -rf "$SB/ov"; mkdir -p "$SB/ov"; printf 'services: {}\n' > "$SB/ov/$other"
    assert "another compose file ($other) in the folder: refused, no override" \
      "$(write_loopback_override "$SB/ov" > /dev/null; echo $?)|$(ls -A "$SB/ov" | tr '\n' ' ')" "1|$other "
  done
  rm -rf "$SB/ov"; mkdir -p "$SB/ov"
  assert "COMPOSE_FILE set where compose starts (sudo -E keeps it): refused, no override" \
    "$(COMPOSE_FILE=docker-compose.yml:more.yml; export COMPOSE_FILE; write_loopback_override "$SB/ov" > /dev/null; echo $?)|$(ls -A "$SB/ov" | tr '\n' ' ')" "1|"
  rm -rf "$SB/ov"; mkdir -p "$SB/ov"; printf 'NODE_PROFILE=\nCOMPOSE_FILE=docker-compose.yml:more.yml\n' > "$SB/ov/.env"
  assert "a .env that names COMPOSE_FILE: refused, no override" \
    "$(write_loopback_override "$SB/ov" > /dev/null; echo $?)|$(ls -A "$SB/ov" | tr '\n' ' ')" "1|.env "
  rm -rf "$SB/ov"; mkdir -p "$SB/ov/.env"
  assert "a .env it cannot read: refused, no override" \
    "$(write_loopback_override "$SB/ov" > /dev/null 2>&1; echo $?)|$(ls -A "$SB/ov" | tr '\n' ' ')" "1|.env "
  rm -rf "$SB/ov"; mkdir -p "$SB/ov"; printf 'NODE_PROFILE=\nTRUSTED_PROXIES=docker-host\n' > "$SB/ov/.env"
  assert "a .env without COMPOSE_FILE: written" \
    "$(write_loopback_override "$SB/ov" > /dev/null; echo $?)|$(ls -A "$SB/ov" | tr '\n' ' ')" "0|.env docker-compose.override.yml "
  assert "the repo tracks no other compose file that a node's folder would then hold" \
    "$(git -C "$ROOT" ls-files compose.yaml compose.yml docker-compose.yaml compose.override.yml compose.override.yaml docker-compose.override.yaml | wc -l | tr -d ' ')" "0"
  if [ "$HAVE_COMPOSE" = "1" ]; then
    # Why the folder is checked: compose starts from compose.yaml over docker-compose.yml, and still reads our override.
    rm -rf "$SB/ov"; mkdir -p "$SB/ov"
    printf '%s\n' 'services:' '  beanpool-node:' '    image: x' '    ports:' '      - "127.0.0.1:80:8080"' > "$SB/ov/docker-compose.yml"
    printf '%s\n' 'services:' '  beanpool-node:' '    image: x' '    ports:' '      - "80:8080"' > "$SB/ov/compose.yaml"
    printf '%s\n' "$OVERRIDE_WANT" > "$SB/ov/docker-compose.override.yml"
    assert "measured: beside a compose.yaml, compose starts from it, port open, and reads the override (refused above)" \
      "$(published "$SB/ov" | tr '\n' ' ')" "80:8080 env=yes "
  fi

  for l in "1:n:h:d:u:F" "1:n:h:d:u:F:"; do
    assert "target_loopback_field '$l' is no field" "$(target_loopback_field "$l"; echo "|$?")" "|0"
  done
  for l in "1:n:h:d:u:F:loopback" "1:n:h:d:u:F:loopback "; do
    assert "target_loopback_field '$l' is loopback" "$(target_loopback_field "$l"; echo "|$?")" "loopback|0"
  done
  for l in "1:n:h:d:u:F:Loopback" "1:n:h:d:u:F:yes" "1:n:h:d:u:F:loopback:more"; do
    assert "target_loopback_field '$l' is refused" "$(target_loopback_field "$l" > /dev/null; echo $?)" "1"
  done
fi

echo ""
echo "$passed/$run passed"
[ "$passed" = "$run" ] || exit 1
