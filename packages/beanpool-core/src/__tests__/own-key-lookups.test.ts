/**
 * Every core table read with a word from outside the code (a member's, a server's, another node's, a stored post's) answers
 * its own keys only. A plain object answers Object.prototype's names: `TABLE['constructor']` is the Object function,
 * `TABLE['__proto__']` is Object.prototype, `'toString' in TABLE` is true. Guide search crashed on "constructor" (#3478); the
 * same root cause failed quietly in each function below. Each name goes through each function and reads as not found.
 */
import { describe, expect, it } from 'vitest';
import { own } from '../own-key.js';
import { LEGACY_CATEGORY_ALIASES, normalizeCategory } from '../pricing-catalog.js';
import { CURRENT_ZONE_IDS, zoneLabelFor, zonePlaceFor } from '../event-when.js';
import { HELP_MAP, helpSheetFor, phoneHelpKey, webHelpKey } from '../help-map.js';
import { logLineText, type NamesLogLine } from '../names-list-flows.js';
import { RISK_SHAPES, riskLevelOf } from '../credit-sight.js';
import type { Guide, GuidePage } from '../member-guide.js';

const PROTOTYPE_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'] as const;

/** Words a table answered from Object.prototype would put on a screen. */
const LEAKED = /function |\[object |native code/;

const GUIDE = { schema: 1, version: 1, hash: 'x', sections: [], guides: [] } as unknown as Guide<GuidePage>;

const logLine = (action: string): NamesLogLine => ({
    id: 'l1', actor: 'a'.repeat(64), actorCallsign: 'ana', action: action as NamesLogLine['action'], entryId: null, subject: null,
    subjectCallsign: null, at: '2026-12-26T10:00:00.000Z',
});

describe.each(PROTOTYPE_NAMES)('"%s" reads as not found', (name) => {
    it('own(): no entry, while a real key still answers', () => {
        expect(own(LEGACY_CATEGORY_ALIASES, name)).toBeUndefined();
        expect(own(CURRENT_ZONE_IDS, name)).toBeUndefined();
        expect(own(HELP_MAP, name)).toBeUndefined();
        expect(own(RISK_SHAPES, name)).toBeUndefined();
        expect(own(LEGACY_CATEGORY_ALIASES, 'food_produce')).toBe('food');
    });

    it('normalizeCategory: General, as any category it does not know', () => {
        expect(normalizeCategory(name)).toBe('general');
        expect(normalizeCategory(name.toUpperCase())).toBe('general');
    });

    it('zonePlaceFor / zoneLabelFor: the zone named as written, never a function as words', () => {
        expect(zonePlaceFor(`Europe/${name}`, 60)).toBe(name.replace(/_/g, ' '));
        expect(zoneLabelFor(`Europe/${name}`, 60)).not.toMatch(LEAKED);
    });

    it('phoneHelpKey / webHelpKey / helpSheetFor: no screen of that name', () => {
        expect(phoneHelpKey(`/${name}`)).toBe('home');
        expect(phoneHelpKey('/market', name)).toBe('market');
        expect(webHelpKey({ tab: name })).toBe('home');
        expect(webHelpKey({ tab: 'market', settings: true, settingsView: name })).toBe('settings');
        expect(webHelpKey({ tab: name, lobby: true })).toBe('lobby/home');
        expect(helpSheetFor(GUIDE, name)).toEqual({ title: null, text: null, slug: null, section: null });
    });

    it('logLineText: an action this build has no words for shows as the node sent it', () => {
        const text = logLineText(logLine(name), () => 'x');
        expect(text).toContain(`@ana ${name} ·`);
        expect(text).not.toMatch(LEAKED);
    });

    it('riskLevelOf: not known', () => {
        expect(riskLevelOf(name)).toBe('not_known');
    });
});

describe('the readers still read what they know', () => {
    it('own keys answer as before', () => {
        expect(normalizeCategory('Kids_Baby')).toBe('care');
        expect(normalizeCategory('tools')).toBe('tools');
        expect(zonePlaceFor('Europe/Kiev', 120)).toBe('Kyiv');
        expect(phoneHelpKey('/market')).toBe('market');
        expect(riskLevelOf('high')).toBe('high');
        expect(riskLevelOf(undefined)).toBe('not_known');
        expect(riskLevelOf(3)).toBe('not_known');
        expect(logLineText(logLine('settings'), () => 'x')).toContain('@ana changed the settings ·');
    });
});
