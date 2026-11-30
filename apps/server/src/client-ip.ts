/**
 * The address of the person on the other end of a request — what every IP-keyed limiter must key on.
 *
 * A node sees requests arrive three ways:
 *   - Tunnel mode: cloudflared opens every connection, so the socket peer is cloudflared for the whole community:
 *     loopback when the server runs it in this container (services/tunnel-connector.ts, every .beanpool.org name the
 *     registrar gives), or Docker's bridge gateway when it runs on the host and dials localhost:<published port>. The
 *     member's address is in CF-Connecting-IP, which Cloudflare's edge sets and overwrites (a client cannot choose it).
 *   - Direct mode behind Cloudflare's proxy (the registrar creates proxied A records): the socket peer is a
 *     Cloudflare edge address, shared by everyone near the same data centre. Again CF-Connecting-IP names the member.
 *   - Truly direct (LAN node, or someone reaching the origin IP): the socket peer IS the client.
 *
 * Forwarding headers are believed ONLY from a peer that is known to set them honestly. From anyone else they
 * are the client's own words: honouring them would let one client present a fresh address per request and
 * never be throttled. Koa's `ctx.ip` under `app.proxy = true` is the leftmost X-Forwarded-For from ANY peer,
 * so it must never feed a limiter.
 *
 * Trusted peers, and nothing else (security inventory 17 Nov 2026, risk 5):
 *   - loopback: only a program inside this container (cloudflared run by this server among them) has that source;
 *   - TRUSTED_PROXIES: the operator's own proxies, by their own IPs or CIDRs, comma-separated (a reverse proxy on
 *     another host, or in another container at an address pinned to it: Docker can hand a container a different address
 *     each time it starts or is recreated, and whoever gets the old one would be believed);
 *   - the machine Docker runs on, through this container's default gateway, for a tunnel or web server there that dials
 *     127.0.0.1:<published port>: only once the ports are published on 127.0.0.1 alone, since with them open on every
 *     address whoever reaches one over IPv6 (Docker's port proxy hands it on from the gateway) or from a neighbouring
 *     container arrives from there too and could name any address it likes. Nothing inside a container can see where its
 *     ports are published, so the file that publishes them says so beside them: BEANPOOL_PORTS_ON_LOOPBACK=yes in the
 *     same docker-compose.override.yml (updates keep it). docker-compose.yml never passes that variable on from .env, so
 *     it can only sit next to the ports it describes, and the trust goes with them when the override does (the operator
 *     manual, Rate limits). TRUSTED_PROXIES=docker-host says the same from .env, for a host whose ports are published so
 *     in a file that updates replace (deploy.sh's), where an override would not stay. An edit to docker-compose.yml goes
 *     with the next update, and daemon.json's "ip" covers only Docker's default bridge, which this container is not on;
 *   - Cloudflare's published edge ranges — trusted for CF-Connecting-IP only, never for X-Forwarded-For, which
 *     Cloudflare passes through with the client's own entries still in it.
 * Never "any private subnet" of this machine, and never the bridge gateway by default (nothing set: a server reached
 * through its own .beanpool.org name, straight over the internet or through Cloudflare's proxy never arrives from it):
 * Docker's port proxy hands on an IPv6 visitor from the gateway, and a neighbour on beanpool-shared is on a private subnet.
 */
import net from 'node:net';
import type Koa from 'koa';
import { logAddressTag } from './log-address.js';
import { defaultGateways } from './default-gateways.js';

// https://www.cloudflare.com/ips-v4 and /ips-v6, fetched 2026-09-19.
const CLOUDFLARE_V4 = [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
    '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
    '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];
const CLOUDFLARE_V6 = [
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
    '2a06:98c0::/29', '2c0f:f248::/32',
];

const cloudflareEdge = new net.BlockList();
for (const c of CLOUDFLARE_V4) addCidr(cloudflareEdge, c);
for (const c of CLOUDFLARE_V6) addCidr(cloudflareEdge, c);

function addCidr(list: net.BlockList, entry: string): boolean {
    const [addr, bits] = entry.trim().split('/');
    const a = normalizeIp(addr);
    const family = net.isIP(a);
    if (!family) return false;
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) {
        list.addAddress(a, type);
        return true;
    }
    const prefix = Number(bits);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > (family === 6 ? 128 : 32)) return false;
    list.addSubnet(a, prefix, type);
    return true;
}

/** Strip the IPv4-mapped IPv6 prefix and any zone id, so one address has one spelling. */
export function normalizeIp(addr: string | undefined | null): string {
    if (!addr) return '';
    let a = String(addr).trim();
    if (a.toLowerCase().startsWith('::ffff:') && net.isIPv4(a.slice(7))) a = a.slice(7);
    const zone = a.indexOf('%');
    if (zone !== -1) a = a.slice(0, zone);
    return a;
}

function inList(list: net.BlockList, ip: string): boolean {
    const family = net.isIP(ip);
    if (!family) return false;
    return list.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

export interface TrustConfig {
    loopback: boolean;
    cloudflare: boolean;
    /** This container's default gateway, the machine Docker runs on: BEANPOOL_PORTS_ON_LOOPBACK, or TRUSTED_PROXIES=docker-host (above). */
    dockerHost: boolean;
    extra: string[];
}

/** The TRUSTED_PROXIES word for the machine Docker runs on (above). */
export const DOCKER_HOST_ENTRY = 'docker-host';

/** What the override that publishes the ports on 127.0.0.1 sets beside them (above); docker-compose.yml never passes it from .env. */
export const PORTS_ON_LOOPBACK_ENV = 'BEANPOOL_PORTS_ON_LOOPBACK';

/** Whether the file that publishes the ports says they are on 127.0.0.1 alone: yes, true or 1, nothing else. */
export function portsOnLoopback(env: NodeJS.ProcessEnv = process.env): boolean {
    return /^(?:yes|true|1)$/i.test((env[PORTS_ON_LOOPBACK_ENV] || '').trim());
}

function defaultTrustConfig(): TrustConfig {
    const entries = (process.env.TRUSTED_PROXIES || '').split(',').map(s => s.trim()).filter(Boolean);
    const dockerHost = portsOnLoopback() || entries.some(e => e.toLowerCase() === DOCKER_HOST_ENTRY);
    const extra = entries.filter(e => e.toLowerCase() !== DOCKER_HOST_ENTRY);
    return { loopback: true, cloudflare: true, dockerHost, extra };
}

let trustConfig: TrustConfig = defaultTrustConfig();
let localProxies: net.BlockList | null = null;

function isPrivate(ip: string): boolean {
    if (net.isIPv4(ip)) {
        const [o1, o2] = ip.split('.').map(Number);
        return o1 === 10 || (o1 === 172 && o2 >= 16 && o2 <= 31) || (o1 === 192 && o2 === 168);
    }
    return /^f[cd][0-9a-f]{2}:/i.test(ip); // unique-local; link-local is never a proxy hop here
}

function buildLocalProxies(): net.BlockList {
    const list = new net.BlockList();
    if (trustConfig.loopback) {
        list.addSubnet('127.0.0.0', 8, 'ipv4');
        list.addAddress('::1', 'ipv6');
    }
    for (const e of trustConfig.extra) {
        if (!addCidr(list, e)) console.warn(`[client-ip] ignoring TRUSTED_PROXIES entry "${e}" (not an IP, a CIDR or ${DOCKER_HOST_ENTRY})`);
    }
    return list;
}

function localProxyList(): net.BlockList {
    if (!localProxies) localProxies = buildLocalProxies();
    return localProxies;
}

/** A peer whose CF-Connecting-IP and X-Forwarded-For are believed: loopback, TRUSTED_PROXIES, and with the ports on
 *  loopback (or docker-host) the default gateway (read as default-gateways.ts reads it, so a network attached after the
 *  start counts). */
export function isTrustedProxy(peer: string | undefined): boolean {
    const ip = normalizeIp(peer);
    if (!ip) return false;
    if (inList(localProxyList(), ip)) return true;
    return trustConfig.dockerHost && net.isIPv4(ip) && defaultGateways().has(ip);
}

/**
 * Who this server believes, in words, for the start-up line in Docker's log (index.ts; design
 * scratch/fable-design/DESIGN-proxy-trust-safe-default-fable.md, P1): the one place an owner can read it without waiting for a
 * visitor. Names the setting that made Docker's gateway believed, the TRUSTED_PROXIES entries taken (the owner's own
 * proxies, never a visitor's address) and how many could not be read, and, while the gateway is not believed, the one fix.
 * Says the https rule too (forwarded-host.ts maySayScheme), which is looser on purpose so that it never takes a server dark.
 */
export function trustInWords(): string {
    const listed: string[] = [];
    let unreadable = 0;
    for (const e of trustConfig.extra) {
        if (addCidr(new net.BlockList(), e)) listed.push(e.trim()); else unreadable++;
    }
    const believed = [
        trustConfig.loopback ? "this server's own tunnel (inside its container)" : null,
        listed.length ? `the proxies TRUSTED_PROXIES lists (${listed.join(', ')})` : null,
        trustConfig.cloudflare ? "Cloudflare's edge, for CF-Connecting-IP only" : null,
    ].filter(Boolean);
    const gateway = trustConfig.dockerHost
        ? `Docker's gateway: believed (${portsOnLoopback() ? `${PORTS_ON_LOOPBACK_ENV}=yes` : `TRUSTED_PROXIES=${DOCKER_HOST_ENTRY}`}), for a tunnel or web server on this machine.`
        : "Docker's gateway: not believed, so everyone reached through a tunnel or web server on this machine shares one set of limits.";
    const ignored = unreadable === 0 ? ''
        : unreadable === 1 ? ` 1 TRUSTED_PROXIES entry is not an IP, a CIDR or ${DOCKER_HOST_ENTRY}, and is ignored.`
            : ` ${unreadable} TRUSTED_PROXIES entries are not an IP, a CIDR or ${DOCKER_HOST_ENTRY}, and are ignored.`;
    const fix = trustConfig.dockerHost ? '' : ' A tunnel or web server on this machine? See the operator manual, Rate limits: Behind a proxy or tunnel of your own.';
    return `Visitors' addresses are believed from: ${believed.join('; ') || 'nobody'}. ${gateway}${ignored}`
        + ' Whether a visitor came over https is also taken from any private address, since it decides only that sender\'s own answer:'
        + ' a proxy not named yet that says the visitor came over https is never sent round a redirect loop for not being named.'
        + fix;
}

function isCloudflareEdge(ip: string): boolean {
    return trustConfig.cloudflare && inList(cloudflareEdge, ip);
}

function header(headers: Record<string, string | string[] | undefined>, name: string): string {
    const v = headers[name];
    return Array.isArray(v) ? v[0] || '' : v || '';
}

/**
 * Peers that send forwarding headers we do not believe: most likely a self-hoster's reverse proxy on another host,
 * left out of TRUSTED_PROXIES. Behind one, every member has the proxy's address, so every per-address limiter
 * treats the whole community as one client. Remembered (by limiter key, newest last, at most MAX_FORWARDERS) so
 * the password brake can cap the wait it puts on everyone (password-brake.ts, 5), and warned about once.
 */
const FORWARDING_HEADERS = ['x-forwarded-for', 'x-real-ip', 'forwarded', 'cf-connecting-ip'];
const FORWARDER_MEMORY_MS = 24 * 60 * 60_000;
const MAX_FORWARDERS = 1024;
/** Limiter key → when it last forwarded, and whether the warning has been printed for it. */
const untrustedForwarders = new Map<string, { seen: number; warned: boolean }>();
let lastForwarderWarning = 0;

function noteUntrustedForwarder(ip: string): void {
    const key = limiterKeyForIp(ip);
    const now = Date.now();
    const entry = untrustedForwarders.get(key) ?? { seen: now, warned: false };
    entry.seen = now;
    untrustedForwarders.delete(key);
    untrustedForwarders.set(key, entry);
    if (untrustedForwarders.size > MAX_FORWARDERS) untrustedForwarders.delete(untrustedForwarders.keys().next().value!);
    // Marked warned only when the warning is printed: a peer first seen while the warnings are rate-limited (a
    // scanner sending X-Forwarded-For just used the last one) is warned about on its next request after that.
    if (!entry.warned && now - lastForwarderWarning > 10 * 60_000) {
        lastForwarderWarning = now;
        entry.warned = true;
        // Named by its daily keyed hash, never its address: this goes to stdout, which is Docker's log (log-address.ts).
        // From Docker's bridge gateway it is a tunnel or web server on the host (or anyone Docker's port proxy hands on).
        // `docker compose up -d`, not a restart: a restart keeps the environment the container was made with.
        const fix = defaultGateways().has(ip)
            ? `If that is a tunnel (cloudflared) or web server on the machine Docker runs on, publish the server's ports on 127.0.0.1 only in docker-compose.override.yml, with ${PORTS_ON_LOOPBACK_ENV}=yes beside them in the same file (updates keep it; never docker-compose.yml, which an update replaces), then run docker compose up -d (the operator manual, Rate limits: Behind a proxy or tunnel of your own)`
            : `If that is your reverse proxy, add its address to TRUSTED_PROXIES in the node's .env, then run docker compose up -d; a proxy in another container first needs an address that stays its own (the operator manual, Rate limits: Behind a proxy or tunnel of your own)`;
        console.warn(`[client-ip] A peer (${logAddressTag(key)}: its address, hashed with a key that changes daily) sent forwarding headers (X-Forwarded-For or similar) but is not a trusted proxy, so they are ignored and every request through it counts as coming from that one address. ${fix}; until then the members behind it share one set of rate limits and one admin-password brake.`);
    }
}

/**
 * Whether limiter key `key` is a peer that has recently forwarded for others without being trusted: one source
 * standing for many people. `now` is the caller's clock (the password brake passes its own).
 */
export function isSharedSourceKey(key: string, now = Date.now()): boolean {
    const seen = untrustedForwarders.get(key)?.seen;
    return seen !== undefined && now - seen <= FORWARDER_MEMORY_MS;
}

/**
 * Whether `addr` may stand for many people rather than one client: not an address, loopback, private or link-local,
 * one of our trusted proxies (one that sent no forwarding header), or a peer that has recently forwarded for others
 * without being trusted (isSharedSourceKey). Two requests from such an address say nothing about one network.
 */
export function standsForMany(addr: string | undefined | null): boolean {
    const ip = normalizeIp(addr);
    if (!net.isIP(ip)) return true;
    if (net.isIPv4(ip)) {
        const [o1, o2] = ip.split('.').map(Number);
        if (o1 === 127 || (o1 === 169 && o2 === 254)) return true;
    } else if (ip === '::1' || /^fe[89ab][0-9a-f]:/i.test(ip)) {
        return true;
    }
    return isPrivate(ip) || isTrustedProxy(ip) || isSharedSourceKey(limiterKeyForIp(ip));
}

/** Tests only. */
export function resetUntrustedForwardersForTests(): void {
    untrustedForwarders.clear();
    lastForwarderWarning = 0;
}

/**
 * The client's address for a request whose socket peer is `peer`.
 *
 * X-Forwarded-For is read right to left: each trusted proxy APPENDS the address it received from, so the
 * rightmost entry that is not itself one of our proxies is the first hop we can vouch for. Entries to the
 * left of it were written by the client and prove nothing.
 */
export function resolveClientIp(peer: string | undefined, headers: Record<string, string | string[] | undefined>): string {
    const socketIp = normalizeIp(peer) || 'unknown';
    const fromLocalProxy = isTrustedProxy(socketIp);
    if (!fromLocalProxy && !isCloudflareEdge(socketIp)) {
        if (FORWARDING_HEADERS.some(h => headers[h] !== undefined)) noteUntrustedForwarder(socketIp);
        return socketIp;
    }

    const cf = normalizeIp(header(headers, 'cf-connecting-ip'));
    if (net.isIP(cf)) return cf;
    if (!fromLocalProxy) return socketIp; // Cloudflare's own X-Forwarded-For carries the client's entries

    const hops = header(headers, 'x-forwarded-for').split(',').map(normalizeIp).filter(h => net.isIP(h));
    for (let i = hops.length - 1; i >= 0; i--) {
        if (!isTrustedProxy(hops[i])) return hops[i];
    }
    return hops[0] || socketIp;
}

/** The eight 16-bit groups of an IPv6 address, or null. Accepts `::` compression and a dotted IPv4 tail. */
function ipv6Groups(ip: string): number[] | null {
    if (net.isIP(ip) !== 6) return null;
    let s = ip.toLowerCase();
    const dotted = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) {
        const [a, b, c, d] = dotted[2].split('.').map(Number);
        s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    }
    const halves = s.split('::');
    const head = halves[0] ? halves[0].split(':') : [];
    const tail = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    const fill = halves.length > 1 ? 8 - head.length - tail.length : 0;
    const groups = [...head, ...Array(fill).fill('0'), ...tail].map(g => parseInt(g, 16));
    return groups.length === 8 && groups.every(g => g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * The bucket a limiter counts an address in. IPv4: the address itself. IPv6: its /64.
 *
 * An IPv6 subscriber is handed a whole /64 (at least), and every address in it is theirs to use: privacy
 * extensions rotate through it on their own, and anyone can pick a fresh one per request. Keyed on the full
 * /128, each request lands in an empty bucket and no per-address limiter ever says no. One /64 is one
 * subscriber, so that is the unit counted.
 *
 * Only bucket keys go through here. The address that is shown to an owner, or matched against an allowlist, stays
 * the full address from clientIp(). A log line carries neither, only a daily keyed hash of the key (log-address.ts).
 */
export function limiterKeyForIp(addr: string | undefined | null): string {
    const ip = normalizeIp(addr);
    if (net.isIPv4(ip)) return ip;
    const groups = ipv6Groups(ip);
    if (!groups) return ip || 'unknown';
    // An IPv4-mapped address in any spelling (the ::ffff: prefix is stripped above only in its dotted form).
    if (groups.slice(0, 5).every(g => g === 0) && groups[5] === 0xffff) {
        return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
    }
    return `${groups.slice(0, 4).map(g => g.toString(16)).join(':')}::/64`;
}

/** The limiter bucket for a Koa request: its real client, IPv6 widened to the /64. */
export function clientLimiterKey(ctx: Koa.Context): string {
    return limiterKeyForIp(clientIp(ctx));
}

/** The real client address of a Koa request, computed once per request. */
export function clientIp(ctx: Koa.Context): string {
    const state = ctx.state || (ctx.state = {});
    if (!state.clientIp) {
        // A context without a socket is a handler-level test's stand-in; its `ip` is what it means.
        state.clientIp = ctx.req?.socket
            ? resolveClientIp(ctx.req.socket.remoteAddress, ctx.req.headers || {})
            : ((ctx as any).ip || 'unknown');
    }
    return state.clientIp;
}

/** Tests only: replace the trust set (and rebuild it). `undefined` restores the default. */
export function setTrustConfigForTests(cfg: Partial<TrustConfig> | undefined): void {
    trustConfig = cfg ? { ...defaultTrustConfig(), ...cfg } : defaultTrustConfig();
    localProxies = null;
}
