/**
 * The server's tables read with a word from outside its code answer their own keys only: a plain object answers
 * "constructor", "__proto__" and the like from Object.prototype (#3478, guide search). Each name goes through each pure
 * function that reads one and reads as not found, as core's table (packages/beanpool-core/src/__tests__/own-key-lookups.test.ts):
 *
 *  - commonsPlainText: an entity in Commons' markup ("&constructor;") stays as written.
 *  - nodeConfigKeyEntry: a staged copy's node_config key is unclassified.
 *  - channelIdentityFromRow: a stored row's platform has no identity (it threw on `.includes`).
 *  - differsInWords: a table the main server named reads as written.
 *  - postRemovedBody / postTakenDownBody / forumRemovedBody: a caller's reason is no reason, or the rules'.
 *
 * The report filter (routes/admin.ts), a peer's tombstone table (engine/sync.ts tombstoneNamesKey) and a staged copy's tables
 * (services/stager.ts) read the same way, by core's own(); they are not pure functions, and are read, not run, here.
 *
 * Run: SERVER_SUITES_ONLY=test-own-key-lookups TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */
import { commonsPlainText } from './agent/commons-pictures.js';
import { nodeConfigKeyEntry } from './engine/replication-manifest.js';
import { channelIdentityFromRow } from './engine/platform-identity.js';
import { differsInWords } from './services/standby-report.js';
import { postRemovedBody, postTakenDownBody, REMOVAL_REASON_LABELS } from './engine/moderation-notices.js';
import { forumRemovedBody } from './engine/forum-moderation.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}
function attempt<T>(fn: () => T): T | { threw: string } {
    try { return fn(); } catch (e) { return { threw: e instanceof Error ? e.message : String(e) }; }
}

const PROTOTYPE_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'] as const;
/** Words a table answered from Object.prototype would put in a notice or a page. */
const LEAKED = /function |\[object |native code/;

for (const name of PROTOTYPE_NAMES) {
    // Commons' markup lowercases the entity's name before the lookup, as the regex reads [a-z]+ only.
    const entity = `&${name.toLowerCase()};`;
    const plain = commonsPlainText(`Made by ${entity} Ana`);
    assert(!LEAKED.test(plain), `commonsPlainText: "${entity}" never reads as Object.prototype's (${JSON.stringify(plain)})`);

    assert(nodeConfigKeyEntry(name) === undefined, `nodeConfigKeyEntry("${name}"): unclassified`);

    const identity = attempt(() => channelIdentityFromRow(name, 'https://www.tiktok.com/@ana', 'ana'));
    assert(identity === null, `channelIdentityFromRow("${name}", …): no identity, no throw (${JSON.stringify(identity)})`);

    const words = differsInWords([name]);
    assert(words === name.replace(/_/g, ' '), `differsInWords(["${name}"]) reads as written (${JSON.stringify(words)})`);

    const removed = postRemovedBody('Eggs', name);
    assert(removed === postRemovedBody('Eggs', null), `postRemovedBody(…, "${name}"): no reason named (${JSON.stringify(removed)})`);

    const takenDown = postTakenDownBody('Eggs', name);
    assert(takenDown === postTakenDownBody('Eggs', 'rules') && !LEAKED.test(takenDown), `postTakenDownBody(…, "${name}"): the rules' reason`);

    const forum = forumRemovedBody('Eggs', name);
    assert(forum === forumRemovedBody('Eggs', null), `forumRemovedBody(…, "${name}"): no reason named (${JSON.stringify(forum)})`);
}

// What they know, they still read.
assert(commonsPlainText('Ana &amp; Ben') === 'Ana & Ben', 'commonsPlainText still reads &amp;');
assert(channelIdentityFromRow('tiktok', 'https://www.tiktok.com/@ana', 'ana') !== null, 'channelIdentityFromRow still reads a TikTok row');
assert(postRemovedBody('Eggs', 'spam').includes(REMOVAL_REASON_LABELS.spam), 'postRemovedBody still names a known reason');

console.log(`\n${passed}/${run} checks passed.`);
if (passed !== run) {
    console.error(`❌ ${run - passed} check(s) failed`);
    process.exit(1);
}
console.log('⭐️ Own-key lookups checks PASSED.');
process.exit(0);
