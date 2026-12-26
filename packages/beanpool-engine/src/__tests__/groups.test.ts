import { describe, it, beforeEach } from 'vitest';
import assert from 'node:assert';
import Database from 'better-sqlite3';
import {
    createGroup,
    getGroup,
    getGroupLead,
    isGroupLead,
    handOverGroupLead,
    listGroups,
    getGroupMembers,
    getGroupMember,
    joinGroup,
    isGroupConvenor,
    isGroupMember,
    setMemberRole,
    removeGroupMember,
    withdrawGroupInvitation,
    INVITATION_ALREADY_JOINED,
    INVITATION_NOT_OPEN,
    updateGroupPolicy,
    updateGroup,
    approveGroupMember,
    inviteGroupMember,
    deleteGroupPost,
    getGroupPicture,
    setGroupPicture,
    pictureBytesOf,
    groupAsListed,
    GROUP_PICTURE_TOO_LARGE,
    GROUP_DESCRIPTION_NOT_TEXT
} from '../groups.js';
import { MAX_PICTURE_BYTES, GROUP_DESCRIPTION_LIMIT, GROUP_DESCRIPTION_TOO_LONG, LIST_PREVIEW_CHARS, previewText } from '@beanpool/core';
import { getPosts, getActivePostCount } from '../posts.js';
import { registerGeoFunctions } from '../geo.js';

describe('Groups Engine & Convenor Moderation (§9)', () => {
    let db: Database.Database;

    beforeEach(() => {
        db = new Database(':memory:');
        registerGeoFunctions(db);
        db.exec(`
            CREATE TABLE members (
                public_key TEXT PRIMARY KEY,
                callsign TEXT NOT NULL,
                avatar_ref TEXT,
                status TEXT DEFAULT 'active',
                earned_credit_c REAL DEFAULT 0,
                paused INTEGER DEFAULT 0,
                joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                is_visitor INTEGER NOT NULL DEFAULT 0,
                is_treasury INTEGER DEFAULT 0
            );
            CREATE TABLE member_photos (public_key TEXT PRIMARY KEY, photo TEXT NOT NULL);

            CREATE TABLE groups (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                slug TEXT UNIQUE NOT NULL,
                description TEXT,
                avatar_ref TEXT,
                avatar_bytes INTEGER,
                category TEXT DEFAULT 'general' CHECK (category IN ('working_group', 'social', 'guild', 'project', 'general')),
                created_by TEXT NOT NULL REFERENCES members(public_key),
                lead_pubkey TEXT REFERENCES members(public_key),
                join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open', 'request_to_join', 'invite_only')),
                created_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                updated_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                kind TEXT CHECK (kind IS NULL OR kind = 'circle'),
                place_cell TEXT
            );
            CREATE TABLE group_pictures (group_id TEXT PRIMARY KEY, picture TEXT NOT NULL);
            CREATE TRIGGER groups_touch_updated_at AFTER UPDATE ON groups FOR EACH ROW WHEN NEW.updated_at IS OLD.updated_at
            BEGIN UPDATE groups SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE rowid = NEW.rowid; END;

            CREATE TABLE group_members (
                group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
                member_pubkey TEXT NOT NULL REFERENCES members(public_key) ON DELETE CASCADE,
                role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('convenor', 'member', 'observer')),
                status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_approval', 'invited', 'removed')),
                joined_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                invited_by TEXT REFERENCES members(public_key),
                updated_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                role_since DATETIME,
                PRIMARY KEY (group_id, member_pubkey)
            );

            CREATE TABLE posts (
                id TEXT PRIMARY KEY,
                type TEXT NOT NULL,
                category TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                price_c INTEGER NOT NULL DEFAULT 0,
                price_type TEXT DEFAULT 'fixed',
                author_pubkey TEXT NOT NULL REFERENCES members(public_key),
                created_at DATETIME NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                status TEXT NOT NULL DEFAULT 'active',
                repeatable INTEGER DEFAULT 0,
                accepted_by TEXT REFERENCES members(public_key),
                accepted_at DATETIME,
                pending_transaction_id TEXT,
                completed_at DATETIME,
                lat REAL,
                lng REAL,
                updated_at DATETIME NOT NULL,
                cash_also_needed INTEGER DEFAULT 0,
                reach TEXT DEFAULT 'local',
                reach_peers TEXT,
                origin_node TEXT,
                created_by TEXT,
                poll_options TEXT,
                poll_closes_at DATETIME,
                audience_scope TEXT NOT NULL DEFAULT 'public' CHECK (audience_scope IN ('public', 'group', 'direct')),
                target_group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
                target_pubkey TEXT REFERENCES members(public_key),
                assigned_to TEXT REFERENCES members(public_key),
                target_archetypes TEXT,
                event_start_at DATETIME,
                event_end_at DATETIME,
                event_place_name TEXT,
                event_private_note TEXT,
                event_state TEXT,
                event_conversation_id TEXT,
                hidden_by_reports_at TEXT,
                removed_by_moderator_at TEXT,
                shown_from_host TEXT,
                shown_from_post_id TEXT,
                shown_takes_questions INTEGER
            );

            CREATE TABLE tombstones (
                table_name TEXT NOT NULL,
                row_key TEXT NOT NULL,
                deleted_at DATETIME NOT NULL,
                PRIMARY KEY (table_name, row_key)
            );

            CREATE TABLE marketplace_transactions (
                id TEXT PRIMARY KEY,
                post_id TEXT NOT NULL REFERENCES posts(id),
                buyer_pubkey TEXT,
                seller_pubkey TEXT,
                status TEXT NOT NULL,
                created_at DATETIME,
                completed_at DATETIME
            );

            CREATE TABLE deferred_wage_claims (
                id TEXT PRIMARY KEY,
                post_id TEXT,
                status TEXT
            );

            CREATE TABLE transactions (
                id TEXT PRIMARY KEY,
                from_pubkey TEXT,
                to_pubkey TEXT,
                amount_c REAL
            );

            CREATE TABLE member_preferences (
                public_key TEXT,
                pref_key TEXT,
                pref_value TEXT
            );

            CREATE TABLE post_photos (
                post_id TEXT,
                photo_data TEXT,
                order_num INTEGER,
                updated_at DATETIME
            );

            CREATE TABLE shops (
                id TEXT PRIMARY KEY,
                owner_pubkey TEXT NOT NULL,
                opened_at TEXT NOT NULL,
                photo_ref TEXT
            );

            INSERT INTO members (public_key, callsign) VALUES
                ('alice_pub', 'Alice'),
                ('bob_pub', 'Bob'),
                ('carol_pub', 'Carol'),
                ('dave_pub', 'Dave');
        `);
    });

    it('creates a group with creator as convenor (not steward or host)', () => {
        const group = createGroup(db, {
            name: 'Mullum Permaculture',
            description: 'Local gardening collective',
            category: 'working_group',
            joinPolicy: 'open',
            createdBy: 'alice_pub'
        });

        assert.strictEqual(group.name, 'Mullum Permaculture');
        assert.match(group.slug, /^mullum-permaculture-[a-z2-7]{6}$/);
        assert.strictEqual(group.joinPolicy, 'open');
        assert.strictEqual(group.memberCount, 1);
        assert.strictEqual(group.convenorPubkey, 'alice_pub');

        assert.ok(isGroupConvenor(db, group.id, 'alice_pub'));
        assert.ok(isGroupMember(db, group.id, 'alice_pub'));
        assert.ok(!isGroupConvenor(db, group.id, 'bob_pub'));

        const members = getGroupMembers(db, group.id);
        assert.strictEqual(members.length, 1);
        assert.strictEqual(members[0].role, 'convenor');
        assert.strictEqual(members[0].status, 'active');
    });

    it('a group read gives each photo as its URL (avatar_ref), never the photo (#1478)', () => {
        // A photo in member_photos that no read may hand out, and each member's reference, as setMemberPhoto writes them.
        db.prepare("UPDATE members SET avatar_ref = 'a1b2c3d4' WHERE public_key = 'alice_pub'").run();
        db.prepare("UPDATE members SET avatar_ref = 'bundled://leaf' WHERE public_key = 'bob_pub'").run();
        db.prepare("INSERT INTO member_photos (public_key, photo) VALUES ('alice_pub', 'data:image/jpeg;base64,PHOTO'), ('bob_pub', 'bundled://leaf')").run();
        const group = createGroup(db, { name: 'Faces', joinPolicy: 'invite_only', createdBy: 'alice_pub' });
        inviteGroupMember(db, group.id, 'alice_pub', 'bob_pub');
        joinGroup(db, group.id, 'bob_pub');
        inviteGroupMember(db, group.id, 'alice_pub', 'carol_pub');

        const alice = '/api/avatar/alice_pub?size=thumb&v=a1b2c3d4';
        const rows = getGroupMembers(db, group.id).sort((a, b) => a.memberPubkey.localeCompare(b.memberPubkey));
        assert.deepStrictEqual(rows.map(r => [r.memberPubkey, r.status, r.avatarUrl]),
            [['alice_pub', 'active', alice], ['bob_pub', 'active', 'bundled://leaf'], ['carol_pub', 'invited', undefined]]);
        assert.ok(!('avatarUrl' in JSON.parse(JSON.stringify(rows[2]))), 'no photo: no avatarUrl in the answer, as before');
        assert.strictEqual(getGroupMember(db, group.id, 'alice_pub')?.avatarUrl, alice);
        assert.strictEqual(getGroup(db, group.id)?.convenorAvatarUrl, alice);
        assert.strictEqual(listGroups(db, {}, 'alice_pub')[0]?.convenorAvatarUrl, alice);
        assert.deepStrictEqual(getGroup(db, group.id, 'carol_pub')?.viewerInvitedBy, { pubkey: 'alice_pub', callsign: 'Alice', avatarUrl: alice });
        const everything = JSON.stringify([rows, getGroup(db, group.id, 'carol_pub'), listGroups(db, {}, 'alice_pub')]);
        assert.ok(!everything.includes('PHOTO'), 'no group read carries the photo');
    });

    it('a new group with a picture keeps the stamp it was made with, even when the picture is written in the same millisecond', () => {
        // The touch trigger stamps afresh on an update that leaves updated_at as it was; 300 groups make a same-millisecond
        // picture write all but certain (it failed about 1 run in 12 with one group).
        const picture = `data:image/jpeg;base64,${'QUJD'.repeat(50)}`;
        for (let i = 0; i < 300; i++) {
            const group = createGroup(db, { name: `Stamped ${i}`, joinPolicy: 'open', createdBy: 'alice_pub', avatarUrl: picture });
            const row = db.prepare('SELECT created_at, updated_at FROM groups WHERE id = ?').get(group.id) as any;
            assert.strictEqual(row.updated_at, row.created_at, `group ${i} keeps the stamp it was made with`);
        }
    });

    it("a group's own picture is kept apart and every read gives its URL, never the picture (#1486)", () => {
        const picture = `data:image/jpeg;base64,${'QUJD'.repeat(2000)}`;
        const group = createGroup(db, { name: 'Pictured', joinPolicy: 'open', createdBy: 'alice_pub', avatarUrl: picture });
        const row = db.prepare('SELECT avatar_ref, avatar_bytes, created_at, updated_at FROM groups WHERE id = ?').get(group.id) as any;
        assert.strictEqual(getGroupPicture(db, group.id), picture, 'the picture is in group_pictures, exactly as set');
        assert.match(row.avatar_ref, /^[0-9a-f]{8}$/, 'the row keeps its version');
        assert.strictEqual(row.avatar_bytes, picture.length);
        assert.strictEqual(row.updated_at, row.created_at, 'a new group keeps the stamp it was made with');
        const url = `/api/groups/${group.id}/picture?v=${row.avatar_ref}`;
        assert.strictEqual(group.avatarUrl, url);
        assert.strictEqual(getGroup(db, group.id, 'bob_pub')?.avatarUrl, url);
        assert.strictEqual(listGroups(db, {}, 'bob_pub').find(g => g.id === group.id)?.avatarUrl, url);
        assert.ok(!JSON.stringify([getGroup(db, group.id), listGroups(db, {})]).includes('QUJD'), 'no read carries the picture');

        // Its own URL sent back is "unchanged"; a new picture is a new version; an edit never removes it (Pictures S4).
        const before = (db.prepare('SELECT updated_at FROM groups WHERE id = ?').get(group.id) as any).updated_at;
        assert.strictEqual(updateGroup(db, group.id, 'alice_pub', { avatarUrl: url }).avatarUrl, url);
        assert.strictEqual(getGroupPicture(db, group.id), picture);
        assert.strictEqual((db.prepare('SELECT updated_at FROM groups WHERE id = ?').get(group.id) as any).updated_at, before,
            'its own URL alone writes nothing');
        const next = updateGroup(db, group.id, 'alice_pub', { avatarUrl: 'bundled://leaf' });
        assert.strictEqual(next.avatarUrl, 'bundled://leaf', 'a shipped picture is its name');
        assert.strictEqual(getGroupPicture(db, group.id), 'bundled://leaf');
        // A group keeps a picture: '', whitespace, null and a member's avatar URL (kept as none) are each refused, and the
        // picture stays. Only its writer removes one (a move stopped part way, a restore).
        for (const value of ['', '   ', null, '/api/avatar/alice_pub?size=thumb&v=abcd1234']) {
            assert.throws(() => updateGroup(db, group.id, 'alice_pub', { avatarUrl: value as any }), /A group keeps a picture/,
                `${JSON.stringify(value)} is refused`);
            assert.strictEqual(getGroupPicture(db, group.id), 'bundled://leaf', `${JSON.stringify(value)} leaves the picture as it was`);
        }
        assert.strictEqual(setGroupPicture(db, group.id, null), true);
        assert.strictEqual(getGroup(db, group.id)?.avatarUrl, undefined);
        assert.strictEqual(getGroupPicture(db, group.id), null, 'removed: no row left');
        // A group holding none (one made before pictures were required) can still be edited without one.
        assert.strictEqual(updateGroup(db, group.id, 'alice_pub', { name: 'Pictured, renamed', avatarUrl: '' }).name, 'Pictured, renamed');
        assert.deepStrictEqual(db.prepare('SELECT avatar_ref, avatar_bytes FROM groups WHERE id = ?').get(group.id), { avatar_ref: null, avatar_bytes: null });

        // Bigger than a member's photo may be: refused, before anything is written.
        const huge = `data:image/jpeg;base64,${'A'.repeat(Math.ceil((MAX_PICTURE_BYTES + 3) / 3) * 4)}`;
        assert.throws(() => updateGroup(db, group.id, 'alice_pub', { avatarUrl: huge }), new RegExp(GROUP_PICTURE_TOO_LARGE));
        assert.throws(() => createGroup(db, { name: 'Too big', createdBy: 'alice_pub', avatarUrl: huge }), new RegExp(GROUP_PICTURE_TOO_LARGE));
        assert.strictEqual(listGroups(db, {}).filter(g => g.name === 'Too big').length, 0);
        const fits = `data:image/jpeg;base64,${'A'.repeat(Math.floor(MAX_PICTURE_BYTES / 3) * 4)}`;
        assert.ok(updateGroup(db, group.id, 'alice_pub', { avatarUrl: fits }).avatarUrl, 'a picture at the cap is taken');
        assert.strictEqual(pictureBytesOf(fits), Math.floor(MAX_PICTURE_BYTES / 3) * 3);
    });

    it("holds a group's words to their limits on the way in; lists send a long description's preview, the card all of it (#1493)", () => {
        const max = GROUP_DESCRIPTION_LIMIT.chars;
        assert.strictEqual(max, 2_000);
        assert.strictEqual(GROUP_DESCRIPTION_LIMIT.bytes, 6_000);
        // At the limit in any script: Latin, Chinese (3 bytes each, so 6,000 bytes), emoji (two units each).
        for (const [label, text] of [['latin', 'a'.repeat(max)], ['chinese', '组'.repeat(max)], ['emoji', '🌱'.repeat(max / 2)]] as const) {
            const g = createGroup(db, { name: `At the limit, ${label}`, createdBy: 'alice_pub', description: `  ${text}\n` });
            assert.strictEqual(getGroup(db, g.id)?.description, text, `${label}: taken, trimmed, and the card has all of it`);
        }
        for (const text of ['a'.repeat(max + 1), '组'.repeat(max + 1), '🌱'.repeat(max / 2) + 'a']) {
            assert.throws(() => createGroup(db, { name: 'Over', createdBy: 'alice_pub', description: text }), new RegExp(GROUP_DESCRIPTION_TOO_LONG.replace('.', '\\.')));
        }
        assert.strictEqual(listGroups(db, {}).filter(g => g.name === 'Over').length, 0, 'nothing written for a refusal');
        assert.throws(() => createGroup(db, { name: 'Not text', createdBy: 'alice_pub', description: { a: 1 } as any }), new RegExp(GROUP_DESCRIPTION_NOT_TEXT));
        assert.throws(() => createGroup(db, { name: 'x'.repeat(101), createdBy: 'alice_pub' }), /between 1 and 100 characters/);

        // An edit: a new description over the limit is refused and changes nothing; one at the limit is taken.
        const g = createGroup(db, { name: 'Edited', createdBy: 'alice_pub', description: 'Short' });
        assert.throws(() => updateGroup(db, g.id, 'alice_pub', { name: 'Renamed', description: 'b'.repeat(max + 1) }), /at most 2,000 characters/);
        assert.deepStrictEqual([getGroup(db, g.id)?.name, getGroup(db, g.id)?.description], ['Edited', 'Short']);
        assert.strictEqual(updateGroup(db, g.id, 'alice_pub', { description: 'b'.repeat(max) }).description, 'b'.repeat(max));

        // A list sends at most the preview, marked; the card all of it. Text the apps' forms can write is sent whole.
        const listed = listGroups(db, {}).find(x => x.id === g.id)!;
        assert.strictEqual(listed.description, `${'b'.repeat(LIST_PREVIEW_CHARS)}…`);
        assert.strictEqual(listed.descriptionTruncated, true);
        const short = createGroup(db, { name: 'Form-sized', createdBy: 'alice_pub', description: 'c'.repeat(LIST_PREVIEW_CHARS) });
        const shortListed = listGroups(db, {}).find(x => x.id === short.id)!;
        assert.strictEqual(shortListed.description, 'c'.repeat(LIST_PREVIEW_CHARS));
        assert.strictEqual(shortListed.descriptionTruncated, undefined);
        // A long run of emoji: the list never sends half of one.
        const emoji = createGroup(db, { name: 'Emoji', createdBy: 'alice_pub', description: '🌱'.repeat(400) });
        const emojiListed = listGroups(db, {}).find(x => x.id === emoji.id)!.description!;
        assert.strictEqual(emojiListed, `${'🌱'.repeat(LIST_PREVIEW_CHARS / 2)}…`);
        // Search still reads the whole stored text.
        db.prepare('UPDATE groups SET description = ? WHERE id = ?').run(`${'d'.repeat(5_000)} needle`, short.id);
        assert.deepStrictEqual(listGroups(db, { query: 'needle' }).map(x => x.id), [short.id]);
    });

    it('normalises lone surrogates to U+FFFD before counting and storing so text holds limits in SQLite (#1496)', () => {
        const max = GROUP_DESCRIPTION_LIMIT.chars;
        // Lone surrogates at the limit
        const loneSurrogates = '\ud800'.repeat(max);
        const g = createGroup(db, { name: 'Lone Surrogates', createdBy: 'alice_pub', description: loneSurrogates });
        const stored = getGroup(db, g.id);
        assert.strictEqual(stored?.description, '\ufffd'.repeat(max));
        assert.strictEqual(stored?.description?.length, max);
        assert.strictEqual(Buffer.byteLength(stored!.description!, 'utf8'), GROUP_DESCRIPTION_LIMIT.bytes);

        // Single lone high surrogate in group name
        const g2 = createGroup(db, { name: 'Group \ud83c End', createdBy: 'alice_pub' });
        assert.strictEqual(getGroup(db, g2.id)?.name, 'Group \ufffd End');
    });

    it('keeps a description stored before its limit: no edit cuts it unless it is replaced, and lists stay bounded (#1493)', () => {
        const g = createGroup(db, { name: 'Old', createdBy: 'alice_pub' });
        const old = `${'Long ago. '.repeat(190_000)}The end.`; // ~1.9 MB, as #1490's review measured
        db.prepare('UPDATE groups SET description = ? WHERE id = ?').run(old, g.id);
        const listed = listGroups(db, {}).find(x => x.id === g.id)!;
        assert.strictEqual(listed.description, previewText(old));
        assert.ok(listed.description!.length <= LIST_PREVIEW_CHARS + 1 && listed.descriptionTruncated === true);
        assert.ok(JSON.stringify(listGroups(db, { limit: 200 })).length < 50_000, 'the list is a few KB, not megabytes');
        assert.strictEqual(getGroup(db, g.id)?.description, old, 'the card has all of it');
        assert.strictEqual(groupAsListed(getGroup(db, g.id)!).description, listed.description, 'a broadcast sends what the list does');

        // A rename alone, the same text sent back, or the list's preview sent back: the description is as it was.
        assert.strictEqual(updateGroup(db, g.id, 'alice_pub', { name: 'Old, renamed' }).description, old);
        assert.strictEqual(updateGroup(db, g.id, 'alice_pub', { name: 'Old again', description: old }).description, old);
        assert.strictEqual(updateGroup(db, g.id, 'alice_pub', { description: listed.description }).description, old);
        assert.strictEqual((db.prepare('SELECT description FROM groups WHERE id = ?').get(g.id) as any).description, old);
        // A changed one is a new description, held to the limit.
        assert.throws(() => updateGroup(db, g.id, 'alice_pub', { description: `${old} More.` }), new RegExp(GROUP_DESCRIPTION_TOO_LONG.replace('.', '\\.')));
        assert.strictEqual(updateGroup(db, g.id, 'alice_pub', { description: 'Shorter now.' }).description, 'Shorter now.');
        assert.strictEqual(updateGroup(db, g.id, 'alice_pub', { description: '' }).description, undefined, 'an empty one clears it');
    });

    it('setGroupPicture clears a picture still inline in the row (a move stopped part way), on every call (#1486)', () => {
        db.exec('ALTER TABLE groups ADD COLUMN avatar_url TEXT');
        const group = createGroup(db, { name: 'Half moved', createdBy: 'alice_pub' });
        db.prepare("UPDATE groups SET avatar_url = 'data:image/jpeg;base64,T0xE' WHERE id = ?").run(group.id);
        assert.strictEqual(setGroupPicture(db, group.id, null), true, 'removing a picture the move had not reached is a change');
        assert.strictEqual((db.prepare('SELECT avatar_url FROM groups WHERE id = ?').get(group.id) as any).avatar_url, null);
        db.prepare("UPDATE groups SET avatar_url = 'data:image/jpeg;base64,T0xE' WHERE id = ?").run(group.id);
        assert.strictEqual(setGroupPicture(db, group.id, 'data:image/jpeg;base64,TkVX'), true);
        assert.strictEqual((db.prepare('SELECT avatar_url FROM groups WHERE id = ?').get(group.id) as any).avatar_url, null);
        assert.strictEqual(getGroupPicture(db, group.id), 'data:image/jpeg;base64,TkVX');
        assert.strictEqual(setGroupPicture(db, 'no-such-group', 'data:image/jpeg;base64,TkVX'), false, 'no group: nothing written');
        assert.strictEqual(getGroupPicture(db, 'no-such-group'), null);
    });

    it('handles open join policy', () => {
        const group = createGroup(db, {
            name: 'Open Guild',
            joinPolicy: 'open',
            createdBy: 'alice_pub'
        });

        const member = joinGroup(db, group.id, 'bob_pub');
        assert.strictEqual(member.role, 'member');
        assert.strictEqual(member.status, 'active');

        const fetched = getGroup(db, group.id);
        assert.strictEqual(fetched?.memberCount, 2);
    });

    it('handles request_to_join policy and convenor approval', () => {
        const group = createGroup(db, {
            name: 'Private Guild',
            joinPolicy: 'request_to_join',
            createdBy: 'alice_pub'
        });

        const req = joinGroup(db, group.id, 'bob_pub');
        assert.strictEqual(req.status, 'pending_approval');
        // Pending member is not an active member yet
        assert.ok(!isGroupMember(db, group.id, 'bob_pub'));

        // Convenor approves Bob
        const approved = approveGroupMember(db, group.id, 'alice_pub', 'bob_pub');
        assert.strictEqual(approved.status, 'active');
        assert.ok(isGroupMember(db, group.id, 'bob_pub'));
    });

    it('handles invite_only policy', () => {
        const group = createGroup(db, {
            name: 'Secret Circle',
            joinPolicy: 'invite_only',
            createdBy: 'alice_pub'
        });

        assert.throws(() => {
            joinGroup(db, group.id, 'bob_pub');
        }, /invite only/i);

        // Convenor invites Bob
        const invited = inviteGroupMember(db, group.id, 'alice_pub', 'bob_pub', 'member');
        assert.strictEqual(invited.status, 'invited');
        assert.ok(!isGroupMember(db, group.id, 'bob_pub'));

        // Bob accepts by joining
        const accepted = joinGroup(db, group.id, 'bob_pub');
        assert.strictEqual(accepted.status, 'active');
        assert.ok(isGroupMember(db, group.id, 'bob_pub'));
    });

    it('the member who made an invitation may withdraw it; no other member may, and a member who did not make it cannot', () => {
        const group = createGroup(db, { name: 'Secret Circle', joinPolicy: 'invite_only', createdBy: 'alice_pub' });
        // Bob is made a convenor, invites Carol, and is made a member again: the invitation he made stands.
        inviteGroupMember(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        joinGroup(db, group.id, 'bob_pub');
        inviteGroupMember(db, group.id, 'bob_pub', 'carol_pub', 'member');
        inviteGroupMember(db, group.id, 'alice_pub', 'dave_pub', 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'member');
        assert.ok(!isGroupConvenor(db, group.id, 'bob_pub'));
        assert.strictEqual(getGroupMember(db, group.id, 'carol_pub')?.invitedBy, 'bob_pub');

        // A member who did not make Dave's invitation cannot withdraw it (and Bob cannot withdraw Alice's).
        assert.throws(() => removeGroupMember(db, group.id, 'bob_pub', 'dave_pub'), /Only a group convenor can remove members/);
        assert.strictEqual(getGroupMember(db, group.id, 'dave_pub')?.status, 'invited');
        // Nor does making an invitation let a member remove anyone who has joined.
        assert.throws(() => removeGroupMember(db, group.id, 'bob_pub', 'alice_pub'), /Only a group convenor can remove members/);

        // He can withdraw his own: the row goes, as a convenor's withdrawal does.
        assert.strictEqual(removeGroupMember(db, group.id, 'bob_pub', 'carol_pub'), true);
        assert.strictEqual(getGroupMember(db, group.id, 'carol_pub'), null);
        // A convenor still withdraws anyone's.
        assert.strictEqual(removeGroupMember(db, group.id, 'alice_pub', 'dave_pub'), true);
        assert.strictEqual(getGroupMember(db, group.id, 'dave_pub'), null);
        // Once Carol has joined it is no longer an invitation: its maker cannot remove her.
        inviteGroupMember(db, group.id, 'alice_pub', 'carol_pub', 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        inviteGroupMember(db, group.id, 'bob_pub', 'dave_pub', 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'member');
        joinGroup(db, group.id, 'dave_pub');
        assert.throws(() => removeGroupMember(db, group.id, 'bob_pub', 'dave_pub'), /Only a group convenor can remove members/);
        assert.ok(isGroupMember(db, group.id, 'dave_pub'));
    });

    it('Withdraw takes back only an invitation still open: once the person has joined it is refused and they stay a member (review of #3061)', () => {
        db.prepare("INSERT INTO members (public_key, callsign) VALUES ('erin_pub', 'Erin')").run();
        const group = createGroup(db, { name: 'Secret Circle', joinPolicy: 'invite_only', createdBy: 'alice_pub' });
        inviteGroupMember(db, group.id, 'alice_pub', 'carol_pub', 'member');
        // Carol accepts while Alice's page still shows her as invited; Alice then taps Withdraw.
        joinGroup(db, group.id, 'carol_pub');
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'alice_pub', 'carol_pub'), (e: Error) => e.message === INVITATION_ALREADY_JOINED);
        const carol = getGroupMember(db, group.id, 'carol_pub');
        assert.strictEqual(carol?.status, 'active', 'Carol is still a member, not removed');
        assert.ok(isGroupMember(db, group.id, 'carol_pub'));

        // Still open: a convenor withdraws it, and the row goes (with a tombstone for backups), as removeGroupMember's does.
        inviteGroupMember(db, group.id, 'alice_pub', 'dave_pub', 'member');
        const was = withdrawGroupInvitation(db, group.id, 'alice_pub', 'dave_pub');
        assert.strictEqual(was.status, 'invited');
        assert.strictEqual(was.invitedBy, 'alice_pub');
        assert.strictEqual(getGroupMember(db, group.id, 'dave_pub'), null);
        assert.ok(db.prepare("SELECT 1 FROM tombstones WHERE table_name = 'group_members' AND row_key = ?").get(`${group.id}|dave_pub`));
        // Withdrawn already (or declined): nothing open, and it says so.
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'alice_pub', 'dave_pub'), (e: Error) => e.message === INVITATION_NOT_OPEN);
        // Never a member, never invited: the same.
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'alice_pub', 'erin_pub'), (e: Error) => e.message === INVITATION_NOT_OPEN);
        // Someone who asked to join is no invitation: a convenor declines a request through removeGroupMember, not here.
        updateGroupPolicy(db, group.id, 'alice_pub', 'request_to_join');
        joinGroup(db, group.id, 'erin_pub');
        assert.strictEqual(getGroupMember(db, group.id, 'erin_pub')?.status, 'pending_approval');
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'alice_pub', 'erin_pub'), (e: Error) => e.message === INVITATION_NOT_OPEN);
        assert.strictEqual(getGroupMember(db, group.id, 'erin_pub')?.status, 'pending_approval');
    });

    it('Withdraw: the member who made the invitation, or a convenor whose powers are not resting; nobody else, and a removed member stays removed', () => {
        db.prepare("INSERT INTO members (public_key, callsign) VALUES ('erin_pub', 'Erin')").run();
        const group = createGroup(db, { name: 'Secret Circle', joinPolicy: 'invite_only', createdBy: 'alice_pub' });
        // Bob is made a convenor, invites Carol, and is made a member again: the invitation he made stands, and is his to take back.
        inviteGroupMember(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        joinGroup(db, group.id, 'bob_pub');
        inviteGroupMember(db, group.id, 'bob_pub', 'carol_pub', 'member');
        inviteGroupMember(db, group.id, 'alice_pub', 'dave_pub', 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'member');

        // Bob did not make Dave's: refused, and it stands. Dave cannot "withdraw" his own (declining is leaving, elsewhere).
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'bob_pub', 'dave_pub'), /UNAUTHORIZED: Only a group convenor, or the member who sent it/);
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'dave_pub', 'dave_pub'), /UNAUTHORIZED:/);
        assert.strictEqual(getGroupMember(db, group.id, 'dave_pub')?.status, 'invited');
        // Nor can Bob take anyone who is in the group out through it.
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'bob_pub', 'alice_pub'), /UNAUTHORIZED:/);
        assert.ok(isGroupMember(db, group.id, 'alice_pub'));

        // His own: yes.
        withdrawGroupInvitation(db, group.id, 'bob_pub', 'carol_pub');
        assert.strictEqual(getGroupMember(db, group.id, 'carol_pub'), null);
        // His own, after the person joined: told they joined (it was his), and they stay.
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        inviteGroupMember(db, group.id, 'bob_pub', 'carol_pub', 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'member');
        joinGroup(db, group.id, 'carol_pub');
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'bob_pub', 'carol_pub'), (e: Error) => e.message === INVITATION_ALREADY_JOINED);
        assert.ok(isGroupMember(db, group.id, 'carol_pub'));

        // A suspended convenor's powers rest: Alice cannot withdraw Bob's invitation to Erin, yet may still take back her own, Dave's.
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        inviteGroupMember(db, group.id, 'bob_pub', 'erin_pub', 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'member');
        db.prepare("UPDATE members SET status = 'disabled' WHERE public_key = 'alice_pub'").run();
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'alice_pub', 'erin_pub'), /UNAUTHORIZED: .*suspended/);
        assert.strictEqual(getGroupMember(db, group.id, 'erin_pub')?.status, 'invited');
        withdrawGroupInvitation(db, group.id, 'alice_pub', 'dave_pub');
        assert.strictEqual(getGroupMember(db, group.id, 'dave_pub'), null);
        db.prepare("UPDATE members SET status = 'active' WHERE public_key = 'alice_pub'").run();

        // A removed member is not an invitation: Withdraw does not erase the removal (and reopen the door).
        removeGroupMember(db, group.id, 'alice_pub', 'carol_pub');
        assert.strictEqual(getGroupMember(db, group.id, 'carol_pub')?.status, 'removed');
        assert.throws(() => withdrawGroupInvitation(db, group.id, 'alice_pub', 'carol_pub'), (e: Error) => e.message === INVITATION_NOT_OPEN);
        assert.strictEqual(getGroupMember(db, group.id, 'carol_pub')?.status, 'removed');
    });

    it('does not advertise invite_only groups to people outside them', () => {
        const secret = createGroup(db, { name: 'Secret Circle', joinPolicy: 'invite_only', createdBy: 'alice_pub' });
        const open = createGroup(db, { name: 'Garden Crew', joinPolicy: 'open', createdBy: 'alice_pub' });
        const knock = createGroup(db, { name: 'Water Works', joinPolicy: 'request_to_join', createdBy: 'alice_pub' });

        const names = (viewer?: string) => listGroups(db, undefined, viewer).map(g => g.name).sort();

        // A stranger sees the open and request_to_join groups — the latter must stay discoverable or nobody
        // could ever ask to join it — but learns nothing about the invite_only one.
        assert.deepStrictEqual(names('carol_pub'), ['Garden Crew', 'Water Works']);
        // An anonymous caller is treated the same way.
        assert.deepStrictEqual(names(undefined), ['Garden Crew', 'Water Works']);

        // Someone merely holding an invitation can see it, before accepting.
        inviteGroupMember(db, secret.id, 'alice_pub', 'bob_pub', 'member');
        assert.ok(names('bob_pub').includes('Secret Circle'));

        // And its convenor sees it.
        assert.ok(names('alice_pub').includes('Secret Circle'));

        // Removing Bob's membership row removes his sight of it again.
        removeGroupMember(db, secret.id, 'alice_pub', 'bob_pub');
        assert.ok(!names('bob_pub').includes('Secret Circle'));
    });

    it('convenor moderation: role management and demotion safety', () => {
        const group = createGroup(db, {
            name: 'Team A',
            createdBy: 'alice_pub'
        });
        joinGroup(db, group.id, 'bob_pub');

        // Alice promotes Bob to convenor. Any convenor may do this.
        const updatedBob = setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        assert.strictEqual(updatedBob.role, 'convenor');

        // Bob CANNOT change Alice to observer: she is the group's lead convenor (2026-09-23). Until this change
        // he could, which is the bug Damo found — a convenor who could remove the group's creator.
        assert.throws(() => {
            setMemberRole(db, group.id, 'bob_pub', 'alice_pub', 'observer');
        }, /lead convenor cannot be demoted/i);
        assert.strictEqual(getGroupMembers(db, group.id).find(m => m.memberPubkey === 'alice_pub')?.role, 'convenor');

        // Bob may still step down from convenor himself — but not while he is needed as the last one. Alice is
        // still a convenor here, so it goes through.
        assert.strictEqual(setMemberRole(db, group.id, 'bob_pub', 'bob_pub', 'member').role, 'member');
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'convenor');

        // The lead cannot demote themselves either: they hand the lead over first.
        assert.throws(() => {
            setMemberRole(db, group.id, 'alice_pub', 'alice_pub', 'member');
        }, /[Hh]and the lead over/);

        // Non-convenor cannot change roles
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'member');
        assert.throws(() => {
            setMemberRole(db, group.id, 'bob_pub', 'alice_pub', 'member');
        }, /UNAUTHORIZED/i);
    });

    it('the lead convenor: only the lead touches a convenor, and nobody touches the lead', () => {
        const group = createGroup(db, { name: 'Lead Rules', createdBy: 'alice_pub' });
        joinGroup(db, group.id, 'bob_pub');
        joinGroup(db, group.id, 'carol_pub');
        db.prepare("INSERT INTO members (public_key, callsign) VALUES ('dan_pub', 'Dan')").run();
        joinGroup(db, group.id, 'dan_pub');

        // The creator is the first lead convenor, written down — not inferred.
        assert.strictEqual(getGroupLead(db, group.id), 'alice_pub');
        assert.strictEqual(
            (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(group.id) as any).lead_pubkey,
            'alice_pub',
        );
        assert.ok(isGroupLead(db, group.id, 'alice_pub'));
        assert.ok(!isGroupLead(db, group.id, 'bob_pub'));
        assert.strictEqual(getGroup(db, group.id)?.leadPubkey, 'alice_pub');

        // Any convenor may promote someone to convenor.
        setMemberRole(db, group.id, 'alice_pub', 'bob_pub', 'convenor');
        setMemberRole(db, group.id, 'bob_pub', 'carol_pub', 'convenor');
        assert.strictEqual(getGroupLead(db, group.id), 'alice_pub');

        // A convenor cannot remove or demote another convenor.
        assert.throws(() => setMemberRole(db, group.id, 'bob_pub', 'carol_pub', 'member'),
            /Only this group's lead convenor/);
        assert.throws(() => removeGroupMember(db, group.id, 'bob_pub', 'carol_pub'),
            /Only this group's lead convenor/);

        // Nor the lead — not by demoting, not by removing.
        assert.throws(() => setMemberRole(db, group.id, 'bob_pub', 'alice_pub', 'member'),
            /lead convenor cannot be demoted/);
        assert.throws(() => removeGroupMember(db, group.id, 'carol_pub', 'alice_pub'),
            /lead convenor cannot be removed/);

        // Both refusals name the two routes that DO exist, in order: the hand-over first, then the 30-day-silence
        // vote — which has had screens in both apps since 2026-09-23, so it is named as a thing to go and do and
        // never as something coming later. A refusal that sends a member looking for a screen that is not there
        // is the same dead end as naming a Decision that does not exist.
        for (const refuse of [
            () => setMemberRole(db, group.id, 'bob_pub', 'alice_pub', 'member'),
            () => removeGroupMember(db, group.id, 'carol_pub', 'alice_pub'),
        ]) {
            assert.throws(refuse, /hand the lead over/);
            assert.throws(refuse, /the group can vote a new lead in from the group's screen/);
            assert.throws(refuse, (e: Error) => !/later update|coming/i.test(e.message));
        }

        // A convenor still manages members and observers, exactly as before.
        setMemberRole(db, group.id, 'bob_pub', 'dan_pub', 'observer');
        assert.strictEqual(getGroupMembers(db, group.id).find(m => m.memberPubkey === 'dan_pub')?.role, 'observer');
        assert.ok(removeGroupMember(db, group.id, 'bob_pub', 'dan_pub'));

        // The lead removes and demotes convenors.
        setMemberRole(db, group.id, 'alice_pub', 'carol_pub', 'member');
        assert.strictEqual(getGroupMembers(db, group.id).find(m => m.memberPubkey === 'carol_pub')?.role, 'member');
        assert.ok(removeGroupMember(db, group.id, 'alice_pub', 'bob_pub'));
        assert.strictEqual(getGroupLead(db, group.id), 'alice_pub');
    });

    it('the lead convenor: hand over, step down, leave', () => {
        const group = createGroup(db, { name: 'Hand Over', createdBy: 'alice_pub' });
        joinGroup(db, group.id, 'bob_pub');
        joinGroup(db, group.id, 'carol_pub');

        // Only the lead hands the lead over.
        assert.throws(() => handOverGroupLead(db, group.id, 'bob_pub', 'carol_pub'),
            /UNAUTHORIZED.*hand the lead over/);
        // An observer only watches: promote them first.
        setMemberRole(db, group.id, 'alice_pub', 'carol_pub', 'observer');
        assert.throws(() => handOverGroupLead(db, group.id, 'alice_pub', 'carol_pub'), /observer only watches/);
        setMemberRole(db, group.id, 'alice_pub', 'carol_pub', 'member');
        // Not to somebody outside the group.
        assert.throws(() => handOverGroupLead(db, group.id, 'alice_pub', 'nobody_pub'), /active member of this group/);

        // A lead cannot just leave while anyone else is active — hand over first.
        assert.throws(() => removeGroupMember(db, group.id, 'alice_pub', 'alice_pub'), /[Hh]and the lead over/);

        // Handing over to an active MEMBER makes them a convenor in the same step, and the group's lead.
        const newLead = handOverGroupLead(db, group.id, 'alice_pub', 'bob_pub');
        assert.strictEqual(newLead.role, 'convenor');
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');
        // The outgoing lead stays a convenor: handing over is not leaving.
        assert.strictEqual(getGroupMembers(db, group.id).find(m => m.memberPubkey === 'alice_pub')?.role, 'convenor');

        // And now Bob, as lead, can remove Alice — and Alice cannot remove Bob.
        assert.throws(() => removeGroupMember(db, group.id, 'alice_pub', 'bob_pub'), /lead convenor cannot be removed/);
        // Alice leaves on her own, which she may: she is not the lead any more.
        assert.ok(removeGroupMember(db, group.id, 'alice_pub', 'alice_pub'));

        // The last one in the group has nobody to hand to, so the lead may simply go.
        assert.ok(removeGroupMember(db, group.id, 'carol_pub', 'carol_pub'));
        assert.ok(removeGroupMember(db, group.id, 'bob_pub', 'bob_pub'));
        assert.strictEqual(getGroupLead(db, group.id), null);
        assert.strictEqual(getGroup(db, group.id)?.leadPubkey, null);
    });

    it('the lead convenor: the backfill rule decides when lead_pubkey is not a live convenor', () => {
        // A group row as a node older than this change holds it: no lead_pubkey at all.
        const creatorPresent = createGroup(db, { name: 'Creator Present', createdBy: 'alice_pub' });
        joinGroup(db, creatorPresent.id, 'bob_pub');
        setMemberRole(db, creatorPresent.id, 'alice_pub', 'bob_pub', 'convenor');
        db.prepare('UPDATE groups SET lead_pubkey = NULL WHERE id = ?').run(creatorPresent.id);
        // The creator, while they are an active convenor.
        assert.strictEqual(getGroupLead(db, creatorPresent.id), 'alice_pub');

        // Creator gone: the longest-serving active convenor.
        const creatorGone = createGroup(db, { name: 'Creator Gone', createdBy: 'alice_pub' });
        joinGroup(db, creatorGone.id, 'bob_pub');
        joinGroup(db, creatorGone.id, 'carol_pub');
        setMemberRole(db, creatorGone.id, 'alice_pub', 'bob_pub', 'convenor');
        setMemberRole(db, creatorGone.id, 'alice_pub', 'carol_pub', 'convenor');
        handOverGroupLead(db, creatorGone.id, 'alice_pub', 'bob_pub');
        removeGroupMember(db, creatorGone.id, 'alice_pub', 'alice_pub');
        db.prepare('UPDATE groups SET lead_pubkey = NULL WHERE id = ?').run(creatorGone.id);
        db.prepare("UPDATE group_members SET joined_at = '2020-01-01T00:00:00.000Z' WHERE group_id = ? AND member_pubkey = 'carol_pub'")
            .run(creatorGone.id);
        assert.strictEqual(getGroupLead(db, creatorGone.id), 'carol_pub');

        // A stored lead who is no longer an active convenor is never read as one.
        const stale = createGroup(db, { name: 'Stale Pointer', createdBy: 'alice_pub' });
        joinGroup(db, stale.id, 'bob_pub');
        setMemberRole(db, stale.id, 'alice_pub', 'bob_pub', 'convenor');
        db.prepare('UPDATE groups SET lead_pubkey = ? WHERE id = ?').run('carol_pub', stale.id);
        assert.strictEqual(getGroupLead(db, stale.id), 'alice_pub');
    });

    it('the lead convenor: a promotion never moves the lead, even with lead_pubkey NULL', () => {
        // The mixed-version window: importRemoteState INSERTs a group row from a node older than the lead convenor,
        // so lead_pubkey is NULL while the group has active convenors. reconcileGroupLead has to pin the current
        // fallback lead BEFORE the role write, or the promotion is evaluated with the promoted person already a
        // convenor — and the convenor who did the promoting loses the lead by promoting someone.

        // (a) An earlier-joined MEMBER is promoted: the fallback would rather have them.
        const earlier = createGroup(db, { name: 'Earlier Member', createdBy: 'alice_pub' });
        joinGroup(db, earlier.id, 'carol_pub');
        joinGroup(db, earlier.id, 'bob_pub');
        setMemberRole(db, earlier.id, 'alice_pub', 'bob_pub', 'convenor');
        handOverGroupLead(db, earlier.id, 'alice_pub', 'bob_pub');
        // The creator is gone, and Carol joined before Bob.
        assert.ok(removeGroupMember(db, earlier.id, 'alice_pub', 'alice_pub'));
        db.prepare('UPDATE groups SET lead_pubkey = NULL WHERE id = ?').run(earlier.id);
        // Explicitly older than Bob: joins one millisecond apart would otherwise be settled by the pubkey
        // tie-break, and the fallback would pick Bob for a reason this test is not about.
        db.prepare("UPDATE group_members SET joined_at = '2020-01-01T00:00:00.000Z' WHERE group_id = ? AND member_pubkey = 'carol_pub'")
            .run(earlier.id);
        assert.strictEqual(getGroupLead(db, earlier.id), 'bob_pub');

        setMemberRole(db, earlier.id, 'bob_pub', 'carol_pub', 'convenor');
        assert.strictEqual(getGroupLead(db, earlier.id), 'bob_pub');
        assert.strictEqual(
            (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(earlier.id) as any).lead_pubkey,
            'bob_pub',
        );

        // (b) The CREATOR is promoted back to convenor: the fallback's creator branch would rather have them.
        const creator = createGroup(db, { name: 'Creator Back', createdBy: 'dave_pub' });
        joinGroup(db, creator.id, 'bob_pub');
        setMemberRole(db, creator.id, 'dave_pub', 'bob_pub', 'convenor');
        handOverGroupLead(db, creator.id, 'dave_pub', 'bob_pub');
        // The creator stays in the group as an ordinary member, so the creator branch does not match — yet.
        setMemberRole(db, creator.id, 'dave_pub', 'dave_pub', 'member');
        db.prepare('UPDATE groups SET lead_pubkey = NULL WHERE id = ?').run(creator.id);
        assert.strictEqual(getGroupLead(db, creator.id), 'bob_pub');

        setMemberRole(db, creator.id, 'bob_pub', 'dave_pub', 'convenor');
        assert.strictEqual(getGroupLead(db, creator.id), 'bob_pub');
        assert.strictEqual(
            (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(creator.id) as any).lead_pubkey,
            'bob_pub',
        );
        // And the promotion itself still happened.
        assert.strictEqual(getGroupMembers(db, creator.id).find(m => m.memberPubkey === 'dave_pub')?.role, 'convenor');
    });

    it('the lead convenor: accepting a convenor invitation never moves the lead, even with lead_pubkey NULL', () => {
        // The same NULL-lead window as the promotion above, one route over. inviteGroupMember writes role on a
        // row that is not active yet, so the write that makes them an active convenor — and re-decides the
        // fallback — is joinGroup accepting the invitation. That accept has to pin the lead first.
        const group = createGroup(db, { name: 'Invite Creator Back', createdBy: 'dave_pub' });
        joinGroup(db, group.id, 'bob_pub');
        setMemberRole(db, group.id, 'dave_pub', 'bob_pub', 'convenor');
        handOverGroupLead(db, group.id, 'dave_pub', 'bob_pub');
        // The creator leaves: the creator branch of the fallback stops matching while they are not active.
        assert.ok(removeGroupMember(db, group.id, 'dave_pub', 'dave_pub'));
        db.prepare('UPDATE groups SET lead_pubkey = NULL WHERE id = ?').run(group.id);
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');

        // Bob re-admits the creator as a convenor. The invitation alone must not move anything...
        inviteGroupMember(db, group.id, 'bob_pub', 'dave_pub', 'convenor');
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');
        // ...and neither must the creator accepting it, which is what makes the row an active convenor.
        joinGroup(db, group.id, 'dave_pub');
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');
        assert.strictEqual(
            (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(group.id) as any).lead_pubkey,
            'bob_pub',
        );
        // The invitation itself still landed: Dave is back, and a convenor.
        const dave = getGroupMembers(db, group.id).find(m => m.memberPubkey === 'dave_pub');
        assert.strictEqual(dave?.status, 'active');
        assert.strictEqual(dave?.role, 'convenor');
    });

    it('the lead convenor: direct-approving a pending request as convenor never moves the lead', () => {
        // inviteGroupMember on a pending_approval row goes active AND convenor in one UPDATE — the whole move,
        // with no separate promotion to pin the lead. An older pending request wins the fallback's joined_at
        // ordering, so the convenor who approves it would hand the lead to the person they just let in.
        const group = createGroup(db, { name: 'Direct Approve', joinPolicy: 'request_to_join', createdBy: 'dave_pub' });
        joinGroup(db, group.id, 'bob_pub');
        approveGroupMember(db, group.id, 'dave_pub', 'bob_pub');
        setMemberRole(db, group.id, 'dave_pub', 'bob_pub', 'convenor');
        handOverGroupLead(db, group.id, 'dave_pub', 'bob_pub');
        assert.ok(removeGroupMember(db, group.id, 'dave_pub', 'dave_pub'));

        // Carol asked to join long before any of them — still waiting.
        joinGroup(db, group.id, 'carol_pub');
        db.prepare("UPDATE group_members SET joined_at = '2020-01-01T00:00:00.000Z' WHERE group_id = ? AND member_pubkey = 'carol_pub'")
            .run(group.id);
        db.prepare('UPDATE groups SET lead_pubkey = NULL WHERE id = ?').run(group.id);
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');

        inviteGroupMember(db, group.id, 'bob_pub', 'carol_pub', 'convenor');
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');
        assert.strictEqual(
            (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(group.id) as any).lead_pubkey,
            'bob_pub',
        );
        const carol = getGroupMembers(db, group.id).find(m => m.memberPubkey === 'carol_pub');
        assert.strictEqual(carol?.status, 'active');
        assert.strictEqual(carol?.role, 'convenor');
    });

    it('the lead convenor: a stored lead survives both routes untouched (control)', () => {
        // The same two steps with lead_pubkey actually written: the first COALESCE branch answers, and neither
        // route has anything to fix. This is what says the two tests above are about the NULL window and not
        // about invitations moving a lead that is on record.
        const group = createGroup(db, { name: 'Stored Lead Control', createdBy: 'dave_pub' });
        joinGroup(db, group.id, 'bob_pub');
        setMemberRole(db, group.id, 'dave_pub', 'bob_pub', 'convenor');
        handOverGroupLead(db, group.id, 'dave_pub', 'bob_pub');
        assert.ok(removeGroupMember(db, group.id, 'dave_pub', 'dave_pub'));
        assert.strictEqual(
            (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(group.id) as any).lead_pubkey,
            'bob_pub',
        );

        inviteGroupMember(db, group.id, 'bob_pub', 'dave_pub', 'convenor');
        joinGroup(db, group.id, 'dave_pub');
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');

        inviteGroupMember(db, group.id, 'bob_pub', 'carol_pub', 'convenor');
        joinGroup(db, group.id, 'carol_pub');
        assert.strictEqual(getGroupLead(db, group.id), 'bob_pub');
    });

    it('convenor moderation: member removal and policy update', () => {
        const group = createGroup(db, {
            name: 'Team B',
            joinPolicy: 'open',
            createdBy: 'alice_pub'
        });
        joinGroup(db, group.id, 'bob_pub');

        // Convenor changes policy
        updateGroupPolicy(db, group.id, 'alice_pub', 'invite_only');
        assert.strictEqual(getGroup(db, group.id)?.joinPolicy, 'invite_only');

        // Convenor removes Bob
        const removed = removeGroupMember(db, group.id, 'alice_pub', 'bob_pub');
        assert.ok(removed);
        assert.ok(!isGroupMember(db, group.id, 'bob_pub'));

        // Alice cannot leave while others are still here: she is the lead convenor, so she hands the lead over
        // first. (Before the lead convenor this refusal came from the "last active convenor" guard, which is
        // still there for a convenor who is not the lead.)
        inviteGroupMember(db, group.id, 'alice_pub', 'carol_pub');
        joinGroup(db, group.id, 'carol_pub');
        assert.throws(() => {
            removeGroupMember(db, group.id, 'alice_pub', 'alice_pub');
        }, /[Hh]and the lead over/);
    });

    it('convenor moderation: delete post in group', () => {
        const group = createGroup(db, { name: 'Gardening', createdBy: 'alice_pub' });
        joinGroup(db, group.id, 'bob_pub');

        // Insert post in group
        const now = new Date().toISOString();
        db.prepare(`
            INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, created_at, updated_at, audience_scope, target_group_id)
            VALUES ('post_g1', 'offer', 'tools', 'Shovel', 'Sturdy shovel', 5, 'bob_pub', ?, ?, 'group', ?)
        `).run(now, now, group.id);

        // Stranger cannot delete post
        assert.throws(() => {
            deleteGroupPost(db, group.id, 'carol_pub', 'post_g1');
        }, /UNAUTHORIZED/i);

        // A deal under way on it: refused, and the post stays up, until the deal ends
        db.prepare("INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, status) VALUES ('tx_g1', 'post_g1', 'carol_pub', 'bob_pub', 'pending')").run();
        assert.throws(() => {
            deleteGroupPost(db, group.id, 'alice_pub', 'post_g1');
        }, { message: 'This post has a deal under way. Finish or cancel the deal before you delete the post.' });
        assert.strictEqual((db.prepare("SELECT active FROM posts WHERE id = 'post_g1'").get() as any).active, 1);
        db.prepare("UPDATE marketplace_transactions SET status = 'cancelled' WHERE id = 'tx_g1'").run();

        // Convenor deletes post
        const deleted = deleteGroupPost(db, group.id, 'alice_pub', 'post_g1');
        assert.ok(deleted);

        const postRow = db.prepare("SELECT active, status FROM posts WHERE id = 'post_g1'").get() as any;
        assert.strictEqual(postRow.active, 0);
        assert.strictEqual(postRow.status, 'cancelled');

        // Residual non-group post with target_group_id cannot be deleted by convenor
        db.prepare(`
            INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, created_at, updated_at, audience_scope, target_group_id)
            VALUES ('post_public_with_group', 'offer', 'tools', 'Public Ladder', 'Open ladder', 5, 'bob_pub', ?, ?, 'public', ?)
        `).run(now, now, group.id);

        assert.throws(() => {
            deleteGroupPost(db, group.id, 'alice_pub', 'post_public_with_group');
        }, /does not belong to this group/i);
    });

    it('audience scoping in getPosts excludes private posts from unauthorized viewers', () => {
        const group = createGroup(db, { name: 'Makers', createdBy: 'alice_pub' });
        joinGroup(db, group.id, 'bob_pub');

        const now = new Date().toISOString();
        // 1. Public post
        db.prepare(`
            INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, created_at, updated_at, audience_scope)
            VALUES ('p_pub', 'offer', 'food', 'Apples', 'Fresh apples', 2, 'carol_pub', ?, ?, 'public')
        `).run(now, now);

        // 2. Group post in Makers
        db.prepare(`
            INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, created_at, updated_at, audience_scope, target_group_id)
            VALUES ('p_grp', 'offer', 'tools', 'Laser cutter access', 'In maker shed', 10, 'alice_pub', ?, ?, 'group', ?)
        `).run(now, now, group.id);

        // 3. Direct post from Carol to Dave
        db.prepare(`
            INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, created_at, updated_at, audience_scope, target_pubkey)
            VALUES ('p_dir', 'need', 'help', 'Private task', 'Confidential', 20, 'carol_pub', ?, ?, 'direct', 'dave_pub')
        `).run(now, now);

        // A. Anonymous / Unauthenticated viewer:
        const anonPosts = getPosts(db);
        assert.strictEqual(anonPosts.length, 1);
        assert.strictEqual(anonPosts[0].id, 'p_pub');
        assert.strictEqual(getActivePostCount(db), 1);

        // Direct ID lookup anonymously on group/direct post must fail
        assert.strictEqual(getPosts(db, { id: 'p_grp' }).length, 0);
        assert.strictEqual(getPosts(db, { id: 'p_dir' }).length, 0);

        // B. Bob (member of Makers):
        const bobPosts = getPosts(db, { viewerPubkey: 'bob_pub' });
        const bobIds = bobPosts.map(p => p.id);
        assert.ok(bobIds.includes('p_pub'), 'Bob sees public posts');
        assert.ok(bobIds.includes('p_grp'), 'Bob sees Makers group post');
        assert.ok(!bobIds.includes('p_dir'), 'Bob CANNOT see Carol->Dave direct post');

        // C. Dave (recipient of direct post, not in Makers):
        const davePosts = getPosts(db, { viewerPubkey: 'dave_pub' });
        const daveIds = davePosts.map(p => p.id);
        assert.ok(daveIds.includes('p_pub'), 'Dave sees public posts');
        assert.ok(!daveIds.includes('p_grp'), 'Dave CANNOT see Makers group post');
        assert.ok(daveIds.includes('p_dir'), 'Dave sees direct post addressed to him');

        // D. Carol (author of direct post, not in Makers):
        const carolPosts = getPosts(db, { viewerPubkey: 'carol_pub' });
        const carolIds = carolPosts.map(p => p.id);
        assert.ok(carolIds.includes('p_pub'));
        assert.ok(!carolIds.includes('p_grp'));
        assert.ok(carolIds.includes('p_dir'), 'Carol sees direct post as author');
    });
});
