/**
 * No screen of the phone app shows a member's private key. It never had such a screen; the web's went in slice AS1, and
 * this keeps the phone the same. The rules, what they can't see, and the tests of the check itself are the web's:
 * apps/pwa/src/lib/private-key-screens.test-support.ts and private-key-never-shown.test.ts beside it.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { keyShownInApp } from '../../../pwa/src/lib/private-key-screens.test-support';

/**
 * The functions a phone screen may hand the private key to → what comes back. None gives the key back. Before you add one,
 * read it: a function whose answer holds the key (or the key in another form) must not be here.
 */
const TAKES_THE_KEY: Record<string, string> = {
    buildSignedHeaders: "a request's headers, signed with it (utils/crypto.ts)",
    makeOfflineTicket: 'an invite code signed with it (utils/member-statements.ts)',
    fetchNodeCallsign: "the account's name at a community, asked with a signed request (utils/db.ts)",
    openPairingPayloadOnPhone: "the account a browser sent, which readPairInAccount reads without a private key (core pairing-crypto.ts); the key here is the pairing's own, used once",
};

describe('no phone screen shows a private key', () => {
    const phone = keyShownInApp(path.resolve(__dirname, '../..'), TAKES_THE_KEY);

    it('reads every screen', () => {
        expect(phone.screens).toEqual(expect.arrayContaining(['app/(tabs)/settings.tsx', 'app/welcome.tsx', 'app/pair-device.tsx', 'components/AreaPicker.tsx']));
        expect(phone.screens.length).toBeGreaterThan(300);
    });

    it('a screen only asks whether the key is there, keeps it under its own name, or hands it to a function named above', () => {
        expect(phone.found).toEqual([]);
    });

    it('every function named above is still handed the key by a screen', () => {
        expect(phone.unused).toEqual([]);
    });
});
