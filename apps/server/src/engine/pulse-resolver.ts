// Pulse resolver and cache engine — The Pulse (Phase 2).
//
// Conforms strictly to Contract A and Contract B in docs/pulse/CONTRACTS.md.
//
// Core responsibilities:
// 1. SSRF-hardened HTTP fetching (DNS rebinding / TOCTOU defense, comprehensive IPv4/IPv6 private
//    and reserved CIDR block enforcement, hop-by-hop redirect verification, stream size caps, hard timeouts).
// 2. Multi-format feed parsing (RSS 2.0 and Atom 1.0) with zero heavy external dependencies.
// 3. Instagram og:description post-count probe for un-autolisted channels.
// 4. Staggered background fetch scheduler with backoff and error tracking on creator_channels.
// 5. Keep-newest-per-channel retention pruner and single scrubPulseItems helper for tombstone replication.
// 6. Contract B feed query (cursor pagination, category filtering, strict visibility gating) and
//    owner-scoped item muting.

import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import net from 'node:net';
import { URL } from 'node:url';
import zlib from 'node:zlib';
import { Readable, Transform } from 'node:stream';
import crypto from 'node:crypto';
import { db } from '../db/db.js';
import { ChannelCategory, ChannelPlatform } from './creator-channels.js';
import { scrubEndedEvents } from './posts.js';
import { sweepTakedowns } from './agent-takedowns.js';
import { sweepForumTakedowns } from './forum-takedowns.js';
import { avatarUrlOf, type PulseKnowledgeCard, word } from '@beanpool/core';
import { pulseHarvestAllowance } from './writer-bounds.js';
import { BEANPOOL_LEARN_CHANNEL_ID, getBeanPoolPubkey } from './pulse-seed.js';

// ============================================================================
// 1. Errors & Types
// ============================================================================

export class PulseError extends Error {
    constructor(public code: string, message: string) {
        super(message);
        this.name = 'PulseError';
    }
}

export class SsrfSecurityError extends Error {
    constructor(message: string) {
        super(`SSRF_BLOCKED: ${message}`);
        this.name = 'SsrfSecurityError';
    }
}

export class ProhibitedContentTypeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ProhibitedContentTypeError';
    }
}

/**
 * The whole fetch — DNS through the last body byte, across every redirect hop — exceeded timeoutMs.
 */
export class RequestTimeoutError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RequestTimeoutError';
    }
}

export class PayloadTooLargeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'PayloadTooLargeError';
    }
}

export interface PulseFeedItemRow {
    id: string;
    channel_id: string;
    owner_pubkey: string;
    platform: string;
    external_id: string | null;
    url: string | null;
    title: string | null;
    thumbnail_url: string | null;
    published_at: string | null;
    category: string;
    source: string;
    muted: number;
    created_at: string;
    updated_at: string;
    deleted_at: string | null;
}

export interface PulseFeedCard {
    id: string;
    ownerPubkey: string;
    callsign: string;
    avatarUrl: string | null;
    platform: string;
    category: string;
    url: string | null;
    title: string | null;
    thumbnailUrl: string | null;
    publishedAt: string | null;
    source: string;
    isVerified: boolean;
}

export interface ParsedPulseItem {
    externalId: string | null;
    url: string | null;
    title: string;
    thumbnailUrl: string | null;
    publishedAt: string;
    summary?: string | null;
    author?: string | null;
}

export interface ParsedPulseFeed {
    title: string;
    link: string | null;
    description: string | null;
    items: ParsedPulseItem[];
}

export interface SsrfSafeFetchOptions {
    method?: 'GET' | 'HEAD' | 'POST';
    /** A POST's body, sent as is with its length (its Content-Type in `headers`). Only with `maxRedirects: 0`, so a
     *  redirect never carries it anywhere else (engine/relay-outbox.ts, the one POST). */
    body?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    allowedContentTypes?: string[];
    signal?: AbortSignal;
}

export interface SsrfSafeResponse {
    status: number;
    statusText: string;
    headers: http.IncomingHttpHeaders;
    url: string;
    buffer: () => Promise<Buffer>;
    text: () => Promise<string>;
    json: <T = any>() => Promise<T>;
}

// ============================================================================
// 2. SSRF Hardened Fetcher & Networking
// ============================================================================

interface Ipv4Cidr {
    name: string;
    subnet: number;
    mask: number;
}

function parseIpv4ToUint32(ip: string): number | null {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (!match) return null;
    const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
    for (const octet of octets) {
        if (octet < 0 || octet > 255) return null;
    }
    return (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
}

function makeIpv4Cidr(name: string, cidr: string): Ipv4Cidr {
    const [ipStr, bitsStr] = cidr.split('/');
    const bits = Number(bitsStr);
    const ip = parseIpv4ToUint32(ipStr)!;
    const mask = bits === 0 ? 0 : ((0xffffffff << (32 - bits)) >>> 0);
    return { name, subnet: (ip & mask) >>> 0, mask };
}

const BLOCKED_IPV4_CIDRS: Ipv4Cidr[] = [
    makeIpv4Cidr('Current Network (0.0.0.0/8)', '0.0.0.0/8'),
    makeIpv4Cidr('Private-Use RFC 1918 (10.0.0.0/8)', '10.0.0.0/8'),
    makeIpv4Cidr('Carrier-Grade NAT / Alibaba Metadata RFC 6598 (100.64.0.0/10)', '100.64.0.0/10'),
    makeIpv4Cidr('Loopback RFC 1122 (127.0.0.0/8)', '127.0.0.0/8'),
    makeIpv4Cidr('Link-Local / Cloud Metadata RFC 3927 (169.254.0.0/16)', '169.254.0.0/16'),
    makeIpv4Cidr('Private-Use RFC 1918 (172.16.0.0/12)', '172.16.0.0/12'),
    makeIpv4Cidr('IETF Protocol Assignments RFC 6890 (192.0.0.0/24)', '192.0.0.0/24'),
    makeIpv4Cidr('TEST-NET-1 RFC 5737 (192.0.2.0/24)', '192.0.2.0/24'),
    makeIpv4Cidr('6to4 Relay Anycast RFC 7526 (192.88.99.0/24)', '192.88.99.0/24'),
    makeIpv4Cidr('Private-Use RFC 1918 (192.168.0.0/16)', '192.168.0.0/16'),
    makeIpv4Cidr('Benchmarking RFC 2544 (198.18.0.0/15)', '198.18.0.0/15'),
    makeIpv4Cidr('TEST-NET-2 RFC 5737 (198.51.100.0/24)', '198.51.100.0/24'),
    makeIpv4Cidr('TEST-NET-3 RFC 5737 (203.0.113.0/24)', '203.0.113.0/24'),
    makeIpv4Cidr('Multicast RFC 5771 (224.0.0.0/4)', '224.0.0.0/4'),
    makeIpv4Cidr('Reserved / Future / Broadcast RFC 1112 (240.0.0.0/4)', '240.0.0.0/4'),
];

function checkIpv4Uint32(ipNum: number): { blocked: boolean; reason?: string } {
    for (const block of BLOCKED_IPV4_CIDRS) {
        if (((ipNum & block.mask) >>> 0) === block.subnet) {
            return { blocked: true, reason: block.name };
        }
    }
    return { blocked: false };
}

interface Ipv6Cidr {
    name: string;
    prefix: bigint;
    prefixLen: number;
}

function parseIpv6ToBigInt(ipStr: string): bigint | null {
    let cleaned = ipStr.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
        cleaned = cleaned.slice(1, -1);
    }
    const zoneIdx = cleaned.indexOf('%');
    if (zoneIdx !== -1) {
        cleaned = cleaned.slice(0, zoneIdx);
    }

    const lastColon = cleaned.lastIndexOf(':');
    if (lastColon !== -1) {
        const potentialIpv4 = cleaned.slice(lastColon + 1);
        if (potentialIpv4.includes('.')) {
            const v4Num = parseIpv4ToUint32(potentialIpv4);
            if (v4Num === null) return null;
            const high16 = (v4Num >>> 16) & 0xffff;
            const low16 = v4Num & 0xffff;
            cleaned = cleaned.slice(0, lastColon) + ':' + high16.toString(16) + ':' + low16.toString(16);
        }
    }

    const doubleColonCount = (cleaned.match(/::/g) || []).length;
    if (doubleColonCount > 1) return null;

    let parts: string[];
    if (doubleColonCount === 1) {
        const [left, right] = cleaned.split('::');
        const leftParts = left ? left.split(':') : [];
        const rightParts = right ? right.split(':') : [];
        const missingCount = 8 - (leftParts.length + rightParts.length);
        if (missingCount < 1) return null;
        parts = [...leftParts, ...Array(missingCount).fill('0'), ...rightParts];
    } else {
        parts = cleaned.split(':');
        if (parts.length !== 8) return null;
    }

    if (parts.length !== 8) return null;

    let result = 0n;
    for (const part of parts) {
        if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
        const val = BigInt(parseInt(part, 16));
        result = (result << 16n) | val;
    }
    return result;
}

function parseIpv6Cidr(name: string, cidr: string): Ipv6Cidr {
    const [ipStr, bitsStr] = cidr.split('/');
    const prefixLen = Number(bitsStr);
    const ip = parseIpv6ToBigInt(ipStr)!;
    const shift = BigInt(128 - prefixLen);
    const prefix = prefixLen === 0 ? 0n : (ip >> shift) << shift;
    return { name, prefix, prefixLen };
}

const BLOCKED_IPV6_CIDRS: Ipv6Cidr[] = [
    parseIpv6Cidr('Unspecified (::/128)', '::/128'),
    parseIpv6Cidr('Loopback (::1/128)', '::1/128'),
    parseIpv6Cidr('Discard-Only RFC 6666 (100::/64)', '100::/64'),
    parseIpv6Cidr('Documentation RFC 3849 (2001:db8::/32)', '2001:db8::/32'),
    parseIpv6Cidr('ORCHIDv2 RFC 7343 (2001:10::/28)', '2001:10::/28'),
    parseIpv6Cidr('Benchmarking RFC 5180 (2001:2::/48)', '2001:2::/48'),
    parseIpv6Cidr('Unique Local Address ULA RFC 4193 (fc00::/7)', 'fc00::/7'),
    parseIpv6Cidr('Link-Local Unicast RFC 4291 (fe80::/10)', 'fe80::/10'),
    parseIpv6Cidr('Multicast RFC 4291 (ff00::/8)', 'ff00::/8'),
];

function checkIpv6BigInt(ipBig: bigint): { blocked: boolean; reason?: string } {
    for (const block of BLOCKED_IPV6_CIDRS) {
        const shift = BigInt(128 - block.prefixLen);
        if ((ipBig >> shift) === (block.prefix >> shift)) {
            return { blocked: true, reason: block.name };
        }
    }

    // IPv4-Mapped IPv6 (::ffff:0:0/96)
    if ((ipBig >> 32n) === 0xffffn) {
        const embeddedV4 = Number(ipBig & 0xffffffffn);
        const v4Check = checkIpv4Uint32(embeddedV4);
        if (v4Check.blocked) {
            return { blocked: true, reason: `IPv4-Mapped IPv6 -> ${v4Check.reason}` };
        }
    }

    // IPv4-Translated IPv6 (::ffff:0:0:0/96 / RFC 2765)
    if ((ipBig >> 32n) === (0xffffn << 32n)) {
        const embeddedV4 = Number(ipBig & 0xffffffffn);
        const v4Check = checkIpv4Uint32(embeddedV4);
        if (v4Check.blocked) {
            return { blocked: true, reason: `IPv4-Translated IPv6 -> ${v4Check.reason}` };
        }
    }

    // NAT64 Well-Known Prefix (64:ff9b::/96)
    const nat64Prefix = (0x0064n << 112n) | (0xff9bn << 96n);
    if ((ipBig >> 32n) === (nat64Prefix >> 32n)) {
        const embeddedV4 = Number(ipBig & 0xffffffffn);
        const v4Check = checkIpv4Uint32(embeddedV4);
        if (v4Check.blocked) {
            return { blocked: true, reason: `NAT64 Well-Known Prefix -> ${v4Check.reason}` };
        }
    }

    // 6to4 Prefix (2002::/16) -> bits 16..47 contain IPv4
    if ((ipBig >> 112n) === 0x2002n) {
        const embeddedV4 = Number((ipBig >> 80n) & 0xffffffffn);
        const v4Check = checkIpv4Uint32(embeddedV4);
        if (v4Check.blocked) {
            return { blocked: true, reason: `6to4 Encapsulation -> ${v4Check.reason}` };
        }
    }

    // TEREDO (2001::/32) -> bits 96..127 contain XOR-inverted IPv4
    if ((ipBig >> 96n) === 0x20010000n) {
        const embeddedV4 = Number((ipBig & 0xffffffffn) ^ 0xffffffffn);
        const v4Check = checkIpv4Uint32(embeddedV4);
        if (v4Check.blocked) {
            return { blocked: true, reason: `TEREDO Encapsulation -> ${v4Check.reason}` };
        }
    }

    return { blocked: false };
}

export function isIpPrivateOrReserved(ipStr: string): boolean {
    let cleaned = ipStr.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
        cleaned = cleaned.slice(1, -1);
    }
    if (net.isIPv4(cleaned)) {
        const num = parseIpv4ToUint32(cleaned);
        if (num === null) return true;
        return checkIpv4Uint32(num).blocked;
    }
    if (net.isIPv6(cleaned)) {
        const big = parseIpv6ToBigInt(cleaned);
        if (big === null) return true;
        return checkIpv6BigInt(big).blocked;
    }
    return true;
}

export function validateIpString(ip: string): void {
    let cleaned = ip.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
        cleaned = cleaned.slice(1, -1);
    }
    if (net.isIPv4(cleaned)) {
        const num = parseIpv4ToUint32(cleaned);
        if (num === null) {
            throw new SsrfSecurityError(`Invalid IPv4 address format: ${ip}`);
        }
        const check = checkIpv4Uint32(num);
        if (check.blocked) {
            throw new SsrfSecurityError(`Resolved IP ${ip} is blocked (${check.reason})`);
        }
        return;
    }

    if (net.isIPv6(cleaned)) {
        const big = parseIpv6ToBigInt(cleaned);
        if (big === null) {
            throw new SsrfSecurityError(`Invalid IPv6 address format: ${ip}`);
        }
        const check = checkIpv6BigInt(big);
        if (check.blocked) {
            throw new SsrfSecurityError(`Resolved IPv6 ${ip} is blocked (${check.reason})`);
        }
        return;
    }

    throw new SsrfSecurityError(`Unrecognized IP address structure: ${ip}`);
}

const BANNED_HOSTNAME_EXACT = new Set<string>([
    'localhost',
    'metadata.google.internal',
    'metadata',
    'instance-data',
]);

const BANNED_HOSTNAME_SUFFIXES = [
    '.localhost',
    '.local',
    '.internal',
    '.lan',
    '.home.arpa',
    '.corp',
    '.home',
    '.intranet',
];

export function validateHostnameSyntax(hostname: string): void {
    const norm = hostname.replace(/\.+$/, '').toLowerCase();
    if (!norm) {
        throw new SsrfSecurityError('Host cannot be empty');
    }

    if (BANNED_HOSTNAME_EXACT.has(norm)) {
        throw new SsrfSecurityError(`Blocked special/metadata hostname: ${norm}`);
    }

    for (const suffix of BANNED_HOSTNAME_SUFFIXES) {
        if (norm.endsWith(suffix)) {
            throw new SsrfSecurityError(`Blocked private/internal domain suffix: ${norm}`);
        }
    }

    if (!net.isIP(norm) && !norm.includes('.')) {
        throw new SsrfSecurityError(`Single-label internal hostnames are prohibited: ${norm}`);
    }
}

interface PinnedResolution {
    pinnedIp: string;
    family: number;
}

/** Where a host's addresses come from: the system's DNS (dns.lookup), unless a suite gives a table (pinnedHostResolver). */
export type HostLookup = (hostname: string) => Promise<LookupAddress[]>;
const systemLookup: HostLookup = (hostname) => dns.lookup(hostname, { all: true, verbatim: true });

/**
 * This file's own resolver (every check below: the name's syntax, each address it resolves to, the pin) over another
 * source of addresses. Only a suite uses it, to answer a name from a table instead of the internet, through the test hook
 * below: an address the table gives is held to exactly the checks a real lookup's is, so nothing is loosened.
 */
export function pinnedHostResolver(lookup: HostLookup): HostResolver {
    return (hostname) => resolveAndPinHost(hostname, lookup);
}

async function resolveAndPinHost(hostname: string, lookup: HostLookup = systemLookup): Promise<PinnedResolution> {
    let normHost = hostname.replace(/\.+$/, '').toLowerCase();
    if (normHost.startsWith('[') && normHost.endsWith(']')) {
        normHost = normHost.slice(1, -1);
    }

    if (net.isIP(normHost)) {
        validateIpString(normHost);
        return { pinnedIp: normHost, family: net.isIPv4(normHost) ? 4 : 6 };
    }

    validateHostnameSyntax(normHost);

    let addresses: LookupAddress[];
    try {
        addresses = await lookup(normHost);
    } catch (err: any) {
        throw new SsrfSecurityError(`DNS resolution failed for ${normHost}: ${err.message}`);
    }

    if (!addresses || addresses.length === 0) {
        throw new SsrfSecurityError(`DNS resolution returned no A or AAAA records for ${normHost}`);
    }

    for (const addr of addresses) {
        validateIpString(addr.address);
    }

    // Prefer IPv4 to avoid IPv6 routing issues in container networks
    const selected = addresses.find((addr) => addr.family === 4) || addresses[0];
    return { pinnedIp: selected.address, family: selected.family };
}

/**
 * Create a DNS lookup function pinned to an already-validated IP address and family.
 *
 * Node 22 defaults net.connect to autoSelectFamily: true, which passes { all: true }
 * and expects cb(null, [{ address, family }]). When all is falsy or omitted, the legacy
 * cb(null, address, family) form is expected.
 *
 * It must never call back synchronously. dns.lookup always answers on a later tick, and
 * http/https/net depend on that: the ClientRequest attaches its socket listeners only after the
 * agent's createConnection returns. A synchronous answer runs connect() inside createConnection,
 * so a connect that fails at once (EPERM/EACCES from an egress firewall, ENETUNREACH for an IPv6
 * address with no route, EAFNOSUPPORT) emits its error on a socket nobody listens to yet: an
 * uncaught exception that takes the whole node down, from the Pulse scheduler every 5 minutes.
 */
export function createCustomLookup(pinnedIp: string, family: number) {
    return (_host: string, lookupOpts: any, callback?: any) => {
        const cb = typeof lookupOpts === 'function' ? lookupOpts : callback;
        if (typeof cb !== 'function') return;

        const isAll = typeof lookupOpts === 'object' && lookupOpts !== null && Boolean(lookupOpts.all);
        process.nextTick(() => {
            if (isAll) {
                cb(null, [{ address: pinnedIp, family }]);
            } else {
                cb(null, pinnedIp, family);
            }
        });
    };
}

function createByteLimitTransform(maxBytes: number, onLimitExceeded: () => void): Transform {
    let bytesRead = 0;
    return new Transform({
        transform(chunk: Buffer, _encoding, callback) {
            bytesRead += chunk.length;
            if (bytesRead > maxBytes) {
                onLimitExceeded();
                callback(new PayloadTooLargeError(`Response exceeded maximum size limit of ${maxBytes} bytes`));
                return;
            }
            callback(null, chunk);
        },
    });
}

/**
 * Settle with whatever `work` produces, or reject with makeError() once ms have passed. The
 * underlying work is not cancellable (dns.lookup has no abort), so it is left to finish and its
 * result is dropped; the caller stops waiting on time either way.
 */
function withDeadline<T>(work: Promise<T>, ms: number, makeError: () => Error): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const handle = setTimeout(() => reject(makeError()), Math.max(0, ms));
        work.then(
            (value) => { clearTimeout(handle); resolve(value); },
            (err) => { clearTimeout(handle); reject(err); },
        );
    });
}

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_MAX_REDIRECTS = 5;

const DEFAULT_ALLOWED_CONTENT_TYPES = [
    'application/rss+xml',
    'application/atom+xml',
    'application/xml',
    'text/xml',
    'application/json',
    'text/plain',
    'text/html',
    'application/xhtml+xml',
];

/**
 * Resolve a hostname to a single pinned, SSRF-validated IP. The real implementation is
 * resolveAndPinHost; only the test hook below ever supplies a different one.
 */
export type HostResolver = (hostname: string) => Promise<PinnedResolution>;

/**
 * Test-only entry point. Runs the exact ssrfSafeFetch pipeline but with a caller-supplied host
 * resolver, so a test can aim it at a local server it controls without loosening a single check in
 * the guard. It is double-locked: the export is prefixed __ and it refuses to run unless the
 * process sets BEANPOOL_SSRF_TEST_HOOK=1, which nothing in production does. ssrfSafeFetch itself
 * never consults the env var and always resolves through resolveAndPinHost.
 */
export async function __ssrfSafeFetchWithResolverForTests(
    rawUrl: string,
    options: SsrfSafeFetchOptions,
    resolveHost: HostResolver
): Promise<SsrfSafeResponse> {
    if (process.env.BEANPOOL_SSRF_TEST_HOOK !== '1') {
        throw new SsrfSecurityError('The ssrfSafeFetch test hook is disabled (BEANPOOL_SSRF_TEST_HOOK is not 1)');
    }
    return ssrfSafeFetchInternal(rawUrl, options, resolveHost);
}

export async function ssrfSafeFetch(
    rawUrl: string,
    options: SsrfSafeFetchOptions = {}
): Promise<SsrfSafeResponse> {
    return ssrfSafeFetchInternal(rawUrl, options, resolveAndPinHost);
}

async function ssrfSafeFetchInternal(
    rawUrl: string,
    options: SsrfSafeFetchOptions = {},
    resolveHost: HostResolver = resolveAndPinHost
): Promise<SsrfSafeResponse> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
    const method = options.method ?? 'GET';
    const allowedTypes = options.allowedContentTypes ?? DEFAULT_ALLOWED_CONTENT_TYPES;
    if (options.body !== undefined && (method !== 'POST' || maxRedirects !== 0)) {
        throw new SsrfSecurityError('A request body is sent only by a POST that follows no redirect (maxRedirects: 0)');
    }

    // One budget for the whole call, not one per phase and not one per redirect hop. Every phase
    // below — the SSRF DNS pre-flight, connect, TLS, response headers, body streaming, and each
    // redirect hop — spends from this single deadline, so the call cannot outlive timeoutMs.
    const deadline = Date.now() + timeoutMs;
    const msLeft = () => deadline - Date.now();
    const timedOut = () => new RequestTimeoutError(`Request timed out after ${timeoutMs}ms`);

    let currentUrl = rawUrl;
    let redirectsRemaining = maxRedirects;
    const requestHeaders: Record<string, string> = {
        'User-Agent': 'BeanPool-Pulse/1.0 (+https://beanpool.org)',
        'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.9, */*;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        ...(options.headers || {}),
    };

    while (true) {
        let parsed: URL;
        try {
            parsed = new URL(currentUrl);
        } catch {
            throw new SsrfSecurityError(`Invalid URL string: ${currentUrl}`);
        }

        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new SsrfSecurityError(`Prohibited URL scheme: ${parsed.protocol} (only http: and https: allowed)`);
        }

        if (parsed.username || parsed.password) {
            throw new SsrfSecurityError('Embedded credentials (user:password@) in URL are prohibited');
        }

        const isHttps = parsed.protocol === 'https:';
        const hostname = parsed.hostname;
        const port = parsed.port ? Number(parsed.port) : (isHttps ? 443 : 80);

        // resolveHost does a DNS lookup, which has no timeout of its own: a resolver that never
        // answers used to hang the call forever, outside every timer. Race it against what is left
        // of the budget. The SSRF validation inside resolveHost is untouched — a slow lookup fails
        // the call, it never skips a check.
        if (msLeft() <= 0) throw timedOut();
        const { pinnedIp, family } = await withDeadline(resolveHost(hostname), msLeft(), timedOut);

        const customLookup = createCustomLookup(pinnedIp, family);

        const agentOptions = {
            lookup: customLookup,
            keepAlive: false,
        };

        const agent = isHttps ? new https.Agent(agentOptions) : new http.Agent(agentOptions);

        // Set once the response headers are in, so the deadline can tear the body stream down too.
        let activeIncoming: http.IncomingMessage | null = null;

        const response = await new Promise<{
            incoming: http.IncomingMessage;
            statusCode: number;
            statusText: string;
            headers: http.IncomingHttpHeaders;
            cleanup: () => void;
        }>((resolve, reject) => {
            let settled = false;
            const abortController = new AbortController();

            // Armed for what is LEFT of the whole-call budget, not a fresh timeoutMs, so a chain of
            // redirects cannot each buy another full timeout. It stays armed past the headers: the
            // caller reads the body through the stream below and the deadline must still bite there.
            const timeoutHandle = setTimeout(() => {
                const err = timedOut();
                abortController.abort(err);
                // Aborting destroys the request, but a response already handed to the caller does
                // not reliably surface that as an error on the body stream, so end it explicitly.
                activeIncoming?.destroy(err);
                // cleanup() unconditionally, on both branches: it also drops the listener on a
                // caller-supplied options.signal, which would otherwise be left attached for the
                // life of that signal once the deadline fired after the headers. It is idempotent,
                // so the body-read path calling it again later is harmless.
                cleanup();
                if (!settled) { settled = true; reject(err); }
            }, Math.max(0, msLeft()));

            const externalSignal = options.signal;
            const onExternalAbort = () => {
                abortController.abort(externalSignal?.reason || new Error('Aborted by caller'));
            };
            if (externalSignal) {
                externalSignal.addEventListener('abort', onExternalAbort, { once: true });
            }

            const cleanup = () => {
                clearTimeout(timeoutHandle);
                if (externalSignal) {
                    externalSignal.removeEventListener('abort', onExternalAbort);
                }
                agent.destroy();
            };

            const reqOptions: https.RequestOptions = {
                protocol: parsed.protocol,
                host: hostname,
                port,
                path: parsed.pathname + parsed.search,
                method,
                headers: {
                    ...requestHeaders,
                    Host: hostname,
                    ...(options.body !== undefined ? { 'Content-Length': String(Buffer.byteLength(options.body)) } : {}),
                },
                lookup: customLookup,
                agent,
                signal: abortController.signal,
                ...(isHttps ? { servername: hostname } : {}),
            };

            const client = isHttps ? https.request(reqOptions) : http.request(reqOptions);

            client.on('response', (res) => {
                if (settled) { res.destroy(); return; }
                settled = true;
                activeIncoming = res;
                resolve({
                    incoming: res,
                    statusCode: res.statusCode || 0,
                    statusText: res.statusMessage || '',
                    headers: res.headers,
                    cleanup,
                });
            });

            client.on('error', (err) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(err);
            });

            client.end(options.body);
        });

        const status = response.statusCode;
        if ([301, 302, 303, 307, 308].includes(status)) {
            response.cleanup();
            response.incoming.destroy();

            const location = response.headers.location;
            if (!location) {
                throw new SsrfSecurityError(`Received redirect status ${status} without a Location header`);
            }

            redirectsRemaining--;
            if (redirectsRemaining < 0) {
                throw new SsrfSecurityError(`Maximum redirect limit of ${maxRedirects} exceeded`);
            }

            let nextUrl: URL;
            try {
                nextUrl = new URL(location, currentUrl);
            } catch {
                throw new SsrfSecurityError(`Invalid redirect Location URL: ${location}`);
            }

            if (nextUrl.origin !== parsed.origin) {
                delete requestHeaders['authorization'];
                delete requestHeaders['cookie'];
            }

            currentUrl = nextUrl.toString();
            continue;
        }

        const rawContentType = response.headers['content-type'] || '';
        const mimeType = rawContentType.split(';')[0].trim().toLowerCase();

        // Only enforce allowedContentTypes on successful 2xx responses.
        // For non-2xx responses (e.g. 403, 404, 500), upstream CDNs/servers return error
        // bodies (text/plain, text/html) that would otherwise mask the actual HTTP status.
        if (status >= 200 && status < 300) {
            if (mimeType && allowedTypes.length > 0) {
                const isAllowed = allowedTypes.some((allowed) =>
                    allowed === '*/*' || mimeType === allowed.toLowerCase()
                );
                if (!isAllowed) {
                    response.cleanup();
                    response.incoming.destroy();
                    throw new ProhibitedContentTypeError(`Prohibited Content-Type: ${mimeType}`);
                }
            }
        }

        const contentLengthHeader = response.headers['content-length'];
        if (contentLengthHeader) {
            const contentLength = parseInt(contentLengthHeader, 10);
            if (!isNaN(contentLength) && contentLength > maxBytes) {
                response.cleanup();
                response.incoming.destroy();
                throw new PayloadTooLargeError(`Content-Length ${contentLength} exceeds maximum limit of ${maxBytes} bytes`);
            }
        }

        const incomingStream = response.incoming;
        let responseStream: Readable = incomingStream;

        const contentEncoding = (response.headers['content-encoding'] || '').toLowerCase().trim();
        let decompressor: Transform | null = null;

        if (contentEncoding === 'gzip' || contentEncoding === 'x-gzip') {
            decompressor = zlib.createGunzip();
        } else if (contentEncoding === 'deflate') {
            decompressor = zlib.createInflate();
        } else if (contentEncoding === 'br') {
            decompressor = zlib.createBrotliDecompress();
        }

        const rawLimitTransform = createByteLimitTransform(maxBytes, () => {
            incomingStream.destroy();
            if (decompressor) decompressor.destroy();
            response.cleanup();
        });

        const chain: (Readable | Transform)[] = [incomingStream, rawLimitTransform];

        if (decompressor) {
            const decompressedLimitTransform = createByteLimitTransform(maxBytes, () => {
                incomingStream.destroy();
                decompressor?.destroy();
                response.cleanup();
            });

            responseStream = incomingStream
                .pipe(rawLimitTransform)
                .pipe(decompressor)
                .pipe(decompressedLimitTransform);
            chain.push(decompressor, decompressedLimitTransform);
        } else {
            responseStream = incomingStream.pipe(rawLimitTransform);
        }

        // .pipe() forwards data but never errors. Without this, a socket destroyed by the deadline
        // (or by a gzip failure mid-stream) leaves the tail of the chain open and the body read
        // hangs forever — which is exactly how an 8-second timeout became a 15-minute stall.
        const tail = responseStream;
        const failTail = (err: Error) => {
            if (!tail.destroyed) tail.destroy(err);
        };
        for (const link of chain) {
            if (link !== tail) link.on('error', failTail);
        }

        // The deadline can now fire before the caller ever calls .text()/.buffer(), and a HEAD
        // caller never calls them at all. Record the failure instead of emitting 'error' into a
        // stream with no listener, which would take the process down.
        let streamError: Error | null = null;
        let streamClosedEarly = false;
        tail.on('error', (err: Error) => { streamError = err; });
        tail.on('close', () => { if (!tail.readableEnded) streamClosedEarly = true; });

        const readBodyBuffer = async (): Promise<Buffer> => {
            if (streamError) {
                response.cleanup();
                throw streamError;
            }
            if (streamClosedEarly) {
                response.cleanup();
                throw timedOut();
            }
            const chunks: Buffer[] = [];
            return new Promise<Buffer>((resPromise, rejPromise) => {
                responseStream.on('close', () => {
                    if (!responseStream.readableEnded) {
                        response.cleanup();
                        rejPromise(streamError ?? timedOut());
                    }
                });
                responseStream.on('data', (chunk: Buffer) => chunks.push(chunk));
                responseStream.on('end', () => {
                    response.cleanup();
                    resPromise(Buffer.concat(chunks));
                });
                responseStream.on('error', (err) => {
                    response.cleanup();
                    incomingStream.destroy();
                    rejPromise(err);
                });
            });
        };

        return {
            status: response.statusCode,
            statusText: response.statusText,
            headers: response.headers,
            url: currentUrl,
            buffer: readBodyBuffer,
            text: async () => {
                const buf = await readBodyBuffer();
                return buf.toString('utf-8');
            },
            json: async <T = any>() => {
                const txt = (await readBodyBuffer()).toString('utf-8');
                return JSON.parse(txt) as T;
            },
        };
    }
}

// ============================================================================
// 3. XML, Entity & Date Parsing Helpers
// ============================================================================

const NAMED_ENTITIES: Record<string, string> = {
    'amp': '&',
    'lt': '<',
    'gt': '>',
    'quot': '"',
    'apos': "'",
    'nbsp': ' ',
    'ndash': '–',
    'mdash': '—',
    'lsquo': '‘',
    'rsquo': '’',
    'ldquo': '“',
    'rdquo': '”',
    'copy': '©',
    'reg': '®',
    'trade': '™',
    'hellip': '…',
};

export function decodeHtmlEntities(str: string): string {
    if (!str || !str.includes('&')) return str || '';

    return str.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z0-9]+);/g, (match, entity) => {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const code = parseInt(entity.slice(2), 16);
            if (!isNaN(code) && code >= 0 && code <= 0x10ffff) {
                try { return String.fromCodePoint(code); } catch { return match; }
            }
            return match;
        }
        if (entity.startsWith('#')) {
            const code = parseInt(entity.slice(1), 10);
            if (!isNaN(code) && code >= 0 && code <= 0x10ffff) {
                try { return String.fromCodePoint(code); } catch { return match; }
            }
            return match;
        }
        const lower = entity.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)) return NAMED_ENTITIES[entity];
        if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)) return NAMED_ENTITIES[lower];
        return match;
    });
}

export function cleanXmlText(raw: string | null | undefined): string {
    if (!raw || typeof raw !== 'string') return '';
    let text = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1');
    text = text.replace(/<[^>]+>/g, ' ');
    text = decodeHtmlEntities(text);
    if (text.includes('&')) {
        text = decodeHtmlEntities(text);
    }
    return text.replace(/\s+/g, ' ').trim();
}

function parseXmlAttributes(tagSnippet: string): Record<string, string> {
    const attrs: Record<string, string> = {};
    if (!tagSnippet) return attrs;
    const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let match: RegExpExecArray | null;
    while ((match = attrRegex.exec(tagSnippet)) !== null) {
        const name = match[1].toLowerCase();
        const value = match[2] ?? match[3] ?? match[4] ?? '';
        attrs[name] = decodeHtmlEntities(value.trim());
    }
    return attrs;
}

function extractTagContent(xml: string, tagNames: string[]): string | null {
    for (const tag of tagNames) {
        const escaped = tag.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
        const regex = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${escaped}>`, 'i');
        const match = xml.match(regex);
        if (match && match[1] !== undefined) {
            return match[1];
        }
    }
    return null;
}

function extractAllTags(
    xml: string,
    tagName: string
): Array<{ fullTag: string; attributes: Record<string, string>; content: string }> {
    if (!xml) return [];
    const escaped = tagName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    const regex = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${escaped}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${escaped}>|>)`, 'gi');
    const results: Array<{ fullTag: string; attributes: Record<string, string>; content: string }> = [];

    let match: RegExpExecArray | null;
    while ((match = regex.exec(xml)) !== null) {
        results.push({
            fullTag: match[0],
            attributes: parseXmlAttributes(match[1] || ''),
            content: match[2] || '',
        });
    }
    return results;
}

/** Query parameters that only say where a link was shared from or who shared it, never which page it is. */
export const SHARE_TRACKING_PARAM = /^(utm_[a-z0-9_]*|fbclid|gclid|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|igsh|si|feature|ref|ref_src|ref_url|share_id|is_from_webapp|sender_device|_r|_t)$/i;

/**
 * Which page a Pulse link names, to tell when a feed item is one a member already added by hand (one track, one item:
 * Damo, 13 Nov). The same for the link the member pasted (routes/pulse-submit.ts normalisePulseUrl) and the feed's own
 * link to it: http or https, a `www.` or `m.` host, a trailing slash, a fragment and share-tracking parameters say
 * nothing about which page it is. The path keeps its case. Null for anything that is not an http(s) address.
 */
export function pulseLinkKey(raw: string | null | undefined): string | null {
    if (!raw || typeof raw !== 'string') return null;
    try {
        const u = new URL(raw.trim());
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        const host = u.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
        const query = [...u.searchParams].filter(([name]) => !SHARE_TRACKING_PARAM.test(name))
            .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).sort().join('&');
        return `${host}${u.port ? `:${u.port}` : ''}${u.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`;
    } catch {
        return null;
    }
}

export function validateWebUrl(raw: string | null | undefined, baseUrl?: string | null): string | null {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    try {
        const u = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
            return u.toString();
        }
    } catch {
        if (/^https?:\/\//i.test(trimmed)) {
            return trimmed;
        }
    }
    return null;
}

const TIMEZONE_OFFSETS: Record<string, string> = {
    'UTC': '+0000', 'UT': '+0000', 'GMT': '+0000', 'Z': '+0000',
    'EST': '-0500', 'EDT': '-0400', 'CST': '-0600', 'CDT': '-0500',
    'MST': '-0700', 'MDT': '-0600', 'PST': '-0800', 'PDT': '-0700',
    'AEST': '+1000', 'AEDT': '+1100', 'ACST': '+0930', 'ACDT': '+1030', 'AWST': '+0800',
    'BST': '+0100', 'CET': '+0100', 'CEST': '+0200', 'JST': '+0900',
};

const MONTH_MAP: Record<string, number> = {
    'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5,
    'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11,
};

export function parseFeedDate(raw: string | null | undefined, fallbackIso?: string): string | null {
    if (!raw || typeof raw !== 'string') return fallbackIso || null;
    const trimmed = cleanXmlText(raw);
    if (!trimmed) return fallbackIso || null;

    try {
        const directParsed = Date.parse(trimmed);
        if (!isNaN(directParsed) && directParsed > 0 && directParsed < 3e12) {
            return new Date(directParsed).toISOString();
        }

        let cleaned = trimmed
            .replace(/^[a-zA-Z]{3,9},\s*/, '')
            .replace(/\s+/g, ' ')
            .trim();

        const tzMatch = cleaned.match(/\s+([a-zA-Z]{1,5}|[+-]\d{2}:?\d{2})$/);
        let tzOffsetMinutes = 0;
        let hasTz = false;

        if (tzMatch) {
            const tzStr = tzMatch[1].toUpperCase();
            if (TIMEZONE_OFFSETS[tzStr]) {
                const offsetStr = TIMEZONE_OFFSETS[tzStr];
                const sign = offsetStr[0] === '-' ? -1 : 1;
                const hours = parseInt(offsetStr.slice(1, 3), 10);
                const mins = parseInt(offsetStr.slice(3, 5), 10);
                tzOffsetMinutes = sign * (hours * 60 + mins);
                hasTz = true;
                cleaned = cleaned.slice(0, cleaned.length - tzMatch[0].length).trim();
            } else if (/^[+-]\d{2}:?\d{2}$/.test(tzStr)) {
                const cleanOffset = tzStr.replace(':', '');
                const sign = cleanOffset[0] === '-' ? -1 : 1;
                const hours = parseInt(cleanOffset.slice(1, 3), 10);
                const mins = parseInt(cleanOffset.slice(3, 5), 10);
                tzOffsetMinutes = sign * (hours * 60 + mins);
                hasTz = true;
                cleaned = cleaned.slice(0, cleaned.length - tzMatch[0].length).trim();
            }
        }

        const rfcMatch = cleaned.match(/^(\d{1,2})\s+([a-zA-Z]{3})\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/i);
        if (rfcMatch) {
            const day = parseInt(rfcMatch[1], 10);
            const monthStr = rfcMatch[2].toLowerCase();
            let year = parseInt(rfcMatch[3], 10);
            const hour = parseInt(rfcMatch[4], 10);
            const minute = parseInt(rfcMatch[5], 10);
            const second = rfcMatch[6] ? parseInt(rfcMatch[6], 10) : 0;

            if (year < 100) {
                year += year < 70 ? 2000 : 1900;
            }

            const month = MONTH_MAP[monthStr];
            if (month !== undefined && day >= 1 && day <= 31 && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
                const utcTimestamp = Date.UTC(year, month, day, hour, minute, second) - (hasTz ? tzOffsetMinutes * 60 * 1000 : 0);
                if (!isNaN(utcTimestamp)) {
                    return new Date(utcTimestamp).toISOString();
                }
            }
        }

        const isoMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:\s*([+-]\d{2}:?\d{2}|Z))?$/i.exec(trimmed);
        if (isoMatch) {
            const datePart = isoMatch[1];
            const timePart = isoMatch[2];
            let tzPart = isoMatch[3] || 'Z';
            if (tzPart !== 'Z' && !tzPart.includes(':') && tzPart.length === 5) {
                tzPart = `${tzPart.slice(0, 3)}:${tzPart.slice(3)}`;
            }
            const normalized = `${datePart}T${timePart}${tzPart}`;
            const tsNorm = Date.parse(normalized);
            if (!isNaN(tsNorm)) {
                return new Date(tsNorm).toISOString();
            }
        }
    } catch {
        // Fall through
    }

    return fallbackIso || null;
}

const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

export function extractYouTubeVideoId(input: string | null | undefined): string | null {
    if (!input || typeof input !== 'string') return null;
    const trimmed = cleanXmlText(input);
    if (!trimmed) return null;

    if (YOUTUBE_ID_PATTERN.test(trimmed)) {
        return trimmed;
    }

    const colonMatch = /(?:yt:video:|:video:)([a-zA-Z0-9_-]{11})\b/i.exec(trimmed);
    if (colonMatch) {
        return colonMatch[1];
    }

    try {
        const parsed = new URL(trimmed, 'https://www.youtube.com');
        const vParam = parsed.searchParams.get('v');
        if (vParam && YOUTUBE_ID_PATTERN.test(vParam)) {
            return vParam;
        }
        if (parsed.hostname.includes('youtu.be')) {
            const pathId = parsed.pathname.slice(1).split('/')[0];
            if (pathId && YOUTUBE_ID_PATTERN.test(pathId)) {
                return pathId;
            }
        }
        const pathMatch = /\/(?:v|embed|shorts|vi)\/([a-zA-Z0-9_-]{11})\b/i.exec(parsed.pathname);
        if (pathMatch) {
            return pathMatch[1];
        }
    } catch {
        const fallbackMatch = /(?:v=|youtu\.be\/|\/(?:v|embed|shorts|vi)\/)([a-zA-Z0-9_-]{11})\b/i.exec(trimmed);
        if (fallbackMatch) {
            return fallbackMatch[1];
        }
    }

    return null;
}

// ============================================================================
// 4. RSS 2.0 & Atom Feed Parsers
// ============================================================================

/**
 * Strip XML comments in O(N) time without regex backtracking.
 * Avoids quadratic ReDoS on attacker-controlled feeds with repeated unclosed `<!--` sequences.
 */
function stripXmlComments(xml: string): string {
    if (!xml.includes('<!--')) return xml;
    const parts: string[] = [];
    let cursor = 0;
    while (cursor < xml.length) {
        const start = xml.indexOf('<!--', cursor);
        if (start === -1) {
            parts.push(xml.slice(cursor));
            break;
        }
        const end = xml.indexOf('-->', start + 4);
        if (end === -1) {
            parts.push(xml.slice(cursor));
            break;
        }
        parts.push(xml.slice(cursor, start));
        cursor = end + 3;
    }
    return parts.join('');
}

export function parseRss2Feed(xml: string, options?: { fallbackPublishedAt?: string; baseUrl?: string }): ParsedPulseFeed {
    const fallbackIso = options?.fallbackPublishedAt || new Date().toISOString();
    const baseUrl = options?.baseUrl;

    if (!xml || typeof xml !== 'string') {
        return { title: 'Untitled Feed', link: null, description: null, items: [] };
    }

    try {
        const sanitizedXml = stripXmlComments(xml.replace(/\uFEFF/g, ''));

        const channelMatch = sanitizedXml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
        const channelHeader = channelMatch
            ? channelMatch[1].split(/<item\b/i)[0]
            : sanitizedXml.split(/<item\b/i)[0];

        const feedTitle = cleanXmlText(extractTagContent(channelHeader, ['title']) || 'Untitled Feed');
        const feedLink = validateWebUrl(cleanXmlText(extractTagContent(channelHeader, ['link']) || ''), baseUrl);
        const feedDesc = cleanXmlText(extractTagContent(channelHeader, ['description']) || '') || null;

        const itemBlocks: string[] = [];
        const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
        let match: RegExpExecArray | null;
        while ((match = itemRegex.exec(sanitizedXml)) !== null) {
            itemBlocks.push(match[1]);
        }
        if (itemBlocks.length === 0 && /<item\b/i.test(sanitizedXml)) {
            const parts = sanitizedXml.split(/<item\b[^>]*>/i);
            for (let i = 1; i < parts.length; i++) {
                const rawBlock = parts[i].split(/<\/item>/i)[0];
                if (rawBlock.trim()) itemBlocks.push(rawBlock);
            }
        }

        const items: ParsedPulseItem[] = [];
        for (const itemXml of itemBlocks) {
            try {
                const title = cleanXmlText(extractTagContent(itemXml, ['title', 'dc:title', 'media:title']) || 'Untitled');

                let link: string | null = null;
                const origLink = extractTagContent(itemXml, ['feedburner:origLink', 'origLink']);
                if (origLink) link = validateWebUrl(cleanXmlText(origLink), baseUrl);
                if (!link) {
                    const lContent = extractTagContent(itemXml, ['link']);
                    if (lContent) link = validateWebUrl(cleanXmlText(lContent), baseUrl);
                }
                if (!link) {
                    const atomLinks = [
                        ...extractAllTags(itemXml, 'atom:link'),
                        ...extractAllTags(itemXml, 'link'),
                    ];
                    for (const al of atomLinks) {
                        const href = al.attributes['href'];
                        const rel = al.attributes['rel'];
                        if (href && (!rel || rel === 'alternate')) {
                            link = validateWebUrl(href, baseUrl);
                            if (link) break;
                        }
                    }
                }

                let externalId: string | null = null;
                const guidMatch = itemXml.match(/<guid\b([^>]*)>([\s\S]*?)<\/guid>/i);
                if (guidMatch) {
                    externalId = cleanXmlText(guidMatch[2]);
                }
                if (!externalId && link) {
                    externalId = link;
                }
                if (!externalId) {
                    externalId = `hash:${crypto.createHash('sha256').update(`${title}|${link || ''}`).digest('hex')}`;
                }

                const publishedRaw = extractTagContent(itemXml, ['pubDate', 'pubdate', 'dc:date', 'date', 'published']);
                const publishedAt = parseFeedDate(publishedRaw, fallbackIso) || fallbackIso;

                let thumbnailUrl: string | null = null;
                const mediaThumbs = [
                    ...extractAllTags(itemXml, 'media:thumbnail'),
                    ...extractAllTags(itemXml, 'thumbnail'),
                ];
                for (const t of mediaThumbs) {
                    const url = t.attributes['url'] || t.attributes['href'];
                    if (url) {
                        thumbnailUrl = validateWebUrl(url, baseUrl);
                        if (thumbnailUrl) break;
                    }
                }
                if (!thumbnailUrl) {
                    const mediaContents = [
                        ...extractAllTags(itemXml, 'media:content'),
                        ...extractAllTags(itemXml, 'content'),
                        ...extractAllTags(itemXml, 'enclosure'),
                    ];
                    for (const mc of mediaContents) {
                        const url = mc.attributes['url'] || mc.attributes['href'];
                        const type = mc.attributes['type'] || '';
                        const medium = mc.attributes['medium'] || '';
                        if (url && (medium === 'image' || type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|avif)(\?|$)/i.test(url))) {
                            thumbnailUrl = validateWebUrl(url, baseUrl);
                            if (thumbnailUrl) break;
                        }
                    }
                }
                if (!thumbnailUrl) {
                    const itunesImages = extractAllTags(itemXml, 'itunes:image');
                    for (const ii of itunesImages) {
                        const url = ii.attributes['href'] || ii.attributes['url'];
                        if (url) {
                            thumbnailUrl = validateWebUrl(url, baseUrl);
                            if (thumbnailUrl) break;
                        }
                    }
                }
                if (!thumbnailUrl) {
                    const body = extractTagContent(itemXml, ['content:encoded', 'description', 'summary']) || itemXml;
                    const imgMatch = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/i.exec(body);
                    if (imgMatch) {
                        const src = imgMatch[1] ?? imgMatch[2] ?? imgMatch[3] ?? '';
                        thumbnailUrl = validateWebUrl(decodeHtmlEntities(src), baseUrl);
                    }
                }

                const summary = cleanXmlText(extractTagContent(itemXml, ['description', 'summary', 'content:encoded']) || '') || null;
                const author = cleanXmlText(extractTagContent(itemXml, ['dc:creator', 'author', 'creator']) || '') || null;

                items.push({
                    externalId,
                    url: link,
                    title: title || 'Untitled',
                    thumbnailUrl,
                    publishedAt,
                    summary,
                    author,
                });
            } catch {
                // Defensive per item
            }
        }

        return {
            title: feedTitle || 'Untitled Feed',
            link: feedLink,
            description: feedDesc,
            items,
        };
    } catch {
        return { title: 'Untitled Feed', link: null, description: null, items: [] };
    }
}

export function parseAtomFeed(xml: string, feedUrl?: string): ParsedPulseFeed {
    const emptyResult: ParsedPulseFeed = {
        title: 'Untitled Feed',
        link: null,
        description: null,
        items: [],
    };

    if (!xml || typeof xml !== 'string') {
        return emptyResult;
    }

    try {
        const cleanXml = stripXmlComments(xml.replace(/\uFEFF/g, ''));

        const feedTagMatch = /<feed\b([^>]*?)>/i.exec(cleanXml);
        let feedBase = feedUrl || null;
        if (feedTagMatch) {
            const feedAttrs = parseXmlAttributes(feedTagMatch[1]);
            const xmlBase = feedAttrs['xml:base'] || feedAttrs['base'];
            if (xmlBase) {
                feedBase = validateWebUrl(xmlBase, feedUrl);
            }
        }

        const firstEntryIndex = cleanXml.search(/<(?:[a-zA-Z0-9_-]+:)?entry\b/i);
        const headerXml = firstEntryIndex >= 0 ? cleanXml.slice(0, firstEntryIndex) : cleanXml;

        const feedTitle = cleanXmlText(extractTagContent(headerXml, ['title']) || 'Untitled Feed');
        const feedDesc = cleanXmlText(extractTagContent(headerXml, ['subtitle', 'description']) || '') || null;

        const feedLinks = extractAllTags(headerXml, 'link');
        let feedLink: string | null = null;
        for (const fl of feedLinks) {
            const rel = (fl.attributes['rel'] || 'alternate').toLowerCase().trim();
            const href = fl.attributes['href'] || fl.content.trim();
            if (href && (rel === 'alternate' || !feedLink)) {
                feedLink = validateWebUrl(href, feedBase);
                if (rel === 'alternate') break;
            }
        }

        const entryRegex = /<(?:[a-zA-Z0-9_-]+:)?entry\b([^>]*?)>([\s\S]*?)(?:<\/(?:[a-zA-Z0-9_-]+:)?entry>|(?=<(?:[a-zA-Z0-9_-]+:)?entry\b)|$)/gi;
        const items: ParsedPulseItem[] = [];

        let match: RegExpExecArray | null;
        while ((match = entryRegex.exec(cleanXml)) !== null) {
            const entryAttrs = parseXmlAttributes(match[1] || '');
            const entryBody = match[2] || '';

            let entryBase = feedBase;
            const entryXmlBase = entryAttrs['xml:base'] || entryAttrs['base'];
            if (entryXmlBase) {
                entryBase = validateWebUrl(entryXmlBase, feedBase);
            }

            let canonicalLink: string | null = null;
            const entryLinks = extractAllTags(entryBody, 'link');
            for (const l of entryLinks) {
                const rel = (l.attributes['rel'] || 'alternate').toLowerCase().trim();
                const href = l.attributes['href'] || l.content.trim();
                const type = (l.attributes['type'] || '').toLowerCase().trim();
                if (!href) continue;
                if (rel === 'alternate') {
                    if (!type || type === 'text/html' || type === 'application/xhtml+xml') {
                        canonicalLink = validateWebUrl(href, entryBase);
                        break;
                    } else if (!canonicalLink) {
                        canonicalLink = validateWebUrl(href, entryBase);
                    }
                } else if (rel !== 'self' && rel !== 'enclosure' && !canonicalLink) {
                    canonicalLink = validateWebUrl(href, entryBase);
                }
            }

            const ytVideoIdRaw = extractTagContent(entryBody, ['videoId', 'yt:videoId']);
            let ytVideoId = extractYouTubeVideoId(ytVideoIdRaw);
            const rawId = cleanXmlText(extractTagContent(entryBody, ['id']) || '');
            if (!ytVideoId && rawId) {
                ytVideoId = extractYouTubeVideoId(rawId);
            }
            if (!ytVideoId && canonicalLink) {
                ytVideoId = extractYouTubeVideoId(canonicalLink);
            }

            let externalId: string | null = null;
            if (ytVideoId) {
                externalId = ytVideoId;
            } else if (rawId) {
                externalId = rawId;
            } else if (canonicalLink) {
                externalId = canonicalLink;
            }

            const finalLink = canonicalLink || (ytVideoId ? `https://www.youtube.com/watch?v=${ytVideoId}` : null);

            const rawTitle = extractTagContent(entryBody, ['title', 'media:title']);
            const title = cleanXmlText(rawTitle) || 'Untitled';

            const publishedRaw = extractTagContent(entryBody, ['published', 'updated', 'pubDate', 'dc:date']);
            const publishedAt = parseFeedDate(publishedRaw) || new Date().toISOString();

            let thumbnailUrl: string | null = null;
            const thumbnails = extractAllTags(entryBody, 'thumbnail');
            let maxWidth = 0;
            for (const t of thumbnails) {
                const url = t.attributes['url'] || t.attributes['href'];
                if (url) {
                    const width = parseInt(t.attributes['width'] || '0', 10);
                    if (!thumbnailUrl || width > maxWidth) {
                        const val = validateWebUrl(url, entryBase);
                        if (val) {
                            thumbnailUrl = val;
                            maxWidth = width;
                        }
                    }
                }
            }
            if (!thumbnailUrl) {
                const mediaContents = [
                    ...extractAllTags(entryBody, 'content'),
                    ...extractAllTags(entryBody, 'enclosure'),
                ];
                for (const mc of mediaContents) {
                    const url = mc.attributes['url'] || mc.attributes['href'];
                    const medium = mc.attributes['medium'];
                    const type = mc.attributes['type'] || '';
                    if (url && (medium === 'image' || type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url))) {
                        thumbnailUrl = validateWebUrl(url, entryBase);
                        if (thumbnailUrl) break;
                    }
                }
            }
            if (!thumbnailUrl && ytVideoId) {
                thumbnailUrl = `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg`;
            }

            const rawSummary = extractTagContent(entryBody, ['summary', 'media:description', 'content', 'description']);
            const summary = cleanXmlText(rawSummary) || null;

            const authorXml = extractTagContent(entryBody, ['author']);
            const author = authorXml ? cleanXmlText(extractTagContent(authorXml, ['name']) || '') : null;

            if (!externalId && !finalLink && (!title || title === 'Untitled')) {
                continue;
            }

            items.push({
                externalId: externalId || `hash:${crypto.createHash('sha256').update(`${title}|${finalLink || ''}`).digest('hex')}`,
                url: finalLink,
                title,
                thumbnailUrl,
                publishedAt,
                summary,
                author,
            });
        }

        return {
            title: feedTitle || 'Untitled Feed',
            link: feedLink,
            description: feedDesc,
            items,
        };
    } catch {
        return emptyResult;
    }
}

export function parseFeedXml(xml: string, feedUrl?: string): ParsedPulseFeed {
    if (!xml || typeof xml !== 'string') {
        return { title: 'Untitled Feed', link: null, description: null, items: [] };
    }
    const lower = xml.slice(0, 2000).toLowerCase();
    if (lower.includes('<feed') || lower.includes('xmlns="http://www.w3.org/2005/atom"')) {
        return parseAtomFeed(xml, feedUrl);
    }
    return parseRss2Feed(xml, { baseUrl: feedUrl });
}

// ============================================================================
// 5. Instagram og:description Post Count Probe
// ============================================================================

export async function probeInstagramPostCount(urlOrHandle: string): Promise<number | null> {
    let targetUrl: string;
    if (/^https?:\/\//i.test(urlOrHandle)) {
        targetUrl = urlOrHandle;
    } else {
        const handle = urlOrHandle.replace(/^@/, '').trim();
        targetUrl = `https://www.instagram.com/${handle}/`;
    }

    try {
        const response = await ssrfSafeFetch(targetUrl, {
            timeoutMs: 8000,
            maxBytes: 1024 * 1024,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            },
        });

        const html = await response.text();

        const ogMatch = /<meta\s+[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i.exec(html)
            || /<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:description["']/i.exec(html)
            || /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i.exec(html);

        if (ogMatch) {
            const desc = ogMatch[1];
            const postMatch = /([0-9,]+)\s*(?:Posts|posts)\b/.exec(desc);
            if (postMatch) {
                const count = parseInt(postMatch[1].replace(/,/g, ''), 10);
                if (!isNaN(count) && count >= 0) {
                    return count;
                }
            }
        }
    } catch {
        // Plain fetch fails or is challenged by bot wall
    }

    return null;
}

// ============================================================================
// 6. Channel Resolution & Deduplication
// ============================================================================

/**
 * Extract canonical YouTube Channel ID (UC...) from channel HTML.
 * Inspects canonical link tags, og:url metadata, schema.org itemprop,
 * embedded ytInitialData JSON, and feed URLs.
 */
export function extractYouTubeChannelIdFromHtml(html: string): string | null {
    if (!html || typeof html !== 'string') return null;

    // 1. Direct feed link in link tag or href
    const feedLinkMatch = /<link\s+[^>]*href=["'](?:https?:\/\/(?:www\.)?youtube\.com)?\/feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,24})["']/i.exec(html)
        || /<link\s+[^>]*type=["']application\/rss\+xml["'][^>]*href=["'][^"']*channel_id=(UC[a-zA-Z0-9_-]{20,24})["']/i.exec(html)
        || /href=["'][^"']*\/feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,24})["']/i.exec(html);
    if (feedLinkMatch) return feedLinkMatch[1];

    // 2. Canonical / og:url link to /channel/UC...
    const canonicalMatch = /<link\s+[^>]*rel=["']canonical["'][^>]*href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,24})["']/i.exec(html)
        || /<meta\s+[^>]*property=["']og:url["'][^>]*content=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,24})["']/i.exec(html)
        || /<link\s+[^>]*href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,24})["'][^>]*rel=["']canonical["']/i.exec(html);
    if (canonicalMatch) return canonicalMatch[1];

    // 3. Schema.org / itemprop metadata
    const itempropMatch = /<meta\s+[^>]*itemprop=["'](?:identifier|channelId)["'][^>]*content=["'](UC[a-zA-Z0-9_-]{20,24})["']/i.exec(html)
        || /<meta\s+[^>]*content=["'](UC[a-zA-Z0-9_-]{20,24})["'][^>]*itemprop=["'](?:identifier|channelId)["']/i.exec(html);
    if (itempropMatch) return itempropMatch[1];

    // 4. Embedded ytInitialData JSON properties: "channelId":"UC...", "externalId":"UC...", "browseId":"UC..."
    const jsonMatch = /"(?:channelId|externalId|browseId)":\s*"(UC[a-zA-Z0-9_-]{20,24})"/i.exec(html);
    if (jsonMatch) return jsonMatch[1];

    // 5. Fallback: Any /channel/UC... URL in the HTML
    const genericChannelMatch = /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,24})/i.exec(html);
    if (genericChannelMatch) return genericChannelMatch[1];

    return null;
}

/**
 * Discover RSS or Atom feed URL from an HTML document's <link rel="alternate" ...> tags.
 */
export function discoverFeedUrlFromHtml(html: string, baseUrl: string): string | null {
    if (!html || typeof html !== 'string') return null;

    const linkTags = html.match(/<link\b[^>]*>/gi) || [];
    for (const tag of linkTags) {
        const relMatch = /\brel=["'](?:alternate|feed)["']/i.test(tag) || /\brel=["'][^"']*\balternate\b[^"']*["']/i.test(tag);
        if (!relMatch) continue;

        const typeMatch = /\btype=["'](application\/(?:rss\+xml|atom\+xml|xml)|text\/xml)(?:\s*;[^"']*)?["']/i.exec(tag);
        if (!typeMatch) continue;

        const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(tag);
        if (!hrefMatch) continue;

        const rawHref = decodeHtmlEntities(hrefMatch[1].trim());
        if (!rawHref) continue;

        try {
            const resolved = new URL(rawHref, baseUrl);
            if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
                return resolved.toString();
            }
        } catch {
            continue;
        }
    }

    return null;
}

/**
 * Build or resolve a YouTube channel's RSS feed URL.
 * If given a direct /channel/UC... or feed URL, returns immediately.
 * If given an @handle, /c/Name, /user/Name or vanity URL, fetches the channel page
 * via ssrfSafeFetch to resolve the canonical channel ID.
 */
export const YOUTUBE_HANDLE_PROBE_MAX_BYTES = 2 * 1024 * 1024;

export async function buildYouTubeFeedUrl(urlOrHandle: string): Promise<string | null> {
    if (!urlOrHandle) return null;
    const trimmed = urlOrHandle.trim();

    // 1. Direct feed URL
    if (trimmed.includes('youtube.com/feeds/videos.xml')) {
        return trimmed;
    }

    // 2. Direct channel ID URL (/channel/UC...)
    const channelMatch = /(?:youtube\.com\/channel\/)(UC[a-zA-Z0-9_-]{20,24})/i.exec(trimmed);
    if (channelMatch) {
        return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelMatch[1]}`;
    }

    // 3. Direct UC ID string
    if (/^UC[a-zA-Z0-9_-]{20,24}$/.test(trimmed)) {
        return `https://www.youtube.com/feeds/videos.xml?channel_id=${trimmed}`;
    }

    // 4. Normalise to full youtube.com URL for @handle, /c/Name, /user/Name with domain gating
    let targetUrl: string;
    if (/^https?:\/\//i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            const host = parsed.hostname.toLowerCase();
            if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
                targetUrl = trimmed;
            } else {
                return null;
            }
        } catch {
            return null;
        }
    } else if (/^(?:www\.)?(?:m\.)?youtube\.com\//i.test(trimmed) || /^youtu\.be\//i.test(trimmed)) {
        targetUrl = `https://${trimmed}`;
    } else if (trimmed.startsWith('@')) {
        targetUrl = `https://www.youtube.com/${trimmed}`;
    } else if (trimmed.startsWith('/')) {
        targetUrl = `https://www.youtube.com${trimmed}`;
    } else {
        targetUrl = `https://www.youtube.com/@${trimmed}`;
    }

    // 5. Fetch page using ssrfSafeFetch to resolve handle to channel id.
    //
    // The cap must clear the whole document, NOT just the <head>. A real YouTube
    // channel page is ~860KB and puts every usable identifier deep in the body:
    // measured on youtube.com/@beanpool, rel=canonical sits at byte ~746k,
    // browseId at ~760k and externalId at ~838k. An earlier 256KB cap therefore
    // tripped the byte limiter before a single identifier appeared — and the
    // limiter throws rather than truncating, so the probe failed outright and
    // every handle reported "Could not resolve YouTube channel ID from handle".
    try {
        const response = await ssrfSafeFetch(targetUrl, {
            timeoutMs: 8000,
            maxBytes: YOUTUBE_HANDLE_PROBE_MAX_BYTES,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
            },
        });

        const html = await response.text();
        const channelId = extractYouTubeChannelIdFromHtml(html);
        if (channelId) {
            return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
        }
    } catch {
        // Fetch failed or blocked by SSRF
    }

    return null;
}

/**
 * Extract numeric SoundCloud user ID from profile HTML.
 * Inspects iOS app meta tags, Google Play meta tags, api links, and schema metadata.
 */
export function extractSoundCloudUserIdFromHtml(html: string): string | null {
    if (!html || typeof html !== 'string') return null;
    const match = /soundcloud:\/\/(?:users|user):(\d+)/i.exec(html)
        || /soundcloud:(?:users|user):(\d+)/i.exec(html)
        || /["']soundcloud:(?:users|user):(\d+)["']/i.exec(html)
        || /api\.soundcloud\.com\/users\/(\d+)/i.exec(html);
    return match ? match[1] : null;
}

/**
 * Build or resolve a SoundCloud creator's public RSS feed URL.
 */
export async function buildSoundCloudFeedUrl(urlOrHandle: string): Promise<string | null> {
    if (!urlOrHandle) return null;
    const trimmed = urlOrHandle.trim();

    // 1. Direct feeds.soundcloud.com URL
    if (trimmed.includes('feeds.soundcloud.com/users/soundcloud:users:')) {
        return trimmed;
    }

    // 2. Normalise to full soundcloud.com URL
    let targetUrl: string;
    if (/^https?:\/\//i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            const host = parsed.hostname.toLowerCase();
            if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com') || host === 'snd.sc') {
                targetUrl = trimmed;
            } else {
                return null;
            }
        } catch {
            return null;
        }
    } else if (trimmed.startsWith('@')) {
        targetUrl = `https://soundcloud.com/${trimmed.slice(1)}`;
    } else {
        targetUrl = `https://soundcloud.com/${trimmed}`;
    }

    try {
        const response = await ssrfSafeFetch(targetUrl, {
            timeoutMs: 8000,
            maxBytes: 1024 * 1024,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
            },
        });

        if (response.status === 200) {
            const html = await response.text();
            const directFeed = discoverFeedUrlFromHtml(html, targetUrl);
            if (directFeed && directFeed.includes('feeds.soundcloud.com')) {
                return directFeed;
            }
            const userId = extractSoundCloudUserIdFromHtml(html);
            if (userId) {
                return `https://feeds.soundcloud.com/users/soundcloud:users:${userId}/sounds.rss`;
            }
            return directFeed || null;
        }
    } catch {
        // Fetch failed or blocked by SSRF
    }

    return null;
}

const YOUTUBE_OEMBED_ORIGIN = 'https://www.youtube.com';
const MAX_OEMBED_PROBES_PER_VISIT = 3;
const OEMBED_LIVE_TTL_MS = 12 * 60 * 60 * 1000;
const OEMBED_ABORT_COOLDOWN_MS = 15 * 60 * 1000;
const MAX_OEMBED_LIVE_CACHE_SIZE = 5000;

const oembedLiveCache = new Map<string, number>();
let oembedAbortCooldownUntil = 0;

function isRecentlyConfirmedLive(videoId: string, nowMs = Date.now()): boolean {
    const expiresAt = oembedLiveCache.get(videoId);
    if (expiresAt === undefined) return false;
    if (expiresAt <= nowMs) {
        oembedLiveCache.delete(videoId);
        return false;
    }
    return true;
}

function recordConfirmedLive(videoId: string, nowMs = Date.now()): void {
    if (oembedLiveCache.has(videoId)) {
        oembedLiveCache.delete(videoId);
    } else if (oembedLiveCache.size >= MAX_OEMBED_LIVE_CACHE_SIZE) {
        const oldestKey = oembedLiveCache.keys().next().value;
        if (oldestKey !== undefined) oembedLiveCache.delete(oldestKey);
    }
    oembedLiveCache.set(videoId, nowMs + OEMBED_LIVE_TTL_MS);
}

/** Tests only: clear the in-memory YouTube oEmbed live cache and abort cooldown. */
export function resetYouTubeOEmbedStateForTests(): void {
    oembedLiveCache.clear();
    oembedAbortCooldownUntil = 0;
}

/**
 * Whether a fetched XML body looks like a complete RSS or Atom document rather than a truncated
 * stream or an HTML error page served with HTTP 200. Gone-at-source checks only run against a
 * complete listing.
 */
export function isCompleteFeedXml(xml: string): boolean {
    if (!xml || typeof xml !== 'string') return false;
    const cleaned = stripXmlComments(xml.replace(/\uFEFF/g, '')).trim();
    if (!cleaned) return false;
    const head = cleaned.slice(0, 2000).toLowerCase();
    if (/<(?:[a-zA-Z0-9_-]+:)?feed\b/i.test(head) || head.includes('xmlns="http://www.w3.org/2005/atom"')) {
        return /<\/(?:[a-zA-Z0-9_-]+:)?feed\s*>/i.test(cleaned);
    }
    if (/<rss\b/i.test(head)) {
        return /<\/rss\s*>/i.test(cleaned);
    }
    if (/<rdf:rdf\b/i.test(head)) {
        return /<\/rdf:rdf\s*>/i.test(cleaned);
    }
    if (/<channel\b/i.test(head)) {
        return /<\/channel\s*>/i.test(cleaned);
    }
    return false;
}

/**
 * YouTube video ID to verify against www.youtube.com/oembed, or null when the item is not a
 * YouTube video (non-YouTube RSS/Atom items are never tombstoned without proof).
 */
function youTubeVideoIdForOEmbed(platform: string, externalId: string | null, url: string | null): string | null {
    if (platform === 'youtube') {
        const id = extractYouTubeVideoId(externalId) ?? extractYouTubeVideoId(url);
        return id && YOUTUBE_ID_PATTERN.test(id) ? id : null;
    }
    if (url) {
        try {
            const host = new URL(url).hostname.toLowerCase();
            if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
                const id = extractYouTubeVideoId(url);
                return id && YOUTUBE_ID_PATTERN.test(id) ? id : null;
            }
        } catch {
            return null;
        }
    }
    return null;
}

type OEmbedCheckOutcome = 'gone' | 'live' | 'abort' | 'unknown';

/**
 * Probe YouTube oEmbed on www.youtube.com (no redirects, routed through fetchFn so production
 * runs the full ssrfSafeFetch guard) to prove whether a video missing from channel RSS is gone.
 *
 * Only HTTP 404 unambiguously proves the video is deleted/gone.
 * HTTP 401 is also returned for live, public videos with embedding disabled (as well as some
 * age/region-restricted videos), which BeanPool opens directly on YouTube, so 401 is treated
 * as 'unknown' and never tombstoned.
 * HTTP 200 keeps the item (including videos that merely aged out of the 15-item RSS window).
 * HTTP 429, 403, 5xx, and network errors return 'abort' so probing stops immediately and backs off.
 */
async function checkYouTubeOEmbed(
    videoId: string,
    fetchFn: (url: string, options?: SsrfSafeFetchOptions) => Promise<SsrfSafeResponse>,
): Promise<OEmbedCheckOutcome> {
    if (!YOUTUBE_ID_PATTERN.test(videoId)) return 'unknown';
    const watchUrl = `${YOUTUBE_OEMBED_ORIGIN}/watch?v=${videoId}`;
    const oembedUrl = `${YOUTUBE_OEMBED_ORIGIN}/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    try {
        const res = await fetchFn(oembedUrl, {
            timeoutMs: 5000,
            maxBytes: 64 * 1024,
            maxRedirects: 0,
        });
        const status = res.status;
        if (typeof res.text === 'function') {
            await res.text().catch(() => '');
        }
        if (status === 404) return 'gone';
        if (status === 200) return 'live';
        if (status === 429 || status === 403 || status >= 500) return 'abort';
        return 'unknown';
    } catch {
        return 'abort';
    }
}

export interface ResolveChannelOptions {
    /** Tests only: fetches the channel's site and feed in place of ssrfSafeFetch (which refuses localhost). */
    fetchFn?: (url: string, options?: SsrfSafeFetchOptions) => Promise<SsrfSafeResponse>;
    /** Tests only: enable the in-memory oEmbed live cache & abort cooldown even when fetchFn is injected. */
    useOEmbedCache?: boolean;
}

/**
 * One visit to a channel: fetch its feed and list its newest items. `count` is the items listed or refreshed;
 * `leftForLater` the new ones its owner's day allowance had no room for (WRITER_LIMITS.pulseHarvestedItemsPerDay);
 * `tombstoned` the autolisted items proven gone at the source.
 */
export async function resolveChannel(channelId: string, options: ResolveChannelOptions = {}): Promise<{ count: number; error?: string; leftForLater?: number; tombstoned?: number }> {
    const fetchFn = options.fetchFn ?? ssrfSafeFetch;
    const channel = db.prepare(
        `SELECT id, owner_pubkey, platform, url, handle, category, supports_autolist,
                syndicate_to_node, fail_count, last_error, is_stale, created_at
           FROM creator_channels
          WHERE id = ? AND deleted_at IS NULL`
    ).get(channelId) as any;

    if (!channel) {
        return { count: 0, error: word('Channel not found') };
    }

    const now = new Date().toISOString();

    if (channel.platform === 'instagram') {
        const postCount = await probeInstagramPostCount(channel.url || channel.handle);
        if (postCount !== null) {
            db.prepare(
                `UPDATE creator_channels
                    SET post_count_seen = ?, fail_count = 0, last_error = NULL, is_stale = 0, updated_at = ?
                  WHERE id = ?`
            ).run(postCount, now, channel.id);
            return { count: postCount };
        } else {
            const nextFails = (channel.fail_count || 0) + 1;
            const isStale = nextFails >= 3 ? 1 : (channel.is_stale || 0);
            db.prepare(
                `UPDATE creator_channels
                    SET fail_count = ?, last_error = 'Failed to probe Instagram post count', is_stale = ?, updated_at = ?
                  WHERE id = ?`
            ).run(nextFails, isStale, now, channel.id);
            return { count: 0, error: word('Failed to probe post count') };
        }
    }

    if (channel.supports_autolist !== 1) {
        return { count: 0, error: channel.last_error || undefined };
    }

    try {
        let feedUrl: string | null = null;
        let feedXmlContent: string | null = null;

        if (channel.platform === 'youtube') {
            const directChannelMatch = /(?:youtube\.com\/channel\/)(UC[a-zA-Z0-9_-]{20,24})/i.exec(channel.url || '')
                || /(?:youtube\.com\/feeds\/videos\.xml\?channel_id=)(UC[a-zA-Z0-9_-]{20,24})/i.exec(channel.url || '');

            if (directChannelMatch) {
                feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${directChannelMatch[1]}`;
            } else {
                feedUrl = await buildYouTubeFeedUrl(channel.url || channel.handle || '');
                if (feedUrl) {
                    // Extract UC id and persist it on the channel row so subsequent lookups are instant
                    const ucMatch = /channel_id=(UC[a-zA-Z0-9_-]{20,24})/i.exec(feedUrl);
                    if (ucMatch) {
                        const canonicalChannelUrl = `https://www.youtube.com/channel/${ucMatch[1]}`;
                        db.prepare(
                            `UPDATE creator_channels
                                SET url = ?, updated_at = ?
                              WHERE id = ?`
                        ).run(canonicalChannelUrl, now, channel.id);
                    }
                } else {
                    const nextFails = (channel.fail_count || 0) + 1;
                    const isStale = nextFails >= 3 ? 1 : (channel.is_stale || 0);
                    const errMsg = 'Could not resolve YouTube channel ID from handle';
                    db.prepare(
                        `UPDATE creator_channels
                            SET fail_count = ?, last_error = ?, is_stale = ?, updated_at = ?
                          WHERE id = ?`
                    ).run(nextFails, errMsg, isStale, now, channel.id);
                    return { count: 0, error: errMsg };
                }
            }
        } else if (channel.platform === 'website' || channel.platform === 'rss') {
            const initialUrl = channel.url;
            if (!initialUrl) {
                return { count: 0, error: word('No URL available') };
            }

            const initialResp = await fetchFn(initialUrl, {
                timeoutMs: 8000,
                maxBytes: 256 * 1024,
            });

            // A 502 from the site's CDN returns an HTML error page, which has no
            // <link rel="alternate"> in it — so without this check a momentary outage was
            // read as "this site has no feed" and set supports_autolist = 0 permanently.
            // The default allowedContentTypes includes text/html, so this was never caught
            // upstream either.
            if (initialResp.status < 200 || initialResp.status >= 300) {
                throw new Error(`Upstream site returned HTTP ${initialResp.status}`);
            }

            const initialText = await initialResp.text();
            const trimmedLower = initialText.slice(0, 2000).trimStart().toLowerCase();
            const isHtml = trimmedLower.startsWith('<!doctype html') || trimmedLower.startsWith('<html') || /<html[\s>]/i.test(trimmedLower);
            const isDirectXml = !isHtml && (
                trimmedLower.startsWith('<?xml') ||
                /<(?:rss|feed)[\s>]/i.test(initialText) ||
                initialText.includes('xmlns="http://www.w3.org/2005/atom"')
            );

            if (isDirectXml) {
                feedUrl = initialUrl;
                feedXmlContent = initialText;
            } else {
                // Discover feed from HTML <link rel="alternate" ...>
                const discoveredFeed = discoverFeedUrlFromHtml(initialText, initialUrl);
                if (discoveredFeed) {
                    feedUrl = discoveredFeed;
                } else {
                    const noFeedMsg = "This site doesn't publish a feed — share posts manually";
                    db.prepare(
                        `UPDATE creator_channels
                            SET supports_autolist = 0, last_error = ?, fail_count = 0, is_stale = 0, updated_at = ?
                          WHERE id = ?`
                    ).run(noFeedMsg, now, channel.id);
                    return { count: 0, error: noFeedMsg };
                }
            }
        } else if (channel.platform === 'soundcloud') {
            const initialUrl = channel.url;
            if (!initialUrl) {
                return { count: 0, error: word('No URL available') };
            }
            feedUrl = await buildSoundCloudFeedUrl(initialUrl);
            if (feedUrl) {
                if (feedUrl !== initialUrl && feedUrl.includes('feeds.soundcloud.com')) {
                    db.prepare(
                        `UPDATE creator_channels SET url = ?, updated_at = ? WHERE id = ?`
                    ).run(feedUrl, now, channel.id);
                }
            } else {
                const nextFails = (channel.fail_count || 0) + 1;
                const isStale = nextFails >= 3 ? 1 : (channel.is_stale || 0);
                const errMsg = "SoundCloud profile has no public RSS feed — share tracks manually";
                db.prepare(
                    `UPDATE creator_channels
                        SET fail_count = ?, last_error = ?, is_stale = ?, updated_at = ?
                      WHERE id = ?`
                ).run(nextFails, errMsg, isStale, now, channel.id);
                return { count: 0, error: errMsg };
            }
        } else {
            feedUrl = channel.url;
        }

        if (!feedUrl) {
            return { count: 0, error: word('No feed URL available') };
        }

        let xml = feedXmlContent;
        if (!xml) {
            const response = await fetchFn(feedUrl, {
                timeoutMs: 8000,
                maxBytes: 2 * 1024 * 1024,
            });
            // Same trap, worse ending: an HTTP 500 error page parsed as feed XML yields
            // zero items, and the success path below then wrote supports_autolist = 1,
            // fail_count = 0, last_error = NULL — reporting a dead feed as a healthy poll
            // with no new posts, and wiping the failure counter that would have surfaced it.
            if (response.status < 200 || response.status >= 300) {
                throw new Error(`Upstream feed returned HTTP ${response.status}`);
            }
            xml = await response.text();
        }

        const parsed = parseFeedXml(xml, feedUrl);
        // Ingest all parsed items without an intake age filter. A 30-day intake window
        // silently dropped every item from any channel whose latest post was over a month old,
        // which is most channels — see docs/pulse-learn-lane.md section 0.2.
        // Cap intake at the retention budget. Without this the dedupe index — which is
        // PARTIAL (`WHERE external_id IS NOT NULL AND deleted_at IS NULL`) — lets a
        // tombstoned row fall out of the index, so the next resolve does not conflict with
        // it and inserts a brand new duplicate. A 50-item blog feed would then loop every
        // five minutes: resolve inserts 50, prune tombstones 30, resolve re-inserts those
        // 30 as new rows, forever. Taking only the newest N means prune never has anything
        // of this channel's to tombstone, so the cycle cannot start. It also bounds the
        // blast radius of an RSS feed that serves hundreds of items in one document.
        const intake = [...parsed.items]
            .sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0))
            .slice(0, PULSE_KEEP_PER_CHANNEL);

        let insertedOrUpdated = 0;
        // W-main: a new row spends the owner's day allowance, across all their channels; an item already listed
        // (a live row with this guid) is only refreshed and costs nothing. Past the allowance the rest wait for a later
        // visit, which finds them again: no error, so the channel stays healthy and in the rotation. Counted from the
        // rows (engine/writer-bounds.ts), pruned ones included, so a restart or a take-over carries the day with it.
        let leftForLater = 0;
        const isListed = db.prepare(
            'SELECT 1 FROM pulse_items WHERE channel_id = ? AND external_id = ? AND deleted_at IS NULL'
        );
        // One track, one item (Damo, 13 Nov: a track he added by its link came back from his SoundCloud feed 33 s later as a
        // second item). A link added by hand is stored under its address, the feed's copy under the feed's guid
        // (`tag:soundcloud,2010:tracks/…`), so the guid dedupe above never meets it. A new feed item whose own link names
        // the same page as one of this member's live items added by hand (or by an account sync) is that item, and is not
        // added again. Only those: feed items are never matched against each other (the guid does that), and a link more
        // than one item of this feed points at (a podcast whose every item links its home page) names no one item.
        const linkKeysInFeed = new Map<string, number>();
        for (const item of intake) {
            const key = pulseLinkKey(item.url);
            if (key) linkKeysInFeed.set(key, (linkKeysInFeed.get(key) ?? 0) + 1);
        }
        const addedByHand = new Set(
            (db.prepare(
                `SELECT url FROM pulse_items WHERE owner_pubkey = ? AND deleted_at IS NULL AND source != 'autolist' AND url IS NOT NULL`
            ).all(channel.owner_pubkey) as { url: string }[]).map(r => pulseLinkKey(r.url)).filter((k): k is string => k !== null)
        );
        const alreadyAddedByHand = (url: string | null): boolean => {
            const key = pulseLinkKey(url);
            return key !== null && linkKeysInFeed.get(key) === 1 && addedByHand.has(key);
        };

        const insertItem = db.prepare(
            `INSERT INTO pulse_items
                (id, channel_id, owner_pubkey, platform, external_id,
                 url, title, thumbnail_url, published_at, category,
                 source, muted, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'autolist', 0, ?, ?)
             ON CONFLICT(channel_id, external_id) WHERE external_id IS NOT NULL AND deleted_at IS NULL
             DO UPDATE SET
                url           = excluded.url,
                title         = excluded.title,
                thumbnail_url = excluded.thumbnail_url,
                updated_at    = excluded.updated_at`
        );

        db.transaction(() => {
            let allowance = pulseHarvestAllowance(channel.owner_pubkey);
            for (const item of intake) {
                const listed = item.externalId !== null && !!isListed.get(channel.id, item.externalId);
                if (!listed) {
                    if (alreadyAddedByHand(item.url)) continue;
                    if (allowance <= 0) { leftForLater++; continue; }
                    allowance--;
                }

                const itemId = `item_${crypto.randomBytes(12).toString('hex')}`;
                insertItem.run(
                    itemId,
                    channel.id,
                    channel.owner_pubkey,
                    channel.platform,
                    item.externalId,
                    item.url,
                    item.title,
                    item.thumbnailUrl,
                    item.publishedAt || now,
                    channel.category,
                    now,
                    now
                );
                insertedOrUpdated++;
            }

            db.prepare(
                `UPDATE creator_channels
                    SET supports_autolist = 1, fail_count = 0, last_error = NULL, is_stale = 0, updated_at = ?
                  WHERE id = ?`
            ).run(now, channel.id);
        })();

        // Gone-at-source verification: for YouTube autolist channels, an autolisted item that
        // disappeared from a complete successful fetch AND whose YouTube oEmbed answers 404 is
        // tombstoned via scrubPulseItems (deleted_at set, content NULLed, cached thumbnail evicted).
        // Never runs on failed/partial fetches, never tombstones on 401 (disabled embedding) or
        // 200 (aged out of the 15-item RSS window), caches both confirmed-live (200) and unknown
        // (401) video IDs so non-embeddable videos back off instead of starving older 404s behind
        // MAX_OEMBED_PROBES_PER_VISIT, aborts with a cooldown on 403/429/5xx/network errors, and
        // runs in its own try/catch so post-commit errors cannot overwrite healthy fetch state.
        let tombstoned = 0;
        const useOEmbedCache = options.useOEmbedCache ?? !options.fetchFn;
        if (channel.platform === 'youtube' && isCompleteFeedXml(xml)) {
            try {
                if (!useOEmbedCache || Date.now() >= oembedAbortCooldownUntil) {
                    const presentIds = new Set<string>();
                    for (const item of parsed.items) {
                        if (item.externalId) presentIds.add(item.externalId);
                        const vid = youTubeVideoIdForOEmbed(channel.platform, item.externalId, item.url);
                        if (vid) presentIds.add(vid);
                    }

                    const liveAutolist = db.prepare(
                        `SELECT id, platform, external_id, url
                           FROM pulse_items
                          WHERE channel_id = ? AND deleted_at IS NULL AND source = 'autolist' AND curated = 0
                          ORDER BY COALESCE(published_at, '') DESC, id DESC`
                    ).all(channel.id) as Array<{
                        id: string;
                        platform: string;
                        external_id: string | null;
                        url: string | null;
                    }>;

                    const missingWithVideoId: Array<{ id: string; videoId: string }> = [];
                    for (const row of liveAutolist) {
                        if (row.external_id && presentIds.has(row.external_id)) continue;
                        const videoId = youTubeVideoIdForOEmbed(row.platform, row.external_id, row.url);
                        if (!videoId || presentIds.has(videoId)) continue;
                        missingWithVideoId.push({ id: row.id, videoId });
                    }

                    const goneIds: string[] = [];
                    let probed = 0;
                    for (const entry of missingWithVideoId.slice(0, PULSE_KEEP_PER_CHANNEL)) {
                        if (probed >= MAX_OEMBED_PROBES_PER_VISIT) break;
                        if (useOEmbedCache && isRecentlyConfirmedLive(entry.videoId)) continue;
                        probed++;
                        const outcome = await checkYouTubeOEmbed(entry.videoId, fetchFn);
                        if (outcome === 'gone') {
                            goneIds.push(entry.id);
                        } else if (outcome === 'live' || outcome === 'unknown') {
                            if (useOEmbedCache) recordConfirmedLive(entry.videoId);
                        } else if (outcome === 'abort') {
                            if (useOEmbedCache) oembedAbortCooldownUntil = Date.now() + OEMBED_ABORT_COOLDOWN_MS;
                            break;
                        }
                    }

                    if (goneIds.length > 0) {
                        const scrubNow = new Date().toISOString();
                        tombstoned = db.transaction(() => {
                            let scrubbed = 0;
                            for (const id of goneIds) {
                                scrubbed += scrubPulseItems({ id }, scrubNow);
                            }
                            return scrubbed;
                        })();
                    }
                }
            } catch {
                // Best-effort post-commit verification must not overwrite healthy channel state
            }
        }

        // Not logged: an owner past the allowance would write a line at every visit.
        return {
            count: insertedOrUpdated,
            ...(leftForLater > 0 ? { leftForLater } : {}),
            ...(tombstoned > 0 ? { tombstoned } : {}),
        };
    } catch (err: any) {
        const nextFails = (channel.fail_count || 0) + 1;
        const isStale = nextFails >= 3 ? 1 : (channel.is_stale || 0);
        const errMsg = err?.message || String(err);

        db.prepare(
            `UPDATE creator_channels
                SET fail_count = ?, last_error = ?, is_stale = ?, updated_at = ?
              WHERE id = ?`
        ).run(nextFails, errMsg.slice(0, 500), isStale, now, channel.id);

        return { count: 0, error: errMsg };
    }
}

// ============================================================================
// 7. Retention Pruning (keep newest per channel) & Tombstone Scrubbing
// ============================================================================

/**
 * Takes a tombstoned item's cached thumbnail bytes off the node. Registered by pulse-thumbnail.ts
 * (which imports this module, so it cannot be imported back); a no-op until then, which only means
 * no cache has been built in this process.
 */
let evictPulseItemCache: (itemId: string) => void = () => {};
export function setPulseItemCacheEvictor(evict: (itemId: string) => void): void {
    evictPulseItemCache = evict;
}

function evictScrubbed(rows: { id: string }[]): void {
    for (const { id } of rows) {
        try { evictPulseItemCache(id); } catch { }
    }
}

/**
 * Single tombstone scrubbing helper conforming to Contract A:
 * Non-negotiable rule 1: Deleting an item sets deleted_at and NULLs url, title, and thumbnail_url
 * in the SAME statement so the deletion replicates without carrying the content.
 * The cached thumbnail goes too, so every path that deletes an item — owner delete, operator
 * takedown, channel delete, account purge, inactivity prune — removes the image from disk at once
 * rather than on its next request.
 */
export function scrubPulseItems(
    target: { channelId?: string; ownerPubkey?: string; id?: string },
    timestamp?: string
): number {
    const now = timestamp || new Date().toISOString();
    let query = `UPDATE pulse_items
                    SET deleted_at = ?, url = NULL, title = NULL, thumbnail_url = NULL, updated_at = ?
                  WHERE deleted_at IS NULL`;
    const params: any[] = [now, now];

    if (target.id) {
        query += ' AND id = ?';
        params.push(target.id);
    }
    if (target.channelId) {
        query += ' AND channel_id = ?';
        params.push(target.channelId);
    }
    if (target.ownerPubkey) {
        query += ' AND owner_pubkey = ?';
        params.push(target.ownerPubkey);
    }

    const scrubbed = db.prepare(query + ' RETURNING id').all(...params) as { id: string }[];
    evictScrubbed(scrubbed);
    return scrubbed.length;
}

export const PULSE_KEEP_PER_CHANNEL = 20;

/**
 * Retention: keep the latest N items per channel, replacing the time pruner.
 * Tombstones every non-curated item that is not among the newest keepPerChannel
 * for its channel, ordered by published_at DESC, id DESC. Curated items (curated = 1)
 * are never pruned, and are excluded from the keep-set too — otherwise they would eat
 * into a channel's budget and silently retain fewer of the member's own posts.
 */
export function prunePulseItems(keepPerChannel = PULSE_KEEP_PER_CHANNEL): number {
    const now = new Date().toISOString();

    const pruned = db.prepare(
        `UPDATE pulse_items
            SET deleted_at = ?, url = NULL, title = NULL, thumbnail_url = NULL, updated_at = ?
          WHERE deleted_at IS NULL AND curated = 0 AND id NOT IN (
              SELECT id FROM pulse_items p2
               WHERE p2.channel_id = pulse_items.channel_id AND p2.deleted_at IS NULL
                 AND p2.curated = 0
               ORDER BY p2.published_at DESC, p2.id DESC
               LIMIT ?
          )
          RETURNING id`
    ).all(now, now, keepPerChannel) as { id: string }[];

    evictScrubbed(pruned);
    return pruned.length;
}

// ============================================================================
// 8. Scheduler Tick
// ============================================================================

let isSchedulerRunning = false;
let schedulerTimer: NodeJS.Timeout | null = null;

export async function runPulseSchedulerTick(): Promise<void> {
    if (isSchedulerRunning) return;
    isSchedulerRunning = true;

    try {
        prunePulseItems(PULSE_KEEP_PER_CHANNEL);

        // Events: the 30-day scrub rides this tick rather than a sweep of its own
        // (docs/events-on-the-map.md §2.2). Caught here as well as inside, so a scrub that fails on a
        // locked database never stops the Pulse from resolving its channels.
        try {
            const scrubbedEvents = scrubEndedEvents();
            if (scrubbedEvents > 0) {
                console.log(`🧹 [Events] Scrubbed ${scrubbedEvents} event(s) 30 days past their end`);
            }
        } catch (e) {
            console.warn('[Events] 30-day scrub did not run this tick:', e);
        }

        // An owner's assistant's takedowns, 7 days old and not put back, become final (engine/agent-takedowns.ts), caught for the
        // same reason.
        try {
            const finalTakedowns = sweepTakedowns();
            if (finalTakedowns > 0) console.log(`🛡️ [Takedowns] ${finalTakedowns} post(s) taken down by an assistant 7 days ago removed`);
            // The forum's (slice F2b, engine/forum-takedowns.ts), on the same tick.
            const finalForum = sweepForumTakedowns();
            if (finalForum > 0) console.log(`🛡️ [Takedowns] ${finalForum} forum post(s) taken down by an assistant 7 days ago removed`);
        } catch (e) {
            console.warn('[Takedowns] The sweep did not run this tick:', e);
        }

        const channels = db.prepare(
            `SELECT id FROM creator_channels
              WHERE deleted_at IS NULL AND syndicate_to_node = 1 AND supports_autolist = 1
              ORDER BY fail_count ASC, updated_at ASC
              LIMIT 10`
        ).all() as { id: string }[];

        for (const ch of channels) {
            try {
                await resolveChannel(ch.id);
            } catch {
                // Ignore individual resolver failure in scheduler loop
            }
            await new Promise(r => setTimeout(r, 100));
        }
    } finally {
        isSchedulerRunning = false;
    }
}

export function startPulseScheduler(intervalMs = 5 * 60 * 1000): void {
    if (schedulerTimer) return;
    schedulerTimer = setInterval(() => {
        runPulseSchedulerTick().catch(() => {});
    }, intervalMs);
}

export function stopPulseScheduler(): void {
    if (schedulerTimer) {
        clearInterval(schedulerTimer);
        schedulerTimer = null;
    }
}

// ============================================================================
// 9. Contract B Feed Query & Item Muting
// ============================================================================

export interface PulseFeedOptions {
    cursor?: string;
    category?: string;
    limit?: number;
}

/**
 * Cards worked out when the feed is read, merged into its own order (slice KP: Local knowledge's, engine/knowledge.ts
 * knowledgePulseCards). The caller decides who gets them; a read without any is the feed as it always was.
 */
export interface PulseFeedExtras {
    extra?: readonly PulseKnowledgeCard[];
}

export interface PulseFeedPage<T> {
    items: T[];
    nextCursor: string | null;
}

/**
 * The feed's sort key. NULL published_at sorts as '' — last under DESC — so an
 * item the source gave no date for still has a stable, reachable position.
 * The two feed indexes in schema.sql index this exact expression; change one and
 * you must change the other or the feed silently starts scanning.
 */
const FEED_SORT_KEY = "COALESCE(i.published_at, '')";

/** Cursor is `<sort key>|<id>` — ISO timestamps carry no '|' and ids are hex. */
export function encodePulseCursor(publishedAt: string | null, id: string): string {
    return `${publishedAt ?? ''}|${id}`;
}

/**
 * Tolerant of a cursor with no id: that page boundary is then timestamp-only,
 * which is the pre-keyset behaviour and merely risks repeating an item rather
 * than skipping one.
 */
export function decodePulseCursor(cursor: string): { sortKey: string; id: string | null } {
    const sep = cursor.lastIndexOf('|');
    if (sep === -1) return { sortKey: cursor, id: null };
    return { sortKey: cursor.slice(0, sep), id: cursor.slice(sep + 1) || null };
}

/**
 * Whether the feed's order puts (key, id) after the cursor: the SQL's own keyset clause below, in JS, for a card that is
 * not a row. ISO times and ids are ASCII, which JS compares as SQLite's BINARY collation does.
 */
function afterCursor(key: string, id: string, cursor: { sortKey: string; id: string | null }): boolean {
    if (cursor.id === null) return key < cursor.sortKey;
    return key < cursor.sortKey || (key === cursor.sortKey && id < cursor.id);
}

/** The feed's order, newest first: `COALESCE(published_at, '') DESC, id DESC`. */
function feedOrder(a: { publishedAt: string | null; id: string }, b: { publishedAt: string | null; id: string }): number {
    const ka = a.publishedAt ?? '', kb = b.publishedAt ?? '';
    if (ka !== kb) return ka < kb ? 1 : -1;
    return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

/**
 * The Pulse's feed, a page at a time in keyset order (time, then id, newest first). `extra`: cards worked out at read time
 * (Local knowledge's, slice KP) merged into that same order, so the cursor keeps its shape (`<time>|<id>`, a card's id
 * `know_<day>` as any item's) and a page still holds `limit` items: one past a card resumes after it, never repeating or
 * skipping an item on either side of a tie. Home's Pulse card and an app that doesn't ask pass none.
 */
export function getPulseFeed(options?: PulseFeedOptions): PulseFeedPage<PulseFeedCard>;
export function getPulseFeed(options: PulseFeedOptions & PulseFeedExtras): PulseFeedPage<PulseFeedCard | PulseKnowledgeCard>;
export function getPulseFeed(options: PulseFeedOptions & PulseFeedExtras = {}): PulseFeedPage<PulseFeedCard | PulseKnowledgeCard> {
    const limit = Math.min(50, Math.max(1, typeof options.limit === 'number' ? options.limit : 20));
    const conditions: string[] = [
        'i.deleted_at IS NULL',
        'i.muted = 0',
        'c.deleted_at IS NULL',
        'c.syndicate_to_node = 1',
        "m.status = 'active'",
    ];
    const params: unknown[] = [];

    const hasCategory = Boolean(options.category && typeof options.category === 'string');
    if (hasCategory) {
        conditions.push('i.category = ?');
        params.push(options.category);
    }

    // Keyset pagination on (published_at, id), not published_at alone. A feed
    // routinely publishes a batch of items with one identical timestamp, and
    // `published_at < cursor` drops every one of them that did not fit on the
    // page. COALESCE keeps NULL-dated items reachable too: `NULL < cursor` is
    // NULL, so under the old clause they could never appear past page 1.
    const cursor = options.cursor && typeof options.cursor === 'string' ? decodePulseCursor(options.cursor) : null;
    if (cursor) {
        const { sortKey, id } = cursor;
        if (id === null) {
            conditions.push(`${FEED_SORT_KEY} < ?`);
            params.push(sortKey);
        } else {
            conditions.push(`(${FEED_SORT_KEY} < ? OR (${FEED_SORT_KEY} = ? AND i.id < ?))`);
            params.push(sortKey, sortKey, id);
        }
    }

    // One card per video across channels: when two live visible items share the same
    // (platform, external_id) on different channels (e.g. a BeanPool channel and a member's own
    // YouTube channel), keep one at read time without deleting either row.
    //
    // Excluded for 'website' and 'rss': `<guid>`/`<id>` values on self-hosted feeds are neither
    // globally unique across blogs nor authoritative, so cross-channel dedupe there would both
    // collapse unrelated posts and let an attacker's feed hijack a manually submitted website URL.
    //
    // Implemented as a CROSS JOIN-ordered NOT EXISTS anti-join backed by idx_pulse_items_platform_ext
    // so SQLite keeps the outer keyset cursor, ORDER BY, and LIMIT directly on idx_pulse_items_feed /
    // idx_pulse_items_category_feed with zero temp B-tree sorts.
    //
    // Tie-breaker order (strict total order on non-NULL values; smaller tuple wins):
    //   1. Official BeanPool channel / curated items / admin-added BeanPool channels
    //   2. Server-fetched ('curated'/'autolist') from an OAuth-verified channel, then other
    //      server-fetched ('curated'/'autolist'), then client-submitted ('manual'/'oauth')
    //   3. Earliest created_at, then published_at, then id
    let beanpoolPubkey: string | null = null;
    try {
        beanpoolPubkey = getBeanPoolPubkey();
    } catch {
        beanpoolPubkey = null;
    }

    const categorySubqueryClause = hasCategory ? 'AND i2.category = i.category' : '';
    const rows = db.prepare(
        `SELECT i.id, i.owner_pubkey, i.platform, i.url, i.title, i.thumbnail_url,
                i.published_at, i.category, i.source, c.oauth_verified_at,
                m.callsign, m.avatar_ref
           FROM pulse_items i
           CROSS JOIN creator_channels c ON c.id = i.channel_id
           CROSS JOIN members m ON m.public_key = i.owner_pubkey
          WHERE ${conditions.join(' AND ')}
            AND (
                i.platform IN ('website', 'rss')
                OR i.external_id IS NULL OR i.external_id = ''
                OR NOT EXISTS (
                    SELECT 1
                      FROM pulse_items i2
                      CROSS JOIN creator_channels c2 ON c2.id = i2.channel_id
                      CROSS JOIN members m2 ON m2.public_key = i2.owner_pubkey
                     WHERE i2.platform = i.platform
                       AND i2.external_id = i.external_id
                       AND i2.external_id IS NOT NULL AND i2.external_id != ''
                       AND i2.deleted_at IS NULL AND i2.muted = 0
                       AND i2.id != i.id
                       AND c2.deleted_at IS NULL AND c2.syndicate_to_node = 1
                       AND m2.status = 'active'
                       ${categorySubqueryClause}
                       AND (
                           CASE WHEN i2.channel_id = ? OR i2.curated = 1 OR (? IS NOT NULL AND i2.owner_pubkey = ?) THEN 0 ELSE 1 END,
                           CASE
                               WHEN i2.source IN ('curated', 'autolist') AND c2.oauth_verified_at IS NOT NULL THEN 0
                               WHEN i2.source IN ('curated', 'autolist') THEN 1
                               ELSE 2
                           END,
                           COALESCE(i2.created_at, ''),
                           COALESCE(i2.published_at, ''),
                           i2.id
                       ) < (
                           CASE WHEN i.channel_id = ? OR i.curated = 1 OR (? IS NOT NULL AND i.owner_pubkey = ?) THEN 0 ELSE 1 END,
                           CASE
                               WHEN i.source IN ('curated', 'autolist') AND c.oauth_verified_at IS NOT NULL THEN 0
                               WHEN i.source IN ('curated', 'autolist') THEN 1
                               ELSE 2
                           END,
                           COALESCE(i.created_at, ''),
                           COALESCE(i.published_at, ''),
                           i.id
                       )
                )
            )
          ORDER BY ${FEED_SORT_KEY} DESC, i.id DESC
          LIMIT ?`
    ).all(
        ...params,
        BEANPOOL_LEARN_CHANNEL_ID, beanpoolPubkey, beanpoolPubkey,
        BEANPOOL_LEARN_CHANNEL_ID, beanpoolPubkey, beanpoolPubkey,
        limit + 1
    ) as any[];

    const extra = (options.extra ?? []).filter(c => !cursor || afterCursor(c.publishedAt, c.id, cursor));
    if (extra.length > 0) {
        // Both lists in the feed's order, then the first limit + 1 of the two: the rows read are the limit + 1 after the
        // cursor, so whatever the merge keeps of them is in order and nothing between two of them is missing.
        const merged = [...rows.map(rowToFeedCard), ...extra].sort(feedOrder).slice(0, limit + 1);
        const more = merged.length > limit;
        const page = more ? merged.slice(0, limit) : merged;
        const end = more ? page[page.length - 1] : null;
        return { items: page, nextCursor: end ? encodePulseCursor(end.publishedAt, end.id) : null };
    }

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
    const nextCursor = last ? encodePulseCursor(last.published_at, last.id) : null;

    return { items: pageRows.map(rowToFeedCard), nextCursor };
}

/** A feed row as an app reads it. */
function rowToFeedCard(r: any): PulseFeedCard {
    return {
        id: r.id,
        ownerPubkey: r.owner_pubkey,
        callsign: r.callsign || 'Neighbour',
        avatarUrl: avatarUrlOf(r.owner_pubkey, r.avatar_ref),
        platform: r.platform,
        category: r.category,
        url: r.url || null,
        title: r.title || null,
        thumbnailUrl: r.thumbnail_url || null,
        publishedAt: r.published_at || null,
        source: r.source,
        isVerified: Boolean(r.oauth_verified_at),
    };
}

export function setPulseItemMute(actorPubkey: string, itemId: string, muted: boolean): { success: boolean; item: PulseFeedCard } {
    const row = db.prepare(
        `SELECT i.id, i.owner_pubkey, i.platform, i.url, i.title, i.thumbnail_url,
                i.published_at, i.category, i.source, i.muted, i.deleted_at,
                c.oauth_verified_at, m.callsign, m.avatar_ref
           FROM pulse_items i
           JOIN creator_channels c ON c.id = i.channel_id
           JOIN members m ON m.public_key = i.owner_pubkey
          WHERE i.id = ?`
    ).get(itemId) as any;

    if (!row || row.deleted_at !== null) {
        throw new PulseError('NOT_FOUND', 'Item not found.');
    }

    if (row.owner_pubkey !== actorPubkey) {
        throw new PulseError('NOT_YOURS', 'That item belongs to another member.');
    }

    const now = new Date().toISOString();
    const mutedInt = muted ? 1 : 0;

    db.prepare(
        `UPDATE pulse_items
            SET muted = ?, updated_at = ?
          WHERE id = ?`
    ).run(mutedInt, now, itemId);

    return {
        success: true,
        item: {
            id: row.id,
            ownerPubkey: row.owner_pubkey,
            callsign: row.callsign || 'Neighbour',
            avatarUrl: avatarUrlOf(row.owner_pubkey, row.avatar_ref),
            platform: row.platform,
            category: row.category,
            url: row.url || null,
            title: row.title || null,
            thumbnailUrl: row.thumbnail_url || null,
            publishedAt: row.published_at || null,
            source: row.source,
            isVerified: Boolean(row.oauth_verified_at),
        },
    };
}
