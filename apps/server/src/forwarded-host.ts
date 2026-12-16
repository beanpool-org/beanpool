/**
 * The host and the scheme a request reached, for every Koa app this server makes (security inventory 17 Nov 2026, risk 5,
 * split off from #3293: forwarded host and protocol).
 *
 * Koa's `app.proxy = true` believed X-Forwarded-Host and X-Forwarded-Proto from ANY peer: ctx.host, ctx.hostname, ctx.origin,
 * ctx.href and ctx.URL took the host a client named, and ctx.protocol, ctx.secure (and so each cookie's Secure flag) the scheme
 * it named. useOwnHostAndScheme turns that off and puts one rule in its place:
 *
 *   - The scheme: https when the socket is TLS. On the plain port, https when a sender that may say how the visitor arrived
 *     (maySayScheme: a proxy this server trusts, by client-ip.ts isTrustedProxy, or any private-range sender) says the leg
 *     before it was https: X-Forwarded-Proto's first hop, or Forwarded: proto= when no X-Forwarded-Proto came
 *     (saysHttpsBefore, the plain port's gate reads the same).
 *     Cloudflare overwrites X-Forwarded-Proto with the scheme the visitor used, so the tunnel's is the visitor's real one; Caddy
 *     and Traefik set it themselves, nginx when told to. From a public sender that is not a trusted proxy (a visitor straight
 *     over the internet, Cloudflare's edge): http, whatever they say.
 *     Looser than the address rule on purpose (design scratch/fable-design/DESIGN-proxy-trust-safe-default-fable.md, P1,
 *     Marty 30 Nov 2026): who the visitor is decides other people's limits, so only a trusted proxy names it; whether the
 *     visitor came over https changes only the sender's own answer (its cookies' Secure flag, the plain port's redirect, the
 *     address printed in a few links of that answer), and a same-machine tunnel or web server the owner has not named yet
 *     arrives from a private address. Believing it there means such a server is never sent round a 301 loop: the worst case of
 *     an unnamed proxy is one shared set of limits, never a server that has gone dark.
 *   - The host: the Host header the request carried (HTTP/2's :authority), from everyone. X-Forwarded-Host is believed from no
 *     one, a trusted proxy included: Cloudflare "passes all HTTP request headers to your origin web server" and adds only its
 *     own, X-Forwarded-Host not among them (developers.cloudflare.com/fundamentals/reference/http-headers, read 18 Nov 2026), so
 *     through our tunnel it is the visitor's own words, under the Host that Cloudflare routed by. cloudflared keeps that Host,
 *     and so do Caddy and Traefik; nginx needs `proxy_set_header Host $host;` (the operator manual, Address, identity and peers).
 *
 * A reader that needs the host or scheme reads ctx.host / ctx.hostname / ctx.protocol / ctx.secure / ctx.origin, never the
 * X-Forwarded-* headers themselves (test-forwarded-host.ts holds the list of readers and fails on a new one).
 */
import type { IncomingMessage } from 'node:http';
import type Koa from 'koa';
import { isTrustedProxy } from './client-ip.js';
import { isPrivateSource } from './direct-lan.js';

/**
 * The schemes that say the leg before came over TLS: https, and wss for a live-updates socket (Traefik's forwardedheaders
 * middleware sets X-Forwarded-Proto: wss on a WebSocket upgrade that reached it over TLS, ws on one that did not). ws, like
 * http, says it came in the clear.
 */
const OVER_TLS: ReadonlySet<string> = new Set(['https', 'wss']);

/**
 * Whether a proxy's headers say the request before it came over https (or wss: {@link OVER_TLS}). When an X-Forwarded-Proto
 * header is there, its first hop alone is the answer, and a Forwarded header beside it is never read: Cloudflare (and so our
 * tunnel) and the proxies the operator manual names set X-Forwarded-Proto themselves, while a Forwarded header is passed on
 * from the visitor as they wrote it, so `Forwarded: proto=https` must not overrule the proxy's own `X-Forwarded-Proto: http`.
 * Only when no X-Forwarded-Proto came at all (an RFC 7239 proxy that sends Forwarded alone) is the first element's proto= read.
 * The plain port's gate (plain-http-gate.ts) and Koa's ctx.protocol (reachedScheme) read this one rule.
 */
export function saysHttpsBefore(req: { forwardedProto?: string | undefined; forwarded?: string | undefined }): boolean {
    if (req.forwardedProto !== undefined && req.forwardedProto.trim() !== '') {
        return OVER_TLS.has(req.forwardedProto.split(',')[0].trim().toLowerCase());
    }
    const first = (req.forwarded ?? '').split(',')[0];
    return /(?:^|;)\s*proto\s*=\s*"?(?:https|wss)"?\s*(?:;|$)/i.test(first);
}

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v.join(',') : v);

/**
 * Whether the sender at `remoteAddress` may say how the visitor arrived, https or not (above): a proxy this server trusts
 * (isTrustedProxy, the address rule), or any private-range or loopback sender (direct-lan.ts isPrivateSource: RFC 1918,
 * link-local, IPv6 unique-local and link-local). Never a public sender this server has not been told to trust: a visitor
 * straight over the internet, or Cloudflare's edge (which is trusted for CF-Connecting-IP only). This says nothing about
 * the visitor's address: client-ip.ts believes that from isTrustedProxy alone.
 */
export function maySayScheme(remoteAddress: string | undefined): boolean {
    return isTrustedProxy(remoteAddress) || isPrivateSource(remoteAddress);
}

/** The scheme this request reached (above): the socket's own, or https from a sender that may say so and does. */
export function reachedScheme(req: Pick<IncomingMessage, 'headers'> & { socket?: { remoteAddress?: string; encrypted?: boolean } | null }): 'https' | 'http' {
    const socket = req.socket;
    if (socket?.encrypted) return 'https';
    if (!socket || !maySayScheme(socket.remoteAddress)) return 'http';
    return saysHttpsBefore({ forwardedProto: one(req.headers['x-forwarded-proto']), forwarded: one(req.headers.forwarded) }) ? 'https' : 'http';
}

/**
 * Koa's host and scheme by the rule above, for every request `app` answers: proxy off (ctx.host is the Host header, ctx.ips
 * is empty; ctx.ip is set to clientIp() by https-server.ts first), and ctx.protocol from reachedScheme, which ctx.secure,
 * ctx.origin, ctx.href, ctx.URL and the cookies' Secure flag read. Defined on this app's own request prototype only.
 */
export function useOwnHostAndScheme(app: Koa): void {
    app.proxy = false;
    Object.defineProperty(app.request, 'protocol', {
        configurable: true,
        enumerable: true,
        get(this: Koa.Request) { return reachedScheme(this.req); },
    });
}
