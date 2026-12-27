/**
 * Community, Auth, Members, Invites, Profiles, Ledger, Trust,
 * Friends, Recovery, Push Notifications, Preferences, Ratings routes.
 */

import { publicLightsOut } from '../services/lights-out.js';
import crypto from 'node:crypto';
import Router from '@koa/router';
import {
    registerMember, getMembers, getAllMembers, getMember, getMemberDirectoryRows, getMemberDirectoryRowsByKeys, searchMemberDirectoryRows,
    getBalance, transfer, getTransactions,
    createPost, getPosts, removePost, updatePost,
    getPublicCommunityInfo, hasMemberRows,
    generateInvite, redeemInvite, redeemOfflineTicket, checkInvite, getInviteTree, getInvitesByMember,
    adminGenerateInvite, getMemberTrustProfile, getTrustProfileForViewer,
    hasLiveOffer, nodeRoleOf, listNodeRoles,
    updateProfile, getProfile, getAllProfiles, isCallsignAvailable,
    getPublicCommunityHealthFor, publicFiguresShownTo, communityInfoShown,
    seedGenesisMember,
    addRating, getRatings, getAverageRating, getRatingsGiven,
    submitReport, getReports, getReportCount, getReportablePulseItemOwner, getReportablePostAuthor, findPendingReport, updatePendingReportReason, isReportRateLimited,
    getFriends, addFriend, removeFriend,
    recordActivity,
    markConversationRead, getUnreadCounts,
    registerPushToken, removePushToken, applyPushLeave, hasMembersRow, holdsPushToken,
    getMemberPreferences, setMemberPreferences, setHolidayMode, homePreferencesNamed,
    getMemberStats,
    dispatchPushNotification, broadcast,
    exportLedgerFor, canOperateTreasury,
    getNodeRole, exportSyncState, getNodeConfig,
    createTreasury,
    purgeMemberSelf,
    getMembersVersion,
    lastActiveForViewer,
    contactVisibleTo, contactViewer, readsAsMember, passesReadGate, isVisitorKey, publicMemberCard,
    isLiveVisitor, getActingMember, mayBringSomeoneIn, alreadyJoined,
    inviterShownOf, setInviterShown, inviterVisibilityFor, INVITER_SHOWN_MEMBERS_ONLY_MESSAGE, isNodeMember, noteBillReported,
} from '../state-engine.js';
import { BillRefusal, reportableBill, type BillRow } from '../engine/bills.js';
import { respondBillRefusal } from './bills.js';
import { reportableForumPostWriter } from '../engine/forum-moderation.js';
import { CallsignNotANameError, NOT_A_MEMBER_CODE, NOT_A_MEMBER_ERROR } from '../engine/members.js';
import { VoucherError, vouchFromProfile, myVouching, tellVoucherNotice } from '../engine/vouchers.js';
import { CreditGiftError, creditGiftOffer, giveCreditLine } from '../engine/credit-gift.js';
import { isMemberKeySpelling, isNameableAccount, provenKeySpelling, BAD_KEY_CODE, BAD_KEY_ERROR } from '../engine/member-key.js';
import { pushKeyHex } from '../engine/push-notices.js';
import { askerStanding } from '../engine/knocks.js';
import { reEnrollText, verifyMemberSignature, verifyStatementSignature } from '../engine/member-signature.js';
import { cleanRekeyCode, proposeRekey, rekeyRedeemStatus, RekeyRedeemRefusal } from '../engine/rekey-redeem.js';
import { NodeKeyNotReady, withVoucher } from '../services/node-voucher.js';
import { recordKeySuccession, rekeyedFromOf } from '../engine/key-succession.js';
import { REQUEST_SIGNING_VERSION, SIGNED_FOR_HEADER, isPushLeaveStamp, isPushLeaveToken, pushLeaveText, normaliseLang } from '@beanpool/core';
import { formerAddresses, primaryAddress, publishedAddresses } from '../engine/own-addresses.js';
import {
    getLocalConfig, saveLocalConfig, updateLocalConfig, type LocalConfig,
} from '../config/local-config.js';
import {
    getConnectors, addConnector, removeConnector,
    connectToAddress, disconnectFromAddress,
    setConnectorCreditCap, peerIdFromAddress,
    type TrustLevel,
} from '../connector-manager.js';
import {
    reconcileFederationLinks, getFederationLink, listFederationLinks, setCommissionCeiling,
} from '../federation-link.js';
import { reachablePeers } from '../federation-listings.js';
import { blockCrossNodeSettlement } from '../federation-settlement.js';
import { getProfileSwitches, getNodeProfile, assertFeatureOn, BEANS_OFF_MESSAGE, PROFILE_NO_BEANS } from '../config/node-profile.js';
import { featuresFor, removalDeciderFor } from '../config/features-for.js';
import { confirmationOf } from '../engine/community-health.js';
import { getStartCommunityUrl } from '../config/start-community.js';
import { recoveryCopies } from '../config/recovery-copies.js';
import { getGlobalCommunityUrl } from '../config/global-community.js';
import { probationSummary } from '../engine/probation.js';
import { EPOCH_HEADER, syncEpochHeaderValue } from '../services/identity-epoch.js';
import { muteOf } from '../engine/auto-moderation.js';
import { respondIfMuted, respondProfileRefusal, isNote, respondIfNoteTooLong } from './profile-feature-gate.js';
import { assertMayMakeInvite } from '../engine/writer-bounds.js';
import { FriendRefusal } from '../engine/social.js';
import { getAddedYou } from '../engine/friends-added-you.js';
import { isPoint, nearestPeople, readMemberArea, setMemberArea, withAreaDistances } from '../engine/member-area.js';
import { parsePoint, type Point } from './distance-query.js';
import { isSyntheticAccount, isPersonAccount, CONTACT_VALUE_LIMIT, textTooLongMessage, clientFunnelReport } from '@beanpool/core';
import { HIDDEN_AUTHOR, ratingsForReader } from '@beanpool/engine';
import { getP2PNode } from '../p2p.js';
import { logger } from '../logger.js';
import { inviteLogTag } from '../sanitize-message.js';
import { db } from '../db/db.js';
import { requirePositiveHundredths } from '../money-body.js';
import { hasNoAvatarYet, recordFunnelEvent } from '../engine/funnel.js';
import { AVATAR_FORMAT_ERROR, PhotoTooBigError, routePhotoValueRefusal, tooManyPixelsText } from '../engine/avatar.js';
import { avatarKeysRequired, faceUrlsChangedAfter } from '../engine/avatar-keys.js';
import { membersOnlyHere, memberReadsOnlyHere } from './viewer.js';
import { READER_CACHE_CONTROL } from '../guest-cache.js';
import type { RouteDeps } from './types.js';
import { clientLimiterKey } from '../client-ip.js';
import { doorRateLimit, rekeyStatusRateLimit } from '../auth-rate-limit.js';
import { noteSecurityEvent, OWNER_ALERT_WORDS } from '../services/security-signal.js';
import { requireAdminRole, type AdminRole } from '../admin-auth.js';
import { avatarUrlOf, word, CALLSIGN_LINK_CODE, JOIN_NAME_MAX, notANameIn, notANameWords, enterpriseSendRefusal, type EnterpriseSendRefusal } from '@beanpool/core';
import { giftOf } from '../engine/credit-unlock.js';
import { isPausedMember, revokeInvite, InviteRevokeError } from '../engine/invites.js';
import { tellOwedWatcher } from '../services/directory-mirror.js';
import { communityNameSaved } from '../services/directory-publisher.js';
import { noteNewReport, reportKind } from '../services/alerts.js';
import { cleanLabel } from '../config/clean-label.js';
import { placeAs, placeShownTo } from '../config/community-place.js';
import { getPlatformFloor } from '../app-store-versions.js';
import { APP_VERSION_HEADER, parseAppVersionHeader } from '../app-version-counts.js';
import { isServerFault, memberErrorText, SERVER_FAULT_TEXT } from './member-error-text.js';
import { heavyRead, heavyReadKey } from '../heavy-reads.js';
import { chargeNearestPeopleRead, chargePeopleSearch } from '../nearest-people-budget.js';
import { membersSnapshotKey, sendMembersSnapshot, snapshotSendWeight, storeMembersSnapshot, usableMembersSnapshot } from '../members-snapshot.js';
import { RecoverySealKeyMissing, RecoverySealUnopenable } from '../services/recovery-seal-key.js';

/**
 * The key signing this request when it is joining through the open door here (the door open, a key's spelling, not a
 * member yet), in the member table's spelling; else null.
 */
function joiningAtOpenDoor(ctx: any): string | null {
    const signer = ctx.state?.actor as string | undefined;
    if (!signer || !getProfileSwitches().openJoin) return null;
    const key = signer.toLowerCase();
    return /^[0-9a-f]{64}$/.test(key) && !alreadyJoined(key) ? key : null;
}

/**
 * Who may do what on the routes below. Every admin route takes checkAdminAuth (a key-signed session of an owner or
 * admin, or the password plus 2FA when it is on, under break-glass rules) and then one of these. Owner-only: what
 * can lock the other admins out or wipe the node. Owner or admin: running the node from day to day.
 */
const OWNER_ONLY: readonly AdminRole[] = ['owner'];
const OWNER_OR_ADMIN: readonly AdminRole[] = ['owner', 'admin'];

export function createCommunityRoutes(deps: RouteDeps): Router {
    const router = new Router();
    const { rateLimit, clampLimit, clampOffset, checkAdminAuth, enforceReadAuth: ENFORCE_READ_AUTH } = deps;

// ===================== LOCAL STATUS API =====================

router.get('/api/local/status', async (ctx) => {
    const config = getLocalConfig();
    // No wildcard Access-Control-Allow-Origin (public-routes audit SEC-PUB-04): its one reader, the legacy settings page's
    // sister-node map, is gone, and with it any web page could read this from a visitor's browser. An origin the operator
    // lists in corsAllowedOrigins still gets it through the gateway's CORS layer, as every other route does.
    ctx.body = {
        callsign: config.callsign || null,
        // As anyone else gets it (config/community-place.ts): rounded to two decimals (~1 km) with "Share Location & Radius"
        // on, null with it off. This route answers anyone, from anywhere, and isn't signature-checked, so it can't tell a
        // member; an operator may have set a home address. Its one reader was the sister map in the legacy settings page.
        location: placeAs(config.location, placeShownTo({ ownerOrAdmin: false })),
    };
});

/** A voucher's refusal (engine/vouchers.ts), in its own status, code and sentence. */
function respondVoucherRefusal(ctx: any, e: unknown): boolean {
    if (!(e instanceof VoucherError)) return false;
    ctx.status = e.status;
    ctx.body = { error: e.message, code: e.code, ...(e.extra || {}) };
    return true;
}

// Admin: Generate invite codes — supports tiered genesis invites.
// Same auth as every other admin route (checkAdminAuth): the node password, or a key-signed session of a member
// who holds owner or admin in node_roles. Moderators are refused: checkAdminAuth already refuses their sessions,
// and the role check below says so again. Issuing an invite is ordinary running of the node, so admin may do it
// as well as owner.
router.post('/api/admin/seed-invite', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const { type: inviteType, vouchAmount } = (ctx as any).requestBody || {};

    if (!(await checkAdminAuth(ctx as any))) {
        logger.security('AUTH', 'Unauthorized attempt to generate invite code.');
        return;
    }
    const role = (ctx.state as any)?.adminRole;
    if (role !== 'owner' && role !== 'admin') {
        ctx.status = 403;
        ctx.body = { error: 'Only an owner or admin of this node can issue invites' };
        return;
    }
    // Where invites are off (the global node) an owner or admin makes none either: the feature gate answers that
    // before this route runs, and this says it again before anything below is written (a fresh node's genesis
    // member included). A node there has its first members through the open door, and the password makes an owner.
    try { assertFeatureOn('invites'); } catch (e) { if (respondProfileRefusal(ctx, e)) return; throw e; }
    // Who issued it, for the audit trail: the signed member under a key session, 'owner:password' under the node
    // password — the same attribution the node-roles routes use. (A break-glass code reaches the enrol routes only.)
    const issuedBy: string = (ctx.state as any)?.actor || 'owner:password';

    // Validate invite type
    const genesisType = (['standard', 'trusted', 'ambassador', 'elder'].includes(inviteType) ? inviteType : 'standard') as 'standard' | 'trusted' | 'ambassador' | 'elder';

    // Check if there are already members (any row, the system account included: hasMemberRows)
    if (hasMemberRows()) {
        // Already have members — generate a tiered invite from the genesis member. Only one who may bring someone in: a
        // code hung off a pruned or re-keyed member, or off a row an old door stored under another spelling of a key,
        // never redeems (engine/invites.ts), so past one the fallbacks below pick another.
        const members = getAllMembers().filter(m => mayBringSomeoneIn(m.publicKey));
        // Made under an owner's or admin's key, the code hangs off that person, so whoever joins with it reads "Invited by"
        // them (state-engine.ts resolveVouchedInBy, DESIGN-invites-vouching-review-fable.md slice I3). Under the node
        // password no person is known: it hangs off the genesis member as before, and reads as an owner's invite card.
        // Codes made before this hang where they were made (nothing is rewritten).
        let genesisMember = issuedBy !== 'owner:password' ? members.find(m => m.publicKey === issuedBy) : undefined;
        if (!genesisMember) genesisMember = members.find(m => m.invitedBy === 'genesis');
        if (!genesisMember) {
            // Restored DB fallback: find the 'Admin' or the first person (core isPersonAccount: never the system account, an
            // escrow, a project or a treasury) to act as genesis
            genesisMember = members.find(m => m.callsign === 'Admin')
                || members.find(m => isPersonAccount(m.publicKey, m.isTreasury))
                || members[0];
        }
        if (genesisMember) {
            let invite: ReturnType<typeof adminGenerateInvite>;
            try {
                invite = adminGenerateInvite(genesisMember.publicKey, genesisType, undefined, issuedBy, vouchAmount);
            } catch (e) {
                if (respondVoucherRefusal(ctx, e) || respondProfileRefusal(ctx, e)) return;
                throw e;
            }
            if (invite) {
                logger.security('ADMIN', `Seed invite generated: ${inviteLogTag(invite.code)} [${genesisType}] issued by ${issuedBy}`, { issuedBy, inviteTag: inviteLogTag(invite.code), type: genesisType, authRole: role });
                const tierLabels: Record<string, string> = { standard: '🥚 Newcomer', trusted: '🏠 Resident', ambassador: '🏛️ Steward', elder: '⛰️ Elder' };
                ctx.body = {
                    success: true,
                    code: invite.code,
                    type: genesisType,
                    tierLabel: tierLabels[genesisType],
                    message: `${tierLabels[genesisType]} invite generated`,
                    ...(invite.vouchAmount ? { vouchAmount: invite.vouchAmount } : {}),
                };
                return;
            }
        }
        ctx.status = 400;
        ctx.body = { error: 'Could not generate invite — try from the Invite tab' };
        return;
    }

    // Fresh node — seed a genesis admin account
    const crypto = await import('node:crypto');
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    // Use raw public key bytes as hex for the publicKey identifier
    const pubKeyDer = crypto.createPublicKey(publicKey).export({ type: 'spki', format: 'der' });
    const pubKeyHex = pubKeyDer.subarray(-32).toString('hex');

    seedGenesisMember(pubKeyHex, 'Admin');
    let invite: ReturnType<typeof adminGenerateInvite>;
    try {
        invite = adminGenerateInvite(pubKeyHex, genesisType, undefined, issuedBy, vouchAmount);
    } catch (e) {
        if (respondVoucherRefusal(ctx, e) || respondProfileRefusal(ctx, e)) return;
        throw e;
    }
    if (!invite) {
        ctx.status = 500;
        ctx.body = { error: 'Failed to generate seed invite' };
        return;
    }

    logger.security('ADMIN', `Seed invite generated: ${inviteLogTag(invite.code)} [${genesisType}] issued by ${issuedBy}`, { issuedBy, inviteTag: inviteLogTag(invite.code), type: genesisType, authRole: role });
    ctx.body = {
        success: true,
        code: invite.code,
        type: genesisType,
        message: 'Genesis member created + seed invite generated',
        ...(invite.vouchAmount ? { vouchAmount: invite.vouchAmount } : {}),
    };
});


// ===================== IDENTITY API =====================

router.post('/api/local/update-identity', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const { callsign, lat, lng, communityName, contactEmail, contactPhone } = (ctx as any).requestBody || {};

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can change its name, place or contact details')) return;

    // Only the fields sent, merged into the file as it is now: a copy read before the wait above would undo whatever
    // another request wrote meanwhile (two-factor setup, a password change).
    const updates: Partial<LocalConfig> = {};
    if (callsign !== undefined) updates.callsign = (callsign || '').slice(0, 20);
    // The node's own name is a name too (core name-box.ts): a new one that is an invite or a web address is refused,
    // read whole, before anything is written. The one already stored is never refused for being one.
    const nameNotAName = typeof callsign === 'string' && callsign !== (getLocalConfig().callsign ?? '') ? notANameIn(callsign) : null;
    if (nameNotAName) {
        ctx.status = 400;
        ctx.body = { error: notANameWords(nameNotAName), code: CALLSIGN_LINK_CODE };
        return;
    }
    if (lat !== undefined && lng !== undefined && lat !== null && lng !== null) {
        const parsedLat = parseFloat(lat);
        const parsedLng = parseFloat(lng);
        if (!isNaN(parsedLat) && !isNaN(parsedLng)) {
            updates.location = { lat: parsedLat, lng: parsedLng };
        }
    }
    if (communityName !== undefined) updates.communityName = cleanLabel(communityName, 60) ?? null;
    if (contactEmail !== undefined) updates.contactEmail = (contactEmail || '').slice(0, 100) || null;
    if (contactPhone !== undefined) updates.contactPhone = (contactPhone || '').slice(0, 30) || null;
    const before = getLocalConfig();
    const nameBefore = before.communityName;
    updateLocalConfig(updates);
    // An admin's change of what the community is called or how it is reached is told to the owners (design case 18 §7),
    // in the server's words: never the old or new name, callsign or contact.
    if ((ctx.state as any)?.adminRole === 'admin') {
        const actor = String((ctx.state as any).actor ?? 'admin');
        const tell = (detail: string) => noteSecurityEvent({ key: 'sec.settings', detail, actor, actorRole: 'admin' });
        if (updates.communityName !== undefined && updates.communityName !== before.communityName) tell(OWNER_ALERT_WORDS.communityRenamed);
        if (updates.callsign !== undefined && updates.callsign !== (before.callsign ?? '')) tell(OWNER_ALERT_WORDS.callsignChanged);
        if ((updates.contactEmail !== undefined && updates.contactEmail !== (before.contactEmail ?? null))
            || (updates.contactPhone !== undefined && updates.contactPhone !== (before.contactPhone ?? null))) tell(OWNER_ALERT_WORDS.contactsChanged);
    }
    // A community named (or renamed) after its server started is listed at once, not at the next timed push.
    if (updates.communityName !== undefined && updates.communityName !== nameBefore) communityNameSaved();
    ctx.body = { success: true };
});

// Public community info: no key and no password (everything under /api/local/ skips the signature middleware), and the
// directory lists every community's web address. So each contact is said here only when its owner turned on publishing
// it (the directory's switches, off unless turned on), and null otherwise; the owner's screens read both from the admin
// route /api/local/admin/diagnostics. Not cached, so a contact turned off stops showing at once.
router.get('/api/local/community-info', async (ctx) => {
    const config = getLocalConfig();
    const published = getNodeConfig();
    ctx.set('Cache-Control', 'no-store');
    ctx.body = {
        communityName: config.communityName || config.callsign || 'BeanPool Community',
        contactEmail: published.publishContactEmail ? config.contactEmail || null : null,
        contactPhone: published.publishContactPhone ? config.contactPhone || null : null,
        callsign: config.callsign || null,
    };
});

/**
 * Record one onboarding step the server cannot see for itself.
 *
 * Steps 3 and 4, and the join's notifications screen after them, happen entirely on the
 * device — a screen drawn, a choice made, a way back kept — and leave no row behind. If they
 * are not counted as they happen they are gone, which is why they are the only
 * client-reported events in the funnel.
 *
 * NOT under `/api/local/`, and that placement is the authentication. Everything below
 * `/api/local/` is bypassed by the global requireSignature middleware; a POST to
 * `/api/funnel-event` is not, so it arrives with an Ed25519 signature over
 * method+path+timestamp+nonce+body, checked for freshness and single-use nonce, so a
 * request cannot be replayed to move them twice. It asks for a key, not a membership: the
 * count keeps no key (M2) and only the phone knows a step was its first, so a key with no
 * row here may count a step too, one of the five allowlisted in @beanpool/core
 * (CLIENT_FUNNEL_EVENTS), and nothing else (test-strangers-cant-write lists it as a write a
 * stranger may make, with that reason).
 *
 * The caller's public key is checked by that middleware and then deliberately dropped: the
 * counter table has no column for it (M2). Knowing four people abandoned the protection
 * screen is the point; knowing which four is not.
 */
router.post('/api/funnel-event', async (ctx) => {
    if (!rateLimit(ctx, 'funnel-event')) return;
    const { event, variant } = (ctx as any).requestBody || {};

    // Allowlisted rather than passed through (core's clientFunnelReport). The counted events
    // include the invite outcomes, which the server records itself from what actually happened —
    // accepting those from a client would let a member post their own "invite_failed" and quietly
    // rewrite this node's rejection rate. The variant is bounded because it becomes part of a
    // primary key, and the notification steps take only their per-person forms (once, once:on,
    // once:later, once:no), so every row they make is one of the owner's four numbers.
    const report = clientFunnelReport(event, variant);
    if (!report) {
        ctx.status = 400;
        ctx.body = { error: word('Unknown onboarding event') };
        return;
    }

    recordFunnelEvent(report.event, report.variant);
    ctx.body = { success: true };
});

// ===================== DASHBOARD API =====================

// The identity is public, as /api/local/status makes it, and libp2p its peer id. The peer links are for this node's admins
// only (GET /api/local/connectors, below). A caller that sends no admin credential gets the identity; one that sends a
// credential has it checked as any admin route does, and is refused if it doesn't open one.
router.get('/api/local/dashboard', async (ctx) => {
    const config = getLocalConfig();
    const node = getP2PNode();
    const identity = {
        peerId: node?.peerId?.toString() || 'unknown',
        callsign: config.callsign,
        location: config.location,
        joinedAt: config.joinedAt,
    };

    if (!(await checkAdminAuth(ctx as any))) {
        if (!(ctx.body as any)?.notSignedIn) return;
        ctx.status = 200;
        // Anyone gets the location as /api/local/status gives it (config/community-place.ts: ~1 km with "Share Location &
        // Radius" on, null with it off); an owner or admin gets it exact below, because the settings form edited it from
        // this answer (static/settings.js data.identity).
        ctx.body = { identity: { ...identity, location: placeAs(config.location, placeShownTo({ ownerOrAdmin: false })) } };
        return;
    }
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can see its peer links')) return;
    ctx.body = { identity, connectors: getConnectors() };
});

// ===================== CONNECTOR API =====================

// Which peers are blocked, with their addresses, the credit extended to each, the trust levels and the links' errors:
// the community's federation posture, so admin only, as the routes that change it are (#1564 review NB3).
router.get('/api/local/connectors', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can see its peer links')) return;
    ctx.body = getConnectors();
});

router.post('/api/local/connectors', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const config = getLocalConfig();
    const { address, trustLevel, callsign, enabled, publicUrl } = (ctx as any).requestBody || {};

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can change its peer links')) return;

    if (!address) {
        ctx.status = 400;
        ctx.body = { error: 'Address is required' };
        return;
    }

    // Two levels (design case 19 D4): a standby's main server is pinned from its shell (beanpool pair), never here.
    const validTrustLevels: TrustLevel[] = ['peer', 'blocked'];
    if (trustLevel !== undefined && trustLevel !== null && !validTrustLevels.includes(trustLevel)) {
        ctx.status = 400;
        ctx.body = {
            error: trustLevel === 'mirror'
                ? "There is no mirror link: a standby's main server is paired from the standby's shell (beanpool pair). Nothing was changed."
                : 'trustLevel is peer or blocked. Nothing was changed.',
            trustLevels: validTrustLevels,
        };
        return;
    }
    const level: TrustLevel = trustLevel ?? 'peer';

    // THE PEER'S PUBLIC URL, which the operator may now supply instead of having one guessed from the address.
    //
    // It matters more than it looks. On a cross-node purchase the seller decides which community the buyer
    // belongs to from `buyerHomeNode` or, failing that, from THIS field on its connector record — and a bad
    // value there is recorded against the visitor as their home community, which is what "charge home" depends
    // on. It is also the peer's entry in the CORS allowlist (`getPeerOrigins`), and what step 4 will dial to
    // pull a peer's listings. A guess derived from a libp2p multiaddr cannot know the HTTPS port, so the
    // operator has to be able to say.
    //
    // Normalised to a bare origin: anything with a path, query or trailing slash would silently fail to match
    // an Origin header, and the CORS comparison is by exact string.
    let normalisedPublicUrl: string | undefined;
    if (publicUrl !== undefined && publicUrl !== null && publicUrl !== '') {
        if (typeof publicUrl !== 'string') {
            ctx.status = 400;
            ctx.body = { error: 'publicUrl must be a string' };
            return;
        }
        let parsed: URL;
        try {
            parsed = new URL(publicUrl.trim());
        } catch {
            ctx.status = 400;
            ctx.body = { error: 'publicUrl must be a valid URL, e.g. https://riverside.example.org:8450' };
            return;
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            ctx.status = 400;
            ctx.body = { error: 'publicUrl must be http or https' };
            return;
        }
        normalisedPublicUrl = `${parsed.protocol}//${parsed.host}`;
    }

    const isEnabled = enabled !== undefined ? Boolean(enabled) : undefined;
    const connector = addConnector(address, level, callsign, normalisedPublicUrl, isEnabled);
    ctx.body = { success: true, connector };
});

router.post('/api/local/connectors/connect', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const config = getLocalConfig();
    const { address } = (ctx as any).requestBody || {};

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can change its peer links')) return;

    if (!address) {
        ctx.status = 400;
        ctx.body = { error: 'Address is required' };
        return;
    }

    const success = await connectToAddress(address);
    ctx.body = { success };
});

/**
 * Set (or clear) the credit cap this community extends to a peer — #143, and the last thing standing between
 * the settlement code and a real cross-node trade.
 *
 * `settlementCapacity` fail-closes on `cap === null` with "An operator needs to choose a limit in Settings
 * first", and there was no way to choose one: `setConnectorCreditCap` was reachable from nothing but its own
 * tests. So every cross-node purchase on every deployed node refused with a message pointing at a control that
 * did not exist. Same shape as the federation flags missing from compose — built, tested, unreachable.
 *
 * CLEARING MUST BE DELIBERATE, which is why an ABSENT `cap` is a 400 rather than a clear. Clearing is a real
 * operator action (the fastest way to stop honouring a peer's purchases without severing discovery, Rule 6),
 * but it also refuses every future settlement with that peer — so a client that simply forgot the field, or
 * dropped it in a truncated body, must not be able to freeze a trading relationship by omission. `null` clears;
 * missing is a mistake.
 */
router.post('/api/local/connectors/credit-cap', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const config = getLocalConfig();
    const body = (ctx as any).requestBody || {};
    const { address } = body;

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can set a peer credit cap')) return;

    if (!address) {
        ctx.status = 400;
        ctx.body = { error: 'Address is required' };
        return;
    }

    if (!('cap' in body)) {
        ctx.status = 400;
        ctx.body = { error: 'cap is required — send a number to set a limit, or null to clear it' };
        return;
    }

    // Only `null` clears. `undefined` cannot arrive over JSON, and a string would otherwise reach
    // setConnectorCreditCap's Number.isFinite check as a throw when a 400 is the honest answer.
    const raw = body.cap;
    let cap: number | null;
    if (raw === null) {
        cap = null;
    } else if (typeof raw === 'number') {
        cap = raw;
    } else {
        ctx.status = 400;
        ctx.body = { error: 'cap must be a number, or null to clear it' };
        return;
    }

    try {
        const connector = setConnectorCreditCap(address, cap);
        if (!connector) {
            ctx.status = 404;
            ctx.body = { error: 'No connector with that address' };
            return;
        }
        logger.info('P2P', `[Connectors] Credit cap for ${address} ${cap === null ? 'cleared' : `set to ${cap}`} by operator`);

        // #143 step 3 — setting a cap is the deliberate act that enables settlement with a peer, so the
        // link enterprise appears at the same moment (docs/federation-connector.md §7). One decision
        // rather than two, and no way to end up settling with a peer that has no visible home and nobody
        // accountable for it.
        //
        // Reconcile rather than create-this-one: same convergent call the boot path uses, so there is one
        // definition of "which peers have links" instead of two that can disagree.
        //
        // A link failure must NOT fail the cap. The cap is what gates settlement and the operator's
        // request was to set it; the enterprise is the visible home for it. Reported in the response so a
        // silent half-success is impossible.
        let linkError: string | undefined;
        if (cap !== null) {
            try {
                reconcileFederationLinks(createTreasury);
            } catch (e: any) {
                linkError = e?.message || 'Could not create the link enterprise for this peer';
                logger.error('P2P', `[Link] Cap set for ${address} but link creation failed: ${linkError}`);
            }
        }

        const peerId = peerIdFromAddress(connector.address);
        ctx.body = {
            success: true, address, creditCap: connector.creditCap ?? null,
            link: peerId ? getFederationLink(peerId) : null,
            ...(linkError ? { linkError } : {}),
        };
    } catch (e: any) {
        // A negative or non-finite cap. Rejected rather than coerced, so an operator's mistake is visible
        // instead of quietly becoming a limit they did not choose.
        ctx.status = 400;
        ctx.body = { error: e?.message || 'Invalid credit cap' };
    }
});

/**
 * The link enterprises, one per capped peer (#143 step 3).
 *
 * A MEMBERS' read (FED-10, https-server.ts MEMBERS_ONLY_READS_EXACT): it was public, but balances are members'
 * business (Marty, 2026-09-28), and a stranger read every capped link's balance here. §7: "Members see the energy
 * balance, on the link's card" — "we have
 * delivered 480 beans of work to Byron and had none back" is a governance-grade fact about a community's
 * own economy, and the thing that makes anyone call a favour in. Hiding it behind the admin password would
 * keep a community from seeing its own position, which is the failure mode the operator-only alternative
 * was rejected for.
 *
 * Carries no peer ADDRESS and no credit cap — the peer id and callsign are what a member needs to read the
 * card, and the address is operator configuration.
 */
router.get('/api/federation/links', async (ctx) => {
    ctx.body = {
        links: listFederationLinks().map(l => ({
            peerId: l.peerId,
            treasuryPubkey: l.treasuryPubkey,
            name: l.name,
            energyBalance: l.energyBalance,
            treasuryBalance: l.treasuryBalance,
            commissionCeiling: l.commissionCeiling,
            createdAt: l.createdAt,
        })),
    };
});

/**
 * The communities a listing can be aimed at (#143 step 4).
 *
 * Public, because it is a compose-time read: a member choosing "named communities" needs the list to pick
 * from. Returns only peers we actually settle with — a capless peer would promise discovery into a community
 * no purchase could complete from.
 *
 * Peer IDS, not addresses. The id is what the trust relationship and the bridge are keyed on; an address is
 * operator configuration that changes when a host moves, and a listing outlives that.
 */
router.get('/api/federation/reachable-peers', async (ctx) => {
    ctx.body = { peers: reachablePeers() };
});

/**
 * Set a link's commissioning ceiling — how much its keeper may commission across the boundary without
 * asking anyone (§7). Admin-gated: this is the safety on step 5, so raising it is an operator act, while
 * SEEING it is public (the route above) because "the ceiling is the safety, and it must be visible
 * alongside the balance".
 */
router.post('/api/local/federation/links/ceiling', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const config = getLocalConfig();
    const body = (ctx as any).requestBody || {};
    const { peerId } = body;

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can set a commissioning ceiling')) return;
    if (!peerId || typeof peerId !== 'string') {
        ctx.status = 400;
        ctx.body = { error: 'peerId is required' };
        return;
    }
    // An absent ceiling is 0, never "no limit" — same reasoning as the credit cap, where unset means
    // refuse. A missing field here is a mistake, not a request to remove the safety.
    if (typeof body.ceiling !== 'number') {
        ctx.status = 400;
        ctx.body = { error: 'ceiling must be a number — there is no unlimited value, use 0 to stop commissioning' };
        return;
    }

    try {
        const link = setCommissionCeiling(peerId, body.ceiling);
        if (!link) {
            ctx.status = 404;
            ctx.body = { error: 'No federation link for that peer — a link appears when the peer is given a credit cap' };
            return;
        }
        logger.info('P2P', `[Link] Ceiling for ${peerId.slice(-8)} set to ${body.ceiling} by operator`);
        ctx.body = { success: true, link };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: e?.message || 'Invalid commissioning ceiling' };
    }
});

router.post('/api/local/connectors/disconnect', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const config = getLocalConfig();
    const { address } = (ctx as any).requestBody || {};

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can change its peer links')) return;

    if (!address) {
        ctx.status = 400;
        ctx.body = { error: 'Address is required' };
        return;
    }

    await disconnectFromAddress(address);
    ctx.body = { success: true };
});

router.post('/api/local/connectors/remove', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const config = getLocalConfig();
    const { address } = (ctx as any).requestBody || {};

    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, OWNER_OR_ADMIN, 'Only an owner or admin of this node can change its peer links')) return;

    if (!address) {
        ctx.status = 400;
        ctx.body = { error: 'Address is required' };
        return;
    }

    await disconnectFromAddress(address);
    const removed = removeConnector(address);
    ctx.body = { success: removed };
});

// ===================== RESET =====================
// No route wipes the node (design case 18, A1): POST /api/local/reset is gone, for every credential. Starting again is
// the server's own: stop, move data/local-config.json aside (settings only) or remove ./data (the whole community).

// ===================== COMMUNITY API (PUBLIC) =====================

router.get('/api/community/info', async (ctx) => {
    // The per-member transaction count is only for the verified signer. An unverified X-Public-Key header
    // or ?publicKey= gets the node-wide figures, like any anonymous caller. The node-wide counts are cached for a few
    // seconds (state-engine communityCountsCached): this read is exempt from the gateway's usual buckets (a peer protocol
    // read), and ran three full-table counts on every hit (DoS review F4).
    const actor = ctx.state.actor as string | undefined;
    const body = {
        // The counts (members, listings, trades) to a reader who reads as a member, and to anyone else only with "Share
        // Member Count" on (state-engine publicFiguresShownTo, risk 10). The ETag below is of the reader and this answer.
        ...communityInfoShown(getPublicCommunityInfo(actor), publicFiguresShownTo(actor)),
        // Request binding (@beanpool/core request-signing.ts): this server verifies format 2, so an app signs its
        // requests here for the host it connects to. A server that doesn't say gets the old format. `addresses`: this
        // community's own names (engine/own-addresses.ts), public by nature; empty on a node that knows none.
        // A poll here can offer a typed Other (engine/poll-other.ts): an app asks the maker only where the node says.
        pollOther: true,
        requestSigning: REQUEST_SIGNING_VERSION,
        addresses: publishedAddresses(),
        // Lost-name L4: where the community lives now (one of `addresses`, or null: it can send nothing to another
        // community then), and the BeanPool names it had before, still accepted (so never a lost one) but never an
        // address to send an app to. The web app opened at one of those says the community has moved, with a plain link
        // to `primaryAddress`.
        primaryAddress: primaryAddress(),
        formerAddresses: formerAddresses(),
        // Said so an app can tell this answer from an older server's, which lists a lost name among its former ones: without
        // it an app takes no name that is only a former one as this community's (@beanpool/core community-homes.ts).
        formerExcludesLost: true,
        // Where the 🏘️ Local community sheet's Start a community leads (config/start-community.ts): beanpool.org's page
        // unless an owner named their own.
        startCommunityUrl: getStartCommunityUrl(),
        // The global community the web app's Settings links on a local community (config/global-community.ts): ours
        // unless the operator names another, absent when they switched it off.
        globalCommunityUrl: getGlobalCommunityUrl() ?? undefined,
        // Where members' copies go (config/recovery-copies.ts, vault rethink VR2): `vault`, `server` or `none`. The apps
        // read it where a copy is made; an app from before it ignores it.
        recoveryCopies: recoveryCopies(),
        // Lights-out (services/lights-out.ts publicLightsOut, design §2.1 item 2): whether the hall is open here, at what
        // address, how old the record is, and where phones go home to (`{ on: false, home }` while off). Always present on a
        // node that knows lights-out, so the phone tells it from an older one (absent).
        lightsOut: publicLightsOut(),
    };
    // A tag of the reader and the answer, so an app asking again for what it holds gets a 304 (slice L0). Never shared:
    // a signer's answer carries their own count, and nobody's needs an edge (the counts are cached here already). The JSON
    // is made once, tagged and sent as it is: handed the object, Koa made it again (review of #2558, test-api-compression §7).
    const json = JSON.stringify(body);
    const etag = `W/"info-${crypto.createHash('sha256').update(`${actor ?? ''}\n${json}`).digest('hex').slice(0, 24)}"`;
    ctx.set('ETag', etag);
    ctx.set('Cache-Control', READER_CACHE_CONTROL);
    const inm = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
    if (inm && inm.split(',').some((t: string) => t.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''))) {
        ctx.status = 304;
        return;
    }
    ctx.type = 'application/json';
    ctx.body = json;
});

/**
 * The signed member's own standing here (G3): whether they are on probation, until when and what is left of today's
 * limits, and whether they are muted, so the app can explain a limit before the member meets it. Not on the public
 * allowlist: it is one member's own state, for them only.
 */
router.get('/api/community/me', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // The gated-read gate's own test, whatever ENFORCE_READ_AUTH says (passesReadGate): the old key of a member being
    // re-keyed reads nothing here, nor does a visitor, which has no standing here to read. A suspended member reads their
    // own, as their messages and trades.
    if (!passesReadGate(actor)) {
        ctx.status = 403;
        ctx.body = { error: word('Read access requires a member identity') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    // `features`: the reader's own effective set (config/features-for.ts), today the node's, as /api/community/info says.
    // Beside it, never in it, who decides a removal, to a reader who reads as a member (removalDeciderFor, slice J3).
    const removalRule = removalDeciderFor(actor);
    ctx.body = {
        publicKey: actor, profile: getNodeProfile(), probation: probationSummary(actor), mute: muteOf(actor), area: readMemberArea(actor),
        features: featuresFor(actor),
        ...(removalRule ? { removalDecider: removalRule } : {}),
        // Whether the rule on what the admins can see applies to them, and since when: a new `confirmedAt` is a new
        // confirmation, so the app shows its card again (engine/community-health.ts confirmationOf).
        ...confirmationOf(actor),
        // The keys a re-key replaced with this one, newest first, and whether this key has confirmed each (engine/key-succession.ts):
        // the phone asks its member to confirm an unattested one (line-display design §5, §6).
        rekeyedFrom: rekeyedFromOf(actor),
    };
});

/**
 * The signed member's new key confirms that a re-key's old key was theirs (group chats, line-display design §5): the
 * succession statement core makeKeySuccession makes, `{ oldPubkey, at, sig }`. 201 once; 404 unless `oldPubkey` was
 * re-keyed to the signer; 400 if the statement does not verify; 409 once set, which never changes.
 */
router.post('/api/community/me/key-succession', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    const answer = recordKeySuccession(actor, (ctx as any).requestBody);
    ctx.set('Cache-Control', 'private, no-store');
    ctx.status = answer.status;
    ctx.body = answer.body;
});

/**
 * The signed member sets or clears their own coarse area (G4, engine/member-area.ts): `{ lat, lng }` sets it, rounded
 * to 0.1° before anything is written; `{ lat: null, lng: null }` clears it. Only ever the signer's own: the actor comes
 * from the signature, and a body naming anyone else is refused by the signature check before this runs.
 */
router.post('/api/community/me/area', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    const { lat, lng } = (ctx as any).requestBody || {};
    const clear = lat === null && lng === null;
    // A pruned account is no longer in the community (its area was cleared with it), so it can't set a new one; clearing
    // is never refused here to anyone with a member's row. (Over HTTP a pruned account doesn't get this far: the
    // signature middleware refuses everything it signs, https-server.ts CLOSED_ACCOUNT_REFUSAL.) A visitor's row is
    // refused as a key with no row is (getActingMember): it has no place on the People list to set.
    const member = getActingMember(actor);
    if (!member || (member.status === 'pruned' && !clear)) {
        ctx.status = 403;
        ctx.body = { error: word('Only a member of this community can set an area here') };
        return;
    }
    if (!clear && !isPoint(lat, lng)) {
        ctx.status = 400;
        ctx.body = { error: word('Send lat (-90 to 90) and lng (-180 to 180) as numbers to set your area, or both as null to clear it.') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { success: true, area: setMemberArea(actor, clear ? null : { lat, lng }) };
});

/**
 * Where anyone can join in a minute (`openMembership`, the global node), the whole directory is never read: a stranger
 * finds people by name, by key or nearest a point, as both apps already do there (DESIGN-global-member-privacy-fable.md
 * §3). True, and 403 `members_on_demand` answered, when that is so: before any row is read or any room is asked for
 * under the heavy-read cap. Off (a local community), false, and the read goes on exactly as before.
 */
const MEMBERS_ON_DEMAND_CODE = 'members_on_demand';
const MEMBERS_ON_DEMAND_ERROR = word('On this community people are found by name or by key, not listed whole');
function refusedWholeDirectory(ctx: any, error = MEMBERS_ON_DEMAND_ERROR): boolean {
    if (!getProfileSwitches().openMembership) return false;
    ctx.status = 403;
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { error, code: MEMBERS_ON_DEMAND_CODE };
    return true;
}

/**
 * A point on a People list (G4): parsed, and allowed only to a signed member, whatever ENFORCE_READ_AUTH says, because
 * the distances are worked out from members' areas. Answers the request itself and returns undefined when it may not go
 * on. Before the ETag, so garbage is a 400 and never a 304.
 */
function peoplePoint(ctx: any): Point | null | undefined {
    const point = parsePoint(ctx.query);
    if (!point.ok) {
        ctx.status = 400;
        ctx.body = { error: point.error };
        return undefined;
    }
    if (!point.value) return null;
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Distances to people need a signed request') };
        return undefined;
    }
    // Only a reader who reads as a member (readsAsMember): a pruned or self-deleted account keeps its row and can still
    // sign, but it is no longer in the community; a suspended member, while that lasts, and a visitor see what a
    // non-member sees.
    if (!readsAsMember(actor)) {
        ctx.status = 403;
        ctx.body = { error: word('Read access requires a member identity') };
        return undefined;
    }
    return point.value;
}

router.get('/api/community/health', async (ctx) => {
    // `flags` is the node's fraud and moderation analysis — wash-trading findings, sybil-ring
    // findings, delinquency, and the PUBLIC KEYS of every member involved. This route is in
    // PUBLIC_READ_EXACT, so all of that was served unauthenticated to anyone who could reach
    // the node, and re-sent to every phone every 30 seconds by the header's health ping:
    // 1552 of the payload's 2048 bytes on the test node, which no client has ever read.
    //
    // The fleet manager — the only thing that displays flags — reads them from
    // POST /api/local/admin/data, which calls getCommunityHealth() in-process behind
    // checkAdminAuth. Nothing changes for it.
    //
    // So this read never computes them (getPublicCommunityHealth): it ran the whole fraud analysis on every hit, and
    // threw it away, with no throttle in front of it. Its table counts are cached for a few seconds (DoS review F4).
    //
    // An app that names its platform (X-BeanPool-App, app-version-counts.ts) gets that platform's floor as `minAppVersion`:
    // the number its banner reads (apps/native GlobalHeader, utils/app-version.ts evaluateUpdate), so a floor set for one
    // platform (MIN_APP_VERSION_IOS / _ANDROID) shows its "required" banner in the grace window before the full-screen
    // update. Anything else (an older app, the web app, a monitor) can't say which kind of phone it is on, and gets the
    // lower of the two platforms' floors (getUnnamedAppFloor): MIN_APP_VERSION, as always, unless both platforms have
    // been raised past it.
    // `lightsOut`: as /api/community/info carries it (services/lights-out.ts publicLightsOut): the phone's health ping is how
    // it learns the hall opened, or closed and where home is (design §2.5).
    //
    // The member, listing and trade totals, the activity and the watchdog's report as the reader may read them
    // (state-engine getPublicCommunityHealthFor, risk 10): whole to a member; to anyone else only as the owners' "Share
    // Member Count" and "Share Node Health & Version" allow. Not kept by any shared cache, as it differs by reader.
    const actor = ctx.state.actor as string | undefined;
    const health = { ...getPublicCommunityHealthFor(actor), lightsOut: publicLightsOut() };
    ctx.set('Cache-Control', 'private, no-store');
    const app = parseAppVersionHeader(ctx.get(APP_VERSION_HEADER));
    ctx.vary(APP_VERSION_HEADER);
    ctx.body = app ? { ...health, minAppVersion: getPlatformFloor(app.platform) } : health;
});

/** The membership probe's refusal of an unsigned request (401) and of one signed by another key (403). */
const MEMBERSHIP_PROBE_UNSIGNED = 'Ask this signed by the key you are asking about: a community tells only that key whether it is one of its members.';
const MEMBERSHIP_PROBE_NOT_YOURS = 'A community tells only the key itself whether it is one of its members.';

// Lightweight membership probe — returns whether a public key is a registered member or recovering.
// A visitor's row (isVisitorKey: a key someone sent a message or Beans to, or a member of another community) is no
// member: the apps read `isMember: false` as "join here", and joining with an invite or through the open door makes
// that same row a member's (engine/members.ts registerMemberInternal).
//
// `standing`, to a member: 'suspended' while their account is suspended or disabled, else 'member', by the test POST
// /api/mail/send takes a line across by (readsAsMember), and in Home's own words for it (routes/home-answer.ts). A suspended
// member is still a member (`isMember`: the apps read false as "join here", and it keeps its Beans, deals and chats), but no
// member for writing: it answers in the direct chats it has, and its server refuses a line across and a new chat. Message
// reads it (the apps' message-anyone.ts), so it never opens a chat that can't be written in.
//
// Answered only to a request signed by the key it asks about, on every node, the global one included (multi-community
// review F3, 2026-10-01). One key is a person's on every community, and members see each other's keys: answered to
// anyone, the probe let whoever holds a key ask every community whether that person is in it, and watch a recovery. An
// unsigned request is refused 401 and one signed by another key 403, the same whatever the key is, so the refusal says
// nothing about it. The apps only ever ask about their own key and sign the probe with it (native membership-probe.ts and
// db.ts fetchNodeCallsign, the web app's lib/api.ts request and lib/web-join.ts), and read a refusal as no answer.
router.get('/api/community/membership/:publicKey', async (ctx) => {
    ctx.set('Cache-Control', 'private, no-store');
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: MEMBERSHIP_PROBE_UNSIGNED, code: 'signature_required' };
        return;
    }
    // The signer is in the member table's spelling (lower case); the key asked about is read the same way.
    if (provenKeySpelling(ctx.params.publicKey) !== actor) {
        ctx.status = 403;
        ctx.body = { error: MEMBERSHIP_PROBE_NOT_YOURS, code: 'not_your_key' };
        return;
    }
    const member = getMember(actor);
    if (member && !isVisitorKey(member.publicKey)) {
        // The key's own signer: its name too (the web app adopting its own, lib/member-name.ts; the phone's restore,
        // native db.ts fetchNodeCallsign).
        ctx.body = { isMember: true, callsign: member.callsign, standing: readsAsMember(actor) ? 'member' : 'suspended' };
    } else {
        ctx.body = {
            isMember: false,
            callsign: null,
            isRecovering: false,
            recoveryStatus: null
        };
    }
});

router.get('/api/community/members', async (ctx) => {
    // With `lat` and `lng`: each person's distance in whole km from their coarse area, nearest first (G4).
    // The point is in the querystring, which the viewer signature below already hashes.
    const point = peoplePoint(ctx);
    if (point === undefined) return;
    // Every member's whole card, bio and all, in one answer: never where anyone can join in a minute.
    if (refusedWholeDirectory(ctx)) return;
    // Contact details follow each member's choice (contactVisibleTo), so two members asking for this URL get
    // different bodies. The viewer is the verified signer only, and it goes into the ETag together with whether
    // they are a member, who has added them as a friend and who they have a trade with: being added, joining or
    // requesting a trade changes what they may see without changing any member row, so the members version
    // alone would confirm a stale copy with a 304.
    // Of the people who added them, only those whose adding shows them something: a stored contact for Friends only.
    // Who added you is theirs to know, not yours (the list shows nothing for anyone else), and every one of them in
    // the hash moved the ETag over an identical body, which named the one who did, recomputed for each member in turn.
    const viewer = contactViewer(ctx.state.actor as string | undefined);
    const friendsShowing = viewer.addedBy.size === 0 ? [] : (db.prepare(
        `SELECT f.owner_pubkey AS pk FROM friends f JOIN members m ON m.public_key = f.owner_pubkey
         WHERE f.friend_pubkey = ? AND m.contact_visibility = 'friends' AND m.contact_value IS NOT NULL AND m.contact_value != ''`,
    ).all(viewer.pubkey) as { pk: string }[]).map(r => r.pk).filter(pk => viewer.addedBy.has(pk));
    const viewerSig = crypto.createHash('sha256')
        .update(`${ctx.querystring || ''}:${viewer.pubkey || ''}:${viewer.isMember ? 'member' : 'reader'}`
            + `:${friendsShowing.sort().join(',')}:${[...viewer.tradePartners].sort().join(',')}`)
        .digest('hex').slice(0, 8);
    const etag = `W/"community-members-${getMembersVersion()}-${viewerSig}"`;

    ctx.set('ETag', etag);
    // `private`: this response varies by viewer, so a shared cache must never store it.
    ctx.set('Cache-Control', 'private, max-age=0, must-revalidate');

    const ifNoneMatch = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
    if (ifNoneMatch) {
        const cleanInm = ifNoneMatch.replace(/^W\//, '');
        const cleanEtag = etag.replace(/^W\//, '');
        if (cleanInm === cleanEtag || ifNoneMatch.includes(cleanEtag)) {
            ctx.status = 304;
            return;
        }
    }

    // Built per reader, every member's row in full: the heaviest read of all (15.4 MB and 190 MB of heap at 30,000
    // members), so it waits for room under the heavy-read cap (heavy-reads.ts) or is answered "busy".
    await heavyRead(ctx, 'community-members', () => {
        // People only, by the one rule the count and /api/members read (core isPersonAccount): never the node's system account,
        // an escrow or project wallet, or a treasury, which is a member so it can trade but is no one to message or add (re-walk
        // of 26 Dec 2026, row 8: the web's People list, which reads this route, still listed "System" after #3467).
        // An allowlist, never a spread of the row: the spread sent every member's contact details whatever they
        // chose, the invite code they joined with, and updatedAt (which moves when a moderator mutes someone or
        // an admin freezes their credit) to every reader, and would have sent any column added to the row later.
        // The apps read publicKey, callsign, avatarUrl, joinedAt and status; the rest is public on the profile page.
        const rolesByPubkey = new Map(listNodeRoles().map(r => [r.member_pubkey, r.role]));
        const members = getMembers()
            .filter(m => isPersonAccount(m.publicKey, m.isTreasury))
            .map(m => {
                const showContact = !!m.contactValue && contactVisibleTo(m.publicKey, m.contactVisibility, viewer);
                return {
                    publicKey: m.publicKey,
                    callsign: m.callsign,
                    joinedAt: m.joinedAt,
                    avatarUrl: avatarUrlOf(m.publicKey, m.avatarRef),
                    profileUpdatedAt: m.profileUpdatedAt,
                    bio: m.bio,
                    contactValue: showContact ? m.contactValue : null,
                    contactVisibility: showContact ? m.contactVisibility : null,
                    status: m.status,
                    lastActiveAt: lastActiveForViewer(m.lastActiveAt, m.publicKey),
                    earnedCredit: m.earnedCredit,
                    archetype: m.archetype,
                    nodeRole: rolesByPubkey.get(m.publicKey) ?? null,
                };
            });

        const bodyStr = JSON.stringify(point ? withAreaDistances(members, point.lat, point.lng) : members);

        ctx.status = 200;
        ctx.type = 'application/json';
        ctx.body = bodyStr;
    });
});

/**
 * A new name refused as an invite or a web address (engine/members.ts CallsignNotANameError): 400 `callsign_link`, in the
 * words for what the member sent whole. These routes cut a name to 20 first, and a cut invite link ("https://riverside.ex")
 * no longer says it was an invite. True when it answered.
 */
function respondNotAName(ctx: any, e: unknown, sent: unknown): boolean {
    if (!(e instanceof CallsignNotANameError)) return false;
    const kind = typeof sent === 'string' ? notANameIn(sent) : null;
    const message = kind ? notANameWords(kind) : e.message;
    ctx.status = e.status;
    ctx.body = { error: message, message, code: e.code };
    return true;
}

router.post('/api/community/register', async (ctx) => {
    const { publicKey, callsign } = (ctx as any).requestBody || {};
    if (!publicKey || !callsign) {
        ctx.status = 400;
        ctx.body = { error: 'publicKey and callsign are required' };
        return;
    }
    try {
        const member = registerMember(publicKey, callsign.slice(0, JOIN_NAME_MAX));
        if (!member) {
            ctx.status = 400;
            ctx.body = { error: word('Failed to register member') };
            return;
        }
        ctx.body = { success: true, member };
    } catch (e: any) {
        // An invite or a link as a new name (CallsignNotANameError) is the one refusal it throws: 400 `callsign_link`.
        if (respondNotAName(ctx, e, callsign)) return;
        // registerMember turns every other refusal into null (above); anything else it throws is a server fault, so 500.
        console.error('❌ Server Error registering member:', e);
        ctx.status = 500;
        ctx.body = { error: memberErrorText(e, SERVER_FAULT_TEXT) };
    }
});

// ===================== INVITE API (PUBLIC) =====================

router.post('/api/invite/generate', async (ctx) => {
    // `vouchAmount`: a vouch the invite carries, a voucher's preset from their budget (engine/vouchers.ts); refused with
    // its sentence from anyone else, for any other amount, or for more than is left, before anything is written.
    // `bill`: a bill the invite carries, `{ id?, whatFor, amount_c }` (engine/bills.ts WITH AN INVITE, slice B3): refused in
    // the bills' own status, code and words (a limit's with resetsAt), before anything is written. Whoever joins with the code
    // is its payer. Only on a request the maker signed: it asks someone for Beans in their name.
    const { publicKey, intendedFor, vouchAmount, bill } = (ctx as any).requestBody || {};
    if (!publicKey) {
        ctx.status = 400;
        ctx.body = { error: 'publicKey is required' };
        return;
    }
    if (bill !== undefined && bill !== null && (ctx.state as any).authSig?.signer !== publicKey) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // 20 made a day and 50 unused at once, per member, an owner's or admin's the owners' setting (W-main,
    // engine/writer-bounds.ts), checked once the maker is known to be a member who may invite at all (their 403 below
    // comes first), before anything is written. Where only admins
    // invite (config/door.ts), a member who is no owner or admin is answered 403 `admins_only` before the limit.
    let invite: ReturnType<typeof generateInvite>;
    try { invite = generateInvite(publicKey, intendedFor, () => assertMayMakeInvite(publicKey), undefined, vouchAmount, undefined, undefined, bill); } catch (e) {
        if (e instanceof BillRefusal) return respondBillRefusal(ctx, e);
        if (respondVoucherRefusal(ctx, e) || respondProfileRefusal(ctx, e)) return;
        throw e;
    }
    if (!invite) {
        ctx.status = 403;
        // A member whose account is paused brings nobody in while it lasts (removal by vote S1), and is told so.
        ctx.body = isPausedMember(publicKey)
            ? { error: word('Your account here is paused for now, so you can’t invite anyone.'), code: 'paused' }
            : { error: word('Only registered members can generate invites') };
        return;
    }
    ctx.body = { success: true, invite };
});

// A vouch from a member's profile (engine/vouchers.ts vouchFromProfile; DESIGN-invites-and-names-list-amend2-fable.md §4 Q1,
// Marty's §9): `{ memberPubkey, vouchAmount }` for a first vouch or `{ memberPubkey, raiseTo }` for a raise (the total it ends
// at; DESIGN-invites-vouching-review-fable.md §4, I6), from the signer's own budget, landing at once. The signer is the
// voucher; the body names only the person vouched for. Every rule is checked in the vouch's own transaction.
router.post('/api/vouch', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'no-store');
    try {
        // The member vouched for is told, once the vouch has committed (engine/credit-unlock-tell.ts gaveYouNotice).
        ctx.body = vouchFromProfile(actor, (ctx as any).requestBody || {}, (notice) => tellVoucherNotice(notice, { broadcast, dispatchPushNotification }));
    } catch (e) {
        if (respondVoucherRefusal(ctx, e) || respondProfileRefusal(ctx, e)) return;
        throw e;
    }
});

// The signer's own vouching (any member): whether they are a voucher now, what is left and held, their budget's history,
// the presets, and who vouched for them. Whether the vouch control shows comes from here each time, never a phone's copy.
router.get('/api/vouchers/me', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = myVouching(actor);
});

// A member gives part of their credit line (engine/credit-gift.ts; DESIGN-invites-and-names-list-amend2-fable.md §6, slice
// G1): the Credit line tab beside Beans on Send. GET is what the signer may give now (their own numbers only); POST
// `{ memberPubkey, amount }` gives it, from the room someone gave them. The signer gives, signed with their own key and
// nothing else (the send route's rule); the body names only who receives it. Every rule is checked in the gift's own
// transaction before its first write, and each refusal answers in its own status, code and sentence.
router.get('/api/credit/gift', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = creditGiftOffer(actor);
});
router.post('/api/credit/gift', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor || (ctx.state as any).authSig?.signer !== actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'no-store');
    try {
        ctx.body = giveCreditLine(actor, (ctx as any).requestBody || {}, (notice) => tellVoucherNotice(notice, { broadcast, dispatchPushNotification }));
    } catch (e) {
        if (e instanceof CreditGiftError) {
            ctx.status = e.status;
            ctx.body = { error: e.message, code: e.code };
            return;
        }
        if (respondProfileRefusal(ctx, e)) return;
        throw e;
    }
});

/**
 * The member card a redeem answers with. A new join's is its own. An existing member's, on every node (G9a on the global
 * node; a local community since 2026-10-01), goes only to a request signed by that member's key: the phone re-entering
 * signs its redeem with it and reads its own photo from the card (native utils/db.ts redeemInvite). Anyone else holding a
 * code or a ticket learns only that the key is a member (the redeem's answer), and not its name or face. The membership
 * probe tells no one but the key itself (multi-community review F3).
 */
function redeemedCard(ctx: any, result: { member?: Parameters<typeof publicMemberCard>[0]; alreadyMember?: boolean }, publicKey: string) {
    if (!result.member) return undefined;
    if (result.alreadyMember && !signedByKey(ctx, publicKey)) return undefined;
    return publicMemberCard(result.member);
}

/**
 * Whether this request carries a fresh signature by `publicKey` itself, in the replay-proof scheme the signature
 * middleware checks: the verifier's verdict, or null when it is not signed by that key at all. The two redeem routes
 * skip that middleware (the joiner holds no member key yet) and check it here instead: a redeem must be signed by the key
 * it registers (requireRedeemSignature). The nonce is not spent here: the signature covers the body, so a replay within
 * the window can only repeat what the key's holder asked for (this code, this key, this name), and once that has joined
 * the row is a member's and a replay is answered "already a member".
 */
function redeemSignature(ctx: any, publicKey: string): ReturnType<typeof verifyMemberSignature> | null {
    const signer = ctx.get('X-Public-Key');
    const signature = ctx.get('X-Signature');
    const timestamp = ctx.get('X-Timestamp');
    const nonce = ctx.get('X-Nonce');
    if (!signer || !signature || !timestamp || !nonce || typeof publicKey !== 'string' || signer.toLowerCase() !== publicKey.toLowerCase()) return null;
    // The one verifier (engine/member-signature.ts), in the middleware's window: signed for this community (a redeem
    // signed at another is refused 421 here); one in the old format, bound to none, is refused 426 unchecked (CUT4).
    const signedForHeader = ctx.headers?.[SIGNED_FOR_HEADER.toLowerCase()];
    return verifyMemberSignature({
        pubKeyHex: signer, signature, timestamp, nonce, method: ctx.method, path: ctx.path, body: ctx.rawBody ?? '',
        signedFor: typeof signedForHeader === 'string' ? signedForHeader : null,
    }, { consumeNonce: false });
}

function signedByKey(ctx: any, publicKey: string): boolean {
    return redeemSignature(ctx, publicKey)?.ok === true;
}

/** What an unsigned redeem, or one signed by another key, is answered (401 `redeem_unsigned`). */
const REDEEM_UNSIGNED_ERROR = word('This join must be signed by the key it registers. Update the BeanPool app and try again.');

/**
 * A redeem registers the key it names, so it must be signed by that key (Fable's security review 2026-10-01, LOW 4).
 * Unsigned, anyone holding a code could register someone else's key (a member of another community, copied from its
 * directory) under a name of their choosing: an account that key's holder never asked for and cannot see. Both apps
 * have signed their redeems since the first public release (native utils/db.ts redeemInvite; the web join passes its new
 * key), so no app in the stores sends one unsigned. Answered before the code or ticket is looked at, so it stays unused.
 * Not signed by that key at all: 401 `redeem_unsigned`. Signed by it and refused: the verifier's own answer, as for any
 * signed request (a stale clock, a bad signature, 421 for another community, 426 for the old format: CUT4).
 * Returns false, with the answer set, when refused.
 */
function requireRedeemSignature(ctx: any, joiner: string): boolean {
    const verdict = redeemSignature(ctx, joiner);
    if (verdict?.ok) return true;
    if (verdict) {
        ctx.status = verdict.status;
        ctx.body = verdict.code ? { error: verdict.error, code: verdict.code } : { error: verdict.error };
        return false;
    }
    ctx.status = 401;
    ctx.body = { error: REDEEM_UNSIGNED_ERROR, code: 'redeem_unsigned' };
    return false;
}

/**
 * The key a redeem joins, in the one spelling this community keeps keys in (engine/member-key.ts), or null when the
 * redeem is refused (400 bad_key). The body names the key, and these two routes skip the signature middleware, so a
 * key in capitals was a different key to every lookup: an unsigned redeem naming a member's key that way made a second
 * member row for it, with a name the caller picked. A key already in that spelling is taken as named. One in capitals
 * is taken, lower-cased, only when this request's own signature proves it (signedByKey), as the middleware takes a
 * signer; never when someone else names it. Anything else (a prefix, a suffix, 63 or 65 characters) never.
 */
function redeemKey(ctx: any, publicKey: unknown): string | null {
    if (isMemberKeySpelling(publicKey)) return publicKey;
    const proven = provenKeySpelling(publicKey);
    return proven && signedByKey(ctx, publicKey as string) ? proven : null;
}

function badRedeemKey(ctx: any): void {
    ctx.status = 400;
    ctx.body = { error: BAD_KEY_ERROR, code: BAD_KEY_CODE };
}

router.post('/api/invite/redeem', async (ctx) => {
    const { code, publicKey, callsign } = (ctx as any).requestBody || {};
    if (!code || !publicKey || !callsign) {
        ctx.status = 400;
        ctx.body = { error: 'code, publicKey, and callsign are required' };
        return;
    }

    // One key, one spelling, before anything is looked up or written: the code stays unused.
    const joiner = redeemKey(ctx, publicKey);
    if (!joiner) return badRedeemKey(ctx);
    // Signed by the key it registers, before the code is looked at.
    if (!requireRedeemSignature(ctx, joiner)) return;

    // Invites off (the global node): 404 feature_off, from the feature gate before this route, and from the engine.
    let result: ReturnType<typeof redeemInvite>;
    try { result = redeemInvite(code, joiner, callsign.slice(0, JOIN_NAME_MAX), true); } catch (e) { if (respondNotAName(ctx, e, callsign) || respondProfileRefusal(ctx, e)) return; throw e; }
    if (!result.success) {
        ctx.status = 400;
        ctx.body = result.code ? { error: result.error, code: result.code } : { error: result.error };
        return;
    }
    // For a publicKey that is already a member this answers before the code is checked as used. The public card only:
    // the whole row carried that member's contact details whatever they chose. The apps read avatarUrl. `vouch`: the
    // credit line the invite's vouch gave them (`landed`), or the sentence saying it ended before they joined (`ended`).
    ctx.body = { success: true, member: redeemedCard(ctx, result, joiner), alreadyMember: result.alreadyMember, ...(result.vouch ? { vouch: result.vouch } : {}) };
});

router.post('/api/invite/redeem-offline', async (ctx) => {
    const { ticketB64, publicKey, callsign } = (ctx as any).requestBody || {};
    if (!ticketB64 || !publicKey || !callsign) {
        ctx.status = 400;
        ctx.body = { error: 'ticketB64, publicKey, and callsign are required' };
        return;
    }
    // One key, one spelling, and signed by that key, as /api/invite/redeem above: before the ticket is read, so it
    // stays unused.
    const joiner = redeemKey(ctx, publicKey);
    if (!joiner) return badRedeemKey(ctx);
    if (!requireRedeemSignature(ctx, joiner)) return;
    let result: ReturnType<typeof redeemOfflineTicket>;
    try { result = redeemOfflineTicket(ticketB64, joiner, callsign.slice(0, JOIN_NAME_MAX), true); } catch (e) { if (respondNotAName(ctx, e, callsign) || respondProfileRefusal(ctx, e)) return; throw e; }
    if (!result.success) {
        ctx.status = 400;
        ctx.body = result.code ? { error: result.error, code: result.code } : { error: result.error };
        return;
    }
    // The public card only, as /api/invite/redeem above.
    ctx.body = { success: true, member: redeemedCard(ctx, result, joiner), alreadyMember: result.alreadyMember };
});

// Read-only pre-flight: lets onboarding reject a dud invite at Step 1 (before
// the name/photo/seed ceremony) and greet the invitee with who invited them.
// Never consumes the invite; inviter callsign only returned for valid codes.
// Own rate bucket: this is a public pre-membership endpoint, and behind a
// shared tunnel/proxy IP it must never drain the admin-auth limiter's pool.
const inviteCheckAttempts = new Map<string, { count: number; resetAt: number }>();
router.get('/api/invite/check', async (ctx) => {
    const ip = clientLimiterKey(ctx);
    const now = Date.now();
    if (inviteCheckAttempts.size > 200) {
        for (const [k, v] of inviteCheckAttempts) {
            if (now >= v.resetAt) inviteCheckAttempts.delete(k);
        }
    }
    const entry = inviteCheckAttempts.get(ip);
    if (entry && now < entry.resetAt) {
        if (entry.count >= 30) {
            ctx.status = 429;
            ctx.body = { error: 'Too many attempts. Try again shortly.' };
            return;
        }
        entry.count++;
    } else {
        inviteCheckAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    }
    const code = ((ctx.query.code as string) || '').trim();
    if (!code) {
        ctx.status = 400;
        ctx.body = { error: 'code is required' };
        return;
    }
    const config = getLocalConfig();
    ctx.body = {
        ...checkInvite(code),
        communityName: config.communityName || config.callsign || null,
    };
});

router.get('/api/invite/tree', async (ctx) => {
    const root = ctx.query.root as string | undefined;
    // The whole tree is every member, with the door each came in by. Where anyone can join in a minute, a member reads
    // their own branch only: the people they brought in are theirs to know, as /api/invite/mine says.
    if ((typeof root !== 'string' || root !== ctx.state.actor)
        && refusedWholeDirectory(ctx, word('On this community you see the people you invited, not everyone: ask with root set to your own key'))) return;
    ctx.body = treeForViewer(getInviteTree(root), ctx.state.actor as string | undefined, !root);
});

/**
 * The invite tree as `viewer` may read it (I3): a member who switched "Show who invited me to other members" off is never
 * shown under their inviter to a plain member (state-engine.ts viewerSeesInviterOf: the member themself, an owner or
 * admin and the inviter still see it). In the whole tree they stand as a root of their own, their own branch with them;
 * in someone's branch they and their branch are left out; and no node they are carries their inviter's key (`invitedBy`
 * reads '' for that viewer, as for a member nobody invited). Nothing else changes.
 */
type TreeNode = ReturnType<typeof getInviteTree>[number];
function treeForViewer(nodes: TreeNode[], viewer: string | undefined, wholeTree: boolean): TreeNode[] {
    const sees = inviterVisibilityFor(viewer);
    const detached: TreeNode[] = [];
    const walk = (node: TreeNode): TreeNode => ({
        ...node,
        invitedBy: node.invitedBy && !sees(node.publicKey, node.invitedBy) ? '' : node.invitedBy,
        children: node.children.filter((child) => {
            if (sees(child.publicKey, node.publicKey)) return true;
            if (wholeTree) detached.push(child);
            return false;
        }).map(walk),
    });
    const kept = nodes.map(walk);
    // A detached member's own branch is walked as any other, which may detach more.
    for (let i = 0; i < detached.length; i++) detached[i] = walk(detached[i]);
    return wholeTree ? [...kept, ...detached].sort((a, b) => a.callsign.localeCompare(b.callsign)) : kept;
}

// A member's "Show who invited me to other members" (Settings → Privacy, I3): theirs to read and set, a member's alone.
router.get('/api/profile/privacy', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (!isNodeMember(actor)) {
        ctx.status = 403;
        ctx.body = { error: INVITER_SHOWN_MEMBERS_ONLY_MESSAGE };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { inviterShown: inviterShownOf(actor) };
});

router.put('/api/profile/privacy', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    const { inviterShown } = (ctx as any).requestBody || {};
    if (typeof inviterShown !== 'boolean') {
        ctx.status = 400;
        ctx.body = { error: word('Send inviterShown as true or false.') };
        return;
    }
    if (!isNodeMember(actor)) {
        ctx.status = 403;
        ctx.body = { error: INVITER_SHOWN_MEMBERS_ONLY_MESSAGE };
        return;
    }
    setInviterShown(actor, inviterShown);
    ctx.body = { success: true, inviterShown: inviterShownOf(actor) };
});

// A member's own invites, to that member alone, whatever ENFORCE_READ_AUTH says, as /api/community/me is: an unused code is
// a key to join the node, and a used one says who joined through whom and when. With read auth opted out this list went to
// anyone, unsigned too, unused codes and all. Every reader but the maker gets the same refusal, before any lookup, so it
// says nothing about the key asked about. An invite bound to a names-list entry is among them, so it too reaches its maker
// alone (engine/names-list.ts readBoundInvites), and says which entry only while the maker may read the names list
// (state-engine.ts getInvitesByMember).
router.get('/api/invite/mine/:publicKey', async (ctx) => {
    const { publicKey } = ctx.params;
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (actor !== publicKey) {
        ctx.status = 403;
        ctx.body = { error: word('You may only read your own invites') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { invites: getInvitesByMember(publicKey) };
});

// Revoke an unused invite (invites-vouching I2; Marty, 10 Nov): its maker, or an owner for anyone's, signed. One transaction:
// the vouch its code holds back in the budget, a promised voucher budget ended, the row gone (engine/invites.ts revokeInvite).
// A used code is 409 `invite_used` and nothing moves; anyone else, about a code that exists or not, 404 `no_invite`.
router.delete('/api/invite/:code', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor || (ctx.state as any).authSig?.signer !== actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'no-store');
    try {
        ctx.body = { success: true, ...revokeInvite(actor, ctx.params.code) };
    } catch (e) {
        if (e instanceof InviteRevokeError) {
            ctx.status = e.status;
            ctx.body = { error: e.message, code: e.code };
            return;
        }
        if (respondProfileRefusal(ctx, e)) return;
        throw e;
    }
});

// ===================== PROFILE API (PUBLIC) =====================

router.post('/api/profile/update', async (ctx) => {
    const { avatar, bio, contact, callsign, archetype } = (ctx as any).requestBody || {};
    const activeKey = ctx.state.actor as string | undefined;
    if (!activeKey) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (avatar !== undefined && avatar !== null && avatar !== '') {
        const avatarRefusal = routePhotoValueRefusal(avatar);
        if (avatarRefusal) {
            ctx.status = 400;
            ctx.body = avatarRefusal.kind === 'pixels'
                ? { error: 'avatar_too_big', message: tooManyPixelsText(avatarRefusal) }
                : { error: 'avatar_invalid', message: AVATAR_FORMAT_ERROR };
            return;
        }
    }

    // Funnel: step 2. Asked before the write — afterwards there is no telling a first
    // avatar from a fifth edit — but recorded only once the write has actually landed,
    // below. A taken callsign is a common thing to hit on this very step, and counting
    // here would book an avatar that was never saved, then book it again on every retry.
    const isFirstAvatar = Boolean(avatar) && hasNoAvatarYet(activeKey);

    let profile;
    try {
        profile = updateProfile(activeKey, { avatar, bio, contact, callsign, archetype });
    } catch (e: any) {
        // An invite or a web address as the new name: as this route's other name refusals answer, the code in `error` and
        // the line in `message`. The phone reads `error` to drop a waiting name for good (apps/native/utils/
        // pending-profile-sync.ts nameRefusedForGood), or a name copied from another community is resent at every sync.
        if (e instanceof CallsignNotANameError) {
            ctx.status = e.status;
            ctx.body = { error: e.code, message: e.message, code: e.code };
            return;
        }
        if (respondProfileRefusal(ctx, e)) return;
        if (e?.message === 'CALLSIGN_TAKEN') {
            ctx.status = 409;
            ctx.body = { error: 'callsign_taken', message: word('That name is already taken on this community. Try another.') };
            return;
        }
        if (e?.message === 'AVATAR_INVALID') {
            ctx.status = 400;
            ctx.body = { error: 'avatar_invalid', message: AVATAR_FORMAT_ERROR };
            return;
        }
        if (e instanceof PhotoTooBigError) {
            ctx.status = 400;
            ctx.body = { error: 'avatar_too_big', message: e.message };
            return;
        }
        if (e?.message === 'CALLSIGN_TOO_SHORT') {
            ctx.status = 400;
            ctx.body = { error: 'callsign_too_short', message: word('Your name needs at least 2 characters.') };
            return;
        }
        if (e?.message === 'CONTACT_TOO_LONG') {
            ctx.status = 400;
            ctx.body = { error: 'contact_too_long', message: textTooLongMessage('How to reach you', CONTACT_VALUE_LIMIT) };
            return;
        }
        throw e;
    }
    if (!profile) {
        ctx.status = 404;
        ctx.body = { error: word('Member not found') };
        return;
    }
    if (isFirstAvatar) recordFunnelEvent('avatar_published');
    ctx.body = { success: true, profile };
});

// Delete account, for the signer alone (never a key the body names): a member, an account the community closed (the
// signature middleware's one exception for its key) or a visitor's row (visitor-allowlist.ts). purgeMemberSelf.
// A 400 is a no: the account is still there, and the words say why. A fault is a 500, never a 400: it may have come after
// the delete was written, so both apps read it as "can't tell" (core delete-account.ts readDeleteAnswer) and keep their copy.
router.post('/api/member/purge', async (ctx) => {
    const activeKey = ctx.state.actor;
    if (!activeKey) {
        ctx.status = 401;
        ctx.body = { error: word('Cryptographically signed session or header is required') };
        return;
    }

    try {
        const result = purgeMemberSelf(activeKey);
        ctx.body = result;
    } catch (e: any) {
        ctx.status = isServerFault(e) ? 500 : 400;
        ctx.body = { error: memberErrorText(e, SERVER_FAULT_TEXT) };
    }
});

// A replacement phone asks to take over a member's account with the admin's RK- code (engine/rekey-redeem.ts, design
// DESIGN-rekey-redeem-fable.md §4). It binds nothing: it registers a proposal and answers the two digits the phone shows,
// and the admin types the number on the phone in front of them: the node binds the waiting phone showing it (…/rekey/complete
// with { code, match }, bindRekeyByMatch; #1783 review B2). The
// headers are signed by the asking key (the middleware: replay-proof, its spoof check holds `newPublicKey` to the signer),
// and the body carries its statement over `beanpool-re-enroll/2\n<host>\n<code>`, so an ask names this community.
router.post('/api/member/re-enroll', async (ctx) => {
    if (!rateLimit(ctx)) return;
    const body = (ctx as any).requestBody || (ctx as any).request?.body || {};
    const { code, newPublicKey, signature } = body;
    const signer = ctx.state.actor as string | undefined;

    if (!signer) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (!code || typeof code !== 'string') {
        ctx.status = 400;
        ctx.body = { error: word('Re-enrolment code is required') };
        return;
    }
    if (!newPublicKey || typeof newPublicKey !== 'string' || !/^[0-9a-f]{64}$/i.test(newPublicKey.trim())) {
        ctx.status = 400;
        ctx.body = { error: word('Valid 64-character hex new public key is required') };
        return;
    }

    const cleanCode = cleanRekeyCode(code);
    const cleanNew = newPublicKey.trim().toLowerCase();
    // The middleware's spoof check already holds the field to the signer; said again here, as the route's own rule.
    if (cleanNew !== signer) {
        ctx.status = 403;
        ctx.body = { error: word('Signature validation failed') };
        return;
    }

    if (!signature || typeof signature !== 'string') {
        ctx.status = 400;
        ctx.body = { error: word('Signature is required: proof of possession of new private key must be provided') };
        return;
    }
    // Request binding: `0xFF ‖ beanpool-re-enroll/2\n<host>\n<code>` naming this community's host (`signedFor`). No app
    // ever called this route before it took proposals, so there is no older format to accept.
    const proof = verifyStatementSignature({
        signature,
        pubKeyHex: cleanNew,
        boundText: (host) => reEnrollText(host, cleanCode),
        signedFor: body.signedFor,
    });
    if (!proof.ok) {
        const bound = proof.status === 421 || proof.status === 426;
        ctx.status = bound ? proof.status : 401;
        ctx.body = bound ? { error: proof.error, code: proof.code } : { error: word('Invalid signature: proof of possession failed for new public key') };
        return;
    }

    try {
        ctx.set('Cache-Control', 'private, no-store');
        ctx.body = await withVoucher(proposeRekey(cleanCode, cleanNew, clientLimiterKey(ctx)));
    } catch (e: any) {
        if (e instanceof RekeyRedeemRefusal) {
            ctx.status = e.status;
            ctx.body = { error: e.message, code: e.code };
            return;
        }
        // A bring-back's lost answer is its release again, opened from the recovery seal (engine/bring-back.ts): a server
        // that can't open it, or can't sign its voucher yet, answers as the status route below does, and the phone asks
        // again; never a refusal it shows.
        if (e instanceof RecoverySealKeyMissing || e instanceof RecoverySealUnopenable || e instanceof NodeKeyNotReady) {
            ctx.status = 503;
            ctx.body = { error: e.message, code: (e as any).code };
            return;
        }
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to ask for the re-key')) };
    }
});

// Where a replacement phone's ask stands (engine/rekey-redeem.ts rekeyRedeemStatus): waiting, bound, declined or gone,
// for the signing key alone. Public on the read gate (a proposing key is no member yet), so the route asks for the
// signature itself; a key that never asked on the code, a member's included, is told `gone`.
router.get('/api/member/re-enroll/status', async (ctx) => {
    if (!rekeyStatusRateLimit(ctx)) return;
    const signer = ctx.state.actor as string | undefined;
    if (!signer) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    try {
        ctx.body = await withVoucher(rekeyRedeemStatus(ctx.query.code, signer));
    } catch (e: any) {
        // A bring-back's release is opened from the recovery seal at the poll (engine/bring-back.ts): a server that can't
        // open it (no seal key, a standby), or can't sign its voucher yet, says so, and the phone asks again.
        if (e instanceof RecoverySealKeyMissing || e instanceof RecoverySealUnopenable || e instanceof NodeKeyNotReady) {
            ctx.status = 503;
            ctx.body = { error: e.message, code: (e as any).code };
            return;
        }
        throw e;
    }
});

router.get('/api/profile/:publicKey', async (ctx) => {
    const { publicKey } = ctx.params;
    // SRV-3: friends-only contact visibility keys off the CRYPTOGRAPHICALLY VERIFIED
    // requester (ctx.state.actor, set once the read is signed) and nothing else. A
    // `?requester=` query param is ignored, with or without ENFORCE_READ_AUTH:
    // otherwise anyone could pass a known friend's pubkey to reveal hidden contact details.
    const requester = ctx.state.actor as string | undefined;
    const profile = getProfile(publicKey, requester);
    if (!profile) {
        ctx.status = 404;
        ctx.body = { error: word('Member not found') };
        return;
    }
    ctx.body = profile;
});

// ===================== LEDGER API (EACH MEMBER'S OWN) =====================

// Balances and trades are private (Marty, 2026-09-28, reversing 2026-09-18's "members can see each other's balance and
// history"): a member reads their own balance, trust figures and history, and nobody else's. An enterprise or community
// treasury is no person: its balance is on the public treasuries list already, and its keepers read its history. A
// Decision about a member shows that member's balance to its voters inside that Decision (routes/commons.ts). Held here
// whatever ENFORCE_READ_AUTH says, as /api/community/me is: the reader is the verified signer only, never a parameter.
// Both apps have only ever asked for their own, and read a refusal as "nothing": the phone keeps what it holds.
const OWN_LEDGER_ERROR = word('Balances and trades are private: you can see only your own.');
const OWN_LEDGER_CODE = 'own_only';

const isTreasuryAccount = (pk: string): boolean =>
    !!(db.prepare("SELECT is_treasury FROM members WHERE public_key = ? AND is_treasury = 1").get(pk) as { is_treasury: number } | undefined);

// A member's own send to an enterprise: only one open for trade (Marty, 3 Dec 2026: "active enterprises only"), by the rule
// both apps offer "Send Beans" by (core enterpriseSendRefusal), so the node never takes what the button would not offer.
const ENTERPRISE_SEND_NOT_OPEN_TEXT = word("This enterprise isn't open for trade, so it can't be sent Beans.");
const ENTERPRISE_SEND_PROJECT_TEXT = word('A project takes Beans as pledges: use Pledge on its page.');

/**
 * Why `to` takes no member's send, as the apps read it: null for a key that is no enterprise (a member's send, unchanged)
 * and for an enterprise open for trade. Its row read as GET /api/treasury/:t gives it (routes/treasury.ts), so the page and
 * this route see the same read; a status that page never shows (pruned, deleted, none) is not open.
 */
function enterpriseSendRefusalFor(to: string): EnterpriseSendRefusal | null {
    const row = db.prepare('SELECT status, paused, lifecycle, goal_amount_c FROM members WHERE public_key = ? AND is_treasury = 1')
        .get(to) as { status: string | null; paused: number | null; lifecycle: string | null; goal_amount_c: number | null } | undefined;
    if (!row) return null;
    return enterpriseSendRefusal({
        status: row.status,
        paused: !!row.paused,
        lifecycle: row.lifecycle ?? 'ongoing',
        goalAmount_c: row.goal_amount_c != null ? Number(row.goal_amount_c) : null,
    });
}

/** The verified reader of a ledger read, or undefined once it has answered 401. */
function ledgerReader(ctx: any): string | undefined {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return undefined;
    }
    ctx.set('Cache-Control', 'private, no-store');
    return actor;
}

function refuseOthersLedger(ctx: any): void {
    ctx.status = 403;
    ctx.body = { error: OWN_LEDGER_ERROR, code: OWN_LEDGER_CODE };
}

router.get('/api/ledger/balance/:publicKey', async (ctx) => {
    const { publicKey } = ctx.params;
    const reader = ledgerReader(ctx);
    if (!reader) return;
    // Before the lookup, so a refusal says nothing about whether the key is a member here.
    if (reader !== publicKey && !isTreasuryAccount(publicKey)) {
        refuseOthersLedger(ctx);
        return;
    }
    const member = getMember(publicKey);
    if (!member) {
        ctx.status = 404;
        ctx.body = { error: word('Member not found') };
        return;
    }
    const trust = getMemberTrustProfile(publicKey);
    const balance = getBalance(publicKey);
    const gift = giftOf(publicKey, balance);
    ctx.body = {
        ...balance,
        callsign: member.callsign,
        trustStats: trust.stats, // tradeCount, uniquePartners, ageDays
        grantedCredit: trust.grantedCredit,   // genesis/admin grants (separate lane, no vote weight)
        qualifiedValue: trust.qualifiedValue, // diversity-capped trade value behind the earned score
        avgRating: trust.avgRating,           // reputation multiplier inputs
        reviewCount: trust.reviewCount,
        // Credit someone gave them, and whether it is open (engine/credit-unlock.ts: one Offer shared, ever). No
        // hasListedOffer or isBlockedFromTrading: the old "Offer first" block went (Marty, 5 Dec 2026, D1); an app in the
        // stores reads a missing isBlockedFromTrading as "not blocked" and lets the node decide.
        gift: { held_c: gift.held_c, open: gift.open },
        // Earned credit (offer covenant): a LIVE Offer opens it, by the bands (D7).
        hasLiveOffer: hasLiveOffer(publicKey),
        // Who vouched for them and how much (engine/vouchers.ts; amend2 §6 `vouchedBy`): their own Ledger only, never a profile.
        vouchedBy: myVouching(publicKey).vouchedBy,
    };
});

// Viewer-aware Trust Profile: aggregate safety signals + mutual connections
// computed relative to the (signed) viewer. POST so the viewer is the
// cryptographically-verified actor — mutual connections leak who the viewer
// knows, so the viewer must not be spoofable. See docs/trust-profile-and-trade-safety.md
router.post('/api/trust/profile', async (ctx) => {
    const viewer = ctx.state.actor as string | undefined;
    const { targetPubkey } = (ctx as any).requestBody || {};
    if (!viewer) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // A member's name, standing and trades, and the members who brought them in, each by name and face: on a node
    // that shows guests the listings and not the people, for members of this node only. A signature alone is anyone's
    // (4108354076: any key, from the exact recovery lookup, walked up the invite tree from here). A read, so a
    // suspended member and a visitor are refused too (memberReadsOnlyHere).
    if (!memberReadsOnlyHere(ctx)) return;
    if (!targetPubkey) {
        ctx.status = 400;
        ctx.body = { error: 'targetPubkey is required' };
        return;
    }
    const profile = getTrustProfileForViewer(viewer, targetPubkey);
    if (!profile) {
        ctx.status = 404;
        ctx.body = { error: word('Member not found') };
        return;
    }
    ctx.body = profile;
});

router.post('/api/ledger/transfer', async (ctx) => {
    // Before every other check: on a node whose `beans` switch is off (config/node-profile.ts) there is no send to
    // make, and the answer says so plainly rather than as a failed send. transfer() refuses again underneath.
    if (!getProfileSwitches().beans) {
        ctx.status = 403;
        ctx.body = { error: BEANS_OFF_MESSAGE, code: PROFILE_NO_BEANS };
        return;
    }
    const { to, memo, from: bodyFrom } = (ctx as any).requestBody || {};
    // The sender is the authenticated signer, and only that. The signature middleware sets both the actor
    // and authSig; requiring them to agree here keeps this route fail-closed on its own, rather than
    // trusting that every path to it was authenticated. transfer() cannot carry this check itself: its
    // internal callers legitimately move value the signer does not own (escrow payouts, offboarding gifts,
    // settlement holds, wage claims).
    const from = ctx.state.actor as string | undefined;
    const authSigner = (ctx.state as any).authSig?.signer as string | undefined;
    if (!from || authSigner !== from) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (bodyFrom !== undefined && bodyFrom !== from) {
        ctx.status = 403;
        ctx.body = { error: 'from must match the signing key' };
        return;
    }
    // A key with no row here holds nothing to send: refused as a visitor's refused write is (403 not_a_member), where
    // transfer()'s assertMemberActive would throw and answer 500. A visitor's row sends what it holds, below.
    const sender = getMember(from);
    if (!sender) {
        ctx.status = 403;
        ctx.body = { error: NOT_A_MEMBER_ERROR, code: NOT_A_MEMBER_CODE };
        return;
    }
    // A paused or suspended member keeps their Beans and sends none (transfer()'s assertMemberActive): refused here, 403
    // in words, where that refusal thrown out of transfer() answered 500, a server fault an app tries again.
    if (sender.status === 'disabled' || sender.status === 'suspended') {
        ctx.status = 403;
        ctx.body = { error: word('Account is suspended or disabled') };
        return;
    }
    // SECURITY (SRV-8): whole hundredths above 0 at the route (money-body.ts: 400 amount_c_required for the old `amount`,
    // a float, a string, 0 or a negative). The signature covers this integer exactly (core request-signing.ts), and a
    // standby re-verifies it against the row (engine/sync.ts verifyTransactionAuthorship).
    if (!to) {
        ctx.status = 400;
        ctx.body = { error: 'to and a positive amount are required' };
        return;
    }
    const parsedAmount = requirePositiveHundredths(ctx, (ctx as any).requestBody);
    if (parsedAmount === null) return;

    // A2-18: this public route is member→member only. Reject SYNTHETIC recipients
    // (escrow_/project_/COMMONS_POOL/SYSTEM/genesis). Sending to an escrow_* key
    // here bypassed the Ghost-gift tier gate — transfer() infers isEscrow from a
    // to-prefix — and stranded funds. Real escrow/crowdfund funding is internal
    // (marketplace / pledge routes call transfer with method='escrow'), never here.
    // Synthetic accounts are not people and must never be addressable here. Uses the shared predicate
    // so a new synthetic kind (e.g. #104's bridge_<peer> energy balances) is covered automatically
    // rather than needing every reject list found and edited — which is how #102 ended up duplicated.
    if (isSyntheticAccount(String(to))) {
        ctx.status = 400;
        ctx.body = { error: word('Invalid recipient') };
        return;
    }
    // One key, one spelling (engine/member-key.ts): a person is named by their key as this community keeps it. A key
    // in capitals made a second row that held the Beans, which the member whose key it is never saw; an enterprise or
    // a project keyed on its own id is still named by that id. Before anything moves.
    if (!isNameableAccount(to)) {
        ctx.status = 400;
        ctx.body = { error: BAD_KEY_ERROR, code: BAD_KEY_CODE };
        return;
    }
    // An enterprise takes a member's send only while it is open for trade (Marty, 3 Dec 2026: "active enterprises only"):
    // never paused, winding up, wound up, proposed, suspended, or a project (Pledge is how a member gives to one). This
    // route only: transfer()'s other callers (escrow, settlements, take-up, pledges, payouts, sweeps) are the node's own moves.
    const enterpriseRefusal = enterpriseSendRefusalFor(to);
    if (enterpriseRefusal) {
        ctx.status = 403;
        ctx.body = enterpriseRefusal === 'project'
            ? { error: ENTERPRISE_SEND_PROJECT_TEXT, code: 'enterprise_project' }
            : { error: ENTERPRISE_SEND_NOT_OPEN_TEXT, code: 'enterprise_not_open' };
        return;
    }
    // G3: the note rides to the recipient with the Beans (their history and live feed), so it is a message. A
    // muted member still pays what they owe, without one.
    if (respondIfNoteTooLong(ctx, memo)) return;
    if (isNote(memo) && respondIfMuted(ctx, from)) return;

    // A visitor's beans live on their home node's ledger, so this node cannot settle
    // a send for them until charge-home settlement exists (#102 / #104). The previous
    // guard here verified the home balance and then transferred locally, minting the
    // amount on this node.
    if (blockCrossNodeSettlement(ctx, from)) return;

    // Peer member→member transfers are fee-exempt — the recipient receives the
    // full amount. (The 1.5% transaction fee still applies to marketplace trade
    // settlements, which are funded via the internal method='escrow' transfers.)
    let txn: ReturnType<typeof transfer>;
    try {
        txn = transfer(from, to, parsedAmount, memo || '', undefined, true, (ctx.state as any).authSig);
    } catch (e: any) {
        // A visitor's row sends Beans only to a key that has a row here (transfer()): refused as the act test refuses.
        if (e?.code !== NOT_A_MEMBER_CODE) throw e;
        ctx.status = 403;
        ctx.body = { error: memberErrorText(e, SERVER_FAULT_TEXT), code: e.code };
        return;
    }
    if (!txn) {
        ctx.status = 400;
        // Direct sends are positive-balance-only and require a first completed trade, which a visitor makes only once it
        // has joined: a visitor receives Beans and passes them on once it joins. (A visitor with a trade from before
        // visitors were refused one is past the send gate, and gets the words anyone gets.)
        ctx.body = { error: isLiveVisitor(from) && getMemberTrustProfile(from).earnedCredit <= 0
            ? word("Send failed — you can receive Beans before you join, and pass them on once you join this community.")
            : word('Send failed — you can only send Beans you currently hold, and only after your first completed trade.') };
        return;
    }
    ctx.body = { success: true, transaction: txn };
});

router.get('/api/ledger/transactions', async (ctx) => {
    const publicKey = ctx.query.publicKey as string | undefined;
    const reader = ledgerReader(ctx);
    if (!reader) return;
    // No key used to mean every transaction on the node, with its memo. Now: the reader's own, or an enterprise's for
    // one of its keepers (as /api/marketplace/transactions), and nothing else.
    const own = typeof publicKey === 'string' && publicKey === reader;
    const keeper = typeof publicKey === 'string' && isTreasuryAccount(publicKey) && canOperateTreasury(reader, publicKey);
    if (!own && !keeper) {
        refuseOthersLedger(ctx);
        return;
    }
    const limit = clampLimit(ctx.query.limit);
    const offset = clampOffset(ctx.query.offset);
    // An enterprise is named on a row to whoever may read its page here: a member, or anyone where every read is open.
    ctx.body = getTransactions(publicKey, limit, offset, !ENFORCE_READ_AUTH || passesReadGate(reader));
});

// The member's own export: the Community Pool, their balance and every transaction they are a party to. The whole node's
// audit (every balance and every memo) stays with the operator, who holds the database.
router.get('/api/ledger/export', async (ctx) => {
    const reader = ledgerReader(ctx);
    if (!reader) return;
    ctx.body = exportLedgerFor(reader);
});


// ===================== PUSH NOTIFICATION TOKENS =====================

/** A push platform as the apps name it (React Native's Platform.OS: 'ios', 'android'): a short word, never a payload. */
const PUSH_PLATFORM = /^[A-Za-z0-9_-]{1,16}$/;

router.post('/api/push-tokens', async (ctx) => {
    const { publicKey, token, platform, registeredAt, lang } = (ctx as any).requestBody || {};
    if (!publicKey || !token || typeof token !== 'string') {
        ctx.status = 400;
        ctx.body = { error: word('Missing publicKey or token') };
        return;
    }
    // A token a leave statement can name (at most 512 characters, one line), as Expo's are (ExponentPushToken[…], about
    // 41): anything else is no phone's, and would be stored and copied as it came (#1295 review 4126286269).
    if (!isPushLeaveToken(token) || (platform !== undefined && platform !== null && (typeof platform !== 'string' || !PUSH_PLATFORM.test(platform)))) {
        ctx.status = 400;
        ctx.body = { error: word('Not a push token this server can store') };
        return;
    }
    // The phone's stamp for this registration (state-engine.ts registerPushToken); none from an app before it.
    if (registeredAt !== undefined && registeredAt !== null && !isPushLeaveStamp(registeredAt)) {
        ctx.status = 400;
        ctx.body = { error: 'registeredAt must be a positive whole number' };
        return;
    }
    const activeKey = ctx.state.actor as string | undefined;
    if (!activeKey) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // A key with no row here (neither a member's nor a visitor's) keeps a new phone only while it waits for the answer to
    // its request to join here (web push W4, DESIGN-web-notifications-fable.md §3, Marty's Decision 4): the phone in
    // waiting mode is told the yes, `join.answered`, and nothing else. Anyone else: 403, nothing kept. A declined key in
    // its block is answered as an open one and nothing is kept (a no is never a message; routes/web-push.ts does the same
    // for a browser). The same phone again is never refused: it adds no row.
    if (!hasMembersRow(activeKey) && !heldAlready(activeKey, token)) {
        const standing = askerStanding(activeKey);
        if (standing === 'none') {
            ctx.status = 403;
            ctx.body = { error: word('Only a member, or someone waiting for an answer to their request to join, can register a phone here.'), code: 'no_open_request' };
            return;
        }
        if (standing === 'held') {
            const pushKey = pushKeyHex();
            ctx.body = pushKey ? { success: true, pushKey } : { success: true };
            return;
        }
    }
    // The language the phone writes in, so its pushes are in it (Marty's M6). One BeanPool writes, else none (English): a
    // tag from a newer app this server doesn't know never refuses the phone.
    const pushLang = typeof lang === 'string' ? normaliseLang(lang) : null;
    const registration = registerPushToken(activeKey, token, platform || 'ios', registeredAt ?? null, clientLimiterKey(ctx), pushLang);
    if (registration === 'left') {
        // Sent before this key's leave statement for the token and delivered after it: the phone no longer wants it.
        ctx.status = 409;
        ctx.body = { error: word('This phone left this account after sending this registration'), code: 'push_token_left' };
        return;
    }
    if (registration === 'key_rate_limited' || registration === 'rate_limited' || registration === 'busy') {
        // Over this key's day (state-engine.ts KEY_PUSH_RULES), or a key with no row here over its address's day or the
        // node's (STRANGER_PUSH_RULES): the app tries again later, and a stranger's lands once its row is made.
        ctx.status = 429;
        ctx.body = pushRefusal(registration, 'phone');
        return;
    }
    const success = registration === 'registered';
    // A place-watch notice that reached nobody while this phone had no token here (after a take-over, one the old main
    // server didn't have) is told now (services/directory-mirror.ts). Never fails the registration.
    if (success) {
        try {
            tellOwedWatcher(activeKey);
        } catch (e: any) {
            console.warn('[Place watches] Telling a watcher at their token registration failed:', e?.message || e);
        }
    }
    // The key this community signs its notices with (@beanpool/core push-notice.ts): the app pins it, from this answer to
    // its own signed request over TLS. Left out while this server has no node key yet.
    const pushKey = success ? pushKeyHex() : null;
    ctx.body = pushKey ? { success, pushKey } : { success };
});

/** Whether this key holds this phone's row already; false without this server's key, where the registration fails anyway. */
function heldAlready(publicKey: string, token: string): boolean {
    try {
        return holdsPushToken(publicKey, token);
    } catch {
        return false;
    }
}

/**
 * A push registration or leave refused for a day cap (state-engine.ts KEY_PUSH_RULES, STRANGER_PUSH_RULES,
 * STRANGER_LEAVE_RULES): the 429's body. Never PUSH_LEAVE_REFUSED: the phone keeps a refused leave and presents it later.
 */
function pushRefusal(refused: 'key_rate_limited' | 'rate_limited' | 'busy', what: 'phone' | 'leave'): { error: string; code: string } {
    if (refused === 'key_rate_limited') {
        return {
            error: what === 'phone' ? word('This account has added too many new phones here today. Please try again tomorrow.')
                : word('This account has left too many phones here today. This phone will tell the community again later.'),
            code: 'rate_limited',
        };
    }
    if (what === 'leave') {
        return refused === 'busy'
            ? { error: word('This community is taking no more of these right now. This phone will tell it again later.'), code: 'busy' }
            : { error: word('Too many of these from this network today. This phone will tell the community again later.'), code: 'rate_limited' };
    }
    return refused === 'busy'
        ? { error: word('This community is not taking new phones from people who have not joined right now. Please try again later.'), code: 'busy' }
        : { error: word('Too many new phones from this network today. Please try again tomorrow, or once you have joined.'), code: 'rate_limited' };
}

router.delete('/api/push-tokens', async (ctx) => {
    const { publicKey, token, leftAt } = (ctx as any).requestBody || {};
    if (!publicKey) {
        ctx.status = 400;
        ctx.body = { error: word('Missing publicKey') };
        return;
    }
    // The leaving phone's stamp (apps/native utils/account-leaves-phone.ts): with it, this is the leave statement's
    // online form, signed by the leaving key itself, and does exactly what the statement does (applyPushLeave).
    if (leftAt !== undefined && leftAt !== null && (!isPushLeaveStamp(leftAt) || !isPushLeaveToken(token))) {
        ctx.status = 400;
        ctx.body = { error: 'leftAt must be a positive whole number, with the token it is for' };
        return;
    }
    const activeKey = ctx.state.actor as string | undefined;
    if (!activeKey) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (leftAt !== undefined && leftAt !== null) {
        const left = applyPushLeave(activeKey, token, leftAt, clientLimiterKey(ctx));
        if (typeof left !== 'number') {
            // Over a day cap: the phone keeps its leave statement and presents it later (apps/native utils/push-leave.ts).
            ctx.status = 429;
            ctx.body = pushRefusal(left, 'leave');
            return;
        }
        ctx.body = { success: true };
        return;
    }
    const success = removePushToken(activeKey, token);
    ctx.body = { success };
});

/** A leave statement this route will never act on, whoever presents it again: the phone stops presenting it. */
const PUSH_LEAVE_REFUSED = 'push_leave_refused';

/**
 * A phone's leave statement for the account that left it (apps/native utils/push-leave.ts): "key K no longer wants push
 * token T here", signed by K as it left (@beanpool/core `pushLeaveText`), and presented, unsigned, until this community
 * confirms it. The phone may have no key by then, or another account's, which must not be linked to K here.
 *
 * Anyone who holds a statement can present it, and it only ever does what K asked: K's row for T goes, here only, and
 * only when that registration is not later than the statement (state-engine.ts applyPushLeave), so K signing back in on
 * the same phone is never undone by an older statement. K is in the path; the request's own signature, if any, is never
 * read (https-server.ts isSignatureBypassed). The answer says only whether the statement was taken.
 */
router.post('/api/push-tokens/leave/:publicKey', async (ctx) => {
    const { token, leftAt, signature, signedFor } = (ctx as any).requestBody || {};
    const key = provenKeySpelling(ctx.params.publicKey);
    if (!key || key !== ctx.params.publicKey || !isPushLeaveToken(token) || !isPushLeaveStamp(leftAt)
        || typeof signature !== 'string' || typeof signedFor !== 'string' || !signedFor) {
        ctx.status = 400;
        ctx.body = { error: word('Not a leave statement'), code: PUSH_LEAVE_REFUSED };
        return;
    }
    const proof = verifyStatementSignature({
        signature,
        pubKeyHex: key,
        boundText: (host) => pushLeaveText(host, key, token, leftAt),
        signedFor,
    });
    if (!proof.ok) {
        // Another community's statement (421) may still be this one's under a name it doesn't know yet: kept by the phone.
        ctx.status = proof.status;
        ctx.body = proof.status === 421 ? { error: proof.error, code: proof.code } : { error: proof.error, code: PUSH_LEAVE_REFUSED };
        return;
    }
    const left = applyPushLeave(key, token, leftAt, clientLimiterKey(ctx));
    if (typeof left !== 'number') {
        // Over a day cap (state-engine.ts KEY_PUSH_RULES, STRANGER_LEAVE_RULES): never PUSH_LEAVE_REFUSED, so the phone keeps
        // the statement and presents it again later.
        ctx.status = 429;
        ctx.body = pushRefusal(left, 'leave');
        return;
    }
    ctx.body = { left: true };
});

// ===================== MEMBER NOTIFICATION PREFERENCES =====================

router.get('/api/members/preferences', async (ctx) => {
    const publicKey = ctx.query.publicKey as string;
    if (!publicKey) {
        ctx.status = 400;
        ctx.body = { error: word('Missing publicKey') };
        return;
    }
    if (ENFORCE_READ_AUTH && ctx.state.actor !== publicKey) {
        ctx.status = 403;
        ctx.body = { error: word('You may only read your own preferences') };
        return;
    }
    // The Home keys (home.layout, interests) only when the verified signer is the member, whatever ENFORCE_READ_AUTH says.
    ctx.body = getMemberPreferences(publicKey, ctx.state.actor as string | undefined);
});

router.post('/api/members/preferences', async (ctx) => {
    const { publicKey, preferences } = (ctx as any).requestBody || {};
    if (!publicKey || !preferences) {
        ctx.status = 400;
        ctx.body = { error: word('Missing publicKey or preferences') };
        return;
    }
    const activeKey = ctx.state.actor as string | undefined;
    if (!activeKey) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // A key with no row here keeps no switches: each would be a member_preferences row for anyone with a fresh key, without
    // limit, carried to a standby (test-strangers-cant-write). A visitor's row keeps its push switches (its guest chats push
    // it), and a key waiting on its request to join has no Settings to save them from (the web app shows it the waiting page).
    if (!getMember(activeKey)) {
        ctx.status = 403;
        ctx.body = { error: NOT_A_MEMBER_ERROR, code: NOT_A_MEMBER_CODE };
        return;
    }
    // setMemberPreferences THROWS on a body it refuses (a key that isn't a push setting, holiday mode
    // among them, a toggle that isn't true or false, or a rejected eventReminderOffsets) rather than
    // saving the rest, so a member never believes they set something they didn't. Holiday mode is
    // POST /api/members/holiday's alone, below. A saved Home key is answered with what was kept of it.
    try {
        const success = setMemberPreferences(activeKey, preferences);
        ctx.body = success ? { success, ...homePreferencesNamed(activeKey, preferences) } : { success };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to update preferences')) };
    }
});

// Holiday mode: switch on/off (signed). Turning it ON is gated on having zero open trades —
// setHolidayMode throws with `.openTrades` set when blocked so the client can name the count.
router.post('/api/members/holiday', async (ctx) => {
    const publicKey = ctx.state.actor as string | undefined;
    const { enabled } = (ctx as any).requestBody || {};
    if (!publicKey) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    try {
        const result = setHolidayMode(publicKey, !!enabled);
        ctx.body = { success: true, enabled: !!enabled, openTrades: result.openTrades };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to update holiday mode')), openTrades: e?.openTrades };
    }
});

// ===================== MARKETPLACE API (PUBLIC) =====================

// ===================== RATINGS =====================

router.post('/api/ratings', async (ctx) => {
    try {
    const activeActor = ctx.state.actor as string | undefined;
    if (!activeActor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    const { raterPubkey, targetPubkey, stars, comment, transactionId } = (ctx as any).requestBody || {};
    if (!targetPubkey || !stars || !transactionId) {
        ctx.status = 400;
        ctx.body = { error: 'targetPubkey, stars, and transactionId are required' };
        return;
    }
    if (raterPubkey && raterPubkey !== activeActor) {
        ctx.status = 403;
        ctx.body = { error: 'raterPubkey must match authenticated signer' };
        return;
    }
    // A key that is no member here rates nobody: refused as a visitor's refused write is (403 not_a_member), where a key
    // with no row made addRating's assertMemberActive throw "Member not found" and answer 500 (test-strangers-cant-write).
    // Pruned, replaced, retired and visitors' keys never get this far: the signature middleware refuses them first.
    if (!isNodeMember(activeActor)) {
        ctx.status = 403;
        ctx.body = { error: NOT_A_MEMBER_ERROR, code: NOT_A_MEMBER_CODE };
        return;
    }
    // A rating's comment is on the other member's profile for everyone: a muted member (G3) writes none.
    if (respondIfMuted(ctx, activeActor)) return;
    const rating = addRating(activeActor, targetPubkey, Number(stars), comment || '', transactionId);
    if (!rating) {
        ctx.status = 400;
        ctx.body = { error: word('Failed — transaction must be completed, both users must be participants') };
        return;
    }
    ctx.body = { success: true, rating };
    } catch (err: any) {
        console.error('❌ Server Error adding rating:', err);
        ctx.status = 500;
        ctx.body = { error: memberErrorText(err, SERVER_FAULT_TEXT) };
    }
});

// A review is public opinion about the RATED member; the trade behind it stays the two parties' (Marty, 2026-10-14,
// decision A). Members of this node read a member's reviews, whatever ENFORCE_READ_AUTH says, as they read a member's
// standing (/api/trust/profile): a suspended member and a visitor are refused too. A member's OWN lists (received and
// given) are theirs whatever their standing, as their ledger is: a suspended member may need to answer a 1★. A third
// member reads stars, words, side and month, and no rater and no deal (ratingsForReader). The reviews a member WROTE are
// a list of who they traded with, so only they read it, in the ledger's words. The reader is the verified signer only,
// never a parameter.
router.get('/api/ratings/:publicKey', async (ctx) => {
    const reader = ctx.state.actor as string | undefined;
    if (!reader) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    const { publicKey } = ctx.params;
    if (reader !== publicKey && !memberReadsOnlyHere(ctx)) return;
    const { direction } = ctx.query;
    if (direction === 'given') {
        if (reader !== publicKey) {
            refuseOthersLedger(ctx);
            return;
        }
        ctx.body = { ratings: getRatingsGiven(publicKey) };
    } else {
        const memberRatings = ratingsForReader(getRatings(publicKey), reader, publicKey);
        const average = getAverageRating(publicKey);
        ctx.body = { ratings: memberRatings, ...average };
    }
});

// ===================== COMMUNITY COMMONS =====================

// ===================== ABUSE REPORTS =====================

// A report of a member's copy reaches the moderators with its author (the server reads them from the post); its reporter,
// who reads no author on the copy (engine/event-copy.ts), is not told one here.
function reportAsReporterSees<T extends { targetPubkey?: string }>(report: T, postId: unknown): T {
    if (typeof postId !== 'string' || !postId) return report;
    const row = db.prepare('SELECT shown_from_host FROM posts WHERE id = ?').get(postId) as { shown_from_host: string | null } | undefined;
    return row?.shown_from_host != null ? { ...report, targetPubkey: HIDDEN_AUTHOR } : report;
}

router.post('/api/reports', async (ctx) => {
    const { reporterPubkey, reason, targetPostId, targetPulseItemId, targetBillId, targetForumPostId } = (ctx as any).requestBody || {};
    let { targetPubkey } = (ctx as any).requestBody || {};
    const activeReporter = ctx.state.actor as string | undefined;
    if (!activeReporter) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // A Pulse item's report answers with its owner's key, and submitReport asks only for a member row, which a pruned
    // account keeps.
    if (!membersOnlyHere(ctx)) return;
    // A bill's report (engine/bills.ts; DESIGN-getting-paid-fable §4.3): its payer's alone, about its sender whoever the client
    // named. It declines the bill, three members' within 7 days hold the sender's bills, and the queue reads what the bill
    // was for and how much beside it (getReports): the report keeps its reporter's reason alone, below.
    let bill: BillRow | null = null;
    const forumPostId = targetForumPostId !== undefined && targetForumPostId !== null && targetForumPostId !== '' ? targetForumPostId : undefined;
    if (forumPostId !== undefined) {
        // A forum post's report (slice F2, engine/forum-moderation.ts): about its writer, whoever the client named, and nothing
        // else: one that also named a post, a Pulse item or a bill would be read as a report on that too.
        if ((targetPostId !== undefined && targetPostId !== null && targetPostId !== '') || (targetPulseItemId !== undefined && targetPulseItemId !== null)
            || (targetBillId !== undefined && targetBillId !== null && targetBillId !== '')) {
            ctx.status = 400;
            ctx.body = { error: 'forum_report_names_more', message: 'A report on a forum post names nothing else.' };
            return;
        }
        if (typeof forumPostId !== 'string') {
            ctx.status = 400;
            ctx.body = { error: 'targetForumPostId must be a string' };
            return;
        }
        const writer = reportableForumPostWriter(activeReporter, forumPostId);
        if (!writer) {
            ctx.status = 404;
            ctx.body = { error: 'not_found', message: word('That forum post is not here any more.') };
            return;
        }
        if (writer === activeReporter) {
            ctx.status = 400;
            ctx.body = { error: 'own_post', message: word('You cannot report your own post.') };
            return;
        }
        targetPubkey = writer;
    } else if (targetBillId !== undefined && targetBillId !== null && targetBillId !== '') {
        if ((targetPostId !== undefined && targetPostId !== null && targetPostId !== '') || (targetPulseItemId !== undefined && targetPulseItemId !== null)) {
            ctx.status = 400;
            ctx.body = { error: 'bill_report_names_more', message: 'A report on a bill names no post or Pulse item.' };
            return;
        }
        bill = reportableBill(activeReporter, targetBillId);
        if (!bill) {
            ctx.status = 404;
            ctx.body = { error: 'not_found', message: word('That bill is not here.') };
            return;
        }
        targetPubkey = bill.biller_pubkey;
    } else if (targetPulseItemId !== undefined && targetPulseItemId !== null) {
        // A Pulse item report names the item; the reported member is always its owner, whatever
        // targetPubkey the client sent.
        if (typeof targetPulseItemId !== 'string' || !targetPulseItemId.trim()) {
            ctx.status = 400;
            ctx.body = { error: 'targetPulseItemId must be a non-empty string' };
            return;
        }
        // A Pulse report is about its item and names no post. One that also carried a post id would be read as a report
        // on that post by everything keyed on posts (its author frozen or suspended, a circle towards hiding it, their
        // group opened), and the reporter would choose which post: refused, and no app sends one.
        if (targetPostId !== undefined && targetPostId !== null && targetPostId !== '') {
            ctx.status = 400;
            ctx.body = { error: 'pulse_report_names_a_post', message: 'A report on a Pulse item names no post.' };
            return;
        }
        const owner = getReportablePulseItemOwner(targetPulseItemId);
        if (!owner) {
            ctx.status = 404;
            ctx.body = { error: 'not_found', message: word('That Pulse item no longer exists.') };
            return;
        }
        if (owner === activeReporter) {
            ctx.status = 400;
            ctx.body = { error: 'own_item', message: word('You cannot report your own item.') };
            return;
        }
        targetPubkey = owner;
    } else if (targetPostId !== undefined && targetPostId !== null && targetPostId !== '') {
        if (typeof targetPostId !== 'string') {
            ctx.status = 400;
            ctx.body = { error: 'targetPostId must be a string' };
            return;
        }
        // A report on a post is about its author, whatever targetPubkey the client sent: the moderators act on that
        // member from it (a suspension, a freeze, "Who joined with them"), so a reporter must not be able to pair a
        // post with someone else. Every app sends the author already.
        const author = getReportablePostAuthor(targetPostId);
        if (author) {
            targetPubkey = author;
        } else if (targetPostId !== targetPubkey) {
            // No post here has this id. Refused, not kept to be pointed at whichever post takes the id later: a post's id
            // is the author's choice (POST /api/marketplace/posts), so a report filed first would wait for a post nobody
            // had seen, count towards hiding it, and name whoever the reporter chose. Nobody can have seen a post that
            // isn't here. The one report that carries no post's id there is the phone app's report of an enterprise,
            // which sends the enterprise's key as both (treasury-detail.tsx): that stays a report about the account.
            ctx.status = 404;
            ctx.body = { error: 'not_found', message: word('That post is not here any more.') };
            return;
        }
    }
    if (!targetPubkey || typeof reason !== 'string' || !reason.trim()) {
        ctx.status = 400;
        ctx.body = { error: 'reporterPubkey, targetPubkey, and a non-empty string reason are required' };
        return;
    }
    // Repeating a still-pending report succeeds without a new row, even at the limit: the member's
    // report is already on file.
    // Every alert judges the 500 characters the queue keeps (submitReport), so a child-safety alert always points at a
    // report the queue marks and lists first (the review of #1912, finding 6: words past them were told, then lost). On a
    // bill too it is the reporter's reason alone: what the bill was for is its sender's words, and they never make a report
    // child safety (the deciding review of #3066, finding 2).
    const kept = reason.slice(0, 500);
    const pending = findPendingReport(activeReporter, targetPubkey, targetPostId, targetPulseItemId || undefined, forumPostId);
    if (pending) {
        // Reported again with "Child safety" after another reason (the review of #1895, finding 3): the report on file
        // becomes child safety and is told as a new one would be. Once: it is child safety from then on, and a member's
        // are bounded like any (alerts.ts childAtOnce). Judged on the 500 characters the queue keeps, as the report on
        // file was: words past them would make every repeat look like a change.
        if (reportKind(kept) === 'child safety' && reportKind(pending.reason) !== 'child safety') {
            const changed = updatePendingReportReason(pending.id, reason);
            if (changed) {
                noteNewReport(kept, activeReporter).catch((e) => logger.warn('SYS', `[Alerts] A report changed to child safety could not be told: ${e instanceof Error ? e.message : String(e)}`));
                if (bill) noteBillReported(bill, changed.id);
                ctx.body = { success: true, report: reportAsReporterSees(changed, targetPostId), duplicate: true };
                return;
            }
        }
        if (bill) noteBillReported(bill, pending.id);
        ctx.body = { success: true, report: reportAsReporterSees(pending, targetPostId), duplicate: true };
        return;
    }
    if (isReportRateLimited(activeReporter)) {
        ctx.status = 429;
        ctx.body = { error: 'rate_limited', message: 'You have sent a lot of reports recently. Please try again in an hour.' };
        return;
    }
    const report = submitReport(activeReporter, targetPubkey, reason, targetPostId, targetPulseItemId || undefined, forumPostId);
    if (!report) {
        ctx.status = 400;
        // The apps read the code (core report-retry.ts): the sentence goes out in the member's language (member-words.ts).
        ctx.body = { error: word('Failed — must be a registered member, cannot report yourself'), code: 'report_refused' };
        return;
    }
    if (bill) noteBillReported(bill, report.id);
    // The owners and admins hear of it (by kind and count, never who or what): not awaited, so a slow alert channel
    // never holds the reporter's answer.
    noteNewReport(kept, activeReporter).catch((e) => logger.warn('SYS', `[Alerts] A new report could not be told: ${e instanceof Error ? e.message : String(e)}`));
    ctx.body = { success: true, report: reportAsReporterSees(report, targetPostId) };
});

// ======================== FRIENDS ========================

// Who added the signer lately and hasn't been added back (engine/friends-added-you.ts): the signer's own, nobody else's.
// Registered before /api/friends/:publicKey, which would otherwise take this path as a key.
router.get('/api/friends/added-you', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // It names other members: a member's read only (a visitor, a suspended account and a guest are refused).
    if (!memberReadsOnlyHere(ctx)) return;
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = getAddedYou(actor);
});

// A member's friends list (each friend's name and face) is read by that member alone, whatever ENFORCE_READ_AUTH says:
// every app asks only for its own. Anyone else, an admin and the owner included, is refused before any lookup with one
// answer whatever key is named, so a refusal says nothing of whether that key is a member or has friends; walking
// friends of friends would otherwise list a members-on-demand node's people past the search's floor and caps.
router.get('/api/friends/:publicKey', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (ctx.params.publicKey !== actor) {
        ctx.status = 403;
        ctx.body = { error: word('You may only read your own friends') };
        return;
    }
    ctx.body = getFriends(actor);
});

router.post('/api/friends/add', async (ctx) => {
    const { ownerPubkey, friendPubkey } = (ctx as any).requestBody || {};
    const activeOwner = ctx.state.actor as string | undefined;
    if (!activeOwner) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // The answer is the friend's name and face. addFriend asks only that the owner has a member row, which a pruned
    // account keeps.
    if (!membersOnlyHere(ctx)) return;
    if (!friendPubkey) {
        ctx.status = 400;
        ctx.body = { error: 'ownerPubkey and friendPubkey are required' };
        return;
    }
    let entry;
    try {
        entry = addFriend(activeOwner, friendPubkey);
    } catch (e) {
        // Over the day's adds (429, with when it lets up), or someone the signer blocked: refused in words, never dropped.
        if (respondProfileRefusal(ctx, e)) return;
        if (e instanceof FriendRefusal) {
            ctx.status = 400;
            ctx.body = { error: e.message, code: 'blocked' };
            return;
        }
        throw e;
    }
    if (!entry) {
        // `not_member` when the key added has no member row here (it never joined, or a re-key moved its row to a new key,
        // engine/key-move.ts): addFriend takes any row, a visitor's or one who left included, so for a member signer only
        // a key with no row lands here (a visitor's row counts too only when the signer's own row is what addFriend
        // refused). Final, as `blocked`
        // is, since sent again it is refused again, and a phone's off-grid add of them stops being sent
        // (apps/native/utils/friends-mirror.ts). The signer's own row, or adding themselves, carries no code.
        const friendNotHere = friendPubkey !== activeOwner && (!getMember(friendPubkey) || isVisitorKey(friendPubkey));
        ctx.status = 400;
        ctx.body = friendNotHere
            ? { error: word('Failed — both must be registered members'), code: 'not_member' }
            : { error: word('Failed — both must be registered members') };
        return;
    }
    ctx.body = { success: true, friend: entry };
});

router.post('/api/friends/remove', async (ctx) => {
    const { ownerPubkey, friendPubkey } = (ctx as any).requestBody || {};
    const activeOwner = ctx.state.actor as string | undefined;
    if (!activeOwner) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (!friendPubkey) {
        ctx.status = 400;
        ctx.body = { error: 'ownerPubkey and friendPubkey are required' };
        return;
    }
    const ok = removeFriend(activeOwner, friendPubkey);
    if (!ok) {
        ctx.status = 400;
        ctx.body = { error: 'Failed to remove friend — friend relationship not found' };
        return;
    }
    ctx.body = { success: true };
});

// Callsign availability — powers the wizard's live "✓ available / ✗ taken" hint and
// validates the fun-name suggestions before they're offered. Case-insensitive,
// per-node. The caller's own current name is never taken for a rename: the key is the request's verified signer, never a
// query parameter. `?exclude=<key>` answered "available" exactly when that key held that name, which told a stranger the
// name behind any key (public-routes audit NEW-2); it is ignored, and an older app that still sends it signs the check.
router.get('/api/members/callsign-available/:callsign', async (ctx) => {
    // Throttle enumeration, in its own bucket, `names` (pairing never spends it). A key
    // joining through the open door, signing its own name check, counts against the door's limiter instead
    // (auth-rate-limit.ts doorRateLimit): a hall on one Wi-Fi would spend the auth limiter's 15 a minute per address on
    // names alone.
    const joining = joiningAtOpenDoor(ctx);
    if (!(joining ? doorRateLimit(ctx, joining) : rateLimit(ctx, 'names'))) return;
    const raw = (ctx.params.callsign || '').trim();
    const signer = ctx.state?.actor;
    const own = typeof signer === 'string' && /^[0-9a-f]{64}$/i.test(signer) ? signer.toLowerCase() : undefined;
    const available = raw.length >= 2 && isCallsignAvailable(raw, own);
    ctx.status = 200;
    ctx.body = { callsign: raw, available, tooShort: raw.length < 2 };
});

// ======================== MEMBERS LIST ========================

/** A member-directory delta whose cursor is this recent goes straight past the heavy-read cap; an older one is weighed. */
const MEMBERS_DELTA_FRESH_MS = 60 * 60 * 1000;

/** The three small forms of the directory (DESIGN-global-members-by-area §2.1): at most this many rows each. */
const MEMBERS_KEYS_MAX = 100;
const MEMBERS_SEARCH_MAX = 20;
const MEMBERS_NEAREST_MAX = 50;
/** A search shorter than this is refused: the callsign check's floor, so nobody lists the members by typing a letter. */
const MEMBERS_SEARCH_MIN_CHARS = 2;
const MEMBER_KEY_ANY_CASE = /^[0-9a-fA-F]{64}$/;

/** The directory's rows as each answer of `GET /api/members` gives them, in their order. */
function directoryMembers(rows: ReturnType<typeof getMemberDirectoryRows>) {
    const rolesByPubkey = new Map(listNodeRoles().map(r => [r.member_pubkey, r.role]));
    // Each value as rowToMember made it and this route then read it (`|| null` and `?? 0`), so the bytes are the same.
    return rows.map(r => ({
        publicKey: r.public_key,
        callsign: r.callsign,
        joinedAt: r.joined_at,
        nodeRole: rolesByPubkey.get(r.public_key) ?? null,
        avatarUrl: avatarUrlOf(r.public_key, r.avatar_ref),
        profileUpdatedAt: r.profile_updated_at || null,
        earnedCredit: r.earned_credit_c ?? 0,
        archetype: r.archetype || null,
    }));
}

/** The people the directory lists, by the one rule the count reads too (core isPersonAccount): never the system account, an
 *  escrow, a project or a treasury (walk of 25 Dec 2026, row 8: the web's People list offered "System" to message). */
function directoryPeople<T extends { public_key: string; is_treasury: unknown }>(rows: T[]): T[] {
    return rows.filter(r => isPersonAccount(r.public_key, r.is_treasury));
}

/** A whole number from the query in [1, max], the default when absent, or undefined (refused) for anything else. */
function wholeUpTo(raw: unknown, max: number, fallback?: number): number | undefined {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'string' || !/^[0-9]{1,4}$/.test(raw)) return undefined;
    const n = Number(raw);
    return n >= 1 && n <= max ? n : undefined;
}

/**
 * The directory's three small forms (DESIGN-global-members-by-area §2.1, #1792), for a phone that holds only the cards
 * it has a reason to show (features.membersOnDemand), though they answer on every node:
 * - `keys=<k1,…,kn>` (at most 100, each a key as this community spells keys): those members' rows, in the order asked,
 *   with `updatedAfter` only those changed after it, and all of them when the face URLs changed after it (the heal the
 *   whole read makes, below).
 * - `q=<text>&limit=n` (at most 20): the members whose name starts with what was typed, at least 2 characters, shortest
 *   first; 64 hexadecimal characters are one member's key.
 * - `lat&lng&limit=n` (at most 50): the first n of the nearest-first list.
 * Each is at most 100 rows (~40 KB), so it goes straight past the heavy-read cap, as a fresh delta does, and none is a
 * shared answer: no ETag, never kept by any cache. A search and a keys read need a signed request, and are answered to
 * whoever the read gate lets read the whole directory, which tells them more; a point needs a member (peoplePoint).
 * Nothing here is logged: no line names a key looked up or a name searched, and nobody is ever told who looked them up.
 */
function answerMembersOnDemand(ctx: any, point: Point | null): void {
    const refuse = (status: number, error: string) => { ctx.status = status; ctx.body = { error }; };
    const { keys, q, limit, updatedAfter } = ctx.query;
    const forms = (keys !== undefined ? 1 : 0) + (q !== undefined ? 1 : 0) + (point ? 1 : 0);
    if (forms === 0) return refuse(400, 'limit goes with q, or with lat and lng');
    if (forms > 1) return refuse(400, 'keys, q, and lat with lng are three different reads: ask one at a time');
    if (updatedAfter !== undefined && (keys === undefined || typeof updatedAfter !== 'string' || updatedAfter === '')) {
        return refuse(400, 'updatedAfter goes with keys only, once');
    }
    if (!point && !ctx.state.actor) return refuse(401, 'Looking members up needs a signed request');
    ctx.set('Cache-Control', 'private, no-store');
    let body: unknown[];
    if (keys !== undefined) {
        if (limit !== undefined) return refuse(400, 'keys takes no limit: it answers the keys asked, at most 100');
        const asked = typeof keys === 'string' && keys !== '' ? [...new Set(keys.split(','))] : [];
        if (asked.length === 0 || asked.length > MEMBERS_KEYS_MAX || !asked.every(isMemberKeySpelling)) {
            return refuse(400, `keys is 1 to ${MEMBERS_KEYS_MAX} member keys (64 lower-case hexadecimal characters each), comma separated`);
        }
        // As the delta it stands in for: a cursor from before the face URLs changed shape is answered with every key asked.
        const cursor = updatedAfter !== undefined && !faceUrlsChangedAfter(updatedAfter) ? updatedAfter as string : undefined;
        if (updatedAfter !== undefined) ctx.set(EPOCH_HEADER, syncEpochHeaderValue());
        body = directoryMembers(directoryPeople(getMemberDirectoryRowsByKeys(asked, cursor)));
    } else if (q !== undefined) {
        const typed = typeof q === 'string' ? q.trim() : '';
        const n = wholeUpTo(limit, MEMBERS_SEARCH_MAX, MEMBERS_SEARCH_MAX);
        if (typed.length < MEMBERS_SEARCH_MIN_CHARS) return refuse(400, `q is at least ${MEMBERS_SEARCH_MIN_CHARS} characters of a name`);
        if (n === undefined) return refuse(400, `limit is a whole number from 1 to ${MEMBERS_SEARCH_MAX}`);
        const byKey = MEMBER_KEY_ANY_CASE.test(typed);
        // Where anyone can join in a minute, a day's budget of searches by name per member too (READ_LIMITS
        // .peopleSearchesPerDay), so two letters after two letters never walks the whole community. A key is one member,
        // never counted. Elsewhere none.
        if (!byKey && getProfileSwitches().openMembership) {
            const spent = chargePeopleSearch(ctx.state.actor as string);
            if (spent) {
                ctx.status = 429;
                ctx.set('Retry-After', String(spent.retryAfterSec));
                ctx.body = spent.body;
                return;
            }
        }
        const rows = byKey
            ? getMemberDirectoryRowsByKeys([typed.toLowerCase()])
            : searchMemberDirectoryRows(typed, n);
        body = directoryMembers(directoryPeople(rows));
    } else {
        const n = wholeUpTo(limit, MEMBERS_NEAREST_MAX);
        if (n === undefined) return refuse(400, `limit is a whole number from 1 to ${MEMBERS_NEAREST_MAX}`);
        // Where anyone can join in a minute, a day's budget of these per member, so the nearest 50 from point after point
        // never walks the whole community (READ_LIMITS.nearestPeoplePerDay). Elsewhere none.
        if (getProfileSwitches().openMembership) {
            const spent = chargeNearestPeopleRead(ctx.state.actor as string);
            if (spent) {
                ctx.status = 429;
                ctx.set('Retry-After', String(spent.retryAfterSec));
                ctx.body = spent.body;
                return;
            }
        }
        const nearest = nearestPeople(point!.lat, point!.lng, n);
        const km = new Map(nearest.map(p => [p.publicKey, p.distanceKm]));
        body = directoryMembers(directoryPeople(getMemberDirectoryRowsByKeys(nearest.map(p => p.publicKey))))
            .map(m => ({ ...m, distanceKm: km.get(m.publicKey) ?? null }));
    }
    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = JSON.stringify(body);
}

router.get('/api/members', async (ctx) => {
    // With `lat` and `lng`: each person's distance in whole km from their coarse area, nearest first (G4).
    const point = peoplePoint(ctx);
    if (point === undefined) return;
    // The three small forms, each straight past the cap (answerMembersOnDemand). A read with none of their parameters is
    // answered below, byte for byte as before them.
    if (ctx.query.keys !== undefined || ctx.query.q !== undefined || ctx.query.limit !== undefined) {
        answerMembersOnDemand(ctx, point);
        return;
    }
    // Every other form is everyone (the whole directory, a delta of everyone who changed, everyone nearest first):
    // never where anyone can join in a minute, and refused before any row is read or any room asked for under the cap.
    if (refusedWholeDirectory(ctx)) return;
    const cursor = ctx.query.updatedAfter;
    // A delta from a phone with no sync since the face URLs changed shape (keys switched on or off, a new secret:
    // engine/avatar-keys.ts) is answered with the whole directory: every member's face at its URL as it is now. The phone
    // stores a delta's members over its own, so a whole one heals every face it holds.
    const facesHeal = faceUrlsChangedAfter(cursor);
    // The whole directory, the same for every reader let in, is one shared answer per members version
    // (members-snapshot.ts). Only the forms that differ by reader (lat/lng) or by cursor (a delta) are built per read.
    const shared = !point && (!cursor || facesHeal);
    const snapshotKey = shared ? membersSnapshotKey(getMembersVersion(), avatarKeysRequired()) : '';
    const ready = shared ? usableMembersSnapshot(snapshotKey) : null;
    const querySig = ctx.querystring ? '-' + crypto.createHash('sha256').update(ctx.querystring).digest('hex').slice(0, 8) : '';
    const etag = ready ? ready.etag : `W/"members-${getMembersVersion()}${querySig}"`;

    ctx.set('ETag', etag);
    // With faces behind a member-only key (G9a-2, engine/avatar-keys.ts) the body holds those keys, so no shared cache
    // may keep it either.
    ctx.set('Cache-Control', point || avatarKeysRequired() ? 'private, max-age=0, must-revalidate' : 'public, max-age=0, must-revalidate');
    // A phone's delta read says which identity epoch answered it, as the posts sync read does (services/identity-epoch.ts).
    if (ctx.query.updatedAfter) ctx.set(EPOCH_HEADER, syncEpochHeaderValue());

    const ifNoneMatch = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
    // The whole directory is confirmed only against the bytes of the current version's snapshot: with none built yet
    // for it, the check waits until it is (answer() below), never against the version tag, which none of its 200s carry.
    if (ifNoneMatch && (ready || !shared)) {
        const cleanInm = ifNoneMatch.replace(/^W\//, '');
        const cleanEtag = etag.replace(/^W\//, '');
        if (cleanInm === cleanEtag || ifNoneMatch.includes(cleanEtag)) {
            ctx.status = 304;
            return;
        }
    }
    if (ready) {
        // Under the cap too, weighed at what a send holds (a window of the shared bytes, and the bytes themselves while no
        // other send in flight holds them), and cut off at its deadline.
        await heavyRead(ctx, 'members-snapshot', () => sendMembersSnapshot(ctx, ready), () => snapshotSendWeight(ctx, ready));
        return;
    }

    // Pruned members are left out (as getMembers) so the directory matches the count reported by /api/community/info —
    // otherwise clients keep pruned members locally and read as permanently "out of sync" against the node's
    // pruned-excluding member count.
    //
    // Incremental delta: when the client passes ?updatedAfter=<ISO>, return only members who joined or changed their
    // profile (avatar/callsign/bio) since that cursor. This lets the client pick up new members and avatar changes every
    // sync cycle instead of waiting for the hourly full-directory snapshot. No param => full directory.
    //
    // Only the columns below are read, and a delta reads only the rows changed since its cursor (engine members.ts
    // getMemberDirectoryRows): reading every member's whole row for every request cost ~76 ms of CPU for a 513-byte
    // delta, and ~100 MB of heap for the full directory, at 26,000 members (the global node's load rehearsal). No photo
    // is read: each URL is made from the row's avatar_ref (@beanpool/core avatarUrlOf). Reading each photo to version
    // its URL ran a 256 MB heap out of memory with one full list at ~6,400 members with photos.
    const build = (): string => {
        const members = directoryMembers(directoryPeople(getMemberDirectoryRows(facesHeal ? undefined : ctx.query.updatedAfter || undefined)));

        return JSON.stringify(point ? withAreaDistances(members, point.lat, point.lng) : members);
    };
    const answer = () => {
        if (shared) {
            // Built for the members version as it is now (it may have moved while this reader waited under the cap), read
            // in the same turn as the rows. One that waited finds the snapshot an earlier reader built for that version.
            const key = membersSnapshotKey(getMembersVersion(), avatarKeysRequired());
            const snap = usableMembersSnapshot(key) ?? storeMembersSnapshot(key, build());
            ctx.set('ETag', snap.etag);
            // A reader holding these very bytes (a version move or a 60 s rebuild that changed nothing in it) needs none.
            if (ifNoneMatch && ifNoneMatch.includes(snap.etag.replace(/^W\//, ''))) {
                ctx.status = 304;
                return;
            }
            sendMembersSnapshot(ctx, snap);
            return;
        }
        const bodyStr = build();
        ctx.status = 200;
        ctx.type = 'application/json';
        ctx.body = bodyStr;
    };
    // The whole directory (every phone's first sync, and hourly) waits for room under the heavy-read cap
    // (heavy-reads.ts) or is answered "busy". A delta is the rows changed since its cursor, so only a recent cursor's is
    // small for sure: one at or after an hour ago (compared as the query compares it, as text) is the rows changed in
    // the last hour, and goes straight through. Any other (0, 1970, a phone back after a day, an array) can be the whole
    // directory, so it waits under the cap too, weighed by the last answer to that same cursor: a cursor's answer only
    // grows as members join, so a small one never stands in for a bigger one under its key.
    if (!cursor || facesHeal) await heavyRead(ctx, 'members', answer);
    else if (typeof cursor === 'string' && cursor >= new Date(Date.now() - MEMBERS_DELTA_FRESH_MS).toISOString()) answer();
    else await heavyRead(ctx, heavyReadKey('members-delta', { after: JSON.stringify(cursor) }), answer);
});

router.post('/api/admin/reports', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const result = getReports();
    ctx.body = { reports: result.reports, total: result.total, pendingCount: result.pendingCount };
});


    return router;
}
