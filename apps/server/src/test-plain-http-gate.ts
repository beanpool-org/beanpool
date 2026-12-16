/**
 * Port 80 to the Internet (plain-http-gate.ts, design scratch/global-node/DESIGN-https-anywhere-fable.md D9 and §7 S6),
 * through the real plain listener (http-server.ts) and the real HTTPS app behind it. No BeanPool node, CA, DNS or tunnel
 * is contacted. A test hook gives an accepted socket another remote address, so a request from the Internet, from Docker's
 * bridge gateway and from IPv6 can be made here; one check also connects for real from a non-loopback address of this
 * machine with no hook at all.
 *
 *   1. a node with no certificate of its own answers as it always has, to the Internet too: /api, the trust page at /,
 *      /trust, a live-updates socket;
 *   2. with a certificate of its own: from a public source, /api, /settings, /app, /, /trust, a POST and a live-updates
 *      socket get a 301 to https and nothing else (no body, no cookie; a POST is answered before any route): to the same host when it is one of
 *      the community's addresses, else to its main one; the path and query kept, `//elsewhere` kept on the host;
 *   3. from loopback (cloudflared in this container, the registrar's watch) all of that is served as before, IPv4-mapped
 *      loopback too;
 *   4. never dark (design scratch/fable-design/DESIGN-proxy-trust-safe-default-fable.md, P1, Marty 30 Nov 2026): Docker's
 *      bridge gateway or a neighbouring container naming a beanpool.org host is served, with or without
 *      TRUSTED_PROXIES=docker-host, since a private sender may say how the visitor arrived; what it says about WHO the
 *      visitor is still counts only from a trusted proxy (security inventory 17 Nov 2026, risk 5: an IPv6 visitor arrives
 *      from the gateway too); the gateway naming any other host with no https claim is redirected, and a public source
 *      naming a beanpool.org host is redirected; a proxy of the operator's own (saying X-Forwarded-Proto: https, or
 *      Forwarded: proto=https with no X-Forwarded-Proto) is served from a private address whether or not it is listed,
 *      a public source sending the same headers is redirected, and a visitor's Forwarded: proto=https never overrules the
 *      proxy's X-Forwarded-Proto: http; a live-updates socket with Traefik's X-Forwarded-Proto: wss is upgraded, one with
 *      ws redirected; 4c. saysHttpsBefore's answer for each header combination, wss and ws among them;
 *   5. IPv6: a public source is redirected, a unique-local one naming a beanpool.org host is served, listed or not;
 *   6. the ACME challenge route answers from the Internet on a node with a certificate, unknown tokens 404, never a
 *      redirect;
 *   7. a certificate that expires before it is renewed keeps the redirect: a lapse never reopens port 80 in cleartext;
 *   7b. nor after a restart: an expired pair and a state.json that records it on disk, initTls(), and the Internet gets a
 *      301 from the first request, before any renewal tick has looked at the address;
 *   7c. a lapsed certificate for an address this server no longer certifies (its folder stays) does not shut port 80;
 *   8. a real connection from a non-loopback address of this machine is not loopback (the remoteAddress assumption);
 *   9. what the loopback rule rests on: the tunnel's origin is 127.0.0.1, and docker-compose.yml pins beanpool-node to
 *      127.0.0.1 and runs no host network, so nothing outside the container reaches it from loopback.
 *
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import selfsigned from 'selfsigned';

const dataDir = fs.mkdtempSync(path.join(process.env.BEANPOOL_DATA_DIR || process.env.TMPDIR || os.tmpdir(), 'plain-http-gate-'));
process.env.BEANPOOL_DATA_DIR = dataDir;
for (const k of ['CF_RECORD_NAME', 'CF_API_TOKEN', 'CF_ZONE_ID', 'NODE_ROLE', 'PUBLIC_IP', 'TRUSTED_PROXIES']) delete process.env[k];
// localhost too, as an operator lists it for an SSH tunnel: accepted, never an address to send anyone to.
process.env.BEANPOOL_ADDRESSES = 'beans.example.org,localhost';

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') {
    if (ok) { passed++; console.log(`  ✅ ${name}`); } else { failed++; console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`); }
}

const tlsMod = await import('./services/tls.js');
const se = await import('./state-engine.js');
const { startHttpServer, _setPlainConnectionHookForTests } = await import('./http-server.js');
const { startHttpsServer } = await import('./https-server.js');
const { primaryAddress } = await import('./engine/own-addresses.js');
const challenge = await import('./services/acme/challenge.js');
const store = await import('./services/acme/store.js');
const gate = await import('./plain-http-gate.js');
const { setTrustConfigForTests, resolveClientIp } = await import('./client-ip.js');
const { _setDefaultGatewaysForTests } = await import('./default-gateways.js');
const { LOOPBACK_ORIGIN } = await import('./services/tunnel-connector.js');
const { acmeTargets } = await import('./services/acme/schedule.js');
/** The addresses this server certifies now, as the gate reads them. */
const certified = () => acmeTargets().map((t) => t.host);

await tlsMod.initTls();
se.initStateEngine();
const httpPort = await startHttpServer(0);
await startHttpsServer(0);

/** The remote address the next accepted sockets are given (null: the real one). */
let fakeRemote: string | null = null;
_setPlainConnectionHookForTests((socket) => {
    if (fakeRemote !== null) Object.defineProperty(socket, 'remoteAddress', { value: fakeRemote, configurable: true });
});

interface Answer { status: number; headers: Record<string, string>; body: string }
/** One raw HTTP/1.1 request to the plain listener, as `from` (null: the real loopback socket), to `connectTo`. */
function raw(from: string | null, request: string, connectTo = '127.0.0.1', untilHead = false): Promise<Answer> {
    fakeRemote = from;
    return new Promise((resolve, reject) => {
        const sock = net.connect(httpPort, connectTo);
        let data = '';
        sock.setTimeout(10_000, () => { sock.destroy(); reject(new Error('timed out')); });
        // A socket that was upgraded stays open: its answer is the head alone.
        sock.on('data', (d) => { data += d.toString('latin1'); if (untilHead && data.includes('\r\n\r\n')) sock.destroy(); });
        sock.on('error', reject);
        sock.on('close', () => {
            const [head, ...rest] = data.split('\r\n\r\n');
            const lines = head.split('\r\n');
            const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(lines[0] ?? '')?.[1] ?? 0);
            const headers: Record<string, string> = {};
            for (const l of lines.slice(1)) {
                const i = l.indexOf(':');
                if (i > 0) {
                    const k = l.slice(0, i).trim().toLowerCase();
                    headers[k] = headers[k] ? `${headers[k]}, ${l.slice(i + 1).trim()}` : l.slice(i + 1).trim();
                }
            }
            resolve({ status, headers, body: rest.join('\r\n\r\n') });
        });
        sock.write(request);
    });
}
const get = (from: string | null, p: string, host: string, connectTo?: string) =>
    raw(from, `GET ${p} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`, connectTo);
const upgrade = (from: string | null, host: string) => raw(from, `GET /ws HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\n`
    + `Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\n\r\n`,
    '127.0.0.1', true);

const PUBLIC = '203.0.113.9';
const OWN = 'beans.example.org';

// ── 1. No certificate of its own: as always ─────────────────────────────────────────────────────────────────────
console.log('\n1. A node with no certificate of its own answers port 80 as it always has');
check('no certificate of its own at the start', !tlsMod.holdsOwnCertificate(certified));
{
    const api = await get(PUBLIC, '/api/version', OWN);
    check('/api from the Internet is served (as today)', api.status === 200 && api.body.includes('version'), `${api.status} ${api.body.slice(0, 80)}`);
    const root = await get(PUBLIC, '/', OWN);
    check('/ from the Internet is the LAN trust page (as today)', root.status === 200 && root.body.includes('Trust the Network'), String(root.status));
    const trust = await get(PUBLIC, '/trust', '192.168.1.10');
    check('/trust hands out the CA (as today)', trust.status === 200 && trust.body.includes('BEGIN CERTIFICATE'), String(trust.status));
    const ws = await upgrade(PUBLIC, OWN);
    check('a live-updates socket from the Internet is upgraded (as today)', ws.status === 101, String(ws.status));
}

// ── A certificate of its own ─────────────────────────────────────────────────────────────────────────────────────
const made = selfsigned.generate([{ name: 'commonName', value: OWN }], {
    days: 30, keySize: 2048, algorithm: 'sha256',
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: OWN }] }],
});
const problem = tlsMod.serveCertificate(OWN, { cert: made.cert, key: made.private });
check('the test certificate is served', problem === null, problem ?? '');
check('the node now holds a certificate of its own', tlsMod.holdsOwnCertificate(certified));
check('its main address is the configured name', primaryAddress() === OWN, String(primaryAddress()));

function redirected(a: Answer, to: string): boolean {
    return a.status === 301 && a.headers.location === to && a.body === '' && !a.headers['set-cookie'];
}

console.log('\n2. With one, the Internet gets a 301 to https and nothing else');
for (const p of ['/api/version', '/api/community/info?x=1', '/settings', '/app/', '/', '/trust', '/check', '/manifest.json']) {
    const a = await get(PUBLIC, p, OWN);
    check(`${p} → 301 https://${OWN}${p}`, redirected(a, `https://${OWN}${p}`), `${a.status} ${a.headers.location} ${a.body.slice(0, 60)}`);
}
{
    const other = await get(PUBLIC, '/api/version', '198.51.100.7');
    check('a host that is not the community\'s goes to its main address', redirected(other, `https://${OWN}/api/version`), `${other.status} ${other.headers.location}`);
    const port = await get(PUBLIC, '/settings', `${OWN}:8080`);
    check('the Host header\'s port is dropped (https is 443)', redirected(port, `https://${OWN}/settings`), `${port.headers.location}`);
    const loop = await get(PUBLIC, '/settings', 'localhost');
    check('a listed loopback name is never kept: localhost goes to the main address', redirected(loop, `https://${OWN}/settings`), `${loop.headers.location}`);
    const slashes = await get(PUBLIC, '//elsewhere.example.net/x', OWN);
    check('`//elsewhere` stays a path on the community\'s host', redirected(slashes, `https://${OWN}//elsewhere.example.net/x`), `${slashes.headers.location}`);
    const cookie = await get(PUBLIC, '/api/version', OWN);
    check('no cookie on the redirect', !cookie.headers['set-cookie']);
    const tunnelHeader = await raw(PUBLIC, `GET /api/version HTTP/1.1\r\nHost: ${OWN}\r\ncf-connecting-ip: 1.2.3.4\r\nConnection: close\r\n\r\n`);
    check('a cf-connecting-ip header from the Internet changes nothing', redirected(tunnelHeader, `https://${OWN}/api/version`), String(tunnelHeader.status));
    // /api/version answers GET only: a POST that reached the app would be a 404/405, so the 301 is the gate's own answer.
    const post = await raw(PUBLIC, `POST /api/version HTTP/1.1\r\nHost: ${OWN}\r\nContent-Type: application/json\r\n`
        + `Content-Length: 2\r\nConnection: close\r\n\r\n{}`);
    check('a POST is a 301 too, answered before any route', redirected(post, `https://${OWN}/api/version`), `${post.status}`);
    const ws = await upgrade(PUBLIC, OWN);
    check('a live-updates socket from the Internet is refused with a 301', ws.status === 301 && ws.headers.location === `https://${OWN}/ws`, `${ws.status} ${ws.headers.location}`);
}

console.log('\n3. From loopback (the tunnel in this container) as before');
{
    const api = await get(null, '/api/version', 'mullum.beanpool.org');
    check('/api from 127.0.0.1 is served', api.status === 200 && api.body.includes('version'), `${api.status}`);
    const own = await get(null, '/api/version', OWN);
    check('/api from 127.0.0.1 naming the own address is served', own.status === 200, `${own.status}`);
    const mapped = await get('::ffff:127.0.0.1', '/api/version', 'mullum.beanpool.org');
    check('/api from ::ffff:127.0.0.1 is served', mapped.status === 200, `${mapped.status}`);
    const v6 = await get('::1', '/settings', 'localhost');
    check('/settings from ::1 is served, not redirected', v6.status !== 301, `${v6.status}`);
    const ws = await upgrade(null, 'mullum.beanpool.org');
    check('a live-updates socket from loopback is upgraded', ws.status === 101, String(ws.status));
}

// Docker's bridge gateway: where a host-level cloudflared arrives from, and where Docker's port proxy hands on an IPv6
// visitor from the internet (security inventory 17 Nov 2026, risk 5). A private source naming a beanpool.org host, or
// saying X-Forwarded-Proto: https, is let through whoever it is (P1, never dark): that decides only its own answer. Its
// word on the visitor's address counts only from a proxy the server trusts (client-ip.ts; the address checks below).
const GATEWAY = '172.18.0.1';
const TUNNEL_NAME = 'riverside.beanpool.org';
_setDefaultGatewaysForTests([GATEWAY]);
/** TRUSTED_PROXIES as the operator sets it (undefined: empty, as every node starts). */
const trusting = (entries?: string) => {
    if (entries === undefined) delete process.env.TRUSTED_PROXIES; else process.env.TRUSTED_PROXIES = entries;
    setTrustConfigForTests(undefined);
};

console.log('\n4. Docker\'s bridge gateway naming a beanpool.org host: served (never dark), its forged address never believed unless trusted');
{
    trusting();
    const tunnel = await get(GATEWAY, '/api/version', TUNNEL_NAME);
    check(`/api from ${GATEWAY} naming ${TUNNEL_NAME} is served with nothing set: a host-level tunnel nobody named yet is never sent round a loop`, tunnel.status === 200, `${tunnel.status}`);
    const mapped = await get(`::ffff:${GATEWAY}`, '/api/version', TUNNEL_NAME);
    check(`the same from ::ffff:${GATEWAY} is served`, mapped.status === 200, `${mapped.status}`);
    const neighbour = await get('172.18.0.5', '/api/version', TUNNEL_NAME);
    check('a neighbouring container naming a beanpool.org host is served (its own answer)', neighbour.status === 200, `${neighbour.status}`);
    const forgedHop = { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.7' };
    check('… but neither is believed about the visitor\'s address with nothing set (client-ip.ts, unchanged)',
        resolveClientIp(GATEWAY, forgedHop) === GATEWAY && resolveClientIp('172.18.0.5', forgedHop) === '172.18.0.5');
    trusting('docker-host');
    const hostTunnel = await get(GATEWAY, '/api/version', TUNNEL_NAME);
    check(`with docker-host (ports on 127.0.0.1): ${GATEWAY} naming ${TUNNEL_NAME} is served, the host's tunnel`, hostTunnel.status === 200, `${hostTunnel.status}`);
    const hostMapped = await get(`::ffff:${GATEWAY}`, '/api/version', TUNNEL_NAME);
    check(`… from ::ffff:${GATEWAY} too`, hostMapped.status === 200, `${hostMapped.status}`);
    const stillNeighbour = await get('172.18.0.5', '/api/version', TUNNEL_NAME);
    check('… and a neighbouring container on the same network is served too', stillNeighbour.status === 200, `${stillNeighbour.status}`);
    check('… whose forged address is still not believed, while the host\'s tunnel\'s is',
        resolveClientIp('172.18.0.5', forgedHop) === '172.18.0.5' && resolveClientIp(GATEWAY, forgedHop) === '203.0.113.7');
    const lan = await get(GATEWAY, '/api/version', OWN);
    check('… the gateway naming the own domain is redirected', redirected(lan, `https://${OWN}/api/version`), `${lan.status}`);
    trusting();
    const lanIp = await get('192.168.1.20', '/api/version', '192.168.1.10');
    check('a LAN member at a LAN address is sent to the main address', redirected(lanIp, `https://${OWN}/api/version`), `${lanIp.status} ${lanIp.headers.location}`);
    // Lights-out (design scratch/fable-design/DESIGN-lights-out-plain-ip-fable.md §4.1, test-lights-out.ts): with the switch
    // off, a request straight from the local network still reaches Settings, its sign-in and the switch, so an owner in the
    // hall can open it. Before lights-out this was redirected too; every other path keeps the redirect (above).
    const lanSettings = await get('192.168.1.20', '/settings', '192.168.1.10');
    check('… but Settings itself is reached from the LAN (lights-out §4.1)', lanSettings.status !== 301, `${lanSettings.status}`);
    const spoof = await get(PUBLIC, '/api/version', 'mullum.beanpool.org');
    check('a public source naming a beanpool.org host is redirected', spoof.status === 301, `${spoof.status}`);
    const wsSpoof = await upgrade(GATEWAY, OWN);
    check('a live-updates socket from the gateway naming the own domain is refused', wsSpoof.status === 301, `${wsSpoof.status}`);
}

console.log('\n4b. A web server or proxy of the operator\'s own in front, saying the visitor came over https');
{
    const via = (from: string, header: string, host = OWN) =>
        raw(from, `GET /api/version HTTP/1.1\r\nHost: ${host}\r\n${header}\r\nConnection: close\r\n\r\n`);
    trusting();
    const untrusted = await via(GATEWAY, 'X-Forwarded-Proto: https');
    check('the gateway with X-Forwarded-Proto: https, not trusted, is served (never dark: no loop)', untrusted.status === 200, `${untrusted.status}`);
    const untrustedV6 = await via('fd12::3', 'X-Forwarded-Proto: HTTPS', '127.0.0.1:8080');
    check('a unique-local source with X-Forwarded-Proto: HTTPS, not listed, is served', untrustedV6.status === 200, `${untrustedV6.status}`);
    const untrustedHttp = await via(GATEWAY, 'X-Forwarded-Proto: http');
    check('the gateway with X-Forwarded-Proto: http, not trusted, is redirected', untrustedHttp.status === 301, `${untrustedHttp.status}`);
    trusting('docker-host');
    const xfp = await via(GATEWAY, 'X-Forwarded-Proto: https');
    check('with docker-host: the gateway with X-Forwarded-Proto: https is served (no loop)', xfp.status === 200, `${xfp.status}`);
    const fwd = await via(GATEWAY, 'Forwarded: for=198.51.100.2;proto=https;host=beans.example.org');
    check('with docker-host: the gateway with Forwarded: proto=https is served', fwd.status === 200, `${fwd.status}`);
    trusting('fd12::3');
    const v6 = await via('fd12::3', 'X-Forwarded-Proto: HTTPS', '127.0.0.1:8080');
    check('a unique-local proxy listed in TRUSTED_PROXIES with X-Forwarded-Proto: HTTPS (nginx\'s Host) is served', v6.status === 200, `${v6.status}`);
    trusting('docker-host');
    const http = await via(GATEWAY, 'X-Forwarded-Proto: http');
    check('the gateway with X-Forwarded-Proto: http is redirected', http.status === 301, `${http.status}`);
    const chain = await via(GATEWAY, 'X-Forwarded-Proto: http, https');
    check('only the first hop\'s X-Forwarded-Proto counts', chain.status === 301, `${chain.status}`);
    const pub = await via(PUBLIC, 'X-Forwarded-Proto: https');
    check('a public source with X-Forwarded-Proto: https is redirected', redirected(pub, `https://${OWN}/api/version`), `${pub.status}`);
    const pubFwd = await via('2001:db8::7', 'Forwarded: proto=https');
    check('a public IPv6 source with Forwarded: proto=https is redirected', pubFwd.status === 301, `${pubFwd.status}`);
    const wsUpgrade = (from: string) => raw(from, `GET /ws HTTP/1.1\r\nHost: ${OWN}\r\nX-Forwarded-Proto: https\r\nConnection: Upgrade\r\n`
        + `Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\n\r\n`,
        '127.0.0.1', true);
    const wsProxy = await wsUpgrade(GATEWAY);
    check('a live-updates socket through the trusted proxy saying https is upgraded', wsProxy.status === 101, `${wsProxy.status}`);
    // Traefik says wss, not https, for a live-updates socket that came to it over TLS, and ws for one that came in the clear
    // (its forwardedheaders middleware): the first is upgraded, the second redirected, as a page saying https or http is.
    const socketVia = (header: string) => raw('172.18.0.1', `GET /ws HTTP/1.1\r\nHost: ${OWN}\r\n${header}\r\nConnection: Upgrade\r\n`
        + `Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\n\r\n`,
        '127.0.0.1', true);
    const wsTraefik = await socketVia('X-Forwarded-Proto: wss');
    check('a live-updates socket from the gateway with Traefik\'s X-Forwarded-Proto: wss is upgraded (no loop)', wsTraefik.status === 101, `${wsTraefik.status}`);
    const wsPlain = await socketVia('X-Forwarded-Proto: ws');
    check('… and one with X-Forwarded-Proto: ws (it came to the proxy in the clear) is redirected', wsPlain.status === 301, `${wsPlain.status}`);
    const wsPub = await raw(PUBLIC, `GET /ws HTTP/1.1\r\nHost: ${OWN}\r\nX-Forwarded-Proto: wss\r\nConnection: Upgrade\r\n`
        + `Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\n\r\n`,
        '127.0.0.1', true);
    check('a public source with X-Forwarded-Proto: wss is redirected', wsPub.status === 301, `${wsPub.status}`);
    // Cloudflare passes a visitor's own Forwarded header on untouched and sets X-Forwarded-Proto itself, so the proxy's
    // X-Forwarded-Proto: http is the answer and a Forwarded: proto=https beside it is never read (saysHttpsBefore).
    const both = await via('172.18.0.1', 'X-Forwarded-Proto: http\r\nForwarded: for=198.51.100.2;proto=https');
    check('X-Forwarded-Proto: http with a visitor\'s Forwarded: proto=https is redirected', redirected(both, `https://${OWN}/api/version`), `${both.status}`);
    const wsBoth = await raw('172.18.0.1', `GET /ws HTTP/1.1\r\nHost: ${OWN}\r\nX-Forwarded-Proto: http\r\nForwarded: proto=https\r\n`
        + `Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.from('0123456789abcdef').toString('base64')}\r\n\r\n`,
        '127.0.0.1', true);
    check('… and so is a live-updates socket with the same two headers', wsBoth.status === 301, `${wsBoth.status}`);
    trusting();
    const wsUntrusted = await wsUpgrade(GATEWAY);
    check('a live-updates socket from the gateway saying https, not trusted, is upgraded (never dark)', wsUntrusted.status === 101, `${wsUntrusted.status}`);
    const wsPublic = await wsUpgrade(PUBLIC);
    check('… and from a public source saying https, refused with a 301', wsPublic.status === 301, `${wsPublic.status}`);
}

console.log('\n4c. saysHttpsBefore: each header combination and its answer');
{
    // [X-Forwarded-Proto, Forwarded, the answer]. undefined = the header was not sent.
    const rows: Array<[string | undefined, string | undefined, boolean]> = [
        [undefined, undefined, false],
        ['https', undefined, true],
        ['HTTPS', undefined, true],
        [' https ', undefined, true],
        ['http', undefined, false],
        ['https, http', undefined, true],
        ['http, https', undefined, false],
        ['httpsx', undefined, false],
        [undefined, 'proto=https', true],
        [undefined, 'for=198.51.100.2;proto=https;host=beans.example.org', true],
        [undefined, 'proto="https"', true],
        [undefined, 'PROTO=HTTPS', true],
        [undefined, 'proto=http', false],
        [undefined, 'proto=https, proto=http', true],
        [undefined, 'proto=http, proto=https', false],
        [undefined, 'proto=httpsx', false],
        [undefined, '', false],
        ['', 'proto=https', true],
        ['  ', 'proto=https', true],
        ['http', 'proto=https', false],
        ['http', 'for=198.51.100.2;proto=https', false],
        ['HTTP', 'proto="https"', false],
        ['http, https', 'proto=https', false],
        ['ws', 'proto=https', false],
        ['https', 'proto=http', true],
        ['https', 'proto=https', true],
        // A live-updates socket: wss came over TLS (Traefik says so of one), ws did not, as https and http.
        ['wss', undefined, true],
        ['WSS', undefined, true],
        [' wss ', undefined, true],
        ['ws', undefined, false],
        ['wss, http', undefined, true],
        ['ws, wss', undefined, false],
        ['wssx', undefined, false],
        ['wss', 'proto=http', true],
        ['ws', 'proto=wss', false],
        ['http', 'proto=wss', false],
        [undefined, 'proto=wss', true],
        [undefined, 'proto="WSS"', true],
        [undefined, 'for=198.51.100.2;proto=wss;host=beans.example.org', true],
        [undefined, 'proto=ws', false],
        [undefined, 'proto=wssx', false],
        [undefined, 'proto=ws, proto=wss', false],
        ['', 'proto=wss', true],
    ];
    const wrong = rows.filter(([xfp, fwd, want]) => gate.saysHttpsBefore({ forwardedProto: xfp, forwarded: fwd }) !== want);
    check(`all ${rows.length} rows give their answer`, wrong.length === 0,
        wrong.map(([xfp, fwd, want]) => `X-Forwarded-Proto ${JSON.stringify(xfp)} + Forwarded ${JSON.stringify(fwd)} should be ${want}`).join('; '));
}

console.log('\n5. IPv6');
{
    trusting();
    const pub = await get('2001:db8::5', '/api/version', OWN);
    check('a public IPv6 source is redirected', redirected(pub, `https://${OWN}/api/version`), `${pub.status}`);
    const ula = await get('fd00::1', '/api/version', TUNNEL_NAME);
    check('a unique-local IPv6 source naming a beanpool.org host, not listed, is served (a private sender)', ula.status === 200, `${ula.status}`);
    trusting('fd00::1');
    const listed = await get('fd00::1', '/api/version', TUNNEL_NAME);
    check('the same source listed in TRUSTED_PROXIES naming a beanpool.org host is served', listed.status === 200, `${listed.status}`);
    const ulaOwn = await get('fd00::1', '/api/version', OWN);
    check('the same naming the own domain is redirected', ulaOwn.status === 301, `${ulaOwn.status}`);
    trusting();
}

console.log('\n6. The ACME challenge route from the Internet');
{
    const token = 'tok_' + 'A'.repeat(40);
    challenge.putChallenge(token, `${token}.thumbprint`);
    const a = await get(PUBLIC, `${challenge.CHALLENGE_PREFIX}${token}`, OWN);
    check('a token this node made is answered, not redirected', a.status === 200 && a.body === `${token}.thumbprint`, `${a.status} ${a.body}`);
    const unknown = await get(PUBLIC, `${challenge.CHALLENGE_PREFIX}${'B'.repeat(40)}`, OWN);
    check('an unknown token is 404 with an empty body', unknown.status === 404 && unknown.body === '', `${unknown.status}`);
    challenge.removeChallenge(token);
}

console.log('\n7. A certificate that lapses keeps the redirect');
{
    const times = store.certTimes(made.cert)!;
    store.writeState(dataDir, { ...store.emptyState(OWN), validUntil: times.notAfter, lastSuccessAt: times.notBefore });
    tlsMod.setPreferredOrder([OWN]);
    tlsMod.noteChecked(OWN);
    tlsMod._setTlsClockForTests(() => times.notAfter + 60_000);
    check('the certificate is no longer served', !tlsMod.servesCaCertificateFor(OWN));
    check('the node still counts as holding one', tlsMod.holdsOwnCertificate(certified));
    const a = await get(PUBLIC, '/api/version', OWN);
    check('/api from the Internet is still a 301', a.status === 301, `${a.status}`);
    tlsMod._setTlsClockForTests(null);
}

console.log('\n7b. After a restart with that lapsed certificate on disk, the redirect holds before any renewal tick');
{
    // A fresh start as index.ts makes one: the expired pair and a state.json that records it in data/tls/acme/, nothing
    // served, no tick yet (its order for the address can take ORDER_TIMEOUT_MS), then initTls() on the boot path. The
    // clock is minutes past check 7's, so nothing it read is reused.
    const times = store.certTimes(made.cert)!;
    store.writePair(dataDir, OWN, { cert: made.cert, key: made.private });
    store.writeState(dataDir, { ...store.emptyState(OWN), validUntil: times.notAfter, lastSuccessAt: times.notBefore });
    tlsMod.serveCertificate(OWN, null);
    tlsMod.setPreferredOrder([]);
    tlsMod._setTlsClockForTests(() => times.notAfter + 5 * 60_000);
    await tlsMod.initTls();
    check('the expired pair on disk is not served after initTls()', tlsMod.servedHosts().length === 0, tlsMod.servedHosts().join(','));
    check('no renewal tick has looked at any address yet', tlsMod.checkedHosts().length === 0, tlsMod.checkedHosts().join(','));
    for (const p of ['/api/version', '/settings']) {
        const a = await get(PUBLIC, p, OWN);
        check(`${p} from the Internet → 301 before any tick`, redirected(a, `https://${OWN}${p}`), `${a.status} ${a.body.slice(0, 60)}`);
    }
    const ws = await upgrade(PUBLIC, OWN);
    check('a live-updates socket from the Internet is refused before any tick', ws.status === 301, `${ws.status}`);
    const tunnel = await get(null, '/api/version', 'mullum.beanpool.org');
    check('the tunnel in this container is still served', tunnel.status === 200, `${tunnel.status}`);
}

console.log('\n7c. A lapsed certificate for an address this server no longer certifies does not shut port 80');
{
    // Its folder stays on disk (schedule.ts: used again if the address comes back), but the node no longer serves that
    // address: a LAN node now, port 80 answers as it always has.
    const DROPPED = 'dropped.example.net';
    const times = store.certTimes(made.cert)!;
    fs.rmSync(path.join(store.acmeRoot(dataDir), OWN), { recursive: true, force: true });
    store.writePair(dataDir, DROPPED, { cert: made.cert, key: made.private });
    store.writeState(dataDir, { ...store.emptyState(DROPPED), validUntil: times.notAfter, lastSuccessAt: times.notBefore });
    await tlsMod.initTls();
    check('the dropped address has a folder that records a certificate', tlsMod.servedHosts().length === 0
        && store.readState(dataDir, DROPPED).validUntil === times.notAfter);
    check('the node does not count as holding one', !tlsMod.holdsOwnCertificate(certified));
    const a = await get(PUBLIC, '/api/version', OWN);
    check('/api from the Internet is served (as on a node with none)', a.status === 200 && a.body.includes('version'), `${a.status}`);

    // Back to a node with a valid certificate of its own, for the checks below.
    fs.rmSync(path.join(store.acmeRoot(dataDir), DROPPED), { recursive: true, force: true });
    store.writePair(dataDir, OWN, { cert: made.cert, key: made.private });
    tlsMod._setTlsClockForTests(null);
    await tlsMod.initTls();
    check('the valid pair on disk is served again', tlsMod.servesCaCertificateFor(OWN) && tlsMod.holdsOwnCertificate(certified));
}

console.log('\n8. A real connection from a non-loopback address of this machine');
{
    const mine = Object.values(os.networkInterfaces()).flat()
        .find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
    if (!mine) {
        // GitHub's runners have one; a machine with none cannot make this connection, and says so rather than pass.
        check('this machine has a non-loopback IPv4 address to connect from', !process.env.CI, 'none found on CI');
    } else {
        check(`${mine} is not loopback to the gate`, !gate.isLoopbackSource(mine) && !gate.isLoopbackSource(`::ffff:${mine}`));
        const a = await get(null, '/api/version', OWN, mine);
        check(`a real connection to ${mine} (no hook) is redirected`, redirected(a, `https://${OWN}/api/version`), `${a.status} ${a.headers.location}`);
    }
}

console.log('\n9. What the loopback rule rests on');
{
    check('the tunnel\'s origin is 127.0.0.1', new URL(LOOPBACK_ORIGIN).hostname === '127.0.0.1', LOOPBACK_ORIGIN);
    const here = path.dirname(fileURLToPath(import.meta.url));
    const compose = fs.readFileSync(path.join(here, '..', '..', '..', 'docker-compose.yml'), 'utf8');
    check('docker-compose.yml pins beanpool-node to 127.0.0.1', /-\s*"beanpool-node:127\.0\.0\.1"/.test(compose));
    check('docker-compose.yml runs no host network', !/network_mode:\s*"?host/.test(compose));
    for (const [addr, want] of [['127.0.0.1', true], ['127.5.6.7', true], ['::1', true], ['::ffff:127.0.0.1', true],
        ['172.17.0.1', false], ['::ffff:172.17.0.1', false], ['10.0.0.2', false], ['203.0.113.9', false], ['', false], [undefined, false]] as const) {
        check(`isLoopbackSource(${String(addr)}) is ${want}`, gate.isLoopbackSource(addr) === want);
    }
}

_setPlainConnectionHookForTests(null);
console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
