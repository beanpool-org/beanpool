// no-key-as-name.test.mjs — a bit of a key is never a name (walk of 27 Dec 2026, row 2: a payment to an enterprise read "7D566FF8").
// Where an app knows no name for someone it says plain words: "A member", "An enterprise", "Someone" (core ledgerPeerName, and
// t() at each screen). This test reads both apps and core and fails on any cut-off key (`.slice(0, 8)`, `.substring(0, 12)`,
// `.slice(-6)`) that is not listed below, where the key itself is what is shown (a key line, a fingerprint) or nobody sees it.
// A new one: give the person or the enterprise its plain words. Only a key shown as a key belongs in SHOWN_AS_A_KEY.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['apps/native/app', 'apps/native/components', 'apps/native/utils', 'apps/native/services', 'apps/pwa/src', 'packages/beanpool-core/src'];

/** file → [the code around the cut, how many times it stands there]. */
const SHOWN_AS_A_KEY = {
    // The key's own line, under or beside a name.
    'apps/native/app/(tabs)/ledger.tsx': [['item.publicKey.slice(0, 12)}...</Text>', 1]],
    'apps/native/app/(tabs)/settings.tsx': [['{identity.publicKey.slice(0, 6)}...{identity.publicKey.slice(-6)}', 2], ['{item.pubkey.slice(0, 16)}...', 1]],
    'apps/native/app/pair-device.tsx': [['`${identity.publicKey.slice(0, 10)}...${identity.publicKey.slice(-6)}`', 2]],
    'apps/native/app/public-profile.tsx': [['{pubKeyStr.slice(0, 16)}...</Text>', 2], ['{pubKeyStr?.slice(0, 16)}...</Text>', 1]],
    'apps/native/components/InvitePeopleSheet.tsx': [["t('{prefix}…', { prefix: (item.publicKey ?? '').slice(0, 8) }", 1]],
    'apps/pwa/src/pages/LedgerPage.tsx': [['{m.publicKey.slice(0, 10)}...</span>', 1]],
    'apps/pwa/src/pages/PublicProfilePage.tsx': [['{pubkey.slice(0, 16)}...', 1]],
    'apps/pwa/src/pages/SettingsPage.tsx': [["const fingerprint = identity.publicKey.slice(0, 16) + '…';", 1], ['{item.pubkey.slice(0, 16)}...{item.pubkey.slice(-8)}', 2]],
    // Never on a screen: an element's id, a storage key, a photo's cache key.
    'apps/pwa/src/components/CreditCard.tsx': [['`credit-card-${memberPubkey.slice(0, 8)}`', 2]],
    'apps/pwa/src/components/CreditPeoplePanel.tsx': [['`credit-lines-${p.memberPubkey.slice(0, 16)}`', 2]],
    'apps/native/utils/break-glass.ts': [['`bp_breakglass.${host}.${publicKey.slice(0, 16)}`', 1]],
    'apps/native/utils/image-processing.ts': [['new Date(updatedAt).getTime() : pubkey.slice(0, 8)', 1]],
};

/** Cut to 4 to 16 characters, from either end: what fits where a name goes. */
const CUT = /\??\.\s*(?:slice|substring|substr)\(\s*(?:0\s*,\s*|-)(?:[4-9]|1[0-6])\s*\)/g;
/** A value that holds a key, by the last word of its name: `row.peer_pubkey`, `item.senderId`, `pk`, `windUpInitiatedBy`. */
const KEY_NAME = /(?:pub_?key|public_?key|sender_?id|peer_?id|signer|author|subject|initiated_?by|(?:^|[^a-z])(?:pk|key|by|peer|member|enterprise|treasury))(?:_?(?:str|hex))?$/i;

/** Every cut-off key in one file's code: `{ at, line, text }`. Comments and log lines are no screen. */
export function keyCuts(code) {
    const found = [];
    const lines = code.split('\n');
    for (const m of code.matchAll(CUT)) {
        const before = code.slice(Math.max(0, m.index - 160), m.index).trimEnd();
        // What is cut: a name (`a.b?.c!`), or a bracket of alternatives (`(a.key || '')`, `String(key)`), never a call's answer.
        const bracket = /(?:^|[^\w$]|\bString)\(([^()]*)\)$/.exec(before);
        const names = bracket ? bracket[1].split(/\|\||\?\?/) : [/[\w$.?!\]\[]*$/.exec(before)[0]];
        if (!names.some((n) => KEY_NAME.test(n.trim().replace(/[!?\]]+$/, '')))) continue;
        const line = code.slice(0, m.index).split('\n').length;
        const text = lines[line - 1].trim();
        if (/^(?:\/\/|\*|\/\*)/.test(text) || /\bconsole\.\w+\(/.test(text)) continue;
        found.push({ line, text });
    }
    return found;
}

function files(dir) {
    return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
        const at = `${dir}/${e.name}`;
        if (e.isDirectory()) return ['__tests__', 'node_modules', 'dist'].includes(e.name) ? [] : files(at);
        return /\.(?:ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [at] : [];
    });
}

test('no app shows a bit of a key as a name', () => {
    const all = DIRS.flatMap(files);
    assert.ok(all.length > 500, `both apps and core were read (${all.length} files)`);
    const wrong = [];
    for (const file of all) {
        const listed = SHOWN_AS_A_KEY[file] ?? [];
        const cuts = keyCuts(fs.readFileSync(path.join(ROOT, file), 'utf8'));
        for (const { line, text } of cuts) if (!listed.some(([code]) => text.includes(code))) wrong.push(`${file}:${line}  ${text}`);
        for (const [code, n] of listed) {
            const seen = cuts.filter(({ text }) => text.includes(code)).length;
            if (seen !== n) wrong.push(`${file}: listed ${n} time(s), found ${seen}: ${code}`);
        }
    }
    assert.deepEqual(wrong, [], `A bit of a key stands where a name goes: say "A member" or "An enterprise" with t() instead.\n${wrong.join('\n')}`);
});

test('the scan sees each way a key was cut into a name', () => {
    for (const code of [
        "let peerName = row.peer_pubkey.slice(0, 8).toUpperCase();",
        "const author = item.authorName || (item.senderId || '').slice(0, 8);",
        "const who = r.callsign || `${r.target_pubkey?.slice(0, 8)}…`;",
        "const name = otherPubkey.substring(0, 12) + '…';",
        "return p.callsign || t('Peer {id}', { id: p.peerId.slice(-8) });",
        "const by = keeper?.callsign || `${detail.windUpInitiatedBy.slice(0, 8)}…`;",
        "const name = item.subject?.slice(0, 8) || t('a member');",
        "return e.callsign || e.publicKey\n    .slice(0, 8);",
        "names.get(pk) || pk.slice(0, 8)", "own.callsign || pubKeyStr?.slice(0, 8)", "setName(String(pubkey).slice(0, 8))",
    ]) assert.equal(keyCuts(code).length, 1, code);
    for (const code of [
        "const day = post.eventStartLocal.slice(0, 10);", "const faces = active.slice(0, 5);", "    // the key's start: key.slice(0, 8)",
        "console.warn(`no such ${pubkey.slice(0, 8)}`);", "const first = members.slice(0, 3);",
        "vaultB64(sha256(depositPublicKey).slice(0, 8))", "`&cdata=${publicKey.slice(0, 32)}`",
    ]) assert.equal(keyCuts(code).length, 0, code);
});
