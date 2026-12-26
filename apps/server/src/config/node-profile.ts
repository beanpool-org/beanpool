/**
 * The node profile: what kind of node this is, `local` (a community with a shared ledger, every node today) or
 * `global` (the lobby at global.beanpool.org: open sign-up, no Beans, everything searched by place).
 *
 * One codebase and one image for every node. The global node differs ONLY by configuration, so every behaviour it
 * changes is a switch below with a tested default per profile, and a stranger running their own open node can tune
 * each one without a fork.
 *
 * ## Where the profile comes from
 *
 * - `NODE_PROFILE` (env) is what a server RUNS as, read every time it is asked. Unset, empty or anything
 *   unrecognised is `local`; an unrecognised value says so once in the log. Case and surrounding spaces are forgiven
 *   (`GLOBAL`, ` global `), because the intent is unambiguous; anything else (`glob`, `global-node`, `open`) is not a
 *   profile, and guessing would open a node's door by accident.
 * - `node_config.nodeProfile` is the database's RECORD of the profile it runs as. A main server writes it at every
 *   boot. It is never read as the profile, but a main server whose record says `global` REFUSES TO START while
 *   `NODE_PROFILE` says anything else (`NodeProfileMismatchError`): run as local, a global node would switch Beans
 *   on for strangers who joined an open door. To convert one on purpose, start it once with
 *   `NODE_PROFILE_ALLOW_CHANGE_FROM=global`. A record of `local` under `NODE_PROFILE=global` starts, and says so:
 *   that direction switches money off, and the ledger lock below keeps it on wherever Beans have ever moved.
 * - Each switch can be overridden by its own `node_config` row, `nodeProfile.<switch>` = `true` | `false`: the
 *   operator's tuning of the community.
 *
 * ## What travels where (the record and the overrides together, `readProfileRecord`)
 *
 * - A file or sealed backup is the whole database, so both are in it, and a restore brings them back: restored on a
 *   server whose `NODE_PROFILE` doesn't match a global record, it refuses to start as above.
 * - The take-over bundle (services/takeover-envelope.ts) carries both, signed and sealed. A take-over is refused
 *   before anything is written when this server's `NODE_PROFILE` doesn't match the community's, and its `profile`
 *   step writes the record and the overrides into the promoted server's database (services/takeover.ts).
 * - Every replication payload to a standby carries both, signed (`SyncPayload.nodeProfile`), and the standby keeps
 *   them as the main server's (services/backup-puller.ts). A standby never writes its own profile over that record
 *   and never refuses to start (it only copies), but says when its own `NODE_PROFILE` differs, so a standby
 *   promoted by hand, without a take-over, meets the same refusal at its first boot as a main server.
 *
 * ## What a switch really does
 *
 * A switch is only as real as the code behind it. Until the PR that builds a switch lands, the switch is pinned to
 * what the code does today (NOT_BUILT_YET), whatever the profile or an override says, and /api/community/info
 * reports the pinned value: a node never advertises what it can't do.
 *
 * The money switches (`beans`, `escrow`, `enterprises`, `treasuries`, `crowdfund`) can only be OFF on a node whose
 * ledger has never moved (`ledgerHistory`). Off on a live community they would freeze what its members hold, so
 * there the switch stays on, whatever the profile or an override says, and the log says why. Escrow, enterprises,
 * treasuries and crowdfunds hold Beans, so with Beans off they are off too.
 *
 * The open door (`openJoin`) is the other way round: it can only be ON on a node whose ledger has never moved. The
 * door is built for a node where Beans are off (design §1, D6), and a live community switched to the global profile
 * keeps its money on (above), so open sign-up would meet a live credit system. There the door stays shut, whatever
 * the profile or an override says: /api/community/info reports `openJoin: false`, every door route answers 404, and
 * the boot log says why. Both locks only ever keep money on and the door shut, never the reverse.
 */
import { db } from '../db/db.js';
import { prepared, readWhileUnchanged, MAX_POST_PHOTOS } from '@beanpool/engine';
import { INTEREST_IDS, askedPushSent, newEventPushSent } from '@beanpool/core';
import { noteTakeoverInputsChanged } from '../services/takeover-signal.js';
import { isPrivatePreview, privatePreviewAtBoot } from './private-preview.js';
import { PRICE_UNITS_KG_YEAR_BUILT } from '../engine/post-fields.js';

export type NodeProfile = 'local' | 'global';

/** The profile-driven switches (design §4.2). Every code path that differs by profile reads one of these. */
export interface ProfileSwitches {
    /** Anyone may join through `POST /api/join` with a verified sign-in instead of an invite. Off: that route and
     *  every other door route are 404 (routes/open-join.ts). Never on where the ledger has moved. */
    openJoin: boolean;
    /** The open door needs a sign-in (Google, Apple, Facebook). Off: the 12-words door is open beside the sign-in one, and
     *  anyone may join with a name and a little door work, no provider (routes/open-join.ts `door: 'words'`; the two-doors
     *  design §2, which made D1 "sign-in optional", 2026-10-01). Means nothing while `openJoin` is off. */
    ssoRequiredForJoin: boolean;
    /** On a busy day the 12-words door asks for a person check first (services/door-check.ts): Cloudflare Turnstile, on a
     *  page of its own on another origin. Means nothing without the door's three TURNSTILE_* keys in .env, so nothing here
     *  can depend on Cloudflare unless its operator chose that. Off on a local community, whose door is shut. The owners'
     *  setting (`doorCheck` under How this community works) is this switch's override. */
    doorCheck: boolean;
    /** Beans move: member-to-member sends and credit. Off: the money entry points refuse, and posts carry no price. */
    beans: boolean;
    escrow: boolean;
    enterprises: boolean;
    treasuries: boolean;
    crowdfund: boolean;
    /** This node takes "ask to join" requests from non-members, which any member may answer with an invite (G6,
     *  routes/knocks.ts; D4 = a: on for every community). Off: every /api/join/knock route is 404. An owner's
     *  opt-out (`knocks` under How this community works; `acceptKnocks` in reads) is this switch's override. A knock is
     *  answered with an invite, so with `invites` off it is off too, whatever its own setting says. */
    knocks: boolean;
    /** Invites (engine/invites.ts): a member makes a code or an offline ticket, an owner or admin a seed invite, and
     *  whoever holds one joins with it. Off: nobody here makes one, members and node roles alike, and none joins
     *  anyone, a code already in the database included (the routes are 404 `feature_off`, and the engine refuses
     *  underneath). The invites already made, and the invite tree, still read (where `openMembership` is on, a member's
     *  own branch of the tree). Off on the global node (Marty,
     *  2026-10-01): an invite needs no sign-in, so one sign-in account minting 20 a day grew into hundreds of accounts
     *  that no sign-in stood behind, past the door's one-account-one-member rule (D1) and its per-address limit
     *  (FABLE-sec-global-abuse HIGH-1). There the open door is the only way in. A member of the global node joining a
     *  LOCAL community with that community's invite (a knock answered there) is the local node's invite, unchanged. */
    invites: boolean;
    /** A post listing read with a point (`lat`, `lng`) and no `sort` comes nearest first; off, it keeps the most
     *  recently updated first. Without a point every profile keeps that order (routes/marketplace.ts). Not the same as
     *  `features.distanceSearch`, which every node reports. */
    distanceSortDefault: boolean;
    /** Mirror the public communities directory hourly, for "communities near you", and serve it with place watches
     *  and the landing card under /api/global (services/directory-mirror.ts, routes/global-directory.ts). Off: no
     *  fetch, and every /api/global route is 404. Main servers only: a standby never fetches. */
    directoryMirror: boolean;
    /** On: the operator's directory settings decide whether this node is listed, as today. Off: never listed: the
     *  publisher sends nothing and sets no timer (services/directory-publisher.ts). */
    publishToDirectory: boolean;
    /** New accounts are rate-limited for their first days: posts, photos, new DM recipients, knocks
     *  (engine/probation.ts). */
    probation: boolean;
    /** A post reported by enough established members is hidden until a moderator looks
     *  (engine/auto-moderation.ts). Off: reports go to the queue only, as on every node before G3. */
    autoHideReports: boolean;
    /** A member with repeated posts removed by a moderator can't post or DM until a moderator lifts it
     *  (engine/auto-moderation.ts). */
    autoMute: boolean;
    /** A reader who is not a member here (unsigned, or signed by a key that isn't a member) sees the listings and
     *  their rough area, and not the people: no author, name, face, trade, voter or exact place (routes/viewer.ts,
     *  the engine's guestPost). The Commons decisions, pool balance and Pulse feed are members-only, and the membership
     *  probe names only the signer. Faces are served only to URLs carrying a member-only key (engine/avatar-keys.ts,
     *  read at boot), and no route finds an account by a typed name (the recovery lookup by name went in S3). On, a main
     *  server refuses to start with ENFORCE_READ_AUTH=false or ENFORCE_WS_AUTH=false, either of which would undo it
     *  (GuestViewAuthOffError). */
    guestListingsOnly: boolean;
    /** The apps draw a few cards marked "Example" on a Market with fewer than a handful of real listings, so a
     *  newcomer sees what people post there. Drawn by the apps from their own fixed words: nothing is stored or sent,
     *  and none can be opened, messaged or traded (apps/pwa/src/lib/example-listings.ts, apps/native/utils/
     *  example-listings.ts). Off: none. */
    exampleListings: boolean;
    /** Formal community Decisions: proposals the members vote on and the node then carries out (decisions-engine.ts).
     *  Off: nothing here can open, vote on or carry out a Decision (the write routes are 404 `feature_off`, and the
     *  engine refuses underneath), while reads of existing ones still answer; an admin's emergency suspension opens
     *  no vote and lifts by itself after its 7 days unless a moderator lifts it sooner. Off on the global node
     *  (Marty, 2026-09-27): anyone may join it with one sign-in and no invite, so one person with several accounts
     *  could swing a vote, and it is moderated without votes. Polls are posts, not Decisions, and are not this. */
    decisions: boolean;
    /** Every member's socket hears `member_joined` when someone joins, the doorbell on which each of their apps reads
     *  the member list again (engine/members.ts announceJoin). Off (the global node, DESIGN-global-two-doors-fable
     *  §6.5): only the joiner's own sockets hear it, which it makes member sockets, and the members' version still
     *  moves, so anyone's next read of the members or the feed has the newcomer. A lobby of strangers needs no live
     *  news of each join, and at its numbers (5 joins a second, 5,000 sockets) it was 25,000 frames a second, each
     *  sending a phone back for the list. */
    announceJoins: boolean;
    /** Every member's socket hears `profile_updated` when a member edits their own card (name, photo, bio, contact,
     *  archetype: engine/members.ts updateProfile), the doorbell on which each of their apps runs its whole sync. Off (the
     *  global node): only that member's own sockets and the members who share a conversation with them hear it; the
     *  members' and listings' versions still move, so anyone's next read has the new card. Measured on the global node's
     *  load rehearsal (scratch/global-node/REPORT-global-load-rehearsal.md §3): 2,400 photos set in a minute to 3,500
     *  sockets were 8.4 million frames, a whole core, before each app's sync of about ten requests. A change to a
     *  member's standing (a suspension, a grant, holiday, a re-key) is not an edit of their card, and goes to every
     *  member's socket as before. */
    announceProfiles: boolean;
    /** A member's phone may ask for its own set of listings (`nearby=1` on the posts sync read, routes/marketplace.ts):
     *  the nearest NEARBY_LISTINGS_MAX within NEARBY_LISTINGS_RADIUS_KM of the member's stored area, their own and the
     *  ones they are tied to, instead of every listing on the node (DESIGN-global-sync-by-area §2). A new listing with no
     *  place takes its author's area. Off (a local community): `nearby` is ignored and every listing goes as before. */
    nearbyListings: boolean;
    /** A member's phone holds only the cards it has a reason to show (its own, the people it talks to, trades with,
     *  rates, has as friends) and asks the node for any other by key, or searches on the node, instead of reading the
     *  whole member directory (DESIGN-global-members-by-area §2, #1792). The three small forms of `GET /api/members`
     *  (`keys=`, `q=`, `lat` and `lng` with `limit=`) answer on every node whatever this says: the switch only tells the
     *  phone, in `features`, to stop reading the directory whole. Its own switch rather than `nearbyListings`'s (Marty,
     *  2026-10-13): a self-hosted community with thousands of members may turn it on without by-area listings. */
    membersOnDemand: boolean;
    /** A feature switched off here is shown, not hidden: the apps preview it from the sample community Example Valley
     *  (@beanpool/core sample-community.ts) under the 🏘️ Local community marker, with every action opening the sheet
     *  that leads to a local community (DESIGN-global-showcase-fable.md §4, Marty 2026-10-13). Reported in `features`
     *  only while on. Off (a local community): a feature its operator turned off is hidden, as before, since they
     *  meant it. On or off, nothing about what the node does changes, and no write carries a sample id (sample-id-guard.ts). */
    showcase: boolean;
    /** Members here came through an open door, so a member read is not a private one (the privacy review of 2026-10-14,
     *  scratch/global-node/DESIGN-global-member-privacy-fable.md §1): the directory is searched, never read whole (`GET
     *  /api/members` with none of its small forms, `GET /api/community/members` and the whole invite tree answer 403
     *  `members_on_demand` before any row is read; a member's own branch of the tree still reads, and the nearest-people
     *  form has a day budget, READ_LIMITS.nearestPeoplePerDay); the activity feed leaves out who joined; and an open
     *  group's roster is its own members' (anyone else is told to join, and the group's card keeps its count and
     *  convenor). Reported in `features` only while on. On (the global node): a member costs one signed POST. Off (a
     *  local community): a member is someone the community let in, and everything reads as before. It only ever takes
     *  reads away, so it has no lock. */
    openMembership: boolean;
    /** A listing (an Offer or a Need) is archived `profileLimits().listingArchiveDays` after it last changed: taken off
     *  the Market as its author's own removal takes it, and its photos deleted (engine/posts.ts archiveStaleListings;
     *  DESIGN-global-mothership-fable §4.2, decision 7, Marty 2026-10-18); an event's photos are deleted a week after it ends,
     *  and a poll leaves the board a week after it closes (engine/posts.ts archiveEndedPosts). On (the global node): photos
     *  are the cost that grows, and a lobby of the world's listings would otherwise keep every one for good. Off (a local
     *  community): a listing stays until its author takes it down, and a closed poll stays on the board, as before. */
    retention: boolean;
    /** A member's first message to someone who hasn't added them, written to them or traded with them waits as a request
     *  until that person accepts it (engine/dm-requests.ts; DESIGN-message-a-friend-fable.md §4, Marty 2026-10-23). On (the
     *  global community): anyone joins with 12 words, and probation bounds how many people one new account reaches, not
     *  what lands in one person's inbox from many. Off (a local community): everyone was let in by someone and its Market
     *  runs on members writing to each other, so a direct message arrives as before. The operator's switch in Settings
     *  (`dmRequests`) is this switch's override. Off again, a request still waiting is an ordinary chat. */
    dmRequests: boolean;
    /** Messages from other communities (messages across communities X2: engine/relay-mail.ts, engine/relay-outbox.ts;
     *  scratch/fable-design/DESIGN-cross-chat-voice-fable.md §3.5): another community's server may bring sealed items for a
     *  member here, held until their device has them, and members here may send to someone in another community. On by
     *  default on every kind (decided 1 Nov 2026: the owner's outside-messages switch is on by default; a member's own door
     *  is their address card, X3). Off: every item another server brings is answered 202 and dropped, exactly as for a key
     *  that is no member here, and a member's send is refused. The owners' setting under How this community works
     *  (`outsideMessages`) is this switch's override. */
    outsideMessages: boolean;
    /** Groups may invite guests from other communities (slice G1: engine/group-guests.ts; scratch/fable-design/
     *  DESIGN-cross-chat-voice-fable.md §4.2, DESIGN-forums-messaging-joint-fable.md §2.3): a convenor may invite someone from
     *  another community into a group's chat, by their address card; they read and write the chat and nothing else of the
     *  group. On by default on every kind (design §4.2: "on by default"). Their lines ride the mailbox, so guests also need
     *  `outsideMessages` on. Off: no invitation goes out and none is taken, every guest in a group here is removed and their
     *  home told, as at a convenor's Remove. The owners' setting under How this community works (`groupGuests`) is this
     *  switch's override. */
    groupGuests: boolean;
    /** A member may share one listing or event outside the community: a link that opens that post, under the
     *  visitors' rules (the engine's guestPost), to whoever holds it, for seven days or until the member stops it
     *  (engine/peek-tickets.ts; front doors S6, DESIGN-entry-points-fable.md §3.4, Marty 2026-10-27). On (a local
     *  community): the owners may turn it off under How this community works ("Members may share listings outside the
     *  community"), which stops every link at once. Off (the global community): its listings are a visitor's read
     *  already, so a plain link shows them. Never on in a private preview, which shows visitors nothing. */
    shareOutside: boolean;
    /** Local knowledge, read in Learn (scratch/fable-design/DESIGN-local-knowledge-fable.md §2.9, Marty's picks, 11 Nov 2026):
     *  members' pages about this place, each approved by an owner or admin (engine/knowledge.ts). On (a local community):
     *  every /api/knowledge route answers, and a member's read of the posts may name the type. Off (the global community,
     *  which is not a place and whose moderators can't know a town's facts): every /api/knowledge route is 404 `feature_off`
     *  (routes/profile-feature-gate.ts), and no read of the posts gives one, asked or not; the apps preview Learn from
     *  Example Valley where `showcase` is on. The owners' setting under How this community works ("Local knowledge (Learn)",
     *  config/community-shape-write.ts) is this switch's override, either way, with no lock: off, every page and waiting
     *  suggestion is kept for when it is on again. */
    knowledge: boolean;
    /** Bills (engine/bills.ts; DESIGN-getting-paid-fable.md §4): a member, or an enterprise by a keeper, sends a member a
     *  request to pay that never pays itself. On wherever Beans are on (a local community); off where they are off (the
     *  global node), where every /api/bills route refuses. A bill holds no Beans, so an operator may turn it off on a live
     *  community: the bills out then wait unpaid and expire. */
    bills: boolean;
    /** The forum (engine/forum.ts; DESIGN-forums-fable.md §4, Marty Q3, 14 Nov 2026): sections, topics and replies for this
     *  community's members. On for every kind from the start, with starter sections; the owners may switch it off under How
     *  this community works, which makes every /api/forum route 404 `feature_off` (routes/profile-feature-gate.ts) and keeps
     *  every topic for when it is on again. Reported in `features` only while on. */
    forum: boolean;
    /** Anyone on the web will be able to read this forum (the global community; slice F7 builds the pages). Set by the
     *  server's kind: a local community's forum is for its members. While on, a member's first post is refused until they
     *  were told so (engine/forum.ts assertTold). Reported in `features` only while on, beside `forum`. */
    forumPublic: boolean;
    /** A new member's first topic waits for one look by a moderator before it shows (engine/forum-first-look.ts; design §4,
     *  §5, slice F2). New is on probation here (engine/probation.ts), holding no node role, with no topic a moderator OK'd:
     *  so it only bites where probation is on. On (the global community), off (a local community). Set by the server's kind
     *  in this build (KIND_ONLY_SWITCHES); the owners' setting beside probation comes with a Settings slice. Not in
     *  `features`: the forum's front tells each member whether their own topic would wait. */
    forumFirstLook: boolean;
}

export type ProfileSwitch = keyof ProfileSwitches;

/**
 * The defaults per profile (design §4.2). Not here: federation (the env `ENABLE_PEER_CONNECTORS`, unchanged, off
 * unless set) and the landing card (the app keys it on `profile`).
 */
const DEFAULTS: Record<NodeProfile, ProfileSwitches> = {
    local: {
        openJoin: false,
        ssoRequiredForJoin: true,
        doorCheck: false,
        beans: true,
        escrow: true,
        enterprises: true,
        treasuries: true,
        crowdfund: true,
        knocks: true,
        invites: true,
        distanceSortDefault: false,
        directoryMirror: false,
        publishToDirectory: true,
        probation: false,
        autoHideReports: false,
        autoMute: false,
        guestListingsOnly: false,
        exampleListings: false,
        decisions: true,
        announceJoins: true,
        announceProfiles: true,
        nearbyListings: false,
        membersOnDemand: false,
        showcase: false,
        openMembership: false,
        retention: false,
        dmRequests: false,
        outsideMessages: true,
        groupGuests: true,
        shareOutside: true,
        knowledge: true,
        bills: true,
        forum: true,
        forumPublic: false,
        forumFirstLook: false,
    },
    global: {
        openJoin: true,
        // Two doors side by side, 12 words first (the two-doors design §2, 2026-10-01): a sign-in is optional.
        ssoRequiredForJoin: false,
        // A person check when the door is busy (Marty, 2026-11-01). Nothing happens until the node has the keys.
        doorCheck: true,
        beans: false,
        escrow: false,
        enterprises: false,
        treasuries: false,
        crowdfund: false,
        // Nobody knocks on the lobby: people knock on a local community from here.
        knocks: false,
        // The door is the only way in (Marty, 2026-10-01): one sign-in account, one member. Share the link instead.
        invites: false,
        distanceSortDefault: true,
        directoryMirror: true,
        // The lobby is not a place, so it is not a pin on the directory map.
        publishToDirectory: false,
        probation: true,
        autoHideReports: true,
        autoMute: true,
        // The listings, not the people (Marty, 2026-09-25): a stranger sees what is on offer and roughly where.
        guestListingsOnly: true,
        // The lobby starts empty, and a stranger arriving then should see what it is for (Marty, 2026-09-27).
        exampleListings: true,
        // Groups findable, no formal votes (Marty, 2026-09-27): one sign-in each, so no vote is safe from one person
        // with several accounts. Reported posts are hidden, repeat offenders muted, and the team moderates.
        decisions: false,
        // Nobody in a lobby of strangers needs each join live, and every member's app read the list again for it.
        announceJoins: false,
        // Nor each stranger's new photo: the people they talk with hear it, and everyone else reads it at their next sync.
        announceProfiles: false,
        // The lobby holds the world's listings; a phone keeps the nearest 500 within 250 km (Marty, 2026-10-09).
        nearbyListings: true,
        // Nor a directory of 20,000 strangers on every phone: each holds the cards it has a reason for and searches the
        // node for the rest (Marty, 2026-10-13).
        membersOnDemand: true,
        // Global is where a stranger meets BeanPool (Marty, 2026-10-12): what lives in a local community is shown, not hidden.
        showcase: true,
        // Anyone can join in a minute (the privacy review, 2026-10-14): no whole directory, no strangers' group rosters.
        openMembership: true,
        // Free, with limits published (Marty, 2026-10-18): a listing nobody has touched in 90 days goes, with its photos.
        retention: true,
        // A stranger's first message waits until it is accepted (Marty, 2026-10-23): the lobby is where strangers are.
        dmRequests: true,
        // On, as on every kind (decided 1 Nov 2026): a line from outside is always a request on the phone, whatever this says.
        outsideMessages: true,
        // On, as on every kind (design §4.2): a guest in a group here reads and writes its chat only.
        groupGuests: true,
        // Its listings are a visitor's read already (guestListingsOnly): a plain link to one shows it to anyone.
        shareOutside: false,
        // Not a place (Marty, 11 Nov 2026): Local knowledge lives in a local community; global previews it (showcase).
        knowledge: false,
        // No Beans here, so no bills (DESIGN-getting-paid-fable §4.1).
        bills: false,
        // The worldwide forum, readable on the web once its public pages are built (slice F7).
        forum: true,
        forumPublic: true,
        // A stranger's first topic waits for one look (design §5; Marty Q4, 14 Nov 2026: owners, admins and moderators look).
        forumFirstLook: true,
    },
};

/**
 * Switches this build can't honour yet, pinned to what the code does today. Until a switch's PR lands neither the
 * profile nor an override changes it. The PR that builds a switch deletes its line here, with its tests.
 */
const NOT_BUILT_YET: Readonly<Partial<ProfileSwitches>> = {
    // Every switch is built. (The last, ssoRequiredForJoin, came with the 12-words door, 2026-10-01.)
};

/** The switches that hold or move Beans. None of them can be off on a node whose ledger has ever moved. */
const MONEY_SWITCHES = ['beans', 'escrow', 'enterprises', 'treasuries', 'crowdfund'] as const satisfies readonly ProfileSwitch[];

/** What the apps read from `GET /api/community/info`: what this node really does, never what it will do one day. */
export interface NodeFeatures {
    beans: boolean;
    escrow: boolean;
    enterprises: boolean;
    openJoin: boolean;
    knocks: boolean;
    /** This server understands the distance parameters, on every profile (design §3.2, G4): the posts listing's
     *  `lat`, `lng`, `radiusKm` and `sort=distance|recent`, a point on the People lists, and a member's coarse area
     *  (POST /api/community/me/area). Apps from before G4 ignore it. */
    distanceSearch: boolean;
    /** This server carries online events (DESIGN-event-times §9): no pin, a join link only the host and Going read, and
     *  every member's set and Home hold them wherever the member is (director amendment 2). The apps offer "Online" only
     *  where it is true: a server from before it would refuse the event, or keep it from everyone but its host. */
    onlineEvents: boolean;
    pins: boolean;
    /** The ids a member can star here, in the picker's order (@beanpool/core INTEREST_IDS: the Market's 17 categories and the
     *  themes a listing's tags are matched to; #3408, slice I2). A capability of the build, on every profile, as `pins`
     *  is: an app draws a chip only for an id named here (core interestsShown), so a star never quietly goes out on a
     *  server that would drop it. Absent (a server from before it): the apps draw the 17 categories, as before. The list
     *  of what can be starred, never who starred what: stars stay their owner's alone. */
    interestIds: readonly string[];
    /** A member can ask an admin to invite someone here: with `door` 'admins', what core offersInviteAsk reads. */
    inviteAsks: boolean;
    /** New accounts have daily limits; `GET /api/community/me` says a member's own. */
    probation: boolean;
    /** A post reported by members in 3 independent circles, each with at least half its author's standing, is hidden
     *  until a moderator looks (engine/auto-moderation.ts). */
    autoHideReports: boolean;
    /** 3 posts removed by a moderator in 30 days stop a member posting and messaging until a moderator lifts it. */
    autoMute: boolean;
    /** A visitor gets the listings and their rough area, not the people (the posts answer says which in
     *  `X-BeanPool-View`), so the web app can draw its lobby. */
    guestListingsOnly: boolean;
    /** The apps show a few example cards on a Market with fewer than a handful of real listings. */
    exampleListings: boolean;
    /** Members can propose and vote on formal Decisions here. Off, the apps show no way into Decide. An app that
     *  finds no `decisions` (a server from before it) treats it as on: every such server allows them. */
    decisions: boolean;
    /** Members make and join with invites here. Off (the global node), the apps show no way to make one: no code, no
     *  QR, no ticket, only the community's plain link to share. An app that finds no `invites` (a server from before
     *  it) treats it as on: every such server takes them. */
    invites: boolean;
    /** The open door takes a join with 12 words alone, beside the sign-in (`openJoin` on, `ssoRequiredForJoin` off). An
     *  app that finds no `wordsDoor` (a server from before it) offers the sign-in only. */
    wordsDoor: boolean;
    /** Present only where `nearbyListings` is on: a phone's posts sync may say `nearby=1` and gets its member's set,
     *  the nearest `max` listings within `radiusKm` of their area (NEARBY_LISTINGS_RADIUS_KM, NEARBY_LISTINGS_MAX).
     *  Absent: the node syncs every listing, as before. */
    nearbyListings?: { radiusKm: number; max: number };
    /** Present, and true, only where `membersOnDemand` is on: the phone reads no whole member directory and no delta of
     *  everyone who changed; it asks `GET /api/members?keys=` for the cards it needs, and searches with `q=`. Absent: the
     *  phone reads the directory as before. */
    membersOnDemand?: true;
    /** Present, and true, only while the node is in a private preview (config/private-preview.ts): only its members
     *  and the people its owner or an admin invites get in, and a visitor sees nothing. The apps show the preview's
     *  message instead of the doors. Absent otherwise, so a node not in a preview answers exactly as before. */
    privatePreview?: true;
    /** Present, and true, only where `showcase` is on: the apps preview a switched-off feature from the sample community
     *  instead of hiding it. Absent (a local community, or a server from before it): hidden, exactly as before. */
    showcase?: true;
    /** Present, and true, only where `openMembership` is on: the whole member directory, the whole invite tree and an
     *  open group's roster to anyone outside it are refused, and the activity feed names nobody who joined. Absent (a
     *  local community, or a server from before it): every read answers as before. */
    openMembership?: true;
    /** Present, and true, only where `dmRequests` is on: a first message to someone new waits as a request, each direct
     *  conversation in the lists says whether it is one (`request`), and a member's list holds the requests waiting for
     *  them apart (`requests`). Absent (a local community, or a server from before it): every message arrives as before. */
    dmRequests?: true;
    /** Present, and true, only where `outsideMessages` is on: another community's server may bring sealed mail for members
     *  here (POST /api/relay/mail), and a member may send to someone in another community (POST /api/mail/send) and fetch
     *  what waits for them (GET /api/mail). Absent (switched off, or a server from before it): nothing from outside is
     *  taken, and the apps offer no outside chat. */
    outsideMessages?: true;
    /** Present, and true, only where `groupGuests` and `outsideMessages` are both on: a convenor may invite someone from
     *  another community into a group's chat (POST /api/groups/:id/guests). Absent: the apps offer no invitation. */
    groupGuests?: true;
    /** Present only on member-authenticated reads (GET /api/community/me, GET /api/home) when Beans and the confirmation
     *  dial are on: the community's known floor amount (design §4.2, §4.3, §6.2, S5). Absent for non-members and on public info. */
    knownFloor?: number;
    /** The two lines of the rule on what the admins can see, beside `knownFloor` (config/features-for.ts). */
    debtLinePct?: number;
    quietDays?: number;
    /** Present, and true, only where members may share a post outside the community (`shareOutside`, and no private
     *  preview): the apps offer "Share outside the community" beside the members' link, and list the member's open links
     *  under Shared outside. Absent (the global community, a community that turned it off, a server from before it): the
     *  apps offer only the members' link, as before. */
    shareOutside?: true;
    /** Present, and true, only where this community tells a member when a neighbour posts a Need they starred (its
     *  category, or a theme one of its tags sits under) (`market.asked`, engine/asked-push.ts; core askedPushSent: a local community with Beans on). The apps say
     *  so on the What are you into? card and show its switch (`notify_asked`) in Settings → Notifications only here: a
     *  server from before it sends no such push and refuses the key. */
    askedPush?: true;
    /** Present, and true, only where this community tells its members when someone posts an event for all of them
     *  (`event.new`, engine/event-new-push.ts; core newEventPushSent: a local community). The apps show its switch
     *  (`notify_new_events`) in Settings → Notifications only here (slice NEb): a server from before it sends no such push and
     *  refuses the key. */
    newEventPush?: true;
    /** Present, and true, only where `knowledge` is on: the apps show Learn, and its routes answer (/api/knowledge/*). Absent
     *  (the global community, or a server from before it): no Learn, which @beanpool/core knowledgeFeatureMode reads as off. */
    knowledge?: true;
    /** Present, and true, only where bills are on (`bills`, engine/bills.ts): the apps offer "Send a bill" and list Your
     *  deals → Bills. Absent (the global community, a server from before it): no bills, as before. */
    bills?: true;
    /** Present, and true, only once this build takes up an Offer priced for each one (DESIGN-per-item-price-fable.md §6;
     *  engine/per-item.ts): the create and edit forms offer the unit Each only where it is (@beanpool/core perItemOffered).
     *  Present on every node from 1.4.1 (PER_ITEM_BUILT); absent on an older one, so a phone's forms offer Each only there. */
    perItem?: true;
    /** Present, and true, only where an enterprise can take up a member's Offer priced for each one by one keeper's tap
     *  (POST /api/treasury/:treasury/take-up; DESIGN-stall-consignment-fable.md §6, slice 1): enterprises, treasuries, deals
     *  held in trust and Beans all on. Slice 2's apps show "Buy for {enterprise}" only where it is said. Absent (the global
     *  community, a community with any of the four off, a server from before it): no such button. Nothing reads it in slice 1. */
    enterpriseTakeUp?: true;
    /** Present, and true, only where a member can Pay now: take up an Offer priced for each one and release it in one tap
     *  (POST /api/marketplace/posts/pay-now; DESIGN-stall-consignment-fable.md §6, slice 6), for a buyer standing at a stall
     *  with the goods in hand: deals held in trust and Beans on, on a build that prices for each one (PER_ITEM_BUILT). The
     *  apps show "Pay now" only where it is said. Absent (the global community, a community with either off, a server from
     *  before it): no such button, and the take-up and its later release are the only way. */
    payNow?: true;
    /** Present, and true, once both app stores carry the mobile build with `yearly` (per year) and `per_kg` (per kilo)
     *  labels and `priceUnitTakesQuantity` (PRICE_UNITS_KG_YEAR_BUILT): the forms offer both units only where it is
     *  (@beanpool/core kgYearPriceUnitsOffered). Absent until then, and absent on an older node that refuses them. */
    priceUnitsKgYear?: true;
    /** True on every node of this build: it stores a voice line as one (engine/voice-lines.ts, DESIGN-cross-chat-voice-fable.md
     *  §5.4, slice V2), in a direct chat and in a locked group's. The apps offer the microphone only where it is
     *  (@beanpool/core voiceLinesOn). A node from before V2 says nothing, and stores a voice line as a text line carrying a
     *  sound no one can play (a live community, 14 Nov): its version can't tell it from one that takes them, so this says it outright. */
    voiceLines: true;
    /** Present, and true, only where `forum` is on (engine/forum.ts): the apps show the Forum, and its routes answer
     *  (/api/forum/*). Absent (a community whose owners switched it off, or a server from before it): no Forum, which
     *  @beanpool/core forumOn reads as off. */
    forum?: true;
    /** Present, and true, only where the forum is on and public (`forumPublic`, the global community): the apps tell a member
     *  once, before their first post, that anyone on the web can read it with their name (POST /api/forum/told). */
    forumPublic?: true;
    /** Present, and true, only where the forum is on, on a build that sends its notices (engine/forum-notices.ts, slice F5):
     *  the apps show the Forum switch (`notify_forum`) in Settings → Notifications only here (@beanpool/core forumNoticesOn),
     *  since a server from before it refuses the key and the web app saves every switch at once. */
    forumNotices?: true;
}

/**
 * On from node 1.4.1: the forms offer Each (DESIGN-per-item-price-fable.md §6, §8). It was false while the slices went in
 * (P1 deals, P2 cards, P3 the take-up box, P4 the forms), and stayed false until both stores carried phone 1.4.1 (Marty,
 * decided.md 12 Nov, per-item Q6): a phone build from before the slices draws an Each listing as a bare price and asks
 * for hours, and its take-up is refused (design §6). The same release raises the app floor to 1.4.1
 * (app-store-versions.ts DEFAULT_MIN_APP_VERSION), so such a phone is told "Update required" instead.
 */
const PER_ITEM_BUILT = true;

/**
 * Held false until both app stores carry the phone build with `yearly` and `per_kg` labels and `priceUnitTakesQuantity`
 * (mirroring PER_ITEM_BUILT above). Defined in engine/post-fields.ts so assertPostFields enforces the same rollout gate
 * without importing db.ts; flip true there alongside raising DEFAULT_MIN_APP_VERSION once both stores carry that build.
 */
export { PRICE_UNITS_KG_YEAR_BUILT };

export const NODE_PROFILE_KEY = 'nodeProfile';
const OVERRIDE_PREFIX = `${NODE_PROFILE_KEY}.`;
const SWITCH_NAMES = Object.keys(DEFAULTS.local) as ProfileSwitch[];
/** Set for one boot to convert a database recorded as global into the profile NODE_PROFILE now names. */
export const ALLOW_CHANGE_ENV = 'NODE_PROFILE_ALLOW_CHANGE_FROM';

// getNodeProfile runs on every /api/community/info, so each distinct complaint is logged once, not per request.
const warned = new Set<string>();
function warnOnce(message: string): void {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(message);
}

/** Reads a raw `NODE_PROFILE` value. `unrecognised` is the raw value when it was set to something that isn't a profile. */
export function parseNodeProfile(raw: string | undefined): { profile: NodeProfile; unrecognised: string | null } {
    const value = (raw ?? '').trim().toLowerCase();
    if (value === '' || value === 'local') return { profile: 'local', unrecognised: null };
    if (value === 'global') return { profile: 'global', unrecognised: null };
    return { profile: 'local', unrecognised: raw as string };
}

/** This node's profile, from `NODE_PROFILE` every time it is asked. Never from the database. */
export function getNodeProfile(): NodeProfile {
    const { profile, unrecognised } = parseNodeProfile(process.env.NODE_PROFILE);
    if (unrecognised !== null) {
        warnOnce(`⚠️  NODE_PROFILE=${JSON.stringify(unrecognised)} is not a node profile (local or global), so this node runs as local.`);
    }
    return profile;
}

export function profileDefaults(profile: NodeProfile): ProfileSwitches {
    return { ...DEFAULTS[profile] };
}

/**
 * The operator's overrides from `node_config`, valid ones only. An unknown switch or a value other than true/false is logged and ignored.
 * A new object every time: nobody who changes it changes what the next read gets.
 */
export function readProfileOverrides(): Partial<ProfileSwitches> {
    return { ...sharedOverrides() };
}

/**
 * The overrides as the table holds them now, read again only after the database has been written (statements.ts
 * readWhileUnchanged: any write by anyone, in this process or another, so a switch set from the owner's console, an MCP
 * tool, the command line, a standby's copy or a takeover is the next read's). Every listing of a page asks whether Beans are on
 * (the known floor's dial), so this read was 3.8% of the launch mix's busy time on the global node
 * (scratch/global-node/REPORT-global-load-rehearsal-2026-11-07.md §7). Shared and never changed: the callers that hand it on copy it.
 */
const PROFILE_OVERRIDES_SLOT = 'nodeProfile.overrides';
function sharedOverrides(): Readonly<Partial<ProfileSwitches>> {
    return readWhileUnchanged(db, PROFILE_OVERRIDES_SLOT, loadProfileOverrides);
}

function loadProfileOverrides(): Partial<ProfileSwitches> {
    const overrides: Partial<ProfileSwitches> = {};
    for (const { key, value } of overrideRows()) {
        const name = key.slice(OVERRIDE_PREFIX.length) as ProfileSwitch;
        if (!SWITCH_NAMES.includes(name)) {
            warnOnce(`⚠️  node_config ${key} is not a profile switch, so it is ignored. The switches: ${SWITCH_NAMES.join(', ')}.`);
            continue;
        }
        const v = String(value).trim().toLowerCase();
        if (v !== 'true' && v !== 'false') {
            warnOnce(`⚠️  node_config ${key}=${JSON.stringify(value)} is not true or false, so the profile's default is kept.`);
            continue;
        }
        overrides[name] = v === 'true';
    }
    return overrides;
}

/**
 * Sets the override of one switch, from How this community works (config/community-shape-write.ts). A value equal to
 * the running profile's default removes the override instead, so the record holds only what the operator changed. An
 * override rides the profile record: to a standby with every copy, and in the take-over bundle, which is told to
 * re-seal here.
 */
export function setSwitchOverride(name: ProfileSwitch, on: boolean): void {
    if (!SWITCH_NAMES.includes(name)) throw new Error(`${name} is not a profile switch`);
    if (DEFAULTS[getNodeProfile()][name] === on) {
        db.prepare('DELETE FROM node_config WHERE key = ?').run(OVERRIDE_PREFIX + name);
    } else {
        db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
            .run(OVERRIDE_PREFIX + name, String(on));
    }
    noteTakeoverInputsChanged(`profile switch ${name} set ${on ? 'on' : 'off'}`);
}

function overrideRows(): { key: string; value: string }[] {
    return prepared(db, 'SELECT key, value FROM node_config WHERE substr(key, 1, ?) = ? ORDER BY key')
        .all(OVERRIDE_PREFIX.length, OVERRIDE_PREFIX) as { key: string; value: string }[];
}

/** The profile's defaults with the operator's overrides on top: what the node is SET to do. */
export function getConfiguredSwitches(profile: NodeProfile = getNodeProfile()): ProfileSwitches {
    return { ...DEFAULTS[profile], ...sharedOverrides() };
}

/**
 * What the node actually does: the configured switches, with every switch this build can't honour yet pinned, and
 * money kept on and the open door shut wherever the ledger has moved.
 */
export function getProfileSwitches(profile: NodeProfile = getNodeProfile()): ProfileSwitches {
    return lockOnDemandToOpenMembership(lockKnocksToInvites(lockToPrivatePreview(lockToLedger({ ...getConfiguredSwitches(profile), ...NOT_BUILT_YET }))));
}

/**
 * Where the whole directory is refused (`openMembership`), both apps must find people on demand: with `membersOnDemand`
 * off they would keep asking for the whole list and be told no (#1939 review N2). So the one holds the other on,
 * whatever the overrides say.
 */
function lockOnDemandToOpenMembership(s: ProfileSwitches): ProfileSwitches {
    if (s.openMembership) s.membersOnDemand = true;
    return s;
}

/**
 * A private preview (config/private-preview.ts) takes invites, an owner's or admin's only (config/door.ts), even where
 * the profile has none, and no knocks. The open door stays as configured so an existing member can still add a sign-in
 * (`/api/join/link`); the preview gate refuses every join through it, and the apps are told it is shut (getNodeFeatures).
 */
function lockToPrivatePreview(s: ProfileSwitches): ProfileSwitches {
    if (!isPrivatePreview()) return s;
    s.invites = true;
    s.knocks = false;
    return s;
}

/** A knock is answered with an invite (engine/knocks.ts approveKnock), so a node that makes none takes no knocks. */
function lockKnocksToInvites(s: ProfileSwitches): ProfileSwitches {
    if (!s.invites) s.knocks = false;
    return s;
}

/** The radius and the cap of a member's set (`nearbyListings`): 250 km and 500 (Marty, 2026-10-09). */
export const NEARBY_LISTINGS_RADIUS_KM_DEFAULT = 250;
export const NEARBY_LISTINGS_MAX_DEFAULT = 500;
const NEARBY_LISTINGS_RADIUS_KM_MAX = 2_000;
const NEARBY_LISTINGS_MAX_MAX = 2_000;

let nearbyLimits: { radiusKm: number; max: number } | null = null;
/**
 * The radius and the cap of a member's set: NEARBY_LISTINGS_RADIUS_KM and NEARBY_LISTINGS_MAX on a self-hosted node
 * (design §9 Q6), else 250 km and 500. Read once, at the first ask (boot), so the node and `features` agree for the
 * life of the process; a value out of range is the default, never a set of every listing, and the log says so once.
 * Beside them, NEARBY_SET_MEMORY_MB (default 32, 0 off) bounds the memory of the sets this node named, by which a
 * changed set is sent as a diff (engine/nearby-set-memory.ts nearbySetMemoryLimits).
 */
export function nearbyListingsLimits(): { radiusKm: number; max: number } {
    return nearbyLimits ??= {
        radiusKm: envLimit('NEARBY_LISTINGS_RADIUS_KM', NEARBY_LISTINGS_RADIUS_KM_DEFAULT, 1, NEARBY_LISTINGS_RADIUS_KM_MAX),
        max: envLimit('NEARBY_LISTINGS_MAX', NEARBY_LISTINGS_MAX_DEFAULT, 1, NEARBY_LISTINGS_MAX_MAX),
    };
}

// ── The limits that keep a global community's cost flat ────────────────────────────────────

/** A listing is archived this many days after it last changed, where `retention` is on (Marty, 2026-10-18). */
export const LISTING_ARCHIVE_DAYS_DEFAULT = 90;
/** An event's photos are deleted this many days after it ended, where `retention` is on (design §4.2: "events a week
 *  after they end"). Not an env: the 30-day scrub takes the rest of an ended event on every node, so a longer number
 *  would mean nothing and a shorter one would take photos the people who went still look at. */
export const EVENT_ARCHIVE_DAYS = 7;
/** A closed poll leaves the board this many days after it closed, where `retention` is on: as an ended event's week (the
 *  director, 3 Nov, for Marty; reversible). Its result, an anonymous poll's typed Other answers (for its maker) and, on the
 *  global node, where an anonymous poll's votes came from show only once it has closed, so the week is when they are read. Not an env, as EVENT_ARCHIVE_DAYS. */
export const POLL_ARCHIVE_DAYS = 7;
/** LISTING_ARCHIVE_DAYS's range: under a month would take listings their authors still mean; ten years is "keep them". */
const LISTING_ARCHIVE_DAYS_MIN = 30;
const LISTING_ARCHIVE_DAYS_MAX = 3_650;
/** The places a member may watch for a community starting near them (G5), wherever the directory is kept. */
export const PLACE_WATCHES_DEFAULT = 3;
const PLACE_WATCHES_CEILING = 20;

/**
 * The numbers a member can reach on this node, published on the guide's "The global community's limits" page and the
 * operator manual's "Limits on a global community" (DESIGN-global-mothership-fable §4.2, decision 7). Each is the
 * profile's default unless the operator set its env; a value out of range is the default, and the log says so once.
 */
export interface ProfileLimits {
    /** Days after it last changed (an edit, a pause, being put back up, a deal on it) a listing is archived: LISTING_ARCHIVE_DAYS, 90.
     *  Null where `retention` is off: a listing stays until its author takes it down. */
    listingArchiveDays: number | null;
    /** Days after it ended an event loses its photos: EVENT_ARCHIVE_DAYS, 7. Null where `retention` is off. */
    eventArchiveDays: number | null;
    /** Days after it closed a poll is taken off the board: POLL_ARCHIVE_DAYS, 7. Its author still reads it by id, with its
     *  result and its typed answers. Null where `retention` is off: a closed poll stays on the board with its result. */
    pollArchiveDays: number | null;
    /** Photos a listing or an event may carry: 5 on every node, as the apps' five photo slots are (@beanpool/engine
     *  MAX_POST_PHOTOS). Not an env: a lower number would meet five slots in the apps. */
    photosPerListing: number;
    /** The listings a phone's set holds (`nearbyListings`): NEARBY_LISTINGS_MAX, 500 (nearbyListingsLimits). Null where
     *  the switch is off: the phone holds every listing, as before. */
    nearbyListingsMax: number | null;
    /** Places one member may watch: PLACE_WATCHES_MAX, 3. Only where the directory is kept (`directoryMirror`): elsewhere
     *  there are none to watch. */
    placeWatches: number;
}

/** A whole number from the env within [min, max]; unset is the default, and anything else is the default, said once. */
function envLimit(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name];
    if (raw === undefined || raw.trim() === '') return fallback;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= min && n <= max) return n;
    warnOnce(`⚠️  ${name}=${JSON.stringify(raw)} is not a whole number from ${min} to ${max}, so this node keeps its default, ${fallback}.`);
    return fallback;
}

const archiveDaysSetting = (): number =>
    envLimit('LISTING_ARCHIVE_DAYS', LISTING_ARCHIVE_DAYS_DEFAULT, LISTING_ARCHIVE_DAYS_MIN, LISTING_ARCHIVE_DAYS_MAX);

/** This node's limits, as it runs now. */
export function profileLimits(): ProfileLimits {
    const s = getProfileSwitches();
    return {
        listingArchiveDays: s.retention ? archiveDaysSetting() : null,
        eventArchiveDays: s.retention ? EVENT_ARCHIVE_DAYS : null,
        pollArchiveDays: s.retention ? POLL_ARCHIVE_DAYS : null,
        photosPerListing: MAX_POST_PHOTOS,
        nearbyListingsMax: s.nearbyListings ? nearbyListingsLimits().max : null,
        placeWatches: envLimit('PLACE_WATCHES_MAX', PLACE_WATCHES_DEFAULT, 1, PLACE_WATCHES_CEILING),
    };
}

export function getNodeFeatures(): NodeFeatures {
    const s = getProfileSwitches();
    const features: NodeFeatures = {
        beans: s.beans,
        escrow: s.escrow,
        // One construct under two names in this build: the treasury routes serve both, so it is here only with both on.
        enterprises: s.enterprises && s.treasuries,
        openJoin: s.openJoin,
        knocks: s.knocks,
        // A capability of the build, not a profile switch: a local node answers distance queries too.
        distanceSearch: true,
        // Also the build's: every profile carries online events.
        onlineEvents: true,
        // And pins (engine/pins.ts): an app offers one only where the node says so (DESIGN-pinning-fable.md §2.11).
        pins: true,
        // And the interests a member can star (core's one list, #3408 slice I2): the apps draw a chip only for these.
        interestIds: INTEREST_IDS,
        // And an ask that an admin invite someone (engine/invite-asks.ts): answered with an invite, so never where invites
        // are off. An app offers one only where the node says so, and where only admins invite (`door`).
        inviteAsks: s.invites,
        probation: s.probation,
        autoHideReports: s.autoHideReports,
        autoMute: s.autoMute,
        guestListingsOnly: s.guestListingsOnly,
        exampleListings: s.exampleListings,
        decisions: s.decisions,
        invites: s.invites,
        wordsDoor: s.openJoin && !s.ssoRequiredForJoin,
        ...(s.nearbyListings ? { nearbyListings: { ...nearbyListingsLimits() } } : {}),
        ...(s.membersOnDemand ? { membersOnDemand: true as const } : {}),
        ...(s.showcase ? { showcase: true as const } : {}),
        ...(s.openMembership ? { openMembership: true as const } : {}),
        ...(s.dmRequests ? { dmRequests: true as const } : {}),
        ...(s.outsideMessages ? { outsideMessages: true as const } : {}),
        ...(s.groupGuests && s.outsideMessages ? { groupGuests: true as const } : {}),
        ...(s.shareOutside ? { shareOutside: true as const } : {}),
        ...(askedPushSent(getNodeProfile(), s.beans) ? { askedPush: true as const } : {}),
        ...(newEventPushSent(getNodeProfile()) ? { newEventPush: true as const } : {}),
        ...(s.knowledge ? { knowledge: true as const } : {}),
        ...(s.bills ? { bills: true as const } : {}),
        // A capability of the build, as pins are: on every node from 1.4.1.
        ...(PER_ITEM_BUILT ? { perItem: true as const } : {}),
        // And an enterprise's take-up of a member's Offer priced for each one (routes/treasury.ts): only where all it stands on is on.
        ...(s.enterprises && s.treasuries && s.escrow && s.beans ? { enterpriseTakeUp: true as const } : {}),
        // And Pay now, a member's take-up and release in one tap (routes/marketplace.ts): only where what it stands on is on.
        ...(PER_ITEM_BUILT && s.escrow && s.beans ? { payNow: true as const } : {}),
        // Per year (`yearly`) and per kilo (`per_kg`) price units on Needs and Offers (core kgYearPriceUnitsOffered).
        // Held off by PRICE_UNITS_KG_YEAR_BUILT until both stores carry the mobile build and DEFAULT_MIN_APP_VERSION is raised.
        ...(PRICE_UNITS_KG_YEAR_BUILT ? { priceUnitsKgYear: true as const } : {}),
        // And voice lines (engine/voice-lines.ts): every profile stores one. The apps offer the microphone only where it is said.
        voiceLines: true,
        ...(s.forum ? { forum: true as const } : {}),
        ...(s.forum && s.forumPublic ? { forumPublic: true as const } : {}),
        // And the forum's notices (engine/forum-notices.ts): a capability of this build, wherever the forum is on.
        ...(s.forum ? { forumNotices: true as const } : {}),
    };
    // In a private preview no door takes a join, so the apps offer none: only an owner's or admin's invite. Nor does a
    // post go outside, nor is the forum public (engine/forum-public.ts forumPublicOn): the preview shows visitors nothing.
    // Members are still told before their first post, by the forum's own front (`public`): what they write goes public
    // once the preview ends.
    if (isPrivatePreview()) {
        const { shareOutside: _off, forumPublic: _closed, ...rest } = features;
        return { ...rest, openJoin: false, wordsDoor: false, privatePreview: true };
    }
    return features;
}

// ── Money is never frozen, and the door never opens onto it ──────────────────────────────

/**
 * What shows this node's ledger has moved, or null when it never has: a transaction, an escrow, a non-zero
 * balance (the Commons pool included), a backing pledge, a cross-node settlement. Cheapest first.
 */
export function ledgerHistory(): string | null {
    const any = (sql: string) => !!db.prepare(sql).get();
    if (any('SELECT 1 FROM transactions LIMIT 1')) return 'it has recorded transactions';
    if (any('SELECT 1 FROM marketplace_transactions LIMIT 1')) return 'it has opened escrows';
    if (any('SELECT 1 FROM accounts WHERE balance_c != 0 LIMIT 1')) return 'an account holds a balance';
    if (any('SELECT 1 FROM enterprise_pledges LIMIT 1')) return 'members have pledged backing';
    if (any('SELECT 1 FROM settlements LIMIT 1')) return 'it has settled with another community';
    return null;
}

// A ledger that has moved has moved for good, so what was found is kept for the life of the process. "Never moved"
// is kept only while Beans are configured off, because only then can nothing here move it: every read of the
// switches with Beans on drops it, and every money path reads them before it writes. An import or a restore writes
// the ledger from outside, so it forgets (forgetLedgerHistory).
let historyFound: string | null = null;
let quietWhileBeansOff = false;

/** Something wrote the ledger without the guards (a standby's import): look again next time. */
export function forgetLedgerHistory(): void {
    quietWhileBeansOff = false;
}

function cachedLedgerHistory(beansConfigured: boolean): string | null {
    if (historyFound) return historyFound;
    if (quietWhileBeansOff) return null;
    historyFound = ledgerHistory();
    quietWhileBeansOff = historyFound === null && !beansConfigured;
    return historyFound;
}

function lockToLedger(s: ProfileSwitches): ProfileSwitches {
    // Whether or not any money switch is off: Beans switched back on with every switch on would otherwise keep
    // "never moved" through the sends that follow, and switched off again the ledger would freeze.
    if (s.beans) quietWhileBeansOff = false;
    const off = MONEY_SWITCHES.filter((k) => !s[k]);
    // The ledger is looked at only when a switch depends on it. With Beans configured on and the door open it is
    // looked at on every read, so the first Bean that moves shuts the door.
    const history = off.length > 0 || s.openJoin ? cachedLedgerHistory(s.beans) : null;
    if (history && off.length > 0) {
        for (const k of off) s[k] = true;
        warnOnce(moneyLockMessage(off, history));
    }
    if (history && s.openJoin) {
        s.openJoin = false;
        warnOnce(doorShutMessage(history));
    }
    if (!s.beans) {
        s.escrow = false;
        s.enterprises = false;
        s.treasuries = false;
        s.crowdfund = false;
        // A bill is paid in Beans: none where they are off.
        s.bills = false;
    }
    return s;
}

function moneyLockMessage(off: readonly ProfileSwitch[], history: string): string {
    return `⚠️  ${off.join(', ')} ${off.length === 1 ? 'stays' : 'stay'} ON: this node's ledger has moved (${history}), and switching `
        + `${off.length === 1 ? 'it' : 'them'} off would freeze what its members hold. Only a node whose ledger has never moved `
        + 'can run with Beans off.';
}

function doorShutMessage(history: string): string {
    return `⚠️  The open door stays SHUT: this node's ledger has moved (${history}), and open sign-up must never meet a `
        + 'live credit system. openJoin is off here whatever the profile or an override says: /api/join and its sign-in '
        + 'routes answer 404, and /api/community/info reports openJoin false. Only a node whose ledger has never moved '
        + 'can open the door.';
}

/** The refusal a member sees when Beans are off: a send, a Beans price on a post, a pledge, a grant. */
export const PROFILE_NO_BEANS = 'profile_no_beans';
export const BEANS_OFF_MESSAGE = "Beans are switched off on this node, so nothing here can send, hold or price Beans. They live in your local community's own node.";
export const BEANS_OFF_PRICE_MESSAGE = 'Beans are switched off on this node, so a post can’t carry a Beans price. Post it without one: say in the description what you’d like in return, or that it’s free.';

export class BeansOffError extends Error {
    readonly code = PROFILE_NO_BEANS;
    readonly status = 403;
    constructor(message: string = BEANS_OFF_MESSAGE) {
        super(message);
        this.name = 'BeansOffError';
    }
}

/** For every path that moves Beans or prices something in them: throws BeansOffError when this node's `beans` switch is off. */
export function assertBeansOn(message?: string): void {
    if (!getProfileSwitches().beans) throw new BeansOffError(message);
}

/** A feature a switch has turned off. Routes answer 404 `feature_off` (routes/profile-feature-gate.ts). */
export const FEATURE_OFF = 'feature_off';

export class FeatureOffError extends Error {
    readonly code = FEATURE_OFF;
    readonly status = 404;
    constructor(readonly feature: ProfileSwitch) {
        super(featureOffMessage(feature));
        this.name = 'FeatureOffError';
    }
}

const FEATURE_OFF_MESSAGES: Partial<Record<ProfileSwitch, string>> = {
    beans: 'Beans are switched off on this node.',
    escrow: 'Deals in Beans are switched off on this node, so nothing here is bought or sold for Beans.',
    enterprises: 'Enterprises are switched off on this node.',
    treasuries: 'Treasuries are switched off on this node.',
    crowdfund: 'Crowdfunding is switched off on this node.',
    directoryMirror: 'This node does not keep the communities directory. Find communities near you on the global community.',
    knocks: 'This community isn’t taking requests to join. Ask one of its members for an invite.',
    decisions: 'Community votes are switched off on this node, so nothing here can be proposed or voted on. Its moderators look after it instead.',
    bills: 'Bills are switched off on this node.',
    forum: 'This community’s forum is switched off by its owners.',
};

/** Invites off, to a member who would make one and to someone holding a code: what to do instead. */
export const INVITES_OFF_MESSAGE = 'This community doesn’t use invites: anyone joins it with a sign-in in the BeanPool app. To bring someone here, share its link.';
/** The same, where the 12-words door is open beside the sign-in (`wordsDoor`). */
export const INVITES_OFF_WORDS_MESSAGE = 'This community doesn’t use invites: anyone joins it in the BeanPool app, with 12 secret words or a sign-in. To bring someone here, share its link.';
/** The same, where the open door is shut too: nobody new can join here at all, and saying "sign in" would be false. */
export const INVITES_OFF_DOOR_SHUT_MESSAGE = 'This community doesn’t use invites, and it isn’t taking new members right now.';

export function featureOffMessage(feature: ProfileSwitch): string {
    if (feature === 'invites') {
        const s = getProfileSwitches();
        if (!s.openJoin) return INVITES_OFF_DOOR_SHUT_MESSAGE;
        return s.ssoRequiredForJoin ? INVITES_OFF_MESSAGE : INVITES_OFF_WORDS_MESSAGE;
    }
    return FEATURE_OFF_MESSAGES[feature] ?? `${feature} is switched off on this node.`;
}

/** Throws FeatureOffError when `feature` is off here. */
export function assertFeatureOn(feature: ProfileSwitch): void {
    if (!getProfileSwitches()[feature]) throw new FeatureOffError(feature);
}

// ── The record that travels ───────────────────────────────────────────────────────────────

/** The profile this database runs as and the operator's overrides, raw: what a take-over and a standby carry. */
export interface ProfileRecord {
    profile: NodeProfile | null;
    overrides: Record<string, string>;
}

function recordedProfile(): NodeProfile | null {
    const row = db.prepare('SELECT value FROM node_config WHERE key = ?').get(NODE_PROFILE_KEY) as { value?: string } | undefined;
    if (row?.value == null) return null;
    const { profile, unrecognised } = parseNodeProfile(row.value);
    return unrecognised === null ? profile : null;
}

export function readProfileRecord(): ProfileRecord {
    const overrides: Record<string, string> = {};
    for (const { key, value } of overrideRows()) overrides[key.slice(OVERRIDE_PREFIX.length)] = String(value);
    return { profile: recordedProfile(), overrides };
}

/**
 * Keep a record that came from the main server (a take-over bundle, a replication payload): the profile, and the
 * overrides in place of this database's own. Only `nodeProfile` and `nodeProfile.<a known switch>` rows are ever
 * written, whatever the record holds. Returns false, writing nothing, for something that isn't a record.
 */
export function writeProfileRecord(record: unknown): boolean {
    const r = record as Partial<ProfileRecord> | null;
    if (!r || typeof r !== 'object' || (r.profile !== 'local' && r.profile !== 'global' && r.profile !== null)) return false;
    if (!r.overrides || typeof r.overrides !== 'object' || Array.isArray(r.overrides)) return false;
    const rows = Object.entries(r.overrides)
        .filter(([name, value]) => SWITCH_NAMES.includes(name as ProfileSwitch) && typeof value === 'string' && value.length <= 16);
    // A standby is sent the same record every pull: write only what changed.
    const now = readProfileRecord();
    const sameOverrides = JSON.stringify(Object.fromEntries([...rows].sort(([a], [b]) => a.localeCompare(b))))
        === JSON.stringify(Object.fromEntries(Object.entries(now.overrides).sort(([a], [b]) => a.localeCompare(b))));
    if (sameOverrides && (r.profile === null || r.profile === now.profile)) return true;
    const upsert = db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    db.transaction(() => {
        if (r.profile) upsert.run(NODE_PROFILE_KEY, r.profile);
        db.prepare('DELETE FROM node_config WHERE substr(key, 1, ?) = ?').run(OVERRIDE_PREFIX.length, OVERRIDE_PREFIX);
        for (const [name, value] of rows) upsert.run(OVERRIDE_PREFIX + name, value);
    })();
    return true;
}

/**
 * Why this server must not take over a community recorded as `community`, or null when it may. A take-over keeps
 * a community as it was, so the profile must match in both directions.
 */
export function takeoverProfileRefusal(community: NodeProfile | null | undefined): string | null {
    if (community !== 'local' && community !== 'global') return null;
    const here = getNodeProfile();
    if (community === here) return null;
    return community === 'global'
        ? 'This community is a global node, but this server runs with NODE_PROFILE unset (local). Taken over as it '
            + 'stands, it would switch Beans on for members who joined a node without them. Set NODE_PROFILE=global in '
            + 'this server\'s .env, restart it, and take over again. Nothing has been changed.'
        : 'This community is a local node, but this server runs with NODE_PROFILE=global, which is a different kind of '
            + 'node. Remove NODE_PROFILE from this server\'s .env, restart it, and take over again. Nothing has been changed.';
}

// ── Boot ──────────────────────────────────────────────────────────────────────────────────

/** A main server whose database is recorded as global, started under another NODE_PROFILE. */
export class NodeProfileMismatchError extends Error {
    constructor(readonly recorded: NodeProfile, readonly running: NodeProfile) {
        super(`This database is a ${recorded} node, but NODE_PROFILE here is ${running === 'local' ? 'unset (local)' : running}. `
            + `Started as ${running}, it would switch Beans on for members who joined a node without them, so it will not start. `
            + `Set NODE_PROFILE=${recorded} in this server's .env. To make it a ${running} node on purpose, start it once with `
            + `${ALLOW_CHANGE_ENV}=${recorded}.`);
        this.name = 'NodeProfileMismatchError';
    }
}

/**
 * The operator escape hatches that would quietly undo `guestListingsOnly`: ENFORCE_READ_AUTH=false lets an unsigned GET
 * read the member routes (names and keyed faces), and ENFORCE_WS_AUTH=false hands every socket each new post in full,
 * author, exact place and face. Read exactly as https-server.ts reads them: only the string `false` turns either off.
 */
const GUEST_VIEW_AUTH_FLAGS = ['ENFORCE_READ_AUTH', 'ENFORCE_WS_AUTH'] as const;

/** Which of those flags are set to `false` here. */
export function guestViewAuthFlagsOff(env: NodeJS.ProcessEnv = process.env): string[] {
    return GUEST_VIEW_AUTH_FLAGS.filter((flag) => env[flag] === 'false');
}

export class GuestViewAuthOffError extends Error {
    constructor(readonly flags: string[]) {
        super(`guestListingsOnly is on (a visitor sees the listings, not the people), but ${flags.map((f) => `${f}=false`).join(' and ')} `
            + `would show a visitor the people anyway, so this node will not start. Remove ${flags.join(' and ')} from this `
            + `server's .env, or turn the view off on purpose with the node_config row ${NODE_PROFILE_KEY}.guestListingsOnly = false.`);
        this.name = 'GuestViewAuthOffError';
    }
}

/**
 * A refusal mirrorNodeProfileAtBoot makes on a main server, which stops its boot (index.ts main().catch exits 1): the
 * database is a global node and NODE_PROFILE is another, or the guest view's escape hatches are set. A promotion in place
 * (state-engine.ts becomeMainServerInPlace) stops the same way.
 */
export function isMainServerBootRefusal(e: unknown): e is NodeProfileMismatchError | GuestViewAuthOffError {
    return e instanceof NodeProfileMismatchError || e instanceof GuestViewAuthOffError;
}

function pinnedLine(profile: NodeProfile): string {
    const wanted = DEFAULTS[profile];
    const parts = (Object.keys(NOT_BUILT_YET) as ProfileSwitch[]).map((k) =>
        wanted[k] !== NOT_BUILT_YET[k] ? `${k}=${NOT_BUILT_YET[k]} (${profile} wants ${wanted[k]})` : `${k}=${NOT_BUILT_YET[k]}`);
    return `🧭 Not built yet, so these run as on any node today, whatever the ${profile} profile says: ${parts.join(', ')}.`;
}

/**
 * At boot: resolve the profile (logging a bad NODE_PROFILE), refuse a main server whose database is a global node
 * under another profile, write the record, and say what the node runs as: its overrides, the switches still
 * pinned, and money kept on where it has moved. Returns the profile and what the record held before.
 *
 * A standby (`role` backup) keeps the main server's record as copied, never writes its own over it, and never
 * refuses: it says when its NODE_PROFILE differs.
 */
export function mirrorNodeProfileAtBoot(role: 'primary' | 'backup' = 'primary'): { profile: NodeProfile; previous: string | null } {
    const profile = getNodeProfile();
    const row = db.prepare('SELECT value FROM node_config WHERE key = ?').get(NODE_PROFILE_KEY) as { value?: string } | undefined;
    const previous = row?.value ?? null;
    const recorded = recordedProfile();
    historyFound = null;
    quietWhileBeansOff = false;

    if (role === 'backup') {
        console.log(`🧭 Node profile: ${profile} (a standby: it keeps the main server's record, ${recorded ?? 'not copied yet'})`);
        if (recorded && recorded !== profile) {
            console.warn(`⚠️  The main server this standby copies runs as ${recorded}, but NODE_PROFILE here is ${profile}. `
                + `A take-over from here is refused until NODE_PROFILE=${recorded === 'local' ? '(unset)' : recorded} is set.`);
        }
        // A standby never refuses (it only copies), but says so: promoted by hand, it meets the refusal at its first boot.
        const authOff = getProfileSwitches(profile).guestListingsOnly ? guestViewAuthFlagsOff() : [];
        if (authOff.length) console.warn(`⚠️  ${new GuestViewAuthOffError(authOff).message} (A standby starts anyway: it only copies.)`);
    } else {
        if (recorded === 'global' && profile !== 'global') {
            const allow = (process.env[ALLOW_CHANGE_ENV] ?? '').trim().toLowerCase();
            if (allow !== 'global') throw new NodeProfileMismatchError('global', profile);
            console.warn(`⚠️  ${ALLOW_CHANGE_ENV}=global: this database ran a global node and now runs as ${profile}, on purpose.`);
        }
        // Refused before anything is written, as above: a node that would promise visitors a view it doesn't keep.
        const authOff = getProfileSwitches(profile).guestListingsOnly ? guestViewAuthFlagsOff() : [];
        if (authOff.length) {
            const refusal = new GuestViewAuthOffError(authOff);
            console.error(`🛑 ${refusal.message}`);
            throw refusal;
        }
        db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
            .run(NODE_PROFILE_KEY, profile);
        const overrides = readProfileOverrides();
        const set = (Object.keys(overrides) as ProfileSwitch[]).map((k) => `${k}=${overrides[k]}`);
        console.log(`🧭 Node profile: ${profile}${set.length ? ` (overrides: ${set.join(', ')})` : ''}`);
        if (previous !== null && previous !== profile) {
            console.log(`🧭 This database last ran as ${JSON.stringify(previous)}. NODE_PROFILE decides, so it now runs as ${profile}.`);
        }
    }

    const overrides = readProfileOverrides();
    const pinned = (Object.keys(overrides) as ProfileSwitch[]).filter((k) => k in NOT_BUILT_YET && overrides[k] !== NOT_BUILT_YET[k]);
    if (pinned.length) {
        console.log(`🧭 Not built yet, so these overrides do nothing for now: ${pinned.map((k) => `${k}=${overrides[k]}`).join(', ')}.`);
    }
    if (profile === 'global' && Object.keys(NOT_BUILT_YET).length > 0) console.log(pinnedLine(profile));

    const configured = { ...getConfiguredSwitches(profile), ...NOT_BUILT_YET };
    // A private preview (config/private-preview.ts) says so, and the door lines below would be false while it is on: no
    // open door takes a join and invites are on (an owner's or admin's). A value it doesn't know stops the boot here.
    const preview = privatePreviewAtBoot();
    if (preview) {
        console.log(preview);
        configured.openJoin = false;
        configured.invites = true;
    }
    const off = MONEY_SWITCHES.filter((k) => !configured[k]);
    const history = off.length > 0 || configured.openJoin ? ledgerHistory() : null;
    if (history) historyFound = history;
    const loudly = (message: string) => {
        warned.add(message);
        console.warn(message);
    };
    if (off.length > 0) {
        if (history) loudly(moneyLockMessage(off, history));
        else if (!configured.beans) {
            console.log('🧭 Beans are off: sends, escrow, enterprises, treasuries and crowdfunds are refused here, and posts carry no Beans price.');
        }
    }
    if (configured.openJoin) {
        if (history) loudly(doorShutMessage(history));
        else if (configured.ssoRequiredForJoin) console.log('🚪 The open door is open: anyone may join here with a sign-in instead of an invite. It shuts for good if Beans ever move here.');
        else console.log('🚪 The open door is open: anyone may join here with 12 secret words or a sign-in instead of an invite. It shuts for good if Beans ever move here.');
    }
    if (!configured.invites) {
        if (configured.openJoin && !history) {
            console.log('🎟️  Invites are off: nobody here makes an invite or joins with one, and the open door is the only way in.');
        } else {
            loudly(`⚠️  Invites are off and the open door is shut, so nobody new can join this node. To let people in, turn invites `
                + `back on with the node_config row ${NODE_PROFILE_KEY}.invites = true.`);
        }
    }
    if (configured.retention) {
        console.log(`🗄️  Retention is on: a listing is archived ${archiveDaysSetting()} days after it last changed, and its photos are `
            + `deleted (LISTING_ARCHIVE_DAYS); an event loses its photos ${EVENT_ARCHIVE_DAYS} days after it ends; a poll leaves the `
            + `board ${POLL_ARCHIVE_DAYS} days after it closes.`);
    }
    return { profile, previous };
}
