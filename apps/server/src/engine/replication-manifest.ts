/**
 * Every table in schema.sql, and every community setting, classified by how a standby holds it: the one place that
 * says what a promoted standby must have of its main server (design: scratch/global-node/DESIGN-standby-takeover-gaps-
 * opus.md §4.2).
 *
 * This is main AS IT IS. Where the design says something should replicate and main does not replicate it yet, the
 * entry says what main does and carries the design's gap id (`gap`); the fix PR for that gap moves the entry, and the
 * twin suite (test-takeover-parity.ts) holds the difference in its KNOWN_GAPS list until then.
 *
 * Checked by test-replication-manifest.ts (every table and column of a fresh database is here) and used by
 * test-takeover-parity.ts (what it compares between a promoted standby and a copy of its main server).
 */

/** A gap in the design's §2; G9 is one the twin suite found (a new standby's first pull, closed with G0). */
export type GapId = 'G0' | 'G1' | 'G1b' | 'G2a' | 'G2b' | 'G2c' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | 'G8' | 'G9';

/**
 * A column a replicated table does not carry to its standby. Without `gap` it is local by design and never compared;
 * with one, main drops it today although it should travel, and the twin suite compares it.
 */
export interface ColumnException {
    reason: string;
    gap?: GapId;
}

/**
 * A copied table's `watermark` is how a delta finds a changed row, so every write must move it: a touch trigger that
 * stamps it, or each write setting it. A write that moves nothing reaches a standby only in a whole copy, so the column
 * it writes can't be listed as copied (test-replication-manifest.ts §3 checks the source's writes), unless a standby makes
 * the same write itself: a tombstone's clear (`clearedByTombstone`), or a re-key's move (`movedByRekey`, by column with the
 * reason: a column moveMemberKeyRows rewrites from the old key to the new, engine/key-move.ts, which a standby's follow of
 * the re-key runs too; §3 accepts that write inside moveMemberKeyRows alone, and checks the follow runs it).
 */
export type TableEntry =
    /** Every column copied with the main server's value. `columns` names them all. `payload`: its SyncPayload key. */
    | { kind: 'replicated'; payload: string; watermark: string; columns: string[]; key?: string[]; clearedByTombstone?: Record<string, TombstoneClear>; movedByRekey?: Record<string, string>; plain?: true; rows?: RowRule; agedOut?: AgedOut } & Carried
    /** `columns` copied, and the `except` ones not. Between them they name every column. */
    | { kind: 'replicated-except'; payload: string; watermark: string; columns: string[]; key?: string[]; except: Record<string, ColumnException>; clearedByTombstone?: Record<string, TombstoneClear>; movedByRekey?: Record<string, string>; plain?: true; rows?: RowRule; agedOut?: AgedOut } & Carried
    /** Never copied. With `gap`, main doesn't copy it although the design says it should, and the twin suite compares it. */
    | { kind: 'local'; reason: string; gap?: GapId; key?: string[]; except?: Record<string, ColumnException> }
    /** Not in the sync payload; the take-over bundle brings it (services/takeover-envelope.ts). `bySetting`: a
     *  key-value table whose keys are classified one by one (NODE_CONFIG_KEYS), not compared as rows. */
    | { kind: 'takeover-bundle'; reason: string; bySetting?: true };

/** How a copied table's rows travel when it is not simply by its own watermark column. */
export interface Carried {
    /**
     * A delta also finds a row by this column (`watermark` OR it): a table with two writes and a stamp for each
     * (enterprise_pledges: a pledge made, a pledge released).
     */
    orWatermark?: string;
    /**
     * The rows travel inside each copied row of `table`, as its `field` (member_preferences, in each member's row): a delta
     * finds them by that table's `watermark`, which every writer of these rows moves (they stamp the parent row).
     * `payload` is that table's.
     */
    inRowOf?: { table: string; field: string };
}

/**
 * A copied column the main server sets to NULL, in a write that moves no watermark, when a row it names is deleted; the
 * deletion's tombstone carries the clear, and the standby makes it when it applies that tombstone (engine/sync.ts
 * applyTombstoneLocally). test-replication-manifest.ts accepts that one write, and checks the importer makes the clear.
 */
export interface TombstoneClear {
    /** The tombstones' table_name. */
    tombstone: string;
    reason: string;
}

/**
 * Which rows of a plain table travel, when not every row does: an SQL condition on the row, its own columns named bare,
 * written here and never taken from a copy. A row it doesn't hold is this server's own. The export never sends one
 * (engine sync.ts exportPlainTables), a whole copy neither sends nor deletes one (engine/plain-tables.ts), the whole-copy
 * check neither counts nor hashes one on either server (engine audit.ts getReplicaConsistency, engine/replica-hashes.ts),
 * and its delete writes no tombstone (db.ts deletePlainRows). A row starts travelling once the condition holds for it,
 * at its next write or the next whole copy.
 */
export interface RowRule {
    where: string;
    reason: string;
}

/**
 * The rows of a key with a member's row here (members.is_visitor 0, whatever its status): the phones and leave
 * statements of this community's members. A key with no row, or a visitor's row, keeps its rows on the server it
 * wrote them to, with a cap on what a key with no row stores (state-engine.ts STRANGER_PUSH_RULES,
 * STRANGER_LEAVE_RULES). Anyone can make a key and register with it, so without this every stranger's rows would go
 * into every copy (#1295 review 4126286269). A member's own are capped per key (state-engine.ts KEY_PUSH_RULES, review
 * 4126900225). A visitor's row is made by a member's message or payment or by a linked community, never by the key
 * itself, but a visitor is no member: after a take-over its phone is reached once the app registers again, as every
 * phone was before G4.
 */
const MEMBERS_OWN: RowRule = {
    where: 'public_key IN (SELECT m.public_key FROM members m WHERE m.is_visitor = 0)',
    reason: "a member's own: anyone can make a key and register with it (review 4126286269)",
};

/**
 * The price reports a member sent, signed (the reporter's key, members.is_visitor 0). A report may be anonymous, or signed
 * by any key (routes/pricing-guide.ts), so without this anyone could fill every copy with them (#1295 review
 * 4126894855). The rest stay on the server they were sent to, capped by address and for the node and pruned after a
 * month (db/pricing-guide-db.ts PRICE_REPORT_RULES), and a server that takes over doesn't have them
 * (services/takeover.ts WHAT_WILL_BE_MISSING): the admin's review queue, which nothing else reads. Never NULL: an
 * anonymous report (no reporter) is simply not one that travels. A report signed by a key that wasn't a member's when
 * it was sent is kept with no reporter (db/pricing-guide-db.ts submitPricingReport), so it stays too once the key joins
 * (review 4128175868).
 */
const MEMBERS_REPORTS: RowRule = {
    where: 'reporter_pubkey IS NOT NULL AND reporter_pubkey IN (SELECT m.public_key FROM members m WHERE m.is_visitor = 0)',
    reason: "a member's own: a report may be anonymous, or signed by any key (review 4126894855)",
};

/**
 * The rows of a conversation that is real here (`conversations`): a message request's (engine/dm-requests.ts). A
 * conversation kept for a blocked opener alone (engine/withheld-lines.ts) is never in a copy, and nor is its request; once
 * it becomes the real one, under the same id, its row is stamped and travels.
 */
const REAL_CONVERSATIONS: RowRule = {
    where: 'conversation_id IN (SELECT c.id FROM conversations c)',
    reason: 'a conversation kept for a blocked opener alone is never in a copy (withheld_conversations), and nor is its request',
};

/**
 * A plain table's age rule: its rows whose `column` (a stamp the main server wrote, the copy's) is more than `days` days
 * old go, on each server, with no tombstone (design scratch/global-node/DESIGN-replica-flood-bounds-opus.md §6.3 T2). The
 * main server deletes them on its own schedule (the table's own prune) and before each whole copy it serves
 * (routes/backup.ts; engine/plain-tables.ts pruneAgedOut), so a whole copy never names one; a standby deletes them
 * after each copy it imports, by the copy's own time (engine/plain-tables.ts importPlainTables), since no tombstone tells
 * it. Without a tombstone per row, a table a flood fills comes back as no flood of tombstones when it is pruned.
 */
export interface AgedOut {
    column: string;
    days: number;
}

/** How long a line of the log of credit looks is kept (credit_look_log, DESIGN-credit-list-amend-fable.md §5.2): 12 months. */
export const CREDIT_LOOK_KEPT_DAYS = 365;

/** Every payload carries the whole table, so a delta needs no watermark. */
export const WHOLE_SET = 'whole set';

/** Column names, from a space-separated list. */
const cols = (names: string): string[] => names.trim().split(/\s+/);

/**
 * The SyncPayload key of the plain tables (`plain: true`, design G3, G4 and §4.2): one generic path carries each, under its
 * own name. The main server exports its rows `SELECT *` by the watermark, in the watermark's order (engine sync.ts
 * exportPlainTables; a whole copy: every row; never an `except` column); a standby writes each row as it is, the main
 * server's stamp included, checked against its own columns and rules, and a whole copy deletes the rows it doesn't name
 * (engine/plain-tables.ts). A standby writes none of their rows itself (config/node-role.ts assertPlainTablesWritable). The
 * next table is one line here, its `updated_at` in schema.sql with its ALTER in db.ts (which stamps every write,
 * stampPlainTables), and a tombstone wherever a writer deletes one of its rows. Its comment says what an older importer
 * drops of it, a copy from a main server updated first: why REPLICA_FORMAT (engine/sync.ts) stays, or moves with it. Its
 * table hash needs nothing (engine/replica-hashes.ts: each table carries its own recipe's fingerprint).
 */
export const PLAIN_TABLES_PAYLOAD = 'plainTables';

/**
 * A plain table: its columns copied, verbatim, by the generic path (PLAIN_TABLES_PAYLOAD), all but the `except` ones;
 * every row, or the ones `rows` holds.
 */
const plain = (columns: string, opts: { except?: Record<string, ColumnException>; rows?: RowRule; agedOut?: AgedOut } = {}): TableEntry => {
    const rows = { ...(opts.rows ? { rows: opts.rows } : {}), ...(opts.agedOut ? { agedOut: opts.agedOut } : {}) };
    return opts.except
        ? { kind: 'replicated-except', payload: PLAIN_TABLES_PAYLOAD, watermark: 'updated_at', columns: cols(columns), except: opts.except, plain: true, ...rows }
        : { kind: 'replicated', payload: PLAIN_TABLES_PAYLOAD, watermark: 'updated_at', columns: cols(columns), plain: true, ...rows };
};

const STAMPED_BY_STANDBY = "the import doesn't write it, so the standby's own clock stamps it";

export const TABLES: Record<string, TableEntry> = {
    // ── What a standby copies (engine sync.ts exportSyncState → engine/sync.ts importRemoteState) ──
    // A member's whole row, verbatim (`standing`, engine/sync.ts importRemoteState, G2a): an enterprise, a freeze,
    // granted credit, a pause, a map pin and every other column, with the main server's stamps (the import sets the
    // members' touch triggers aside while it writes them).
    members: {
        kind: 'replicated-except', payload: 'members', watermark: 'updated_at',
        columns: cols(`public_key callsign joined_at invited_by invite_code home_node_url avatar_ref avatar_bytes bio contact_value contact_visibility status
            credit_frozen is_treasury can_operate credit_committee earned_credit_c earned_surplus_c working_capital_ceiling_c
            profile_updated_at archetype purpose goal_amount_c deadline_at lifecycle paused paused_at paused_by
            paused_floor_snapshot_c wind_up_initiated_at wind_up_initiated_by wind_up_finalised_at lat lng location_auth_signer auth_signer
            location_updated_at updated_at moderation_muted_until area_lat area_lng area_updated_at is_visitor deleted_by_owner_at
            board_standing_changed_at inviter_shown`),
        except: {
            last_active_at: { reason: 'travels only with another change of the row, by design: it moves on every signed request and is not in the touch trigger' },
            callsign_fold: { reason: "each server makes its own from callsign: the engine's installNameFold's triggers write it on every insert and rename, the import's included; the export leaves it out of `standing` (@beanpool/engine sync.ts memberOfRow) and the import never writes it (engine/sync.ts memberColumns)" },
        },
    },
    // Holiday, notification settings and reminder defaults, in each member's row (`preferences`, G2b): every writer stamps
    // the member's row (state-engine.ts setMemberPreferences, setHolidayMode; engine/event-reminders.ts; the new-event
    // push's daily stamp, engine/event-new-push.ts), and the import replaces the member's rows with the ones the copy
    // names. All but one: engine/asked-push.ts writes its daily stamp alone, so a delta carries it only with the row's
    // next change (a whole copy always does).
    member_preferences: {
        kind: 'replicated', payload: 'members', watermark: 'updated_at', inRowOf: { table: 'members', field: 'preferences' },
        columns: cols('public_key pref_key pref_value'),
    },
    // A member's avatar, out of their row so no scan of members reads it (schema.sql member_photos), in each member's row
    // as `avatar_url`, where a standby of any version reads it (@beanpool/engine sync.ts withPhoto, engine/sync.ts
    // importMemberPhoto). Its one writer (@beanpool/engine members.ts setMemberPhoto) writes the row's avatar_ref and
    // avatar_bytes with it, which the touch trigger names, so a change moves the member's updated_at; the standby makes
    // those two from the photo by the same rule.
    member_photos: {
        kind: 'replicated', payload: 'members', watermark: 'updated_at', inRowOf: { table: 'members', field: 'standing.avatar_url' },
        columns: cols('public_key photo'),
    },
    // Who keeps each enterprise (G2c): the whole set in every payload, applied as a diff, so an unbound keeper needs no
    // tombstone.
    treasury_operators: {
        kind: 'replicated', payload: 'treasuryOperators', watermark: WHOLE_SET,
        columns: cols('treasury_pubkey member_pubkey role granted_at granted_by backing_c auto_promoted_at'),
    },
    // Keepers' pledges (G2c): made (pledged_at) and released (released_at), never deleted.
    enterprise_pledges: {
        kind: 'replicated', payload: 'enterprisePledges', watermark: 'pledged_at', orWatermark: 'released_at',
        columns: cols('id keeper enterprise amount_c pledged_at released_at'),
    },
    // A listing, its photos, a deal and a crowdfund project are the main server's rows verbatim, stamps included: the
    // import sets the tables' touch triggers aside while it writes them (engine/sync.ts IMPORT_KEEPS_STAMPS, G1, G1b).
    // `search_keywords` is the main server's too; one it holds empty (a linked community's listing cached before tags
    // slice T2, which now writes them as it caches) is filled by each server's boot backfill alike, from the same words
    // (state-engine.ts backfillSearchKeywords). `tags` and `free_tags` are the main server's verbatim (engine/sync.ts postTags,
    // postFreeTags), and so are a knowledge post's seven columns (engine/sync.ts postKnowledge) and a per-item Offer's count and
    // price for all (engine/sync.ts postItems), and each photo's focus (engine/sync.ts postPhotoFocus).
    posts: {
        kind: 'replicated-except', payload: 'posts', watermark: 'updated_at',
        columns: cols('id type category title description price_c author_pubkey created_at active status price_type repeatable accepted_by accepted_at pending_transaction_id completed_at lat lng origin_node updated_at search_keywords cash_also_needed reach reach_peers created_by poll_options poll_closes_at poll_open_vote audience_scope target_group_id target_pubkey assigned_to event_start_at event_end_at event_place_name event_private_note event_host_lets_in event_state event_start_local event_end_local event_tz event_online event_link event_repeat event_repeat_until event_repeat_skips hidden_by_reports_at removed_by_moderator_at lendable lend_max_days lend_terms replacement_value shop_id featured_at pinned_until pinned_at created_via tags free_tags shown_from_host shown_from_post_id shown_price shown_takes_questions knowledge_sources knowledge_place knowledge_lang knowledge_checked_at knowledge_outdated_at knowledge_outdated_note knowledge_helped units_left lot_price_c lot_units photo_focus'),
        except: {
            target_archetypes: { reason: 'dormant: nothing reads or writes it (db.ts; archetypes gate nothing)' },
            event_conversation_id: { reason: 'dormant: nothing reads or writes it (only db.ts adds the column)' },
        },
        // On a copy of an event alone: every other post's move is stamped, and a delta carries it.
        movedByRekey: Object.fromEntries(['author_pubkey', 'accepted_by', 'created_by', 'target_pubkey', 'assigned_to'].map((c) =>
            [c, 'a copy of an event keeps its stamp through the move, or a read would tie it to its author\'s listings (engine/key-move.ts)'])),
    },
    // A photo taken off a listing travels as a `post_photos` tombstone (engine/posts.ts updatePost), judged against the
    // main server's stamp.
    post_photos: {
        kind: 'replicated-except', payload: 'photos', watermark: 'updated_at',
        columns: cols('post_id order_num updated_at'),
        except: {
            photo_data: { reason: 'how this server holds the bytes: inline until its image store has them (the payload carries the bytes)' },
            storage_key: { reason: "this server's image store object" },
            sha256: { reason: "this server's image store object" },
            bytes: { reason: "this server's image store object" },
            mime: { reason: "this server's image store object" },
        },
    },
    // The legacy crowdfund row, still live: a bounded enterprise writes one and its pledges count into it
    // (routes/treasury.ts, db.ts pledgeToProject).
    projects: {
        kind: 'replicated', payload: 'projects', watermark: 'updated_at',
        columns: cols('id creator_pubkey title description photos goal_amount_c current_amount_c deadline_at status migrated_at enterprise_pubkey created_at updated_at keeper_left_at'),
    },
    ratings: {
        kind: 'replicated-except', payload: 'ratings', watermark: 'created_at',
        columns: cols('id target_pubkey rater_pubkey role stars transaction_id created_at'),
        except: {
            comment: { reason: "a rating with no comment is '' on the main server (the route stores `comment || ''`, the export sends `|| ''`) and null on the standby (the import writes `rt.comment || null`) (not in the design; found by this net)", gap: 'G1b' },
        },
    },
    // The main server's account set exactly, in every payload: each row as it holds it, and no other (engine/sync.ts
    // importRemoteState, G0). The Commons row's stamp is every server's own boot (BOOT_STAMPED).
    accounts: {
        kind: 'replicated', payload: 'accounts', watermark: WHOLE_SET,
        columns: cols('public_key balance_c last_updated_at last_demurrage_epoch'),
    },
    transactions: {
        kind: 'replicated', payload: 'transactions', watermark: 'timestamp',
        columns: cols('id from_pubkey to_pubkey amount_c fee_c memo timestamp auth_signer auth_signature auth_payload project_id'),
        clearedByTombstone: {
            project_id: { tombstone: 'projects', reason: "a crowdfund project's delete stops its trades naming it (db.ts deleteCrowdfundProject)" },
        },
    },
    marketplace_transactions: {
        kind: 'replicated', payload: 'marketplaceTransactions', watermark: 'updated_at',
        columns: cols('id post_id buyer_pubkey seller_pubkey amount_c hours status created_at completed_at updated_at last_reminded_at dispute_resolution dispute_resolved_at dispute_resolved_by standing_id period_no item_option'),
    },
    friends: {
        kind: 'replicated-except', payload: 'friends', watermark: 'updated_at',
        columns: cols('owner_pubkey friend_pubkey added_at'),
        except: { updated_at: { reason: STAMPED_BY_STANDBY + ' (not in the design; found by this manifest)', gap: 'G1b' } },
    },
    conversations: {
        kind: 'replicated-except', payload: 'conversations', watermark: 'created_at',
        columns: cols('id type post_id created_by created_at'),
        except: {
            name: { reason: "a group's or an enterprise's rename writes it with no stamp (state-engine.ts updateGroup, engine/enterprise-shopfront.ts changeEnterpriseFace, db.ts updateCrowdfundProject, state-engine.ts updateProject) and a delta picks conversations by created_at, so a new name arrives only in a whole copy (not in the design; found by this net). An event chat's travels with its event (engine/post-scrub.ts)", gap: 'G1b' },
        },
    },
    conversation_participants: {
        kind: 'replicated', payload: 'conversationParticipants', watermark: 'updated_at',
        columns: cols('conversation_id public_key last_read_at updated_at'),
    },
    messages: {
        kind: 'replicated-except', payload: 'messages', watermark: 'updated_at',
        columns: cols('id conversation_id author_pubkey ciphertext nonce type system_type timestamp edited_at updated_at'),
        except: {
            metadata: { reason: "the send route stores a request's metadata as given, so '' is '' on the main server and null on the standby (the export sends `|| undefined`, the import writes `|| null`); neither app sends '' (not in the design; found by this net)", gap: 'G1b' },
        },
    },
    abuse_reports: {
        kind: 'replicated-except', payload: 'abuseReports', watermark: 'updated_at',
        columns: cols('id reporter_pubkey target_pubkey target_post_id target_pulse_item_id reason status created_at updated_at target_message_id disclosure request_conversation_id request_wording target_forum_post_id target_home'),
        except: {
            suspended_member: { reason: "read only by a cancel of a re-key code made before codes kept the member's earlier status (member-wizards.ts cancelRekeyCode); a server that took over reads it as not known, which keeps the member suspended, and Lift suspension lifts it" },
        },
    },
    creator_channels: {
        kind: 'replicated-except', payload: 'creatorChannels', watermark: 'updated_at',
        columns: cols('id owner_pubkey platform url handle category is_primary_video supports_autolist oauth_verified_at platform_account_id verified_handle post_count_seen autopublish syndicate_to_node created_at updated_at deleted_at'),
        except: {
            fail_count: { reason: "the harvester's own record of failed fetches on this server; a promoted server's harvester starts afresh" },
            last_error: { reason: "the harvester's own record of failed fetches on this server" },
            is_stale: { reason: "the harvester's own record of failed fetches on this server" },
        },
    },
    pulse_items: {
        kind: 'replicated', payload: 'pulseItems', watermark: 'updated_at',
        columns: cols('id channel_id owner_pubkey platform external_id url title thumbnail_url published_at category source muted curated created_at updated_at deleted_at'),
    },
    recovery_shares: {
        kind: 'replicated-except', payload: 'recoveryShares', watermark: 'updated_at',
        columns: cols('owner_pubkey holder_type holder_ref share_index encrypted_share share_iv share_tag ephemeral_pubkey sso_lookup_hash sso_lookup_salt kdf_params generation created_at updated_at sso_find_hash'),
        key: ['owner_pubkey', 'generation', 'holder_type', 'holder_ref'],
        except: { id: { reason: 'a local row id: rows are matched by owner, generation and holder' } },
    },
    settlements: {
        kind: 'replicated', payload: 'settlements', watermark: 'updated_at',
        columns: cols('key direction peer_id buyer_pubkey buyer_home_node seller_pubkey post_id amount_c fee_c reserved_until state receipt receipt_payload failure_reason created_at updated_at'),
    },
    poll_votes: {
        kind: 'replicated', payload: 'pollVotes', watermark: 'created_at',
        columns: cols('post_id voter_pubkey option_id signature created_at voter_new_or_words other_answer_id'),
    },
    // A poll's answers that name nobody, in each poll's row (`pollAnswers`): they keep no time of their own, on purpose
    // (schema.sql), and every writer moves the poll's updated_at (engine/posts.ts votePoll, engine/poll-other.ts); the
    // import replaces the poll's rows with the ones the copy names (engine/sync.ts replacePollAnswers).
    poll_answers: {
        kind: 'replicated', payload: 'posts', watermark: 'updated_at', inRowOf: { table: 'posts', field: 'pollAnswers' },
        columns: cols('post_id id option_id words words_removed'), key: ['post_id', 'id'],
    },
    event_rsvps: {
        kind: 'replicated', payload: 'eventRsvps', watermark: 'updated_at',
        columns: cols('post_id member_pubkey status signature reminder_offsets let_in_at let_in_by updated_at occurrence_at'),
    },
    groups: {
        kind: 'replicated-except', payload: 'groups', watermark: 'updated_at',
        columns: cols('id name slug description avatar_ref avatar_bytes category created_by join_policy created_at updated_at kind place_cell circle_done_at circle_community_key circle_starter circle_starting_at'),
        except: {
            lead_pubkey: { reason: "the import keeps the lead it has over the main server's null (COALESCE): a group whose last convenor left has no lead there and keeps the old one on the standby (not in the design; found by this net)", gap: 'G1b' },
        },
    },
    // A group's own picture, out of its row so no read of groups reads it (schema.sql group_pictures, #1486), in each
    // group's row as `avatarUrl`, where a standby of any version reads it (@beanpool/engine sync.ts groupsWithPictures,
    // engine/sync.ts importGroupPicture). Its one writer (@beanpool/engine groups.ts setGroupPicture) writes the row's
    // avatar_ref and avatar_bytes with it, which groups_touch_updated_at stamps, so a change moves the group's updated_at;
    // the standby makes those two from the picture by the same rule.
    group_pictures: {
        kind: 'replicated', payload: 'groups', watermark: 'updated_at', inRowOf: { table: 'groups', field: 'avatarUrl' },
        columns: cols('group_id picture'),
    },
    group_members: {
        kind: 'replicated', payload: 'groupMembers', watermark: 'updated_at',
        columns: cols('group_id member_pubkey role status joined_at invited_by updated_at role_since from_epoch'),
    },
    // The "Declined" line of the member who made a group invitation (engine/group-invitations.ts), kept 30 days and read by
    // that member alone. A standby that takes over starts without them: a sender loses a line that fades in a month.
    group_invite_declines: {
        kind: 'local', reason: "a declined invitation, shown to the member who made it for 30 days and to nobody else (engine/group-invitations.ts); a promoted standby starts without them",
    },
    open_joins: {
        kind: 'replicated-except', payload: 'openJoins', watermark: 'updated_at',
        columns: cols('member_pubkey provider join_hash joined_at updated_at join_cohort'),
        except: {
            ip_hash: { reason: 'the address hash is never sent (engine/open-join.ts)' },
            ip_kept_until: { reason: "how long a removed newcomer's address hash is kept here; the hash is never sent (engine/door-signal.ts)" },
        },
    },
    place_watches: {
        kind: 'replicated', payload: 'placeWatches', watermark: 'updated_at',
        columns: cols('id pubkey lat lng radius_km created_at last_notified_at updated_at would_help'),
    },
    directory_cache: {
        kind: 'replicated', payload: 'directoryCache', watermark: 'updated_at',
        columns: cols('community_key listed name node_url lat lng radius_km member_count contact_email contact_phone registry_updated_at first_seen_at updated_at promise accepting_knocks closing_on answers listings_from_here'),
    },
    join_requests: {
        kind: 'replicated-except', payload: 'joinRequests', watermark: 'updated_at',
        columns: cols('id pubkey callsign message avatar from_node status created_at decided_by invite_code decided_at updated_at via_post_id via_sharer_pubkey forum_posts'),
        except: { ip_hash: { reason: "the knock limiter's, for a day; never sent (engine/knocks.ts)" } },
    },
    moderation_notices: {
        kind: 'replicated', payload: 'moderationNotices', watermark: 'updated_at',
        columns: cols('id recipient title body data created_at seen_at updated_at'),
    },
    member_blocks: {
        kind: 'replicated', payload: 'memberBlocks', watermark: 'updated_at',
        columns: cols('owner_pubkey blocked_pubkey created_at updated_at'),
    },
    invalidated_keys: {
        kind: 'replicated', payload: 'invalidatedKeys', watermark: 'invalidated_at', orWatermark: 'succession_stored_at',
        columns: cols('public_key reason invalidated_at rekeyed_to succession_sig succession_at succession_stored_at'),
    },
    tombstones: {
        kind: 'replicated', payload: 'tombstones', watermark: 'deleted_at',
        columns: cols('table_name row_key deleted_at'),
        movedByRekey: {
            row_key: "a member's tool removals (`<key>|<tool>`) go to the new key keeping their time, so each still goes 30 days after its delete",
        },
    },

    // ── Carried by the take-over bundle ──
    node_roles: { kind: 'takeover-bundle', reason: 'the raw table is sealed in the bundle; the take-over\'s `roles` step writes it' },
    node_config: {
        kind: 'takeover-bundle', bySetting: true,
        reason: 'a key-value store: parts travel in the sync payload, parts in the bundle, the rest is per server or lost today; each key is classified in NODE_CONFIG_KEYS',
    },

    // ── In-flight money and governance, on the generic path (design G3; PLAIN_TABLES_PAYLOAD) ──
    // A keeper's wage owed and not yet paid: paid once after a take-over, since one the main server paid arrives paid.
    deferred_wage_claims: plain('id enterprise_pubkey keeper_pubkey post_id transaction_id amount_c status created_at paid_at updated_at'),
    // Standing deals (engine/standing-deals.ts): the arrangement and its signed authorisation. A promoted standby carries
    // on from this row; a standby itself ticks nothing (the tick runs on a main server only). An older importer drops the
    // arrangement: after a take-over from its copy each period still held is a plain held deal its two members settle, and
    // nothing more is held, since no hold is made without the signed authorisation the dropped row keeps.
    standing_deals: plain('id post_id payer_pubkey payee_pubkey beans_per_period_c period_unit starts_at max_periods phase periods_done current_tx_id next_due_at short_since stopped_by stopped_at ended_at ended_reason auth_signer auth_signature auth_payload created_at updated_at'),
    // A short week (engine/standing-deals.ts, DESIGN-getting-paid-fable.md §5): a period lowered, an ask and its answer. A
    // promoted standby pays each period what was agreed, never the full price of one lowered on the main server. An older
    // importer drops a lowering: after a take-over from its copy that period is paid at the price its payer signed, never
    // more, and the two can lower it again.
    standing_period_changes: plain('id standing_id period_no beans_c side asked_by state answered_by answered_at created_at updated_at'),
    // Bills (engine/bills.ts): a request to pay. A paid one names its ledger row; copied with the ledger (engine/sync.ts
    // LEDGER_SET), so a promoted standby never finds a bill waiting that its main server saw paid. An older importer drops
    // the bills, which hold no Beans: after a take-over from its copy the bills out are gone and their senders send them
    // again; a paid one's ledger row is copied with the ledger whatever the importer.
    bills: plain('id biller_pubkey sent_by payer_pubkey invite_code amount_c what_for post_id standing_id state created_at delivered_at expires_at answered_at ledger_tx_id report_id updated_at'),
    // Decisions and their ballots, open or in their grace period. The ballots go to a standby only, as the main server
    // holds them: this payload is served to a standby's replication token alone (routes/backup.ts).
    decisions: plain('id author_pubkey title description touches effect subject params franchise status opens_at closes_at grace_period_ends_at created_at executed_at execution_error execution_reason admin_halted_at admin_halted_by admin_halt_reason updated_at scope_kind scope_id subject_reply subject_replied_at case_hidden_at case_hidden_by case_hidden_reason reply_hidden_at reply_hidden_by reply_hidden_reason owner_decided_at owner_decided_by owner_decided_reason owner_decision_carried_at'),
    decision_votes: plain('decision_id voter_pubkey support weight credits_used signature created_at updated_at'),
    // The frozen roll of a scoped Decision (decisions-engine.ts, DESIGN-group-decisions §2.2).
    decision_electors: plain('decision_id member_pubkey role_at_open status created_at updated_at answered_at reminded_at'),
    // The pool a removal jury was drawn from (engine/removal-jury.ts, DESIGN-removal-jury-fable.md §3): with the roll above
    // and the decision's params, a restored node serves the same draw and never redraws. An older importer drops the pool:
    // no community has a jury until its owners choose one.
    decision_jury_pools: plain('decision_id pool created_at updated_at'),
    // A chat group closed by its members' Decision (decisions-engine.ts closeGroupByVote, DESIGN-group-decisions §2.3).
    group_closures: plain('group_id decision_id closed_at created_at updated_at'),
    // A role held aside by a suspension or by a removal in its grace period (decisions-engine.ts). A row whose Decision
    // closes is deleted, with a tombstone.
    suspended_node_roles: plain('decision_id member_pubkey role granted_at granted_by session_epoch updated_at', { except: {
        break_glass_hash: {
            reason: "an owner's break-glass code, hashed: the take-over bundle carries the roles sealed, and this would travel "
                + 'unsealed in every copy. An owner a promoted server gives the role back to makes a new code',
        },
    } }),
    enterprise_keeper_requests: plain('id enterprise_pubkey member_pubkey pledged_backing_c status created_at decided_at decided_by updated_at'),
    enterprise_keeper_changes: plain('id enterprise_pubkey kind member_pubkey request_id pledged_backing_c proposed_by status created_at applies_at resolved_at resolved_by reason updated_at'),
    enterprise_succession_proposals: plain('id enterprise_pubkey lead_pubkey candidate_pubkey proposer_pubkey status created_at executed_at deadline_at closed_reason updated_at'),
    enterprise_succession_votes: plain('proposal_id voter_pubkey voted_at choice updated_at'),
    group_convenor_proposals: plain('id group_id convenor_pubkey candidate_pubkey proposer_pubkey status created_at deadline_at executed_at closed_reason updated_at'),
    group_convenor_votes: plain('proposal_id voter_pubkey choice voted_at updated_at'),
    // Every invite already sent, and who used which.
    invite_codes: plain('code created_by created_at used_by used_at intended_for genesis_type issued_by names_entry_id names_bind_outcome vouch_amount_c voucher_level_c voucher_outcome updated_at'),
    // A replacement phone's code an operator issued.
    rekey_requests: plain('id code old_pubkey new_pubkey operator_pubkey status created_at expires_at completed_at updated_at prior_status wrong_matches kind'),
    // The phones that asked for a code, and the digits each shows (engine/rekey-redeem.ts): a promoted standby shows the admin
    // the same phones, so the one they bind is the one they saw.
    rekey_proposals: plain('code new_pubkey match proposed_at declined_at updated_at'),
    // The log of which recovery fragments left the node. Its sessions (recovery_collections) stay each server's own, so
    // each row names its owner (owner_pubkey), and a member's own delete deletes theirs by it, with tombstones, on the
    // server that made them and on one that took over.
    recovery_releases: plain('id collection_id share_id holder_type share_index payload payload_iv payload_tag ephemeral_pubkey kdf_params released_by released_at updated_at owner_pubkey'),
    // Members' community copies (engine/community-copy.ts), wrapped under the recovery seal: a promoted standby, given the
    // community's seal key by the take-over, brings the same members back.
    community_copies: plain('owner_pubkey copy_ct copy_iv copy_tag kdf_params created_at updated_at'),
    // Which enterprise is the link with each linked community, so a promoted server makes no second one (federation-link.ts).
    federation_links: plain('peer_id treasury_pubkey commission_ceiling_c created_at updated_at'),
    // Which treasury was made as the link for which peer (federation-link.ts): the one thing that lets a lost link row find
    // its treasury again, never a member's enterprise of the same name.
    federation_link_treasuries: plain('treasury_pubkey peer_id created_at updated_at'),

    // ── The names list (community modes slice 2, engine/names-list.ts), on the generic path ──
    // Sealed entries, the signed key history, the sealed shares: a standby holds what the main server holds, text it can't
    // open, and a server that takes over serves it to the same admins' phones, whose pins carry on unchanged (the
    // statements carry the community's id, so they check out anywhere). A delete writes a tombstone.
    names_entries: plain('id ciphertext key_id created_by created_at updated_by updated_at'),
    names_generations: plain('id n parent_id maker drops statement signature created_at updated_at'),
    names_shares: plain('from_pubkey to_pubkey head_id key_ids trusts sealed_ring ring_iv ring_tag ephemeral_pubkey kdf_params box_digest header signature created_at updated_at'),
    // Each admin's locked copy of their own record, sealed to their key: a take-over serves it to the phone that lost its own.
    names_copies: plain('owner_pubkey seq head_n head_id saved_at sealed_copy copy_iv copy_tag ephemeral_pubkey kdf_params box_digest header signature created_at updated_at'),
    // Each member's locked contacts list (engine/contact-copies.ts), text no server can open: a take-over serves it to the
    // member's devices, and every delete (the member's own, leaving, the owners' switch) writes a tombstone. An older
    // importer drops a copy no server can open: after a take-over from its copy the member's phone, which keeps the list
    // itself, sees no copy there and brings it level again in its rounds.
    contact_copies: plain('owner_pubkey seq padded_size saved_at nonce sealed digest header signature created_at updated_at'),
    // A re-keyed member's old locked contacts list, kept a year for the old words (engine/contact-copies.ts, contacts C6): a
    // take-over serves it to the member's phone; a re-key writes it, and every delete leaves a tombstone. An older importer
    // drops it: after a take-over from its copy the old list isn't offered for the old words there; the member's other
    // communities and any file they saved still have it, and no Bean is in it.
    contact_copies_former: plain('owner_pubkey former_pubkey seq padded_size saved_at nonce sealed digest header signature kept_until created_at updated_at'),
    // Who stopped holding a key by stopping being an admin: the write freeze travels with the copy.
    names_dropped_holders: plain('holder_pubkey key_id dropped_at updated_at'),
    // A confirmation names a key, an entry and the admins, never a name.
    confirmations: plain('id member_pubkey entry_id confirmed_by confirmed_at needs_second seconded_by seconded_at revoked_by revoked_at revoke_reason stepped_back_owing updated_at'),
    // Who opened, exported or changed the list: it outlives a take-over, as the admins' accountability should.
    names_access_log: plain('id actor_pubkey action entry_id subject_pubkey at updated_at'),
    known_floor_exceptions: plain('member_pubkey amount_c frozen set_by set_at updated_at'),
    known_floor_log: plain('id actor_pubkey action member_pubkey old_value new_value at updated_at'),
    // Every look a giver took at a member's credit (engine/credit-looks.ts, DESIGN-credit-list-amend-fable.md §5.2): copied
    // as the other logs are, so a take-over keeps who looked at whom; a line 12 months old goes on each server, no tombstone.
    // An older importer drops the log: after a take-over from its copy no look from before it reads; no Bean is in it.
    credit_look_log: plain('actor_pubkey subject_pubkey surface day sight at updated_at', { agedOut: { column: 'at', days: CREDIT_LOOK_KEPT_DAYS } }),
    // A member's tier badge (engine/badges.ts): recognition only, no credit. A take-over shows every member the same badge.
    // An older importer drops the badges: after a take-over from its copy a member shows the tier their own record reads
    // until an admin gives the badge again.
    member_badges: plain('member_pubkey tier set_by set_at updated_at'),
    // A copy's lease on a node that keeps copies (engine/copy-lease.ts): a take-over keeps each copy's last word from its member's
    // device, so the copies nobody tends still come off the board when they would have. An older importer drops the leases:
    // after a take-over from its copy every copy is as one from before the lease, until a device next confirms it.
    copy_leases: plain('post_id confirmed_at hidden_at updated_at'),
    // An empty duplicate an owner retired (engine/retire-duplicate.ts): a take-over keeps it retired, and Bring back's
    // delete reaches a standby as a tombstone. The account's 'disabled' travels in its members row, as every status does.
    // An older importer drops the mark: after a take-over from its copy the account stays 'disabled', acting as nothing,
    // and shows as suspended until an owner lifts it.
    retired_accounts: plain('member_pubkey retired_by retired_at updated_at'),
    // An owner's or admin's hide or merge of a tag members typed (engine/free-tags.ts): a take-over offers members the same
    // tags, and a rule cleared reaches a standby as a tombstone. An older importer drops the rules: after a take-over from
    // its copy a hidden tag may be offered again and a merged one as typed, until an owner or admin sets the rule again.
    free_tag_rules: plain('tag action into_tag set_by set_at updated_at'),
    // Each typed tag's day on each listing (engine/free-tags.ts noteFreeTagsSeen): each server stamps the words it sees on the
    // listings it holds, at each read of the count and on an hourly pass on every role. A standby sees a listing's change
    // when its copy does and stamps it at its next pass, so its days are no earlier than its main server's, and a listing it
    // never stamped starts its week at the take-over. One case is not seen: a listing that stops carrying a word live and
    // carries it again between two of the standby's passes (the word taken off and put back, or the listing paused and
    // resumed, within the hour) keeps the standby's older day for that listing where the main server may have started it
    // again; after a take-over inside that week, that one listing's week is short by the time it had carried the word before.
    free_tag_seen: {
        kind: 'local', reason: "each server's own day for each typed tag on each listing it holds (engine/free-tags.ts), stamped at each read and hourly on every role; a promoted standby's days are no earlier than its main server's, except a listing that left a word and came back to it between two of its hourly passes",
    },
    // Vouchers and their budgets (engine/vouchers.ts): who vouches, every line of each budget, and the credit line each vouch
    // or member's gift gave. Plain rows, no name; a promoted standby carries on every budget and every member's line.
    vouchers: plain('member_pubkey source entry_id made_by made_at stopped_at stopped_by stop_reason updated_at'),
    voucher_allocations: plain('id member_pubkey kind amount_c actor ref at updated_at'),
    room_gifts: plain('id from_pubkey to_pubkey root_pubkey kind amount_c source_gift_id invite_code at written_off_c written_off_at updated_at'),
    // Every change to how this community works (config/community-shape.ts): the owners' accountability, as the known floor's
    // log is, and a server that takes over shows the same lines and carries on the same ids.
    community_settings_log: plain('id actor_pubkey actor_role setting old_value new_value note at updated_at'),
    health_access_log: plain('id actor_pubkey action subject_pubkey detail token_id token_name at updated_at'),
    known_consent_log: plain('id member_pubkey action version at updated_at'),
    names_debts: plain('id entry_id amount_c reason removed_at status repaying_pubkey repaid_c settled_how settled_by settled_at settle_ref note work_off_confirmation_id work_off_floor_before work_off_floor_set_at hardship_held_c updated_at'),
    names_debt_payments: plain('transaction_id debt_id payer_pubkey amount_c paid_at updated_at'),
    // A member's retried payment gets its first answer (engine/money-requests.ts), on a standby that took over too. Its
    // week-old ids go without tombstones, on each server (engine/money-requests.ts pruneMoneyRequests; the age rule).
    money_requests: plain('payer_pubkey request_id route fingerprint answer created_at updated_at', { agedOut: { column: 'created_at', days: 7 } }),

    // ── Members' devices and conveniences, on the generic path (design G4; PLAIN_TABLES_PAYLOAD) ──
    // A standby writes none of their rows (config/node-role.ts assertPlainTablesWritable) and sends no push
    // (state-engine.ts dispatchPushNotification). A re-key's moves and deletes of these rows are followed on the standby
    // itself (engine/key-move.ts moveMemberKeyRows), as for G3's tables; every other delete writes a tombstone
    // (db.ts deletePlainRows).
    // Every phone a member registered, as the main server holds it, so a server that takes over reaches them at once. The
    // rows are the main server's verbatim: a key registers and removes only its own (#1184), and `registered_at` is the
    // phone's stamp a leave statement is judged by (#1258). Tokens go to a standby only: this payload is served to a
    // standby's replication token, or the community's own admin password, and nothing else (routes/backup.ts), with the
    // messages and recovery copies a standby already holds. Only members' (MEMBERS_OWN). Locked (services/push-token-seal.ts):
    // a token's id and its box, never the token, which a standby opens only once a take-over brings the key.
    push_tokens: plain('public_key token_id token_box platform created_at registered_at updated_at', { rows: MEMBERS_OWN, except: {
        lang: {
            reason: "the language a phone's pushes are written in, a device property the main server alone needs (Marty's M6): "
                + 'a server that takes over writes English until each phone registers again, which it does at every start',
        },
    } }),
    // A day's leave statements applied, so a registration the phone sent before one, delivered late to a server that took
    // over, is refused there too (state-engine.ts registerPushToken). Its day-old rows go without tombstones, on each
    // server (state-engine.ts PUSH_LEAVE_PRUNE_SQL; the age rule). Only members' (MEMBERS_OWN).
    push_token_leaves: plain('public_key token_id left_at applied_at updated_at', { rows: MEMBERS_OWN, agedOut: { column: 'applied_at', days: 1 } }),
    chat_mutes: plain('conversation_id member_pubkey muted_until created_at updated_at'),
    // A member's ask that an admin invite someone (engine/invite-asks.ts): a promoted standby still has it to answer, and
    // every delete (answered, taken back, 30 days old, the member gone) goes with a tombstone, so it leaves the standby too.
    // An older importer drops an ask still waiting, which its member can see is unanswered and ask again.
    invite_asks: plain('id asker_pubkey first_name how_known asked_at updated_at'),
    // Local knowledge's waiting list (engine/knowledge-drafts.ts, DESIGN-local-knowledge-fable.md §4.1, slice K3): a member's
    // waiting suggestion, its photos (in the row, so the copy carries them) and "This helped" taps (K5) survive a take-over,
    // and every delete (answered, taken back, 30 days after, the member gone) goes with a tombstone, so it leaves the standby too.
    // An older importer drops the suggestions waiting, their photos and taps: after a take-over from its copy their members
    // see none waiting and send them again; a page already approved is a post, copied whatever the importer.
    knowledge_drafts: plain('id kind post_id member_pubkey via assistant_name title body topic place sources lang free_tags about note fix_base state answered_at answered_by reason reason_words result_post_id created_at updated_at from_forum_post_id'),
    knowledge_draft_photos: plain('draft_id order_num photo_data bytes updated_at'),
    knowledge_helped: plain('post_id member_pubkey counted at updated_at'),
    // The forum (engine/forum.ts, DESIGN-forums-fable.md §3, §16, slice F1): sections, topics, posts and their photos (in the
    // row, so the copy carries them), and who was told the forum is public. A promoted standby has the whole forum, and every
    // delete goes with a tombstone, so it leaves the standby too. The wording before an edit is aged out after 30 days on
    // each server, with no tombstone. An older importer drops the forum: after a take-over from its copy the sections are
    // made again as at the start and the topics are gone; no Bean is in it.
    // Guests in a group's chat from other communities (engine/group-guests.ts, slice G1): every row, so a promoted standby
    // has the same guests in the same states. A row is never deleted, only its state moved. An older importer drops it: after
    // a take-over from its copy, the group has no guests until a convenor invites them again.
    group_guests: plain('group_id guest_key home name state invited_by invited_at state_at updated_at'),
    // The guest's own community (engine/group-guest-home.ts, G1b): which hosts its members answered, and each one's latest roster.
    group_guest_links: plain('member host group_id state roster roster_at state_at updated_at'),
    // The order rule (slice G2): the host's counter for each group (engine/group-guests.ts issueGuestSeq), so the server that
    // takes over issues past it, never deleted; and at the guest's home, the newest counter it took per member, host and group
    // (engine/group-guest-home.ts), so a promoted standby keeps the order. That one ages out on each server, with no
    // tombstone, after MAIL_HELD_DAYS (30, engine/relay-mail.ts) and two days with no newer notice: the host keeps nothing
    // older than MAIL_HELD_DAYS and a day, so none it is newer than can still come. An older importer drops both: after a
    // take-over from its copy, the counters go on by the clock (nextGuestSeq) and the home takes the next notice as newest.
    group_guest_clock: plain('group_id seq updated_at'),
    group_guest_order: plain('member host group_id seq updated_at', { agedOut: { column: 'updated_at', days: 32 } }),
    // A section's group and a topic's poll (slice F8, engine/forum-sections.ts) go in the copy with them, so a standby reads
    // the same section as the group's only. An importer older than F8 would drop both columns, and a group's section would
    // read as every member's there: REPLICA_FORMAT moves to 16 with them, and a main server sends no copy to an older standby
    // (engine/sync.ts OLDEST_STANDBY_FORMAT, the 426 the operators' manual names).
    forum_sections: plain('id starter name about position starts listed archived_at created_at updated_at group_id'),
    forum_topics: plain('id section_id title writer_pubkey place lang reply_count last_activity_at pinned_at closed_at closed_by created_at updated_at poll_post_id never_listed'),
    // An assistant's takedown on hold (slice F2b) travels with its post, so a standby that took over keeps it hidden and on hold. An
    // older importer drops the column: there the post stays hidden, by its hide, as any hidden post.
    forum_posts: plain('id topic_id number writer_pubkey words quotes lang public_from created_at edited_at removed_at removed_by updated_at hidden_by_reports_at taken_down_at'),
    forum_post_photos: plain('post_id order_num photo_data bytes updated_at'),
    forum_post_edits: plain('post_id edited_at words title updated_at', { agedOut: { column: 'edited_at', days: 30 } }),
    forum_members: plain('member_pubkey told_public_at updated_at known_at proof_secret'),
    // What a member shows beside their name on a public forum (engine/membership-note.ts, slice F10): a standby draws the same
    // label, and "Don't show" goes with a tombstone, so it leaves the standby too. The note is never kept, so nothing of it
    // travels. An older importer drops it: after a take-over from its copy every label is gone until its member sets it again.
    forum_labels: plain('member_pubkey kind community_key lapses_at updated_at'),
    // A new member's first topic waiting for a moderator's look, and its photos (engine/forum-first-look.ts, slice F2): a
    // promoted standby still has it to answer. It is not a topic, so the standby's topics hold no row for it until OK makes
    // one; every delete (answered 30 days ago, the member gone) goes with a tombstone. An older importer drops it: after a
    // take-over from its copy a first topic waiting is gone, and its writer starts it again.
    forum_waiting: plain('id section_id writer_pubkey title words place lang state reason topic_id created_at answered_at updated_at'),
    forum_waiting_photos: plain('waiting_id order_num photo_data bytes updated_at'),
    // Who follows or muted a topic, and the last post they opened (engine/forum-notices.ts, slice F5): a promoted standby
    // tells the same followers, and keeps each unread dot. What each was last told is the bell's (push_notices, local). An
    // older importer drops who follows: after a take-over from its copy nobody is told of replies until they reply or follow
    // again, and every topic reads as read.
    forum_follows: plain('topic_id member_pubkey state last_read created_at updated_at'),
    // What a topic links (slice F8: a community Decision; F9 the other kinds): a promoted standby shows the same chips; a removal
    // goes with its tombstone. Format 16 with the section's group above, so no older importer is sent it.
    forum_links: plain('topic_id kind target_id created_at updated_at post_id'),
    // What each keeper has read of their enterprise's thread (engine/enterprise-thread.ts).
    thread_read_cursors: plain('conversation_id member_pubkey last_read_at created_at updated_at'),
    // A group chat's keys (engine/group-keys.ts): each epoch's signed record and one wrap per member, none of which the
    // node can open, so a server that takes over serves members the keys their phones made. A re-key's delete of the old
    // key's wraps is followed on the standby itself (engine/key-move.ts), as push_tokens' is.
    group_key_epochs: plain('group_id epoch created_by reason subject_pubkey created_at key_commit members_digest wraps_digest sig stored_at stale_since updated_at'),
    group_key_wraps: plain('group_id epoch recipient_pubkey wrapper_pubkey eph_pub nonce wrapped sig created_at updated_at rejected_at'),
    // Every event reminder the main server sent, so one is never sent twice (engine/event-reminders.ts).
    event_reminders_sent: plain('post_id member_pubkey offset_min occurrence_at sent_at updated_at'),
    // The activity list, ids included: a server that takes over numbers its next line after the last one it copied. Its
    // lines a month old go without tombstones, on each server (db/activity-feed-db.ts pruneOldActivity; the age rule).
    activity_feed: plain('id event_type actor_pubkey target_pubkey metadata created_at updated_at', { agedOut: { column: 'created_at', days: 30 } }),
    // The pricing guide as the main server priced and edited it; a standby seeds none of its own (db.ts).
    pricing_guide_items: plain('id category emoji name description price_beans unit is_pinned confidence_count trend seasonality_hint thumbnail_url updated_at'),
    // Only members' reports (MEMBERS_REPORTS).
    pricing_reports: plain('id item_id reporter_pubkey report_type comment status created_at updated_at', { rows: MEMBERS_REPORTS }),
    // Each tool's private copy of its owner's document (engine/tool-state.ts), so a second phone, or the same one after a
    // take-over, gets it back. Only a member or an enterprise's keeper writes a row, for themselves or the enterprise.
    member_tool_state: plain('public_key tool body updated_at'),
    // A shop (engine/shops.ts): a front window on a member's or an enterprise's account, its words, and its pause with the
    // Offers the pause took down. Its listings name it in their own rows (posts.shop_id); a close is a tombstone by its id.
    shops: plain('id owner_pubkey name category blurb how_to_deal opened_at paused_at back_on paused_posts updated_at photo_ref'),
    // A shop's banner, out of its row (schema.sql shop_photos), verbatim: its one writer (engine/shops.ts setShopPhoto)
    // writes the shop's photo_ref with it, so both travel in the same delta; taking it down, and a close, is a tombstone by
    // the shop's id.
    shop_photos: plain('shop_id photo updated_at'),
    // A direct conversation waiting as a message request, and what became of it (engine/dm-requests.ts), so a standby
    // that takes over holds back the same lines and lists the same requests. Only a real conversation's: one kept for a
    // blocked opener alone is never in a copy (withheld_conversations), and its row starts travelling when it becomes real.
    dm_requests: plain('conversation_id from_pubkey to_pubkey state requested_at decided_at accepted_by state_before reached_out_at reach_out_withdrawn_at updated_at', { rows: REAL_CONVERSATIONS }),
    // A limit on sending message requests (engine/request-limits.ts), so a standby that takes over refuses and clears the same.
    request_limits: plain('id sender_pubkey made_at until how lifted_at updated_at'),
    // A chat photo, DM or group alike (engine/messaging.ts, engine/group-thread.ts): ciphertext the node can't open, its
    // nonce and mime, verbatim, so a server that takes over serves the photos its lines name to who may read them
    // (routes/marketplace.ts, by the copied conversations, participants and group rosters). Its object goes by reference,
    // as a listing photo's does: the row names it by `sha256` and `bytes`, and the standby fetches only the objects its store
    // lacks (services/backup-puller.ts fetchPhotoObjects, routes/backup.ts sync-object), under the same key
    // (storage/image-store.ts attachmentKey). Every delete (the line deleted or removed, its author's account, a
    // conversation, a withdrawn request) writes a tombstone, and the standby deletes the row and its object.
    message_attachments: plain('message_id data nonce mime created_at storage_key sha256 bytes updated_at'),

    // ── Local by design ──
    sync_cursors: { kind: 'local', reason: "this server's own pull cursors" },
    sync_audit_log: { kind: 'local', reason: "this server's own record of what it imported" },
    system_logs: { kind: 'local', reason: "this server's logs" },
    system_metrics: { kind: 'local', reason: "this server's metrics" },
    cohort_allowance_members: { kind: 'local', reason: "this server's metrics: who its last cohort check found" },
    signature_audiences: { kind: 'local', reason: 'counts of which addresses signatures named, shown and never deciding' },
    onboarding_funnel: { kind: 'local', reason: "this server's funnel counters" },
    web_visit_days: { kind: 'local', reason: 'the page loads this server served, a day at a time: a standby counts its own' },
    pulse_thumbnail_backoff: { kind: 'local', reason: "this server's thumbnail fetch backoff" },
    owner_words_checks: { kind: 'local', reason: 'shown, never deciding' },
    owner_lock_opens: { kind: 'local', reason: 'shown, never deciding' },
    rekey_audit_log: { kind: 'local', reason: "this server's audit trail of re-keys it performed" },
    bring_back_log: { kind: 'local', reason: "this server's audit trail of the bring-backs it released" },
    writes_by_address: { kind: 'local', reason: "where this server's writes a day cap by address bounds came from, a day's, as keyed hashes: its own limiter" },
    money_acts: { kind: 'local', reason: "this server's own count of each account's money acts in the day (engine/money-limits.ts), a day's: a promoted server starts its day afresh" },
    agent_made: { kind: 'local', reason: "the groups, enterprises, shops and Pulse links this server's AI assistants made, by grant (agent/owner-seeds.ts): the grants are this server's own, as agent_suggestions are" },
    keeper_own_posts: { kind: 'local', reason: "which of the day's enterprise posts this server counted against their keeper's own (engine/writer-bounds.ts), a day's: a promoted server starts its day afresh" },
    recovery_collections: { kind: 'local', reason: 'a 72-hour recovery session; the member starts again' },
    web_push_subscriptions: { kind: 'local', reason: "the browsers that asked this server to say when their request to join is answered (engine/web-push-subscriptions.ts), sealed with its key: after a take-over the waiting page's own check and the 30-day invite still carry the yes" },
    push_notices: { kind: 'local', reason: "the details of the pushes this server sent, for a week (engine/push-notices.ts): a standby sends none, and after a take-over a tap on an older notice opens its kind's tab" },
    posts_fts: { kind: 'local', reason: 'the search index, rebuilt from posts by its triggers on each server' },
    forum_search: { kind: 'local', reason: "the forum's search index (engine/forum-search.ts), kept from forum_posts and forum_topics by their triggers on each server, a standby's import included" },
    peek_tickets: { kind: 'local', reason: "the links members shared outside, each opening one post for seven days (engine/peek-tickets.ts): a promoted server starts with none, so each reads as stopped, never as open, and its member shares again" },
    photo_url_heals: { kind: 'local', reason: "where each phone's heal of its listing-photo URLs is on this server, for this server's own URL shape (engine/photo-keys.ts)" },
    photo_budget_log: { kind: 'local', reason: "this server's own sliding-window photo upload byte log (engine/photo-upload-budget.ts), pruned > 48h; a promoted server starts its day afresh" },
    message_old_conversation_ids: { kind: 'local', reason: "the old conversation ids chat lines name, kept from messages' metadata by its triggers on each server" },
    // A direct line to someone who had blocked its sender, and a conversation such a sender opened, kept for the sender
    // alone (engine/withheld-lines.ts). Never in a copy: no standby can then deliver one to the person who blocked them.
    withheld_lines: { kind: 'local', reason: 'lines kept for their sender alone, because the person they were sent to had blocked them: never in a copy, so no standby can deliver one (engine/withheld-lines.ts)' },
    withheld_conversations: { kind: 'local', reason: 'conversations kept for their opener alone, because the other had blocked them: never in a copy (engine/withheld-lines.ts)' },
    withheld_overlays: { kind: 'local', reason: "a blocked member's reaction or edit on a line, kept for them alone and laid over their own reads: never in a copy (engine/withheld-lines.ts)" },
    // A burst action's undo (engine/burst-cleanup.ts). The posts it hid travel hidden (posts.hidden_by_reports_at), so a
    // server that takes over keeps them hidden, and its moderators restore them one at a time.
    burst_actions: { kind: 'local', reason: "this server's record of the moderators' burst actions, for their undo, 30 days: the posts a hide hid travel hidden in posts, and after a take-over are restored one at a time (engine/burst-cleanup.ts)" },
    burst_action_posts: { kind: 'local', reason: "the posts each burst hide hid, for its undo on this server (engine/burst-cleanup.ts)" },
    burst_action_forum_posts: { kind: 'local', reason: "the forum posts each burst hide hid, for its undo on this server (engine/burst-cleanup.ts)" },
    // What an owner's assistant took down (engine/agent-takedowns.ts). As a burst's record: the posts travel hidden in posts, so
    // after a take-over they stay hidden. A person removes one from the posts screen or a report on it; bringing one back takes an
    // assistant's suggestion to restore it, approved: no screen does that by itself.
    agent_takedowns: { kind: 'local', reason: "this server's record of what its owners' AI assistants took down, for Put back and the 7-day sweep: the posts travel hidden in posts, and after a take-over a person restores them (engine/agent-takedowns.ts)" },
    agent_takedown_posts: { kind: 'local', reason: "the posts each assistant's takedown hid, for Put back and the sweep on this server (engine/agent-takedowns.ts)" },
    agent_forum_takedowns: { kind: 'local', reason: "this server's record of the forum posts its owners' and admins' AI assistants took down, for Put back and the 7-day sweep: the hold travels in forum_posts.taken_down_at (engine/forum-takedowns.ts)" },
    // The note on Beans sent to someone who had blocked its sender, kept for the sender alone; the ledger row, which is
    // copied, stores none (engine/withheld-notes.ts).
    withheld_notes: { kind: 'local', reason: 'the note on Beans sent to someone who had blocked its sender, kept for the sender alone: never in a copy, so no standby can show it to them (engine/withheld-notes.ts)' },
    // The mailbox between communities (engine/relay-mail.ts, engine/relay-outbox.ts; DESIGN-cross-chat-voice-fable.md §7): mail
    // waiting for a member here, the ids already seen, each member's devices and what each has, and what members here sent out. This server's own, never copied, and
    // emptied in every snapshot and backup file (services/address-retention.ts): a promoted standby starts with none, and
    // the sender sees "Not delivered" and sends again.
    relay_mail: { kind: 'local', reason: "sealed items another community's server brought for a member here, held only until their device has them (engine/relay-mail.ts): never in a copy, so no standby or backup holds mail" },
    relay_mail_seen: { kind: 'local', reason: "the ids of the items other servers brought here, 7 days, against replays and for the caps (engine/relay-mail.ts): this server's own" },
    relay_mail_refused: { kind: 'local', reason: "the refusal a guest's group item was given here, kept as long as its id is spent, so a replay hears the same (engine/relay-mail.ts): this server's own" },
    relay_mail_answered: { kind: 'local', reason: "the counter a guest's yes, no or leave was stamped with here, kept as long as its id is spent, so a replay hears the same (engine/relay-mail.ts): this server's own" },
    relay_mail_devices: { kind: 'local', reason: "each device that fetches a member's mail and when it last asked, so an item waits until every one has it (engine/relay-mail.ts, X2b): this server's own, never in a copy" },
    relay_mail_got: { kind: 'local', reason: "which of a member's devices has confirmed which item waiting here (engine/relay-mail.ts, X2b): goes with the item, never in a copy" },
    group_guest_outbox: { kind: 'local', reason: "what this server, hosting a group, has still to send its guests' homes, one signed request a home (engine/group-guests.ts): this server's own; the lines stay in the group's chat" },
    group_guest_told: { kind: 'local', reason: "the last order counter this server itself issued for each group it hosts (engine/group-guests.ts retellGuestHomes): its own record, so a copied counter past it says another server told the guests' homes things, and this one tells them again" },
    group_guest_mail: { kind: 'local', reason: "what a group's host at another community brought for a member here, held only until their devices have it (engine/group-guest-home.ts, G1b): never in a copy, as the mailbox's mail" },
    group_guest_mail_got: { kind: 'local', reason: "which of a member's devices has confirmed which group notice waiting here (engine/group-guest-home.ts, G1b): goes with the notice, never in a copy" },
    group_guest_sent: { kind: 'local', reason: "what members here sent to groups at other communities and what became of it, the item only while it waits (engine/group-guest-home.ts, G1b): never in a copy, as relay_outbox" },
    relay_outbox: { kind: 'local', reason: "what members here sent to other communities and what became of it, with the sealed item only while it waits to be taken (engine/relay-outbox.ts): never in a copy" },
};

/**
 * A plain table as the generic path reads it: its name, its watermark, the columns it never carries, when not every row
 * travels the condition on the ones that do (its RowRule's `where`), and its age rule, if it has one.
 */
export interface PlainTable {
    table: string;
    watermark: string;
    except: string[];
    where?: string;
    agedOut?: AgedOut;
}

/** Every plain table (PLAIN_TABLES_PAYLOAD), in the manifest's order: what the export sends and the import writes. */
export const PLAIN_TABLES: readonly PlainTable[] = Object.entries(TABLES).flatMap(([table, e]) =>
    ((e.kind === 'replicated' || e.kind === 'replicated-except') && e.plain
        ? [{
            table, watermark: e.watermark, except: e.kind === 'replicated-except' ? Object.keys(e.except) : [],
            ...(e.rows ? { where: e.rows.where } : {}), ...(e.agedOut ? { agedOut: e.agedOut } : {}),
        }]
        : []));

/** The condition on the rows of `table` that travel (its RowRule), or null when every row does or it is no copied table. */
export function travellingRows(table: string): string | null {
    const e = TABLES[table];
    return e && (e.kind === 'replicated' || e.kind === 'replicated-except') && e.rows ? e.rows.where : null;
}

/**
 * The two triggers that stamp a plain table's watermark on every write (db.ts stampPlainTables makes them), which a
 * standby's import sets aside while it writes its main server's rows (engine/sync.ts IMPORT_KEEPS_STAMPS).
 */
export function plainTableTriggers({ table, watermark }: PlainTable): { insert: string; touch: string } {
    return { insert: `${table}_set_${watermark}_on_insert`, touch: `${table}_touch_${watermark}` };
}

/**
 * Rows a server writes again at every boot of its own, stamped with its own clock: system-managed rows whose canonical
 * values always win (engine/pulse-seed.ts seedPulseCurated). Two servers stamp them at their own boots, so the stamp is
 * never compared; everything else in the row is.
 */
export const BOOT_STAMPED: { table: string; column: string; where: string; reason: string }[] = [
    { table: 'creator_channels', column: 'updated_at', where: "id = 'chan_beanpool_learn'", reason: "the BeanPool learn channel, re-seeded at every boot" },
    { table: 'pulse_items', column: 'updated_at', where: 'curated = 1', reason: 'the curated learn items, re-seeded at every boot' },
    {
        table: 'accounts', column: 'last_updated_at', where: "public_key = 'COMMONS_POOL'",
        reason: "the Commons row, which every server writes again from the pot it holds, at each boot's ledger audit and every five minutes (engine/audit.ts persistCommonsBalance)",
    },
];

/** SQLite's own tables and a virtual table's shadow tables belong to no decision here. */
export function isInternalTable(name: string, type: string): boolean {
    return name.startsWith('sqlite_') || type === 'shadow';
}

/**
 * members columns the touch trigger (`members_touch_updated_at`, schema.sql) does not list, and why. Every other
 * column moves `updated_at` when it changes, so a delta carries the change.
 */
export const MEMBERS_NOT_TOUCHING: Record<string, ColumnException> = {
    updated_at: { reason: 'the stamp itself' },
    last_active_at: { reason: 'travels only with another change of the row, by design' },
    callsign_fold: { reason: "made from callsign on each server (the engine's installNameFold), so a change of callsign, which the trigger lists, carries it" },
    board_standing_changed_at: { reason: 'every change of standing moves updated_at in the same statement (paused and status are in the trigger; setHolidayMode stamps both), so a delta carries it; listed, the trigger would restamp a copied row' },
};

// ── Community settings (design §2 G5) ──────────────────────────────────────────────────────

export type SettingEntry =
    /** In every sync payload, signed (engine/sync.ts exportSyncState). */
    | { kind: 'payload'; reason: string; differsByDesign?: string }
    /** In the take-over bundle (services/takeover-envelope.ts). */
    | { kind: 'takeover-bundle'; reason: string; differsByDesign?: string }
    /**
     * The community's own: in every sync payload's signed `communitySettings` record (config/community-settings.ts). A
     * standby keeps the record and applies none of it; a take-over, or a hand promotion, installs it.
     */
    | { kind: 'community-settings'; reason: string }
    /** The community's, and lost on a take-over today. */
    | { kind: 'community'; reason: string; gap: GapId }
    /** This server's own, and stays with it. */
    | { kind: 'per-server'; reason: string };

/** Every field of local-config.json (config/local-config.ts LocalConfig). */
export const LOCAL_CONFIG_FIELDS: Record<string, SettingEntry> = {
    callsign: { kind: 'community-settings', reason: "the community's short name, in every app and the directory" },
    communityName: { kind: 'community-settings', reason: "the community's name" },
    location: { kind: 'community-settings', reason: "the community's place" },
    contactEmail: { kind: 'community-settings', reason: "the community's contact, sent to the directory" },
    contactPhone: { kind: 'community-settings', reason: "the community's contact, sent to the directory" },
    currencyType: { kind: 'community-settings', reason: "the currency's display" },
    currencyValue: { kind: 'community-settings', reason: "the currency's display" },
    thresholds: { kind: 'community-settings', reason: 'the health flags' },
    gateway: {
        kind: 'community-settings',
        reason: "the web app's other origins, whether it is served and the request limit; not the admin IP allowlist in it, which "
            + "names addresses on one server's own network, stays with each server and is never in the record",
    },
    recoveryCode: { kind: 'takeover-bundle', reason: "the public record of the community's recovery code" },
    identityEpoch: { kind: 'takeover-bundle', reason: 'how many take-overs this identity has been through', differsByDesign: 'a take-over writes the bundle\'s epoch + 1' },
    isLocked: { kind: 'per-server', reason: "whether this server's admin password has been set" },
    joinedAt: { kind: 'per-server', reason: "when this server's admin password was set" },
    claim: { kind: 'per-server', reason: "this server's one-time claim code (its scrypt hash, id, who used it); never copied" },
    addressRequest: { kind: 'per-server', reason: "a name this server was asked to claim at install (beanpool claim); a standby never claims one; never copied" },
    endedAddressRequest: { kind: 'per-server', reason: "the last install name request this server ended, so a late registrar answer never revives it (#1579); per-server like addressRequest; never copied" },
    addressNoticeDue: { kind: 'per-server', reason: "a new name this server claimed and must still tell its members of, once it is live (services/address-notice.ts); a standby tells nobody; never copied" },
    turnedAwayNames: { kind: 'per-server', reason: "the latest names this server turned away (ended install requests, replaced or timed-out Settings claims, names taken offline), so a late registrar answer never revives one (#1579 review); per-server like addressRequest; never copied" },
    registrarNotices: { kind: 'per-server', reason: "the notices the address service sent this server (services/registrar-notices.ts); a standby takes none and sends no seen, so its main server's never overwrite its own; each holds a live one-use reply link, so never copied, never in a backup file or the stager's copy" },
    registrarNoticeSeen: { kind: 'per-server', reason: "the highest notice id this server has had, sent back on its own /status as seen; per-server like registrarNotices; never copied" },
    backupPrimaryUrl: { kind: 'per-server', reason: "a standby's main server" },
    replicationTokenHash: { kind: 'per-server', reason: "the token this server's standbys pull with; never in the bundle" },
    replicationTokenSalt: { kind: 'per-server', reason: "the token this server's standbys pull with" },
    replicationTokenCreatedAt: { kind: 'per-server', reason: "the token this server's standbys pull with" },
    aiAssistantsAllowed: { kind: 'per-server', reason: "the owner switch for this server's AI assistant endpoint (/mcp), beside its agent tokens" },
    agentOAuthGrants: { kind: 'per-server', reason: "AI assistants connected to this server through OAuth (refresh-token hashes); a standby's copy holds none" },
    agentPostsPerDay: { kind: 'per-server', reason: "the owners' \"Owner and admin limit\": posts one of this server's assistants may make a day, beside its grants, and owners' and admins' own content limits; never copied" },
    automationTokens: { kind: 'per-server', reason: "owners' automation tokens (hashes) for this server; never in a backup file, the stager's copy or the bundle" },
    backupReplicationToken: { kind: 'per-server', reason: "a standby's token for its main server" },
    backupPullSeconds: { kind: 'per-server', reason: "a standby's pull interval" },
    backupReconcileMinutes: { kind: 'per-server', reason: "a standby's whole-copy interval" },
    recoveryCodeLastId: { kind: 'per-server', reason: 'the last recovery code number this server made' },
    nodeRole: { kind: 'per-server', reason: "this server's role" },
    promotionAuditPending: { kind: 'per-server', reason: "this server's take-over audit" },
    lastPromotionAudit: { kind: 'per-server', reason: "this server's take-over audit" },
    recoveryCodeUsed: { kind: 'per-server', reason: 'the notice that a take-over spent the code, on the server it ran on' },
    identityEpochSince: { kind: 'per-server', reason: 'when this server took the identity' },
    identityReplaced: { kind: 'per-server', reason: 'this server noticed another took its identity' },
    lightsOut: { kind: 'per-server', reason: "the owner's lights-out switch for the hall (services/lights-out.ts): never in a backup file, the stager's copy or the bundle, so a hall laptop's \"on\" never wakes on the rented server" },
    restoredCopy: { kind: 'per-server', reason: 'the last backup restored onto this server, which lights-out reads (recordAsOf, the epoch raise); never copied' },
};

/**
 * node_config rows, by key (exact) or by prefix (`*` at the end). The `node_config` row itself is a JSON object whose
 * fields are classified in NODE_CONFIG_BLOB_FIELDS.
 */
export const NODE_CONFIG_KEYS: Record<string, SettingEntry> = {
    node_config: { kind: 'per-server', reason: 'a JSON object; each field is classified in NODE_CONFIG_BLOB_FIELDS' },
    nodeProfile: { kind: 'payload', reason: 'the node profile record (payload.nodeProfile)' },
    'nodeProfile.*': { kind: 'payload', reason: "the operator's switch overrides (payload.nodeProfile)" },
    'forum.startersMade': {
        kind: 'per-server',
        reason: "when this server made the forum's starter sections (engine/forum.ts): a promoted standby finds its main server's sections in its copy, makes none, and writes its own",
    },
    // The key itself is a file (data/open-join.key, services/open-join-key.ts), in the take-over bundle only.
    openJoinKeyId: { kind: 'payload', reason: "which key the open door's hashes are made with, a hash of it, never the key (payload.openJoinKeyId)" },
    openJoinSalt: {
        kind: 'per-server',
        reason: "the door's key as an older version kept it: this version moves it to data/open-join.key at boot (services/open-join-key.ts), writes it never, and no copy carries it",
    },
    migration_mark_visitors_v1: {
        kind: 'payload', reason: "whether visitors' rows are marked (payload.visitorsMarked)",
        differsByDesign: "a standby records 'copied': the marks in its copy are its main server's (db.ts noteVisitorsMarkedByMainServer)",
    },
    recovery_seal_main_epoch: { kind: 'payload', reason: "the recovery seal's epoch (payload.sealEpoch)" },
    ledger_audit_baseline: { kind: 'community-settings', reason: "the accepted ledger audit baseline, which the promotion audit holds the ledger to; in the record only where the main server has one" },
    ledger_audit_rebaseline_note: { kind: 'community-settings', reason: 'why the baseline was accepted' },
    pricing_data_source: { kind: 'community-settings', reason: "the pricing guide's source" },
    pricing_show_seasonality: { kind: 'community-settings', reason: "the pricing guide's seasonality display" },
    autosnapshot_config: { kind: 'community-settings', reason: 'the snapshot schedule' },
    door: { kind: 'community-settings', reason: 'who may invite: any member, or only admins (config/door.ts)' },
    names_two_admins: { kind: 'community-settings', reason: 'whether a confirmation against the names list needs a second admin (engine/names-list.ts)' },
    confirmation: { kind: 'community-settings', reason: 'the confirmation dial: whether a confirmed member holds the known floor (config/known-floor.ts)' },
    known_floor: { kind: 'community-settings', reason: "the community's known floor in Beans (config/known-floor.ts)" },
    credit_cap: { kind: 'community-settings', reason: "the community's credit cap in Beans (config/known-floor.ts)" },
    voucher_budget: { kind: 'community-settings', reason: "what a voucher's appointment is prefilled with, 100 to 2,000 Beans (engine/vouchers.ts)" },
    member_gift: { kind: 'community-settings', reason: "the most of their credit line a member may give at once, 0 (off) to 100 (engine/vouchers.ts)" },
    health_debt_line_pct: { kind: 'community-settings', reason: "the Community health panel's debt line, a % of the credit line (engine/community-health.ts)" },
    health_quiet_days: { kind: 'community-settings', reason: "the Community health panel's days in debit without a sale (engine/community-health.ts)" },
    balance_rule_from: { kind: 'community-settings', reason: "when the rule on what the admins can see starts here, written once (config/balance-rule.ts)" },
    startCommunityUrl: { kind: 'community-settings', reason: "where the Local community sheet's Start a community leads (config/start-community.ts)" },
    directory_promise: { kind: 'community-settings', reason: "the listing promise's two ticked lines and the closing day (engine/directory-promise.ts)" },
    recovery_copies: { kind: 'community-settings', reason: "where members' copies go: BeanPool's key vault, this server, or nowhere (config/recovery-copies.ts)" },
    removal_decider: { kind: 'community-settings', reason: 'who decides a removal: a jury from 100 members, everyone, or a jury (config/removal-decider.ts)' },
    contact_copies: { kind: 'community-settings', reason: "whether members' locked contact lists are kept here: the owners' switch, off stored as `off` (config/contact-copies.ts)" },
    community_welcome: { kind: 'community-settings', reason: "the owners' welcome for new members: plain text members read on Home, never public (config/community-welcome.ts)" },
    gift_reminder: { kind: 'community-settings', reason: "when an owner last reminded members whose credit waits on a first Offer, which owner, how many: at most once in 30 days, so a take-over keeps it (engine/gift-reminder.ts)" },
    block_notices: { kind: 'community-settings', reason: "whom the owners and admins were told several members have blocked, and when: once each in 30 days, so a take-over keeps it; never who blocked them (engine/blocked-by-count.ts)" },
    core_settings_lock: { kind: 'community-settings', reason: "the core settings confirmed and locked by an owner, when and by whom (config/core-settings.ts)" },
    commons_projects: {
        kind: 'community', gap: 'G3',
        reason: 'pending Commons proposals kept as one JSON value; still written (POST /api/commons/projects, state-engine.ts createProject), '
            + 'so in-flight governance, not a setting',
    },
    avatarKeySecret: { kind: 'per-server', reason: "the key behind members' avatar URLs, made at boot (engine/avatar-keys.ts)" },
    avatarKeysShape: { kind: 'per-server', reason: "what this server's face URLs look like (keyed by its own secret, or not), recorded at boot (engine/avatar-keys.ts)" },
    avatarKeysSince: { kind: 'per-server', reason: "when this server's face URLs last changed shape; a phone's members delta from before it is answered whole (engine/avatar-keys.ts)" },
    photoKeySecret: { kind: 'per-server', reason: "the key behind listings' photo URLs, made at boot (engine/photo-keys.ts)" },
    photoKeysShape: { kind: 'per-server', reason: "what this server's listing-photo URLs look like (keyed by its own secret, or not), recorded at boot (engine/photo-keys.ts)" },
    photoKeysSince: { kind: 'per-server', reason: "when this server's listing-photo URLs last changed shape; a phone's sync from before it is answered whole (engine/photo-keys.ts)" },
    appAddressStaffSeen: { kind: 'per-server', reason: 'which app addresses staff have seen signatures name' },
    registrarNameWatch: { kind: 'per-server', reason: "the name watch's evidence; each main server gathers its own (services/registrar-name-watch.ts)" },
    addressChecks: { kind: 'per-server', reason: "what answered at each of this server's addresses when it last looked; each main server looks for itself (services/address-check.ts)" },
    directoryMirror: { kind: 'per-server', reason: "this server's directory mirror status" },
    knockAnswersNoneSince: { kind: 'per-server', reason: "when this server's measure of how it answers requests to join began saying 'none' (engine/knocks.ts knockAnswersForDirectory); a standby that takes over starts its own count, which only delays the directory's demotion" },
    friendsAddedYouSince: { kind: 'per-server', reason: "when this server began telling members who added them; an add from before it is never news (engine/friends-added-you.ts)" },
    juryHolds: { kind: 'per-server', reason: "when this server's tick found formal Decisions off while a removal jury sat, which a juror's 48 and 72 hours leave out (engine/removal-jury.ts JURY_HOLDS_KEY); a standby that takes over starts with none, so a time off before it counts toward a seat there" },
    // These two and standby_health hold internet addresses: 7 days at most, and none in any copy of the database
    // (services/address-retention.ts).
    takeover_envelope_holders: { kind: 'per-server', reason: 'which standbys hold this server\'s take-over envelope' },
    replication_access: { kind: 'per-server', reason: "this server's replication access log" },
    replicated_member_blocks_v1: { kind: 'per-server', reason: "a standby's own marker" },
    replica_format: { kind: 'per-server', reason: "the importer format a standby's copy was made with (engine/sync.ts REPLICA_FORMAT)" },
    replica_main_ledger: { kind: 'per-server', reason: "a standby's record of its main server's ledger at its last copy, which a take-over's audit holds it to" },
    replica_ledger_mismatch: { kind: 'per-server', reason: "a standby's last whole copy whose ledger wasn't its main server's (services/backup-puller.ts)" },
    replica_community_settings: { kind: 'per-server', reason: "a standby's kept copy of its main server's community settings, until a take-over or a hand promotion installs it (config/community-settings.ts)" },
    standby_copy_record: { kind: 'per-server', reason: "a standby's record of how its copies went, which it reports to its main server, and of its last force-resync for a copy that didn't match (services/standby-copy-record.ts)" },
    standby_swapped_copy: { kind: 'per-server', reason: "the whole copy a standby's database was swapped in from, read once at the start on it (services/stager.ts, services/backup-puller.ts)" },
    standby_health: { kind: 'per-server', reason: "a main server's watch on its own standbys, for its owners (services/standby-health.ts)" },
    agent_suggestions: { kind: 'per-server', reason: "this server's AI assistants' waiting suggestions, whose grants are this server's own too (agent/suggestions.ts)" },
    replicated_invalidated_keys_v1: { kind: 'per-server', reason: "a standby's own marker" },
    recovery_seal_cleared: { kind: 'per-server', reason: "this server's record of clearing its database after sealing" },
    recovery_seal_reopened: { kind: 'per-server', reason: "this server's record of reopening its seal" },
    image_store_evacuation_vacuumed_v1: { kind: 'per-server', reason: 'a one-shot marker of this server' },
    backing_drift_said: { kind: 'per-server', reason: "the enterprise counts this server's boot last said in its log, so it says them once per change (state-engine.ts reportBackingFigureDriftAtBoot)" },
    'doorNumbers.*': { kind: 'per-server', reason: "the open door's numbers, this server's own and never copied (engine/door-signal.ts)" },
    'migration_*': { kind: 'per-server', reason: "one-shot boot markers of this server's own database" },
    schema_release: { kind: 'per-server', reason: "the release whose schema steps last ran on this server's own file, its half of the stamp (db/schema-gate.ts); each server stamps its own" },
};

/** Fields of the `node_config` row's JSON object (state-engine.ts NodeConfig). */
export const NODE_CONFIG_BLOB_FIELDS: Record<string, SettingEntry> = {
    serviceRadius: { kind: 'community-settings', reason: "the community's service area: the map, the Market, the directory" },
    areaName: { kind: 'community-settings', reason: "the town or area a stranger's card names while the place is shared" },
    publishLocation: { kind: 'community-settings', reason: 'a directory switch; unset reads as publish' },
    publishMembers: { kind: 'community-settings', reason: 'a directory switch; unset reads as publish' },
    publishContactEmail: { kind: 'community-settings', reason: 'a directory switch; unset reads as not published (only an owner turns it on)' },
    publishContactPhone: { kind: 'community-settings', reason: 'a directory switch; unset reads as not published (only an owner turns it on)' },
    publishHealth: { kind: 'community-settings', reason: 'a directory switch; unset reads as publish' },
    publishListingsFromHere: { kind: 'community-settings', reason: "a directory switch: the community's name beside members' listings on the global community; unset reads as on" },
    directoryPushIntervalHours: { kind: 'community-settings', reason: 'how often the directory is told' },
    lastDirectoryPush: { kind: 'per-server', reason: 'when this server last told the directory' },
    publicAddress: { kind: 'takeover-bundle', reason: 'the web address, with its tunnel token' },
    ownerAddresses: { kind: 'takeover-bundle', reason: 'app addresses an owner confirmed' },
    registrarNames: { kind: 'takeover-bundle', reason: 'every registrar name this key held' },
    mainAddress: {
        kind: 'takeover-bundle',
        reason: "the owner's main address (Make main): the community's choice, which a promoted standby keeps while the address still "
            + 'leads to it (chosenMainAddress takes it only from its own list with a route); carried in the take-over envelope '
            + '(several-addresses S2, DESIGN-several-addresses-fable.md §6)',
    },
    addressList: {
        kind: 'takeover-bundle',
        reason: 'the address list this server last signed, content and number (services/address-list.ts), carried in the take-over '
            + 'envelope so a promoted server numbers its first list after it',
        differsByDesign: "a take-over raises the list's epoch: the promoted server's first list is signed at the bundle's epoch + 1",
    },
    addressSpares: {
        kind: 'takeover-bundle',
        reason: "the owner's spares (Settings → Addresses → Spares, engine/own-addresses.ts addressSpares): standbys' addresses published in "
            + 'the signed list apart from its addresses; carried in the take-over envelope (several-addresses S8, DESIGN-several-addresses-fable.md §6)',
        differsByDesign: "a take-over moves the promoted standby's own spare from the spares to its confirmed addresses (services/takeover.ts "
            + 'public-address step), so phones that find nothing listed answering prove it there',
    },
    addressListFloorOwed: {
        kind: 'per-server',
        reason: "the mark a restore onto a new machine leaves when this server's own clock was behind the list's number (services/address-list.ts "
            + 'renumberAddressListAfterSwap): about this machine\'s clock alone; a promoted standby needs none, as it signs its first list at a higher '
            + 'take-over count, which outranks any number before it whatever its clock says',
    },
};

/** The entry for a node_config key, exact match first, then the longest prefix. */
export function nodeConfigKeyEntry(key: string): SettingEntry | undefined {
    // Own keys only: a staged copy's node_config key "constructor" is unclassified, not Object.prototype's function. Inline,
    // as this module imports nothing (core's own() is the same check).
    if (Object.prototype.hasOwnProperty.call(NODE_CONFIG_KEYS, key)) return NODE_CONFIG_KEYS[key];
    let best: { len: number; entry: SettingEntry } | undefined;
    for (const [k, entry] of Object.entries(NODE_CONFIG_KEYS)) {
        if (!k.endsWith('*')) continue;
        const prefix = k.slice(0, -1);
        if (key.startsWith(prefix) && (!best || prefix.length > best.len)) best = { len: prefix.length, entry };
    }
    return best?.entry;
}

/** Whether a setting is one a promoted standby must hold as its main server did (compared by the twin suite). */
export function settingMustMatch(entry: SettingEntry): boolean {
    if (entry.kind === 'community' || entry.kind === 'community-settings') return true;
    return (entry.kind === 'payload' || entry.kind === 'takeover-bundle') && !entry.differsByDesign;
}

/**
 * The columns of `table` the twin suite compares, given its columns as they are: every column a replicated table
 * copies, every one the design says should be copied (a `gap`), and the rows the take-over bundle brings. Columns
 * local by design are left out. Null for a table the twin suite doesn't compare as rows (local by design, or
 * classified key by key).
 */
export function comparedColumns(table: string, columns: string[]): string[] | null {
    const entry = TABLES[table];
    if (!entry) return null;
    if (entry.kind === 'takeover-bundle') return entry.bySetting ? null : columns;
    if (entry.kind === 'local' && !entry.gap) return null;
    const except = 'except' in entry ? entry.except ?? {} : {};
    return columns.filter((c) => !except[c] || !!except[c].gap);
}
