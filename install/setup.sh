#!/bin/bash
# Starts a BeanPool community on a fresh rented server (Ubuntu 22.04 or later), as root:
#
#     curl -fsSL https://raw.githubusercontent.com/beanpool-org/beanpool/main/install/setup.sh | bash
#
# The same two lines (#!/bin/bash, then that one) go in the "user data" or "startup script" box most hosts show when you
# make a server, and it then runs by itself on the first start. What it does, in order:
#   1. adds 2 GB of swap on a server with under 2 GB of memory and no swap, which can otherwise run out while it starts;
#   2. installs Docker from Ubuntu's own packages, unless it is there already, with live-restore on;
#   3. fetches install/docker-compose.yml into /opt/beanpool, pulls the published image of the latest release, starts it;
#   4. waits for the one-time claim code and prints the line that shows it. It never shows or uses the code itself: what
#      a startup script prints is kept in the server's log.
# A server that already has a BeanPool community is left exactly as it is. Nothing is sent to the BeanPool project.
set -euo pipefail

DIR=/opt/beanpool
COMPOSE_URL="${BEANPOOL_COMPOSE_URL:-https://raw.githubusercontent.com/beanpool-org/beanpool/main/install/docker-compose.yml}"
MEMINFO="${BEANPOOL_MEMINFO:-/proc/meminfo}" # another file in the install test

say() { echo "BeanPool: $*"; }
die() { echo "BeanPool: $*" >&2; exit 1; }

add_swap() {
    local mem swap
    mem=$(awk '/^MemTotal:/ {print $2}' "$MEMINFO")
    swap=$(awk '/^SwapTotal:/ {print $2}' "$MEMINFO")
    if [ "$mem" -ge 1900000 ] || [ "$swap" -gt 0 ] || [ -e /swapfile ]; then return 0; fi
    say "adding 2 GB of swap."
    if fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
        echo '/swapfile none swap sw 0 0' >> /etc/fstab
    else
        rm -f /swapfile
        say "could not add swap; carrying on without it."
    fi
}

install_docker() {
    if docker compose version >/dev/null 2>&1; then return 0; fi
    . /etc/os-release
    [ "${ID:-}" = ubuntu ] || die "Docker is not installed, and this script installs it on Ubuntu only. Choose Ubuntu 24.04, or install Docker with Compose and run this again."
    # Docker can then restart, or take a patch update, without stopping the community. Only where no Docker has settings yet.
    if ! command -v docker >/dev/null 2>&1 && [ ! -e /etc/docker/daemon.json ]; then
        mkdir -p /etc/docker
        echo '{"live-restore": true}' > /etc/docker/daemon.json
    fi
    say "installing Docker."
    export DEBIAN_FRONTEND=noninteractive
    apt-get -o DPkg::Lock::Timeout=300 update -qq </dev/null
    if command -v docker >/dev/null 2>&1; then
        apt-get -o DPkg::Lock::Timeout=300 install -y -qq docker-compose-v2 </dev/null
    else
        apt-get -o DPkg::Lock::Timeout=300 install -y -qq docker.io docker-compose-v2 </dev/null
    fi
    docker compose version >/dev/null 2>&1 || die "Docker did not install. The lines above say why."
}

# This server's public IPv4 address, or words to put it in place of: read from its own network card, nothing is asked.
own_ip() {
    local ip
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1) || true
    case "$ip" in
        ''|10.*|127.*|169.254.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*|100.6[4-9].*|100.[7-9][0-9].*|100.1[01][0-9].*|100.12[0-7].*) echo "THE-SERVER'S-IP-ADDRESS" ;;
        *) echo "$ip" ;;
    esac
}

main() {
    [ "$(id -u)" = 0 ] || die "run this as root (put sudo before bash). Nothing was changed."
    export HOME="${HOME:-/root}" # a startup script may have none
    if [ -e "$DIR/data/state.db" ]; then
        say "this server already has a community, in $DIR. Nothing was changed."
        return 0
    fi
    # A compose file of ours with no database is this script stopped part-way: it carries on.
    if [ ! -e "$DIR/docker-compose.yml" ] && command -v docker >/dev/null 2>&1 && docker ps -a --format '{{.Image}}' 2>/dev/null | grep -q 'beanpool-node'; then
        die "this server already runs a BeanPool community somewhere else. Nothing was changed."
    fi

    add_swap
    install_docker

    mkdir -p "$DIR"
    cd "$DIR"
    curl -fsSL --retry 5 --retry-connrefused -o docker-compose.yml.new "$COMPOSE_URL"
    mv docker-compose.yml.new docker-compose.yml
    say "downloading and starting the community."
    docker compose pull -q </dev/null
    docker compose up -d </dev/null

    say "waiting for the claim code (up to 5 minutes)."
    local i
    for i in $(seq 60); do
        if docker exec beanpool-node test -f /data/claim-code.txt </dev/null 2>/dev/null; then
            say "ready. To become its owner, type this in the server's terminal and scan the QR code with your phone:"
            echo
            echo "    docker exec -it beanpool-node beanpool claim --ip $(own_ip)"
            echo
            return 0
        fi
        sleep 5
    done
    die "no claim code after 5 minutes. The server's log says why: docker logs beanpool-node"
}

# The last line, so a download cut short runs nothing.
main "$@"
