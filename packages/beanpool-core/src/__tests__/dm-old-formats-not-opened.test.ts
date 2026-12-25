// Only format 4 opens. A direct message sealed in format 2 or format 3 (the 1.2.x and 1.3.x apps) stays the hidden line it
// is, however early the node dates it: its words, its photo and the listing it was about. A format-4 line opens as always.
// The lines below are frozen as the 1.2.36 apps sealed them (`git show v1.2.36:packages/beanpool-core/src/dm-crypto.ts`,
// sealDmLine and encryptDmFormat2; the card by `git show 138245e6:packages/beanpool-core/src/chat-about.ts`), each with the
// key the two people share, so each would open if an older reader were still here.
import { describe, it, expect } from 'vitest';
import {
    checkDmThread, dmLineShownText, openDmLine, DM_LINE_NOT_VERIFIED_TEXT, type DmKeys, type DmPayload, type DmThreadLine,
} from '../dm-crypto.js';
import { chatAboutOfLine } from '../chat-about.js';
import { DM_LINE_VECTORS, DM_REFUSED_LINES, DM_VECTOR_CONVERSATION as CONV, DM_VECTOR_PEOPLE as P } from '../dm-line-vectors.js';

const anaKeys: DmKeys = { myEdPrivHex: P.ana.seedHex, peerEdPubHex: P.ben.publicKey };
/** Ben as the web app holds his key (PKCS8). */
const benKeys: DmKeys = { myEdPrivHex: P.ben.pkcs8Hex, peerEdPubHex: P.ana.publicKey };

/** Well before the 1.4.0 deploy (2026-11-11T19:16Z). */
const BEFORE_1_4 = '2026-11-05T09:00:00.000Z';

interface Frozen {
    from: 'ana' | 'ben';
    messageId: string;
    metadata: string | null;
    payload: DmPayload;
}

const ANA_FORMAT3: Frozen = {
    from: 'ana', messageId: 'a1000000-0000-4000-8000-0000000000a1', metadata: null,
    payload: { ciphertext: 'wzwS9jv+4ZzOkmOw2RwQZkwl1yT1Ien0cUDXfqMgAW3KcqK7D6RIJZ5R3tRdHMaQCT7+', nonce: 'x25519-xc20p-v2:6VEJ6xWeV80teKZlbSURivn51V4v1RPG' },
};
const BEN_FORMAT3_REPLY: Frozen = {
    from: 'ben', messageId: 'b1000000-0000-4000-8000-0000000000b1', metadata: JSON.stringify({ replyToId: 'a1000000-0000-4000-8000-0000000000a1' }),
    payload: { ciphertext: 'vrEiYuzTSwUAnMEGKE2egQ2a1pN/ohi9I2SicPv0Z0KZwDEd+t0qNpSvDKismLwjZtfMSyUNu7LkGLF4ZxsMpAfxsa3ARfYELko=', nonce: 'x25519-xc20p-v2:c4gH45GZrExuChkLMyCU9BRaBduVWhIR' },
};
const BEN_FORMAT2: Frozen = {
    from: 'ben', messageId: 'b3000000-0000-4000-8000-0000000000b3', metadata: null,
    payload: { ciphertext: '1sEwoELA5nPBDjUC4L3ud8ZS2mQyPcH3sKKiHb22nGOLeCIaxj5vrM5YJ94=', nonce: 'x25519-xc20p-v2:BR08WHIzdgVdcxUofMjTSNa5DAVxvDoD' },
};
/** A 1.3.x line with the signature that version sent beside it. */
const ANA_FORMAT3_13: Frozen = { ...DM_REFUSED_LINES[0] };
/** The photo of ANA_FORMAT3's message (format 3) and of BEN_FORMAT2's (format 2). */
const ANA_PHOTO_FORMAT3: DmPayload = { ciphertext: 'Nusq7/5x37w4bDDL1B4AABX39k5fbsKnL9hmOkM2R6lUeyBylWwtMQBJ6noEw3wlpnYgJvx9Mn5a6EHfmg==', nonce: 'x25519-xc20p-v2:xGu+UXZMTvUc9au4+KV0zmZ5cZS5yJAm' };
const BEN_PHOTO_FORMAT2: DmPayload = { ciphertext: 'Ha7xEhCH65PKLLC+wOfX0fLktdaeuj0RcVvnhOm841Izx+SyXqKSywA+GLwMEnKG4f1nAr1hfPWt/5xRS4w=', nonce: 'x25519-xc20p-v2:SfphUxkcIq8gf9J7Sx1lBGQuR6Qb+SG8' };
/** The listing ANA_FORMAT3's message was about, sealed in format 3 (#3007). */
const ANA_ABOUT_FORMAT3: DmPayload = { ciphertext: 'uKLX4e46eriDoWGk6YJGv1mNA7m/Usqz8Z8QJH4C4ofYgn3DXRDjtjnKIwk8TaZ3+eEHjhzgXurqlfq65Zrx1geb8tLtSozFqgFUoivMzFt+', nonce: 'x25519-xc20p-v2:goO1K74NOUQFHr6r00voSrp/RiHSC2ao' };

const rowOf = (f: Frozen, timestamp: string | null, metadata: string | null = f.metadata): DmThreadLine => ({
    id: f.messageId, authorPubkey: P[f.from].publicKey, ciphertext: f.payload.ciphertext, nonce: f.payload.nonce, type: 'text',
    metadata, timestamp,
});

const FORMAT4 = DM_LINE_VECTORS[1];

describe('only format 4 opens: an older line stays hidden, however early it is dated', () => {
    const OLD: Array<[string, Frozen]> = [
        ['format 2 (an app before 2 October 2026)', BEN_FORMAT2],
        ['format 3 (1.2.36)', ANA_FORMAT3],
        ['format 3, a reply (1.2.36)', BEN_FORMAT3_REPLY],
        ['format 3 as a 1.3.x app sent it, its signature beside it', ANA_FORMAT3_13],
    ];
    const ROWS: Array<{ label: string; line: DmThreadLine; opens: string | null }> = [
        ...OLD.flatMap(([label, f]) => [
            { label: `${label}, dated before 1.4.0`, line: rowOf(f, BEFORE_1_4), opens: null },
            { label: `${label}, dated in the first release's form`, line: rowOf(f, '2026-11-05 09:00:00'), opens: null },
            { label: `${label}, dated after 1.4.0`, line: rowOf(f, '2026-11-12T08:00:00.000Z'), opens: null },
        ]),
        {
            label: 'format 4, dated before 1.4.0',
            line: { id: FORMAT4.messageId, authorPubkey: P[FORMAT4.from].publicKey, ciphertext: FORMAT4.payload.ciphertext, nonce: FORMAT4.payload.nonce, type: 'text', metadata: null, timestamp: BEFORE_1_4 },
            opens: FORMAT4.text,
        },
        {
            label: 'format 4, dated today',
            line: { id: FORMAT4.messageId, authorPubkey: P[FORMAT4.from].publicKey, ciphertext: FORMAT4.payload.ciphertext, nonce: FORMAT4.payload.nonce, type: 'text', metadata: null, timestamp: '2026-12-25T10:00:00.000Z' },
            opens: FORMAT4.text,
        },
    ];

    for (const { label, line, opens } of ROWS) {
        it(`${label}: ${opens === null ? 'hidden, as a line that could not be verified' : 'opens, signed by its sender'}`, () => {
            for (const keys of [anaKeys, benKeys]) {
                const v = checkDmThread([line], keys, CONV).get(line.id);
                if (opens === null) {
                    expect(v).toEqual({ text: null, format: null, after: null, mark: 'not-verified' });
                    expect(dmLineShownText(v)).toBe(DM_LINE_NOT_VERIFIED_TEXT);
                    expect(() => openDmLine({ ciphertext: line.ciphertext, nonce: line.nonce as string }, keys,
                        { conversationId: CONV, senderPubHex: line.authorPubkey, messageId: line.id, part: 'body', metadata: line.metadata })).toThrow();
                } else {
                    expect(v).toEqual({ text: opens, format: 4, after: null, mark: null });
                    expect(openDmLine({ ciphertext: line.ciphertext, nonce: line.nonce as string }, keys,
                        { conversationId: CONV, senderPubHex: line.authorPubkey, messageId: line.id, part: 'body', metadata: line.metadata }).text).toBe(opens);
                }
            }
        });
    }

    it('a thread of older lines before a format-4 line: only the format-4 line shows its words', () => {
        const lines = [rowOf(BEN_FORMAT2, '2026-09-20T10:00:00.000Z'), rowOf(ANA_FORMAT3, BEFORE_1_4), rowOf(BEN_FORMAT3_REPLY, '2026-11-05T09:01:00.000Z'), ROWS[ROWS.length - 1].line];
        const views = checkDmThread(lines, benKeys, CONV);
        expect(lines.map((l) => views.get(l.id)?.text ?? null)).toEqual([null, null, null, FORMAT4.text]);
        expect([...views.values()].some((v) => 'old' in v)).toBe(false);
    });

    it("an older line's photo stays locked: openDmLine refuses it as the attachment part", () => {
        for (const [f, photo] of [[ANA_FORMAT3, ANA_PHOTO_FORMAT3], [BEN_FORMAT2, BEN_PHOTO_FORMAT2]] as const) {
            for (const keys of [anaKeys, benKeys]) {
                expect(() => openDmLine(photo, keys,
                    { conversationId: CONV, senderPubHex: P[f.from].publicKey, messageId: f.messageId, part: 'attachment', metadata: null })).toThrow();
            }
        }
    });

    it('the listing an older line was about shows no card', () => {
        const metadata = { about: { ciphertext: ANA_ABOUT_FORMAT3.ciphertext, nonce: ANA_ABOUT_FORMAT3.nonce } };
        for (const keys of [anaKeys, benKeys]) {
            expect(chatAboutOfLine(keys, { conversationId: CONV, senderPubHex: P.ana.publicKey, messageId: ANA_FORMAT3.messageId, metadata })).toBeNull();
        }
    });
});
