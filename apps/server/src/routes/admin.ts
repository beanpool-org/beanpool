/**
 * Admin Management routes — password-gated actions for user management,
 * moderation, diagnostics, and admin inbox.
 */

import Router from '@koa/router';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getVersion, shownVersion } from '../version.js';
import {
    getAllMembers, getAllProfiles, getMember, getAdminMembersPage, parseAdminMemberPageKey, getAdminMemberCounts, type Member,
    getPosts, getCommunityHealth,
    getReports, getReportCount,
    adminSetCreditFrozen, creditFreezeRefusal, CREDIT_FREEZE_WORDS, broadcast, dispatchPushNotification,
    adminDeletePost, adminPruneUser, adminBulkDeletePosts,
    type EscrowRefundShortfall,
    adminPruneBranch, adminBroadcastAnnouncement, adminSendMessage,
    dismissReport, actionReport,
    getFirstNodeAdminPubkey, getAdminPubkey, isAdminPubkey, listNodeRoles, grantNodeRole, revokeNodeRole, isNodeOwner, isNodeAdmin, isOwnerLevelActor, nodeRoleOf, heldNodeRoleOf, type MemberNodeRole,
    getMemberTrustProfile,
    getMemberStats,
    getTradeTotals,
    getConversationsByMember, getConversationMessages, getUnreadCounts,
    getNodeConfig, updateNodeConfig,
    adminRejectProject,
    adminHaltDecision, adminAccelerateDecision,
    adminEmergencySuspend, adminLiftSuspension,
    getAllDecisions, tallyDecision, decisionForAdmin,
    getCommonsBalance,
    runLedgerAudit,
    getEscrowDisputes, countEscrowDisputes, getEscrowDispute, resolveEscrowDispute, type EscrowDisputeAction,
    lastActiveForViewer,
    restoreHiddenPost, restoreHiddenForumPost, liftModerationMute, liftRequestsLimit, pushServiceRefusals,
    hideBurst, undoBurst,
    removalVoteRefusal, branchRemovalRefusal, REMOVAL_IS_THE_VOTE_CODE, reportPauseRefusal, branchPrunePreview,
    countPeople,
} from '../state-engine.js';
import { listMutedMembers, onHold } from '../engine/auto-moderation.js';
import { forumPostWriter, reportedForumPost } from '../engine/forum-moderation.js';
import { listRequestLimits } from '../engine/request-limits.js';
import { listBrokenBalances, BROKEN_BALANCE_REPAIR, answerPotPaused } from '../engine/audit.js';
import { logAlertsLook, logBalanceLook, logDisputesLook, type TradeLookAction } from '../engine/community-health.js';
import {
    BURST, burstCleanupOn, burstKey, isBurstAccount, moderatorMayOpen, readBurst, checkBurstSelection, removeBurst, burstDigest,
    type BurstActorRole, type BurstRefusal,
} from '../engine/burst-cleanup.js';
import {
    decisionsOn, adminActionNeedsOwner, adminActionRemovesOwner, suspendReasonProblem, adminHideCase, adminHideReply,
    emergencySuspendRefusal, pauseChainRefusal, OPEN_PAUSES_PROOF_CODE, PAUSE_REFUSAL_CODES, ownerDecideTooFew, ownerDecisionRefusal,
    tallyForReader, pauseBranch, pauseBranchRefusal, branchPauseSelection,
    type OwnerOnlyAdminAction, type PauseRefusal,
} from '../decisions-engine.js';
import {
    getLocalConfig,
    getGatewayConfig, updateGatewayConfig,
} from '../config/local-config.js';
import { getConnectors } from '../connector-manager.js';
import { gatewayAllowlistRefusal, removedGatewaySwitchRefusal } from '../config/gateway.js';
import { clientIp, clientLimiterKey } from '../client-ip.js';
import { logger } from '../logger.js';
import { openReportedGroupLine } from '../engine/group-chat-report.js';
import { openReportedDmLine } from '../engine/dm-line-report.js';
import { openReportedComplaint, openReportedOutsideLine } from '../engine/relay-complaint.js';
import { admitSuggestion, settleSuggestion, suggestionAuditSuffix } from '../agent/suggestions.js';
import { noteSecurityEvent, OWNER_ALERT_WORDS } from '../services/security-signal.js';
import { db, getCrowdfundProjects } from '../db/db.js';
import { getFunnel, clampDays } from '../engine/funnel.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { expoAccessTokenStatus } from '../config/expo-access-token.js';
import { getWebVisits, clampVisitDays, VISIT_RETENTION_DAYS } from '../engine/web-visits.js';
import { getAppVersionCounts } from '../app-version-counts.js';
import { APP_PLATFORMS, appStoreCheckDisabled, getMinAppVersion, getMinAppVersionFrom, getPlatformFloorDetail, getAppStoreVersions } from '../app-store-versions.js';
import { issueCsrfToken, issueWsTicket, requireAdminRole, requirePhoneStepUp, requireFreshProof, TOKEN_REFUSED_CODE, lookTokenOf } from '../admin-auth.js';
import { isMemberKeySpelling, provenKeySpelling, BAD_KEY_CODE, BAD_KEY_ERROR } from '../engine/member-key.js';
import { NonceStore, verifyMemberSignature } from '../engine/member-signature.js';
import { SIGNED_FOR_HEADER, avatarUrlOf, hundredthsAsDecimalText, own, wordsFor } from '@beanpool/core';
import { listStrandedEscrows, writeOffStrandedEscrow } from '../engine/escrow-write-off.js';
import { describeRefundShortfall } from '../engine/posts.js';
import { setMemberBadge, BadgeError } from '../engine/badges.js';
import { blockedByCounts } from '../engine/blocked-by-count.js';
import { FREE_TAG_OFFER_AUTHORS, FREE_TAG_OFFER_DAYS, FreeTagRuleError, freeTagCounts, setFreeTagRule } from '../engine/free-tags.js';
import { emptyAccountRefusal, retireEmptyDuplicate, bringBackRetired, isRetiredKey, RETIRE_WORDS } from '../engine/retire-duplicate.js';
import { StandbyLedgerError } from '../config/node-role.js';
import { tellVoucherNotice } from '../engine/vouchers.js';
import type { RouteDeps } from './types.js';
import { ensureBeanPoolIdentity, BEANPOOL_LEARN_CHANNEL_ID } from '../engine/pulse-seed.js';
import { addChannel, deleteChannel, getChannel, ChannelError, type ChannelPlatform } from '../engine/creator-channels.js';
import { resolveChannel } from '../engine/pulse-resolver.js';
import { getPulseThumbnailService } from '../engine/pulse-thumbnail.js';
import {
    createAdminChallenge,
    getAdminChallenge,
    verifyAndSolveChallenge,
    consumeHandshakeToken,
    PHONE_HANDOFF_IDLE_TTL_MS,
    validateAdminSession,
    revokeAllMemberSessions,
    revokeAdminSession,
    enrolAdminOwnerKey,
    issueBreakGlassCode,
    retireBreakGlassCode,
    setAdminSessionCookie,
    clearAdminSessionCookie,
    ADMIN_SESSION_COOKIE,
} from '../admin-key-auth.js';
import {
    issueRekeyCode,
    cancelRekeyCode,
    completeRekey,
    getRekeyStatus,
    getOffboardPreview,
    executeOffboard,
    offboardRefusalFirst,
    type OffboardOptions,
} from '../engine/member-wizards.js';
import { bindRekeyByMatch, declineRekeyProposal, rekeyCodeUnderAttack, RekeyRedeemRefusal } from '../engine/rekey-redeem.js';
import { issueBringBackCode } from '../engine/bring-back.js';
import { getShutdownStatus, acknowledgeShutdownRecovery } from '../engine/shutdown-recovery.js';
import { getStandbyHealthBanner, watchesStandbys } from '../services/standby-health.js';
import { getOffboxHealth } from '../services/offbox-backups.js';
import { alertBookLostLately, serverAlertsBanner } from '../services/alerts.js';
import { directoryHeldBack, directoryPromiseStatus } from '../services/directory-publisher.js';
import { getUnhandledRejectionSummary } from '../process-handlers.js';
import { getDiskHealth, getStorageCleanPreview, cleanStorageAndCompressLogs, type DiskHealth } from '../engine/storage-health.js';
import { ANNOUNCEMENT_LIMITS } from '../engine/push-notices.js';
import { actionableKnockCount } from '../engine/knocks.js';
import { knowledgeDraftCount } from '../engine/knowledge-drafts.js';
import { likeContains, withoutTradeParty, parsePageKey, memberBadge, type SyncPage } from '@beanpool/engine';
import { heavyRead, heavyReadKey } from '../heavy-reads.js';

// The most post ids one POST /api/local/admin/posts/bulk-delete takes. The manager (PeopleSafetySection.tsx) and the
// node's own settings page (static/settings.js) send longer lists in batches of this size, one after another.
export const MAX_BULK_DELETE_POSTS = 200;

export function createAdminRoutes(deps: RouteDeps): Router {
    const router = new Router();
    const { checkAdminAuth, activeConnections, calculateAnalytics } = deps;

// ===================== WS TICKET ENDPOINT =====================
// Issues short-lived single-use ticket for WebSocket authentication, so no session id travels in a URL (which browser
// console & proxy logs capture).
router.post('/api/local/admin/ws-ticket', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // Bound to the session this request rides: the log socket ends with it.
    const ticket = issueWsTicket((ctx.state as any)?.adminSessionId);
    if (!ticket) {
        ctx.status = 401;
        ctx.body = { error: 'Your sign-in has ended' };
        return;
    }
    ctx.body = { ticket };
});

// ===================== CSRF TOKEN ENDPOINT =====================
// #133: A signed-in session calls this to receive a short-lived CSRF token, sent as X-CSRF-Token on its later admin
// state-mutation requests (defence-in-depth beyond the SameSite cookie).

router.post('/api/local/admin/csrf-token', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // For the session this request rides, and no other (admin-auth.ts, CSRF TOKEN STORE). Only a session reaches here: a
    // token is refused on this route (automation-tokens.ts isRefusedToEveryToken), a break-glass code opens enrolment only.
    const sessionId = (ctx.state as any)?.adminSessionId;
    if (typeof sessionId !== 'string' || !sessionId) {
        ctx.status = 401;
        ctx.body = { error: 'Not signed in: no admin session was sent', sessionExpired: true, notSignedIn: true };
        return;
    }
    const token = issueCsrfToken(sessionId);
    ctx.set('X-CSRF-Token', token);
    ctx.body = { csrfToken: token };
});

// ===================== KEY-BASED ADMIN AUTH & BREAK-GLASS ENDPOINTS =====================
// Implements docs/admin-surface.md §2 (all):
// Signed challenge auth for phone & desktop QR flow, single-use 60s handshake tokens,
// browser sessions (2h idle / 12h hard), instant revocation via session_epoch,
// and per-owner break-glass enrolment.

/**
 * POST /api/local/admin/auth/challenge
 * Requests a fresh 60-second challenge for signed authentication (desktop QR or phone).
 */
router.post('/api/local/admin/auth/challenge', async (ctx) => {
    const c = createAdminChallenge();
    ctx.body = {
        success: true,
        challengeId: c.challengeId,
        challenge: c.challenge,
        expiresAt: c.expiresAt,
    };
});

/**
 * POST /api/local/admin/auth/verify-challenge
 * Mobile app submits the signed challenge to mint a 60-second single-use handshake token.
 */
router.post('/api/local/admin/auth/verify-challenge', async (ctx) => {
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    const { challengeId, memberPubkey, signature, signedFor } = body;
    if (!challengeId || !memberPubkey || !signature) {
        ctx.status = 400;
        ctx.body = { error: 'challengeId, memberPubkey, and signature are required' };
        return;
    }

    const res = verifyAndSolveChallenge({ challengeId, memberPubkey, signature, signedFor });
    if (!res.ok) {
        let status = 400;
        if (res.status) {
            // 421 wrong_community, 426 app_too_old (engine/member-signature.ts)
            status = res.status;
        } else if (res.error?.includes('Challenge not found')) {
            status = 404;
        } else if (res.error?.includes('signature') || res.error?.includes('Signature') || res.error?.includes('role') || res.error?.includes('inactive') || res.error?.includes('Member not found')) {
            status = 403;
        }
        ctx.status = status;
        ctx.body = { error: res.error, ...(res.code ? { code: res.code } : {}) };
        return;
    }

    ctx.body = {
        success: true,
        handshakeToken: res.handshakeToken,
        expiresAt: res.expiresAt,
        memberPubkey: res.memberPubkey,
        role: res.role,
    };
});

/**
 * GET /api/local/admin/auth/challenge/:challengeId
 * Status only: pending, resolved or expired. It never returns the handshake token, the signer or the role.
 * The id is not a secret worth a sign-in (it travels in a QR or a log line), and the token already goes to the
 * one party that proved the key, in the verify-challenge response. A browser waiting on a phone uses the
 * browser-bound pairing instead (settings-signin-pairing).
 */
router.get('/api/local/admin/auth/challenge/:challengeId', async (ctx) => {
    const c = getAdminChallenge(ctx.params.challengeId);
    if (!c || c.status === 'expired') {
        ctx.status = 404;
        ctx.body = { error: 'Challenge not found or expired', status: 'expired' };
        return;
    }
    ctx.body = { status: c.status, expiresAt: c.expiresAt };
});

/**
 * POST /api/local/admin/auth/exchange
 * Exchanges single-use 60s handshake token for a browser session (15 min idle / 12h hard).
 * Single-use: burned immediately, replays rejected.
 * Its one caller is /settings redeeming the phone app's "Manage" hand-off (#handoff=…, apps/manager/src/lib/key-session.ts),
 * a page in the phone's in-app browser that App Lock can't always cover: so the short idle (PHONE_HANDOFF_IDLE_TTL_MS).
 */
router.post('/api/local/admin/auth/exchange', async (ctx) => {
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    const token = body.token || (ctx.query?.token as string);
    if (!token) {
        ctx.status = 400;
        ctx.body = { error: 'token is required' };
        return;
    }

    const res = consumeHandshakeToken(token, Date.now(), { idleTtlMs: PHONE_HANDOFF_IDLE_TTL_MS });
    if (!res.ok) {
        ctx.status = 401;
        ctx.body = {
            error: res.error,
            replay: res.replay,
            expired: res.expired,
            revoked: res.revoked,
            // Whose link it was (only to the holder of the token): /settings compares it with any sign-in still live here.
            mintedFor: res.mintedFor,
        };
        return;
    }

    // The session's id goes in the httpOnly cookie and nowhere else: in the body, a script on the page could read it
    // and use it from anywhere, without the cookie or a CSRF token (Fable's web review, L3).
    // The session this browser held is ended, as a password sign-in ends it (AUTH-06): replaced here, it would otherwise
    // stay valid until its idle limit.
    const held = ctx.cookies.get(ADMIN_SESSION_COOKIE);
    if (held) revokeAdminSession(held);
    setAdminSessionCookie(ctx, res.sessionId!);
    if (res.csrfToken) {
        ctx.set('X-CSRF-Token', res.csrfToken);
    }
    ctx.set('Cache-Control', 'no-store');
    ctx.body = {
        success: true,
        csrfToken: res.csrfToken,
        memberPubkey: res.memberPubkey,
        role: res.role,
        hardExpiresAt: res.hardExpiresAt,
        idleExpiresAt: res.idleExpiresAt,
    };
});

// "Sign me out everywhere" from the app: its own nonces, within a 60-second window (engine/member-signature.ts).
const revocationNonces = new NonceStore(60_000);

/**
 * POST /api/local/admin/auth/revoke-all — "Sign out everywhere" (Settings' Owners & admins, the app's admin rows).
 * Revoke all web sessions for a member by bumping session_epoch in SQLite. Who can end whose:
 *   - a key session (owner, admin, moderator) or the app's signed request: the caller's own; the signed request always
 *     the signer's, whatever the body names;
 *   - an owner's key session: another member's too, named in the body (from the phone, after its unlock again);
 *   - an automation token: nobody's (403 token_not_allowed, as on every sign-in route).
 * test-automation-tokens section 4b measures each over HTTP.
 */
router.post('/api/local/admin/auth/revoke-all', async (ctx) => {
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    let targetPubkey = body.memberPubkey || body.pubkey;
    // The caller's own key, from their authentication alone (a key session, or the app's signature), never the body.
    let selfPubkey = '';

    // Check if called with an active admin session
    const isAuthed = await checkAdminAuth(ctx as any);
    // An automation token has no sessions of its own, so it signs out nobody: checkAdminAuth refuses it here as on every
    // sign-in route (403 token_not_allowed), and that answer stands rather than falling through to the app's signature.
    if (!isAuthed && ctx.status === 403 && (ctx.body as any)?.code === TOKEN_REFUSED_CODE) return;
    if (isAuthed) {
        const callerPubkey = (ctx.state as any)?.actor;
        const callerRole = (ctx.state as any)?.adminRole;
        if ((ctx.state as any)?.isKeySession && typeof callerPubkey === 'string') selfPubkey = callerPubkey;
        if (callerRole !== 'owner' && callerPubkey && targetPubkey && targetPubkey !== callerPubkey) {
            ctx.status = 403;
            ctx.body = { error: 'Non-owner administrators can only revoke their own sessions' };
            return;
        }
        // Signing someone else out everywhere is owner-only (above): from the phone it asks for its unlock again. Ending
        // your own sessions is not asked.
        if (targetPubkey && targetPubkey !== callerPubkey && !requirePhoneStepUp(ctx)) return;
        targetPubkey = targetPubkey || callerPubkey;
    } else {
        // Allow mobile app with signed headers (X-Public-Key, X-Signature). This path skips the signature middleware, so
        // the signer is taken here as the middleware takes it: in the one spelling (engine/member-key.ts
        // provenKeySpelling). The signature check forgives case, so as sent, a key in capitals was the row an old door
        // stored under that spelling, and "sign me out everywhere" ended that row's sessions instead of the member's.
        // Verified as every signed request is (engine/member-signature.ts): signed for this community (421 for
        // another's, 426 for the old format, unchecked: CUT4), and the nonce spent only once all of that holds.
        const pubKeyHex = provenKeySpelling(ctx.get('X-Public-Key'));
        const signatureBase64 = ctx.get('X-Signature');
        if (pubKeyHex && signatureBase64 && nodeRoleOf(pubKeyHex)) {
            const timestampHeader = ctx.get('X-Timestamp');
            const nonce = ctx.get('X-Nonce');
            const ts = Number(timestampHeader);
            if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 60_000 || !nonce) {
                ctx.status = 401;
                ctx.body = { error: 'Missing or stale timestamp / nonce headers' };
                return;
            }
            const signedForHeader = ctx.headers[SIGNED_FOR_HEADER.toLowerCase()];
            const verdict = verifyMemberSignature({
                pubKeyHex, signature: signatureBase64, timestamp: timestampHeader, nonce,
                method: ctx.method, path: ctx.path, body: (ctx as any).rawBody ?? '',
                signedFor: typeof signedForHeader === 'string' ? signedForHeader : null,
            }, {
                consumeNonce: true, freshnessMs: 60_000, nonces: revocationNonces, client: clientLimiterKey(ctx),
                perMinute: getGatewayConfig().rateLimiting?.maxRequestsPerMinute ?? 120,
            });
            if (verdict.ok) {
                targetPubkey = verdict.signer;
                selfPubkey = verdict.signer;
            } else {
                ctx.status = verdict.status === 403 || verdict.status === 400 ? 401 : verdict.status;
                if (verdict.retryAfterSec) ctx.set('Retry-After', String(verdict.retryAfterSec));
                ctx.body = verdict.code ? { error: verdict.error, code: verdict.code } : { error: verdict.error };
                return;
            }
        } else {
            ctx.status = 401;
            ctx.body = { error: 'Unauthorized: valid admin session or signature required' };
            return;
        }
    }

    // Anyone who can hold a key session (owner, admin, moderator) can end their own.
    if (!targetPubkey || !nodeRoleOf(targetPubkey)) {
        ctx.status = 401;
        ctx.body = { error: 'Unauthorized or target member holds no node role' };
        return;
    }

    const newEpoch = revokeAllMemberSessions(targetPubkey);
    // An owner signing out their OWN sessions everywhere (a key session naming itself or nobody, or the app's signed
    // request) also retires their break-glass code (#1531), so a code a stolen session made does not outlive it. Signing
    // someone else out leaves their code alone.
    const breakGlassCodeRetired = !!selfPubkey && selfPubkey === targetPubkey && nodeRoleOf(targetPubkey) === 'owner'
        && retireBreakGlassCode(targetPubkey);
    clearAdminSessionCookie(ctx);
    ctx.status = 200;
    ctx.body = {
        success: true,
        memberPubkey: targetPubkey,
        sessionEpoch: newEpoch,
        breakGlassCodeRetired,
    };
});

/**
 * GET /api/local/admin/auth/session
 * Returns authentication status and active member details.
 */
router.get('/api/local/admin/auth/session', async (ctx) => {
    const rawToken =
        (ctx.cookies && typeof ctx.cookies.get === 'function' ? ctx.cookies.get('admin_session') : null) ||
        (typeof ctx.get === 'function' ? ctx.get('x-admin-session') : null) ||
        ctx.request?.headers?.['x-admin-session'] ||
        ctx.headers?.['x-admin-session'];
    const sessionToken = Array.isArray(rawToken) ? rawToken[0] : (rawToken ? String(rawToken) : null);

    if (sessionToken) {
        const res = validateAdminSession(sessionToken);
        if (res.valid && res.session) {
            ctx.body = {
                authenticated: true,
                isKeySession: true,
                memberPubkey: res.session.memberPubkey,
                // Whose session, in words: /settings names it when a link from the phone finds someone else signed in.
                callsign: getMember(res.session.memberPubkey)?.callsign ?? null,
                role: res.session.role,
                sessionEpoch: res.session.sessionEpoch,
                hardExpiresAt: res.session.hardExpiresAt,
                idleExpiresAt: res.session.idleExpiresAt,
            };
            return;
        }
    }

    ctx.status = 200;
    ctx.body = { authenticated: false };
});

/**
 * POST /api/local/admin/auth/logout
 * Destroys current session and clears cookie.
 */
router.post('/api/local/admin/auth/logout', async (ctx) => {
    const rawToken =
        (ctx.cookies && typeof ctx.cookies.get === 'function' ? ctx.cookies.get('admin_session') : null) ||
        (typeof ctx.get === 'function' ? ctx.get('x-admin-session') : null) ||
        ctx.request?.headers?.['x-admin-session'] ||
        ctx.headers?.['x-admin-session'];
    const sessionToken = Array.isArray(rawToken) ? rawToken[0] : (rawToken ? String(rawToken) : null);
    if (sessionToken) {
        revokeAdminSession(sessionToken);
    }
    clearAdminSessionCookie(ctx);
    ctx.body = { success: true };
});

/**
 * POST /api/local/admin/auth/enrol
 * POST /api/local/admin/auth/break-glass/enrol
 * Enrols a member key and generates a unique per-owner break-glass code.
 * With the break-glass/enrol route, the only routes an owner's break-glass code opens (admin-auth.ts).
 */
/**
 * Whether a role change needs an owner (engine/node-roles.ts): it names 'owner' or 'admin', or its target holds owner or
 * admin now (a grant replaces the role the target holds, so "grant moderator" to a co-owner removes an owner). Such a
 * change from the phone's Manage hand-off asks for its unlock again (admin-auth.ts requirePhoneStepUp), as every
 * owner-only route does; an admin appointing or removing a moderator is not asked.
 */
/**
 * The proof a role change that needs an owner asks for (roleChangeNeedsOwner), and a re-key of an owner or admin, which
 * moves their role to the new key (rekeyProof). An owner: the fresh proof every time (design case 18, C6 and C8), so a
 * stolen session can't give a key of its own an owner's or admin's role (enrol, node-roles, re-key), or take one away
 * with a role change. Removing (pruning, offboarding) or suspending an owner asks it too (ownerRemovalProof; #1984
 * confirmation N-1, Marty 15 Oct). Anyone else (an admin, a break-glass code) is
 * asked what they were asked before, the phone step-up, and the engine decides as it always has: it refuses them unless
 * the node has no acting owner (grantNodeRole's bootstrap, #1006), and a break-glass code is the owners' recovery factor
 * itself.
 */
async function roleChangeProof(ctx: any, code: unknown, action: string): Promise<boolean> {
    const state = ctx.state || {};
    if (state.adminRole === 'owner' && !state.isBreakGlassAuth) return requireFreshProof(ctx, code, action);
    return requirePhoneStepUp(ctx);
}

function roleChangeNeedsOwner(targetPubkey: string, role: string): boolean {
    if (role === 'owner' || role === 'admin') return true;
    const held = heldNodeRoleOf(targetPubkey);
    return held === 'owner' || held === 'admin';
}

/**
 * The step-up on a suspension or Decision action that only an owner may make on this target (decisions-engine
 * adminActionNeedsOwner, the engine's own owner-only conditions): suspending an owner, pausing a member again within 30
 * days of a vote on removing them that ended without removing them (decisions-engine repauseNeedsOwner, by the suspend
 * route or through a report), lifting or halting what gives back
 * an owner's or admin's role, cutting short an owner's or admin's removal, removing (pruning, offboarding) an owner or
 * admin, cancelling their re-key code or declining a phone on it (making or using the code asks more: rekeyProof; removing
 * or suspending an owner asks more: ownerRemovalProof). From the phone's Manage hand-off it asks for its unlock again
 * (requirePhoneStepUp). `actor` is the one the engine is given.
 * Answers 403 and returns false when that is due.
 */
function stepUpIfOwnerOnly(ctx: any, action: OwnerOnlyAdminAction, target: string, actor = ''): boolean {
    // An automation token acts for the owner who made it but never as them: what an owner may do to themselves (prune
    // their own branch) is still an owner's action, so it is refused to the token (requirePhoneStepUp).
    const asActor = ctx.state?.automationTokenId ? '' : actor;
    return !adminActionNeedsOwner(action, target, asActor) || requirePhoneStepUp(ctx);
}

/**
 * Removing or suspending an owner (decisions-engine adminActionRemovesOwner: pruning, offboarding, a branch with one in
 * it, cutting short one's removal, an emergency suspension or one through a report): an owner gives the fresh proof each
 * time (roleChangeProof), so a stolen session can't strip the other owners (#1984 confirmation N-1; Marty, 15 Oct, card
 * owner-stolen-session: "Yes to both"). Anyone else is asked the step-up, and the engine refuses them as it always has.
 * Any other target (an admin, a member) is asked what stepUpIfOwnerOnly asks, as before. The code comes as the body's
 * `code` or the X-Fresh-Proof header.
 */
async function ownerRemovalProof(ctx: any, action: OwnerOnlyAdminAction, target: string, actor = ''): Promise<boolean> {
    const asActor = ctx.state?.automationTokenId ? '' : actor;
    if (!adminActionRemovesOwner(action, target, asActor)) return stepUpIfOwnerOnly(ctx, action, target, actor);
    const code = (ctx as any).requestBody?.code ?? ctx.get('x-fresh-proof');
    return roleChangeProof(ctx, code, 'remove or suspend an owner');
}

/**
 * The pause tripwire's proof (removal by vote S4, design §3.4; decisions-engine.ts pauseChainRefusal): an admin with
 * OPEN_PAUSES_BEFORE_PROOF pauses whose votes are still open makes another only with an owner's fresh proof, the one the
 * owner-only routes ask (requireFreshProof). An owner gives it; it stands for the proof pausing an owner
 * asks too (ownerRemovalProof), so a code is never asked twice. An admin who is no owner can't give it, and is refused in
 * the engine's words. Asked only once nothing else refuses the pause. Answers and returns false when refused.
 */
async function openPausesProof(ctx: any, refusal: PauseRefusal): Promise<boolean> {
    if (ctx.state?.adminRole !== 'owner') {
        ctx.status = refusal.status;
        ctx.body = { error: refusal.error, code: refusal.code };
        return false;
    }
    const code = (ctx as any).requestBody?.code ?? ctx.get('x-fresh-proof');
    return requireFreshProof(ctx, code, 'pause someone while five of your pauses still wait on their votes');
}

/**
 * Making or using a re-key code for an owner or admin (#1984 confirmation R1): the code suspends the target and stops
 * their key, and binding it moves their role to the new key (engine/member-wizards.ts). So an owner gives the fresh proof
 * each time (roleChangeProof); anyone else gets the step-up and the engine's refusal (assertMayRekey). Cancelling a code
 * or declining a phone gives back, so those keep the step-up (stepUpIfOwnerOnly). A member's or moderator's re-key asks
 * nothing more. `complete` already has a `code` (the re-key code), so the fresh code may come as the X-Fresh-Proof header.
 */
async function rekeyProof(ctx: any, target: string, code: unknown): Promise<boolean> {
    if (!adminActionNeedsOwner('rekey', target)) return true;
    return roleChangeProof(ctx, code, 're-key an owner or admin');
}

const handleEnrol = async (ctx: any) => {
    // First, so a refusal is never cached either: a new owner's answer carries their break-glass code (#1531).
    ctx.set('Cache-Control', 'no-store');
    if (!(await checkAdminAuth(ctx as any))) return;
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    const targetPubkey = body.memberPubkey || body.publicKey || body.pubkey || (ctx.state as any)?.actor;
    if (!targetPubkey) {
        ctx.status = 400;
        ctx.body = { error: 'memberPubkey is required' };
        return;
    }
    // One key, one spelling (engine/member-key.ts): a role is for a member's key as this community keeps it, never a row
    // a door stored under another spelling before that rule (reportMisspeltMemberKeys). Before any lookup or write.
    if (!isMemberKeySpelling(targetPubkey)) {
        ctx.status = 400;
        ctx.body = { error: BAD_KEY_ERROR, code: BAD_KEY_CODE };
        return;
    }

    const callerRole = (ctx.state as any)?.adminRole;
    const isBreakGlass = !!(ctx.state as any)?.isBreakGlassAuth;
    const requestedRole = body.role || 'owner';
    // The role's value before the proof, as the node-roles route checks it: a misspelt role must not spend a code (#2018 NB2).
    if (requestedRole !== 'owner' && requestedRole !== 'admin' && requestedRole !== 'moderator') {
        ctx.status = 400;
        ctx.body = { error: "role must be 'owner', 'admin', or 'moderator'" };
        return;
    }

    // Enrol never bootstraps an owner: an owner key comes from an owner or a break-glass code,
    // full stop. The node-roles route DOES bootstrap, and #1006 was the two disagreeing about whether a
    // node whose sole owner is suspended has an owner. They cannot disagree again: both reach
    // `grantNodeRole`, and `nodeHasOwner()` answers that question once, inside it.
    if (requestedRole === 'owner' && !isBreakGlass && callerRole !== 'owner') {
        ctx.status = 403;
        ctx.body = { error: 'Only a node owner can enrol an owner key or generate break-glass credentials' };
        return;
    }
    // An owner's or admin's key, by an owner: the fresh proof every time (design case 18, C6), so a stolen session cannot
    // leave a key of its own behind. A break-glass code is the factor itself: unchanged.
    if (roleChangeNeedsOwner(targetPubkey, requestedRole) && !(await roleChangeProof(ctx, body.code, 'enrol an owner or admin key'))) return;

    try {
        const res = enrolAdminOwnerKey({
            targetPubkey,
            actorPubkey: (ctx.state as any)?.actor,
            isBreakGlass,
            role: requestedRole,
            madeBy: isBreakGlass ? 'break-glass' : 'key-session',
        });
        ctx.body = {
            success: true,
            memberPubkey: res.memberPubkey,
            role: res.role,
            ...(res.breakGlassCode ? {
                breakGlassCode: res.breakGlassCode,
                message: 'Store this break-glass code securely. It will only be shown once.',
            } : {}),
            alertEmitted: res.alertEmitted,
        };
    } catch (e: any) {
        ctx.status = Number(e?.status) || 400;
        ctx.body = { error: e?.message || 'Failed to enrol admin key' };
    }
};

router.post('/api/local/admin/auth/enrol', handleEnrol);
router.post('/api/local/admin/auth/break-glass/enrol', handleEnrol);

/**
 * POST /api/local/admin/auth/break-glass/issue
 * Settings' "Make a break-glass code": a new code for an owner, shown once; the owner's earlier code stops working.
 * Owners only, signed in with their own key: a key session makes one for its own key and nobody else's. A break-glass
 * code does not reach this route (admin-auth.ts opens only the enrol routes to it).
 */
router.post('/api/local/admin/auth/break-glass/issue', async (ctx) => {
    // First, so a refusal is never cached either (#1531).
    ctx.set('Cache-Control', 'no-store');
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner'], 'Only a node owner can make a break-glass code')) return;
    const state = ctx.state as any;
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    if (!state.isKeySession) {
        ctx.status = 403;
        ctx.body = { error: 'A break-glass code is made by its own owner: sign in with that owner\'s key' };
        return;
    }
    const target: string = state.actor;
    if (body.memberPubkey && body.memberPubkey !== target) {
        ctx.status = 403;
        ctx.body = { error: 'A break-glass code is made by its own owner: sign in with that owner\'s key' };
        return;
    }
    // A break-glass code is a full owner credential for one enrolment: the fresh proof every time (design case 18, C7).
    // Last, after the checks of the request itself: a current code is spent when it is checked (#2002 NB1). Whether the
    // named key holds the owner role is the engine's answer, after it.
    if (!(await requireFreshProof(ctx, body.code, 'make a break-glass code'))) return;
    try {
        const code = issueBreakGlassCode(target, 'their own key session', 'key-session');
        ctx.body = {
            success: true,
            memberPubkey: target,
            breakGlassCode: code,
            message: 'Store this break-glass code securely. It will only be shown once.',
        };
    } catch (e: any) {
        ctx.status = Number(e?.status) || 400;
        ctx.body = { error: e?.message || 'Could not make a break-glass code' };
    }
});

// ===================== LEDGER AUDIT ENDPOINTS =====================
// #129: On-demand audit + drift acknowledgment endpoints.
// Operators can call ledger-audit to inspect the current conservation state,
// and ledger-rebaseline to acknowledge known pre-existing drift with a written note.

router.post('/api/local/admin/ledger-audit', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        const result = runLedgerAudit();
        // Which balances aren't a number, and what to do (#1445 re-review): a count alone left the operator to find them.
        const broken = result.badBalances > 0 ? listBrokenBalances() : null;
        ctx.body = {
            success: true,
            sumBalances: result.sumBalances,
            baseline: result.baseline,
            drift: result.drift,
            strandedEscrows: result.strandedEscrows,
            badBalances: result.badBalances,
            ok: result.ok,
            ...(broken ? { brokenBalances: broken.accounts, ...(broken.total > broken.accounts.length ? { brokenBalancesMore: broken.total - broken.accounts.length } : {}), repair: BROKEN_BALANCE_REPAIR } : {}),
        };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Ledger audit failed' };
    }
});

router.post('/api/local/admin/ledger-rebaseline', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // A new baseline hides drift, and the audit is the owners' (design case 18, D2).
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can set a new ledger baseline')) return;
    // #129: Rebaseline MUST include a written explanation so drift is documented,
    // not silently accepted. "I rebaselined" with no context is not acceptable.
    const { reason } = (ctx as any).requestBody || {};
    if (!reason || String(reason).trim().length < 10) {
        ctx.status = 400;
        ctx.body = { success: false, error: 'reason is required (minimum 10 characters) — document why the drift is acceptable' };
        return;
    }
    // Sanitize reason: strip control characters and cap at 500 chars to prevent log injection.
    // The control characters ARE the target here. This strips them out of an admin-supplied reason
    // before it reaches the logs, so a crafted string cannot forge log lines or smuggle terminal
    // escapes into an operator's console. Matching them is the whole point of the expression; the
    // rule exists to catch them appearing by accident, which is not this.
    // eslint-disable-next-line no-control-regex
    const sanitizedReason = String(reason).replace(/[\r\n\t\x00-\x1F\x7F]/g, ' ').trim().slice(0, 500);
    try {
        const result = runLedgerAudit();
        // A ledger holding a balance that isn't a finite number has no sum to set a baseline at: one of 9e999 makes the
        // sum Infinity, which this wrote as the baseline and answered "ok". Those rows are mended first (#1445 review).
        if (result.badBalances > 0 || !Number.isFinite(result.sumBalances)) {
            // Named, with the way to mend them (#1445 re-review): no route or Settings control mends a balance.
            const broken = listBrokenBalances();
            const named = broken.accounts.map((b) => `${b.account}${b.callsign ? ` (${b.callsign})` : ''} holds ${b.holds}`).join('; ');
            const more = broken.total > broken.accounts.length ? `; and ${broken.total - broken.accounts.length} more` : '';
            ctx.status = 409;
            ctx.body = {
                success: false,
                error: `${result.badBalances} account balance(s) are not a number, so the ledger has no total to set a new baseline at. `
                    + `Nothing was changed. ${named ? `They are: ${named}${more}. ` : ''}${BROKEN_BALANCE_REPAIR}`,
                brokenBalances: broken.accounts,
                repair: BROKEN_BALANCE_REPAIR,
            };
            return;
        }
        // Whole hundredths (every balance was a number, asked just above): the baseline is the integer as text, read back
        // exactly by LedgerAudit; the note says it in Beans.
        const normalizedBaseline = String(result.sumBalances);
        const note = `[${new Date().toISOString()}] rebaselined at ${hundredthsAsDecimalText(result.sumBalances)} Beans (drift was ${hundredthsAsDecimalText(result.drift)}): ${sanitizedReason}`;
        // Wrap both writes in a transaction so baseline and note are always consistent.
        db.transaction(() => {
            db.prepare(`INSERT INTO node_config (key, value) VALUES ('ledger_audit_baseline', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(normalizedBaseline);
            db.prepare(`INSERT INTO node_config (key, value) VALUES ('ledger_audit_rebaseline_note', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(note);
        })();
        console.log(`📐 [LedgerAudit] Rebaselined by admin: ${note}`);
        ctx.body = { success: true, ok: true, newBaseline: result.sumBalances, note };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Rebaseline failed' };
    }
});

// ===================== STRANDED ESCROW WRITE-OFF =====================
// A negative escrow left by the pre-#1099 removal refunds is written off from the Commons, recorded
// (engine/escrow-write-off.ts). Listing is open to any admin, like the audit itself; writing off is owner level.

router.get('/api/local/admin/stranded-escrows', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        const listed = listStrandedEscrows();
        // A look at the trades these escrows were stuck in, like a look at the disputes (review r4177560417 item 4): a
        // line of its own in the log the owner and admins read, naming each trade (or the escrow, when its trade is
        // gone), first.
        if (!logDisputesOrRefuse(ctx, 'stranded_escrows_read', listed.escrows.map(e => e.tradeId ?? e.escrowId))) return;
        ctx.body = { success: true, ...listed };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Failed to list stranded escrows' };
    }
});

router.post('/api/local/admin/stranded-escrows/:escrowId/write-off', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can write off an escrow from the Commons')) return;
    // Never read the actor from the body: a key session's member, or 'owner:password' under the password.
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    const body = (ctx as any).requestBody || {};
    const result = writeOffStrandedEscrow(ctx.params.escrowId, actor, body.reason, { confirmDeficit: body.confirmDeficit === true });
    if (!result.ok) {
        const { ok: _ok, status, ...refusal } = result;
        ctx.status = status;
        ctx.body = { success: false, ...refusal };
        return;
    }
    // The log redacts anything shaped like a 64-hex key, so a key session's actor goes in short, as on the other
    // admin lines here. The full signer is on the ledger row's auth_signer, which `transactionId` points to.
    logger.info('ADMIN', `Wrote off stranded ${result.escrowId} from the Commons: ${result.amount_c} hundredths (Commons ${result.commonsBefore_c} → ${result.commonsAfter_c})`, {
        escrowId: result.escrowId,
        tradeId: result.tradeId,
        amount_c: result.amount_c,
        transactionId: result.transactionId,
        commonsBefore_c: result.commonsBefore_c,
        commonsAfter_c: result.commonsAfter_c,
        actor: /^[0-9a-f]{64}$/i.test(actor) ? actor.substring(0, 12) : actor,
        memo: result.memo,
    });
    const { ok: _ok, ...written } = result;
    ctx.body = { success: true, ...written };
});

// ===================== SYNC AUDIT LOG ENDPOINT =====================
// #134: Read-only view of the mirror sync audit trail.
// Returns the most recent sync imports ordered by time, optionally filtered by peer.

router.get('/api/local/admin/sync-audit-log', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        // parseInt + clamp to [1, 500]: prevents negative-limit DoS (LIMIT -1 disables the cap in SQLite).
        const parsedLimit = parseInt(String(ctx.query.limit), 10);
        const limit = Math.max(1, Math.min(isNaN(parsedLimit) ? 50 : parsedLimit, 500));
        const peerFilter = ctx.query.peer ? String(ctx.query.peer) : null;

        // Real COUNT(*) of all matching rows, not just the returned page slice.
        const countRow = peerFilter
            ? db.prepare(`SELECT COUNT(*) as c FROM sync_audit_log WHERE origin_peer_id = ?`).get(peerFilter)
            : db.prepare(`SELECT COUNT(*) as c FROM sync_audit_log`).get();
        const total = (countRow as { c: number })?.c || 0;

        const rows = peerFilter
            ? db.prepare(`SELECT * FROM sync_audit_log WHERE origin_peer_id = ? ORDER BY synced_at DESC LIMIT ?`).all(peerFilter, limit)
            : db.prepare(`SELECT * FROM sync_audit_log ORDER BY synced_at DESC LIMIT ?`).all(limit);
        ctx.body = { success: true, entries: rows, total };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Failed to query sync audit log' };
    }
});

// ===================== ADMIN ACTIONS (Requires Password) =====================

/**
 * Full community health, including `flags`.
 *
 * The public GET /api/community/health deliberately omits `flags` — it answers
 * unauthenticated and the flags carry fraud analysis and member public keys. The node's
 * own settings dashboard is an admin surface and still needs them, so it asks here.
 * checkAdminAuth tarpits wrong passwords; the public route must never be given an
 * auth check of its own, or it becomes an unthrottled password oracle.
 */
router.post('/api/local/admin/health', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = healthFor(ctx);
});

/**
 * A background check of the alerts (the manager's five-minute tick, the built-in page's reloads) is no admin's look: it
 * asks with `alerts: 'summary'` and gets each alert's kind and severity, the ones that name members with no member, no
 * description and no Beans, and nothing is logged (review r4177560410).
 */
function wantsAlertsSummary(ctx: any): boolean {
    const body = (ctx as any).requestBody || (ctx as any).request?.body || {};
    return body?.alerts === 'summary' || ctx.query?.alerts === 'summary';
}

function alertsSummary<T extends { flags: Array<{ type: string; severity: string; description: string; members: string[] }> }>(health: T): T {
    return {
        ...health,
        flags: health.flags.map(f => (Array.isArray(f.members) && f.members.length)
            ? { type: f.type, severity: f.severity, description: 'An alert that names members: open the alerts to see it.', members: [], namesHidden: true }
            : f),
    } as T;
}

/**
 * The manager's background check: each alert's kind and severity, names-free, the reports' count, and each report's id
 * (the same reports /admin/data lists, no reporter, member or reason), which is what lights the manager's ALERT dot for a
 * report filed since its last full read and keeps a report it dismissed dark (confirmation 1, r4177719213). Logs nothing.
 */
router.post('/api/local/admin/alerts-summary', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.set('Cache-Control', 'no-store');
    const reportIds = db.prepare('SELECT id FROM abuse_reports ORDER BY created_at DESC').pluck().all() as string[];
    ctx.body = { flags: alertsSummary(getCommunityHealth()).flags, reportCount: getReportCount(), reportIds };
});

function healthFor(ctx: any) {
    const health = getCommunityHealth();
    return wantsAlertsSummary(ctx) ? alertsSummary(health) : withLoggedAlerts(ctx, health);
}

/**
 * The fraud alerts that name members are an admin's look at those members' trades (queue item 29, Marty 4 Oct): a line
 * per member named in the log the owner and admins read, first. Not logged (a standby, which writes no plain table):
 * the alerts that name someone are left out of the answer.
 */
function withLoggedAlerts<T extends { flags: Array<{ members: string[] }> }>(ctx: any, health: T): T {
    try {
        logAlertsLook((ctx.state as any)?.actor || 'owner:password', health.flags, lookTokenOf(ctx));
        return health;
    } catch {
        return { ...health, flags: health.flags.filter(f => !(Array.isArray(f.members) && f.members.length)) };
    }
}

/**
 * The banner's alerts for an owner's diagnostics, or undefined (left out of the answer) when the book can't be read, or
 * was begun again in the last day because it couldn't be: its empty list is no "all clear".
 */
function readableServerAlerts(): ReturnType<typeof serverAlertsBanner> | undefined {
    try {
        return alertBookLostLately() ? undefined : serverAlertsBanner();
    } catch {
        return undefined;
    }
}

/**
 * The most members and posts /admin/data sends whole, in one answer, to a reader that asks for the lists (an older owner
 * console, Settings' moderation page, scripts/grant-operator.mjs). Built in one go on the main thread, that answer cost a
 * 10,000-member node 5 s with everything else waiting, 11.6 MB, and killed a 100,000-member one (out of heap after 65 s;
 * capacity report 5 Nov, bottleneck 3). At these sizes it is about 1.2 MB and half a second, under the heavy-read cap.
 * Past them the node says so (413, `code: admin_data_paged`) and the reader pages: /admin/data/members and /data/posts.
 */
const ADMIN_DATA_WHOLE_MAX_MEMBERS = 1_000;
const ADMIN_DATA_WHOLE_MAX_POSTS = 3_000;
const ADMIN_DATA_PAGED_CODE = 'admin_data_paged';
/** A page of members: at most, and when no size is asked. Each row reads its member's trust profile (about 0.5 ms). */
const ADMIN_MEMBERS_PAGE_MAX = 200;
const ADMIN_MEMBERS_PAGE_DEFAULT = 100;
/** A page of posts: at most, and when no size is asked. */
const ADMIN_POSTS_PAGE_MAX = 100;
const ADMIN_POSTS_PAGE_DEFAULT = 50;

function pageLimit(asked: unknown, fallback: number, max: number): number {
    const n = typeof asked === 'number' ? asked : parseInt(String(asked ?? ''), 10);
    return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

/**
 * Who may read how many members have blocked someone (engine/blocked-by-count.ts): the person signed in to Settings by their
 * own key, an owner, an admin or (the reports only) a moderator. Null for an automation token, whoever made it, and for a
 * request that names nobody: they are sent no number.
 */
function blockCountReader(ctx: any): string | null {
    const s = ctx.state ?? {};
    return s.isKeySession === true && !s.automationTokenId && typeof s.actor === 'string' ? s.actor : null;
}

/** The reports, each with how many members have blocked the member it is about; none on a report about the reader. */
function withBlockedByCount<T extends { targetPubkey?: string }>(ctx: any, reports: T[]): (T & { blockedByCount?: number })[] {
    const counts = blockedByCounts(reports.map(r => r.targetPubkey), blockCountReader(ctx));
    return reports.map(r => (r.targetPubkey && counts.has(r.targetPubkey) ? { ...r, blockedByCount: counts.get(r.targetPubkey) } : r));
}

/**
 * The admins' rows of these members, as /admin/data has always sent them. Each push token's platform, read for `keys`
 * alone when given (a page) or every one (the whole list). `reader`: {@link blockCountReader}, whose own row carries no count.
 */
function adminMemberRows(members: Member[], reader: string | null, keys?: string[]) {
    const pushTokenRows = ((keys
        ? db.prepare(`SELECT public_key, platform FROM push_tokens WHERE public_key IN (SELECT value FROM json_each(?))`).all(JSON.stringify(keys))
        : db.prepare(`SELECT public_key, platform FROM push_tokens`).all()) as any[]) || [];
    const platformMap = new Map<string, string>();
    for (const row of pushTokenRows) {
        if (row.public_key && row.platform) {
            platformMap.set(row.public_key, row.platform.toLowerCase());
        }
    }

    const rolesList = listNodeRoles();
    const rolesByPubkey = new Map<string, MemberNodeRole>();
    for (const r of rolesList) {
        rolesByPubkey.set(r.member_pubkey, r.role);
    }
    // The member's credit freeze as the node holds it (members.credit_frozen), so the manager's Freeze shows what the node
    // did, not a guess: a refused freeze never shows as frozen, nor a done one as unfrozen after a refresh (the deciding
    // review of #3121; Marty, 14 Nov 2026: four presses each froze, and the panel showed none of them); and a retired
    // empty duplicate (engine/retire-duplicate.ts), which the list shows as such.
    const STANDING_SQL = 'SELECT m.public_key, m.credit_frozen, r.retired_at FROM members m LEFT JOIN retired_accounts r ON r.member_pubkey = m.public_key';
    const standingRows = (keys
        ? db.prepare(`${STANDING_SQL} WHERE m.public_key IN (SELECT value FROM json_each(?))`).all(JSON.stringify(keys))
        : db.prepare(STANDING_SQL).all()) as Array<{ public_key: string; credit_frozen: number | null; retired_at: string | null }>;
    const standingOf = new Map(standingRows.map(r => [r.public_key, r]));
    const blockedBy = blockedByCounts(members.map(m => m.publicKey), reader);

    return members.filter(m => m.status !== 'pruned').map(m => {
        // The member's real tier, from the same profile their own app shows. `m.earnedCredit` is only
        // the granted lane (it leaves out earned trade).
        const tier = getMemberTrustProfile(m.publicKey).tier.name;
        // An admin sees no more of a member's contact details than any member does: the choice reads "Hidden —
        // only you can see it", and the manager never shows them. `profiles` goes through the same rule as
        // the profile page (contactVisibleTo) with no viewer, and a password proves no member, so it carries no
        // contact details at all. The rest of the row stays: the manager draws the invite tree, pruning and roles
        // from it. Each photo as its URL (avatarUrlOf, from the row's avatar_ref), which the manager, served by this node,
        // shows as it shows a photo: a list of every member never reads every photo (it sent each one twice, here and in
        // `profiles`, which at 30,000 members with photos would be 1.6 GB).
        const { contactValue, contactVisibility, avatarRef, ...row } = m;
        void contactValue; void contactVisibility;
        return {
            ...row,
            avatarUrl: avatarUrlOf(m.publicKey, avatarRef),
            // Admins see the day too: a node admin could otherwise match secret-ballot votes to voters.
            lastActiveAt: lastActiveForViewer(m.lastActiveAt, m.publicKey),
            tier,
            standing: tier,
            // The badge an owner or admin gave them (engine/badges.ts), or null: the tier picker's value. Recognition only.
            badge: memberBadge(db, m.publicKey),
            nodeRole: rolesByPubkey.get(m.publicKey) ?? null,
            platform: platformMap.get(m.publicKey) || (m as any).platform || 'unknown',
            creditFrozen: standingOf.get(m.publicKey)?.credit_frozen === 1,
            retiredAt: standingOf.get(m.publicKey)?.retired_at ?? null,
            // How many members have blocked them, never who; not there on the reader's own row (engine/blocked-by-count.ts).
            ...(blockedBy.has(m.publicKey) ? { blockedByCount: blockedBy.get(m.publicKey) } : {}),
        };
    });
}

/**
 * The owner console's data. `lists: 'none'` (the console since the capacity fix) is the summary: the health, the
 * reports, the counts, and no member or post, so it costs much the same on any node; the console then reads the members
 * and the posts a page at a time. Without it, the lists come whole as before, up to the sizes above, and past them a
 * plain refusal that says how many and where the pages are, never a list cut short with nothing to say so.
 */
router.post('/api/local/admin/data', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    const counts = getAdminMemberCounts();
    const summary = {
        health: healthFor(ctx),
        reports: withBlockedByCount(ctx, getReports().reports),
        reportCount: getReportCount(),
        escrowDisputesCount: (db.prepare(`
            SELECT COUNT(*)
            FROM marketplace_transactions
            WHERE status = 'pending'
              AND (julianday('now') - julianday(created_at)) >= 7
        `).pluck().get() as number) || 0,
        // Requests to join waiting for an answer (front doors S1): a count, no names. Home's Action Required says where
        // they are answered (People → Invites in the app); the manager has no list of them.
        knockCount: actionableKnockCount(),
        // Local knowledge suggestions waiting for an owner or admin to check (engine/knowledge-drafts.ts): a count, no names.
        // Settings Home shows only the count and says where they are answered (in the BeanPool app, on Learn).
        knowledgeDraftCount: knowledgeDraftCount(),
        // Of trades, only the community's totals (queue item 29, Marty 4 Oct).
        tradeTotals: getTradeTotals(),
        // The Commons pot, as members' apps show it (public in /api/community/info): Settings' Home card. Before this the
        // card read a field no node sent, and said 0.0 on every node.
        commonsBalance: getCommonsBalance(),
        // What the screens counted by listing every member (getAdminMemberCounts), and what a walk of the pages meets.
        counts,
    };
    if (body.lists === 'none') {
        ctx.body = summary;
        return;
    }
    const postCount = db.prepare(`SELECT COUNT(*) FROM posts WHERE status IS NOT 'cancelled'`).pluck().get() as number;
    if (counts.members > ADMIN_DATA_WHOLE_MAX_MEMBERS || postCount > ADMIN_DATA_WHOLE_MAX_POSTS) {
        ctx.status = 413;
        ctx.body = {
            error: `This node has ${counts.members.toLocaleString('en')} members and ${postCount.toLocaleString('en')} posts, too many to send in one answer. `
                + 'Reload the owner console: it reads them a page at a time.',
            code: ADMIN_DATA_PAGED_CODE,
            counts,
            pages: { members: '/api/local/admin/data/members', posts: '/api/local/admin/data/posts' },
        };
        return;
    }
    await heavyRead(ctx, 'admin-data', () => {
        ctx.body = {
            ...summary,
            members: adminMemberRows(getAllMembers(), blockCountReader(ctx)),
            profiles: getAllProfiles(),
            // The admins see posts hidden by reports too (G3), marked hiddenByReportsAt. Polls carry their counts and not
            // who voted for what: that is for members (includeVoters), and the manager never shows it. A listing someone took
            // shows its status and dates, not who took it or its deal (withoutTradeParty): a trade shows only its two people,
            // and an admin's look at one is the logged one, /admin/disputes (queue item 29, Marty 4 Oct). The manager and
            // the settings page read none of the three.
            // Pages of Local knowledge too (`withKnowledge`): Settings' posts list is where an owner or admin takes one down
            // (its Type Filter's "Local knowledge", DESIGN-local-knowledge-fable.md §8 K9). No app reads this answer.
            posts: getPosts({ includeHidden: true, withKnowledge: true }).filter(p => p.status !== 'cancelled').map(withoutTradeParty),
            // Each member's posts and messages.
            memberStats: getMemberStats(),
        };
    });
});

/**
 * The admins' members, a page at a time: the rows, profiles and member stats /admin/data sent for every member, for
 * `limit` of them (at most ADMIN_MEMBERS_PAGE_MAX), oldest joined first (getAdminMembersPage). `cursor` is the
 * `nextCursor` of the page before; a page with none is the last. `q` narrows it to a callsign or key holding the words,
 * and `total` counts what the walk will meet. The same admins as /admin/data, and nothing it didn't send.
 */
router.post('/api/local/admin/data/members', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.set('Cache-Control', 'no-store');
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    const limit = pageLimit(body.limit, ADMIN_MEMBERS_PAGE_DEFAULT, ADMIN_MEMBERS_PAGE_MAX);
    const cursor = body.cursor ?? null;
    const after = typeof cursor === 'string' ? parseAdminMemberPageKey(cursor) : null;
    if (cursor !== null && !after) {
        ctx.status = 400;
        ctx.body = { error: 'Not a page cursor this node handed out', code: 'bad_cursor' };
        return;
    }
    const q = typeof body.q === 'string' ? body.q.trim().slice(0, 100) : '';
    await heavyRead(ctx, heavyReadKey('admin-data-members', { limit }), () => {
        const page = getAdminMembersPage(after, limit, q || undefined);
        ctx.body = {
            members: adminMemberRows(page.members, blockCountReader(ctx), page.members.map(m => m.publicKey)),
            profiles: page.profiles,
            memberStats: page.stats,
            nextCursor: page.next,
            total: page.total,
            limit,
        };
    });
});

/**
 * The admins' posts, a page at a time: the posts /admin/data sent, as it sent them (withoutTradeParty), `limit` of them
 * (at most ADMIN_POSTS_PAGE_MAX), newest changed first, each page below the last row of the one before (engine SyncPage).
 * A post that changes while the console pages moves above every cursor handed out: the next first page has it. A
 * cancelled post is left out after the read, so a page can hold fewer than `limit` and still have a `nextCursor`. The
 * read looks one row past the page, so a full last page has none.
 */
router.post('/api/local/admin/data/posts', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.set('Cache-Control', 'no-store');
    const body = (ctx as any).requestBody || (ctx.request as any)?.body || {};
    const limit = pageLimit(body.limit, ADMIN_POSTS_PAGE_DEFAULT, ADMIN_POSTS_PAGE_MAX);
    const cursor = body.cursor ?? null;
    if (cursor !== null && (typeof cursor !== 'string' || !parsePageKey(cursor))) {
        ctx.status = 400;
        ctx.body = { error: 'Not a page cursor this node handed out', code: 'bad_cursor' };
        return;
    }
    await heavyRead(ctx, heavyReadKey('admin-data-posts', { limit }), () => {
        // One row past the page, as the members pages read: a full last page hands out no cursor (SyncPage.lookAhead).
        const page: SyncPage = { after: cursor, next: null, lookAhead: true };
        // With Local knowledge, as the whole answer above: Settings' posts list holds every page.
        const posts = getPosts({ includeHidden: true, withKnowledge: true, syncPage: page, limit }).filter(p => p.status !== 'cancelled').map(withoutTradeParty);
        ctx.body = { posts, nextCursor: page.next, limit };
    });
});

router.post('/api/local/admin/ws-connections', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = {
        connections: Array.from(activeConnections.values()),
        analytics: calculateAnalytics()
    };
});

// Not with the replication token: it lets a standby copy this server and does nothing else (routes/backup.ts).
router.post('/api/local/admin/logs', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const body = (ctx as any).requestBody || {};
    const { level, category, searchQuery } = body;
    const parsedLimit = parseInt(String(body.limit), 10);
    const limit = Math.max(1, Math.min(isNaN(parsedLimit) ? 100 : parsedLimit, 500));
    const parsedOffset = parseInt(String(body.offset), 10);
    const offset = Math.max(0, isNaN(parsedOffset) ? 0 : parsedOffset);

    // A removal's settled balance is a look at another member's balance, which an admin has only while removing them
    // (logged: health_access_log). So this answers none, to any reader: not the metadata's balanceSettled, and not the
    // "(settled balance: N)" a node wrote into the message before; the search reads the message as answered, so it can't
    // find the number either (review r4176631042).
    const message = `CASE WHEN instr(message, ' (settled balance: ') > 0
        THEN substr(message, 1, instr(message, ' (settled balance: ') - 1)
            || substr(substr(message, instr(message, ' (settled balance: ') + 19), instr(substr(message, instr(message, ' (settled balance: ') + 19), ')') + 1)
        ELSE message END`;
    let sql = `SELECT id, timestamp, level, category, ${message} AS message,
        CASE WHEN json_valid(metadata) THEN json_remove(metadata, '$.balanceSettled') ELSE metadata END AS metadata
        FROM system_logs WHERE 1=1`;
    const params: any[] = [];

    if (level && level !== 'ALL') {
        sql += ' AND level = ?';
        params.push(level);
    }
    if (category && category !== 'ALL') {
        sql += ' AND category = ?';
        params.push(category);
    }
    if (searchQuery) {
        sql += ` AND ${message} LIKE ? ESCAPE '\\'`;
        params.push(likeContains(String(searchQuery)));
    }

    sql += ' ORDER BY timestamp DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    try {
        const rows = db.prepare(sql).all(...params) as any[];
        ctx.body = { success: true, logs: rows };
    } catch (e: any) {
        console.error('Error fetching logs:', e);
        ctx.status = 500;
        ctx.body = { error: e.message };
    }
});

let lastCpuUsage = process.cpuUsage();
let lastCpuTime = Date.now();

function getProcessCpuLoad(): number {
    const now = Date.now();
    const timeDeltaMs = (now - lastCpuTime) || 1;
    const usageDelta = process.cpuUsage(lastCpuUsage);

    lastCpuUsage = process.cpuUsage();
    lastCpuTime = now;

    // Total CPU time spent by this process in milliseconds
    const totalMs = (usageDelta.user + usageDelta.system) / 1000;
    const cpusCount = os.cpus().length || 1;
    const pct = Math.round((totalMs / (timeDeltaMs * cpusCount)) * 100);
    return Math.min(100, Math.max(0, pct));
}

let cachedDiskHealth: DiskHealth | null = null;
let lastDiskHealthCheck = 0;
const DISK_HEALTH_CACHE_TTL_MS = 60_000;

function getCachedDiskHealth(): DiskHealth {
    const now = Date.now();
    if (!cachedDiskHealth || now - lastDiskHealthCheck > DISK_HEALTH_CACHE_TTL_MS) {
        cachedDiskHealth = getDiskHealth();
        lastDiskHealthCheck = now;
    }
    return cachedDiskHealth;
}

const getDiagnosticsHandler = async (ctx: any) => {
    if (!(await checkAdminAuth(ctx as any))) return;

    try {
        const cpusCount = os.cpus().length;
        const cpuLoad = getProcessCpuLoad();

        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const ramUsage = Math.round((usedMem / totalMem) * 100);

        const DATA_DIR = process.env.BEANPOOL_DATA_DIR || path.join(process.cwd(), 'data');
        const dbPath = path.join(DATA_DIR, 'state.db');
        let dbSize = 0;
        let walSize = 0;
        try {
            if (fs.existsSync(dbPath)) {
                dbSize = fs.statSync(dbPath).size;
            }
            const walPath = `${dbPath}-wal`;
            if (fs.existsSync(walPath)) {
                walSize = fs.statSync(walPath).size;
            }
        } catch (err) {}

        const connectors = getConnectors() || [];
        const activePeers = connectors.filter(c => c.connected).length;
        const totalPeers = connectors.length;

        const config = getLocalConfig();
        // The people, as every other count of members reads them (countPeople): never the system account, a wallet or a treasury.
        let userCount = 0;
        try {
            userCount = countPeople();
        } catch (err) {}

        const procMem = process.memoryUsage();
        const nodeRssMb = Math.round(procMem.rss / (1024 * 1024));

        ctx.body = {
            success: true,
            status: 'online',
            version: shownVersion(getVersion()),
            uptimeSeconds: Math.round(process.uptime()),
            cpuLoadPercent: cpuLoad,
            memoryUsageMb: nodeRssMb,
            totalMemoryMb: Math.round(totalMem / (1024 * 1024)),
            dbSizeBytes: dbSize,
            walSizeBytes: walSize,
            activeWsConnections: activeConnections ? activeConnections.size : 0,
            p2pActivePeers: activePeers,
            userCount,
            // The name and callsign as stored, null for none: the owners' name boxes (the manager's first-start wizard and
            // Node Identity, static/settings.js) start from these, so a save left untouched stores what was there and
            // never a stand-in. A stand-in saved as the name was published as one (deciding review of #1935, finding 1);
            // each screen that shows a name says its own when there is none.
            communityName: config.communityName || null,
            callsign: config.callsign || null,
            // The community's contacts as stored, for the owner's Node Identity screens (the manager, static/settings.js):
            // the public /api/local/community-info says each only when it is published. Null for none, so a screen
            // can tell "none stored" from an answer that didn't load.
            contactEmail: config.contactEmail || null,
            contactPhone: config.contactPhone || null,
            // Why the public directory doesn't list this community although it is set to publish: 'unnamed' (no name of
            // its own yet) or 'unlisted' (DIRECTORY_UNLISTED in its .env), else null (services/directory-publisher.ts).
            // The owners' Directory Publishing says it, with what to change.
            directoryHeldBack: directoryHeldBack(),
            // The listing promise (engine/directory-promise.ts) as the next push carries it, and why not, each in a
            // sentence (`why`): counts and switches, never who the owners are. Null where nothing is pushed at all.
            directoryPromise: directoryPromiseStatus(),
            shutdownStatus: getShutdownStatus(),
            // The Settings banner when this server's standby needs its owners (services/standby-health.ts): the
            // community's owners only, so null to an admin or a moderator, and on a server that is not the main one (or
            // was, until another took it over).
            standbyHealth: ctx.state?.adminRole === 'owner' && watchesStandbys() ? getStandbyHealthBanner() : null,
            // Off-box backups (services/offbox-backups.ts) when they need the owners: failing, stale, a destination that
            // can't be used, or none sent for want of a recovery code. In words; nothing about any member. Owners only.
            offboxBackups: ctx.state?.adminRole === 'owner' ? getOffboxHealth() : null,
            // The alerts the phone's "This server has alerts: N" counts (services/alerts.ts serverAlertsBanner), each in
            // the node's words, for Settings' Home: the same set and count, never worked out again in the browser. Owners
            // only, as on the phone (null to anyone else); left out when the alert book can't be read, so Home says it
            // couldn't read them rather than "all clear".
            serverAlerts: ctx.state?.adminRole === 'owner' ? readableServerAlerts() : null,
            diskHealth: getCachedDiskHealth(),
            // Stray rejected promises the process-level net caught and kept serving through. The error
            // text only — no request body, no parameter, no key — and already redacted on the way in.
            // Zeroes on a node that has had none, which is every healthy node.
            unhandledRejections: getUnhandledRejectionSummary(),
            // Whether this server's pushes go with an Expo access token (config/expo-access-token.ts): 'set', 'not set',
            // or 'unusable' (set, but nothing a header can carry). Never the token.
            pushAccessToken: expoAccessTokenStatus(),
            // What Expo refused since this server started, by Expo's code (`UNAUTHORIZED`: it wants an access token this
            // server doesn't send), with a count and when: state-engine.ts readExpoAnswer. Empty on a healthy node.
            pushRefusals: pushServiceRefusals(),
            diagnostics: {
                cpuLoad,
                cpusCount,
                totalMem,
                freeMem,
                usedMem,
                ramUsage,
                dbSize,
                walSize,
                userCount,
                uptime: Math.round(process.uptime()),
                activePeers,
                totalPeers,
                nodeVersion: process.version,
                version: getVersion(),
                platform: process.platform,
                arch: process.arch
            }
        };
    } catch (e: any) {
        console.error('Error fetching diagnostics:', e);
        ctx.status = 500;
        ctx.body = { error: e.message };
    }
};

router.get('/api/local/admin/diagnostics', getDiagnosticsHandler);
router.post('/api/local/admin/diagnostics', getDiagnosticsHandler);

// ===================== UNCLEAN SHUTDOWN DIAGNOSTICS =====================
const getShutdownStatusHandler = async (ctx: any) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, shutdownStatus: getShutdownStatus() };
};

const acknowledgeShutdownHandler = async (ctx: any) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const updated = acknowledgeShutdownRecovery();
    ctx.body = { success: true, shutdownStatus: updated };
};

router.get('/api/local/admin/shutdown-status', getShutdownStatusHandler);
router.post('/api/local/admin/shutdown-status', getShutdownStatusHandler);
router.post('/api/local/admin/shutdown-status/acknowledge', acknowledgeShutdownHandler);

// ===================== STORAGE & DISK HEALTH =====================
router.get('/api/local/admin/storage/disk-health', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, diskHealth: getDiskHealth() };
});

router.post('/api/local/admin/storage/disk-health', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, diskHealth: getDiskHealth() };
});

router.get('/api/local/admin/storage/clean-preview', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, preview: await getStorageCleanPreview() };
});

router.post('/api/local/admin/storage/clean-preview', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, preview: await getStorageCleanPreview() };
});

router.post('/api/local/admin/storage/clean', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const result = await cleanStorageAndCompressLogs();
    cachedDiskHealth = null;
    ctx.body = result;
});


/**
 * Onboarding funnel: how many people tried to join, and where they stopped.
 *
 * Deliberately NOT folded into /diagnostics. That endpoint is polled on a timer — it is
 * in the polling-endpoint list in https-server.ts — whereas two of these numbers are
 * derived by grouping over the whole of `posts` and `members`. Riding along would run
 * those aggregations every few seconds to answer a question nobody asked; here they run
 * when an operator actually opens the panel.
 *
 * Aggregate rows only: (day, event, variant, count). There is no per-member data to
 * return because none is stored — see M2 in docs/ONBOARDING.md. Beside them, `openDoor`:
 * whether the open door takes joins now (config/node-profile.ts `openJoin`, as
 * /api/community/info says it), so the screen can say why nobody came through it.
 */
const getOnboardingFunnelHandler = async (ctx: any) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        // Registered for POST as well as GET, so read the body too — otherwise a POST
        // carrying {"days": 90} silently answers with 30 and looks like the window
        // control is broken. Clamped rather than trusted; see clampDays.
        const days = clampDays(ctx.query?.days ?? ctx.requestBody?.days ?? 30);
        ctx.body = { days, rows: getFunnel(days), openDoor: getProfileSwitches().openJoin };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { error: e.message };
    }
};

router.get('/api/local/admin/onboarding-funnel', getOnboardingFunnelHandler);
router.post('/api/local/admin/onboarding-funnel', getOnboardingFunnelHandler);

/**
 * The web app's visits a day (engine/web-visits.ts), for the manager's Home: the last `days` days (30 unless asked, at
 * most the 400 kept), oldest first and ending today (UTC), a day with none as zeros. Counts only: the table holds nothing
 * else. Read-only, owners and admins (a moderator's session reaches reports only, admin-auth.ts).
 */
router.get('/api/local/admin/web-visits', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const days = clampVisitDays(ctx.query?.days ?? 30);
    ctx.set('Cache-Control', 'no-store');
    ctx.body = { days, retentionDays: VISIT_RETENTION_DAYS, series: getWebVisits(days) };
});

/**
 * The phone app's versions in this community and each platform's floor, for the manager's "App versions" card: whom a
 * raised floor would stop, before it is raised. Counts only (app-version-counts.ts: members seen in the last 30 days, or
 * since the server started), never who. Each platform's floor as set, its store's build, whether the floor is enforced
 * or held for the store, its grace date and whether it stops apps yet (app-store-versions.ts). `storeCheckOff`: the
 * operator turned the store lookup off (DISABLE_APP_STORE_CHECK), so a store's build stays unknown for good, not "not
 * read yet". Read-only, owners and admins (a moderator's session reaches reports only, admin-auth.ts).
 */
router.get('/api/local/admin/app-versions', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const now = new Date();
    const counts = getAppVersionCounts(now.getTime());
    const platforms = Object.fromEntries(APP_PLATFORMS.map(p => [p, { ...getPlatformFloorDetail(p, now), versions: counts.platforms[p] }]));
    ctx.set('Cache-Control', 'no-store');
    ctx.body = {
        since: counts.since,
        windowDays: counts.windowDays,
        minAppVersion: getMinAppVersion(),
        minAppVersionFrom: getMinAppVersionFrom(),
        storeCheckedAt: getAppStoreVersions().checkedAt,
        storeCheckOff: appStoreCheckDisabled(),
        platforms,
    };
});


router.post('/api/local/admin/posts/:id/delete', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // A moderator takes down reported posts only (admin-auth.ts, MODERATOR_ROUTES): the post needs an open
    // report. A dismissed ('reviewed') or actioned one no longer counts.
    if ((ctx.state as any)?.adminRole === 'moderator'
        && !db.prepare("SELECT 1 FROM abuse_reports WHERE target_post_id = ? AND target_pulse_item_id IS NULL AND (status = 'pending' OR status IS NULL) LIMIT 1").get(ctx.params.id)) {
        ctx.status = 403;
        ctx.body = { success: false, error: 'Moderators can remove a post only while a report on it is open' };
        return;
    }
    try {
        // Optional: why, as one of the removal reason categories; the author reads it. Anything else is ignored.
        const { reasonCategory } = (ctx as any).requestBody || {};
        // A removal refunds each pending trade's escrow to its buyer, but only ever what the escrow
        // actually holds. If a trade row claimed more than was ever held, the buyer gets what is there and
        // the moderator is TOLD — a silent short refund is how a discrepancy between the deal rows and the
        // ledger stays invisible until it is old data nobody can explain.
        const refundShortfalls: EscrowRefundShortfall[] = [];
        // An owner's AI assistant made it (posts.created_via, agent/owner-posts.ts): its removal is an ADMIN line naming the
        // post and the assistant, as the assistant's own removals and Settings' "Remove its posts" are (design S2 §2.8).
        const via = (db.prepare('SELECT created_via FROM posts WHERE id = ?').get(ctx.params.id) as { created_via: string | null } | undefined)?.created_via;
        const ok = adminDeletePost(ctx.params.id, { reasonCategory, onRefundShortfall: s => refundShortfalls.push(s) });
        if (!ok) {
            ctx.status = 404;
            ctx.body = { success: false, error: 'Post not found' };
            return;
        }
        if (typeof via === 'string' && via.startsWith('assistant:')) {
            logger.info('ADMIN', 'A post an AI assistant made removed by a moderator', {
                grant: via.slice('assistant:'.length), post: ctx.params.id, role: (ctx.state as any)?.adminRole ?? null,
                by: String((ctx.state as any)?.actor ?? 'owner:password').slice(0, 16),
            });
        }
        ctx.body = refundShortfalls.length > 0
            ? {
                success: true,
                refundShortfalls,
                warning: `Removed, but ${refundShortfalls.length} escrow refund(s) didn't match their trade: `
                    + refundShortfalls.map(describeRefundShortfall).join('; '),
            }
            : { success: true };
    } catch (e: any) {
        console.error('Error deleting post:', e);
        // A Commons pot that isn't a number pauses every Bean move (engine/audit.ts COMMONS_POT_PAUSED): plain words, 503.
        if (answerPotPaused(ctx, e)) return;
        ctx.status = 500;
        ctx.body = { error: e.message };
    }
});

/**
 * Is `pubkey` the moderator making this request, or an enterprise they keep? Then what members did about it is
 * theirs, and someone else decides (G3). The moderator's key comes from their signed session; any keeper row counts,
 * whatever it lets them spend, since the stake is the same.
 */
function isModeratorsOwn(ctx: any, pubkey: string | null | undefined): boolean {
    const actor = ctx.state?.actor as string | undefined;
    if (ctx.state?.adminRole !== 'moderator' || !actor || !pubkey) return false;
    if (pubkey.toLowerCase() === actor.toLowerCase()) return true;
    return !!db.prepare('SELECT 1 FROM treasury_operators WHERE member_pubkey = ? AND treasury_pubkey = ?').get(actor, pubkey);
}

/**
 * A moderator can't undo what members did about their own post, or one by an enterprise they keep, by restoring it, by
 * dismissing a report on it (a dismissal un-hides it once the rest no longer add up), or by closing a report on it
 * without taking it down (a closed report no longer counts towards a hide), as they can't lift their own mute: that is
 * for another moderator, an admin or an owner. Refuses 403 and returns true when so.
 */
function refuseModeratorsOwnPost(ctx: any, postId: string | null | undefined, doing: string): boolean {
    if (!postId) return false;
    const post = db.prepare('SELECT author_pubkey FROM posts WHERE id = ?').get(postId) as { author_pubkey: string | null } | undefined;
    if (!isModeratorsOwn(ctx, post?.author_pubkey)) return false;
    ctx.status = 403;
    ctx.body = { success: false, error: ownPostWords(doing) };
    return true;
}

const ownPostWords = (doing: string) => `A moderator cannot ${doing} their own post, or one by an enterprise they keep. Ask another moderator, an admin or an owner.`;
const ownForumPostWords = (doing: string) => `A moderator cannot ${doing} their own forum post. Ask another moderator, an admin or an owner.`;

/** What a moderator reads on trying to restore a post on hold. Their card already says it (apps/manager lib/post-on-hold-words.ts). */
const HELD_RESTORE_REFUSAL = 'This post is on hold: only an owner or admin can put it back.';
const HELD_RESTORE_CODE = 'on_hold_owner_or_admin';

/**
 * Who may put back a post on hold, an assistant's takedown that goes for good at 7 days (engine/agent-takedowns.ts,
 * engine/forum-takedowns.ts): an owner's or an admin's own session, as Settings' Put back (agent/takedowns-route.ts). Never a
 * moderator, and never a token.
 */
const mayPutBackHeld = (ctx: any): boolean =>
    !ctx.state?.automationTokenId && (ctx.state?.adminRole === 'owner' || ctx.state?.adminRole === 'admin');

type RestoreTarget = { kind: 'post' | 'forum'; id: string };
type RestoreAnswer = { status: 200 } | { status: 403 | 404 | 409; error: string; code?: string };

/**
 * What this caller's restore of this post answers, before anything changes. Decided here once, for listings and forum posts
 * alike: both restore routes refuse by it, and Settings' list hands each report's card the answer (`restorable`), so a card
 * offers Restore only when pressing it works (#3239 round 3).
 * - No such post: 404. Nothing to restore: 409, for a post not hidden, or a forum post removed already (a listing its author
 *   took down while hidden can still be restored: its reporters hear it is no longer up).
 * - A moderator's own post, or one by an enterprise they keep: 403, what members did about it is someone else's to undo.
 * - A post on hold: 403 unless an owner or an admin asks (mayPutBackHeld). A post merely hidden by reports stays a moderator's.
 */
function restoreAnswer(ctx: any, t: RestoreTarget): RestoreAnswer {
    let hidden: boolean, held: boolean, writer: string | null;
    if (t.kind === 'post') {
        const p = db.prepare('SELECT author_pubkey, active, status, hidden_by_reports_at, removed_by_moderator_at FROM posts WHERE id = ?').get(t.id) as
            { author_pubkey: string | null; active: number; status: string | null; hidden_by_reports_at: string | null; removed_by_moderator_at: string | null } | undefined;
        if (!p) return { status: 404, error: 'Post not found' };
        hidden = !!p.hidden_by_reports_at;
        held = onHold(p as any);
        writer = p.author_pubkey;
    } else {
        const f = reportedForumPost(t.id);
        if (!f) return { status: 404, error: 'Forum post not found' };
        if (f.removed) return { status: 409, error: 'This forum post was removed, so there is nothing to restore' };
        hidden = f.hidden;
        held = f.onHold;
        writer = forumPostWriter(t.id);
    }
    if (isModeratorsOwn(ctx, writer)) return { status: 403, error: t.kind === 'post' ? ownPostWords('restore') : ownForumPostWords('restore') };
    if (!hidden) return { status: 409, error: t.kind === 'post' ? 'This post is not hidden, so there is nothing to restore' : 'This forum post is not hidden, so there is nothing to restore' };
    if (held && !mayPutBackHeld(ctx)) return { status: 403, error: HELD_RESTORE_REFUSAL, code: HELD_RESTORE_CODE };
    return { status: 200 };
}

/** Answers the refusal and returns true when restoreAnswer refuses this caller. */
function refuseRestore(ctx: any, t: RestoreTarget): boolean {
    const answer = restoreAnswer(ctx, t);
    if (answer.status === 200) return false;
    ctx.status = answer.status;
    ctx.body = { success: false, error: answer.error, ...(answer.code ? { code: answer.code } : {}) };
    return true;
}

/** The post a report names, as restoreAnswer reads it: a listing's or a forum post's, never a Pulse item's. */
function reportRestoreTarget(r: { postId?: unknown; targetPulseItemId?: unknown; targetForumPostId?: unknown }): RestoreTarget | null {
    if (typeof r.targetForumPostId === 'string' && r.targetForumPostId) return { kind: 'forum', id: r.targetForumPostId };
    if (typeof r.postId === 'string' && r.postId && !r.targetPulseItemId) return { kind: 'post', id: r.postId };
    return null;
}

/**
 * Restore a post hidden by reports (G3, engine/auto-moderation.ts). Owners, admins and moderators: every open report
 * on it is dismissed (its reporters hear it was kept, and cannot hide it again), and everyone sees it again. A
 * moderator can't restore their own, nor a post on hold: that is an owner's or an admin's (restoreAnswer).
 */
router.post('/api/local/admin/posts/:id/restore', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (refuseRestore(ctx, { kind: 'post', id: ctx.params.id })) return;
    // An assistant's suggestion is approved by this same call (agent/suggestions.ts): it must match before anything changes.
    if (!admitSuggestion(ctx, { kind: 'restore_post', postId: ctx.params.id })) return;
    const result = restoreHiddenPost(ctx.params.id);
    if (result === 'not_found') {
        ctx.status = 404;
        ctx.body = { success: false, error: 'Post not found' };
        return;
    }
    if (result === 'not_hidden') {
        ctx.status = 409;
        ctx.body = { success: false, error: 'This post is not hidden, so there is nothing to restore' };
        return;
    }
    const by = ctx.state?.actor ? String(ctx.state.actor).substring(0, 12) : 'owner:password';
    logger.info('ADMIN', `Restored post ${ctx.params.id}, hidden by reports, by ${by} (${(ctx.state as any)?.adminRole})${suggestionAuditSuffix(ctx)}`);
    ctx.body = { success: true };
    settleSuggestion(ctx, '', { logged: true });
});

/** The same refusal for a forum post of the moderator's own (slice F2): what members did about it is someone else's to undo. */
function refuseModeratorsOwnForumPost(ctx: any, postId: string | null | undefined, doing: string): boolean {
    if (!postId || !isModeratorsOwn(ctx, forumPostWriter(postId))) return false;
    ctx.status = 403;
    ctx.body = { success: false, error: ownForumPostWords(doing) };
    return true;
}

/**
 * Restore a forum post hidden while the moderators look (slice F2, engine/forum-moderation.ts). Owners, admins and
 * moderators: every open report on it is dismissed (its reporters hear it was kept, and cannot hide it again), and everyone
 * reads it again. A moderator can't restore their own, nor a post on hold: that is an owner's or an admin's (restoreAnswer). No
 * assistant's suggestion reaches it (DESIGN-forums-fable.md §6).
 */
router.post('/api/local/admin/forum/posts/:id/restore', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (refuseRestore(ctx, { kind: 'forum', id: ctx.params.id })) return;
    const result = restoreHiddenForumPost(ctx.params.id);
    if (result === 'not_found') {
        ctx.status = 404;
        ctx.body = { success: false, error: 'Forum post not found' };
        return;
    }
    if (result === 'not_hidden') {
        ctx.status = 409;
        ctx.body = { success: false, error: 'This forum post is not hidden, so there is nothing to restore' };
        return;
    }
    const by = ctx.state?.actor ? String(ctx.state.actor).substring(0, 12) : 'owner:password';
    logger.info('ADMIN', `Restored forum post ${ctx.params.id}, hidden while moderators looked, by ${by} (${(ctx.state as any)?.adminRole})`);
    ctx.body = { success: true };
});

/**
 * Members muted after 3 posts were removed in 30 days (G3), for the moderators who lift it.
 */
router.get('/api/local/admin/members/muted', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, members: listMutedMembers() };
});

/**
 * Lift a member's mute (G3). Owners, admins and moderators, the actor from their signed session, never the body. A
 * moderator can't lift their own, or one on an enterprise they keep: someone else decides.
 */
router.post('/api/local/admin/members/:pubkey/unmute', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = (ctx.state as any)?.actor as string | undefined;
    const pubkey = ctx.params.pubkey;
    if (isModeratorsOwn(ctx, pubkey)) {
        ctx.status = 403;
        ctx.body = { success: false, error: 'A moderator cannot lift their own mute, or one on an enterprise they keep. Ask another moderator, an admin or an owner.' };
        return;
    }
    if (!getMember(pubkey)) {
        ctx.status = 404;
        ctx.body = { success: false, error: 'Member not found' };
        return;
    }
    if (!liftModerationMute(pubkey)) {
        ctx.status = 409;
        ctx.body = { success: false, error: 'This member is not muted' };
        return;
    }
    logger.info('ADMIN', `Lifted the mute on ${pubkey.substring(0, 12)} by ${actor ? actor.substring(0, 12) : 'owner:password'} (${(ctx.state as any)?.adminRole})`);
    ctx.body = { success: true };
});

/** Who can't send message requests for now, because reports cleared theirs (engine/request-limits.ts), for the moderators. */
router.get('/api/local/admin/members/request-limits', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = { success: true, limits: listRequestLimits() };
});

/**
 * Undo a limit on sending message requests: the requests come back, and they may send new ones. Owners, admins and
 * moderators, as lifting a mute. A moderator can't undo their own, or one on an enterprise they keep.
 */
router.post('/api/local/admin/members/:pubkey/request-limit/undo', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = (ctx.state as any)?.actor as string | undefined;
    const pubkey = ctx.params.pubkey;
    if (isModeratorsOwn(ctx, pubkey)) {
        ctx.status = 403;
        ctx.body = { success: false, error: 'A moderator cannot undo a limit on themselves, or on an enterprise they keep. Ask another moderator, an admin or an owner.' };
        return;
    }
    if (!getMember(pubkey)) {
        ctx.status = 404;
        ctx.body = { success: false, error: 'Member not found' };
        return;
    }
    if (!liftRequestsLimit(pubkey)) {
        ctx.status = 409;
        ctx.body = { success: false, error: 'No limit holds on this member' };
        return;
    }
    logger.info('ADMIN', `Undid the limit on message requests of ${pubkey.substring(0, 12)} by ${actor ? actor.substring(0, 12) : 'owner:password'} (${(ctx.state as any)?.adminRole})`);
    ctx.body = { success: true };
});

// ── Clean-up by burst (engine/burst-cleanup.ts; global two-doors design §4.4, slice S9) ──────────────────────────────
// From one account, the others that joined through the open door from the same connection within a day of it: hide all
// their posts (and undo that), or remove them, in one action. Owners, admins and moderators, except removing, which is
// the owners' and admins' as removing one member is. Where the door labels no joins (every local community) each route
// is 404 once the caller is signed in, as every admin route asks checkAdminAuth first (test-moderator-routes).

function burstsHere(ctx: any): boolean {
    if (burstCleanupOn()) return true;
    ctx.status = 404;
    ctx.body = { error: 'Not Found' };
    return false;
}

/** The role this request acts with: a key session's live role, or 'owner' for the password (admin-auth.ts). */
function burstActorRole(ctx: any): BurstActorRole | null {
    const role = ctx.state?.adminRole;
    return role === 'owner' || role === 'admin' || role === 'moderator' ? role : null;
}

/**
 * The account a burst is opened from, from the path: null after answering 400 (no key), 404 (no member here) or 403 (a
 * moderator, for an account with no open report by someone else and in no burst the digest lists).
 */
function burstAnchor(ctx: any): string | null {
    const key = burstKey(ctx.params.pubkey);
    if (!key) {
        ctx.status = 400;
        ctx.body = { success: false, error: 'That is not a member key', code: 'bad_key' };
        return null;
    }
    if (!isBurstAccount(key)) {
        ctx.status = 404;
        ctx.body = { success: false, error: 'No member here has that key', code: 'not_found' };
        return null;
    }
    // A moderator's own report doesn't count: a moderator is always a key session, so `actor` is their member key.
    const actor = typeof ctx.state?.actor === 'string' ? ctx.state.actor : null;
    if (burstActorRole(ctx) === 'moderator' && !moderatorMayOpen(key, actor)) {
        ctx.status = 403;
        ctx.body = {
            success: false,
            error: 'A moderator sees who joined together from an account with an open report, or from a group listed at the top of Reports.',
            code: 'not_reported',
        };
        return null;
    }
    return key;
}

function answerBurstRefusal(ctx: any, refusal: BurstRefusal): void {
    ctx.status = refusal.status;
    ctx.body = { success: false, error: refusal.error, code: refusal.code, ...(refusal.established ? { established: refusal.established } : {}) };
}

/** The digest: recent bursts of 5 or more, and the burst actions of the last 30 days. */
router.get('/api/local/admin/bursts', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!burstsHere(ctx)) return;
    ctx.set('Cache-Control', 'no-store');
    ctx.body = { success: true, ...burstDigest() };
});

/** One account's burst, each account with its standing, for the moderator to look at before acting. */
router.get('/api/local/admin/members/:pubkey/burst', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!burstsHere(ctx)) return;
    const anchor = burstAnchor(ctx);
    if (!anchor) return;
    const burst = readBurst(anchor)!;
    ctx.set('Cache-Control', 'no-store');
    ctx.body = { success: true, ...burst, count: burst.others.length, establishedStanding: BURST.establishedStanding };
});

/** Hide every post of the named accounts of this burst, in one action that can be undone. Body: { members, count, includeEstablished? }. */
router.post('/api/local/admin/members/:pubkey/burst/hide', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!burstsHere(ctx)) return;
    const role = burstActorRole(ctx);
    const anchor = burstAnchor(ctx);
    if (!anchor || !role) return;
    const selection = checkBurstSelection(anchor, (ctx as any).requestBody || {});
    if (!selection.ok) return answerBurstRefusal(ctx, selection);
    const action = hideBurst(anchor, selection.keys, role);
    const by = ctx.state?.actor ? String(ctx.state.actor).substring(0, 12) : 'owner:password';
    logger.info('ADMIN', `Hid ${action.posts} post(s) of ${action.accounts} account(s) that joined together with ${anchor.substring(0, 12)} (action ${action.id}) by ${by} (${role})`);
    ctx.body = { success: true, action };
});

/** Undo a burst hide: its posts back, but for one reports would hide now. */
router.post('/api/local/admin/bursts/:id/undo', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!burstsHere(ctx)) return;
    const outcome = undoBurst(String(ctx.params.id));
    if (!outcome.ok) {
        ctx.status = outcome.status;
        ctx.body = { success: false, error: outcome.error, code: outcome.code };
        return;
    }
    const by = ctx.state?.actor ? String(ctx.state.actor).substring(0, 12) : 'owner:password';
    logger.info('ADMIN', `Undid burst hide ${ctx.params.id}: ${outcome.restored} post(s) back, ${outcome.keptHidden} kept hidden, by ${by} (${(ctx.state as any)?.adminRole})`);
    ctx.body = { success: true, restored: outcome.restored, keptHidden: outcome.keptHidden };
});

/**
 * Remove the named accounts of this burst, each as one removal removes a member (adminPruneUser, with its rules and the
 * signed actor): owners and admins only. A removed account's sign-in can't join again. Body: { members, count,
 * includeEstablished? }.
 */
router.post('/api/local/admin/members/:pubkey/burst/remove', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!burstsHere(ctx)) return;
    if (!requireAdminRole(ctx, ['owner', 'admin'], 'Removing accounts is for the owners and admins. Hide their posts, and tell them.')) return;
    // Established accounts too is a mass removal, an owner's (amendment 1 to design case 18); an admin removes the brand-new
    // accounts of a burst, the spam it is for.
    if ((ctx as any).requestBody?.includeEstablished === true
        && !requireAdminRole(ctx, ['owner'], 'Only an owner of this node can remove established accounts with a burst')) return;
    const actor = resolveAdminActor(ctx);
    const role = burstActorRole(ctx);
    if (!actor || !role) return;
    const anchor = burstAnchor(ctx);
    if (!anchor) return;
    const selection = checkBurstSelection(anchor, (ctx as any).requestBody || {});
    if (!selection.ok) return answerBurstRefusal(ctx, selection);
    const result = removeBurst((pubkey) => adminPruneUser(pubkey, actor), anchor, selection.keys, role);
    // An admin's burst removal is counted with the other removals (#2033 N2): the accounts removed, never which.
    if (role === 'admin' && result.removed > 0) {
        noteSecurityEvent({ key: 'sec.members', detail: '', perDay: OWNER_ALERT_WORDS.membersRemoved, perDayAdds: result.removed, actor, actorRole: 'admin' });
    }
    logger.info('ADMIN', `Removed ${result.removed} account(s) that joined together with ${anchor.substring(0, 12)} (action ${result.action.id}) by ${actor.substring(0, 12)} (${role})${result.failed.length ? `; ${result.failed.length} refused` : ''}`);
    ctx.body = { success: true, action: result.action, removed: result.removed, failed: result.failed };
});

/**
 * Whether a removal about to be made is the owners' to count (sec.members, design case 18 §7): an admin's (#2033 B3, as
 * sec.settings counts only an admin's), of a member here who is not already removed (#2033 N1: a retry, a second prune
 * or a key that is no member removes no one). Read before the removal.
 */
function removalCounts(ctx: any, pubkey: string): boolean {
    if (ctx.state?.adminRole !== 'admin') return false;
    const row = db.prepare('SELECT status FROM members WHERE public_key = ?').get(pubkey) as { status?: string } | undefined;
    return !!row && row.status !== 'pruned' && row.status !== 'migrated';
}

/**
 * The admin acting on a Decision or a suspension. A key session carries its member's pubkey, which must
 * still hold an admin or owner node role; a password session is owner-level ('owner:password' — only owners
 * hold the password). Never read from the request body.
 */
function resolveAdminActor(ctx: any): string | null {
    const signedActor = (ctx.state as any)?.actor as string | undefined;
    if (signedActor) {
        if (!isNodeAdmin(signedActor)) {
            ctx.status = 403;
            ctx.body = { error: 'Explicit authenticated node admin required' };
            return null;
        }
        return signedActor;
    }
    return 'owner:password';
}

// Emergency suspension (§3.8, answer L), the pause: suspends at once and opens the community's 7-day vote on removing
// the member (removal by vote S2, decisions-engine pauseMember) in the same transaction. The reason is shown to members
// on that Decision. With formal Decisions off (the global node) it opens no vote: it lasts the 7 days and lifts itself
// (decisions-engine adminEmergencySuspend).
router.post('/api/local/admin/users/:pubkey/suspend', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    const { reason } = (ctx as any).requestBody || {};
    // The reason before the proof: a code is spent when it is checked, so a short reason must not cost it (#2018 NB1).
    const reasonProblem = suspendReasonProblem(reason);
    if (reasonProblem) { ctx.status = 400; ctx.body = { error: reasonProblem }; return; }
    // The chain rules before the proof too (removal by vote: Amendment A point 5's cool-down, S4's third pause and re-pause,
    // decisions-engine.ts pauseChainRefusal): a pause they refuse must not spend a code.
    const reasonText = typeof reason === 'string' ? reason : '';
    const chain = pauseChainRefusal(ctx.params.pubkey, actor, reasonText.trim());
    let freshProof = false;
    if (chain?.code === OPEN_PAUSES_PROOF_CODE) {
        // The tripwire asks the owner's fresh proof, and only for a pause nothing else refuses.
        const other = emergencySuspendRefusal(ctx.params.pubkey, actor, reasonText, { freshProof: true });
        if (other) { ctx.status = other.status; ctx.body = other.code ? { error: other.error, code: other.code } : { error: other.error }; return; }
        if (!(await openPausesProof(ctx, chain))) return;
        freshProof = true;
    } else if (chain) {
        ctx.status = chain.status;
        ctx.body = { error: chain.error, code: chain.code };
        return;
    } else if (!(await ownerRemovalProof(ctx, 'suspend', ctx.params.pubkey))) return;
    const result = adminEmergencySuspend(ctx.params.pubkey, actor, reasonText, { freshProof });
    if (!result.success) {
        ctx.status = result.status || 400;
        ctx.body = result.code ? { error: result.error, code: result.code } : { error: result.error };
        return;
    }
    logger.info('ADMIN', `Emergency-suspended ${ctx.params.pubkey.substring(0, 12)}; ratifying Decision ${result.decision!.id}`);
    ctx.body = { success: true, decision: result.decision };
});

// Status: 'active' lifts a suspension (and closes the open vote it opened, on removing them or "Keep this suspension?"). Suspending
// is only ever the emergency route above — an admin cannot suspend someone with no community review.
router.post('/api/local/admin/users/:pubkey/status', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { status } = (ctx as any).requestBody || {};
    if (status === 'disabled') {
        ctx.status = 400;
        ctx.body = { error: decisionsOn()
            ? 'Suspend with POST /api/local/admin/users/:pubkey/suspend and a reason; it opens a community vote'
            : 'Suspend with POST /api/local/admin/users/:pubkey/suspend and a reason; it lasts 7 days' };
        return;
    }
    if (status !== 'active') {
        ctx.status = 400;
        ctx.body = { error: 'status must be "active"' };
        return;
    }
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    // A retired empty duplicate is no suspension: Bring back undoes it (POST …/unretire), which clears its mark too.
    if (isRetiredKey(ctx.params.pubkey)) {
        ctx.status = 409;
        ctx.body = { error: RETIRE_WORDS.useBringBack, code: 'retired' };
        return;
    }
    if (!stepUpIfOwnerOnly(ctx, 'lift', ctx.params.pubkey)) return;
    const result = adminLiftSuspension(ctx.params.pubkey, actor);
    if (!result.success) {
        ctx.status = result.status || 400;
        ctx.body = { error: result.error };
        return;
    }
    logger.info('ADMIN', `Lifted the suspension of ${ctx.params.pubkey.substring(0, 12)} by ${actor.substring(0, 12)}`);
    ctx.body = { success: true };
});

/**
 * Retire an empty duplicate, and bring one back (engine/retire-duplicate.ts; Marty, 14 Nov 2026: an account made in error
 * should not go to the community's vote). An owner only, by their own key session, which names them in the log and in the
 * row (retired_by); never an automation token, and from the phone's hand-off the unlock again (requireAdminRole). The GET
 * says whether this account may be retired now (the manager shows the button only then) and, if not, why in words.
 * Answers the owner, with its own key session, after the role and session checks; `null` when they fail.
 */
function retireActor(ctx: any): string | null {
    if (!requireAdminRole(ctx, ['owner'], RETIRE_WORDS.ownerOnly)) return null;
    const actor = (ctx.state as any)?.actor;
    if ((ctx.state as any)?.automationTokenId || typeof actor !== 'string' || !/^[0-9a-f]{64}$/.test(actor)) {
        ctx.status = 403;
        ctx.body = { error: RETIRE_WORDS.keyOnly, code: 'key_session_only' };
        return null;
    }
    return actor;
}

router.get('/api/local/admin/users/:pubkey/retire', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.set('Cache-Control', 'no-store');
    const actor = retireActor(ctx);
    if (!actor) return;
    const why = emptyAccountRefusal(actor, ctx.params.pubkey);
    ctx.body = why ? { allowed: false, rule: why.rule, code: why.code, error: why.error } : { allowed: true };
});

router.post('/api/local/admin/users/:pubkey/retire', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = retireActor(ctx);
    if (!actor) return;
    const target = ctx.params.pubkey;
    try {
        const why = retireEmptyDuplicate(actor, target);
        if (why) {
            ctx.status = why.status;
            ctx.body = { error: why.error, code: why.code, rule: why.rule };
            return;
        }
    } catch (e) {
        if (!(e instanceof StandbyLedgerError)) throw e;
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code };
        return;
    }
    // Whom, then by whom (both short keys, and the owner's name); the log row carries when.
    logger.info('ADMIN', `Retired ${target.substring(0, 12)} as an empty duplicate by ${actor.substring(0, 12)} (@${getMember(actor)?.callsign ?? ''})`);
    ctx.body = { success: true, retired: true };
});

router.post('/api/local/admin/users/:pubkey/unretire', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = retireActor(ctx);
    if (!actor) return;
    const target = ctx.params.pubkey;
    try {
        if (!bringBackRetired(target)) {
            ctx.status = 409;
            ctx.body = { error: RETIRE_WORDS.notRetired, code: 'not_retired' };
            return;
        }
    } catch (e) {
        if (!(e instanceof StandbyLedgerError)) throw e;
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code };
        return;
    }
    logger.info('ADMIN', `Brought back ${target.substring(0, 12)} (retired as an empty duplicate) by ${actor.substring(0, 12)} (@${getMember(actor)?.callsign ?? ''})`);
    ctx.body = { success: true, retired: false };
});

// Freeze or unfreeze a member's whole credit line (the manager's "Freeze"; Marty, 14 Nov 2026). An owner or admin, by their
// own key session, which names them in the log; never their own account, and only an owner an owner (state-engine
// creditFreezeRefusal), with the phone's step-up there (adminActionNeedsOwner 'freeze'). Body: { freeze }.
router.post('/api/local/admin/users/:pubkey/freeze', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner', 'admin'], 'Only an owner or admin of this community can freeze a member.')) return;
    const actor = (ctx.state as any)?.actor;
    if ((ctx.state as any)?.automationTokenId || typeof actor !== 'string' || !/^[0-9a-f]{64}$/.test(actor)) {
        ctx.status = 403;
        ctx.body = { error: wordsFor('en').t(CREDIT_FREEZE_WORDS.keyOnly), code: 'key_session_only' };
        return;
    }
    const target = ctx.params.pubkey;
    const refusal = creditFreezeRefusal(actor, target);
    if (refusal) {
        ctx.status = refusal.status;
        ctx.body = { error: refusal.error, code: refusal.code };
        return;
    }
    if (!stepUpIfOwnerOnly(ctx, 'freeze', target, actor)) return;
    const body = (ctx as any).requestBody || {};
    const freeze = body.freeze === true;
    try {
        const ok = adminSetCreditFrozen(target, freeze);
        if (!ok) {
            ctx.status = 404;
            ctx.body = { error: 'Member not found' };
            return;
        }
        // Whom, then by whom (both short keys); the log row carries when.
        logger.info('ADMIN', `${freeze ? 'Froze' : 'Unfroze'} the credit line of ${target.substring(0, 12)} by ${actor.substring(0, 12)}`);
        ctx.body = { success: true, frozen: freeze };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: e?.message || 'Failed to update credit freeze status' };
    }
});

// Give a member a tier BADGE, or take it back (Newcomer): recognition only, it gives no credit (Marty, 12 Nov 2026: "tiers
// badge only"; engine/badges.ts). An owner or admin, by their own key session, which names them in the log; never their own.
// The member is told (a kept notice, live and as a push). Body: { tier }.
router.post('/api/local/admin/users/:pubkey/tier', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner', 'admin'], 'Only an owner or admin of this community can give a badge.')) return;
    const actor = (ctx.state as any)?.actor;
    if ((ctx.state as any)?.automationTokenId || typeof actor !== 'string' || !/^[0-9a-f]{64}$/.test(actor)) {
        ctx.status = 403;
        ctx.body = { error: 'Sign in with your own key to give a badge, so it is logged in your name.', code: 'key_session_only' };
        return;
    }
    const body = (ctx as any).requestBody || {};
    try {
        const result = setMemberBadge(actor, ctx.params.pubkey, body.tier, (notice) => tellVoucherNotice(notice, { broadcast, dispatchPushNotification }));
        if (result.changed) logger.info('ADMIN', `Badge ${result.badge} for ${ctx.params.pubkey.substring(0, 12)} by ${actor.substring(0, 12)}`);
        ctx.body = { success: true, tier: result.badge, changed: result.changed };
    } catch (e) {
        if (!(e instanceof BadgeError) && !(e instanceof StandbyLedgerError)) throw e;
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code };
    }
});

// The tags members typed on listings here, for the owners' and admins' Tags page (engine/free-tags.ts, slice F3): each
// with its live listings, its authors and when it was first seen (counts, never who), whether members are offered it, and
// the rule on it. Not a moderator's (MODERATOR_ROUTES).
router.get('/api/local/admin/free-tags', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner', 'admin'], 'Only an owner or admin of this community can see its tags.')) return;
    ctx.body = { tags: freeTagCounts(), offerAuthors: FREE_TAG_OFFER_AUTHORS, offerDays: FREE_TAG_OFFER_DAYS };
});

// Hide a typed tag from what members are offered, merge it into a library tag ({ into }), or clear its rule; any other
// action is 400 `bad_action` (after the sign-in check, as every admin route). Admin level, as hiding a post is; a key session
// only, so each rule is in someone's name. Listings keep their text either way.
router.post('/api/local/admin/free-tags/:key/:action', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner', 'admin'], 'Only an owner or admin of this community can change how a tag is offered.')) return;
    const actor = (ctx.state as any)?.actor;
    if ((ctx.state as any)?.automationTokenId || typeof actor !== 'string' || !/^[0-9a-f]{64}$/.test(actor)) {
        ctx.status = 403;
        ctx.body = { error: 'Sign in with your own key to change how a tag is offered, so it is logged in your name.', code: 'key_session_only' };
        return;
    }
    try {
        const result = setFreeTagRule(actor, ctx.params.key, ctx.params.action, ((ctx as any).requestBody || {}).into);
        if (result.changed) {
            logger.info('ADMIN', `Typed tag ${JSON.stringify(result.tag)} ${result.rule === 'hide' ? 'hidden from suggestions' : result.rule === 'merge' ? `merged into ${result.mergeInto}` : 'rule cleared'} by ${actor.substring(0, 12)}`);
        }
        ctx.body = { success: true, tag: result.tag, rule: result.rule, mergeInto: result.mergeInto, changed: result.changed };
    } catch (e) {
        if (!(e instanceof FreeTagRuleError) && !(e instanceof StandbyLedgerError)) throw e;
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code };
    }
});

// Remove a member at once. Where the community votes, only its vote removes a member (removal by vote S3: state-engine
// removalVoteRefusal): refused in words that say to pause them instead, before an owner's fresh proof is spent on it.
router.post('/api/local/admin/users/:pubkey/prune', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    const refusal = removalVoteRefusal(ctx.params.pubkey, actor);
    if (refusal) {
        ctx.status = 400;
        ctx.body = { error: refusal, code: REMOVAL_IS_THE_VOTE_CODE };
        return;
    }
    if (!(await ownerRemovalProof(ctx, 'prune', ctx.params.pubkey, actor))) return;
    try {
        const heldRole = heldNodeRoleOf(ctx.params.pubkey);
        const counts = removalCounts(ctx, ctx.params.pubkey);
        adminPruneUser(ctx.params.pubkey, actor);
        // The owners count an admin's removals (design case 18 §7): how many in the last day, never who. A role holder's
        // removal already pushed its own line (sec.role), so this one is only told.
        if (counts) noteSecurityEvent({ key: 'sec.members', detail: '', perDay: OWNER_ALERT_WORDS.membersRemoved, actor, actorRole: 'admin', quiet: !!heldRole });
        ctx.body = { success: true };
    } catch (e: any) {
        ctx.status = e?.status || 400;
        ctx.body = { error: e?.message || 'Failed to prune user' };
    }
});

// What pruning this branch would do, for the owner's confirmation (the console's PruneBranchModal): how many members it
// removes and the Beans it settles with the Commons, over the whole subtree (state-engine branchPrunePreview), not the
// pages of members the console holds. The same owners as the prune; totals only, no names. Each balance in the totals is
// a look at a member's balance while removing them, as the offboarding preview is: a line each in the access log the
// owners read, all written before the answer, or no answer. A removal the node refuses where the community votes (a
// branch of one: branchRemovalRefusal, as the prune asks it) is refused here the same way, before any balance is read, so
// no look is logged and no figure is sent for it (as the offboarding preview refuses: engine/member-wizards.ts removalToSettle).
router.get('/api/local/admin/branches/:pubkey/prune', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can remove a whole invite branch')) return;
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    ctx.set('Cache-Control', 'no-store');
    const root = ctx.params.pubkey;
    if (!getMember(root)) {
        ctx.status = 404;
        ctx.body = { error: 'Member not found' };
        return;
    }
    const refusal = branchRemovalRefusal(root, actor);
    if (refusal) {
        ctx.status = 400;
        ctx.body = { error: refusal, code: REMOVAL_IS_THE_VOTE_CODE };
        return;
    }
    await heavyRead(ctx, 'admin-branch-prune-preview', () => {
        try {
            const { keys, ...totals } = branchPrunePreview(root);
            const token = lookTokenOf(ctx);
            db.transaction(() => { for (const key of keys) logBalanceLook(actor, key, 'offboard_preview', token); })();
            ctx.body = totals;
        } catch (e: any) {
            ctx.status = e?.status || 400;
            ctx.body = { error: e?.message || "Couldn't work out what pruning this branch would do" };
        }
    });
});

router.post('/api/local/admin/branches/:pubkey/prune', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // A whole branch is a mass removal: an owner's always (design case 18, D3), whoever is inside it.
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can remove a whole invite branch')) return;
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    // Where the community votes, a branch of one (a member who invited nobody) is a direct removal (state-engine
    // branchPruneDoor): refused in words, as Prune is, before an owner's fresh proof is spent on it.
    const refusal = branchRemovalRefusal(ctx.params.pubkey, actor);
    if (refusal) {
        ctx.status = 400;
        ctx.body = { error: refusal, code: REMOVAL_IS_THE_VOTE_CODE };
        return;
    }
    if (!(await ownerRemovalProof(ctx, 'prune-branch', ctx.params.pubkey, actor))) return;
    try {
        adminPruneBranch(ctx.params.pubkey, actor);
        noteSecurityEvent({ key: 'sec.members', detail: '', perDay: OWNER_ALERT_WORDS.branchesPruned, actor, actorRole: 'owner' });
        ctx.body = { success: true };
    } catch (e: any) {
        ctx.status = e?.status || 400;
        ctx.body = { error: e?.message || 'Failed to prune branch', code: e?.code };
    }
});

/** The established accounts an owner names for a branch pause (`include`): member keys only, as many as a branch holds. */
function includeKeys(raw: unknown): string[] {
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string' && k.length > 0).slice(0, 1000) : [];
}

// What pausing this member's invite branch would do (removal by vote S5, design §3.5): who would be paused, and who would be
// left off and why (an established account the owner may name, a node role, one already paused). Reads only; owners only.
router.get('/api/local/admin/branches/:pubkey/pause', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can pause a whole invite branch')) return;
    const include = includeKeys(String(ctx.query.include || '').split(',').filter(Boolean));
    const { accounts, refusal } = branchPauseSelection(ctx.params.pubkey, include);
    ctx.body = { votes: decisionsOn(), accounts, ...(refusal ? { refusal: refusal.error } : {}) };
});

// An owner pauses a member and their whole invite branch, and one vote opens on removing every account paused (removal by
// vote S5, design §3.5): the branch's removal where the community votes. Owners only, with the fresh proof each time (as
// removing or suspending an owner asks), a reason members read, and `include` naming established accounts to pause too.
// Refused, before the proof is spent, as the engine would refuse it (pauseBranchRefusal).
router.post('/api/local/admin/branches/:pubkey/pause', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can pause a whole invite branch')) return;
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    const { reason, include: rawInclude, code } = (ctx as any).requestBody || {};
    const include = includeKeys(rawInclude);
    const before = pauseBranchRefusal(ctx.params.pubkey, actor, typeof reason === 'string' ? reason : '', { include, freshProof: true });
    if (before.refusal) {
        ctx.status = before.refusal.status;
        ctx.body = { error: before.refusal.error, ...(before.refusal.code ? { code: before.refusal.code } : {}) };
        return;
    }
    if (!(await requireFreshProof(ctx, code ?? ctx.get('x-fresh-proof'), 'pause a whole invite branch'))) return;
    const result = pauseBranch(ctx.params.pubkey, actor, reason, { include, freshProof: true });
    if (!result.success) {
        ctx.status = result.status;
        ctx.body = { error: result.error, ...(result.code ? { code: result.code } : {}) };
        return;
    }
    ctx.body = {
        success: true,
        decision: decisionForAdmin(result.decision, (ctx.state as any)?.isKeySession ? actor : null),
        leftOff: result.leftOff.map(a => ({ pubkey: a.pubkey, name: a.name, leftOff: a.leftOff })),
    };
});

router.post('/api/local/admin/announcements', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { title, body, severity } = (ctx as any).requestBody || {};
    // Members whose app was closed read the announcement from the notice's details, which hold this much: refuse a longer
    // one rather than send it cut.
    if (typeof body === 'string' && body.length > ANNOUNCEMENT_LIMITS.body) {
        ctx.status = 400;
        ctx.body = { error: `An announcement can be at most ${ANNOUNCEMENT_LIMITS.body.toLocaleString('en-US')} characters; this one is ${body.length.toLocaleString('en-US')}. Shorten it and send again.` };
        return;
    }
    if (typeof title === 'string' && title.length > ANNOUNCEMENT_LIMITS.title) {
        ctx.status = 400;
        ctx.body = { error: `An announcement's title can be at most ${ANNOUNCEMENT_LIMITS.title} characters; this one is ${title.length}. Shorten it and send again.` };
        return;
    }
    adminBroadcastAnnouncement(title || 'System Announcement', body || '', severity || 'info');
    ctx.body = { success: true };
});

// ======================== MODERATION: REPORT MANAGEMENT ========================

/**
 * GET /api/local/admin/reports — List abuse reports with optional status filtering and pagination (#172).
 * Query params:
 *   - status: 'open' | 'dismissed' | 'actioned' | 'all' (default: 'all'). The older names still work:
 *     'pending' is 'open', 'reviewed' is 'dismissed'.
 *   - limit: max items (clamped [1, 500], default 50)
 *   - offset: item offset for pagination (default 0)
 * pendingCount is always the number of open reports, whatever the filter.
 */
const REPORT_STATUS_FILTERS: Record<string, string> = {
    all: 'all', open: 'pending', pending: 'pending', dismissed: 'reviewed', reviewed: 'reviewed', actioned: 'actioned',
};
router.get('/api/local/admin/reports', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        const rawStatus = String(ctx.query.status || 'all').toLowerCase();
        // Own keys only: ?status=constructor is 'all', not Object.prototype's function handed to the query.
        const statusFilter = own(REPORT_STATUS_FILTERS, rawStatus) ?? 'all';
        const parsedLimit = parseInt(String(ctx.query.limit), 10);
        const limit = Math.max(1, Math.min(isNaN(parsedLimit) ? 50 : parsedLimit, 500));
        const parsedOffset = parseInt(String(ctx.query.offset), 10);
        const offset = Math.max(0, isNaN(parsedOffset) ? 0 : parsedOffset);

        const result = getReports(statusFilter, limit, offset);
        ctx.body = {
            success: true,
            // Whether this caller's restore of the reported post would work (restoreAnswer): each card draws Restore from it.
            reports: withBlockedByCount(ctx, result.reports).map((r: any) => {
                const target = reportRestoreTarget(r);
                return { ...r, restorable: !!target && restoreAnswer(ctx, target).status === 200 };
            }),
            total: result.total,
            pendingCount: result.pendingCount,
            limit,
            offset,
        };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Failed to fetch abuse reports' };
    }
});

/**
 * GET /api/local/admin/reports/:id/message — the one chat message a report names, and nothing else of the chat. A group
 * chat's is opened with the key its reporter handed over (engine/group-chat-report.ts openReportedGroupLine): its words and
 * its photo, each verified against the key that signed it or "could not be verified". A direct message's is what its
 * reporter handed over, its sender's signature checked and its words their word (engine/dm-line-report.ts). 404 for a
 * report of a post, a Pulse item or a member. Owners, admins and moderators (admin-auth.ts MODERATOR_ROUTES); no cache keeps it.
 */
router.get('/api/local/admin/reports/:id/message', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const message = openReportedDmLine(ctx.params.id) ?? openReportedOutsideLine(ctx.params.id) ?? openReportedComplaint(ctx.params.id) ?? await openReportedGroupLine(ctx.params.id);
    if (!message) {
        ctx.status = 404;
        ctx.body = { success: false, error: 'This report does not name a message' };
        return;
    }
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { success: true, message };
});

router.post('/api/local/admin/reports/:id/dismiss', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        // A Pulse report is about its item, whatever post id it carries (state-engine reportSubjectOf).
        const reported = db.prepare('SELECT CASE WHEN target_pulse_item_id IS NULL THEN target_post_id END AS target_post_id, target_forum_post_id FROM abuse_reports WHERE id = ?').get(ctx.params.id) as
            { target_post_id: string | null; target_forum_post_id: string | null } | undefined;
        if (refuseModeratorsOwnPost(ctx, reported?.target_post_id, 'dismiss a report on')) return;
        if (refuseModeratorsOwnForumPost(ctx, reported?.target_forum_post_id, 'dismiss a report on')) return;
        if (!admitSuggestion(ctx, { kind: 'dismiss_report', reportId: ctx.params.id })) return;
        const ok = dismissReport(ctx.params.id);
        if (!ok) {
            ctx.status = 404;
            ctx.body = { success: false, error: 'Abuse report not found' };
            return;
        }
        ctx.body = { success: true, message: 'Report dismissed' };
        settleSuggestion(ctx, `Dismissed report ${ctx.params.id}`);
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Failed to dismiss report' };
    }
});

router.post('/api/local/admin/reports/:id/action', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        const { deletePost, suspendUser, removePulseItem, reasonCategory, reason } = (ctx as any).requestBody || {};
        if (!admitSuggestion(ctx, { kind: 'remove_reported', reportId: ctx.params.id, body: (ctx as any).requestBody || {} })) return;
        // Moderators remove what was reported; suspending a member stays with owners and admins.
        if (suspendUser && (ctx.state as any)?.adminRole === 'moderator') {
            ctx.status = 403;
            ctx.body = { success: false, error: 'Moderators cannot suspend members' };
            return;
        }
        // Suspending through a report is the pause an emergency suspension is (decisions-engine.ts pauseMember): it holds
        // the member's role aside, an owner's or admin's only by an owner (the engine refuses anyone else, given the
        // actor). Read only to suspend: a moderator, refused that above, is no node admin.
        const actor = suspendUser ? resolveAdminActor(ctx) : null;
        if (suspendUser && !actor) return;
        // The pause's own reason, when the admin gives one, held to an emergency suspension's rule before the proof: a code
        // is spent when it is checked, so a short reason must not cost it (#2018 NB1). None given, the record says the
        // report was upheld (state-engine.ts reportPauseReason).
        const pauseReason = suspendUser && reason != null ? reason : null;
        const reasonProblem = pauseReason !== null ? suspendReasonProblem(pauseReason) : null;
        if (reasonProblem) {
            ctx.status = 400;
            ctx.body = { success: false, error: reasonProblem };
            return;
        }
        // The chain rules before the proof too (removal by vote: Amendment A point 5's cool-down, S4's); actionReport and
        // pauseMember refuse them again. The tripwire asks the owner's fresh proof in place of the one below.
        const chain = suspendUser
            ? reportPauseRefusal(ctx.params.id, actor, pauseReason !== null ? String(pauseReason).trim() : null, { reasonCategory })
            : null;
        let freshProof = false;
        if (chain?.code === OPEN_PAUSES_PROOF_CODE) {
            if (!(await openPausesProof(ctx, chain))) return;
            freshProof = true;
        } else if (chain) {
            ctx.status = chain.status;
            ctx.body = { success: false, error: chain.error, code: chain.code };
            return;
        } else if (suspendUser && !(await ownerRemovalProof(ctx, 'report-suspend', ctx.params.id))) return;
        const report = db.prepare('SELECT status, CASE WHEN target_pulse_item_id IS NULL THEN target_post_id END AS target_post_id, target_forum_post_id FROM abuse_reports WHERE id = ?').get(ctx.params.id) as
            { status: string | null; target_post_id: string | null; target_forum_post_id: string | null } | undefined;
        if (!deletePost && refuseModeratorsOwnForumPost(ctx, report?.target_forum_post_id, 'close a report on')) return;
        // Closing a report on a moderator's own post, or one by an enterprise they keep, without taking the post down
        // is a dismissal by another name (G3): a closed report no longer counts towards the 3 that hide it, and its
        // reporter hears nothing. Refused as restore and dismiss are. A Pulse removal takes nothing off a post, so only
        // `deletePost` lets it through; taking their own post down stays theirs to do, since it only counts against them.
        if (!deletePost && refuseModeratorsOwnPost(ctx, report?.target_post_id, 'close a report on')) return;
        // A moderator removes a post or Pulse item only through a report that is still open, as on
        // posts/:id/delete: once dismissed ('reviewed') or actioned, only an owner or admin can take it down.
        // Marking a report handled with no removal is not gated otherwise.
        if ((deletePost || removePulseItem) && (ctx.state as any)?.adminRole === 'moderator') {
            if (report && report.status !== 'pending' && report.status != null) {
                ctx.status = 403;
                ctx.body = { success: false, error: 'Moderators can remove a post only while a report on it is open' };
                return;
            }
        }
        // Same as posts/:id/delete: a removal refunds each pending trade's escrow to its buyer, but only
        // ever what the escrow actually holds, and a short refund is told to the moderator rather than
        // left in the log. This is the flow moderators work through, so it must not be the quiet one.
        const refundShortfalls: EscrowRefundShortfall[] = [];
        const ok = actionReport(ctx.params.id, !!deletePost, !!suspendUser, !!removePulseItem, {
            reasonCategory,
            onRefundShortfall: s => refundShortfalls.push(s),
            actor,
            reason: pauseReason,
            freshProof,
        });
        if (!ok) {
            ctx.status = 404;
            ctx.body = { success: false, error: 'Abuse report not found' };
            return;
        }
        const pulseItemId = removePulseItem
            ? (db.prepare('SELECT target_pulse_item_id FROM abuse_reports WHERE id = ?').get(ctx.params.id) as any)?.target_pulse_item_id
            : null;
        if (pulseItemId) {
            getPulseThumbnailService().delete(pulseItemId);
            const by = ctx.state?.auth_signer ? String(ctx.state.auth_signer).substring(0, 12) : 'owner:password';
            logger.info('ADMIN', `Removed Pulse item ${pulseItemId} (report ${ctx.params.id}) by ${by}${suspendUser ? ', owner suspended' : ''}`);
        }
        ctx.body = refundShortfalls.length > 0
            ? {
                success: true,
                message: 'Report actioned successfully',
                refundShortfalls,
                warning: `Removed, but ${refundShortfalls.length} escrow refund(s) didn't match their trade: `
                    + refundShortfalls.map(describeRefundShortfall).join('; '),
            }
            : { success: true, message: 'Report actioned successfully' };
        settleSuggestion(ctx, `Removed what report ${ctx.params.id} was about`);
    } catch (e: any) {
        if (answerPotPaused(ctx, e)) return;
        ctx.status = e?.status || 500;
        ctx.body = PAUSE_REFUSAL_CODES.has(e?.code)
            ? { success: false, error: e.message, code: e.code }
            : { success: false, error: e?.message || 'Failed to action report' };
    }
});

router.post('/api/local/admin/posts/bulk-delete', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // Content loss at scale: an owner's (design case 18, D1). Admins and moderators delete one post, or hide a burst.
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can delete posts in bulk')) return;
    const { postIds } = (ctx as any).requestBody || {};
    if (!Array.isArray(postIds) || postIds.length === 0) {
        ctx.status = 400;
        ctx.body = { error: 'postIds array required' };
        return;
    }
    if (postIds.length > MAX_BULK_DELETE_POSTS) {
        ctx.status = 400;
        ctx.body = { error: `Bulk delete limit exceeded (maximum ${MAX_BULK_DELETE_POSTS} posts per request)` };
        return;
    }
    try {
        const refundShortfalls: EscrowRefundShortfall[] = [];
        const deleted = adminBulkDeletePosts(postIds, { onRefundShortfall: s => refundShortfalls.push(s) });
        ctx.body = refundShortfalls.length > 0
            ? { success: true, deleted, deletedCount: deleted, refundShortfalls }
            : { success: true, deleted, deletedCount: deleted };
    } catch (e: any) {
        console.error('Error bulk deleting posts:', e);
        if (answerPotPaused(ctx, e)) return;
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Failed to bulk delete posts' };
    }
});


/**
 * The node's inbox: the conversations of the first owner (getFirstNodeAdminPubkey), whose key the node's notices go out
 * under (adminSendMessage), plus legacy 'system' ones. That list is that owner's own: who they talk to, when, unread
 * counts. An admin needs none of it: the members' replies are encrypted to that owner's key, so an admin could read no
 * reply, and the node's own lines are the notices they sent. So only an owner (the password is one), or that member
 * themselves, reads it; an admin is refused before anything is looked up. Sending a notice (inbox/send) stays an
 * admin's (#1534).
 */
router.post('/api/local/admin/inbox', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const viewer = resolveAdminActor(ctx);
    if (!viewer) return;
    const adminPubkey = getFirstNodeAdminPubkey() || getAdminPubkey();
    // A token acts for its owner but is not them: it never reads the owner's own conversations (#1546 review).
    if ((ctx.state as any)?.viaToken || (!isOwnerLevelActor(viewer) && !(adminPubkey && viewer === adminPubkey))) {
        ctx.status = 403;
        ctx.body = { error: "Only an owner can read the node's inbox" };
        return;
    }
    if (!adminPubkey) {
        ctx.body = { conversations: [], adminPubkey: '' };
        return;
    }
    const convs = getConversationsByMember(adminPubkey);
    // Also grab any legacy 'system' conversations.
    // Use a Set for O(N) dedup instead of an O(N^2) nested .find().
    const convIds = new Set(convs.map(c => c.id));
    const legacyConvs = getConversationsByMember('system').filter(c => !convIds.has(c.id));
    const allConvs = [...convs, ...legacyConvs];
    const unreadCounts = getUnreadCounts(adminPubkey);
    const inbox = allConvs.map(c => ({
        ...c,
        messages: getConversationMessages(c.id, 50),
        unreadCount: unreadCounts[c.id] || 0,
    }));
    ctx.body = { conversations: inbox, adminPubkey };
});

router.post('/api/local/admin/inbox/send', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { targetPubkey, message } = (ctx as any).requestBody || {};
    if (!targetPubkey || !message) {
        ctx.status = 400;
        ctx.body = { error: 'targetPubkey and message are required' };
        return;
    }
    try {
        adminSendMessage(targetPubkey, message);
        ctx.body = { success: true };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: e?.message || 'Failed to send admin message' };
    }
});

// Admin: reject a project
router.post('/api/local/admin/commons/reject', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { projectId } = (ctx as any).requestBody || {};
    if (!projectId) {
        ctx.status = 400;
        ctx.body = { error: 'projectId required' };
        return;
    }
    try {
        const ok = adminRejectProject(projectId);
        if (!ok) {
            ctx.status = 404;
            ctx.body = { error: 'Project not found' };
            return;
        }
        ctx.body = { success: true };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: e?.message || 'Failed to reject project' };
    }
});

/** The most closed votes on removing a member the admin Decisions list carries, newest first (pastRemovals). */
const PAST_REMOVALS_LISTED = 50;

// Admin: the Decisions an admin can still act on — open votes and removals in their grace window — with
// totals only. Like every other Decision response, never who voted how. A vote on removing a member carries their
// balance and debt only to an admin who may vote in it (decisionForAdmin); every other admin gets balanceHidden.
router.post('/api/local/admin/decisions', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actionable = [...getAllDecisions('open'), ...getAllDecisions('execution_pending_grace')];
    // The subject's name only: getMember read their photo too, once a Decision (#1478).
    const callsignOfKey = db.prepare('SELECT callsign FROM members WHERE public_key = ?');
    // The admin's own key, from their key session only. An automation token carries its maker's key as the actor, but a
    // token is a script, not a voter (#1613's deciding review); a password session has no key at all.
    const reader = (ctx.state as any)?.isKeySession ? (ctx.state as any).actor as string | undefined : undefined;
    const shown = (d: (typeof actionable)[number]) => {
        const subject = d.subject ? callsignOfKey.get(d.subject) as { callsign: string } | undefined : null;
        // A vote a jury decides shows its turnout while open, never the split, to admins as to members (tallyForReader).
        return { ...decisionForAdmin(d, reader), subjectName: subject?.callsign ?? null, tally: tallyForReader(d, tallyDecision(d.id)) };
    };
    // Votes on removing a member that have closed, newest first: an admin can still hide the case of one (removal by vote,
    // Amendment A point 4), which is most often shown false after its vote.
    const pastRemovals = getAllDecisions()
        .filter(d => d.scopeKind === 'community' && d.effect === 'remove_member' && d.status !== 'open' && d.status !== 'execution_pending_grace')
        .slice(0, PAST_REMOVALS_LISTED);
    ctx.body = { decisions: actionable.map(shown), pastRemovals: pastRemovals.map(shown) };
});

// Admin: hide the case of a vote on removing a member, as one shown to be false, with a public reason members read in
// its place (removal by vote, Amendment A point 4; decisions-engine adminHideCase). Kept on the Decision as a halt is.
router.post('/api/local/admin/decisions/:id/hide-case', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const signedActor = resolveAdminActor(ctx);
    if (!signedActor) return;
    const { reason } = (ctx as any).requestBody || {};
    const result = adminHideCase(ctx.params.id, signedActor, reason);
    if (!result.success) {
        ctx.status = result.status;
        ctx.body = { error: result.error };
        return;
    }
    ctx.body = { success: true };
});

// Admin: take down the member's reply to the case of a vote on removing them, with a public reason members read in its
// place (decisions-engine adminHideReply): the words are deleted, the member is told and can't write another on that vote.
// Kept on the Decision as a hidden case is.
router.post('/api/local/admin/decisions/:id/hide-reply', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const signedActor = resolveAdminActor(ctx);
    if (!signedActor) return;
    // `member`: on a branch's vote, whose reply (each account on its list replies for itself).
    const { reason, member } = (ctx as any).requestBody || {};
    const result = adminHideReply(ctx.params.id, signedActor, reason, undefined, member);
    if (!result.success) {
        ctx.status = result.status;
        ctx.body = { error: result.error };
        return;
    }
    ctx.body = { success: true };
});

// Admin: halt a community decision (§3.7). The written reason is public on the Decision.
router.post('/api/local/admin/decisions/:id/halt', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { reason } = (ctx as any).requestBody || {};
    const signedActor = resolveAdminActor(ctx);
    if (!signedActor) return;
    if (!reason) {
        ctx.status = 400;
        ctx.body = { error: 'reason (signed justification) required to halt decision' };
        return;
    }
    if (!stepUpIfOwnerOnly(ctx, 'halt', ctx.params.id)) return;
    const result = adminHaltDecision(ctx.params.id, signedActor, reason);
    if (!result.success) {
        ctx.status = result.status || 400;
        ctx.body = { error: result.error || 'Failed to halt decision' };
        return;
    }
    ctx.body = { success: true };
});

// Admin: accelerate a pending grace removal decision (§3.7)
router.post('/api/local/admin/decisions/:id/accelerate', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const signedActor = resolveAdminActor(ctx);
    if (!signedActor) return;
    if (!(await ownerRemovalProof(ctx, 'accelerate', ctx.params.id))) return;
    const result = adminAccelerateDecision(ctx.params.id, signedActor);
    if (!result.success) {
        ctx.status = result.status || 400;
        ctx.body = { error: result.error };
        return;
    }
    ctx.body = { success: true };
});

// Owner: decide a vote on removing a member that too few members can vote on (removal by vote S6, design §5 point 3;
// decisions-engine ownerDecideTooFew): an owner only, never an admin, with the fresh proof every time (requireFreshProof: the
// phone's Manage hand-off, or the password with a current code; never an automation token) and a public reason members read
// on the card. Recorded now; carried out when the vote closes, if it is still too few then. Every refusal, the reason's
// included, is answered before the proof, so a code is spent only on a decision that is then made.
router.post('/api/local/admin/decisions/:id/owner-decision', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const actor = resolveAdminActor(ctx);
    if (!actor) return;
    const { reason } = (ctx as any).requestBody || {};
    const refusal = ownerDecisionRefusal(ctx.params.id, actor, reason);
    if (refusal) {
        ctx.status = refusal.status;
        ctx.body = { error: refusal.error };
        return;
    }
    const code = (ctx as any).requestBody?.code ?? ctx.get('x-fresh-proof');
    if (!(await requireFreshProof(ctx, code, 'decide a vote too few members could vote on'))) return;
    const result = ownerDecideTooFew(ctx.params.id, actor, reason);
    if (!result.success) {
        ctx.status = result.status;
        ctx.body = { error: result.error };
        return;
    }
    logger.info('ADMIN', `Removal vote ${ctx.params.id} decided by ${actor.substring(0, 12)}: too few members could vote on it`);
    ctx.body = { success: true };
});

// Admin: get all projects (unified — reads from crowdfund SQL table)
router.post('/api/local/admin/commons/projects', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const crowdfundProjects = getCrowdfundProjects();
    // ⚡ Bolt: Pre-fetch members Map for O(1) proposer lookup instead of N+1 getMember queries
    const membersMap = new Map(getAllMembers().map(m => [m.publicKey, m]));
    // Map crowdfund schema to commons admin UI shape
    const projects = crowdfundProjects.map(p => {
        const member = membersMap.get(p.creator_pubkey);
        return {
            id: p.id,
            title: p.title,
            description: p.description,
            proposerPubkey: p.creator_pubkey,
            proposerCallsign: member?.callsign || 'Unknown',
            requestedAmount: p.goal_amount_c,
            currentAmount: p.current_amount_c,
            status: (p.status || 'ACTIVE').toLowerCase(),
            createdAt: p.created_at,
            photos: p.photos,
        };
    });
    ctx.body = { projects, balance: getCommonsBalance() };
});

// ===================== GATEWAY CONFIGURATION =====================

router.get('/api/local/admin/gateway', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    ctx.body = getGatewayConfig();
});

// The gateway can switch node features off and set the admin IP allow-list: an owner's with the fresh proof (amendment 1
// to design case 18), and a new allow-list must hold the address this request comes from, so nobody shuts themselves out.
router.post('/api/local/admin/gateway', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    if (!requireAdminRole(ctx, ['owner'], 'Only an owner of this node can change its gateway settings')) return;
    const { code, ...body } = (ctx as any).requestBody || {};
    // The four switches that are gone (config/gateway.ts): a save that names one is refused whole.
    const removedSwitch = removedGatewaySwitchRefusal(body);
    if (removedSwitch) {
        ctx.status = 400;
        ctx.body = removedSwitch;
        return;
    }
    const allowlistRefusal = gatewayAllowlistRefusal(body.adminIpAllowlist, clientIp(ctx));
    if (allowlistRefusal) {
        ctx.status = 400;
        ctx.body = allowlistRefusal;
        return;
    }
    // After the check of the request: a current code is spent when it is checked (#2002 NB1).
    if (!(await requireFreshProof(ctx, code, 'change the gateway settings'))) return;
    const updated = updateGatewayConfig(body);
    ctx.body = { success: true, gateway: updated };
});


function inferPulsePlatform(url: string): ChannelPlatform {
    const raw = (url || '').toLowerCase();
    if (raw.includes('youtube.com') || raw.includes('youtu.be')) return 'youtube';
    if (raw.includes('soundcloud.com') || raw.includes('snd.sc')) return 'soundcloud';
    if (raw.includes('instagram.com') || raw.includes('instagr.am')) return 'instagram';
    if (raw.includes('tiktok.com')) return 'tiktok';
    if (raw.includes('facebook.com') || raw.includes('fb.com') || raw.includes('fb.me')) return 'facebook';
    if (/(\/feed\b|\/rss\b|\/atom\b|\.xml(\?|$)|\.rss(\?|$)|\/feeds?\/)/i.test(raw)) return 'rss';
    return 'website';
}

// ===================== CURATED PULSE CHANNELS =====================
// #pulse: Node operator curated channels for the Pulse feed.
// Channels added here belong to the BeanPool system identity, not the admin's personal account.

router.get('/api/local/admin/pulse/channels', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        const owner = ensureBeanPoolIdentity();
        const rows = db.prepare(
            `SELECT c.id, c.owner_pubkey, c.platform, c.url, c.handle, c.category,
                    c.supports_autolist, c.fail_count, c.last_error, c.is_stale,
                    c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM pulse_items p WHERE p.channel_id = c.id AND p.deleted_at IS NULL) as item_count
               FROM creator_channels c
              WHERE c.owner_pubkey = ? AND c.deleted_at IS NULL
              ORDER BY c.created_at ASC`
        ).all(owner) as any[];

        const channels = rows.map(r => ({
            id: r.id,
            ownerPubkey: r.owner_pubkey,
            platform: r.platform,
            url: r.url,
            handle: r.handle,
            category: r.category,
            supportsAutolist: r.supports_autolist === 1,
            supports_autolist: r.supports_autolist,
            failCount: r.fail_count || 0,
            lastError: r.last_error || null,
            isStale: r.is_stale === 1,
            itemCount: r.item_count || 0,
            item_count: r.item_count || 0,
            isSeeded: r.id === BEANPOOL_LEARN_CHANNEL_ID,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
        }));

        ctx.body = { success: true, channels };
    } catch (e: any) {
        ctx.status = 500;
        ctx.body = { success: false, error: e?.message || 'Failed to list curated channels' };
    }
});

router.post('/api/local/admin/pulse/channels', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { url, feedUrl, category, platform } = (ctx as any).requestBody || {};
    const rawUrl = url || feedUrl;
    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
        ctx.status = 400;
        ctx.body = { error: 'url is required' };
        return;
    }

    const trimmedUrl = rawUrl.trim();
    const cat = (category && typeof category === 'string' && category.trim()) ? category.trim() : 'learn';
    const plat = (platform && typeof platform === 'string' && platform.trim())
        ? platform.trim()
        : inferPulsePlatform(trimmedUrl);

    try {
        const owner = ensureBeanPoolIdentity();
        const channel = addChannel({
            ownerPubkey: owner,
            platform: plat,
            raw: trimmedUrl,
            category: cat,
            syndicateToNode: true,
        });

        let resolve: { count: number; error?: string } | null = null;
        if (channel.supportsAutolist) {
            try {
                resolve = await resolveChannel(channel.id);
            } catch (err: any) {
                resolve = { count: 0, error: err?.message || String(err) };
            }
        } else {
            resolve = { count: 0, error: 'URL does not support automatic updates' };
        }

        const fresh = getChannel(channel.id) || channel;
        const msg = fresh.supportsAutolist
            ? (resolve && resolve.count > 0 ? `Channel added and imported ${resolve.count} items.` : 'Channel added (updates automatically).')
            : 'Channel added, but this URL does not support automatic updates (not a channel/feed URL).';

        ctx.body = {
            success: true,
            channel: fresh,
            supportsAutolist: fresh.supportsAutolist,
            supports_autolist: fresh.supportsAutolist ? 1 : 0,
            resolve,
            message: msg,
        };
    } catch (e: any) {
        if (e instanceof ChannelError) {
            ctx.status = 400;
            ctx.body = { error: e.message, code: e.code };
            return;
        }
        ctx.status = 500;
        ctx.body = { error: e?.message || 'Failed to add curated channel' };
    }
});

router.post('/api/local/admin/pulse/channels/remove', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { id, channelId } = (ctx as any).requestBody || {};
    const targetId = id || channelId;
    if (!targetId || typeof targetId !== 'string') {
        ctx.status = 400;
        ctx.body = { error: 'id is required' };
        return;
    }

    if (targetId === BEANPOOL_LEARN_CHANNEL_ID) {
        ctx.status = 400;
        ctx.body = { error: 'The seeded BeanPool learn channel cannot be removed (it is recreated on boot).' };
        return;
    }

    const owner = ensureBeanPoolIdentity();
    try {
        const deleted = deleteChannel(owner, targetId);
        if (!deleted) {
            ctx.status = 404;
            ctx.body = { error: 'Channel not found or already removed' };
            return;
        }
        ctx.body = { success: true, message: 'Channel removed' };
    } catch (e: any) {
        if (e instanceof ChannelError) {
            ctx.status = 400;
            ctx.body = { error: e.message };
            return;
        }
        ctx.status = 500;
        ctx.body = { error: e?.message || 'Failed to remove channel' };
    }
});

// ===================== NODE ROLES MANAGEMENT =====================
// docs/admin-surface.md §1, §5; docs/the-commons.md §9.2
// Manage explicit node owner and admin role assignments.
// Gated by checkAdminAuth.

router.get('/api/local/admin/node-roles', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const roles = listNodeRoles();
    ctx.body = { success: true, roles };
});

router.post('/api/local/admin/node-roles', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const body = (ctx as any).requestBody || {};
    // One spelling, `pubkey`, the manager's (node-client.ts grantNodeRoleApi): the `publicKey` / `member_pubkey`
    // aliases a pre-14-Sep manager sent went in the cutover (1.4.0, audit E3).
    const targetPubkey = body.pubkey;
    const role = body.role;

    // Never read actor from request body or headers (interim rule: docs/admin-surface.md §2).
    // If ctx.state.actor is absent under password auth, treat caller as owner ('owner:password').
    const signedActor = (ctx.state as any)?.actor;
    const effectiveActor = signedActor || 'owner:password';

    if (!targetPubkey || !role) {
        ctx.status = 400;
        ctx.body = { error: 'pubkey and role are required' };
        return;
    }
    if (role !== 'owner' && role !== 'admin' && role !== 'moderator') {
        ctx.status = 400;
        ctx.body = { error: "role must be 'owner', 'admin', or 'moderator'" };
        return;
    }
    // Granting or taking owner or admin: an owner, with the fresh proof every time (design case 18, C8).
    if (roleChangeNeedsOwner(targetPubkey, role) && !(await roleChangeProof(ctx, body.code, 'change who is an owner or admin'))) return;
    // No spelling rule here, unlike the enrol route above: grantNodeRole grants only to a member row under exactly this
    // key, no door makes a row under any other spelling now (engine/member-key.ts), and a role on one a door made before
    // opens no session (authorizeKeySigner) and signs nothing (the signature middleware). test-node-roles drives this
    // route with made-up keys.
    try {
        grantNodeRole(targetPubkey, role, effectiveActor);
        ctx.body = { success: true, message: `Granted ${role} role to ${targetPubkey}` };
    } catch (e: any) {
        const msg = e?.message || 'Failed to grant node role';
        // A guard that carries its own status says so (the suspended-owner refusal, #1006, is a 403
        // whose wording is for the person reading it, not a string for this line to match on).
        ctx.status = Number(e?.status) || (msg.includes('Only an owner') ? 403 : (msg === 'Member not found' ? 404 : 400));
        ctx.body = { error: msg };
    }
});

router.delete('/api/local/admin/node-roles/:pubkey/:role', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { pubkey, role } = ctx.params;
    const signedActor = (ctx.state as any)?.actor;
    const effectiveActor = signedActor || 'owner:password';

    if (role !== 'owner' && role !== 'admin' && role !== 'moderator') {
        ctx.status = 400;
        ctx.body = { error: "role must be 'owner', 'admin', or 'moderator'" };
        return;
    }
    // Taking an owner's or an admin's role: an owner, with the fresh proof every time (design case 18, C8). A DELETE has
    // no body, so the code may come as the X-Fresh-Proof header.
    const code = (ctx as any).requestBody?.code ?? ctx.get('x-fresh-proof');
    if (roleChangeNeedsOwner(pubkey, role) && !(await roleChangeProof(ctx, code, 'change who is an owner or admin'))) return;

    try {
        // The role the row holds, acting or not: an owner takes away a visitor's row's role too (heldNodeRoleOf).
        const currentRole = heldNodeRoleOf(pubkey);
        if (currentRole !== role) {
            ctx.status = 404;
            ctx.body = { error: `Member ${pubkey} does not hold role '${role}'` };
            return;
        }
        revokeNodeRole(pubkey, role as MemberNodeRole, effectiveActor);
        ctx.body = { success: true, message: `Revoked ${role} role from ${pubkey}` };
    } catch (e: any) {
        const msg = e?.message || 'Failed to revoke node role';
        ctx.status = msg.includes('Only an owner') ? 403 : 400;
        ctx.body = { error: msg };
    }
});

// ===================== ESCROW DISPUTE RESOLUTION =====================
// docs/settings-ia.md §5 item 2 & §6 correction 2

router.get('/api/local/admin/disputes', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const minDays = !isNaN(Number(ctx.query.minDays)) ? Number(ctx.query.minDays) : 7;
    const limit = !isNaN(Number(ctx.query.limit)) ? Math.max(1, Math.min(200, Number(ctx.query.limit))) : 50;
    const offset = !isNaN(Number(ctx.query.offset)) ? Math.max(0, Number(ctx.query.offset)) : 0;
    const status = (typeof ctx.query.status === 'string' && ['all', 'pending', 'resolved'].includes(ctx.query.status))
        ? (ctx.query.status as 'all' | 'pending' | 'resolved')
        : 'all';

    // Counts for every tab, so the Manager's tab labels agree whichever tab is open.
    const counts = countEscrowDisputes(minDays);
    const total = counts[status];

    const disputes = getEscrowDisputes(minDays, limit, offset, status);
    // Every look at the disputes is a line in the log the owner and admins read, naming the trades shown: first.
    if (!logDisputesOrRefuse(ctx, 'disputes_listed', disputes.map(d => d.id))) return;
    ctx.body = {
        disputes,
        total,
        counts,
        count: disputes.length,
        minDays,
        limit,
        offset
    };
});

router.get('/api/local/admin/disputes/:id', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { id } = ctx.params;
    const dispute = getEscrowDispute(id);
    if (!dispute) {
        ctx.status = 404;
        ctx.body = { error: 'Dispute not found' };
        return;
    }
    if (!logDisputesOrRefuse(ctx, 'dispute_opened', [dispute.id])) return;
    ctx.body = { dispute };
});

/** A look at the disputes that can't be logged (a standby writes no plain table) isn't answered. */
function logDisputesOrRefuse(ctx: any, action: TradeLookAction, tradeIds: string[]): boolean {
    try {
        logDisputesLook((ctx.state as any)?.actor || 'owner:password', action, tradeIds, lookTokenOf(ctx));
        return true;
    } catch {
        ctx.status = 503;
        ctx.body = { error: 'This server cannot log a look at the disputes right now, so it shows none.', code: 'LOOK_NOT_LOGGED' };
        return false;
    }
}

router.post('/api/local/admin/disputes/:id/resolve', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { id } = ctx.params;
    const body = (ctx as any).requestBody || (ctx as any).request?.body || {};
    const action = body.action as EscrowDisputeAction;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : undefined;

    if (!action || !['release_to_seller', 'refund_to_buyer', 'split'].includes(action)) {
        ctx.status = 400;
        ctx.body = { error: "action must be 'release_to_seller', 'refund_to_buyer', or 'split'" };
        return;
    }

    // Never read actor from request body or headers (interim rule: docs/admin-surface.md §2).
    // If ctx.state.actor is absent under password auth, treat caller as owner ('owner:password').
    const effectiveActor = resolveAdminActor(ctx);
    if (!effectiveActor) return;

    try {
        const tx = resolveEscrowDispute(id, action, effectiveActor, { reason });
        ctx.body = {
            success: true,
            transactionId: id,
            resolution: action,
            authSigner: effectiveActor,
            transaction: tx
        };
    } catch (e: any) {
        const msg = e?.message || "The dispute couldn't be settled";
        ctx.status = e?.status || (msg.includes('not found') ? 404 : 400);
        ctx.body = { error: msg };
    }
});

// ===================== MEMBER WIZARDS (docs/settings-ia.md §5 items 1 & 4, Item 9b) =====================

router.get('/api/local/admin/members/:pubkey/rekey/status', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    // The reader decides whether a pending owner's or admin's code is in the answer (getRekeyStatus); a phone session
    // past its step-up window reads that code only after Manage again, as completing the re-key asks (#1534).
    const viewer = resolveAdminActor(ctx);
    if (!viewer) return;
    try {
        const { pubkey } = ctx.params;
        // An automation token is never a fresh phone session, so it never reads an owner's or admin's code (#1546 review).
        const status = getRekeyStatus(pubkey, viewer, { viewerStepUpDue: !!(ctx.state as any)?.phoneStepUpDue || !!(ctx.state as any)?.viaToken });
        // Beside the code only: whether codes starting like it are being guessed at this hour (#1783 review N3).
        const underAttack = status.pendingRequest?.code ? rekeyCodeUnderAttack(status.pendingRequest.code) : null;
        ctx.body = underAttack ? { ...status, codeUnderAttack: underAttack } : status;
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: e?.message || 'Failed to fetch re-key status' };
    }
});

router.post('/api/local/admin/members/:pubkey/rekey/issue-code', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { pubkey } = ctx.params;
    const effectiveActor = resolveAdminActor(ctx);
    if (!effectiveActor) return;
    const body = (ctx as any).requestBody || (ctx as any).request?.body || {};
    // `kind: 'bring_back'` (vault rethink VR3, engine/bring-back.ts): the member's SAME key back from their community copy,
    // beside Re-key's new key. Asked the same proof as a re-key (rekeyProof): an owner for an owner or admin. The kind's
    // value before the proof, as handleEnrol checks a role's: a misspelt kind must not spend a code (#2018 NB2).
    const kind = body.kind === undefined || body.kind === null ? 'rekey' : body.kind;
    if (kind !== 'rekey' && kind !== 'bring_back') {
        ctx.status = 400;
        ctx.body = { error: "kind must be 'rekey' or 'bring_back'" };
        return;
    }
    // Spelt as issueRekeyCode spells it (member-wizards cleanOld).
    if (!(await rekeyProof(ctx, String(pubkey).trim().toLowerCase(), body.code ?? ctx.get('x-fresh-proof')))) return;

    try {
        const result = kind === 'bring_back' ? issueBringBackCode(pubkey, effectiveActor) : issueRekeyCode(pubkey, effectiveActor);
        ctx.body = {
            success: true,
            ...result,
            operator: effectiveActor,
        };
    } catch (e: any) {
        ctx.status = e?.status || (e?.message?.includes('not found') ? 404 : 400);
        ctx.body = { error: e?.message || 'Failed to issue re-enrolment code', ...(e?.code ? { code: e.code } : {}) };
    }
});

// Undo an unused code (engine/member-wizards cancelRekeyCode): who may make it may cancel it, as issue-code asks.
router.post('/api/local/admin/members/:pubkey/rekey/cancel', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { pubkey } = ctx.params;
    const effectiveActor = resolveAdminActor(ctx);
    if (!effectiveActor) return;
    if (!stepUpIfOwnerOnly(ctx, 'rekey', String(pubkey).trim().toLowerCase())) return;

    try {
        ctx.body = { success: true, ...cancelRekeyCode(pubkey, effectiveActor) };
    } catch (e: any) {
        ctx.status = e?.status || (e?.message?.includes('not found') ? 404 : 400);
        ctx.body = { error: e?.message || 'Failed to cancel the re-key code' };
    }
});

// "Not theirs" (engine/rekey-redeem.ts declineRekeyProposal): a phone that asked on the member's code is declined, and
// its poll answers `declined`. Who may make the code may decline, as issue-code asks.
router.post('/api/local/admin/members/:pubkey/rekey/proposals/:newPubkey/decline', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { pubkey, newPubkey } = ctx.params;
    const effectiveActor = resolveAdminActor(ctx);
    if (!effectiveActor) return;
    if (!stepUpIfOwnerOnly(ctx, 'rekey', String(pubkey).trim().toLowerCase())) return;

    try {
        ctx.body = { success: true, ...declineRekeyProposal(pubkey, newPubkey, effectiveActor) };
    } catch (e: any) {
        ctx.status = e?.status || 400;
        ctx.body = { error: e?.message || 'Failed to decline the phone', ...(e instanceof RekeyRedeemRefusal ? { code: e.code } : {}) };
    }
});

// Binding the member's new phone. Two explicit ways, never both in one request:
// - `{ code, match }`: the number the admin typed from the member's phone; the node binds the live, undeclined phone that
//   shows it (engine/rekey-redeem.ts bindRekeyByMatch), and three wrong numbers stop the code (#1783 review B2);
// - `{ code, newPubkey }`: the wizard's folded "Paste a key instead", for a phone that can't ask (completeRekey, which
//   refuses a phone the admins declined on this code).
router.post('/api/local/admin/members/:pubkey/rekey/complete', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { pubkey } = ctx.params;
    const body = (ctx as any).requestBody || (ctx as any).request?.body || {};
    const { code, newPubkey, match } = body;

    if (!code || typeof code !== 'string') {
        ctx.status = 400;
        ctx.body = { error: 'Re-enrolment code is required' };
        return;
    }
    const byMatch = match !== undefined && match !== null;
    if (byMatch === (newPubkey !== undefined && newPubkey !== null)) {
        ctx.status = 400;
        ctx.body = { error: 'Type the number on their phone, or paste their key: one of the two' };
        return;
    }
    if (!byMatch && typeof newPubkey !== 'string') {
        ctx.status = 400;
        ctx.body = { error: 'New public key is required' };
        return;
    }

    const effectiveActor = resolveAdminActor(ctx);
    if (!effectiveActor) return;
    if (!(await rekeyProof(ctx, String(pubkey).trim().toLowerCase(), ctx.get('x-fresh-proof')))) return;

    try {
        const result = byMatch
            ? bindRekeyByMatch(pubkey, code, match, effectiveActor)
            : completeRekey(pubkey, newPubkey, code, effectiveActor);
        ctx.body = result;
    } catch (e: any) {
        if (e instanceof RekeyRedeemRefusal) {
            ctx.status = e.status;
            const triesLeft = (e as RekeyRedeemRefusal & { triesLeft?: number }).triesLeft;
            ctx.body = { error: e.message, code: e.code, ...(triesLeft !== undefined ? { triesLeft } : {}) };
            return;
        }
        ctx.status = e?.status || (e?.message?.includes('not found') || e?.message?.includes('unrecognised') ? 404 : 400);
        ctx.body = { error: e?.message || 'Failed to complete re-keying' };
    }
});

router.get('/api/local/admin/members/:pubkey/offboard/preview', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    try {
        const { pubkey } = ctx.params;
        const actor = resolveAdminActor(ctx);
        if (!actor) return;
        const preview = getOffboardPreview(pubkey);

        // Security / Privacy: Only return active members roster to key-authenticated sessions.
        // Password-only sessions cannot execute gift_to_member, so withholding the list
        // prevents leaking the member roster.
        if (actor === 'owner:password') {
            preview.activeMembers = [];
        }

        // The member's balance, outside their consent: a line in the access log the admins and the owner read, first.
        logBalanceLook(actor, preview.member.publicKey, 'offboard_preview', lookTokenOf(ctx));
        ctx.body = preview;
    } catch (e: any) {
        const msg = e?.message || 'Failed to get offboard preview';
        ctx.status = msg.includes('not found') ? 404 : 400;
        // Where the community votes and has not voted to remove them, the refusal's code too (member-wizards removalToSettle).
        ctx.body = { error: msg, ...(e?.code ? { code: e.code } : {}) };
    }
});

router.post('/api/local/admin/members/:pubkey/offboard', async (ctx) => {
    if (!(await checkAdminAuth(ctx as any))) return;
    const { pubkey } = ctx.params;
    const body = (ctx as any).requestBody || (ctx as any).request?.body || {};
    const { resolution, giftRecipientPubkey } = body;

    if (!resolution || !['donate_to_commons', 'gift_to_member', 'write_off_commons', 'prune_zero_balance'].includes(resolution)) {
        ctx.status = 400;
        ctx.body = { error: "resolution must be 'donate_to_commons', 'gift_to_member', 'write_off_commons', or 'prune_zero_balance'" };
        return;
    }

    const effectiveActor = resolveAdminActor(ctx);
    if (!effectiveActor) return;
    if (resolution === 'gift_to_member' && effectiveActor === 'owner:password') {
        ctx.status = 403;
        ctx.body = {
            error: 'Two-person rule requires signed key-based admin authentication to gift offboarding funds to a member.',
            code: 'KEY_AUTH_REQUIRED',
        };
        return;
    }
    // Where the community votes, offboarding only settles a removal it voted for, in its grace window (removal by vote S3:
    // member-wizards removalToSettle): refused in words before an owner's fresh proof is spent on it.
    const notASettlement: any = offboardRefusalFirst(String(pubkey));
    if (notASettlement) {
        ctx.status = notASettlement.status || 400;
        ctx.body = { error: notASettlement.message, code: notASettlement.code };
        return;
    }
    // Spelt as executeOffboard spells them (member-wizards cleanPub, cleanOperator).
    if (!(await ownerRemovalProof(ctx, 'prune', String(pubkey).trim().toLowerCase(), effectiveActor.trim().toLowerCase()))) return;

    try {
        const heldRole = heldNodeRoleOf(String(pubkey).trim().toLowerCase());
        // Where the community votes, the offboarding settles a removal the community voted for: the community removed them,
        // not the admin, so it is no admin's removal to count, as Accelerate's is not.
        const counts = !decisionsOn() && removalCounts(ctx, String(pubkey).trim().toLowerCase());
        const result = executeOffboard(
            pubkey,
            { resolution: resolution as OffboardOptions['resolution'], giftRecipientPubkey },
            effectiveActor
        );
        if (counts) noteSecurityEvent({ key: 'sec.members', detail: '', perDay: OWNER_ALERT_WORDS.membersRemoved, actor: effectiveActor, actorRole: 'admin', quiet: !!heldRole });
        // The balance it settled is a look at the member's balance too: logged, or left out of the answer.
        try {
            logBalanceLook(effectiveActor, result.memberPubkey, 'offboard_settled', lookTokenOf(ctx));
            ctx.body = result;
        } catch {
            ctx.body = { ...result, balanceSettled: undefined };
        }
    } catch (e: any) {
        ctx.status = e?.statusCode || e?.status || 400;
        ctx.body = { error: e?.message || 'Failed to offboard member', code: e?.code };
    }
});

    return router;
}
