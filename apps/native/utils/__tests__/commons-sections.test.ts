/**
 * Groups findable, no formal votes, on the worldwide community (Marty's card global-groups-votes, 2026-09-27;
 * utils/commons-sections.ts): the Commons screen shows only the sections a node has, Talk's Groups view offers
 * "Find groups" where the Commons tab is hidden, and nothing opens Decide on a node without Decisions. Every local
 * community, and every node that says nothing, exactly as before.
 *
 * Screens can't be drawn here (vitest.config.ts: logic, not screens), so the last block reads their source and checks
 * that each way into Decide, and the Talk → Find groups path, goes through the helpers tested above it.
 */

import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// Device modules, stubbed at the boundary (vitest.config.ts), for node-profile.ts: the signer's random bytes and storage.
vi.mock('expo-crypto', () => ({ getRandomBytes: vi.fn((len: number) => new Uint8Array(len)) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) },
}));
import {
    commonsSections, commonsSectionFor, commonsHeading, findGroupsInTalk, FIND_GROUPS_HREF,
    groupKindChips, commonsGroupRows, commonsGroupsEmpty, commonsChipLists, commonsFindFailed, type GroupKind,
    enterprisesOn, yoursRows, findHeading, yoursEmpty,
} from '../commons-sections';
import type { GroupItem } from '../db';
import { decisionsOn, readNodeProfile, type NodeFeatures } from '../node-profile';

/** What the global node reports (test-node-profile's BUILT_TODAY.global), read as the phone reads it. */
const GLOBAL = readNodeProfile({
    profile: 'global',
    features: {
        beans: false, escrow: false, enterprises: false, openJoin: true, knocks: false, distanceSearch: true,
        probation: true, autoHideReports: true, autoMute: true, guestListingsOnly: true, decisions: false,
    },
})!.features;
const LOCAL = readNodeProfile({
    profile: 'local',
    features: {
        beans: true, escrow: true, enterprises: true, openJoin: false, knocks: true, distanceSearch: true,
        probation: false, autoHideReports: false, autoMute: false, guestListingsOnly: false, decisions: true,
    },
})!.features;
/** A server from before the switch: says nothing about Decisions. */
const OLD_SERVER = readNodeProfile({ profile: 'local', features: { beans: true, escrow: true, enterprises: true } })!.features;
const AS_BEFORE: Array<[string, NodeFeatures | null | undefined]> = [
    ['local', LOCAL], ['a server from before the switch', OLD_SERVER], ['a node that says nothing', readNodeProfile({})!.features],
    ['no profile yet (null)', null], ['undefined', undefined],
];

describe('the node says whether it has formal Decisions', () => {
    it('the phone keeps what the node said', () => {
        expect(GLOBAL.decisions).toBe(false);
        expect(LOCAL.decisions).toBe(true);
        expect(readNodeProfile({ features: { decisions: 'no' } })!.features.decisions).toBeUndefined();
    });

    it('only a node that says outright it has none has none', () => {
        expect(decisionsOn(GLOBAL)).toBe(false);
        for (const [, f] of AS_BEFORE) expect(decisionsOn(f)).toBe(true);
    });
});

describe('the Commons screen shows the sections a node has', () => {
    it('everywhere as before but one list (pick 7): Decide and Groups, under the same title and words', () => {
        for (const [, f] of AS_BEFORE) {
            expect(commonsSections(f)).toEqual(['decide', 'groups']);
            expect(commonsHeading(f)).toEqual({
                title: 'Commons',
                description: 'What this community runs together: its pool, decisions, enterprises and groups.',
            });
            expect(commonsSectionFor(undefined, f)).toBe('decide');
            for (const s of ['decide', 'groups']) expect(commonsSectionFor(s, f)).toBe(s);
        }
    });

    it('a link to the old Enterprises section opens Groups, which holds them now', () => {
        for (const [, f] of AS_BEFORE) expect(commonsSectionFor('enterprises', f)).toBe('groups');
        expect(commonsSectionFor('enterprises', { ...LOCAL, decisions: false })).toBe('groups');
        expect(commonsSectionFor('enterprises', GLOBAL)).toBe('groups');
    });

    it('on the worldwide community: the groups list, and nothing else', () => {
        expect(commonsSections(GLOBAL)).toEqual(['groups']);
        expect(commonsHeading(GLOBAL)).toEqual({ title: 'Groups', description: 'Groups to join here, or start your own with +.' });
        for (const wanted of ['decide', 'enterprises', 'groups', '', undefined, null, 'junk']) {
            expect(commonsSectionFor(wanted, GLOBAL)).toBe('groups');
        }
    });

    it('decisionsPreview adds decide to sections where decisions are off', () => {
        expect(commonsSections(GLOBAL, { decisionsPreview: true })).toEqual(['decide', 'groups']);
        expect(commonsSectionFor('decide', GLOBAL, { decisionsPreview: true })).toBe('decide');
    });

    it("on the worldwide community that shows its switched-off features: the Commons heading over Example Valley, the real groups under it (review of #1852, finding 5)", () => {
        const showcase = { ...GLOBAL, showcase: true };
        expect(commonsSections(showcase)).toEqual(['groups']);
        expect(commonsHeading(showcase).title).toBe('Commons');
        expect(commonsHeading(showcase).description).toMatch(/from an example/);
        expect(commonsHeading(showcase).description).toMatch(/groups to join here/);
        // A node that hides them (showcase off) is the groups list it was.
        expect(commonsHeading({ ...GLOBAL, showcase: false }).title).toBe('Groups');
    });

    it('one switch at a time: no Decide where Decisions are off, no projects or enterprises where enterprises are', () => {
        expect(commonsSections({ ...LOCAL, decisions: false })).toEqual(['groups']);
        expect(commonsSectionFor('decide', { ...LOCAL, decisions: false })).toBe('groups');
        expect(commonsHeading({ ...LOCAL, decisions: false }).description).not.toMatch(/decision|vote/i);
        expect(commonsHeading({ ...LOCAL, decisions: false }).description).toMatch(/pool, enterprises and groups/);
        expect(commonsSections({ ...GLOBAL, decisions: true })).toEqual(['decide', 'groups']);
        expect(commonsHeading({ ...GLOBAL, decisions: true }).title).toBe('Commons');
        expect(commonsHeading({ ...GLOBAL, decisions: true }).description).toMatch(/decisions and groups/);
    });
});

describe('Groups is one list, with a kind chip each (pick 7)', () => {
    const group = (id: string, over: Partial<GroupItem> = {}) => ({ id, name: id, category: 'social', viewerStatus: null, ...over }) as unknown as GroupItem;
    const ent = (publicKey: string, over: { lifecycle?: string; goalAmount_c?: number | null } = {}) => ({ publicKey, ...over });
    const CHAT = [group('garden'), group('mine'), group('waiting', { viewerStatus: 'pending_approval' } as Partial<GroupItem>)];
    // A goal is whole hundredths of a Bean, as the node sends it (goalAmount_c): 500 and 200 Beans.
    const ENTS = [ent('roof', { lifecycle: 'bounded', goalAmount_c: 50000 }), ent('eggs', { lifecycle: 'ongoing' }), ent('kept', { lifecycle: 'ongoing' }), ent('shade', { goalAmount_c: 20000 })];
    const YOURS = [{ kind: 'group', id: 'mine' }, { kind: 'enterprise', id: 'kept' }];
    const keys = (kind: GroupKind, f: NodeFeatures | null | undefined = LOCAL) => commonsGroupRows(kind, CHAT, ENTS, YOURS, f).map(r => r.key);

    it('the chips: All, Projects, Enterprises, Chat groups; none where the node lists no projects or enterprises', () => {
        for (const [, f] of AS_BEFORE) {
            expect(groupKindChips(f).map(c => c.label)).toEqual(['All', '🌱 Projects', '🏛️ Enterprises', '👥 Chat groups']);
        }
        expect(groupKindChips(GLOBAL)).toEqual([]);
        expect(groupKindChips({ ...LOCAL, enterprises: false })).toEqual([]);
    });

    it('All: chat groups you could join, then projects and enterprises you do not keep', () => {
        expect(keys('all')).toEqual(['group:garden', 'enterprise:roof', 'enterprise:eggs', 'enterprise:shade']);
    });

    it('each chip lists its kind only: a goal in Beans or a bounded lifecycle is a project', () => {
        expect(keys('projects')).toEqual(['enterprise:roof', 'enterprise:shade']);
        expect(keys('enterprises')).toEqual(['enterprise:eggs']);
        expect(keys('chat')).toEqual(['group:garden']);
    });

    it('where the node has no projects or enterprises: chat groups only, whatever the chip', () => {
        for (const kind of ['all', 'projects', 'enterprises', 'chat'] as const) {
            expect(keys(kind, GLOBAL)).toEqual(['group:garden']);
            expect(keys(kind, { ...LOCAL, enterprises: false })).toEqual(['group:garden']);
        }
    });

    it('the empty list offers the right start: a project or enterprise on those chips, otherwise a group', () => {
        expect(commonsGroupsEmpty('projects', LOCAL)).toMatchObject({ title: 'No projects to back yet', action: 'project' });
        expect(commonsGroupsEmpty('enterprises', LOCAL)).toMatchObject({ title: 'No enterprises yet', action: 'enterprise' });
        expect(commonsGroupsEmpty('chat', LOCAL)).toMatchObject({ title: 'No other groups to join', action: 'group' });
        expect(commonsGroupsEmpty('all', LOCAL)).toMatchObject({ title: 'No others yet', action: null });
        for (const kind of ['all', 'projects', 'enterprises', 'chat'] as const) {
            expect(commonsGroupsEmpty(kind, GLOBAL)).toEqual({ title: 'No other groups to join', desc: 'Start one: a social circle, a working group, a guild.', action: 'group' });
        }
    });
});

describe('Talk → Find groups', () => {
    it('is offered only where the Commons tab is hidden', () => {
        expect(findGroupsInTalk(GLOBAL)).toBe(true);
        for (const [, f] of AS_BEFORE) expect(findGroupsInTalk(f)).toBe(false);
    });

    it('lands on the groups list, with no way into Decide', () => {
        expect(FIND_GROUPS_HREF).toEqual({ pathname: '/(tabs)/projects', params: { section: 'groups' } });
        expect(commonsSectionFor(FIND_GROUPS_HREF.params.section, GLOBAL)).toBe('groups');
        expect(commonsSections(GLOBAL)).not.toContain('decide');
        // On a local community the same link (the empty state's "Find a group to join") still lands on Groups.
        expect(commonsSectionFor(FIND_GROUPS_HREF.params.section, LOCAL)).toBe('groups');
    });
});

describe('the screens go through the helpers (source check)', () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf-8');

    /**
     * The JSX a `{cond && (` opens, from `from` on: from the line holding `open` to the first line after it that closes
     * it at the same indent. Throws if `open` is missing, so a check can't pass on an absent gate.
     */
    function block(src: string, open: string, from = 0): string {
        const lines = src.slice(from).split('\n');
        const i = lines.findIndex(l => l.includes(open));
        if (i < 0) throw new Error(`not found: ${open}`);
        const indent = lines[i].match(/^\s*/)![0];
        const end = lines.findIndex((l, j) => j > i && /^\s*\)}\s*$/.test(l) && l.match(/^\s*/)![0] === indent);
        if (end < 0) throw new Error(`no close for: ${open}`);
        return lines.slice(i, end + 1).join('\n');
    }

    it('Beans off + Decisions on: Commons tab stays for Decide + Groups, no enterprises or projects', () => {
        const offDecide = { beans: false, decisions: true };
        expect(commonsSections(offDecide)).toEqual(['decide', 'groups']);
        expect(enterprisesOn(offDecide)).toBe(false);
        expect(groupKindChips(offDecide)).toEqual([]);
        expect(findGroupsInTalk(offDecide)).toBe(false);
        expect(commonsHeading(offDecide)).toEqual({
            title: 'Commons',
            description: 'What this community runs together: its decisions and groups.',
        });

        // Even if enterprises are not explicitly false in features, beans: false drops them
        const beansOffOnly = { beans: false };
        expect(commonsSections(beansOffOnly)).toEqual(['decide', 'groups']);
        expect(enterprisesOn(beansOffOnly)).toBe(false);
        expect(groupKindChips(beansOffOnly)).toEqual([]);
        expect(findGroupsInTalk(beansOffOnly)).toBe(false);
    });

    it('Beans off + Decisions off: unchanged (Commons tab hidden, Groups only, groups via Talk)', () => {
        const allOff = { beans: false, decisions: false };
        expect(commonsSections(allOff)).toEqual(['groups']);
        expect(enterprisesOn(allOff)).toBe(false);
        expect(groupKindChips(allOff)).toEqual([]);
        expect(findGroupsInTalk(allOff)).toBe(true);
        expect(commonsHeading(allOff)).toEqual({
            title: 'Groups',
            description: 'Groups to join here, or start your own with +.',
        });
    });

    it('Talk: "Find groups" offered only where Commons tab is hidden', () => {
        expect(findGroupsInTalk(GLOBAL)).toBe(true);
        expect(findGroupsInTalk({ beans: false, decisions: false })).toBe(true);
        expect(findGroupsInTalk({ beans: false, decisions: true })).toBe(false);
        expect(findGroupsInTalk({ beans: false })).toBe(false);
        for (const [, f] of AS_BEFORE) expect(findGroupsInTalk(f)).toBe(false);
        expect(findGroupsInTalk({ ...GLOBAL, showcase: true })).toBe(false);
    });

    it('Talk: "Find groups" beside "New group" where findGroupsInTalk says, and both links to FIND_GROUPS_HREF', () => {
        const src = read('app/(tabs)/chats.tsx');
        expect(src).toContain('const findGroups = findGroupsInTalk(nodeProfile?.features);');
        expect(src).toContain('{findGroups && <FindGroupsButton onPress={() => router.push(FIND_GROUPS_HREF)} />}');
        expect(src).toContain('onFindGroups={() => router.push(FIND_GROUPS_HREF)}');
        expect(src.split('<FindGroupsButton').length - 1).toBe(1);
        expect(src).not.toContain("params: { section: 'groups' }");
        expect(read('components/YourGroupsPane.tsx')).toContain("accessibilityLabel={t('Find groups')}");
    });

    it('Commons: the section drawn is commonsSectionFor, and Decide, its pill and the propose form only where shown', () => {
        const src = read('app/(tabs)/projects.tsx');
        expect(src).toContain('const sections = commonsSections(reader.effective, { decisionsPreview });');
        expect(src).toContain("const showsDecide = sections.includes('decide');");
        expect(src).toMatch(/const activeSection = commonsSectionFor\([^;]*reader\.effective[^;]*\{ decisionsPreview \}/);
        expect(src).not.toMatch(/const \[activeSection,/);
        expect(src.split('<DecideSection').length - 1).toBe(1);
        expect(src.slice(src.lastIndexOf('\n', src.indexOf('<DecideSection')) - 60, src.indexOf('<DecideSection'))).toContain("{activeSection === 'decide' ? (");
        expect(block(src, '{showsDecide && (')).toContain("accessibilityLabel={t('Decide Section')}");
        const modal = block(src, '{showsDecide && !decisionsPreview && (', src.indexOf('{createGroup.modal}') - 800);
        expect(modal).toContain('<ProposeDecisionModal');
        expect(src.split('<ProposeDecisionModal').length - 1).toBe(1);
        // No Enterprises pill: Groups holds them (pick 7), with the kind chips from groupKindChips and the rows from
        // commonsGroupRows.
        expect(src).not.toContain('Enterprises Section');
        expect(block(src, '{sections.length > 1 && (')).toContain("accessibilityLabel={t('Groups Section')}");
        expect(src).toContain('const kindChips = groupKindChips(reader.effective);');
        expect(src).toContain('yourGroupsLive.items === null ? null : yourGroups');
        expect(src).toContain('return commonsGroupRows(groupKind, groups, sorted, yourGroups, reader.effective);');
        expect(src).toContain("data={activeSection === 'decide' ? [] : groupRows}");
        expect(src).toContain('const heading = commonsHeading(reader.effective);');
        expect(src).toContain('<PageTitle title={t(heading.title)}');
    });

    it("the header's vote icon asks for votes only where the node has Decisions, and draws them by Home's rule (PR #1483 review 4166559525, opus-1767 N3)", () => {
        const src = read('components/NeedsYouIcons.tsx');
        // Home's own vote line, asked as Home asks it (lands=enterprise), so a keepers' vote shows and opens the enterprise. Home is
        // asked where Decisions are on, and where bills are (DESIGN-getting-paid-fable §4.4: its bill lines, slice B2); a vote
        // still comes only from a node with Decisions (the node sends none without) and is drawn by Home's rule below.
        expect(src).toContain('const asksHome = decisionsOn(features) || features?.bills === true;');
        expect(src).toContain("asksHome ? settle(signedGet(homePath(['needs'])).then(r => (r.ok ? r.json() : null))) : null,");
        expect(src).toContain("needs.filter((i: HomeNeedsItem) => i?.kind === 'vote' || i?.kind === 'bill')");
        expect(src).toContain('...mergeNeeds(votes, null, now, features)');
        expect(src).not.toContain('getDecisions(');
        // Home's rule for a vote's landing, the one its own lines follow (mergeNeeds): Decisions on.
        expect(read('utils/home-cards.ts')).toContain("export const decideOnNode = (features: HomeAnswer['features']): boolean => features.decisions !== false;");
    });

    it("the header's 🛡️ words are told whether the node has Decisions, so an emergency suspension isn't called a vote where there is none", () => {
        const src = read('components/NeedsYouIcons.tsx');
        expect(src).toContain('admin: admin?.admin ? { ...admin.admin, decisions: decisionsOn(features) } : null,');
        expect(read('utils/needs-you.ts')).toContain('label: adminLabel(adminItems, { decisions: i.admin?.decisions }),');
    });
});

describe('yoursRows: kept enterprises and projects first (lead first, then by name), then groups', () => {
    it('puts kept enterprises/projects (lead first) before groups and drops events', () => {
        const kept1 = {
            id: 'ent-1',
            kind: 'enterprise' as const,
            name: 'Zeta Bakery',
            role: 'keeper',
            lifecycle: 'ongoing' as const,
            badge: null,
            conversationId: 'ent-1',
            avatarUrl: null,
            readOnly: false,
            lastMessage: null,
            unreadCount: 0,
            mute: null,
        };
        const kept2 = {
            id: 'ent-2',
            kind: 'enterprise' as const,
            name: 'Alpha Shade House',
            role: 'lead',
            lifecycle: 'bounded' as const,
            badge: null,
            conversationId: 'ent-2',
            avatarUrl: null,
            readOnly: false,
            lastMessage: null,
            unreadCount: 0,
            mute: null,
        };
        const kept3 = {
            id: 'ent-3',
            kind: 'enterprise' as const,
            name: 'Beta Eggs',
            role: 'lead',
            lifecycle: 'ongoing' as const,
            badge: null,
            conversationId: 'ent-3',
            avatarUrl: null,
            readOnly: false,
            lastMessage: null,
            unreadCount: 0,
            mute: null,
        };
        const grp = {
            id: 'grp-1',
            kind: 'group' as const,
            name: 'Garden Crew',
            role: 'convenor',
            badge: null,
            conversationId: 'grp-1',
            avatarUrl: null,
            readOnly: false,
            lastMessage: null,
            unreadCount: 0,
            mute: null,
        };
        const ev = {
            id: 'ev-1',
            kind: 'event' as const,
            name: 'Dinner Feast',
            role: 'going',
            badge: null,
            conversationId: 'ev-1',
            avatarUrl: null,
            readOnly: false,
            lastMessage: null,
            unreadCount: 0,
            mute: null,
        };

        const summaries = [
            { publicKey: 'ent-1', balance_c: 10000, liveOffers: 2 },
            { publicKey: 'ent-2', balance_c: 4000, goalAmount_c: 50000, currentAmount_c: 12000 },
            { publicKey: 'ent-3', balance_c: 4000, liveOffers: 3 },
        ];

        const res = yoursRows([kept1, grp, kept2, ev, kept3] as any, summaries as any);

        // Kept lead first (ent-2 Alpha, ent-3 Beta), then non-lead (ent-1 Zeta)
        expect(res.kept.map(k => k.chat.id)).toEqual(['ent-2', 'ent-3', 'ent-1']);
        // Joined summary by publicKey
        expect(res.kept[0].summary).toEqual(summaries[1]);
        expect(res.kept[1].summary).toEqual(summaries[2]);
        expect(res.kept[2].summary).toEqual(summaries[0]);

        // Groups kept
        expect(res.groups.map(g => g.id)).toEqual(['grp-1']);

        // Event dropped completely
        expect(res.kept.some(k => k.chat.id === 'ev-1')).toBe(false);
        expect(res.groups.some(g => g.id === 'ev-1')).toBe(false);
    });

    it('joins balance/goal from summary when summary is missing', () => {
        const kept = {
            id: 'ent-orphan',
            kind: 'enterprise' as const,
            name: 'Solo Enterprise',
            role: 'lead',
            lifecycle: 'ongoing' as const,
        };
        const res = yoursRows([kept] as any, []);
        expect(res.kept).toHaveLength(1);
        expect(res.kept[0].chat.id).toBe('ent-orphan');
        expect(res.kept[0].summary).toBeUndefined();
    });

    it('sorts safely when chat name is missing or undefined', () => {
        const keptNoName = {
            id: 'ent-noname',
            kind: 'enterprise' as const,
            role: 'lead',
        };
        const keptNamed = {
            id: 'ent-named',
            kind: 'enterprise' as const,
            name: 'Named Enterprise',
            role: 'lead',
        };
        const res = yoursRows([keptNoName, keptNamed] as any, []);
        expect(res.kept).toHaveLength(2);
    });
});

describe('findHeading: names the kinds shown per chip, or groups only where enterprises are off', () => {
    it('names the heading per chip on a local community', () => {
        expect(findHeading('all', LOCAL)).toBe('Groups, projects and enterprises here');
        expect(findHeading('projects', LOCAL)).toBe('Projects to back');
        expect(findHeading('enterprises', LOCAL)).toBe('Enterprises here');
        expect(findHeading('chat', LOCAL)).toBe('Groups you could join');
    });

    it('names groups you could join when enterprises are off, whatever the chip', () => {
        for (const chip of ['all', 'projects', 'enterprises', 'chat'] as const) {
            expect(findHeading(chip, GLOBAL)).toBe('Groups you could join');
            expect(findHeading(chip, { ...LOCAL, enterprises: false })).toBe('Groups you could join');
            expect(findHeading(chip, { ...LOCAL, beans: false })).toBe('Groups you could join');
        }
    });
});

describe('yoursEmpty: quiet line variant based on community shape', () => {
    it('offers start or find when beans + enterprises on', () => {
        expect(yoursEmpty(LOCAL)).toBe('Nothing of yours yet. Start something with +, or find one below.');
    });

    it('offers start or join when beans or enterprises off', () => {
        expect(yoursEmpty(GLOBAL)).toBe('No groups of yours yet. Start one with +, or join one below.');
        expect(yoursEmpty({ ...LOCAL, enterprises: false })).toBe('No groups of yours yet. Start one with +, or join one below.');
        expect(yoursEmpty({ ...LOCAL, beans: false })).toBe('No groups of yours yet. Start one with +, or join one below.');
    });
});

describe('commonsFindFailed: a failed read counts only on a chip that draws its list (B4 of the 23 Dec sweep, #3452 review)', () => {
    const group = (id: string) => ({ id, name: id, category: 'social', viewerStatus: null }) as unknown as GroupItem;
    const KINDS: GroupKind[] = ['all', 'projects', 'enterprises', 'chat'];
    const NODES: Array<[string, NodeFeatures | null | undefined]> = [
        ['enterprises on', LOCAL], ['says nothing', null], ['enterprises off', { ...LOCAL, enterprises: false }], ['Beans off', GLOBAL],
    ];
    const FAILS = [
        { groups: false, enterprises: false }, { groups: true, enterprises: false },
        { groups: false, enterprises: true }, { groups: true, enterprises: true },
    ];

    // Every chip, on every kind of node, with each read failing alone, both, and neither: the line shows exactly when a list
    // the chip draws (by commonsGroupRows' own rows) failed to be read.
    for (const [label, f] of NODES) {
        for (const kind of KINDS) {
            it(`${label}, chip ${kind}: the line follows the lists the chip draws`, () => {
                // A project (roof) and an enterprise (eggs), so each chip that draws that list draws a row of it.
                const rows = commonsGroupRows(kind, [group('garden')], [{ publicKey: 'roof', lifecycle: 'bounded' }, { publicKey: 'eggs', lifecycle: 'ongoing' }], [], f);
                const drawsChat = rows.some(r => r.kind === 'group');
                const drawsEnterprises = rows.some(r => r.kind === 'enterprise');
                expect(commonsChipLists(kind, f)).toEqual({ chat: drawsChat, enterprises: drawsEnterprises });
                for (const failed of FAILS) {
                    expect(commonsFindFailed(kind, f, failed)).toBe((drawsChat && failed.groups) || (drawsEnterprises && failed.enterprises));
                }
            });
        }
    }

    it('the review\'s case: only the groups read failed, so Projects and Enterprises keep their own empty card; All and Chat say it', () => {
        const groupsOnly = { groups: true, enterprises: false };
        expect(commonsFindFailed('projects', LOCAL, groupsOnly)).toBe(false);
        expect(commonsFindFailed('enterprises', LOCAL, groupsOnly)).toBe(false);
        expect(commonsFindFailed('all', LOCAL, groupsOnly)).toBe(true);
        expect(commonsFindFailed('chat', LOCAL, groupsOnly)).toBe(true);
    });

    it('only the enterprises read failed: the Chat chip keeps its empty card; where the node lists none, no chip says it', () => {
        const entsOnly = { groups: false, enterprises: true };
        expect(commonsFindFailed('chat', LOCAL, entsOnly)).toBe(false);
        for (const kind of ['all', 'projects', 'enterprises'] as GroupKind[]) expect(commonsFindFailed(kind, LOCAL, entsOnly)).toBe(true);
        for (const kind of KINDS) expect(commonsFindFailed(kind, GLOBAL, entsOnly)).toBe(false);
        // Where the node lists no enterprises every chip is chat groups, so a failed groups read shows on each.
        for (const kind of KINDS) expect(commonsFindFailed(kind, GLOBAL, { groups: true, enterprises: false })).toBe(true);
    });

    it('the Commons screen counts its failed reads through commonsFindFailed, not a rule of its own', () => {
        const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', '(tabs)', 'projects.tsx'), 'utf8');
        expect(src).toMatch(/const findFailed = commonsFindFailed\(groupKind, reader\.effective, \{ groups: groupsFailed, enterprises: enterprisesFailed \}\)/);
    });
});
