import crypto from 'node:crypto';
import { LedgerManager, COMMONS_BALANCE, setCommonsBalance, isHundredths, formatHundredths, beans, HUNDREDTHS_PER_BEAN, hundredthsAsDecimalText, halves, shareOf, getTier, offerCapForCount, offersRequiredForDepth, OFFER_BANDS, usableAllowance, PROTOCOL_CONSTANTS, isSyntheticAccount, isEscrowAccount, ESCROW_FLOOR, postTagsOf, freeTagsOf, isBeanAmount, BLOCKED_BEANS_NOTE, personAccountSql } from '@beanpool/core';
import type { TrustStats, TierInfo, GenesisInviteType, TierName, AudienceScope, PushNoticeKind, TourRecord, UnreadAnswer, BillView, ItemTakeUpIn, AddressListFields } from '@beanpool/core';
import { pushNoticeWords, PUSH_NOTICE_KINDS, DM_FROM_ADMINS_KEY, DM_LINE_DISCLOSURE_KIND, FORUM_PUSH_PREF, NEW_EVENT_PUSH_PREF, isLang, standingLines, type Lang } from '@beanpool/core';
import { notifyReachCount, type NotifyReach, type NotifyReachRow } from '@beanpool/core';
import { wordsIn } from './member-words.js';
export type { EscrowRefundShortfall };
import * as engine from '@beanpool/engine';
import type { WashAnalysis, AllowancePart } from '@beanpool/engine';
export type { WashAnalysis };
import { getThresholds, getLocalConfig } from './config/local-config.js';
import { assertLedgerWritable, assertPlainTablesWritable, standbyWritesNothing, onNodeRoleChange } from './config/node-role.js';
import { expoPushHeaders } from './config/expo-access-token.js';
import { sanitizeMessage } from './sanitize-message.js';
import {
    getNodeProfile, getNodeFeatures, getProfileSwitches, nearbyListingsLimits, mirrorNodeProfileAtBoot, isMainServerBootRefusal, assertBeansOn, forgetLedgerHistory, BEANS_OFF_MESSAGE, PROFILE_NO_BEANS,
    profileLimits, BeansOffError, BEANS_OFF_PRICE_MESSAGE, type NodeProfile, type NodeFeatures,
} from './config/node-profile.js';
import { installCommunitySettingsAtBoot } from './config/community-settings.js';
import { upgradeLegacyShapeAtBoot } from './config/community-shape-upgrade.js';
import { placeAs, placeShownTo } from './config/community-place.js';
import { getDoor, mayInviteHere, type Door } from './config/door.js';
import { installAvatarKeysAtBoot, noteFaceUrlShapeNow } from './engine/avatar-keys.js';
import { closeCopyDoors, readOfCopy, setCopyQuestions as setCopyQuestionsEngine, type CopyColumns } from './engine/event-copy.js';
import { confirmCopies as confirmCopiesEngine, sweepCopyLeases as sweepCopyLeasesEngine } from './engine/copy-lease.js';
import { installPhotoKeysAtBoot, notePhotoUrlShapeNow } from './engine/photo-keys.js';
import { dropOpenVoteWordsOf, pollWordsGoWithThePoll, POLL_ANSWER_REPORT_SUBJECT } from './engine/poll-other.js';
import { installPollVoteOriginsAtBoot } from './engine/probation.js';
import { loadMemberAreas, memberAreaFor, refreshMemberAreas } from './engine/member-area.js';
import { WsClients } from './ws-area-index.js';
import { installRecoverySealAtBoot, clearCopiesDroppedBeforeSeal } from './services/recovery-seal-key.js';
import { noteUnfindableSignInCopiesAtBoot } from './engine/recovery-find.js';
import { installPushTokenSealAtBoot, lockPushToken, pushTokenOpener, pushTokenId, retiredPushTokenIds, type PushTokenOpener } from './services/push-token-seal.js';
import { installOpenJoinKeyAtBoot } from './services/open-join-key.js';
import { reportKind } from './services/report-kind.js';
import { getVersion } from './version.js';
import { getAppStoreVersions, getUnnamedAppFloor, getMinAppVersionFrom, getAppFloors, type AppStoreVersions, type AppPlatform, type PlatformFloor } from './app-store-versions.js';
import { db, initSchema, runMainServerSchemaPasses, writeTombstone, deletePlainRows, setBalanceMutationHook, setDemurrageSettleHook, setMoneyGuardHook, setNodeAdminCheckHook, setProjectCancelLedgerHook, noteKeeperLeftProject, afterTransactionCommit, whenPostCommitBatchOver, isOperatorSwitchedOff, OPERATOR_SWITCHED_OFF_CREATE_ERROR, INACTIVE_MEMBER_CREATE_ERROR, raiseCreatorOperatorSwitch, isAcceptableGoal, GOAL_AMOUNT_ERROR } from './db/db.js';
import { registerBridgeDecayExemptions, ensureBridgeAccount } from './federation-bridge.js';
import { peerFromBridgeAccountId, audienceOf, replaceLoneSurrogates } from '@beanpool/core';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getPrivateKey } from './p2p.js';
import { publicKeyToProtobuf, publicKeyFromProtobuf } from '@libp2p/crypto/keys';
import { ledger } from './engine/ledger.js';
import { AMOUNT_C_REQUIRED, AMOUNT_C_REQUIRED_TEXT } from './money-body.js';
import { pruneFunnel } from './engine/funnel.js';
import { pruneWebVisits } from './engine/web-visits.js';
import { startPruningUnusedInvites } from './engine/writer-bounds.js';
import { grantMissingRoleBudgets, voucherBudgetSetting, vouchingOnDeparture, profileVoucherButton, tellVoucherNotice, type ProfileVoucherButton } from './engine/vouchers.js';
import type { OfferOpened } from './engine/credit-unlock-tell.js';
import { startSweepingRecoveryCollections } from './engine/recovery-release.js';
import { writeAddressHash, releaseOpenJoin } from './engine/open-join.js';
import { noteRemovedNewcomer } from './engine/door-signal.js';
import { admitByAddress } from './db/writes-by-address.js';
import { pruneAgedOut } from './engine/plain-tables.js';
import { pruneOldLooks } from './engine/credit-looks.js';
import { assertCanSpend } from './engine/credit-unlock.js';
import { noteFreeTagsSeen } from './engine/free-tags.js';
import { avatarValueRefusal, photoValueRefusal, photoRefusalError, AVATAR_FORMAT_ERROR, getAvatarService } from './engine/avatar.js';
import { assertMayStorePhotoBytes, incomingPhotoBytes, recordStoredPhotoBytes } from './engine/photo-upload-budget.js';
import { stripImageValue } from './storage/image-metadata.js';
import { pruneOldActivity, renameMemberInActivity } from './db/activity-feed-db.js';
import { scrubChannelRows, clearUnprovenOauthBadges } from './engine/creator-channels.js';
import { getUnhandledRejectionSummary } from './process-handlers.js';
import { scrubPulseItems } from './engine/pulse-resolver.js';
import { adminActorName } from './engine/admin-actor-name.js';
import { closeOpenReportsOnPost, ensureChildSafetyFn, notifyPostTakedown, notifyPostsCleared, notifyReportDismissed, normaliseRemovalReason, REMOVAL_REASON_LABELS, tell as tellMembers } from './engine/moderation-notices.js';
import { dropPlaceWatches } from './engine/place-watches.js';
import { afterClosingCircle, afterLeavingCircle, CIRCLE_CLOSED_BY } from './engine/place-circles.js';
import { closeGroupGuests, takeDownLinesOf } from './engine/group-guests.js';
import { scrubKnocksOf } from './engine/knocks.js';
import { dropKeptNoticesOf, tidyKeptNotices, markKeptNoticesSeen } from './engine/kept-notices.js';
import { dropKnowledgeOf } from './engine/knowledge-drafts.js';
import { dropForumOf, removeForumPostAsModerator } from './engine/forum.js';
import { tidyEndedPins } from './engine/pins.js';
import { tellOwnersOfBlocks } from './engine/blocked-by-count.js';
import {
    newPushNotice, keepPushNotices, tidyPushNotices, dropPushNoticesOf, neutralisePushNoticesNaming, markPushNoticesSeen, markPushNoticesSeenWhere, markAllPushNoticesSeen,
    keptNoticeIdsOf, type PushNoticeRow,
} from './engine/push-notices.js';
import { sendWebPushes, webPushDelivery, webPushTargetOpener, type WebPushSend } from './engine/web-push-subscriptions.js';
import type { PushDetailsFor } from './engine/kept-notices.js';
import { dropBlocksOf, blockersOf, blockersOfKept, hasBlocked } from './engine/member-blocks.js';
import { linesPushedAbout } from './engine/chat-mutes.js';
import { dropToolStateOf } from './engine/tool-state.js';
import { dropShopOf, openShop } from './engine/shops.js';
import { dropWithheldOf } from './engine/withheld-lines.js';
import { setRequestBroadcast, heldFromUnread, countRequestsWaitingFor, expireOldRequests, dropRequestsOf } from './engine/dm-requests.js';
import { evaluateRequestReports, liftRequestLimit, requestReceived, dropRequestLimitsOf } from './engine/request-limits.js';
import { repaymentOf, assertPayableDebt, countDebtPayment, PAID_TO_COMMONS_MEMO } from './engine/names-debts.js';
import { moneyRequestOf, priorAnswer, recordAnswer } from './engine/money-requests.js';
import { dropNamesListHoldOf, mayReadNamesList } from './engine/names-list.js';
import { dropContactCopyOf, contactCopySeqOf } from './engine/contact-copies.js';
import { keepsContactCopies } from './config/contact-copies.js';
import { enterpriseOnRow, ENTERPRISE_COLUMNS, ENTERPRISE_JOIN, type LedgerEnterprise } from './engine/ledger-enterprise.js';
import { withholdsNote, keepWithheldNote, noteAsReadBy, dropWithheldNotesOf, WITHHELD_NOTE_COLUMN, WITHHELD_NOTE_JOIN } from './engine/withheld-notes.js';
import { scrubPostsOf } from './engine/post-scrub.js';
import { blankMessagesOf } from './engine/message-tombstone.js';
import { truncateWalAfterDelete } from './db/wal-truncate.js';
import { scrubMemberFromLogs, logger } from './logger.js';
import { deleteAllShares, applyRecordedRecoveryTombstones } from './engine/recovery-shares.js';
import { deleteCommunityCopy } from './engine/community-copy.js';
import { removeGithubSignInsAtBoot } from './engine/github-sign-in-removal.js';
import { returnStrandedPledges, isClosedAccount } from './engine/stranded-pledges.js';
import { returnUnfundedPledges, noticeEndDateMoved, closedPledgeToCommons } from './engine/unfunded-pledges.js';
import {
    tickStandingDeals, endStandingDealsOf, standingDealBlockingHoliday, stopStandingDeal as stopStandingDealEngine,
    extendStandingDeal as extendStandingDealEngine, hasShortStandingDeal, payShortStandingDealsOf, type StandingStart, type StandingHooks,
    lowerStandingPeriod as lowerStandingPeriodEngine, answerStandingAsk as answerStandingAskEngine, withdrawStandingAsk as withdrawStandingAskEngine,
    type StandingLowerBody,
} from './engine/standing-deals.js';
import {
    sendBill as sendBillEngine, payBill as payBillEngine, declineBill as declineBillEngine, withdrawBill as withdrawBillEngine,
    listBills as listBillsEngine, billReported as billReportedEngine, expireBills, endBillsOf, billReportReason, billsReportedIn,
    inviteBillsOf, type BillRow, type BillSend, type PaidBill,
} from './engine/bills.js';
import {
    evaluateAutoHide, recheckHiddenPost, restoreHiddenPost as restoreHiddenPostEngine, recordModeratorRemoval,
    evaluateAutoMute, liftMute as liftMuteEngine, onHold,
} from './engine/auto-moderation.js';
import { hideBurstPosts, undoBurstHide, forgetBurstActionsOf, type BurstActorRole, type BurstActionSummary, type UndoOutcome } from './engine/burst-cleanup.js';
import {
    closeOpenReportsOnForumPost, evaluateForumAutoHide, forumPostWriter, forumRemovalOf, recheckHiddenForumPost, reportedForumPost,
    restoreHiddenForumPost as restoreHiddenForumPostEngine, tellForumRemoval, tellForumReportDismissed, type ForumRemoval, type ReportedForumPost,
} from './engine/forum-moderation.js';
import {
    forgetTakedownsOf, hasOpenChildSafetyReport, hasPendingDeal, markTakedownFinal, putBackTakedowns as putBackTakedownsEngine, setTakedownRemoval, takeDownPosts as takeDownPostsEngine,
    type PutBackResult, type PutBackScope, type TakeDownInput, type TakeDownResult,
} from './engine/agent-takedowns.js';
import {
    putBackForumTakedowns, setForumTakedownRemoval, takeDownForumPost as takeDownForumPostEngine, type ForumTakeDownInput, type ForumTakeDownResult,
} from './engine/forum-takedowns.js';
import { seedPulseCurated, getBeanPoolPubkey } from './engine/pulse-seed.js';
import {
    nodeRoleOf,
    heldNodeRoleOf,
    isNodeOwner,
    isNodeAdmin,
    getFirstNodeAdminPubkey,
    listNodeRoles,
    grantNodeRole,
    revokeNodeRole,
    getNodeRoleSessionEpoch,
    bumpNodeRoleSessionEpoch,
    setNodeRoleBreakGlassHash,
    getNodeRoleBreakGlassHash,
    NODE_ROLE_ACTS,
    dropNodeRoleRow,
    noteListedRoleStatus,
    isOwnerWaitingOnRekey,
    heldPrivilegedRole,
    type MemberNodeRole,
    type NodeRoleRecord,
    type RoleChangeBy,
} from './engine/node-roles.js';
import { KEY_HELD_FOR_REKEY } from './engine/owner-sql.js';
export {
    nodeRoleOf,
    heldNodeRoleOf,
    isNodeOwner,
    isNodeAdmin,
    getFirstNodeAdminPubkey,
    listNodeRoles,
    grantNodeRole,
    revokeNodeRole,
    getNodeRoleSessionEpoch,
    bumpNodeRoleSessionEpoch,
    setNodeRoleBreakGlassHash,
    getNodeRoleBreakGlassHash,
    heldPrivilegedRole,
    type MemberNodeRole,
    type NodeRoleRecord,
};
import {
    createDecision,
    getDecision,
    publicDecision,
    decisionForReader,
    decisionForAdmin,
    getAllDecisions,
    getOpenDecisions,
    castDecisionVote,
    getDecisionVotes,
    tallyDecision,
    executeDecision,
    tickDecisions,
    adminHaltDecision,
    adminAccelerateDecision,
    getActiveMembersCount30d,
    getQuorumRequired,
    checkCanProposeDecision,
    checkProposalStanding,
    checkVoterEligibility,
    getDecisionVoiceCredits,
    getOwnDecisionVotes,
    getVoiceCredits,
    hasCompletedTrade,
    getDecisionElectorate,
    adminEmergencySuspend,
    adminLiftSuspension,
    isAdminActor,
    pauseMember,
    announcePause,
    mayBePaused,
    suspendReasonProblem,
    pauseChainRefusal,
    repauseNeedsOwner,
    PauseRefusedError,
    type PauseRefusal,
    eraseRepliesOf,
    announceDecisionUpdated,
    ENTERPRISE_NOT_PAUSED,
    type Decision,
    type DecisionVote,
    type DecisionTally,
    type DecisionTouch,
    type DecisionEffect,
    type DecisionFranchise,
    type DecisionStatus,
    type CreateDecisionOptions,
} from './decisions-engine.js';
export {
    createDecision,
    getDecision,
    publicDecision,
    decisionForReader,
    decisionForAdmin,
    getAllDecisions,
    getOpenDecisions,
    castDecisionVote,
    getDecisionVotes,
    tallyDecision,
    executeDecision,
    tickDecisions,
    adminHaltDecision,
    adminAccelerateDecision,
    getActiveMembersCount30d,
    getQuorumRequired,
    checkCanProposeDecision,
    checkProposalStanding,
    checkVoterEligibility,
    getDecisionVoiceCredits,
    getOwnDecisionVotes,
    getVoiceCredits,
    hasCompletedTrade,
    getDecisionElectorate,
    adminEmergencySuspend,
    adminLiftSuspension,
    isAdminActor,
    type Decision,
    type DecisionVote,
    type DecisionTally,
    type DecisionTouch,
    type DecisionEffect,
    type DecisionFranchise,
    type DecisionStatus,
    type CreateDecisionOptions,
};
import {
    persistCommonsBalance as persistCommonsBalanceEngine,
    CommonsPotUnknownError,
    runWashSybilMetricsAudit as runWashSybilMetricsEngine,
    runWashSybilMetricsAuditInSlices,
    getReplicaConsistency as getReplicaConsistencyEngine,
    exportLedgerAudit as exportLedgerAuditEngine,
    exportLedgerFor as exportLedgerForEngine,
    persistDecayEvents as persistDecayEventsEngine,
    persistDecayAndCommons as persistDecayAndCommonsEngine,
    runLedgerAudit as runLedgerAuditEngine,
    promotionSanityCheck as promotionSanityCheckEngine,
    type ReplicaConsistency
} from './engine/audit.js';
import {
    recordActivity,
    seedGenesisMember,
    registerMember as registerMemberEngine,
    registerVisitor,
    writeVisitorRow,
    updateProfile as updateProfileEngine,
    isCallsignAvailable,
    setMemberActivityHook,
    NOT_A_MEMBER_ERROR,
    NOT_A_MEMBER_CODE,
    assertNodeMember,
} from './engine/members.js';
import { isMemberKeySpelling, badKeyError, reportMisspeltMemberKeys } from './engine/member-key.js';
import { ticketBinding } from './engine/member-signature.js';
import {
    generateInvite,
    adminGenerateInvite,
    redeemInvite as redeemInviteEngine,
    redeemOfflineTicket as redeemOfflineTicketEngine,
    previewAdmitsInvite,
} from './engine/invites.js';
import { isPrivatePreview, PRIVATE_PREVIEW, PRIVATE_PREVIEW_MESSAGE } from './config/private-preview.js';
import { avatarUrlOf, GROUP_KIND_CIRCLE, PLACE_CIRCLE_WORDS, word, wordsFor } from '@beanpool/core';
import {
    getMember as getMemberEngine,
    getMembers as getMembersEngine,
    getAllMembers as getAllMembersEngine,
    getMemberDirectoryRows as getMemberDirectoryRowsEngine,
    getMemberDirectoryRowsByKeys as getMemberDirectoryRowsByKeysEngine,
    searchMemberDirectoryRows as searchMemberDirectoryRowsEngine,
    checkInvite as checkInviteEngine,
    verifyOfflineTicket as verifyOfflineTicketEngine,
    getInvitesByMember as getInvitesByMemberEngine,
    getInviteTree as getInviteTreeEngine,
    getProfile as getProfileEngine,
    getAllProfiles as getAllProfilesEngine,
    contactVisibleTo,
    contactViewer as contactViewerEngine,
    isNodeMember as isNodeMemberEngine,
    readsAsMember as readsAsMemberEngine,
    passesReadGate as passesReadGateEngine,
    isVisitorKey as isVisitorKeyEngine,
    isLiveVisitor as isLiveVisitorEngine,
    mayBringSomeoneIn as mayBringSomeoneInEngine,
    alreadyJoined as alreadyJoinedEngine,
    isInvalidatedKey as isInvalidatedKeyEngine,
    publicMemberCard,
    type ContactViewer,
    rowToMember,
    setMemberPhoto,
    rowToProfile,
    type Member,
    type DirectoryRow,
    type InviteCode,
    type MyInvite,
    type MemberProfile,
    type InviteCheckResult,
    type InviteTreeNode,
    getRatings as getRatingsEngine,
    getRatingsGiven as getRatingsGivenEngine,
    getAverageRating as getAverageRatingEngine,
    getFriends as getFriendsEngine,
    type Rating,
    type FriendEntry,
    getPosts as getPostsEngine,
    getPostsForPhotoHeal as getPostsForPhotoHealEngine,
    type PhotoHealRead,
    withoutPollVoters,
    withoutTradeParty,
    isTradeParty,
    getActivePostCount as getActivePostCountEngine,
    sharedOffer as sharedOfferEngine,
    offerRemovedByAPerson as offerRemovedByAPersonEngine,
    hasLiveOffer as hasLiveOfferEngine,
    liveOfferCount as liveOfferCountEngine,
    COVENANT_REQUIRED_ERROR,
    type MarketplacePost,
    type PostFilter,
    getMarketplaceTransaction as getMarketplaceTransactionEngine,
    getMarketplaceTransactions as getMarketplaceTransactionsEngine,
    type MarketplaceTransaction,
    SystemMessageType,
    type SystemMessageTypeVal,
    type TypedMessagePayload,
    type Message,
    type Conversation,
    getConversationsByMember as getConversationsByMemberEngine,
    getConversationMessages as getConversationMessagesEngine,
    getConversation as getConversationEngine,
    getUnreadCounts as getUnreadCountsEngine,
    getStateHash as getStateHashEngine,
    exportSyncState as exportSyncStateEngine,
    type PostPhoto,
    type Project,
    type SyncAccount,
    type SyncFriend,
    type SyncConversationParticipant,
    type SyncConversation,
    type SyncAbuseReport,
    type SyncRecoveryRequest,
    type SyncRecoveryApproval,
    type SyncMarketplaceTransaction,
    type SyncPollVote,
    type SyncPayload,
    createGroup as createGroupEngine,
    addCircleMember as addCircleMemberEngine,
    getGroup as getGroupEngine,
    listGroups as listGroupsEngine,
    getGroupMembers as getGroupMembersEngine,
    getGroupMember as getGroupMemberEngine,
    isGroupConvenor as isGroupConvenorEngine,
    isActingGroupConvenor as isActingGroupConvenorEngine,
    isGroupMember as isGroupMemberEngine,
    getGroupLead as getGroupLeadEngine,
    reconcileGroupLead as reconcileGroupLeadEngine,
    membershipWriteAt as groupMembershipWriteAt,
    isGroupLead as isGroupLeadEngine,
    handOverGroupLead as handOverGroupLeadEngine,
    getMemberGroupIds as getMemberGroupIdsEngine,
    joinGroup as joinGroupEngine,
    setMemberRole as setMemberRoleEngine,
    removeGroupMember as removeGroupMemberEngine,
    withdrawGroupInvitation as withdrawGroupInvitationEngine,
    updateGroupPolicy as updateGroupPolicyEngine,
    updateGroup as updateGroupEngine,
    approveGroupMember as approveGroupMemberEngine,
    inviteGroupMember as inviteGroupMemberEngine,
    deleteGroupPost as deleteGroupPostEngine,
    groupAsListed,
    type Group,
    type GroupMember,
    type GroupRole,
    type JoinPolicy,
    type GroupCategory,
    type GroupMemberStatus,
    type CreateGroupParams,
    type UpdateGroupParams,
    type ListGroupsFilter,
    exactPlaceReaders,
    neighbourhoodOf,
    placeForOthers, unauthorized,
    likeContains,
} from '@beanpool/engine';
import {
    addRating,
    addFriend,
    removeFriend
} from './engine/social.js';
import {
    createPost as createPostEngine,
    removePost as removePostEngine,
    cancelClosedGroupPosts,
    announceClosedGroupPosts,
    updatePost as updatePostEngine,
    pausePost as pausePostEngine,
    resumePost as resumePostEngine,
    closePoll as closePollEngine,
    closeExpiredPolls,
    votePoll as votePollEngine,
    rsvpEvent as rsvpEventEngine,
    letInEvent as letInEventEngine,
    adminDeletePost as adminDeletePostEngine,
    assertPostWagesWritable,
    archiveStaleListings as archiveStaleListingsEngine,
    archiveEndedPosts as archiveEndedPostsEngine,
    type EscrowRefundShortfall,
    type EventTimeOut
} from './engine/posts.js';
import { assertPostFields, type PostFieldsIn, type PostTextStored } from './engine/post-fields.js';
import { postSearchKeywords, postSearchKeywordsWithSynonyms } from './engine/search-keywords.js';
import {
    requestPost as requestPostEngine,
    approvePostRequest as approvePostRequestEngine,
    rejectPostRequest as rejectPostRequestEngine,
    cancelPostRequest as cancelPostRequestEngine,
    acceptPost as acceptPostEngine,
    completePostTransaction as completePostTransactionEngine,
    cancelPostTransaction as cancelPostTransactionEngine,
    resolveEscrowDispute as resolveEscrowDisputeEngine,
    type EscrowDisputeAction
} from './engine/escrow.js';
import {
    createConversation as createConversationEngine,
    sendMessage as sendMessageEngine,
    toggleMessageReaction as toggleMessageReactionEngine,
    editMessage as editMessageEngine,
    deleteOwnMessage as deleteOwnMessageEngine,
    MESSAGE_EDIT_WINDOW_MS,
    injectSystemMessage as injectSystemMessageEngine,
    markConversationRead as markConversationReadEngine,
    ensureTransactionConversation as ensureTransactionConversationEngine,
    migrateConsolidateConversations as migrateConsolidateConversationsEngine,
    repairConsolidatedMessagesMetadata as repairConsolidatedMessagesMetadataEngine,
    removeOldChatGroups
} from './engine/messaging.js';
import {
    ensureGroupThread,
    backfillGroupThreads,
    wipeReadableGroupLines,
    type GroupLineIn,
    syncGroupThreadMembership,
    postGroupSystemLine,
    callsignOf,
    groupLineAuthorName,
    getGroupThread as getGroupThreadEngine,
    postGroupThreadMessage as postGroupThreadMessageEngine,
    removeGroupThreadMessage as removeGroupThreadMessageEngine,
    GroupSystemType,
    type GroupThreadView,
} from './engine/group-thread.js';
export { GROUP_THREAD_NOTICE, GROUP_THREAD_MESSAGE_MAX, GroupSystemType, canReadGroupThread } from './engine/group-thread.js';
import { withMembershipEpoch, markGroupEpochsStaleFor, markGroupEpochStale, groupKeyRoster, setMembershipFromEpoch } from './engine/group-keys.js';
// For a re-key's roster changes (engine/member-wizards.ts), which can't import group-keys itself without a cycle.
export { markGroupEpochsStaleFor };
import { clearInviteDecline, recordInviteDecline } from './engine/group-invitations.js';
import {
    proposeGroupConvenor as proposeGroupConvenorEngine,
    voteGroupConvenor as voteGroupConvenorEngine,
    getGroupSuccession as getGroupSuccessionEngine,
    tickGroupSuccession as tickGroupSuccessionEngine,
    cancelGroupSuccessionIfConvenorActive,
} from './engine/group-succession.js';
export { GROUP_CONVENOR_SILENCE_MS, GROUP_SUCCESSION_WINDOW_MS } from './engine/group-succession.js';
import { listYourChats as listYourChatsEngine } from './engine/your-groups.js';
import {
    ensureEnterpriseThread as ensureEnterpriseThreadEngine,
    getEnterpriseThreadMessages as getEnterpriseThreadMessagesEngine,
    postEnterpriseThreadMessage as postEnterpriseThreadMessageEngine,
    removeEnterpriseThreadMessage as removeEnterpriseThreadMessageEngine,
    isKeeperOfEnterprise as isKeeperOfEnterpriseEngine,
    type EnterpriseThreadMessage
} from './engine/enterprise-thread.js';
export { isEnterpriseThreadHidden, isEnterpriseThreadReadOnly } from './engine/enterprise-thread.js';
import {
    getEventThread as getEventThreadEngine,
    postEventThreadMessage as postEventThreadMessageEngine,
    removeEventThreadMessage as removeEventThreadMessageEngine,
    chatListedFor,
    type EventThreadMessage,
    type EventThreadView
} from './engine/event-thread.js';
export {
    ensureEventThread, syncEventThreadMembership, canReadEventThread, loadEventForThread,
    eventThreadReadOnlyReason, isEventThreadExpired, EVENT_THREAD_NOTICE, EVENT_THREAD_MESSAGE_MAX
} from './engine/event-thread.js';
import {
    parseReminderOffsets, getMemberDefaultReminderOffsets, setMemberDefaultReminderOffsets,
    tickEventReminders, BAD_OFFSETS_MESSAGE,
    setEventReminderOffsets as setEventReminderOffsetsEngine,
    listMyEvents as listMyEventsEngine,
} from './engine/event-reminders.js';
export {
    parseReminderOffsets, getMemberDefaultReminderOffsets, EVENT_REMINDER_OFFSETS,
    DEFAULT_EVENT_REMINDER_OFFSETS, EVENT_REMINDER_PREF_KEY, EVENT_REMINDER_GRACE_MS,
    BAD_OFFSETS_MESSAGE, NO_RSVP_MESSAGE, readStoredOffsets,
    dueEventReminders, runEventReminderSweep, reminderPushTitle, reminderPushBody,
    type MyEvent,
} from './engine/event-reminders.js';
import { rollDueSeries, pruneStaleRsvps, setSeriesDateSkipped } from './engine/event-series-roll.js';
import { HOME_PREFERENCE_KEYS, HOME_MEMBERS_ONLY_MESSAGE, homePreferenceWrites, ownHomePreferences, type HomeLayout } from './engine/home-preferences.js';
import { ASKED_PUSH_PREF, noticeNeedAsked } from './engine/asked-push.js';
import { noticeNewEvent } from './engine/event-new-push.js';
export {
    HOME_PREFERENCE_KEYS, HOME_CARD_IDS, INTEREST_IDS, getHomeLayout, getInterests, ownHomePreferences, homePreferencesNamed,
    type HomeLayout, type HomeCardId,
} from './engine/home-preferences.js';

/** "Your events" and the per-event reminder write, wired to this node's db. */
export const listMyEvents = (memberPubkey: string, nowMs?: number) => listMyEventsEngine(memberPubkey, nowMs);
export const setEventReminderOffsets = (postId: string, memberPubkey: string, offsets: number[] | null) =>
    setEventReminderOffsetsEngine(postId, memberPubkey, offsets);
import {
    getNodeRole,
    setNodeRole,
    type NodeRole,
    getSyncCursor,
    setSyncCursor,
    recordSyncAttempt,
    getCurrentImportOrigin,
    signSyncPayload as signSyncPayloadEngine,
    signSyncBody as signSyncBodyEngine,
    exportSyncState as exportSyncStateWrapper,
    importRemoteState as importRemoteStateEngine,
    verifySyncPayload,
    mergeCopyPages,
    isCopyPage,
    writeSyncAuditLog,
    type CopyPart,
    type ImportOptions,
    type ImportResult,
    type SyncAuditEntry,
} from './engine/sync.js';




/**
 * Run a SELECT whose only large dynamic input is a single `IN (...)` array, splitting that
 * array into sub-batches so we never exceed SQLite's host-parameter cap (32766). Without this,
 * an array grown by user activity (posts, conversations, wards) could blow the cap and throw,
 * failing the request. `buildSql(placeholders)` returns the SQL for one batch; `prefixParams`
 * are bound (in order) before the array values and are identical across batches.
 */
function selectInChunks<T = any>(
    values: readonly any[],
    buildSql: (placeholders: string) => string,
    prefixParams: readonly any[] = [],
): T[] {
    const CHUNK_SIZE = 900;
    const out: T[] = [];
    for (let i = 0; i < values.length; i += CHUNK_SIZE) {
        const chunk = values.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        out.push(...(db.prepare(buildSql(placeholders)).all(...prefixParams, ...chunk) as T[]));
    }
    return out;
}

/**
 * Generate hidden search keywords by expanding post content through the synonym map, and its tags' words.
 * e.g. title "Fresh Lemons" → keywords "fruit citrus produce food tree" (engine/search-keywords.ts)
 */
export function generateSearchKeywords(title: string, description: string, category: string, tags: readonly string[] = [], freeTags: readonly string[] = []): string {
    return postSearchKeywordsWithSynonyms(title, description, category, tags, freeTags);
}

// ===================== TYPES =====================

export type { Member, InviteCode };

export type { MarketplacePost };

export type { MarketplaceTransaction };

export interface Transaction {
    id: string;
    from: string;
    to: string;
    /** Whole hundredths of a Bean (@beanpool/core hundredths.ts): left the payer; amount_c - fee_c reached the payee. */
    amount_c: number;
    /** The Commons fee taken from it, whole hundredths, truncated once by the ledger (feeOf). */
    fee_c?: number;
    memo: string;
    timestamp: string;
    /** On one account's history (getTransactions): the enterprise on the row's other side, null when it is not one. */
    enterprise?: LedgerEnterprise | null;
    // SRV-20: cryptographic authorship, carried over sync so importing nodes can
    // re-verify who authored the transaction. Absent on legacy/unsigned rows.
    authSigner?: string | null;
    authSignature?: string | null;
    authPayload?: string | null;
}

export type { MemberProfile };

type SystemMessageMetadata = TypedMessagePayload;
export { SystemMessageType };
export type { Conversation, Message, SystemMessageMetadata };

export type { Rating };

export interface AbuseReport {
    id: string;
    reporterPubkey: string;
    targetPubkey: string;
    targetPostId?: string;
    targetPulseItemId?: string;
    reason: string;
    createdAt: string;
    status?: string;
    reporterCallsign?: string;
    targetCallsign?: string;
    postTitle?: string | null;
    /**
     * A child-safety report, read from its reason as the alerts read it (services/report-kind.ts reportKind): the Reports
     * queue marks it and lists it first. A flag only: the reason itself is shown as before.
     */
    childSafety?: boolean;
    /** The same status in the moderation list's words: 'open' (pending), 'dismissed' (reviewed), 'actioned'. */
    outcome?: 'open' | 'dismissed' | 'actioned';
    /** The reported post's id, its author's callsign, and whether it is gone (null when no post is reported). */
    postId?: string | null;
    postAuthorCallsign?: string | null;
    /**
     * The reported post's author's key: who a report on a post is about, read from the post, never from the reporter
     * (a report filed before POST /api/reports set its target from the post may name someone else in targetPubkey).
     */
    postAuthorPubkey?: string | null;
    postDescription?: string | null;
    postRemoved?: boolean | null;
    /** The reported post is hidden by reports, waiting for a moderator (global profile, G3). */
    postHiddenByReports?: boolean | null;
    /**
     * The reported post is a takedown on hold (engine/auto-moderation.ts onHold): hidden, and going for good unless an owner or admin
     * puts it back. Dismissing a report doesn't keep it, so no screen may say so. A flag only, beside the report. Null when no post is reported.
     */
    postOnHold?: boolean | null;
    /** The reported post was made by an owner's AI assistant (posts.created_via, agent/owner-posts.ts); null when no post is reported. */
    postMadeByAssistant?: boolean | null;
    /** Present when the report targets a Pulse item. `removed` is true once it is tombstoned (url/title are then NULL). */
    pulseItem?: { title: string | null; platform: string; url: string | null; removed: boolean } | null;
    /** The chat message a report names (engine/group-chat-report.ts, engine/dm-line-report.ts), or absent. */
    targetMessageId?: string;
    /**
     * That message's chat and whether it is a photo line, never its words: the moderators' view opens it on its own
     * (GET /api/local/admin/reports/:id/message). `removed` once it was deleted or removed, or is not on this server.
     */
    groupMessage?: { groupId: string | null; groupName: string | null; photo: boolean; voice: boolean; removed: boolean } | null;
    /** The same for a direct message's line, which names no chat: the moderators' view opens it on its own too. */
    directMessage?: { photo: boolean; voice: boolean; removed: boolean } | null;
    /** A report of one forum post (engine/forum-moderation.ts, slice F2): its id. */
    targetForumPostId?: string;
    /**
     * The forum post it names, for Settings' list: its topic's title, its words (the first 500), its writer, whether it is
     * hidden while the moderators look or already removed. Null when the report names no forum post.
     */
    forumPost?: ReportedForumPost | null;
    /**
     * A report of a line from another community (messages across communities X5, engine/relay-complaint.ts): the sender's
     * community, `host[:port]`. The moderators open the line as a direct message's (directMessage), with whether that
     * community has the complaint. Null for every other report.
     */
    targetHome?: string | null;
    /**
     * A complaint from another community's server about a member here: which community. Its reporter is that community
     * (reporterPubkey `community:<home>`), never a person; its words are opened with the message, as a line's are.
     */
    fromAnotherCommunity?: { from: string } | null;
}

export type { FriendEntry };

export interface RecoveryRequest {
    id: string;
    oldPubkey: string;
    newPubkey: string;
    status: 'pending' | 'approved' | 'cancelled' | 'expired' | 'executed';
    quorumRequired: number;
    createdAt: string;
    cooldownUntil?: string;
    executedAt?: string;
    expiresAt: string;
}

export interface RecoveryApproval {
    requestId: string;
    guardianPubkey: string;
    decision: 'approve' | 'reject';
    createdAt: string;
}

export interface CommunityProject {
    id: string;
    title: string;
    description: string;
    proposerPubkey: string;
    proposerCallsign: string;
    /** Whole hundredths of a Bean. */
    requestedAmount_c: number;
    status: 'proposed' | 'active' | 'funded' | 'rejected' | 'completed';
    createdAt: string;
    fundedAt?: string;
}

export interface NodeConfig {
    serviceRadius?: { lat: number; lng: number; radiusKm: number };
    /**
     * The town or area the community serves, in its owner's words ("Castlemaine and around"): the line a stranger's card
     * shows for the area (routes/community-card.ts), never a point. Shown only while "Share Location & Radius"
     * (`publishLocation`) is on, as the place is. Null or unset: the card names no area.
     */
    areaName?: string | null;
    publishLocation?: boolean;
    publishMembers?: boolean;
    /**
     * Whether the directory is sent the community's contact email, and its phone. Off unless an owner turned each on: only
     * a stored `true` under these keys publishes. They replace `publishContacts`, one switch for both that read unset as
     * "publish" and was written back as true by every save, so a stored true there was no choice anyone made; it is
     * dropped on read, and nothing of it publishes a contact.
     */
    publishContactEmail?: boolean;
    publishContactPhone?: boolean;
    publishHealth?: boolean;
    /**
     * Whether the community's name, and Ask to join, appear beside a member's listing shown on the global community
     * (DESIGN-list-on-global-fable.md §2, G5): the push's `listingsFromHere`. On unless an owner turned it off: only a stored
     * `false` is off. A member can show a listing there either way.
     */
    publishListingsFromHere?: boolean;
    directoryPushIntervalHours?: number;
    lastDirectoryPush?: string;
    /**
     * The community's address: the BeanPool registrar's record of its name (`tunnel` or `direct`, with the tunnel's token),
     * or, while it holds no such name, an own address given with `beanpool claim --ip/--address` or in Settings: this
     * server's public IP (`ip`) or the owner's own domain (`own`), `{ mode, hostname, status: 'live', since }`, which the
     * registrar never hears of (isOwnPublicAddress; services/public-address-agent.ts storeOwnAddress).
     */
    publicAddress?: {
        name?: string;
        mode?: 'tunnel' | 'direct' | 'ip' | 'own';
        hostname?: string;
        status?: string;
        tunnelToken?: string;
        since?: string;
    } | null;
    /**
     * Addresses an owner or admin confirmed in Settings as this community's own (engine/own-addresses.ts, source 3): a
     * custom domain or a proxy name the node can't learn from its config. Beside `publicAddress`, and carried with it
     * in the take-over envelope, so a promoted standby accepts the same names.
     */
    ownerAddresses?: string[];
    /**
     * Every BeanPool registrar name this key has held, current and former (engine/registrar-names.ts). No registrar
     * answer deletes an entry. Carried in the take-over envelope beside `ownerAddresses`.
     */
    registrarNames?: RegistrarName[];
    /**
     * The owner's main address (Settings → Addresses → Make main; engine/own-addresses.ts chosenMainAddress, design
     * scratch/fable-design/DESIGN-several-addresses-fable.md §2.1): one of the published addresses, of any kind. Unset (or
     * one that is no longer an address) leaves the main worked out as before an owner chose.
     */
    mainAddress?: string | null;
    /**
     * The address list this server last signed (services/address-list.ts, design scratch/fable-design/
     * DESIGN-several-addresses-fable.md §2.2): its content and its number, so `seq` goes up by one for each change of content
     * and never for none, across restarts. Carried in the take-over envelope, so a promoted server goes on from it.
     */
    addressList?: AddressListFields;
    /**
     * The owner's spares (Settings → Addresses → Spares; design scratch/fable-design/DESIGN-several-addresses-fable.md §6):
     * where the community would go if this server were lost, a standby's own address. Published in the signed list's
     * `spares`, apart from its addresses; never one of this community's names (no signature for one is accepted here).
     * Carried in the take-over envelope: the promoted standby lists its own spare as an address (services/takeover.ts).
     */
    addressSpares?: string[];
    /**
     * Set when a restore onto a new machine numbered the list by one with this server's clock behind it
     * (services/address-list.ts renumberAddressListAfterSwap): the seq it fell back to. While it is set, the list is numbered
     * from the clock's floor every 10 minutes of it, content unchanged; it goes when the floor is 30 days past it (listNow).
     * This server's own: it is about this machine's clock, and a promoted standby signs at a higher take-over count anyway.
     */
    addressListFloorOwed?: number;
}

// Indexed by member and area for the listing pushes by area (ws-area-index.ts); otherwise a plain Set. An open socket's
// key changes only through wsClients.setKey.
const wsClients = new WsClients();

// ===================== INIT =====================

export function initStateEngine(): void {
    bumpPostsVersion();
    bumpMembersVersion();
    initSchema();
    // Here and not at this file's top level: engine/agent-takedowns.ts is in an import cycle with this file, so a process that loads
    // engine/pulse-resolver.ts first runs this file's top level before that one has set up its own.
    setTakedownRemoval(makeTakedownFinal);
    setForumTakedownRemoval(makeForumTakedownFinal);
    pollWordsGoWithThePoll();
    // A verified-account badge no platform was asked about proves nothing (#1830): cleared once, re-verified on connect.
    // Never blocks a boot: it is idempotent, so a failure here is retried at the next one.
    try { clearUnprovenOauthBadges(); } catch (e) { console.error('[Boot] Could not clear unproven channel badges:', e); }
    clearEnterpriseFloorCache();
    // NODE_PROFILE decides what the node runs as; node_config.nodeProfile records it, and a main server recorded as
    // global refuses to start under another profile (config/node-profile.ts). Before the ledger is loaded: a node
    // that must not open never reads it.
    mirrorNodeProfileAtBoot(getNodeRole());
    // A standby promoted by hand (its role changed in .env, no take-over) installs the community's own settings it kept
    // from its main server, once (config/community-settings.ts): before the ledger audit below holds the ledger to the
    // community's baseline, and before anything publishes the community's name or directory choices. Never throws.
    installCommunitySettingsAtBoot(getNodeRole());
    // What a main server stored before How this community works S3 (the gateway's old switches, the directory schedule's
    // Never) carried over to the settings that took their place, once, before anything serves (config/community-shape-upgrade.ts).
    upgradeLegacyShapeAtBoot(getNodeRole());
    // Members' faces behind a member-only key in every avatar URL, where visitors see the listings and not the people
    // (G9a-2, engine/avatar-keys.ts). Decided here, once, so the URLs emitted and the URLs served agree.
    installAvatarKeysAtBoot();
    // A listing's photos behind a key in their URLs for those who may read the listing (engine/photo-keys.ts): every
    // listing's where the listings are members' (a local community with reads enforced), and elsewhere, where they are a
    // public read, every listing's off the board (a group's own, one for one person). An <img> cannot sign. Decided
    // here, once, as the faces are.
    installPhotoKeysAtBoot(READ_AUTH_ON);
    // Each anonymous poll on the public board says, once it has closed, how many of its votes came from new or 12-word
    // accounts, where the node has probation (the global profile; engine/probation.ts pollVotesFromNewOrWords; never on
    // an open vote, nor while a poll is open: @beanpool/engine pollOriginsMayShow). Read with the poll, never stored.
    installPollVoteOriginsAtBoot();
    // A message request accepted rings both people's sockets, an ignore the ignorer's own (engine/dm-requests.ts).
    setRequestBroadcast(broadcast);
    // The known floor's confirmation dial is on by default, and never where Beans are off (the global profile): the engine
    // asks this when it reads the dial (engine known-floor.ts confirmationDialOn).
    engine.configureKnownFloorBeans(() => getProfileSwitches().beans);
    // Where listings sync by area, each member's area in memory for the listing pushes (listingReach).
    if (getProfileSwitches().nearbyListings) loadMemberAreas();
    // Members' sign-in recovery copies are locked with a key kept outside this database (services/recovery-seal-key.ts):
    // a main server makes it if it has none and wraps any copy stored before it; a standby does neither. Before anything
    // serves. The key travels only inside the take-over bundle, so a take-over and a sealed-backup restore bring it.
    // Never throws.
    installRecoverySealAtBoot({ standby: getNodeRole() === 'backup' });
    // How many sign-in copies a restore can't find from the sign-in yet (engine/recovery-find.ts): one line on a main
    // server, 0 included. Never throws.
    noteUnfindableSignInCopiesAtBoot({ standby: getNodeRole() === 'backup' });
    // Members' push tokens are locked with a key from the same file (services/push-token-seal.ts): a main server locks
    // the rows stored in the clear before and checks every row opens; a standby drops those rows (it has no key). Never
    // throws.
    installPushTokenSealAtBoot({ standby: getNodeRole() === 'backup' });
    // The open door's key is a file too (services/open-join-key.ts): an old node_config row holding it moves out of the
    // database now, before any snapshot or copy is made, and a server that cannot check a sign-in says so. Never throws.
    installOpenJoinKeyAtBoot({ standby: getNodeRole() === 'backup' });
    // Recovery copies whose deletion this database recorded without applying it (a standby on a version from before
    // recovery tombstones), deleted now (engine/recovery-shares.ts). Never throws.
    applyRecordedRecoveryTombstones();
    // GitHub is no longer a sign-in: its recovery copies, their released copies and its open-door records go
    // (engine/github-sign-in-removal.ts; a standby removes its open-door records only). After the seal is installed, so
    // a released copy can be opened to tell whether it holds a GitHub copy. Never throws.
    removeGithubSignInsAtBoot({ standby: getNodeRole() === 'backup' });
    // The one money path in db.ts (a crowdfund pledge) checks the Beans switch through this, as the hooks below do.
    setMoneyGuardHook(() => assertBeansOn());
    // The BeanPool enterprise and its learn channel, on a main server only. A standby holds its main server's, copied
    // (G9): one of its own, made under its own key at every boot, met the main server's on the callsign index and refused
    // a new standby's first copy, and at a later boot renamed the copied one and put the channel under its own. A
    // take-over's restart runs as a main server.
    if (getNodeRole() !== 'backup') seedPulseCurated();
    
    // Seed SYSTEM user securely
    db.pragma('foreign_keys = OFF');
    db.prepare("INSERT OR IGNORE INTO members (public_key, callsign, invited_by, invite_code) VALUES ('SYSTEM', 'System', 'genesis', 'genesis')").run();

    // Load ledger accounts into LedgerManager
    const accounts = db.prepare("SELECT public_key as id, balance_c, last_demurrage_epoch as lastDemurrageEpoch FROM accounts").all() as any[];
    if (accounts.length > 0) {
        ledger.loadState(accounts);
    }

    // A2-1: register the balance-mutation hook so any raw-SQL balance change in
    // db.ts (crowdfund pledge/refund) re-syncs the in-memory ledger from the DB,
    // preventing a stale in-memory balance from being written back over the DB by
    // the next transfer() (which would erase the mutation = credit minting).
    setBalanceMutationHook(reconcileLedgerFromDb);

    // #138: and the mirror of it. Those same raw-SQL paths also RAISE balances (the escrow sweep to a
    // project creator, a refund to every backer) without closing the demurrage window, so the account's
    // next read charges the whole stale interval against the newly larger balance. db.ts settles the
    // affected accounts through this hook first — same dependency inversion, for the same module-cycle
    // reason as above.
    setDemurrageSettleHook(settleDemurrage);

    // A project's cancel (db.ts mayCancelProject) is a node admin's too, as its wind-up is: same inversion, same reason.
    setNodeAdminCheckHook(isAdminPubkey);
    // And its refunds: a closed account's share of its pledges goes to the Commons, as the return of an unfunded project's
    // pledges sends it (engine/unfunded-pledges.ts closedPledgeToCommons), all of its moves in one conserving transaction.
    // Same inversion, same reason.
    setProjectCancelLedgerHook({
        conservingTransaction: <T>(fn: () => T): T => conservingTransaction(fn),
        isClosedAccount,
        closedPledgeToCommons: (escrow, projectId, amount) => closedPledgeToCommons(unfundedPledgeHooks, escrow, projectId, amount),
    });

    // Onboarding funnel retention. Once at startup rather than behind the read, because a
    // DELETE on the read path both takes a write lock and can destroy what the caller
    // asked for — a request for a year of history would have pruned to 180 days first and
    // then answered as though that was all there had ever been.
    pruneFunnel();
    // The web app's visits a day: 400 days kept. Pruned here and on each day's first visit (engine/web-visits.ts), never
    // on the read.
    pruneWebVisits();

    // CRITICAL: Restore persisted commons balance from DB
    // Without this, COMMONS_BALANCE resets to 0 on every restart, destroying accumulated demurrage
    //
    // Restores ANY recorded figure, including a NEGATIVE one (review finding). The old `> 0` test silently
    // reset a deficit to zero on every restart — which would erase the record of a write-off the community
    // has actually made and break conservation across a reboot, in the one direction where the books are
    // already strained. A deficit is a real state now that `payFromCommons({ allowDeficit })` exists, and
    // docs/commons-pool-transparency.md's Solvency Rule requires the pot to absorb write-offs even when
    // empty. It has to survive a restart to mean anything.
    //
    // A row that holds no number (NULL, or text such as 'NaN') makes the pot UNKNOWN in memory: NaN, never 0 (#1445
    // confirmation, NB-1). Left at the module's 0, the boot's own flush wrote 0 over the row, the audit then found no
    // broken pot, a take-over reported the old pot as drift, and a rebaseline accepted it. As NaN it is the non-finite pot
    // every path already handles: nothing writes it (engine/audit.ts persistCommonsBalance), the audit counts the row as
    // a balance that is not a number and names it, the rebaseline refuses, and nothing draws on it.
    const commonsRow = db.prepare("SELECT balance_c FROM accounts WHERE public_key = 'COMMONS_POOL'").get() as { balance_c: unknown } | undefined;
    const restoredPot = commonsRow ? commonsPotFromRow(commonsRow.balance_c) : null;
    //
    // A row of ±Infinity, or any figure that isn't whole hundredths, is the unknown pot too (commonsPotFromRow: NaN) and no
    // more usable: it gets the same 🛑 line, not "Restored" (and not "IN DEFICIT", which blamed write-offs for a broken row). While the pot isn't a finite number no Beans move at all,
    // since every move's conservingTransaction flushes the pot first and that flush refuses it (#1465 review, NB-2).
    if (restoredPot !== null && !Number.isFinite(restoredPot)) {
        setCommonsBalance(restoredPot);
        console.error(`🛑 The Commons pot's row (COMMONS_POOL) holds ${describeRowBalance(commonsRow!.balance_c)}, not a number of Beans, so `
            + 'the pot is unknown. Nothing will be written over the row, and no Beans move at all until it is mended: no deal, '
            + 'refund, removal, account deletion or payment from the Commons. A Decision that comes due meanwhile waits if it '
            + 'moves Beans. Mend it as soon as you see this (operator manual, "A balance that isn\'t a number").');
    } else if (restoredPot !== null) {
        setCommonsBalance(restoredPot);
        const note = restoredPot < 0 ? ' ⚠️ IN DEFICIT — write-offs have exceeded collections' : '';
        console.log(`🏛️ Restored Commons Pool balance: ${String(restoredPot)} hundredths${note}`);
    } else {
        // Seed the COMMONS_POOL account if it doesn't exist
        db.prepare("INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES ('COMMONS_POOL', 0, 0)").run();
        console.log(`🏛️ Commons Pool account seeded (starting from 0)`);
    }

    // Community treasuries are real members but, like the Commons pool, are exempt from demurrage.
    // Re-register their exemptions in the freshly-loaded in-memory ledger on every boot.
    try {
        const treasuries = db.prepare("SELECT public_key FROM members WHERE is_treasury = 1").all() as any[];
        for (const t of treasuries) ledger.setDecayExempt(t.public_key);
        if (treasuries.length > 0) console.log(`🏛️ Registered ${treasuries.length} treasury account(s) as demurrage-exempt`);
    } catch (e) { console.warn('[Treasury] Failed to register demurrage exemptions:', e); }

    // #104 — inter-node energy balances are obligations, not hoards. The exemption set lives in the
    // in-memory ledger and is rebuilt each boot, so an exemption that isn't re-applied here would
    // silently start decaying a debt — i.e. forgiving it (docs/federation-economics.md §2.4).
    try {
        const n = registerBridgeDecayExemptions();
        if (n > 0) console.log(`🌉 Registered ${n} bridge account(s) as demurrage-exempt`);
    } catch (e) { console.warn('[Federation] Failed to register bridge demurrage exemptions:', e); }

    // #143 step 3's link reconcile USED TO BE HERE, and could not work: this function runs before
    // `initConnectorManager` has loaded connectors.json, so `getConnectors()` was empty and it created
    // nothing, silently. Moved to index.ts step 8.05, immediately after the connector manager. See the note
    // there — it is the sixth instance of this feature shipping code that nothing ever executed.

    // Start periodic persistence of commons balance + demurrage ledger rows (every 5 minutes, where Beans are on:
    // decayFlushTick)
    //
    // ONE commit, not two (review finding). These used to be separate autocommits under separate catches,
    // so a crash — or just the first one succeeding and the second throwing — left the decay debits durable
    // with their matching Commons credit missing, which boot then rebuilds from as the truth. The pair is
    // the unit; half of it is worse than none of it.
    setInterval(decayFlushTick, 5 * 60 * 1000);

    // Pledges a project took after reaching its goal, stuck in its escrow for good until pledges stopped at the goal
    // (db.ts pledgeToProject), go back to their backers: exactly what each pledged, through transfer() inside
    // conservingTransaction, or left for the operator with a log line when that can't be worked out exactly
    // (engine/stranded-pledges.ts). Once the ledger is loaded, and before the audit below, so the audit sees the result.
    // A main server only; never throws.
    returnStrandedPledges({ transfer, conservingTransaction });

    // #129: Run the ledger conservation audit IMMEDIATELY at startup so drift
    // appears in the boot log and cannot go unnoticed between releases.
    // The delayed versions below handle periodic re-checks during operation.
    try {
        const auditResult = runLedgerAudit();
        if (!auditResult.ok) {
            console.error('');
            console.error('╔════════════════════════════════════════════════════════╗');
            console.error('║ ⚠️  LEDGER CONSERVATION WARNING — NODE STARTED WITH DRIFT ║');
            console.error('╠════════════════════════════════════════════════════════╣');
            console.error(`║  sum(balances) = ${String(auditResult.sumBalances).padEnd(10)} baseline = ${String(auditResult.baseline).padEnd(10)}    ║`);
            console.error(`║  drift         = ${String(auditResult.drift).padEnd(10)} stranded = ${String(auditResult.strandedEscrows).padEnd(10)}    ║`);
            console.error(`║  (whole hundredths)  balances not whole hundredths = ${String(auditResult.badBalances).padEnd(4)} ║`);
            console.error('║                                                        ║');
            console.error('║  Run POST /api/local/admin/ledger-audit to inspect.   ║');
            console.error('║  Run POST /api/local/admin/ledger-rebaseline to       ║');
            console.error('║  acknowledge known drift with a written explanation.  ║');
            console.error('╚════════════════════════════════════════════════════════╝');
            console.error('');
        }
    } catch (e) { console.warn('[LedgerAudit] startup check failed:', e); }

    // One key, one spelling (engine/member-key.ts). A person's row stored under a key written another way (in capitals,
    // say) by a door before this version is logged, with what the operator should do. Nothing is merged or deleted: it
    // is a person's data. On a standby too, which holds the same rows. Never throws.
    reportMisspeltMemberKeys();
    // How many enterprises' spend floors now read their pledges alone, counts only. It reads stored rows and never the
    // in-memory ledger, and it sits after the Commons restore and the exemptions above all the same: a balance read before
    // them charged a treasury demurrage it is exempt from, and the restore then wrote over the pot's half (#2313).
    reportBackingFigureDriftAtBoot();
    // How many enterprises lost their opening line to a known pledge before only earned pledges could clear it, counts
    // only: stored rows, no balance read.

    // Daily ledger conservation audit (also once shortly after boot)
    setTimeout(() => {
        try { runLedgerAudit(); } catch (e) { console.warn('[LedgerAudit] failed:', e); }
    }, 2 * 60 * 1000);
    setInterval(() => {
        try { runLedgerAudit(); } catch (e) { console.warn('[LedgerAudit] failed:', e); }
    }, 24 * 60 * 60 * 1000);

    // Daily Wash & Sybil metrics audit (once shortly after boot, then daily). Where Beans are off it returns at once, read
    // at each run (engine/audit.ts): its numbers are about Beans. It walks every member a slice at a time, so the node
    // keeps answering meanwhile.
    const metricsAudit = () => {
        try { runWashSybilMetricsAuditInSlices().catch((e) => console.warn('[MetricsAudit] failed:', e)); }
        catch (e) { console.warn('[MetricsAudit] failed:', e); }
    };
    setTimeout(metricsAudit, 2.5 * 60 * 1000);
    setInterval(metricsAudit, 24 * 60 * 60 * 1000);

    // The wash analysis on a take-over in this process (#1811): the standby's may predate the final copy by minutes, so it
    // is dropped and a fresh one started in the background; a floor read before that lands works one out in one go.
    if (!washTakeoverHooked) {
        washTakeoverHooked = true;
        onNodeRoleChange((role) => {
            if (role !== 'primary') return;
            engine.clearWashTradingCache(db);
            void engine.refreshWashTradingInBackground(db);
        });
    }

    if (getNodeRole() === 'primary') runMainServerMigrations();

    // A convenor who comes back cancels any vote to replace them, with a line in the group's chat.
    setMemberActivityHook((pk) => {
        try { if (cancelGroupSuccessionIfConvenorActive(getMessagingCb(), pk) > 0) bumpGroupsVersion(); }
        catch (e) { console.warn('[Groups] Could not close a convenor vote:', e); }
    });

    // FTS5: Backfill search keywords for existing posts that don't have them
    backfillSearchKeywords();
    // Once: every listing's words again, with the synonyms and its tags (tags slice T2).
    keywordsWithTagsOnce();

    // Purge legacy synthetic wallet entries that leaked into the members table
    purgeSyntheticMembers();

    // Sweep zero-balance escrow accounts from settled/cancelled transactions
    sweepSettledEscrowAccounts();

    // The main server's timers (armMainServerTimers): on a main server only.
    if (getNodeRole() === 'primary') armMainServerTimers();

    // Unused invites go 30 days after they were made, with no tombstone (W-main, engine/writer-bounds.ts). Hourly; each
    // tick asks the role, so only a main server prunes, and a standby that takes over starts at its next tick.
    startPruningUnusedInvites();

    // Recovery sessions that released nothing, past their window or stopped, for every owner: a pile of strangers' opens
    // against a member who never opens the app is retired too (engine/recovery-release.ts sweepRecoveryCollections).
    // Every role: the sessions are each server's own.
    startSweepingRecoveryCollections();

    // Each typed tag's day on each listing (engine/free-tags.ts), kept to the listings when nobody has read the count for a
    // while: a listing back from a pause starts its week again. Every role, hourly: the stamps are each server's own, and a
    // standby's follow its copy, so a take-over does not start from stamps last made at a read long ago.
    if (!freeTagsTickArmed) {
        freeTagsTickArmed = true;
        setInterval(() => {
            try { noteFreeTagsSeen(); } catch (e) { console.warn('[Tags] Could not keep the typed tags\' days:', e); }
        }, 60 * 60 * 1000);
    }

    const memberCount = db.prepare("SELECT COUNT(*) as c FROM members").get() as any;
    const postCount = db.prepare("SELECT COUNT(*) as c FROM posts").get() as any;
    console.log(`📒 SQLite DB initialized: ${memberCount.c} members, ${postCount.c} posts`);
}

/** The main server's one-time passes at its boot (initStateEngine), and on a promotion in place (becomeMainServerInPlace). */
function runMainServerMigrations(): void {
    // No escrow is keyed on a post's id any more. The migration that moved `escrow_<post id>` into a deal's own escrow
    // (a layout older than the first public release) is gone: it ran at every boot of every main server since, and all
    // it could still do was move Beans out of whatever escrow a caller-chosen post id named (a project's, a deal's)
    // into a pending deal whose escrow was empty.

    // One-time migration: collapse per-post chat threads into one per-pair DM (chat consolidation)
    migrateConsolidateConversations();
    repairConsolidatedMessagesMetadata();

    // Vouchers (engine/vouchers.ts): every owner and admin who never had a budget gets one, actor `migration:vouchers`, so a
    // community's owners and admins vouch on the day this lands. Stored rows only, no balance read; never throws.
    try {
        const granted = grantMissingRoleBudgets();
        if (granted > 0) logger.info('SYS', `Vouchers: ${granted} owner(s) and admin(s) given a budget of ${formatHundredths(voucherBudgetSetting(), 'en')} Beans to vouch from.`, { granted });
    } catch (e) { console.warn('[Vouchers] Could not give owners and admins their budgets:', e); }

    // Groups redesign slice 1 (2026-09-19): the old chat groups are deleted outright (decision 2), and
    // every Commons group gets its chat (decision 3). Both idempotent; tombstones carry the delete to backups.
    try { removeOldChatGroups(); } catch (e) { console.warn('[Groups] Could not remove old chat groups:', e); }
    try {
        const made = backfillGroupThreads();
        if (made > 0) console.log(`[Groups] Gave ${made} existing group(s) their chat.`);
    } catch (e) { console.warn('[Groups] Could not backfill group chats:', e); }
    // Group chats step 2: the node keeps only locked lines. Every readable one goes, with a line in each chat saying so.
    try {
        const wiped = wipeReadableGroupLines(getMessagingCb());
        if (wiped > 0) console.log(`[Groups] Removed ${wiped} readable group chat line(s): group chats are end-to-end encrypted now.`);
    } catch (e) { console.warn('[Groups] Could not remove readable group chat lines:', e); }
}

/** Whether this process armed the main server's timers (armMainServerTimers): once, whatever promotes it. */
let mainServerTimersArmed = false;
/** The hourly pass over the typed tags' days (initStateEngine), armed once on every role. */
let freeTagsTickArmed = false;

// Marketplace hygiene: expire stale requests, nudge lingering escrows (hourly + once at
// boot). Primary only — it dispatches real push notifications to members, which a
// passive backup replica must never do independently of the primary it mirrors.
//
// Armed on a main server only, and each tick asks the role again (onMainServer): a process made a standby after its
// boot (a role set back while it runs) runs none of them, and logs nothing, where each used to throw StandbyLedgerError
// with a stack trace every minute (the 2026-10-02 review of #1433).
//
// Armed once a process, at a main server's boot or when a take-over finished at boot makes this process the main server
// (becomeMainServerInPlace).
function armMainServerTimers(): void {
    if (mainServerTimersArmed) return;
    mainServerTimersArmed = true;
    const onMainServer = (tick: () => void) => () => { if (getNodeRole() === 'primary') tick(); };
    setTimeout(onMainServer(() => {
        try { runMarketplaceHygiene(); } catch (e) { console.warn('[Marketplace] Hygiene sweep failed:', e); }
    }), 60 * 1000);
    setInterval(onMainServer(() => {
        try { runMarketplaceHygiene(); } catch (e) { console.warn('[Marketplace] Hygiene sweep failed:', e); }
        // Message requests that waited 30 days are over (engine/dm-requests.ts).
        try { expireOldRequests(); } catch (e) { console.warn('[Messaging] Request expiry failed:', e); }
        // Bills past their 30 days expire (engine/bills.ts): a state flip, no Beans move.
        try { expireBills(); } catch (e) { console.warn('[Bills] Expiry failed:', e); }
        // Lines of the log of credit looks 12 months old go (engine/credit-looks.ts; the manifest's age rule, no tombstone).
        try { pruneOldLooks(); } catch (e) { console.warn('[Credit] Could not drop old credit looks:', e); }
    }), 60 * 60 * 1000);

    // Community Decisions Engine (§3.4, §3.7): periodic tick to close expired voting windows,
    // evaluate passed grants queue, and fire expired grace-period prunes.
    setTimeout(onMainServer(() => {
        try { tickDecisions(); } catch (e) { console.warn('[Decisions] Periodic tick failed:', e); }
    }), 30 * 1000);
    setInterval(onMainServer(() => {
        try { tickDecisions(); } catch (e) { console.warn('[Decisions] Periodic tick failed:', e); }
        // Keeper changes whose 3-day objection window has ended, and succession proposals past their deadline.
        try { tickEnterpriseKeepers(); } catch (e) { console.warn('[Keepers] Periodic tick failed:', e); }
        // Group convenor votes past their 14-day deadline.
        try { tickGroupSuccession(); } catch (e) { console.warn('[Groups] Convenor vote tick failed:', e); }
        // Event reminders that have come round (docs/events-on-the-map.md §2.2). Every minute, because
        // the tightest offer is 30 minutes and a reminder is worth nothing once it is stale; the sweep
        // itself is bounded by one indexed range scan over events starting inside the next week.
        try { tickEventReminders(dispatchPushNotification); } catch (e) { console.warn('[Events] Reminder sweep failed:', e); }
        // Polls past their closing time, closed for good: a phone's next delta then brings the closed result, and with it
        // where an anonymous poll's votes came from, which it says only once closed (engine/posts.ts closeExpiredPolls).
        try { closeExpiredPolls(); } catch (e) { console.warn('[Polls] Closing sweep failed:', e); }
        // Retention, where the node profile's `retention` switch is on (the global node): a poll a week past its close leaves
        // the board, and an event a week past its end loses its photos (engine/posts.ts archiveEndedPosts). Safe every minute.
        try { archiveEndedPosts(); } catch (e) { console.warn('[Retention] Event and poll archive failed:', e); }
        // Repeating events whose date has ended move to their next date (DESIGN-event-times §8), and RSVPs for dates a
        // month gone are pruned, hourly, inside this tick (engine/event-series-roll.ts). Main server only, like the rest.
        try { rollDueSeries(broadcast); } catch (e) { console.warn('[Events] Series roll failed:', e); }
        try { pruneStaleRsvps(); } catch (e) { console.warn('[Events] Stale RSVP prune failed:', e); }
        // A project that ended short of its goal gives its backers their Beans back a week after its end date, at the first
        // tick from then on, and tells them and its leader (engine/unfunded-pledges.ts).
        try { returnUnfundedProjectPledges(); } catch (e) { console.warn('[Pledges] Unfunded pledges return failed:', e); }
        // Standing deals (engine/standing-deals.ts): each period paid to the payee at its start, short ones tried again and
        // ended when their grace is over, the grace's pushes on their cadence, payers warned ahead. Main server only, like
        // the rest; Beans off moves nothing.
        try { runStandingDeals(); } catch (e) { console.warn('[Standing] Standing deals tick failed:', e); }
    }), 60 * 1000);
}

/**
 * Run the standing deals that are due (engine/standing-deals.ts tickStandingDeals) with this node's escrow callbacks. The main
 * server's minute tick calls it; on a standby it does nothing. Never throws.
 */
export function runStandingDeals(now?: number, wrap?: (hooks: StandingHooks) => StandingHooks): ReturnType<typeof tickStandingDeals> {
    const hooks: StandingHooks = { ...getEscrowCb(), clearEnterpriseFloorCache };
    // `wrap`: a suite's way to watch or fail the node's own primitives (a crash in the middle of a step).
    return tickStandingDeals(wrap ? wrap(hooks) : hooks, now);
}

/**
 * A suite's way to watch or fail the hook's primitives too, as runStandingDeals' `wrap` does the tick's, and to pin its clock
 * as runStandingDeals' `now` does (a suite runs periods that start in the future).
 */
let standingHookWrap: ((hooks: StandingHooks) => StandingHooks) | null = null;
let standingHookNow: (() => number) | null = null;
export function setStandingHookForTests(wrap: ((hooks: StandingHooks) => StandingHooks) | null, now: (() => number) | null = null): void {
    standingHookWrap = wrap;
    standingHookNow = now;
}

/**
 * Beans reached `to` and the move that brought them has committed (transfer() and payFromCommons(), the two doors every
 * credit to a member goes through): each of their short standing deals is paid at once, the whole period, oldest due first
 * (DESIGN-standing-deals-upfront-amend-fable §3). Run when the batch of after-commit work now running is over, so each
 * payment is its own transaction, one after another and never nested in another's commit; a payee paid there who is short
 * on a standing deal of their own is tried in the same way, and every payment moves one deal out of short, so a chain ends.
 * Main server only (payShortStandingDealsOf); a cheap read first, so a credit to anyone not short costs one indexed lookup.
 */
function payShortStandingDealsAfterCredit(to: string): void {
    if (isSyntheticAccount(to) || to === 'genesis' || to === 'COMMONS_POOL' || !hasShortStandingDeal(to)) return;
    whenPostCommitBatchOver(() => {
        try {
            const hooks: StandingHooks = { ...getEscrowCb(), clearEnterpriseFloorCache };
            payShortStandingDealsOf(standingHookWrap ? standingHookWrap(hooks) : hooks, to, standingHookNow ? standingHookNow() : Date.now());
        } catch (e) {
            console.warn('[Standing] Paying short standing deals after a credit failed:', e);
        }
    });
}

/** The node's own primitives, for the return of an unfunded project's pledges and its notices (engine/unfunded-pledges.ts). */
const unfundedPledgeHooks = {
    transfer: (...args: Parameters<typeof transfer>) => transfer(...args),
    conservingTransaction: <T>(fn: () => T): T => conservingTransaction(fn),
    // A closed account's share of a project's pledges, out of its escrow into the Commons pot (the escrow floor applies).
    moveToCommons: (from: string, amount: number, memo: string) => moveToCommons(from, amount, memo),
    broadcast: (event: any, recipients?: string[]) => broadcast(event, recipients),
    dispatchPushNotification: (...args: Parameters<typeof dispatchPushNotification>) => dispatchPushNotification(...args),
};

/**
 * Give the backers of every project that ended short of its goal their Beans back once its end date is a week gone, and tell
 * them and its leader (engine/unfunded-pledges.ts). The main server's minute tick calls it; on a standby it does nothing.
 * Never throws.
 */
export function returnUnfundedProjectPledges(now?: number): { returned: number; left: number } {
    return returnUnfundedPledges(unfundedPledgeHooks, now);
}

/**
 * The leader moved a project's end date (POST /api/crowdfund/projects/update), `before` being the one it had: in the week
 * after it, while its pledges are still held, its backers are told (engine/unfunded-pledges.ts). Never throws.
 */
export function noticeProjectEndDateMoved(projectId: string, before: string | null, actor: string | null): number {
    return noticeEndDateMoved(unfundedPledgeHooks, projectId, before, actor);
}

/**
 * A standby a take-over made the main server in this process, after its database booted as a standby's (services/
 * takeover.ts resumeTakeoverAtBoot: a take-over a crash stopped before its `role` step, finished at the next start). It
 * runs now what a main server's boot runs and a standby's skipped, so it is the same main server a restart would give,
 * without one (a server need not run under anything that restarts it): what initSchema runs only on a main server
 * (db.ts runMainServerSchemaPasses), the node profile's record and the community's settings, the listing-photo URLs'
 * shape, the BeanPool enterprise, stranded pledges returned, the one-time migrations, settled escrows swept, and the main
 * server's timers (Decisions, Keepers, Groups, event reminders, marketplace hygiene, unfunded projects' pledges due back). Without it they waited for the next restart: votes
 * did not close, passed grants were not paid, stale requests did not expire (the 2026-10-02 review of #1448). The keys
 * and seals for the role are installed by the boot's next steps (index.ts 2.65), which read the role as it now stands.
 * Each part idempotent and on its own guard; nothing on a standby. Throws only the node profile's refusals, which stop a
 * main server's boot and so stop this (config/node-profile.ts isMainServerBootRefusal).
 */
export function becomeMainServerInPlace(): void {
    if (getNodeRole() !== 'primary') return;
    const step = (what: string, fn: () => void) => {
        try { fn(); } catch (e) { console.warn(`[Topology] Becoming the main server: ${what} failed:`, e); }
    };
    // The node profile first, as a main server's boot has it, with its refusals: a database that is a global node under another
    // NODE_PROFILE, or the guest view's escape hatches set (ENFORCE_READ_AUTH=false, ENFORCE_WS_AUTH=false), stop every main
    // server's boot, so they stop this promotion too: thrown, before anything of a main server's runs or serves, and the
    // start ends as such a boot does (index.ts main().catch exits 1). The take-over is kept, past its restart: the next start
    // boots as the main server and refuses with the same words until the setting is fixed, then goes on.
    try {
        mirrorNodeProfileAtBoot('primary');
    } catch (e) {
        if (isMainServerBootRefusal(e)) throw e;
        console.warn('[Topology] Becoming the main server: the node profile failed:', e);
    }
    step("the community's settings", () => installCommunitySettingsAtBoot('primary'));
    step('the settings from before How this community works', () => upgradeLegacyShapeAtBoot('primary'));
    step("the database's main-server passes", () => runMainServerSchemaPasses());
    step("the listing-photo URLs' shape", () => notePhotoUrlShapeNow());
    step("the face URLs' shape", () => noteFaceUrlShapeNow());
    step('the BeanPool enterprise', () => { seedPulseCurated(); });
    step('stranded pledges', () => { returnStrandedPledges({ transfer, conservingTransaction }); });
    step('the one-time migrations', () => runMainServerMigrations());
    step('settled escrow accounts', () => sweepSettledEscrowAccounts());
    step("the main server's timers", () => armMainServerTimers());
    console.log('[Topology] This process is the main server now: it runs what a main server\'s boot runs, with no restart.');
}

/**
 * One-time backfill: Generate search keywords for all existing posts that lack them.
 * Also rebuilds the FTS5 index to ensure it's in sync.
 */
function backfillSearchKeywords(): void {
    const posts = db.prepare(`SELECT id, title, description, category, tags, free_tags FROM posts WHERE search_keywords = '' OR search_keywords IS NULL`).all() as any[];
    if (posts.length === 0) return;

    console.log(`🔍 Backfilling FTS5 search keywords for ${posts.length} posts...`);
    
    // Step 1: Drop and recreate FTS5 table + triggers to avoid corruption
    // (external content table gets out of sync when rows existed before triggers were created)
    try {
        db.exec(`DROP TRIGGER IF EXISTS posts_ai`);
        db.exec(`DROP TRIGGER IF EXISTS posts_ad`);
        db.exec(`DROP TRIGGER IF EXISTS posts_au`);
        db.exec(`DROP TABLE IF EXISTS posts_fts`);
    } catch (e) {
        console.warn('[FTS] Cleanup failed:', e);
    }

    // Step 2: Update keywords on all posts, leaving every listing's updated_at as it was. The keywords are this server's
    // own search index: no read sends them and no copy carries them. So posts_touch_updated_at is set aside for these
    // writes, inside the transaction, and put back exactly as the database held it. Once it stamped each listing
    // with this boot's time. That lifted every one to the top of the board (ordered by updated_at). On a standby, whose
    // import writes no keywords, it hit every listing copied since its last boot, and the import then skipped the main
    // server's older changes to them. After a take-over, phones kept what the old server wrote in its last minute.
    db.transaction(() => {
        const touch = (db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'posts_touch_updated_at'`).get() as { sql: string } | undefined)?.sql;
        if (touch) db.exec(`DROP TRIGGER posts_touch_updated_at`);
        const update = db.prepare(`UPDATE posts SET search_keywords = ? WHERE id = ?`);
        for (const p of posts) {
            const keywords = generateSearchKeywords(p.title || '', p.description || '', p.category || 'general', postTagsOf(p.tags), freeTagsOf(p.free_tags));
            update.run(keywords, p.id);
        }
        if (touch) db.exec(touch);
    })();

    // Step 3: Recreate FTS5 table and triggers (now all data has keywords)
    try {
        db.exec(`
            CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(
                title, description, search_keywords,
                content='posts',
                content_rowid='rowid'
            );

            CREATE TRIGGER IF NOT EXISTS posts_ai AFTER INSERT ON posts BEGIN
                INSERT INTO posts_fts(rowid, title, description, search_keywords)
                VALUES (new.rowid, new.title, new.description, new.search_keywords);
            END;

            CREATE TRIGGER IF NOT EXISTS posts_ad AFTER DELETE ON posts BEGIN
                INSERT INTO posts_fts(posts_fts, rowid, title, description, search_keywords)
                VALUES ('delete', old.rowid, old.title, old.description, old.search_keywords);
            END;

            -- Must match schema.sql's posts_au, WHEN included: without it the touch trigger's nested
            -- UPDATE desyncs the index (#878). test-posts-fts-same-ms fails if the two drift.
            CREATE TRIGGER IF NOT EXISTS posts_au AFTER UPDATE ON posts
            WHEN OLD.title IS NOT NEW.title
              OR OLD.description IS NOT NEW.description
              OR OLD.search_keywords IS NOT NEW.search_keywords
            BEGIN
                INSERT INTO posts_fts(posts_fts, rowid, title, description, search_keywords)
                VALUES ('delete', old.rowid, old.title, old.description, old.search_keywords);
                INSERT INTO posts_fts(rowid, title, description, search_keywords)
                VALUES (new.rowid, new.title, new.description, new.search_keywords);
            END;
        `);
        // Rebuild index with all current data
        db.exec(`INSERT INTO posts_fts(posts_fts) VALUES('rebuild')`);
    } catch (e) {
        console.warn('[FTS] FTS5 table recreation failed:', e);
    }
    
    console.log(`✅ FTS5 search keywords backfilled for ${posts.length} posts.`);
}

/** The node_config marker of keywordsWithTagsOnce: per server (replication-manifest.ts, `migration_*`). */
const KEYWORDS_WITH_TAGS_MARKER = 'migration_search_keywords_tags_v1';

/**
 * Once on each server (a node_config marker): every listing's search words written again as its own writer now writes them
 * (engine/search-keywords.ts, DESIGN-owner-seeding-tags-fable.md §4.6, slice T2), so each holds its tags' words, and words
 * the synonym map made are made by the builder that keeps every script's letters (the one before dropped every letter
 * outside a-z, and ran the words either side of one together). A listing whose words are its category alone was made or
 * edited here, and is written so again (postSearchKeywords: no synonyms, as before); any other was given its synonyms by
 * a boot's backfill or by the main server it was copied from, and is written with them (postSearchKeywordsWithSynonyms).
 * One with no words is backfillSearchKeywords's, which runs first.
 *
 * As backfillSearchKeywords does, it leaves every listing's updated_at as it was: posts_touch_updated_at is set aside
 * inside the transaction and put back as the database held it, so no listing rises up the board or travels again. posts_au
 * (whose WHEN includes search_keywords) re-indexes each row whose words changed, one statement a row, so the index stays
 * whole without a rebuild. A page of rowids at a time, so a large board is never read whole into memory. A failure
 * writes nothing, marker included, and the next boot tries again.
 */
export function keywordsWithTagsOnce(): void {
    try {
        if (db.prepare('SELECT 1 FROM node_config WHERE key = ?').get(KEYWORDS_WITH_TAGS_MARKER)) return;
        let changed = 0;
        db.transaction(() => {
            const touch = (db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'posts_touch_updated_at'`).get() as { sql: string } | undefined)?.sql;
            if (touch) db.exec(`DROP TRIGGER posts_touch_updated_at`);
            const page = db.prepare(`SELECT rowid, id, title, description, category, tags, free_tags, search_keywords FROM posts WHERE rowid > ? ORDER BY rowid LIMIT 500`);
            const update = db.prepare(`UPDATE posts SET search_keywords = ? WHERE id = ?`);
            for (let after = 0; ;) {
                const rows = page.all(after) as Array<{ rowid: number; id: string; title: string | null; description: string | null; category: string | null; tags: string | null; free_tags: string | null; search_keywords: string | null }>;
                if (rows.length === 0) break;
                for (const p of rows) {
                    const held = (p.search_keywords ?? '').trim();
                    if (!held) continue;
                    const category = p.category || 'general';
                    const write = held === category ? postSearchKeywords : postSearchKeywordsWithSynonyms;
                    const keywords = write(p.title || '', p.description || '', category, postTagsOf(p.tags), freeTagsOf(p.free_tags));
                    if (keywords !== p.search_keywords) { update.run(keywords, p.id); changed++; }
                }
                after = rows[rows.length - 1].rowid;
            }
            if (touch) db.exec(touch);
            db.prepare('INSERT OR REPLACE INTO node_config (key, value) VALUES (?, ?)').run(KEYWORDS_WITH_TAGS_MARKER, new Date().toISOString());
        })();
        if (changed > 0) console.log(`🔍 Search words written again for ${changed} listing(s), with their tags.`);
    } catch (e) {
        console.warn('[FTS] Could not write the listings\' search words again (the next boot tries again):', e);
    }
}

/**
 * One-time migration: Remove synthetic wallet entries (escrow_*, project_*) that
 * leaked into the members table before the transfer() guard was added.
 * Safe to re-run — only deletes members whose public_key matches synthetic patterns.
 */
function purgeSyntheticMembers(): void {
    const result = db.prepare(
        "DELETE FROM members WHERE public_key LIKE 'escrow_%' OR public_key LIKE 'project_%'"
    ).run();
    if (result.changes > 0) {
        console.log(`🧹 Purged ${result.changes} synthetic wallet entries from members table (escrow_*/project_*)`);
    }
}

/**
 * Sweep zero-balance escrow accounts from completed/cancelled transactions.
 * Only deletes accounts where:
 *   1. public_key starts with 'escrow_'
 *   2. balance is 0
 *   3. No pending marketplace_transaction references that escrow wallet
 * Safe to re-run and to call periodically.
 */
// How long a 'requested' transaction may sit unanswered before it auto-expires,
// and how often a buyer is nudged about a deal lingering in escrow.
const REQUEST_TTL_DAYS = 7;
const ESCROW_NUDGE_DAYS = 7;

/**
 * The lingering-deal nudge for a loan (DESIGN-tool-library-fable.md §2.5 step 5): "Is Dave's drill back?". The borrower
 * finishes the loan by confirming the return, which pays the fee if there is one; only they can (engine/escrow.ts).
 */
export function loanNudgeBody(lenderCallsign: string | null | undefined, title: string | null | undefined, feeHeld: boolean): string {
    const whose = lenderCallsign?.trim() ? `${lenderCallsign.trim()}'s ` : '';
    const what = title?.trim() ? `"${title.trim()}"` : 'the thing you borrowed';
    return `Is ${whose}${what} back? Once it is, confirm the return to finish the loan${feeHeld ? ' and release the Beans held for it' : ''}.`;
}

export function runMarketplaceHygiene(): void {
    // A main server's alone (its timer starts only there, initStateEngine): it writes deals and the activity list, and pushes.
    if (getNodeRole() === 'backup') return;
    // An operator's environment can turn requests off with no Settings write to close the doors (engine/event-copy.ts).
    if (!getProfileSwitches().dmRequests) closeCopyDoors();
    // 1. Expire 'requested' transactions that nobody answered. No funds are locked
    // at the 'requested' stage, so expiry is purely a bookkeeping cleanup.
    const stale = db.prepare(`SELECT * FROM marketplace_transactions WHERE status='requested' AND created_at < datetime('now', ?)`)
        .all(`-${REQUEST_TTL_DAYS} days`) as any[];
    for (const row of stale) {
        db.prepare(`UPDATE marketplace_transactions SET status='cancelled', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=? AND status='requested'`).run(row.id);
        const post = db.prepare(`SELECT title, type, author_pubkey FROM posts WHERE id=?`).get(row.post_id) as any;
        const requesterPubkey = post && post.type === 'need' ? row.seller_pubkey : row.buyer_pubkey;
        // Two people, two sentences: the requester made a request, the listing's author has a listing. (Both when they are
        // one and the same member, as a request on their own listing can't be, but a bad row must not drop a push.)
        const expiredBody = `The request for "${post?.title || 'a post'}" expired after ${REQUEST_TTL_DAYS} days without a response.`;
        const expiredData = { screen: 'post', postId: row.post_id };
        if (requesterPubkey) {
            dispatchPushNotification([requesterPubkey], 'SYSTEM', '⌛ Request Expired', expiredBody, expiredData, 'marketplace', 'market.answer');
        }
        // Not to an author who has blocked the requester: their request came with no push (engine/escrow.ts requestPost),
        // and its expiry would be one a week later (#1403 review).
        if (post?.author_pubkey && post.author_pubkey !== requesterPubkey && !(requesterPubkey && hasBlocked(post.author_pubkey, requesterPubkey))) {
            dispatchPushNotification([post.author_pubkey], 'SYSTEM', '⌛ Request Expired', expiredBody, expiredData, 'marketplace', 'market.listing');
        }
    }
    if (stale.length > 0) console.log(`🧹 Expired ${stale.length} stale marketplace request(s)`);

    // 2. Nudge buyers whose deals have been sitting in escrow — beans in limbo
    // help nobody. Re-nudges every ESCROW_NUDGE_DAYS via last_reminded_at.
    const lingering = db.prepare(`
        SELECT t.*, p.title AS post_title, p.lendable AS post_lendable, m.callsign AS seller_callsign FROM marketplace_transactions t
        LEFT JOIN posts p ON p.id = t.post_id
        LEFT JOIN members m ON m.public_key = t.seller_pubkey
        WHERE t.status='pending'
          AND t.created_at < datetime('now', ?)
          AND (t.last_reminded_at IS NULL OR t.last_reminded_at < datetime('now', ?))
    `).all(`-${ESCROW_NUDGE_DAYS} days`, `-${ESCROW_NUDGE_DAYS} days`) as any[];
    for (const row of lingering) {
        // A loan (a lendable Offer, S3) is asked about the thing, not the Beans: the borrower is the one who says it's back.
        const loan = row.post_lendable === 1;
        dispatchPushNotification(
            [row.buyer_pubkey],
            'SYSTEM',
            loan ? '⏳ Is it back?' : '⏳ Deal Awaiting Completion',
            loan ? loanNudgeBody(row.seller_callsign, row.post_title, Number(row.amount_c) > 0)
                : `"${row.post_title || 'A deal'}" has been under way for over ${ESCROW_NUDGE_DAYS} days. Release the Beans to the seller, or cancel the deal.`,
            // The deal itself, so a recurring listing's tap lands on this one (DESIGN-deals-fable §2.2, slice S4).
            { screen: 'post', postId: row.post_id, txId: row.id },
            'marketplace',
            'trade.update'
        );
        db.prepare(`UPDATE marketplace_transactions SET last_reminded_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=?`).run(row.id);
    }
    if (lingering.length > 0) console.log(`⏳ Nudged ${lingering.length} lingering escrow deal(s)`);

    // 3. Prune old activity feed entries past 30-day retention
    try {
        const pruned = pruneOldActivity(30);
        if (pruned > 0) console.log(`🌊 Pruned ${pruned} activity feed event(s) older than 30 days`);
    } catch (e) {
        console.warn('[ActivityFeed] Hygiene prune failed:', e);
    }

    // 4. The moderation notices kept for members (engine/kept-notices.ts): none older than 60 days, each member's newest 50.
    try {
        const tidied = tidyKeptNotices();
        if (tidied > 0) console.log(`🛡️ Tidied ${tidied} kept moderation notice(s) past their bounds`);
    } catch (e) {
        console.warn('[Notices] Hygiene tidy failed:', e);
    }

    // 5. The details of the pushes sent (engine/push-notices.ts): none older than 7 days, each member's newest 100.
    try {
        const tidied = tidyPushNotices();
        if (tidied > 0) console.log(`🔔 Forgot ${tidied} push notice(s) past their bounds`);
    } catch (e) {
        console.warn('[Push] Hygiene tidy of push notices failed:', e);
    }

    // 6. Retention, where the node profile's `retention` switch is on (the global node): listings nothing has changed in
    // LISTING_ARCHIVE_DAYS (90) are archived, with their photos (engine/posts.ts archiveStaleListings).
    try {
        archiveStaleListings();
    } catch (e) {
        console.warn('[Retention] Listing archive failed:', e);
    }

    // 6b. A member's copy that no device of theirs has confirmed in 14 days comes off the board (engine/copy-lease.ts).
    try {
        const off = sweepCopyLeases();
        if (off > 0) console.log(`🪧 Took ${off} copy(ies) off the board: no device of their member confirmed them in 14 days`);
    } catch (e) {
        console.warn('[Copies] Lease sweep failed:', e);
    }

    // 7. The pins that ended (engine/pins.ts): every read has already stopped treating them as pins, by the clock.
    try {
        const cleared = tidyEndedPins();
        if (cleared > 0) console.log(`📌 Cleared ${cleared} pin(s) that ended`);
    } catch (e) {
        console.warn('[Pins] Hygiene tidy failed:', e);
    }

    // 8. Someone 3 members have blocked in 30 days: one bell notice to the owners and admins, how many and never who
    // (engine/blocked-by-count.ts). The line says how many people it was about, and no name.
    try {
        const about = tellOwnersOfBlocks({ deliverPushNotices });
        if (about > 0) console.log(`🔔 Told the owners and admins of ${about} member(s) several people have blocked`);
    } catch (e: any) {
        console.warn('[Blocks] The look for the owners and admins failed:', e?.message || e);
    }
}

/** One run of the listing archive (runMarketplaceHygiene step 6), with this node's broadcast and push. */
export function archiveStaleListings(nowMs = Date.now()): ReturnType<typeof archiveStaleListingsEngine> {
    const run = archiveStaleListingsEngine(broadcast, dispatchPushNotification, nowMs);
    if (run.archived > 0 || run.photosDropped > 0) {
        console.log(`🗄️  Archived ${run.archived} listing(s) past ${profileLimits().listingArchiveDays} days without a change, `
            + `and deleted ${run.photosDropped} photo(s)${run.more ? '; more wait for the next hour' : ''}`);
    }
    return run;
}

/** One run of the events' and polls' archive (the minute's tick, after closeExpiredPolls), with this node's broadcast. */
export function archiveEndedPosts(nowMs = Date.now()): ReturnType<typeof archiveEndedPostsEngine> {
    const run = archiveEndedPostsEngine(broadcast, nowMs);
    if (run.events > 0 || run.polls > 0) {
        console.log(`🗄️  Took ${run.polls} poll(s) ${profileLimits().pollArchiveDays} days past their close off the board and the photos `
            + `off ${run.events} event(s) ${profileLimits().eventArchiveDays} days past their end: ${run.photosDropped} photo(s) deleted`
            + `${run.more ? '; more wait for the next minute' : ''}`);
    }
    return run;
}

function sweepSettledEscrowAccounts(): void {
    // Not on a standby: it moves dust into the Commons and deletes accounts, and a standby's ledger is its main server's
    // (config/node-role.ts), whose own sweep reaches it with the next copy.
    if (getNodeRole() === 'backup') return;
    // Whole hundredths (DESIGN-atomic-beans-fable.md §3): a settled escrow drains to exactly 0, so there is no dust to move
    // into the Commons; only the DELETE of a settled escrow that holds nothing stays.
    const result = db.prepare(`
        DELETE FROM accounts 
        WHERE public_key LIKE 'escrow_%' 
          AND balance_c = 0
          AND NOT EXISTS (
              SELECT 1 FROM marketplace_transactions mt 
              WHERE mt.id = SUBSTR(accounts.public_key, 8) 
                AND mt.status IN ('pending', 'requested')
          )
    `).run();
    if (result.changes > 0) {
        console.log(`🧹 Swept ${result.changes} settled escrow accounts with zero balance`);
    }
}

// ===================== WEBSOCKET =====================

export function addWsClient(ws: any): void {
    wsClients.add(ws);
    try {
        // The cached counts (communityCountsCached): every socket's greeting ran three full-table counts before. The member
        // and listing counts go to a socket that reads as a member's (`_memberFeed`, https-server.ts), and to anyone else
        // only with "Share Member Count" on (publicFiguresShownTo, risk 10): an unsigned socket is anyone's.
        const counts = communityCountsCached();
        const shown = ws._memberFeed === true ? { counts: true } : publicFiguresShownTo(null);
        ws.send(JSON.stringify({
            type: 'state_snapshot',
            ...communityInfoShown({ memberCount: counts.memberCount, postCount: counts.postCount }, shown),
            commonsBalance_c: COMMONS_BALANCE,
        }));
    } catch { /* ignore */ }
}

export function removeWsClient(ws: any): void {
    wsClients.delete(ws);
}

// The ETag version counters now live in engine/versions.ts — a dependency-free module, so that
// low-level engine code (engine/members.ts registerVisitor, for one) can bump them without
// importing state-engine and creating a cycle. Re-exported here so existing callers are unchanged.
import { bumpPostsVersion, bumpMembersVersion, bumpActivityVersion, getPostsVersion as postsVersionNow, getMembersVersion as membersVersionNow } from './engine/versions.js';
import { noteTakeoverInputsChanged } from './services/takeover-signal.js';
import { withoutOldAddresses } from './services/address-retention.js';
import type { RegistrarName } from './engine/registrar-names.js';
import { preferredAddress, reachableFromInternet } from './engine/host-kinds.js';
// Read only inside functions (getDirectoryInfo), never at load: own-addresses reads this module too.
import { mainPublicUrl } from './engine/own-addresses.js';
import { memberBadges } from './engine/local-guide.js';
import { cleanLabel, AREA_NAME_MAX } from './config/clean-label.js';
// A refusal with values in it, in English as a template literal wrote it, its sentence marked for the way out to find
// again in the member's language (member-words.ts).
const { t: tr, tn: trn } = wordsFor('en');
export { getPostsVersion, bumpPostsVersion, getMembersVersion, bumpMembersVersion, getActivityVersion, bumpActivityVersion } from './engine/versions.js';

// SRV-4: what a /ws socket without a verified member gets (see WS_AUTH_MODE in https-server.ts).
// Deny by default: only changes to the marketplace board, commons projects, decisions and
// enterprise map pins — and only as a bare `{ type }` doorbell with no payload, which is all a
// client uses them for (it re-fetches what it may see). A socket with no member's key at all gets
// only those of them it may read on this node (keylessSocketMayUse); a visitor's and a suspended
// member's, which hold a key, get them all. Everything else — messages, trades, amounts, members, profiles, announcements,
// groups — goes to member sockets only. An event scoped with `recipients` never reaches a
// socket without a member, whatever its type.
export const PUBLIC_WS_EVENTS: ReadonlySet<string> = new Set([
    'new_post', 'post_updated', 'post_removed',
    'project_created', 'project_updated', 'project_deleted',
    'decision_created', 'decision_updated', 'decision_vote_cast', 'decision_halted',
    'enterprise_location_updated', 'enterprise_wound_up',
    'state_synced',
]);

// Of PUBLIC_WS_EVENTS, the ones a socket with no member's key may still use on a node that shows visitors the
// listings and not the people (`guestListingsOnly`). There an unsigned read, or one signed by a key that is no member
// here, gets the listings' guest view. On every node the Commons decisions, projects, crowdfunds and enterprises are
// members-only (https-server.ts MEMBERS_ONLY_READS_*) or switched off, so a doorbell for one of them changes nothing
// such a socket can read and has every stranger's tab read again for nothing. `state_synced` stays: an import's counts
// don't cover every table it writes (poll votes, projects, photos go in uncounted, engine/sync.ts), so one that counted
// only groups may still have changed a listing. Only a standby imports, so the node visitors reach never sends it anyway.
const GUEST_LISTINGS_WS_EVENTS: ReadonlySet<string> = new Set(['new_post', 'post_updated', 'post_removed', 'state_synced']);

// As https-server.ts reads it, once at import: only the exact value `false` turns read auth off.
const READ_AUTH_ON = process.env.ENFORCE_READ_AUTH !== 'false';

// The listings' own doorbells. A local community's listings are its members' (Marty, 2026-09-28; https-server.ts
// PUBLIC_ONLY_ON_GUEST_LISTINGS_EXACT): a socket with no member's key reads them only where the visitors' view is on.
const LISTING_WS_EVENTS: ReadonlySet<string> = new Set(['new_post', 'post_updated', 'post_removed']);

/**
 * Whether a public doorbell (PUBLIC_WS_EVENTS) can change anything a socket with no member's key may read on this node.
 * On a node whose `guestListingsOnly` switch is on, only the listings' and state_synced (GUEST_LISTINGS_WS_EVENTS). On
 * every other node, a local community's, only state_synced: its listings are its members' (2026-09-28), and so are the
 * Commons' reads (2026-10-01). With ENFORCE_READ_AUTH=false every read is open to anyone, so every public doorbell
 * still is.
 */
function keylessSocketMayUse(type: string): boolean {
    if (!READ_AUTH_ON) return true;
    if (LISTING_WS_EVENTS.has(type)) return getProfileSwitches().guestListingsOnly;
    return GUEST_LISTINGS_WS_EVENTS.has(type);
}

export type ListingDoorbell = 'post_removed' | 'post_updated';
// The listing doorbells asked for since the last one went out, sent together once the work in hand (and any transaction
// it runs in) is done.
let listingDoorbellsDue: Set<ListingDoorbell> | null = null;

/**
 * The listings changed with no post event to say so, and every socket that gets public doorbells must hear it: a member
 * removed (their posts cancelled), an enterprise paused or winding up (the board leaves its posts out) or back, a member
 * on holiday or back, a report's suspension (their posts paused), a trade that took a listing or put it back, a peer's
 * listings. Its member-feed sockets get that change's own events (profile_updated,
 * user_pruned, a trade's) as before, and the open feed gets every event; every other socket has had none of those, and
 * its app kept the listings as they were: a bare `post_removed` (the listings went) or `post_updated` (they came back,
 * or changed) is a doorbell each app reads the listings again on (@beanpool/core livePostChange takes one with no id or
 * post for no listing). A socket with no member's key hears it only where it may read the listings: on a node with the
 * visitors' view (keylessSocketMayUse). A visitor's and a suspended member's socket, which hold a key, hear it everywhere.
 *
 * One per change, never one per post, and those asked for in the same turn go as one (each type once). Sent after the
 * work in hand, so it may be asked for inside a transaction: one that then unwinds costs a read of what is there. The
 * posts version is bumped now, so that read is never answered 304 from the copy it already holds.
 */
export function ringListingDoorbell(type: ListingDoorbell): void {
    bumpPostsVersion();
    if (listingDoorbellsDue) { listingDoorbellsDue.add(type); return; }
    listingDoorbellsDue = new Set([type]);
    setImmediate(() => {
        const due = listingDoorbellsDue ?? new Set<ListingDoorbell>();
        listingDoorbellsDue = null;
        for (const t of due) {
            const out = JSON.stringify({ type: t });
            // A socket with no member's key hears it only where it may read the listings (keylessSocketMayUse).
            const keyless = keylessSocketMayUse(t);
            for (const ws of wsClients) {
                if (ws._memberFeed || ws._openFeed) continue;
                if (!ws._memberPubkey && !keyless) continue;
                try { ws.send(out); } catch { wsClients.delete(ws); }
            }
        }
    });
}

// A2-20: the /ws feed is global — every connected member receives every broadcast.
// For privacy-sensitive events (a ledger transfer reveals who paid whom + amounts),
// pass `recipients` so the event is delivered ONLY to sockets whose verified member
// is a party. General community events (new_post, member_joined, profile_updated)
// pass no recipients and reach every member socket; sockets with no verified member
// get only PUBLIC_WS_EVENTS, as a bare doorbell, unless the operator chose the open
// feed (ENFORCE_WS_AUTH=false), where they get every event without recipients. A socket
// with no member's key at all (unsigned, or signed by a key that is no member here) gets
// only those of them it may use on this node (keylessSocketMayUse).
//
// Three things a socket's verified key decides, as for an HTTP read:
//   - `_memberPubkey`, a key that passes the act test (isNodeMember), or a visitor's (isLiveVisitor): what is sent TO
//     it as a party (`recipients`), its own messages, trades and Beans. A suspended or disabled member's socket keeps
//     this.
//   - `_visitor`, a visitor's key: of what is sent to it as a party, only what isLiveVisitor lets it read over HTTP,
//     its direct conversations and its Beans (visitorMayReceive). A group's chat, an event's chat or note, a trade: none
//     of them, even where a row from before this rule still names it.
//   - `_memberFeed`, a key that reads as a member (readsAsMember): the member feed, everything else a member socket
//     gets (community events, poll voters, the doorbells of other people's private events). A suspended or disabled
//     member's socket, while that lasts, and a visitor's get only what a stranger's gets here.
//
// `othersGetDoorbell`: a private event whose side effect everyone may see (a listing going pending, a
// completed trade on the activity feed). The recipients get the full event; every other member socket
// (and an open-feed socket) gets only `{ type }`, so its client re-fetches what it may see. Clients use
// nothing but the type of these events, so the doorbell refreshes them exactly as the payload did. Each
// is a trade's step, which changes its listing on the board (spoken for, back up, or done and gone), so
// every other socket gets the listings' doorbell for it instead (ringListingDoorbell).
//
// `ownCard`: a `profile_updated` for a member's edit of their own card (engine/members.ts updateProfile). Where profiles
// are not announced (node-profile.ts announceProfiles, off on the global node) it goes only to that member's own sockets
// and to the members who share a conversation with them (cardCircle); the versions move all the same.
//
// `listingParties`: members a public listing's own event reaches wherever they are on a node that syncs listings by area,
// besides those its rows name (listingReach): the sides of the deals a removal closed just before it (engine/posts.ts
// removePost, adminDeletePost). Never sent.
//
// Returns how many open sockets it was written to.
export interface BroadcastOptions { othersGetDoorbell?: boolean; ownCard?: boolean; listingParties?: string[] }
export function broadcast(event: any, recipients?: string[], opts?: BroadcastOptions): number {
    // A post hidden by reports (engine/auto-moderation.ts) goes in full to its author only, whatever sent it (an
    // edit, a vote, an RSVP); everyone else gets `{ type, id }`, which no app applies as a listing, so each one's
    // catch-up sync gets what it may see: the moderators the post, everyone else a removal. A member's copy the same way:
    // it names its author to its author alone (engine/event-copy.ts).
    if ((event?.type === 'new_post' || event?.type === 'post_updated') && (event.post?.hiddenByReportsAt || event.post?.shownFromHost !== undefined)) {
        const author = event.post.authorPublicKey;
        const toAuthor = typeof author === 'string' && (!recipients || recipients.includes(author)) ? deliverBroadcast(event, [author]) : 0;
        return toAuthor + deliverBroadcast({ type: 'post_updated', id: event.post.id }, recipients);
    }
    return deliverBroadcast(event, recipients, opts);
}

/**
 * What a /ws socket's verified key gets: what is sent to it as a party (`act`), only its own direct conversations and
 * Beans of that (`visitor`), and the member feed (`feed`).
 */
export interface SocketStanding { act: boolean; visitor: boolean; feed: boolean }

/**
 * A socket key's standing: act is isNodeMember or isLiveVisitor, visitor is isLiveVisitor, feed is readsAsMember (which
 * needs isNodeMember). Pass the verified key.
 */
export function socketStanding(pubkey: string): SocketStanding {
    const member = isNodeMember(pubkey);
    const visitor = !member && isLiveVisitor(pubkey);
    return { act: member || visitor, visitor, feed: member && readsAsMember(pubkey) };
}

/** Event types carrying a direct conversation's id (`conversationId`, or `conversation.id`), and a transfer's. */
const VISITOR_CHAT_EVENTS: ReadonlySet<string> = new Set(['new_message', 'message_edited', 'message_reaction', 'conversation_created', 'dm_request_updated']);

/**
 * Whether an event sent to a visitor's socket as a party is one it may have: a line, an edit, a reaction or the
 * opening of a direct conversation (a DM) it is in, a message request in one decided (engine/dm-requests.ts; the visitor
 * decides one sent to it, PR #2392 review 4355750376), or its Ignore all, every one of whose chats is a DM, or a transfer
 * of its Beans. Anything else addressed to it is not delivered: a group's chat, an event's chat, a post's update, a trade.
 * Its HTTP reads are held to the same (https-server.ts visitorsOwnRead).
 */
function visitorMayReceive(event: any): boolean {
    const type = event?.type;
    if (type === 'transaction') return true;
    const isDm = (id: unknown) => typeof id === 'string'
        && (db.prepare('SELECT type FROM conversations WHERE id = ?').get(id) as { type: string } | undefined)?.type === 'dm';
    if (type === 'dm_requests_ignored') return Array.isArray(event.conversationIds) && event.conversationIds.every(isDm);
    if (!VISITOR_CHAT_EVENTS.has(type)) return false;
    return isDm(typeof event.conversationId === 'string' ? event.conversationId : event.conversation?.id);
}

/**
 * Whether a trade's listing is visible to visitors on the board (audience_scope is NULL or 'public',
 * matching the board query in beanpool-engine posts.ts). Sockets off the member feed are rung for
 * a trade's step only when its listing is on their board.
 */
function tradeListingVisibleToVisitors(event: any): boolean {
    const postId = event?.postId ?? event?.transaction?.postId ?? event?.transaction?.post_id ?? event?.post?.id ?? event?.id;
    if (!postId || typeof postId !== 'string') return false;
    const row = db.prepare('SELECT audience_scope FROM posts WHERE id = ?').get(postId) as { audience_scope: string | null } | undefined;
    if (!row) return false;
    return row.audience_scope === null || row.audience_scope === 'public';
}

/**
 * Who hears a member's card edit where profiles are not announced (BroadcastOptions.ownCard): the member, on their other
 * devices, and everyone who shares a conversation with them (a direct one or a group's), whose chats show that card.
 */
function cardCircle(pubkey: string): Set<string> {
    const rows = db.prepare(`SELECT DISTINCT o.public_key FROM conversation_participants mine
        JOIN conversation_participants o ON o.conversation_id = mine.conversation_id
        WHERE mine.public_key = ?`).all(pubkey) as { public_key: string }[];
    return new Set([pubkey, ...rows.map(r => r.public_key)]);
}

/** Whether `pk` is an enterprise's or a community treasury's account (members.is_treasury). */
function isTreasuryKey(pk: string): boolean {
    return !!(db.prepare('SELECT 1 FROM members WHERE public_key = ? AND is_treasury = 1').get(pk));
}

/**
 * Everyone who may drive any of these enterprises, in one read: canOperateTreasury's rule for every keeper at once (a
 * bound keeper whose row is active and no visitor's, holding the switch, members.can_operate, or a node admin).
 */
function keepersOf(treasuries: string[]): Set<string> {
    if (treasuries.length === 0) return new Set();
    const rows = db.prepare(`SELECT DISTINCT o.member_pubkey AS pk, m.can_operate FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey IN (${treasuries.map(() => '?').join(', ')}) AND m.status = 'active' AND m.is_visitor = 0`)
        .all(...treasuries) as { pk: string; can_operate: number | null }[];
    return new Set(rows.filter(r => !!r.can_operate || isAdminPubkey(r.pk)).map(r => r.pk));
}

/**
 * Who a public listing's own event (new_post, post_updated, post_removed, sent to no `recipients`) reaches on a node that
 * syncs by area (the profile's `nearbyListings`; DESIGN-global-sync-by-area §2.5): a socket whose member's area
 * (member-area.ts memberAreaFor) is within the set's radius of the listing's place (as getNearbySet measures it: where
 * anyone can join, `openMembership`, from its neighbourhood, about 1.1 km across, for everyone but the members who have the place
 * exactly, engine exactPlaceReaders, who are measured from the place and visited as parties; whether a socket gets a copy
 * is a yes or no about the place, so measured from the place it located a listing to ~100 m from ~25 areas, #1965
 * deciding review B1), and the listing's parties always: its author, the member who took it, both sides of each open deal on it (asked for, or taken
 * and not yet done: a member's set ties them to it, getNearbySet) or of one a removal just closed (`extraParties`,
 * BroadcastOptions.listingParties), and an enterprise's keepers for any of them. A member near it who blocked its author
 * is not reached, as their set holds none of that author's listings (getNearbySet: the member's own list, never the
 * author's); a party is, blocked or not, as their set keeps the listings they are tied to. A member's copy goes to all
 * near it, whoever they blocked: their set holds it (engine/event-copy.ts), and a doorbell that missed the author's
 * blockers would say whose it is. The author's blockers are
 * kept from one event to the next until any write to member_blocks (blockersOfKept), so a block or an unblock holds from
 * the next one (#1812), and an author blocked by thousands costs a lookup, not a read (#1831). Every other socket gets nothing, not
 * even a doorbell (a doorbell sends an app back for every listing): one with no area, or with no member's key, among
 * them. Their apps have the newest listings and the poll. A listing with no place reaches
 * its parties alone. The place and the parties are the stored row's, so an event carrying only an id is measured as one
 * carrying the post. Everything is read once for the event (the author's blockers at most once, never once a socket);
 * each socket is then a lookup and a distance, no read.
 *
 * Null for an event that names no listing, or one not on this node: it goes as before. That is a bare doorbell for many
 * listings at once (a burst's hide, engine/burst-cleanup.ts), rare and about no one place.
 */
interface ListingReach {
    reaches: (pubkey: string | null | undefined) => boolean;
    /** The keys it reaches wherever they are, the listing's place (null with none) and the radius: what it visits. */
    parties: string[];
    place: { lat: number; lng: number } | null;
    radiusKm: number;
}
function listingReach(event: any, extraParties: string[] = []): ListingReach | null {
    const id = typeof event.post?.id === 'string' ? event.post.id : typeof event.id === 'string' ? event.id : null;
    if (!id) return null;
    const row = db.prepare('SELECT id, author_pubkey, accepted_by, lat, lng, type, audience_scope, target_group_id, event_host_lets_in, shown_from_host, shown_takes_questions FROM posts WHERE id = ?').get(id) as
        { id: string; author_pubkey: string; accepted_by: string | null; lat: number | null; lng: number | null; type: string; audience_scope: string | null; target_group_id: string | null; event_host_lets_in: number | null; shown_from_host: string | null; shown_takes_questions: number | null } | undefined;
    if (!row) return null;
    const { radiusKm } = nearbyListingsLimits();
    const placed = row.lat != null && row.lng != null;
    const deals = db.prepare("SELECT buyer_pubkey, seller_pubkey FROM marketplace_transactions WHERE post_id = ? AND status IN ('requested', 'pending')")
        .all(id) as { buyer_pubkey: string; seller_pubkey: string }[];
    const sides = [...new Set([row.author_pubkey, row.accepted_by, ...deals.flatMap(d => [d.buyer_pubkey, d.seller_pubkey]), ...extraParties])]
        .filter((k): k is string => !!k);
    const keepers = keepersOf(sides.filter(isTreasuryKey));
    const blockers = placed && (row.shown_from_host == null || row.shown_takes_questions === 1) ? blockersOfKept(row.author_pubkey) : null;
    // Where anyone can join in a minute, each member's set measures another's listing from its neighbourhood
    // (engine getNearbySet, exactPlacesFor), so its copy reaches them as their set holds it: from the neighbourhood, or
    // from the place for those who have it exactly (exactPlaceReaders). Measured from the place for everyone, which
    // sockets get a copy would place it to ~100 m from ~25 areas (#1965 deciding review C).
    const nb = placed && getProfileSwitches().openMembership ? neighbourhoodOf(row.lat!, row.lng!) : null;
    const exactReaders = nb ? exactPlaceReaders(db, row) : null;
    const reaches = (pubkey: string | null | undefined) => {
        if (!pubkey) return false;
        if (sides.includes(pubkey) || keepers.has(pubkey)) return true;
        if (!placed || blockers?.has(pubkey)) return false;
        const area = memberAreaFor(pubkey);
        const at = nb && !exactReaders!.has(pubkey) ? nb : { lat: row.lat!, lng: row.lng! };
        return !!area && engine.haversineKm(area.lat, area.lng, at.lat, at.lng) <= radiusKm;
    };
    return { reaches, parties: [...sides, ...keepers, ...(exactReaders ?? [])], place: placed ? (nb ?? { lat: row.lat!, lng: row.lng! }) : null, radiusKm };
}

// Whether a listing's push by area visits only the sockets the index finds (wsClients.reachable), not every socket. On,
// always; off only for the test that holds the two to the same recipients, and for measuring them
// (test-ws-push-index-equivalence.ts).
let listingPushIndex = true;
export function setListingPushIndex(on: boolean): void {
    listingPushIndex = on;
}
/**
 * For test-global-pins: the keys a listing's own event visits wherever they are (listingReach's parties), or null where it
 * isn't measured by area. The sockets' index looks a degree past the radius, so leaving a member who has the place exactly
 * out of the parties changes no socket today; this is how a test holds the rule that they are parties (#1965 confirmation
 * finding 2).
 */
export function listingReachParties(event: any): string[] | null {
    return listingReach(event)?.parties ?? null;
}
/** For the same test: what breaks the sockets' index's rules, and its sizes (WsClients.inspect). */
export function inspectWsClients(): ReturnType<WsClients['inspect']> {
    return wsClients.inspect();
}

/**
 * A listing's own event where anyone can join in a minute (`openMembership`, the global node): its place as stored, and
 * who has it exactly (engine exactPlaceReaders: the author, an enterprise's keepers, an event's hosts and the people let
 * in). Every other socket's copy carries its neighbourhood (neighbourhoodOf, about 1.1 km across), as their reads do (engine PostFilter.neighbourhood;
 * DESIGN-global-member-privacy-fable.md §4). The place is read from the row, so a copy read for one member (an RSVP's,
 * already rounded for them) still reaches the author exact, and their app never keeps a rounded pin to edit. Null
 * elsewhere, or for an event with no listing in it.
 */
function placeOfListingEvent(event: any): { event: any; exact: Set<string> } | null {
    if ((event?.type !== 'new_post' && event?.type !== 'post_updated') || !event.post || typeof event.post !== 'object') return null;
    if (typeof event.post.id !== 'string' || !getProfileSwitches().openMembership) return null;
    const row = db.prepare('SELECT id, lat, lng, author_pubkey, type, audience_scope, target_group_id, event_host_lets_in FROM posts WHERE id = ?')
        .get(event.post.id) as { id: string; lat: number | null; lng: number | null; author_pubkey: string; type: string; audience_scope: string | null; target_group_id: string | null; event_host_lets_in: number | null } | undefined;
    if (!row) return null;
    const post = { ...event.post };
    if (typeof post.lat === 'number' && typeof row.lat === 'number') post.lat = row.lat;
    if (typeof post.lng === 'number' && typeof row.lng === 'number') post.lng = row.lng;
    return { event: { ...event, post }, exact: exactPlaceReaders(db, row) };
}

/** A copy of a listing's event (a JSON string) with its place to the neighbourhood (placeOfListingEvent). */
function withNeighbourhood(json: string): string {
    const e = JSON.parse(json);
    // Half a place is no place (engine placeForOthers): the one coordinate there would be exact.
    const shown = e?.post ? placeForOthers(e.post.lat, e.post.lng) : null;
    if (shown) {
        e.post.lat = shown.lat;
        e.post.lng = shown.lng;
    }
    return JSON.stringify(e);
}

function deliverBroadcast(event: any, recipients?: string[], opts?: BroadcastOptions): number {
    const placed = placeOfListingEvent(event);
    if (placed) event = placed.event;
    // Each full copy below, with the place to the neighbourhood, made once (withNeighbourhood).
    const neighbourhoodCopies = new Map<string, string>();
    if (event && typeof event.type === 'string') {
        switch (event.type) {
            case 'new_post':
                bumpPostsVersion();
                if (!recipients) {
                    bumpActivityVersion();
                }
                break;
            case 'post_updated':
            case 'post_removed':
            case 'post_accepted':
            case 'transaction_requested':
            case 'transaction_rejected':
            case 'transaction_cancelled':
                bumpPostsVersion();
                break;
            case 'transaction_completed':
                bumpPostsVersion();
                bumpActivityVersion();
                break;
            case 'member_joined':
                bumpMembersVersion();
                bumpActivityVersion();
                break;
            case 'treasury_created':
                bumpMembersVersion();
                break;
            case 'profile_updated':
                bumpMembersVersion();
                bumpPostsVersion(); // Profiles affect marketplace listings (e.g., holiday mode, callsigns)
                bumpActivityVersion(); // Profile updates change member callsigns joined in activity feed
                break;
            case 'state_synced':
                bumpGroupsVersion();
                bumpPostsVersion();
                bumpMembersVersion();
                bumpActivityVersion();
                break;
            case 'user_pruned':
                bumpPostsVersion();
                bumpMembersVersion();
                bumpActivityVersion();
                // A removal clears the member's area (adminPruneUser, purgeMemberSelf): their pushes by area stop with it.
                if (typeof event.publicKey === 'string') refreshMemberAreas([event.publicKey]);
                break;
        }
    }
    // A trade's step: the sockets below that are neither its parties nor on the member feed or the open feed get the
    // listings' doorbell for it (BroadcastOptions above), only when that trade's listing is visible to visitors.
    const tradeListingPublic = (recipients && opts?.othersGetDoorbell) ? tradeListingVisibleToVisitors(event) : false;
    // The ring also moves the listings' version; a step on a listing visitors can't see still changes the board members
    // read (a dispute ruling has no other bump), or their revalidation gets a 304 and keeps the old state (#1265 4116859583).
    if (recipients && opts?.othersGetDoorbell) {
        if (tradeListingPublic) ringListingDoorbell('post_updated');
        else bumpPostsVersion();
    }
    const msg = JSON.stringify(event);
    // Every socket's key is the one spelling (https-server.ts verifyWsConnect, engine/member-key.ts), and so is every
    // key a join writes, so the socket-standing matches below are exact: a case-blind one would take an event about a
    // row an old door stored under another spelling of a member's key (member-key.ts reportMisspeltMemberKeys) for
    // news about that member.
    const joinedPubkey = event?.type === 'member_joined' && typeof event.member?.publicKey === 'string'
        ? event.member.publicKey : null;
    // Where joins are not announced (the global node, node-profile.ts announceJoins), member_joined goes to the joiner's
    // own sockets only, which it still makes member sockets below. The versions above moved all the same.
    const joinToJoinerOnly = event?.type === 'member_joined' && !getProfileSwitches().announceJoins;
    // Where profiles are not announced (the global node, node-profile.ts announceProfiles), a member's card edit goes to
    // their circle only (cardCircle). The versions above moved all the same.
    const toCircle = event?.type === 'profile_updated' && opts?.ownCard && typeof event.publicKey === 'string'
        && !getProfileSwitches().announceProfiles ? cardCircle(event.publicKey) : null;
    let doorbell: string | null = null;
    // Who voted for what in a poll goes to member sockets only (withoutPollVoters). On the open feed
    // (ENFORCE_WS_AUTH=false) a socket with no verified member gets the whole event, so its copy of the post
    // leaves the voters off and keeps the counts.
    const carriesVoters = (event?.type === 'new_post' || event?.type === 'post_updated')
        && !!event.post && typeof event.post === 'object' && 'pollVotes' in event.post;
    let withoutVoters: string | null = null;
    // Who took a listing, and its deal, go to that trade's two people only (withoutTradeParty): its author or the member
    // who took it, and an enterprise's keepers for its side. Every other socket's copy leaves them off.
    const tradePost = (event?.type === 'new_post' || event?.type === 'post_updated')
        && !!event.post && typeof event.post === 'object' && (!!event.post.acceptedBy || !!event.post.pendingTransactionId)
        ? event.post as MarketplacePost : null;
    const tradeSide = (pk: string | null | undefined): boolean => !!tradePost && (isTradeParty(tradePost, pk)
        || (!!pk && [tradePost.authorPublicKey, tradePost.acceptedBy].some(side => !!side && isTreasuryKey(side) && canOperateTreasury(pk, side))));
    let withoutParty: string | null = null;
    let withoutPartyNorVoters: string | null = null;
    // Where listings sync by area, a public listing's own event reaches only the sockets near it and its parties.
    const reach = !recipients && LISTING_WS_EVENTS.has(event?.type) && getProfileSwitches().nearbyListings ? listingReach(event, opts?.listingParties) : null;
    // The joined key's standing, asked once, and only if some socket holds that key.
    let joined: SocketStanding | undefined;
    // Whether a visitor's socket, as a party, may have this event (visitorMayReceive), asked once.
    let forVisitor: boolean | undefined;
    // Whether a socket with no member's key may use this public doorbell (keylessSocketMayUse), asked once.
    let forKeyless: boolean | undefined;
    let sent = 0;
    // A listing's push by area visits only the sockets it may reach (ws-area-index.ts), each still measured below.
    const sockets: Iterable<any> = reach && listingPushIndex ? wsClients.reachable(reach.parties, reach.place, reach.radiusKm) : wsClients;
    for (const ws of sockets) {
        // Someone who signed their connect before their membership existed (mid-join) becomes a member socket now, and a
        // visitor's socket whose row just became a member's gets the member feed. Only for a key that is a member now:
        // member_joined alone never makes one (a replaced key, whatever announced it, stays a stranger's socket).
        const joinersOwn = !!joinedPubkey && (ws._pendingMemberPubkey === joinedPubkey || ws._memberPubkey === joinedPubkey);
        if (joinersOwn) {
            joined ??= socketStanding(event.member.publicKey);
            if (joined.act) {
                wsClients.setKey(ws, event.member.publicKey);
                ws._visitor = joined.visitor;
                ws._memberFeed = joined.feed;
                ws._pendingMemberPubkey = null;
            }
        }
        if (joinToJoinerOnly && !joinersOwn) continue;
        if (toCircle && !(ws._memberPubkey && toCircle.has(ws._memberPubkey))) continue;
        if (reach && !reach.reaches(ws._memberPubkey)) continue;
        let out = msg;
        if (recipients && (!ws._memberPubkey || !recipients.includes(ws._memberPubkey))) {
            if (!opts?.othersGetDoorbell) continue;
            if (!ws._memberFeed && !ws._openFeed && (!tradeListingPublic || !PUBLIC_WS_EVENTS.has(event?.type))) continue;
            out = doorbell ??= JSON.stringify({ type: event.type });
        } else if (recipients && ws._visitor) {
            if (!(forVisitor ??= visitorMayReceive(event))) continue;
        } else if (!recipients && !ws._memberFeed && !ws._openFeed) {
            if (!PUBLIC_WS_EVENTS.has(event?.type)) continue;
            // A visitor's or a suspended member's socket holds a key, and keeps every public doorbell.
            if (!ws._memberPubkey && !(forKeyless ??= keylessSocketMayUse(event.type))) continue;
            out = doorbell ??= JSON.stringify({ type: event.type });
        } else if (!ws._memberFeed && carriesVoters) {
            out = withoutVoters ??= JSON.stringify({ ...event, post: withoutPollVoters(event.post) });
        }
        if (tradePost && (out === msg || out === withoutVoters) && !tradeSide(ws._memberPubkey)) {
            out = out === msg
                ? withoutParty ??= JSON.stringify({ ...event, post: withoutTradeParty(tradePost) })
                : withoutPartyNorVoters ??= JSON.stringify({ ...event, post: withoutTradeParty(withoutPollVoters(tradePost)) });
        }
        if (placed && out !== doorbell && !(ws._memberPubkey && placed.exact.has(ws._memberPubkey))) {
            let rounded = neighbourhoodCopies.get(out);
            if (rounded === undefined) { rounded = withNeighbourhood(out); neighbourhoodCopies.set(out, rounded); }
            out = rounded;
        }
        try {
            ws.send(out);
            if (ws.readyState === 1) sent++; // OPEN
        } catch { wsClients.delete(ws); }
    }
    // An open socket's key is asked again whenever that key's standing may have changed, so the socket gets from then on
    // what a fresh connect with that key would. A key that no longer makes a member (isNodeMember) stops being a member
    // socket for good: a prune says so outright, a re-key started for a lost or stolen phone announces profile_updated
    // for the old key (issueRekeyCode), and one completed announces member_rekeyed. A suspension and its end announce
    // profile_updated too (adminSetUserStatus, a community vote, a report's action), so a suspended member's socket stops
    // getting the member feed while it lasts and gets it again after, keeping what is sent to it throughout. Exactly that
    // key: removing a stray row under a member's key in capitals (as reportMisspeltMemberKeys tells an operator to) is
    // no news about the member, whose open app would otherwise stop getting its messages and Beans (4111765291).
    const changedKey = event?.type === 'member_rekeyed' ? event.oldPublicKey
        : event?.type === 'user_pruned' || event?.type === 'profile_updated' ? event.publicKey : null;
    if (typeof changedKey === 'string') {
        let standing: SocketStanding | undefined;
        for (const ws of wsClients) {
            if (ws._memberPubkey !== changedKey) continue;
            standing ??= event.type === 'user_pruned' ? { act: false, visitor: false, feed: false } : socketStanding(ws._memberPubkey);
            if (!standing.act) wsClients.setKey(ws, null);
            ws._visitor = standing.visitor;
            ws._memberFeed = standing.feed;
        }
    }
    return sent;
}

// ===================== DB HELPERS =====================

export function assertMemberActive(publicKey: string): void {
    if (isSyntheticAccount(publicKey)) return;
    const cleanKey = typeof publicKey === 'string' ? publicKey.trim().toLowerCase() : '';
    try {
        const invalidated = db.prepare("SELECT reason, rekeyed_to FROM invalidated_keys WHERE public_key = ? COLLATE NOCASE").get(cleanKey) as any;
        if (invalidated) {
            const rekeyDetail = invalidated.rekeyed_to ? ` and re-keyed to ${invalidated.rekeyed_to}` : '';
            throw new Error(`Device key has been invalidated (${invalidated.reason}${rekeyDetail}). Please re-enrol using your replacement device.`);
        }
    } catch (e: any) {
        if (e?.message?.includes('Device key has been invalidated')) throw e;
        // If table does not exist during early boot or mock, ignore
    }
    // The row under exactly this key, else the member's row in the one spelling keys are kept in (engine/member-key.ts).
    // Not a case-blind match, which could answer with a row a door stored under that key in capitals before that rule
    // (pruned by an operator, say) and refuse the member whose key it is.
    const statusOf = db.prepare("SELECT status FROM members WHERE public_key = ?");
    const member = (statusOf.get(publicKey) ?? statusOf.get(cleanKey)) as any;
    if (!member) throw new Error(word('Member not found'));
    if (member.status === 'disabled' || member.status === 'suspended') throw new Error(word('Account is suspended or disabled'));
    if (member.status === 'pruned') throw new Error(word('Account has been pruned'));
    if (member.status === 'completed') throw new Error(word('Enterprise has wound up — account closed'));
}



// ===================== MEMBERS =====================

export { seedGenesisMember, registerVisitor };

export function registerMember(publicKey: string, callsign: string): Member | null {
    return registerMemberEngine(broadcast, publicKey, callsign);
}

export function getMember(publicKey: string): Member | undefined {
    return getMemberEngine(db, publicKey);
}

export function getMembers(): Member[] {
    return getMembersEngine(db);
}

export function getAllMembers(): Member[] {
    return getAllMembersEngine(db);
}

/**
 * A retired empty duplicate's rows leave the directory (engine/retire-duplicate.ts): nobody lists, finds or opens one. The
 * few retired keys, read once a call.
 */
function withoutRetired(rows: DirectoryRow[]): DirectoryRow[] {
    const retired = new Set(db.prepare(`SELECT r.member_pubkey FROM retired_accounts r JOIN members m ON m.public_key = r.member_pubkey
        WHERE m.status = 'disabled'`).pluck().all() as string[]);
    return retired.size === 0 ? rows : rows.filter(r => !retired.has(r.public_key as string));
}

/** The member directory's rows, every one or those changed after a delta cursor (engine members.ts). */
export function getMemberDirectoryRows(updatedAfter?: unknown): DirectoryRow[] {
    return withoutRetired(getMemberDirectoryRowsEngine(db, updatedAfter));
}

/** The directory's rows of these members, in the order asked; with `updatedAfter`, only those changed after it (engine members.ts). */
export function getMemberDirectoryRowsByKeys(keys: string[], updatedAfter?: string): DirectoryRow[] {
    return withoutRetired(getMemberDirectoryRowsByKeysEngine(db, keys, updatedAfter));
}

/** The members whose name starts with `prefix`, shortest first, at most `limit` (engine members.ts). */
export function searchMemberDirectoryRows(prefix: string, limit: number): DirectoryRow[] {
    return withoutRetired(searchMemberDirectoryRowsEngine(db, prefix, limit));
}

// ===================== INVITE CODES =====================

export { generateInvite, adminGenerateInvite };

/** `joinerSigned`: the request carries a fresh signature by `publicKey` itself, the only way a visitor's row joins. */
export function redeemInvite(code: string, publicKey: string, callsign: string, joinerSigned = false): ReturnType<typeof redeemInviteEngine> {
    return redeemInviteEngine(broadcast, code, publicKey, callsign, joinerSigned);
}

export function redeemOfflineTicket(ticketB64: string, joinerPublicKey: string, callsign: string, joinerSigned = false): { success: boolean; error?: string; code?: string; member?: Member; alreadyMember?: boolean } {
    return redeemOfflineTicketEngine(broadcast, ticketB64, joinerPublicKey, callsign, joinerSigned);
}

/**
 * The pre-flight before a join: what the redeem would say, without spending anything. Where only admins invite (the
 * door, config/door.ts), a ticket a member made is `admins_only`, as redeemOfflineTicket refuses it.
 */
/** The check's answer: the engine's, or, in a private preview, `private_preview` with its sentence. */
export type ServerInviteCheckResult = Omit<InviteCheckResult, 'reason'> & { reason?: InviteCheckResult['reason'] | typeof PRIVATE_PREVIEW; error?: string };

export function checkInvite(codeOrTicket: string): ServerInviteCheckResult {
    const result = checkInviteEngine(db, codeOrTicket, ticketBinding);
    const raw = codeOrTicket.trim();
    // A private preview (config/private-preview.ts) redeems only an owner's or admin's invite or ticket: a code it would
    // refuse is answered as not valid, with the preview's own sentence and no inviter's name.
    if (result.valid && isPrivatePreview() && !previewAdmitsInvite(raw)) {
        return { valid: false, reason: PRIVATE_PREVIEW, error: PRIVATE_PREVIEW_MESSAGE };
    }
    if (result.valid && raw.startsWith('BP-')) {
        const ticket = verifyOfflineTicketEngine(db, raw.substring(3), ticketBinding);
        if (ticket.ok && !mayInviteHere(ticket.inviterPubkey)) return { valid: false, reason: 'admins_only' };
    }
    return result;
}

/** An invite as its maker reads it: the engine's row, and two things only this node can add. */
export interface MyInviteRead extends MyInvite {
    /** Made when this member said yes to someone's request to join: its note (`intendedFor`) is then the applicant's key, not a name. */
    forKnock: boolean;
    /** The callsign of whoever joined with it, once used. */
    usedByCallsign: string | null;
    /** The bill that went with it (engine/bills.ts WITH AN INVITE, slice B3): what for and how many Beans; absent without one. */
    bill?: { whatFor: string; amount_c: number };
}

/**
 * A member's own invites, for their eyes alone (GET /api/invite/mine/:publicKey checks the signer is the maker).
 *
 * An invite bound to a names-list entry says which entry (`namesEntryId`) only while its maker may read the names list
 * (engine/names-list.ts mayReadNamesList: an owner or admin whose role acts, asked now): with it their phone shows that
 * person's name beside the invite (Marty, 12 Nov). A maker who has since stopped being one (role revoked, changed to
 * moderator, suspended) still has the invite, to share or revoke, with `namesEntryId` null, as a plain invite has it.
 */
export function getInvitesByMember(pubkey: string): MyInviteRead[] {
    const found = getInvitesByMemberEngine(db, pubkey);
    if (found.length === 0) return [];
    const rows = mayReadNamesList(pubkey) ? found : found.map((r) => (r.namesEntryId ? { ...r, namesEntryId: null } : r));
    const knocked = new Set((db.prepare('SELECT invite_code FROM join_requests WHERE decided_by = ? AND invite_code IS NOT NULL').all(pubkey) as { invite_code: string }[])
        .map((r) => r.invite_code));
    const callsignOf = db.prepare('SELECT callsign FROM members WHERE public_key = ?');
    const joiners = new Map<string, string | null>();
    const bills = inviteBillsOf(pubkey);
    return rows.map((r) => {
        if (r.usedBy && !joiners.has(r.usedBy)) joiners.set(r.usedBy, (callsignOf.get(r.usedBy) as { callsign: string } | undefined)?.callsign ?? null);
        // The knock row is deleted 30 days after the yes (tidyKnocks, engine/knocks.ts), so a used code is told by its own
        // columns: while the row lived, redeemInvite admitted only the applicant's key to this code, so a used one has its
        // note (the applicant's key) equal to the key that used it. A re-key moves used_by and not the note, so a note that
        // is a key spelling counts too (a maker typing a whole key as a note is the one false positive). A plain invite's note
        // is the maker's own words.
        const forKnock = knocked.has(r.code)
            || (!!r.usedBy && (r.intendedFor === r.usedBy || (r.intendedFor != null && isMemberKeySpelling(r.intendedFor))));
        const bill = bills.get(r.code);
        return { ...r, forKnock, usedByCallsign: r.usedBy ? joiners.get(r.usedBy) ?? null : null, ...(bill ? { bill } : {}) };
    });
}

export function getInviteTree(rootPubkey?: string): InviteTreeNode[] {
    return getInviteTreeEngine(db, rootPubkey);
}

export type { InviteCheckResult, InviteTreeNode };

// ===================== PROFILES =====================

/**
 * The node's own account: BeanPool, which owns the curated learn channel and every channel an admin adds
 * (engine/pulse-seed.ts). It is a treasury row, so the People directory leaves it out, but it is no enterprise or project
 * (no keepers, no purpose): its profile and trust profile carry no `isTreasury`, so both apps open the profile, with its
 * channels, and not an empty enterprise page (review of #2367). Found by the same lookup its owner uses, and never
 * created here. Not `createTreasury`'s `systemCreated`: a
 * member's enterprise made without a photo passes it too (routes/treasury.ts), and so does a federation link.
 */
function nodeOwnAccountKeys(): Set<string> {
    const keys = new Set<string>();
    const beanpool = getBeanPoolPubkey();
    if (beanpool) keys.add(beanpool);
    return keys;
}

export function getProfile(publicKey: string, requesterPubkey?: string): MemberProfile | null {
    const profile = getProfileEngine(db, publicKey, requesterPubkey);
    if (profile?.isTreasury && nodeOwnAccountKeys().has(publicKey)) delete profile.isTreasury;
    return profile;
}

export function getAllProfiles(requesterPubkey?: string): MemberProfile[] {
    const profiles = getAllProfilesEngine(db, requesterPubkey);
    const own = nodeOwnAccountKeys();
    for (const profile of profiles) if (profile.isTreasury && own.has(profile.publicKey)) delete profile.isTreasury;
    return profiles;
}

/**
 * The admins' member list, a page at a time (POST /api/local/admin/data/members): the members /admin/data listed (every
 * one not pruned), oldest joined first, the key last, so the order is total and nothing a member does moves them in it.
 * A walk from the first page to the last meets each member once, and one who joins during it at the end. An inviter
 * joined before the members they brought in, so a page never names an inviter a later page holds. Each page's keys are
 * ranked on the two columns of the order first, and only those rows are read in full. `query` narrows it to a callsign
 * or key holding the words. `after` is the key the page before handed out (parseAdminMemberPageKey: null when it is not
 * one this node made), and `next` is null on the last page.
 */
export interface AdminMembersPage {
    members: Member[];
    profiles: MemberProfile[];
    stats: Record<string, { posts: number; messages: number }>;
    next: string | null;
    total: number;
}

const ADMIN_MEMBER_JOINED = "COALESCE(joined_at, '')";

export function adminMemberPageKeyOf(joinedAt: string, publicKey: string): string {
    return Buffer.from(JSON.stringify([joinedAt, publicKey])).toString('base64url');
}

export function parseAdminMemberPageKey(key: string): [string, string] | null {
    try {
        const parts = JSON.parse(Buffer.from(key, 'base64url').toString('utf8'));
        return Array.isArray(parts) && parts.length === 2 && parts.every(p => typeof p === 'string' && p.length <= 200)
            ? parts as [string, string] : null;
    } catch {
        return null;
    }
}

export function getAdminMembersPage(after: [string, string] | null, limit: number, query?: string): AdminMembersPage {
    let where = "status != 'pruned'";
    const params: unknown[] = [];
    if (query) {
        where += " AND (callsign LIKE ? ESCAPE '\\' OR public_key LIKE ? ESCAPE '\\')";
        params.push(likeContains(query), likeContains(query));
    }
    const total = db.prepare(`SELECT COUNT(*) FROM members WHERE ${where}`).pluck().get(...params) as number;
    const below = after ? ` AND (${ADMIN_MEMBER_JOINED} > ? OR (${ADMIN_MEMBER_JOINED} = ? AND public_key > ?))` : '';
    const ranked = db.prepare(`SELECT public_key, ${ADMIN_MEMBER_JOINED} AS joined FROM members WHERE ${where}${below}
        ORDER BY ${ADMIN_MEMBER_JOINED}, public_key LIMIT ?`).all(...params, ...(after ? [after[0], after[0], after[1]] : []), limit + 1) as
        Array<{ public_key: string; joined: string }>;
    // One past the page says whether another follows, so the last page hands out no cursor, even when it is full.
    const more = ranked.length > limit;
    if (more) ranked.length = limit;
    const keys = JSON.stringify(ranked.map(r => r.public_key));
    const rows = db.prepare('SELECT * FROM members WHERE public_key IN (SELECT value FROM json_each(?))').all(keys) as any[];
    const byKey = new Map(rows.map(row => [row.public_key as string, row]));
    const inOrder = ranked.flatMap(r => byKey.get(r.public_key) ?? []);
    // The profiles as getAllProfiles gives them: the photo as its URL, no contact details a reader with no key may not see.
    const viewer = contactViewerEngine(db, undefined);
    const own = nodeOwnAccountKeys();
    const profiles = inOrder.map(row => {
        const profile = rowToProfile(row);
        profile.avatar = avatarUrlOf(row.public_key, row.avatar_ref);
        if (profile.contact && !contactVisibleTo(profile.publicKey, row.contact_visibility, viewer)) profile.contact = null;
        if (profile.isTreasury && own.has(profile.publicKey)) delete profile.isTreasury;
        return profile;
    });
    const last = ranked[ranked.length - 1];
    return {
        members: inOrder.map(rowToMember),
        profiles,
        stats: getMemberStats(ranked.map(r => r.public_key)),
        next: more && last ? adminMemberPageKeyOf(last.joined, last.public_key) : null,
        total,
    };
}

/**
 * The counts the admins' screens show where they listed every member to count them (/admin/data's `counts`): members not
 * pruned, of them the community's own accounts (treasuries), those who came in through the open door ('open:<provider>'),
 * the owners among them, and their phones' platforms as the list's rows give them (each push token's platform, or unknown).
 * `notify` is the owner's count on the Members page (notifications N6): members a phone can notify, of how many, by
 * core's rule (notifyReachCount: the community's own accounts, visitors and retired duplicates are not members there).
 * A count only: it names nobody.
 */
export function getAdminMemberCounts(): { members: number; treasuries: number; people: number; doorMembers: number; owners: number; platforms: Record<string, number>; notify: NotifyReach } {
    const r = db.prepare(`SELECT COUNT(*) AS members,
            COALESCE(SUM(CASE WHEN is_treasury = 1 THEN 1 ELSE 0 END), 0) AS treasuries,
            COALESCE(SUM(CASE WHEN invited_by LIKE 'open:%' THEN 1 ELSE 0 END), 0) AS doorMembers
        FROM members WHERE status != 'pruned'`).get() as { members: number; treasuries: number; doorMembers: number };
    const live = new Set(db.prepare("SELECT public_key FROM members WHERE status != 'pruned'").pluck().all() as string[]);
    const owners = listNodeRoles().filter(role => role.role === 'owner' && live.has(role.member_pubkey)).length;
    const platformOf = new Map<string, string>();
    // Every token's platform, for the owner's count: a member counts as a phone when any one of theirs is a phone's.
    const tokenPlatformsOf = new Map<string, Array<string | null>>();
    for (const row of db.prepare('SELECT public_key, platform FROM push_tokens').all() as Array<{ public_key: string; platform: string | null }>) {
        if (row.public_key && row.platform) platformOf.set(row.public_key, row.platform.toLowerCase());
        if (row.public_key) {
            const held = tokenPlatformsOf.get(row.public_key);
            if (held) held.push(row.platform);
            else tokenPlatformsOf.set(row.public_key, [row.platform]);
        }
    }
    const reachRows = db.prepare(`SELECT m.public_key, m.status, m.is_treasury, m.is_visitor, r.member_pubkey IS NOT NULL AS retired
        FROM members m LEFT JOIN retired_accounts r ON r.member_pubkey = m.public_key WHERE m.status != 'pruned'`).all() as
        Array<{ public_key: string; status: string | null; is_treasury: number | null; is_visitor: number | null; retired: number }>;
    const notify = notifyReachCount(reachRows.map((row): NotifyReachRow => ({
        accountId: row.public_key,
        status: row.status,
        isTreasury: row.is_treasury === 1,
        isVisitor: row.is_visitor === 1,
        retired: row.retired === 1,
        tokenPlatforms: tokenPlatformsOf.get(row.public_key) ?? [],
    })));
    const platforms: Record<string, number> = { ios: 0, android: 0, web: 0, unknown: 0 };
    for (const key of live) {
        const p = platformOf.get(key) || 'unknown';
        const bucket = p === 'ios' || p === 'android' ? p : p === 'web' || p === 'pwa' ? 'web' : 'unknown';
        platforms[bucket]++;
    }
    // `people`: the one member count (countPeople), never the system account, a wallet or a treasury: the console's Home says it.
    return { ...r, people: countPeople(), owners, platforms, notify };
}

// Who may see a member's contact details: THE rule, shared by the profile page and every list that sends member
// rows (see contactVisibleTo in the engine). A route never decides it itself.
export { contactVisibleTo, publicMemberCard, type ContactViewer };

/** What contactVisibleTo needs to know about the verified signer: member or not, who added them, who they trade with. */
export function contactViewer(viewerPubkey: string | null | undefined): ContactViewer {
    return contactViewerEngine(db, viewerPubkey);
}

/**
 * The act test: a member of this node, a row that exists, isn't a visitor's and isn't pruned, for a key not invalidated
 * by a re-key (the engine's isNodeMember). Suspended and disabled members pass; a visitor's row doesn't (isLiveVisitor
 * says what it may still do). Pass the verified signer.
 */
export function isNodeMember(pubkey: string | null | undefined): boolean {
    return isNodeMemberEngine(db, pubkey);
}

/**
 * A visitor's row that still receives what is sent to it (the engine's isLiveVisitor): it replies in its own direct
 * conversations, sends Beans it holds and reads its own messages and Beans, and nothing else a key with no row can't
 * do. Pass the verified signer.
 */
export function isLiveVisitor(pubkey: string | null | undefined): boolean {
    return isLiveVisitorEngine(db, pubkey);
}

/**
 * The member row `publicKey` acts with here: its row, unless that row is a visitor's (isVisitorKey), which acts as a key
 * with no row does. For a write whose "is there a member" test refuses a key with no row, so that a visitor is refused
 * it in the same words. Pass the verified signer.
 */
export function getActingMember(publicKey: string): Member | undefined {
    const member = getMember(publicKey);
    return member && !isVisitorKey(publicKey) ? member : undefined;
}

/**
 * The read test, for what only members may read: isNodeMember (which a visitor's row fails), and not suspended or
 * disabled (the engine's readsAsMember). Pass the verified signer.
 */
export function readsAsMember(pubkey: string | null | undefined): boolean {
    return readsAsMemberEngine(db, pubkey);
}

/** Passes the gated-read gate: isNodeMember (the engine's passesReadGate). Pass the verified signer. */
export function passesReadGate(pubkey: string | null | undefined): boolean {
    return passesReadGateEngine(db, pubkey);
}

/**
 * May bring someone in (an invite, an offline ticket, an answer to a knock): isNodeMember, for a key in the one spelling
 * (the engine's mayBringSomeoneIn). Pass the verified signer, or the maker a code names.
 */
export function mayBringSomeoneIn(pubkey: string | null | undefined): boolean {
    return mayBringSomeoneInEngine(db, pubkey);
}

/** A visitor's row, not a member's (the engine's isVisitorKey; members.is_visitor). */
export function isVisitorKey(pubkey: string | null | undefined): boolean {
    return isVisitorKeyEngine(db, pubkey);
}

/** Has already joined, for the doors: a member row that isn't a visitor's, or a closed one (the engine's alreadyJoined). */
export function alreadyJoined(pubkey: string | null | undefined): boolean {
    return alreadyJoinedEngine(db, pubkey);
}

/** A key a re-key replaced, pending or completed (the engine's isInvalidatedKey, which ignores case). Pass the verified signer. */
export function isInvalidatedKey(pubkey: string | null | undefined): boolean {
    return isInvalidatedKeyEngine(db, pubkey);
}

/**
 * A key whose account here was closed: its member row is 'pruned', written by a removal (adminPruneUser) or by the
 * member deleting their own account (purgeMemberSelf). Ignores case, as isInvalidatedKey does: the signature check
 * forgives it, and the member table keeps lower-case hex. False for a key with no row. Pass the verified signer.
 */
export function isClosedAccountKey(pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    return !!engine.prepared(db, "SELECT 1 FROM members WHERE public_key IN (?, ?) AND status = 'pruned'").get(pubkey, pubkey.toLowerCase());
}

/**
 * An account its owner deleted (purgeMemberSelf, which sets members.deleted_by_owner_at): a member's own Delete account, a
 * removed member's, or a visitor's for its own row (Marty's card removed-member-delete, 2026-09-27). Its row stays
 * 'pruned' for good: a reinstate proposal is refused and a reinstate vote already open closes without doing anything
 * (decisions-engine.ts), and setUserStatusRow never makes it anything else. They rejoin with a new invite, under a new
 * key. Ignores case, as isClosedAccountKey does. False for a key with no row.
 */
export function isDeletedByOwner(pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    return !!db.prepare('SELECT 1 FROM members WHERE public_key IN (?, ?) AND deleted_by_owner_at IS NOT NULL').get(pubkey, pubkey.toLowerCase());
}

/** The answer to bringing back an account its owner deleted (isDeletedByOwner), in the words the apps show. */
export const OWNER_DELETED_REFUSAL = word('This account was deleted by its owner; they can rejoin with a new invite');

/**
 * purgeMemberSelf's answer to an account the community closed that still has a deal in escrow or a payment between
 * communities in flight: its key can't close either (the signature middleware refuses it), so the words say who can.
 */
const CLOSED_ACCOUNT_DEAL_UNDER_WAY = 'This account can’t be erased while a deal or a payment between communities is still under way. Once the other member or an admin closes it, it can be.';

export function updateProfile(publicKey: string, update: any): MemberProfile | null {
    return updateProfileEngine(broadcast, publicKey, update);
}

// Per-node callsign availability (case-insensitive). Pure read — re-exported as-is
// for the /api/members/callsign-available endpoint and any caller that needs it.
export { isCallsignAvailable };

// ===================== TRUST STATS =====================

/**
 * Calculates trust metrics for a member used by the dynamic credit formula.
 * Excludes escrow system wallets and self-transactions.
 */
export function getMemberTrustStats(publicKey: string): TrustStats {
    return engine.getMemberTrustStats(db, publicKey);
}

export function runWashTradingAnalysis(): WashAnalysis {
    return engine.runWashTradingAnalysis(db);
}

export function getWashTradingEnforcement(): WashAnalysis {
    return engine.getWashTradingEnforcement(db);
}

export function clearWashTradingCache() {
    engine.clearWashTradingCache(db);
}

/** Whether initStateEngine has set the wash analysis's take-over hook (once a process). */
let washTakeoverHooked = false;

/**
 * The wash analysis's first refresh, in the background, once the server listens (index.ts), on a node with Beans on: so
 * the first floor read finds one landed rather than working one out in one go (engine trust.ts getWashTradingEnforcement).
 * Where Beans are off nothing reads a floor that has trades in it. Resolves when it has landed, or not.
 */
export function startWashTradingRefreshAtBoot(): Promise<void> | null {
    if (!getProfileSwitches().beans) return null;
    return engine.refreshWashTradingInBackground(db);
}

/** How many complete wash analyses have run for the node's database, by any path (a test counts them). */
export function washAnalysisCount(): number {
    return engine.washAnalysisCount(db);
}

function qualifiedTradeValue(publicKey: string): number {
    return engine.qualifiedTradeValue(db, publicKey);
}

/**
 * Returns the full trust profile for a member: stats, floor, ceiling, and tier.
 * Incorporates any pre-seeded earned_credit from admin genesis invites.
 */
export function getMemberTrustProfile(publicKey: string): {
    stats: TrustStats;
    floor: number;
    tier: TierInfo;
    earnedCredit: number;
    grantedCredit: number;
    knownGrant: number;
    roomHeld: number;
    otherAllowance: number;
    qualifiedValue: number;
    avgRating: number;
    reviewCount: number;
    activated: boolean;
    knownFrozen: boolean;
    creditFrozen: boolean;
    tierCredit: number;
} {
    return engine.getMemberTrustProfile(db, publicKey);
}

// ===================== TRUST PROFILE (VIEWER-AWARE) =====================

export interface TradeRiskAssessment {
    band: 'green' | 'yellow' | 'red';
    headline: string;
    reasons: string[];
    tips: string[];
}

/**
 * Shared safety verdict used by the Trust Profile and (later) the at-trade
 * accept/confirm gate, so badge / profile / gate all agree. Friction scales
 * with risk: invisible for trusted circles, explicit caution for someone new with no record.
 * See docs/trust-profile-and-trade-safety.md §4.
 */
export function assessTradeRisk(s: {
    tier: TierInfo;
    tradeCount: number;
    completionRate: number | null;
    completedDeals: number; // marketplace deals only; tradeCount also counts direct payments
    fellThroughDeals: number; // cancelled after both sides agreed: a request withdrawn or never answered is no fault of theirs
    mutualCount: number; // connections in common by the four-way rule (getTrustProfileForViewer); one-way rows never count
    priorTradesWithViewer: number;
    wardsCount: number;
    ageDays: number;
}): TradeRiskAssessment {
    const reasons: string[] = [];
    const meetingTips = [
        'Meet somewhere public the first time.',
        "Don't share your home address until you've met.",
        'Tell a friend where and when you\'re meeting.',
    ];

    // Poor completion history is a caution regardless of other signals: under half completed, once 4 agreed deals have ended.
    const endedDeals = s.completedDeals + s.fellThroughDeals;
    const poorCompletion = endedDeals >= 4 && s.completedDeals * 2 < endedDeals;

    // 🟢 In your circle — invisible friction.
    if (s.priorTradesWithViewer > 0) {
        reasons.push(`You've completed ${s.priorTradesWithViewer} trade${s.priorTradesWithViewer === 1 ? '' : 's'} with them before.`);
        if (s.mutualCount > 0) reasons.push(`You share ${s.mutualCount} connection${s.mutualCount === 1 ? '' : 's'}.`);
        return { band: 'green', headline: "You've traded together before", reasons, tips: [] };
    }
    if (s.mutualCount >= 1 && !poorCompletion) {
        reasons.push(`You share ${s.mutualCount} connection${s.mutualCount === 1 ? '' : 's'} — someone you know can speak for them.`);
        if (s.tradeCount > 0) reasons.push(`${s.tradeCount} completed trade${s.tradeCount === 1 ? '' : 's'} on record.`);
        return { band: 'green', headline: 'In your circle', reasons, tips: [] };
    }

    // Established member with a clean record, just no overlap with you yet.
    const established = s.tier.name !== 'Newcomer' && s.tradeCount >= 5
        && (s.completionRate === null || s.completionRate >= 0.8);
    if (established && !poorCompletion) {
        reasons.push(`Established member — ${s.tradeCount} completed trades.`);
        reasons.push('No connections in common with you yet.');
        return { band: 'green', headline: 'Established member', reasons, tips: [] };
    }

    // New with no record, or a poor track record → explicit caution + tips. Being new is not a fault, so that one is
    // 'yellow' (amber on screen); 'red' is kept for a poor record.
    const brandNew = s.tradeCount === 0 && s.ageDays < 14;
    if (brandNew || poorCompletion) {
        if (poorCompletion) {
            reasons.push(`Only ${Math.floor((s.completedDeals / endedDeals) * 100)}% of their trades completed.`);
        } else {
            reasons.push('New member with no completed trades yet.');
        }
        // A poor record reaches here with connections in common too (they never make it "In your circle").
        if (s.mutualCount === 0) reasons.push('No connections in common with you.');
        return poorCompletion
            ? { band: 'red', headline: 'Take normal precautions', reasons, tips: meetingTips }
            : { band: 'yellow', headline: 'New here — take normal precautions', reasons, tips: meetingTips };
    }

    // 🟡 New to you — a real but limited record, no shared connections.
    reasons.push(`${s.tradeCount} completed trade${s.tradeCount === 1 ? '' : 's'} on record.`);
    if (s.completionRate !== null) reasons.push(`${Math.round(s.completionRate * 100)}% completion rate.`);
    reasons.push('No connections in common with you yet.');
    return { band: 'yellow', headline: 'New to you', reasons, tips: [] };
}

/**
 * A member's last-active time as served to anyone but the member themself: the UTC day only.
 *
 * Secret ballots (answer I): the live tally and the per-vote broadcast say WHEN a vote landed, and every
 * signed write stamps last_active_at, so a millisecond timestamp would let anyone match a vote to its voter.
 * A day is still enough to say "active today". The member sees their own exact time. Server-side checks
 * (turnout, lead inactivity) read the column directly and are unaffected.
 */
export function lastActiveForViewer(iso: string | null | undefined, subjectPubkey: string, viewerPubkey?: string | null): string | null {
    if (!iso) return null;
    if (viewerPubkey && viewerPubkey === subjectPubkey) return iso;
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return null;
    return `${new Date(t).toISOString().slice(0, 10)}T00:00:00.000Z`;
}

export interface ViewerTrustProfile {
    publicKey: string;
    callsign: string;
    joinedAt: string | null;
    lastActiveAt: string | null;
    tier: TierInfo;
    earnedCredit: number; // pre-existing: returned by getTrustProfileForViewer but was missing from this interface
    stats: TrustStats; // tradeCount, uniquePartners, ageDays
    completionRate: number | null;
    completedTrades: number;
    cancelledTrades: number;
    wardsCount: number; // how many people trust them as a recovery guardian
    // Friends both ways with the viewer and friends both ways with the target (four rows), at most 12, callsign order.
    mutualConnections: { publicKey: string; callsign: string; avatarUrl: string | null }[];
    mutualCount: number; // mutualConnections.length: the same four-way rule, never a one-way count
    priorTradesWithViewer: number;
    vouchedInBy: {
        kind: 'member' | 'founder' | 'card';
        publicKey: string | null; // set only for kind 'member'
        callsign: string | null;  // set only for kind 'member'
        avatarUrl: string | null;
        tier: string | null;
        role: 'owner' | 'admin' | null; // the inviter's node role now, for kind 'member'; null otherwise
    } | null;
    /**
     * How many people this member brought in (members whose invited_by is this member: the first level of GET
     * /api/invite/tree?root=), for an owner or admin of this node and for the member themself; absent for anyone else.
     */
    broughtIn?: number;
    /**
     * The button an owner or admin sees on someone else's profile, following that person's state (engine/vouchers.ts
     * profileVoucherButton; invites-vouching I4): Add to the names list, Make a voucher, or Voucher · n left. Absent for anyone else.
     */
    voucherButton?: ProfileVoucherButton;
    /** The member's own "Show who invited me to other members" switch, to the member themself only. */
    inviterShown?: boolean;
    risk: TradeRiskAssessment;
    /**
     * The member's badges (slice K8): `['local-guide']` for a Local guide (engine/local-guide.ts), else `[]`. Worked out as it
     * is read; a badge gates nothing.
     */
    badges: string[];
    /**
     * Present, and true, only for an enterprise's or a project's key: the phone's profile screen reads this trust profile
     * and replaces itself with the enterprise page on it (MemberProfile.isTreasury, slice E0). A member's has no such key,
     * nor has the node's own BeanPool account (nodeOwnAccountKeys).
     */
    isTreasury?: true;
}

/**
 * "Invited by" — who brought this member in (DESIGN-invites-vouching-review-fable.md §3 ask 2, slice I3).
 *
 * Every member inviter is returned by name, whatever node role they hold, with that role (`owner`, `admin` or null), so
 * invitations carry accountability: bringing someone in puts your name on their profile and makes you a reachable
 * reference if a trade goes wrong. An owner or an admin is no exception: owner tags are on profiles already, and "invited
 * by the system admin" named nobody while every member an owner invited read it. Two kinds name no person:
 *  - `founder`: the member the community began with (invited_by 'genesis');
 *  - `card`: a seed invite made under the node password (invite_codes.issued_by 'owner:password', routes/community.ts):
 *    an owner made it, and no key says which one. A seed invite made under an owner's or admin's key hangs off that
 *    person (adminGenerateInvite's `created_by`), so it names them as kind `member`.
 * Anyone else (no inviter, an open door's `open:<provider>`, a key with no member row here) is null.
 *
 * Who may read it is getTrustProfileForViewer's (viewerSeesInviterOf): this names the inviter whatever the switch says.
 */
export function resolveVouchedInBy(targetPubkey: string): ViewerTrustProfile['vouchedInBy'] {
    const member = getMember(targetPubkey);
    const inviterKey = member?.invitedBy;
    if (!inviterKey || inviterKey === targetPubkey) return null;

    if (inviterKey === 'genesis') {
        return { kind: 'founder', publicKey: null, callsign: null, avatarUrl: null, tier: null, role: null };
    }
    // invite_code is the code as the joiner typed it (redeemInvite matches it without case); the codes are made in capitals.
    const code = member?.inviteCode;
    if (code) {
        const issued = (db.prepare('SELECT issued_by FROM invite_codes WHERE code IN (?, UPPER(?))').get(code, code) as { issued_by: string | null } | undefined)?.issued_by;
        if (issued === 'owner:password') {
            return { kind: 'card', publicKey: null, callsign: null, avatarUrl: null, tier: null, role: null };
        }
    }
    const inviter = getMember(inviterKey);
    if (!inviter || isVisitorKey(inviterKey)) return null;
    const role = nodeRoleOf(inviterKey);
    return {
        kind: 'member',
        publicKey: inviterKey,
        callsign: inviter.callsign,
        avatarUrl: avatarUrlOf(inviter.publicKey, inviter.avatarRef),
        tier: getMemberTrustProfile(inviterKey).tier.name,
        role: role === 'owner' || role === 'admin' ? role : null,
    };
}

/** Whether `viewer` is an owner or admin of this node whose role acts (isNodeAdmin, owners included). */
function seesWhoInvitedWhom(viewer: string | null | undefined): boolean {
    return !!viewer && isNodeAdmin(viewer);
}

/** A member's own "Show who invited me to other members" (members.inviter_shown): on unless they switched it off. */
export function inviterShownOf(publicKey: string): boolean {
    const row = db.prepare('SELECT inviter_shown FROM members WHERE public_key = ?').get(publicKey) as { inviter_shown: number | null } | undefined;
    return !row || row.inviter_shown === null || Number(row.inviter_shown) !== 0;
}

/**
 * Whether `viewer` reads who invited `target`: always the target themself, an owner or admin of this node, and the
 * inviter; any other member only while the target's switch is on (inviterShownOf). A caller with no signed viewer is
 * any other member (the routes that call this refuse such a caller first).
 */
export function viewerSeesInviterOf(viewer: string | null | undefined, target: string, inviterKey: string | null | undefined): boolean {
    if (viewer && viewer === target) return true;
    if (viewer && inviterKey && viewer === inviterKey) return true;
    if (seesWhoInvitedWhom(viewer)) return true;
    return inviterShownOf(target);
}

/**
 * viewerSeesInviterOf for many targets at once (the invite tree): the viewer's role and the switched-off members read
 * once, not once per member.
 */
export function inviterVisibilityFor(viewer: string | null | undefined): (target: string, inviterKey: string | null | undefined) => boolean {
    if (seesWhoInvitedWhom(viewer)) return () => true;
    const hidden = new Set((db.prepare('SELECT public_key AS pk FROM members WHERE inviter_shown = 0').all() as { pk: string }[]).map(r => r.pk));
    return (target, inviterKey) => !hidden.has(target) || (!!viewer && (viewer === target || (!!inviterKey && viewer === inviterKey)));
}

/** How many people `publicKey` brought in: the first level of their branch of the invite tree (getInviteTree). */
function broughtInCount(publicKey: string): number {
    return (db.prepare('SELECT COUNT(*) AS n FROM members WHERE invited_by = ? AND public_key != ?').get(publicKey, publicKey) as { n: number }).n;
}

export const INVITER_SHOWN_MEMBERS_ONLY_MESSAGE = word('Only a member of this community chooses who sees who invited them.');

/** A member's "Show who invited me to other members", their own (PUT /api/profile/privacy). A member's alone. */
export function setInviterShown(publicKey: string, shown: boolean): void {
    if (!isNodeMember(publicKey)) throw new Error(INVITER_SHOWN_MEMBERS_ONLY_MESSAGE);
    db.prepare('UPDATE members SET inviter_shown = ? WHERE public_key = ?').run(shown ? 1 : 0, publicKey);
}

/**
 * Assembles the viewer-aware Trust Profile for `targetPubkey` as seen by
 * `viewerPubkey`. Aggregate signals are public; identities are graduated —
 * only connections in common are named: members who are friends both ways with
 * the viewer AND friends both ways with the target (all four friend rows).
 * See docs/trust-profile-and-trade-safety.md §2.
 */
export function getTrustProfileForViewer(viewerPubkey: string, targetPubkey: string): ViewerTrustProfile | null {
    const member = getMember(targetPubkey);
    if (!member) return null;

    const { stats, tier, earnedCredit } = getMemberTrustProfile(targetPubkey);

    // Completion rate — completed vs cancelled marketplace deals.
    const compRow = db.prepare(`
        SELECT
            SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
            SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled,
            SUM(CASE WHEN status = 'cancelled' AND EXISTS (
                SELECT 1 FROM transactions h WHERE h.to_pubkey = 'escrow_' || mt.id
            ) THEN 1 ELSE 0 END) as fellThrough
        FROM marketplace_transactions mt
        WHERE buyer_pubkey = ? OR seller_pubkey = ?
    `).get(targetPubkey, targetPubkey) as any;
    const completedTrades = compRow?.completed || 0;
    const cancelledTrades = compRow?.cancelled || 0;
    // Agreed and then cancelled: Beans were held for it, and the Ledger keeps that row for good (the escrow account itself is
    // swept). A request nobody answered or its maker withdrew is 'cancelled' too, but never held any. A free deal holds
    // none either, so one that fell through is not counted.
    const fellThroughDeals = compRow?.fellThrough || 0;
    const totalResolved = completedTrades + cancelledTrades;
    const completionRate = totalResolved > 0 ? completedTrades / totalResolved : null;

    const wardsCount = 0;

    // Connections in common: F counts only when V↔F and F↔T are both friendships both ways (V→F, F→V, F→T, T→F).
    // A friend row is one-way and needs nobody's consent, so trusting one row on either side made this a probe and a
    // forgery: a viewer who added everyone read the target's list by name, and a target who added everyone looked
    // "in your circle" to every viewer. With all four rows, the viewer's only probes are people who chose the viewer,
    // nothing the target adds alone counts, and every edge shown was chosen by both its ends. A member who turned off
    // "show me as a connection in common" (SHOW_AS_CONNECTION_PREF) is never F. A block takes the trust out of the
    // blocker's row to the blocked member for every reader but the blocked member; the row stays so their reads don't
    // change: F is not counted on T's profile when F has blocked T, nor for V when V has blocked F. T's block of F does
    // not hide F from T's profile: that would hand any blocked member a probe (F's friend reads T and watches F leave).
    // mutualCount and the risk band read this same list. See docs/trust-profile-and-trade-safety.md §2.
    const mutualConnections = (viewerPubkey && viewerPubkey !== targetPubkey)
        ? (db.prepare(`
            SELECT m.public_key as publicKey, m.callsign, m.avatar_ref as avatarRef
            FROM friends vf
            JOIN friends fv ON fv.owner_pubkey = vf.friend_pubkey AND fv.friend_pubkey = vf.owner_pubkey
            JOIN friends ft ON ft.owner_pubkey = vf.friend_pubkey AND ft.friend_pubkey = ?
            JOIN friends tf ON tf.owner_pubkey = ? AND tf.friend_pubkey = vf.friend_pubkey
            JOIN members m ON m.public_key = vf.friend_pubkey
            WHERE vf.owner_pubkey = ?
              AND vf.friend_pubkey != ? AND vf.friend_pubkey != ?
              AND NOT EXISTS (SELECT 1 FROM member_preferences p
                               WHERE p.public_key = vf.friend_pubkey AND p.pref_key = '${SHOW_AS_CONNECTION_PREF}' AND p.pref_value = 'false')
              AND NOT EXISTS (SELECT 1 FROM member_blocks b WHERE b.owner_pubkey = vf.friend_pubkey AND b.blocked_pubkey = ?)
              AND NOT EXISTS (SELECT 1 FROM member_blocks b WHERE b.owner_pubkey = ? AND b.blocked_pubkey = vf.friend_pubkey)
            ORDER BY m.callsign COLLATE NOCASE
            LIMIT 12
        `).all(targetPubkey, targetPubkey, viewerPubkey, viewerPubkey, targetPubkey, targetPubkey, viewerPubkey) as any[]).map(r => ({
            publicKey: r.publicKey,
            callsign: r.callsign,
            avatarUrl: avatarUrlOf(r.publicKey, r.avatarRef)
        }))
        : [];
    const mutualCount = mutualConnections.length;

    // Prior direct/marketplace trades between viewer and target.
    let priorTradesWithViewer = 0;
    if (viewerPubkey && viewerPubkey !== targetPubkey) {
        const priorRow = db.prepare(`
            SELECT (
                SELECT COUNT(*) FROM transactions
                WHERE ((from_pubkey = ? AND to_pubkey = ?) OR (from_pubkey = ? AND to_pubkey = ?))
                AND from_pubkey NOT LIKE 'escrow_%' AND to_pubkey NOT LIKE 'escrow_%'
                AND from_pubkey != 'SYSTEM' AND to_pubkey != 'SYSTEM'
            ) + (
                SELECT COUNT(*) FROM marketplace_transactions
                WHERE status = 'completed'
                AND ((buyer_pubkey = ? AND seller_pubkey = ?) OR (buyer_pubkey = ? AND seller_pubkey = ?))
            ) as count
        `).get(viewerPubkey, targetPubkey, targetPubkey, viewerPubkey,
               viewerPubkey, targetPubkey, targetPubkey, viewerPubkey) as any;
        priorTradesWithViewer = priorRow?.count || 0;
    }

    // "Invited by" — who brought this member in, by name whatever their role (resolveVouchedInBy). A member who switched
    // "Show who invited me to other members" off (inviter_shown 0) has it left out for a plain member; the member
    // themself, an owner or admin, and the inviter still read it (viewerSeesInviterOf, I3).
    // Where invites are off (the global node, config/node-profile.ts) nobody brought anybody in, and neither line shows:
    // a member there came through the open door, and a row from before the switch names nobody to anyone (I3 STOP rule).
    const invitesOn = getProfileSwitches().invites;
    const vouchedInBy = invitesOn && viewerSeesInviterOf(viewerPubkey, targetPubkey, member.invitedBy) ? resolveVouchedInBy(targetPubkey) : null;
    // "Brought in n people ›": for an owner or admin of this node, and for the member on their own profile (I3).
    const isSelf = !!viewerPubkey && viewerPubkey === targetPubkey;
    const broughtIn = invitesOn && (isSelf || seesWhoInvitedWhom(viewerPubkey)) ? broughtInCount(targetPubkey) : undefined;
    // The names-list / voucher button: for an owner or admin only, on another member's profile (I4).
    const voucherButton = profileVoucherButton(viewerPubkey, targetPubkey) ?? undefined;

    const risk = assessTradeRisk({
        tier,
        tradeCount: stats.tradeCount,
        completionRate,
        completedDeals: completedTrades,
        fellThroughDeals,
        mutualCount,
        priorTradesWithViewer,
        wardsCount,
        ageDays: stats.ageDays,
    });

    return {
        publicKey: targetPubkey,
        callsign: member.callsign,
        joinedAt: member.joinedAt || null,
        lastActiveAt: lastActiveForViewer(member.lastActiveAt, targetPubkey, viewerPubkey),
        tier,
        earnedCredit,
        stats,
        completionRate,
        completedTrades,
        cancelledTrades,
        wardsCount,
        mutualConnections,
        mutualCount,
        priorTradesWithViewer,
        vouchedInBy,
        risk,
        badges: memberBadges(targetPubkey),
        ...(broughtIn !== undefined ? { broughtIn } : {}),
        ...(voucherButton ? { voucherButton } : {}),
        ...(isSelf ? { inviterShown: inviterShownOf(targetPubkey) } : {}),
        ...(member.isTreasury && !nodeOwnAccountKeys().has(targetPubkey) ? { isTreasury: true as const } : {}),
    };
}

// ===================== LEDGER =====================

/**
 * A member's balance answer (GET /api/ledger/balance and every reader of it). Every money figure is whole hundredths of a
 * Bean, named `*_c` on the wire (@beanpool/core hundredths.ts): the apps check each with isHundredths and show "—" for
 * anything else.
 */
export interface BalanceAnswer {
    balance_c: number; floor_c: number; usableFloor_c: number; knownGrant_c: number; roomHeld_c: number; liveOffers: number;
    frozen: boolean; knownFrozen: boolean; creditFrozen: boolean; tier: TierInfo; tierCredit_c: number; earnedCredit_c: number;
    commonsBalance_c: number; activated: boolean; canOperate: boolean; keeperOf: string[]; isTreasury: boolean; nodeRole: MemberNodeRole | null;
}

export function getBalance(publicKey: string): BalanceAnswer {
    const { floor, tier, tierCredit, earnedCredit, activated, knownGrant, roomHeld, knownFrozen, creditFrozen } = getMemberTrustProfile(publicKey);
    // Whole hundredths as the ledger holds them: no rounding to do.
    const balance = ledger.getAccount(publicKey).balance_c;
    const liveOffers = liveOfferCount(publicKey);
    const isTreasury = !!(db.prepare("SELECT is_treasury FROM members WHERE public_key = ?").get(publicKey) as any)?.is_treasury;
    const effectiveFloor = isTreasury ? getEnterpriseUnderlyingFloor(publicKey).floor : floor;
    const uFloor = usableFloor(publicKey);
    return {
        balance_c: balance,
        floor_c: effectiveFloor,
        usableFloor_c: uFloor,
        // The known floor's part of the limit (community modes slice 4): a first shared Offer opens all of it. 0 elsewhere.
        knownGrant_c: isTreasury ? 0 : knownGrant,
        // The credit line a voucher's vouch or a member's gift gave them (amend2 §6): like the known grant, one live offer
        // opens all of it once shared (core usableAllowance `shared`, Marty 5 Dec 2026). 0 elsewhere.
        roomHeld_c: isTreasury ? 0 : roomHeld,
        liveOffers,
        frozen: balance < uFloor,
        // knownFrozen / creditFrozen: the community's admins froze this member's known floor (an exception,
        // config/known-floor.ts) / their whole line (adminSetCreditFrozen, the manager's "Freeze"). Not `frozen` above,
        // which is the spend-freeze below the usable floor: the app tells the member the admins froze the line.
        knownFrozen: !isTreasury && knownFrozen,
        creditFrozen: !isTreasury && creditFrozen,
        tier,
        // tierCredit: the credit `tier` is read from (earned + granted, never the known grant, so a confirmed
        // member's limit is higher than it; a freeze doesn't move it): the apps' trust figure, so the Levels card reads
        // the same level as the badge (memberLevel in @beanpool/core).
        tierCredit_c: tierCredit,
        earnedCredit_c: earnedCredit,
        commonsBalance_c: COMMONS_BALANCE,
        // activated: has a credit line at all (earned/granted/known) — a brand-new member is false.
        activated,
        // canOperate: this member is a keeper of SOMETHING — a coarse "show the steward layer at all"
        // flag. Never gate a specific enterprise's controls on it (#106); use keeperOf below.
        canOperate: canOperate(publicKey),
        // keeperOf: the enterprises this member may actually drive. The Commons tab renders operate
        // controls only on these cards — a control you can't use shouldn't be drawn.
        keeperOf: keeperOf(publicKey),
        // isTreasury: this account IS a community treasury (the Commons' trading face), not a person.
        isTreasury,
        // nodeRole: explicit owner/admin role (docs/admin-surface.md §1, §5; docs/the-commons.md §9.2).
        nodeRole: nodeRoleOf(publicKey),
    };
}

/**
 * A2-1 fix — re-sync the in-memory LedgerManager from the `accounts` table.
 *
 * The in-memory ledger is the source of truth for balance reads + floor checks
 * (getBalance, transfer), and `transfer` writes the in-memory balance back to the
 * DB. Crowdfund pledge/refund paths in db.ts mutate `accounts.balance_c` with raw
 * SQL OUTSIDE the ledger; without this resync the in-memory ledger goes stale and
 * the next `transfer()` clobbers the DB with the stale (pre-mutation) value,
 * erasing the debit → unbacked credit. Registered as db.ts's balance-mutation
 * hook in initStateEngine so it fires after every such mutation regardless of the
 * caller (route, test, or future code).
 *
 * Reloads only the ledger account balances (mirrors the boot + importRemoteState
 * reloads). COMMONS_BALANCE is deliberately NOT reseeded here: any pledge from a
 * closed account already moved to the Commons in memory via moveToCommons
 * (closedPledgeToCommons), and reseeding from the DB could roll back in-memory
 * demurrage not yet persisted.
 */
export function reconcileLedgerFromDb(): void {
    const accounts = db.prepare("SELECT public_key as id, balance_c, last_demurrage_epoch as lastDemurrageEpoch FROM accounts").all() as any[];
    ledger.loadState(accounts);
}


/**
 * The offboarding wizard's gift out of a removal the community voted for (member-wizards.ts executeOffboard; removal by vote
 * S3, design §2 row 5): an admin settles the Beans of a member who waits out that removal's grace window paused
 * ('disabled'), so the sender is not active. Only that: the admin's own signature (offboardOverride), a member a passed
 * removal holds, and no key waiting on a re-key.
 */
function isGiftOutOfARemoval(from: string, auth?: { signer: string; offboardOverride?: boolean }): boolean {
    if (!auth?.offboardOverride || !auth.signer) return false;
    if (!(auth.signer === 'owner:password' || isNodeAdmin(auth.signer) || isNodeOwner(auth.signer))) return false;
    if ((db.prepare('SELECT status FROM members WHERE public_key = ?').get(from) as { status?: string } | undefined)?.status !== 'disabled') return false;
    if (db.prepare('SELECT 1 FROM invalidated_keys WHERE public_key = ? COLLATE NOCASE').get(from)) return false;
    return removalInGraceOf(from) !== null;
}

export function transfer(from: string, to: string, amount: number, memo: string, method?: 'direct' | 'escrow', isFeeExempt = false, auth?: { signer: string; signature?: string; payload?: string; offboardOverride?: boolean; decisionPayOut?: boolean }): Transaction | null {
    if (typeof memo === 'string') memo = replaceLoneSurrogates(memo);
    // Before every other guard: on a node whose `beans` switch is off nothing moves, whoever asks (a member's send,
    // an escrow, a settlement, a wizard's gift). Thrown, not null, so an enclosing transaction rolls back.
    assertBeansOn();
    // Nor on a standby, whose ledger is its main server's (config/node-role.ts): before the visitor's or bridge's row
    // below is written.
    assertLedgerWritable();
    if (from !== 'genesis' && from !== 'COMMONS_POOL' && !isGiftOutOfARemoval(from, auth)) assertMemberActive(from);
    if (!isSyntheticAccount(to) && to !== 'genesis' && to !== 'COMMONS_POOL') {
        const dest = db.prepare("SELECT status FROM members WHERE public_key = ?").get(to) as any;
        if (dest?.status === 'completed') throw new Error(word('Enterprise has wound up — account closed'));
    }
    // Not whole hundredths (a float, NaN, Infinity, a string, a negative): refused here, OUTSIDE the transaction below, so
    // it is a plain refusal and not a rollback and resync. `amount < 0` alone let NaN through (review F1); core's
    // ledger.transfer refuses it again as a primitive.
    if (!isBeanAmount(amount)) return null;
    // Only register real members — skip synthetic wallets. Uses the shared predicate so a new synthetic
    // kind is covered automatically; #104's bridge_<peer> accounts were caught by a test failing here
    // (registerVisitor tried to create a member row for a bridge account and hit a UNIQUE violation).
    // Bridge accounts need seeding AND decay-exempting on first touch, which ensureBridgeAccount does
    // together. The upsert below would persist the balance regardless, but the exemption would be missed.
    if (from.startsWith('bridge_')) ensureBridgeAccount(peerFromBridgeAccountId(from)!);
    if (to.startsWith('bridge_')) ensureBridgeAccount(peerFromBridgeAccountId(to)!);

    if (!isSyntheticAccount(from) && !getMember(from)) registerVisitor(from);
    // A recipient with no row here gets a visitor's row, but only once the Beans have moved: in the transaction below,
    // so a send any rule refuses (the send gate, the sender's floor) leaves no row behind.
    const newRecipient = !isSyntheticAccount(to) && !getMember(to);
    // One key, one spelling (engine/member-key.ts): a recipient with no row gets one only under a key written the way
    // this community keeps keys, so Beans sent to a member's key in capitals make no second row that holds them.
    // Thrown before anything moves; the send route refuses it first (400 bad_key).
    if (newRecipient && !isMemberKeySpelling(to)) throw badKeyError();
    // A visitor's row (isLiveVisitor) makes no row for anyone else: it sends Beans only to a key that has a row here.
    // Thrown, as assertNodeMember's refusal, so an enclosing transaction rolls back; the send route answers it.
    if (newRecipient && isLiveVisitor(from)) {
        throw Object.assign(new Error(NOT_A_MEMBER_ERROR), { status: 403, statusCode: 403, code: NOT_A_MEMBER_CODE });
    }

    // Send gate (Trust Model v2): direct peer-to-peer sends ("gift a friend") require the sender
    // to have EARNED trust — i.e. completed at least one real (marketplace) trade. Stops a fresh /
    // farmed account from instantly forwarding received credits and vanishing. Re-keyed off the
    // now-cosmetic tier (canGift) onto value-based earned credit. Escrow/marketplace flows and
    // system accounts (COMMONS_POOL/genesis) are exempt.
    const isEscrow = method === 'escrow' || from.startsWith('escrow_') || to.startsWith('escrow_');
    // #104: a bridge_<peer> account is the local payer when settling a visitor's purchase. It has no
    // trust profile, so the completed-trade gate would block every cross-node settlement.
    // Operator/admin-signed transfers for member offboarding wizard gifts are narrowly exempt via offboardOverride.
    const isOffboardOverride = Boolean(auth?.offboardOverride && auth?.signer && (auth.signer === 'owner:password' || isNodeAdmin(auth.signer) || isNodeOwner(auth.signer)));
    // A pay-out an enterprise's keepers voted for (decisions-engine.ts pay_out, DESIGN-group-decisions §2.3): a direct send
    // at floor 0 like any other, so never into the enterprise's credit line, but with the 1.5% fee a Need's payment carries
    // (Marty, 2026-10-10, §5 pick 2). The first-trade gate is for a fresh account forwarding Beans and vanishing; a vote
    // of the keepers is not that. Only the engine's own signer can ask for it: no route passes `auth` from a body.
    const isDecisionPayOut = Boolean(auth?.decisionPayOut && typeof auth.signer === 'string' && auth.signer.startsWith('system:decision:'));
    if (!isEscrow && !isOffboardOverride && !isDecisionPayOut && from !== 'COMMONS_POOL' && from !== 'genesis' && !from.startsWith('bridge_')) {
        const { earnedCredit } = getMemberTrustProfile(from);
        if (earnedCredit <= 0) {
            console.log(`🚫 Send blocked (no completed trade yet): ${from.substring(0, 12)}`);
            return null;
        }
    }

    // (Ghost velocity gate removed — the sliding value-based floor already bounds how much a new
    // account can move, so a daily rate-limit keyed off the now-cosmetic "Newcomer" tier is moot.)

    // Sender's spending limit:
    //  • System wallets (COMMONS_POOL, genesis) — unbounded.
    //  • Escrow wallets (escrow_*) — only what they hold (`ESCROW_FLOOR`, exactly 0); see below.
    //  • Marketplace / escrow spends — the full earned credit LINE (your floor, may be negative):
    //    the overdraft exists so you can trade for real goods/services, backed by a promise to reciprocate.
    //  • Direct "send credits" gifts — POSITIVE BALANCE ONLY (floor 0). You can only gift beans you
    //    actually hold; you can never go into debt to give beans away.
    // #104: bridge_<peer> is unbounded HERE on purpose — it must be able to go negative, because that
    // negative IS the credit extended to the peer. It is not unbounded in effect: settlementCapacity()
    // bounds it upstream against the operator-set per-peer cap, which is the only place that limit
    // belongs (docs/federation-economics.md Rule 5). A floor here would make settlement impossible.
    //
    // ESCROW IS NOT UNBOUNDED. It used to be lumped in with the other system wallets on the line below
    // and given a `-Infinity` floor, which meant any debit from an escrow succeeded regardless of what
    // the escrow actually held — the bug that let a post removal refund 15 Beans out of two escrows that
    // had never been funded (see `ESCROW_FLOOR` in @beanpool/core for the measurement). An escrow holds
    // beans somebody already paid in; it can only ever pay out what it holds. `ledger.transfer` clamps
    // this again as a primitive, so no caller can re-open the hole by passing its own floor.
    const isUnboundedFrom = from === 'COMMONS_POOL' || from === 'genesis' || from.startsWith('bridge_');
    const senderFloor = isEscrowAccount(from) ? ESCROW_FLOOR
        : isUnboundedFrom ? -Infinity
        : isEscrow ? usableFloor(from)   // v3: marketplace spends bounded by the offer-banded floor
        : 0;
    // Fee policy: the 1.5% community fee applies ONLY to marketplace/escrow settlements. Direct
    // peer "send credits" gifts are fee-free — gifting a friend beans you hold shouldn't be taxed.
    // System moves (escrow holds, refunds, admin) stay exempt via the caller's isFeeExempt.
    const feeExempt = isFeeExempt || (!isEscrow && !isDecisionPayOut);
    // A note to someone who has blocked its sender is kept for the sender alone, never in the row the recipient reads
    // (engine/withheld-notes.ts). Decided here, before the transaction: it refuses nothing and moves nothing, and the
    // Beans go as any send's.
    const withheldNote = withholdsNote(from, to, memo);

    // ATOMICITY (money). Everything from the in-memory `ledger.transfer` through the last persisted row is
    // ONE unit. It used to be five autocommitted statements, and every gap between them was a way to destroy
    // beans on disk: a crash after the sender's row was written but before the recipient's left the debit
    // durable with no matching credit, and boot rebuilds memory from those rows (`initStateEngine`). The
    // other gaps are the same shape — history written with no balance moved, or balances moved with the
    // decay rows that justify them missing. `runLedgerAudit` only WARNS on the resulting drift, and
    // `reconcileLedgerFromDb` faithfully reloads whichever torn state the crash left.
    //
    // It must be `conservingTransaction`, NOT a bare `db.transaction`: the in-memory mutation is inside the
    // block, and a bare transaction rolls back only the rows — leaving memory ahead of the DB, which is the
    // hazard that wrapper's docblock describes at length.
    //
    // Every other caller already runs transfer() inside a conservingTransaction of its own (escrow,
    // settlement, wizards, admin deletes), so for them this is a SAVEPOINT nested in their transaction and
    // the outer commit is still what makes anything durable. The two callers that did NOT wrap — the
    // member-to-member send route and the old escrow-key boot migration (since removed) — are the ones this closed.
    const txn = conservingTransaction<Transaction | null>(() => {
        // The fee is truncated ONCE, by the ledger, and the row is written from what it returns: never recomputed here.
        const moved = ledger.transfer(from, to, amount, senderFloor, feeExempt);
        if (!moved.ok) return null;
        // The rows only: ledger.transfer has just made the in-memory account it credited, and persistAccount below
        // writes its balance over the row's 0.
        if (newRecipient) writeVisitorRow(to);

        if (!isSyntheticAccount(from) && from !== 'genesis') {
            recordActivity(from);
        }

        const built: Transaction = {
            id: crypto.randomUUID(),
            from, to, amount_c: amount,
            fee_c: moved.fee,
            memo: memo || '',
            timestamp: new Date().toISOString(),
        };
        if (amount > 0) {
            // SRV-20: persist the caller's request signature (if supplied) so this
            // transaction's authorship is re-verifiable on import. NULL for
            // system/internal transfers (those become node-signed in a later step).
            db.prepare(`INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp, auth_signer, auth_signature, auth_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
                built.id, built.from, built.to, built.amount_c, built.fee_c, withheldNote ? '' : built.memo, built.timestamp,
                auth?.signer ?? null, auth?.signature ?? null, auth?.payload ?? null,
            );
            if (withheldNote) keepWithheldNote(built.id, built.memo);
        }

        // Sync ledger account balances to DB
        const fromAcc = ledger.getAccount(from);
        const toAcc = ledger.getAccount(to);
        // UPSERT, not UPDATE. ledger.getAccount() auto-creates an account in memory on first touch, but a
        // bare `UPDATE ... WHERE public_key=?` matches 0 rows when SQLite has never seen it — silently, so
        // the in-memory balance and the DB diverge permanently and every later read returns 0. Synthetic
        // accounts are the exposed case, since transfer() skips registerVisitor() for them: escrow_* happens
        // to be safe only because escrow.ts INSERT OR IGNOREs first. This closes the class rather than one
        // instance of it.
        const persistAccount = db.prepare(`
            INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(public_key) DO UPDATE SET
                balance_c = excluded.balance_c,
                last_demurrage_epoch = excluded.last_demurrage_epoch,
                last_updated_at = excluded.last_updated_at
        `);
        const nowIso = new Date().toISOString();
        persistAccount.run(from, fromAcc.balance_c, fromAcc.lastDemurrageEpoch, nowIso);
        persistAccount.run(to, toAcc.balance_c, toAcc.lastDemurrageEpoch, nowIso);

        // Persist demurrage decay rows + commons balance (transfers trigger decay on both accounts)
        persistDecayEvents();
        persistCommonsBalance();

        return built;
    });
    // A refused transfer (over the sender's floor) is not a failure to roll back — nothing was written, so
    // the empty transaction commits and we return null exactly as before.
    if (!txn) return null;

    afterTransactionCommit(() => {
        const toMember = getMember(to);
        if (toMember?.isTreasury) {
            sweepEnterpriseCeiling(to);
        } else {
            // What this payment brought them, net of the fee: the hardship shield is read against it.
            sweepRepayment(to, txn.amount_c - (txn.fee_c || 0));
        }
        payShortStandingDealsAfterCredit(to);
    });

    const fromMember = getMember(from);
    const toMember = getMember(to);
    const live = { ...txn, fromCallsign: fromMember?.callsign || 'Unknown', toCallsign: toMember?.callsign || 'Unknown' };
    // A2-20: a transfer is visible only to its two parties on the live feed. A withheld note goes to its sender's sockets
    // alone; the recipient's hear the Beans with BLOCKED_BEANS_NOTE, as their history reads them.
    if (withheldNote) {
        broadcast({ type: 'transaction', txn: live }, [from]);
        broadcast({ type: 'transaction', txn: { ...live, memo: BLOCKED_BEANS_NOTE } }, [to]);
    } else {
        broadcast({ type: 'transaction', txn: live }, [from, to]);
    }
    // The sender's own answer: their note as they wrote it (built.memo), in the shape any send's has.
    return txn;
}

/**
 * Close the demurrage window on these accounts and make it DURABLE. Call this immediately before any path
 * that RAISES a balance without going through `transfer()` / `payFromCommons()`.
 *
 * WHY (#138). Demurrage is principal × time × rate, so an interval cannot be carried across a change of
 * principal. If an account's stored `last_demurrage_epoch` is stale and its balance then increases with the
 * window left open, the account's next read charges the WHOLE old interval against the new, larger balance.
 * Measured at the core level: an account holding 200.005 with a 60-day open window that receives 10,000 is
 * charged 465.33 beans — 4.6% of the deposit, instantly, for time during which it held almost nothing.
 *
 * This does not merely stamp the epoch — it SETTLES. `ledger.getAccount()` charges what the old principal
 * genuinely owes (debiting the account, crediting the Commons, queueing an event), and the epoch is stamped
 * on every branch of `applyDecay`, including the ones that collect nothing. So the value that was owed is
 * still collected; only the retrospective over-charge goes away.
 *
 * WHY IT WRITES THE ROW ITSELF rather than leaning on `persistDecayEvents()`. That function returns early
 * when the queue is empty, and the queue is empty in exactly the cases that matter most: a balance inside
 * the tax-free Green Zone, a decay too small to record, and a decay forfeited at the pending-events cap all
 * stamp the epoch in memory and queue nothing. The stale epoch would then survive in the row, the raw-SQL
 * credit would land on top of it, and the balance-mutation hook would reload the stale pair straight back
 * into memory — the bug, intact, in the quietest cases. So every named account's epoch is persisted here
 * whether or not it produced an event.
 *
 * Call it OUTSIDE any surrounding `db.transaction` — it opens its own, and settling is independently correct:
 * it must not be undone by an unrelated later failure in a caller's transaction.
 *
 * ON THE PAYER SIDE TOO, where a path is already settling (review finding). A balance that merely FALLS under
 * an open window only under-collects, which is the safe direction, so this is not swept across every debit
 * path. But an affordability check reading a pre-decay row lets a member spend beans demurrage has already
 * taken, and that is not a direction question — `pledgeToProject` settles both the creator and the backer for
 * exactly that reason.
 */
export function settleDemurrage(publicKeys: string[]): void {
    // De-duplicated: a refund run can name the same backer twice, and when a project's creator pledges to
    // their own project both names are the same account.
    const accountIds = Array.from(new Set(publicKeys)).filter(Boolean);
    if (accountIds.length === 0) return;
    // It writes the decay it collects: never on a standby (config/node-role.ts).
    assertLedgerWritable();

    const persistAccount = db.prepare(`
        INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(public_key) DO UPDATE SET
            balance_c = excluded.balance_c,
            last_demurrage_epoch = excluded.last_demurrage_epoch,
            last_updated_at = excluded.last_updated_at
    `);
    const nowIso = new Date().toISOString();

    // ONE transaction, not one per account (review finding). A refund settles every backer of a project, so
    // an un-batched loop is a separate WAL commit per member. Atomicity is the better half of the argument
    // though: a failure partway through left some windows closed and some open, with the decay applied in
    // memory for every one of them.
    //
    // `conservingTransaction`, not a bare `db.transaction`, because the work here is half in memory —
    // `getAccount()` debits the account and credits `COMMONS_BALANCE`, neither of which a SQLite rollback
    // touches. Without the resync a rollback would leave memory holding decay that no row records.
    //
    // Both persists are INSIDE. `persistCommonsBalance()` is what makes the credit durable, so committing the
    // account debits without it would mean a restart restoring the pot from its pre-decay row: debits durable,
    // matching credit gone, beans destroyed.
    conservingTransaction(() => {
        for (const publicKey of accountIds) {
            const account = ledger.getAccount(publicKey);   // applies + queues any decay, and stamps the epoch
            persistAccount.run(publicKey, account.balance_c, account.lastDemurrageEpoch, nowIso);
        }
        persistDecayEvents();
        persistCommonsBalance();
    });
}

/**
 * Run ledger writes in a DB transaction that also unwinds the IN-MEMORY ledger on failure.
 *
 * `transfer()`, `moveToCommons()` and `payFromCommons()` mutate two things: the SQLite rows, and the
 * in-memory `ledger` (account balances plus the `COMMONS_BALANCE` global). `db.transaction()` rolls back
 * only the SQLite half. So if any later statement in the same transaction throws, the rows revert and
 * memory keeps the mutation — the two disagree permanently, until a restart, with every subsequent read
 * served from the wrong number. Worse, the next `persistCommonsBalance()` writes the stale global back over
 * the rolled-back row, turning a clean rollback into a durable overstatement of the Commons.
 *
 * `reconcileLedgerFromDb()` rebuilds in-memory ACCOUNT balances from the rows, which after a rollback are
 * the truth. It deliberately does NOT reseed `COMMONS_BALANCE` (the crowdfund paths own that global), so the
 * pot is snapshotted and restored separately. Both halves, or neither is any use — a review finding against
 * an earlier version of this wrapper was that it resynced accounts and left the Commons global ahead of
 * the DB, which is the more damaging half.
 *
 * WHY IT FLUSHES DECAY FIRST (review finding, and the subtle one). Demurrage is applied LAZILY inside
 * `ledger.getAccount()`: it debits the account and does `COMMONS_BALANCE += decayed` in memory, queues a
 * decay event, and touches no row until `persistDecayEvents()` runs. If that has happened but not yet been
 * flushed when the snapshot is taken, the snapshot contains a Commons credit whose matching account debit
 * exists only in memory. A rollback then reloads the PRE-decay account row and `loadState()` clears the
 * decay queue (ledger.ts) — so restoring the snapshotted Commons keeps a credit with no debit anywhere, and
 * the next flush mints it. Flushing first makes memory and rows agree before there is anything to restore,
 * which is the only version of this wrapper that is safe to use.
 *
 * AND THE PRE-FLUSH IS ITSELF ONE COMMIT (deciding-pass finding). `persistDecayEvents()` opens its own
 * `db.transaction`, so when this is the OUTERMOST caller — a bare `transfer()` from the member-to-member
 * send route — flushing it alone AUTOCOMMITTED the account debits and the `Circulation fee` rows, while the
 * matching Commons credit was only written by `persistCommonsBalance()` inside the block. Consistent, but
 * not durable: a crash in that gap left the debit on disk with its credit gone, and boot restores the pot
 * from the stale `COMMONS_POOL` row. Measured at 208.5825 Beans destroyed on one 5,000-bean account 60 days
 * stale, with the decay queued by nothing more exotic than a `getBalance()` before the send. Both halves now
 * go in one transaction, so the snapshot pair is durable as well as consistent.
 *
 * If THAT flush fails, memory has to be resynced before rethrowing: `drainDecayEvents()` has already emptied
 * the queue, so a rolled-back flush would leave memory holding decay that no row records — the account debit
 * reverted, its Commons credit still in the global, which is the minting direction. The restore point is the
 * ROWS, both halves: accounts pre-decay, and the pot from the `COMMONS_POOL` row. A snapshot of the global
 * taken on entry is no use here and was measured wrong — the decay credit is already in it, because the
 * `getBalance()` that queued the decay ran before this function was ever called.
 *
 * NESTING. `transfer()` now wraps its own writes in this, so every caller that already held a
 * `conservingTransaction` (escrow, settlement, the wizards, admin deletes) nests one inside it, and the
 * inner call becomes a SAVEPOINT. That is safe, but ONLY because the pre-flush above is unconditional.
 *
 * It used to be skipped when nested (`if (!db.inTransaction)`), on the reasoning that the pre-flush
 * commits and nesting would put that commit at risk of the outer rollback. Measured, that reasoning cost
 * beans. Lazy demurrage applied between the outer BEGIN and the inner call sits queued and unflushed: the
 * account's debit is in memory only, the Commons credit is in the global, and `commonsBefore` snapshots the
 * credit. The inner block's own `persistDecayEvents()` then drains the queue and writes the debit INSIDE
 * the savepoint, so a later throw rolls the debit back, leaves the queue empty for `loadState` to unwind,
 * and `setCommonsBalance(commonsBefore)` restores a Commons credit with no debit anywhere. A probe against
 * a 5,000-bean account 60 days stale minted **208.58 beans** on one failed send.
 *
 * Flushing unconditionally makes the pair consistent at every level. When nested, the flush is a savepoint
 * inside the OUTER transaction, opened and released before this call's own savepoint — so an inner rollback
 * keeps it, and `reconcileLedgerFromDb` reads rows that already carry the debit. If the outer later rolls
 * back too, both halves of the flush go with it and the outer's own catch restores its own (earlier)
 * snapshot over the top, which is consistent as well; the only cost is that the decay is recomputed on the
 * next read, which is exactly what `loadState`'s docblock says happens anyway.
 *
 * Lives here rather than beside a caller because the hazard belongs to the primitives, not to any one
 * feature: #104's settlement writes, `adminPruneUser` and the treasury sweep hit it identically, and
 * anything else that composes several ledger moves under one transaction will too.
 *
 * NEVER ON A STANDBY (config/node-role.ts assertLedgerWritable). Its ledger is its main server's, and its flush writes
 * nothing (engine/audit.ts persistDecayAndCommons), so a block here was a move whose Commons half no row held: a pot
 * snapshot carrying demurrage a read applied in memory, put back by a failed block's resync, or a Commons payment that
 * leaves its debit to that flush. Refused before anything else: no flush, no snapshot, no transaction to roll back or
 * resync, so this is a plain throw, not one of the failures below. Every move composed under one of these (trades and
 * escrow steps, settlements, prunes, a member's own delete, Decisions, wind-ups, the wizards) is refused with it.
 */
export function conservingTransaction<T>(fn: () => T): T {
    assertLedgerWritable();
    // Make the rows agree with memory BEFORE snapshotting, so the snapshot is a consistent pair — and a
    // DURABLE one: the decay debits and the Commons credit land in the same commit, or neither does.
    // Unconditional, including when nested — see NESTING above; skipping it here minted beans.
    try {
        persistDecayAndCommons();
    } catch (e) {
        // The flush rolled back, but the queue it drained is gone from memory, so memory now holds decay no
        // row records. Restore BOTH halves from the rows — `null` means "take the pot from its row too",
        // which is the whole point here and not what the failure path below wants. See the docblock.
        resyncMemoryToRows(null, e);
        throw e;
    }
    const commonsBefore = getCommonsBalanceExact();
    try {
        return db.transaction(fn)();
    } catch (e) {
        // The DB has rolled back; resync memory to it rather than leaving the two disagreeing.
        resyncMemoryToRows(commonsBefore, e);
        throw e;
    }
}

/**
 * The Commons pot as its `COMMONS_POOL` row holds it: the row's whole hundredths, or NaN, the unknown pot, for a row
 * holding anything else (NULL, text, a fraction of a hundredth, an infinity). Never 0: a guessed 0 was flushed over the
 * row and the pot's Beans left the books (NB-1).
 */
function commonsPotFromRow(balance: unknown): number {
    return isHundredths(balance) ? balance : NaN;
}

/** A row's balance in an operator's words, as the audit's list names it (engine/audit.ts listBrokenBalances). */
function describeRowBalance(balance: unknown): string {
    if (balance === null || balance === undefined) return 'NULL';
    if (Buffer.isBuffer(balance)) return 'a BLOB';
    return typeof balance === 'string' ? `text '${balance}'` : String(balance);
}

/**
 * Put the in-memory ledger back to what the rows say, or halt.
 *
 * Shared by both of `conservingTransaction`'s failure paths because they need almost the same thing:
 * accounts rebuilt from the rows, and the Commons global — which `reconcileLedgerFromDb` deliberately does
 * not touch — put back alongside them.
 *
 * They differ only in WHERE the pot comes from, which is why it is a parameter rather than assumed. After
 * the block fails, the snapshot taken once the pre-flush had made rows and memory agree is the restore
 * point. After the PRE-FLUSH itself fails there is no such snapshot — the global already carries the decay
 * credit whose debit just rolled back — so `null` says to read the `COMMONS_POOL` row, which is the pot as
 * a restart would load it and the only half that matches the accounts being reloaded.
 *
 * A standby's import uses it too, with `null`, once a replicated copy has committed (engine/sync.ts): the rows
 * are the main server's ledger, both halves, and memory is set from nothing else. Halting there is the same
 * call as here: a standby whose memory kept its previous copy would flush that pot over the new one.
 *
 * The row read is inside the try on purpose: if SQLite is failing badly enough to break it, that is the
 * halt case below, not an exception thrown out of a catch block.
 */
function resyncMemoryToRows(commonsSnapshot: number | null, cause: unknown): void {
    try {
        reconcileLedgerFromDb();
        if (commonsSnapshot !== null) {
            setCommonsBalance(commonsSnapshot);
        } else {
            // A row holding no number makes the pot unknown (NaN), as at boot: memory never keeps a pot the rows don't hold.
            const row = db.prepare("SELECT balance_c FROM accounts WHERE public_key = 'COMMONS_POOL'").get() as { balance_c: unknown } | undefined;
            if (row) setCommonsBalance(commonsPotFromRow(row.balance_c));
        }
    } catch (resyncError: any) {
        // Unrecoverable: memory and rows now disagree with no way to reconcile them, and every later
        // read would be served from the wrong number — a mutual-credit ledger silently minting is worse
        // than an outage. Halting is also self-healing here: the fleet runs under a restart policy, and
        // boot rebuilds the ledger from the rows, which are the truth after a rollback.
        //
        // Genuinely pathological rather than transient. This is a plain SELECT, the database is in WAL
        // mode, and WAL readers do not block on writers — so a failure here means SQLite itself is
        // failing, not that something held a lock.
        console.error('[Ledger] FATAL: resync after a failed write FAILED. Halting to protect ledger '
            + 'consistency — restart rebuilds from the rows.', resyncError?.message || resyncError);
        console.error('[Ledger] The write that triggered it:', (cause as any)?.message || cause);
        process.exit(1);
    }
}

/**
 * Move value from a SYNTHETIC account into the Commons pot, and record it.
 *
 * `transfer(x, 'COMMONS_POOL', n)` does NOT do this, and the difference is not cosmetic. The Commons pot
 * is the `COMMONS_BALANCE` global; the `COMMONS_POOL` account row is only its persisted shadow, rewritten
 * from the global by `persistCommonsBalance()` after every transfer. So a transfer INTO that account is
 * persisted and then overwritten a moment later, and the value is gone from the node's books at the next
 * restart — the books stop summing to zero, quietly.
 *
 * WHO MAY SEND. Synthetic accounts (escrow_*, bridge_*, project_*) and community TREASURIES. Ordinary
 * member-facing debits belong in `transfer()`, where the send gate, floor policy and fee policy live; this
 * is a plumbing move for value already held in a community-owned account and it implements none of those.
 *
 * A treasury is a member row with `is_treasury = 1`, so it is not synthetic — but a treasury sweeping its
 * own surplus into the shared Commons is a community bookkeeping move, not a peer-to-peer gift, and routing
 * it through `transfer()` was what destroyed the beans (#126). It also means the sweep is no longer subject
 * to the completed-trade send gate, which had been refusing sweeps from treasuries that had never traded
 * with a bare "Sweep failed".
 *
 * FLOOR. An escrow may pay out only what it holds (`ESCROW_FLOOR`, a hair below zero): it drains to zero by
 * design, and paying out more would mint beans. The other synthetic senders are unbounded — a bridge must be
 * able to go negative, because that negative IS the extended credit. A treasury, or a member debited under
 * `allowMemberDebit`, is floored at 0: it may only move what it actually holds, and must never be driven
 * into debt by this path.
 *
 * #104 uses it for the cross-node fee, which the buyer pays on top of the price (§2.1) and which lands in
 * the buyer node's own Commons because that is the node carrying the write-off if the buyer is ever pruned.
 */
export function moveToCommons(
    from: string,
    amount: number,
    memo: string,
    // `allowMemberDebit` opts an ORDINARY member's account into this path, and exists for exactly one
    // caller: `adminPruneUser` confiscating a departing member's surplus so the network still sums to zero.
    //
    // It is an explicit flag rather than a relaxed guard because the guard's whole job is to stop this
    // becoming a back door around `transfer()`'s send gate and floor policy. A prune is different in kind —
    // an admin action on a member being removed, taking a positive balance to exactly zero — so the gate is
    // moot rather than bypassed. Anything else moving a member's value belongs in `transfer()`.
    opts?: { allowMemberDebit?: boolean; authSigner?: string },
): Transaction | null {
    const synthetic = isSyntheticAccount(from);
    const treasury = !synthetic
        && (db.prepare('SELECT is_treasury FROM members WHERE public_key = ?').get(from) as any)?.is_treasury === 1;
    if (!synthetic && !treasury && !opts?.allowMemberDebit) {
        throw new Error(`moveToCommons is for synthetic accounts and treasuries only, got ${from}`);
    }
    // `amount <= 0` alone let NaN through. Outside the transaction, as in transfer().
    if (!isBeanAmount(amount) || amount === 0) return null;
    assertBeansOn();
    assertLedgerWritable();

    return conservingTransaction(() => {
        // A bridge must be able to go negative (that negative IS the credit extended to a peer), so the
        // other synthetic senders stay unbounded. An ESCROW does not: it drains to zero by design, and
        // "by design" has to be enforced rather than assumed — #104 moves the cross-node fee to the
        // Commons straight out of the settlement's escrow account through this very path.
        // A treasury or a member is floored at 0 — neither may be driven into debt by this path.
        const fromFloor = isEscrowAccount(from) ? ESCROW_FLOOR : synthetic ? -Infinity : 0;
        if (!ledger.moveToCommons(from, amount, fromFloor)) return null;

        const txn: Transaction = {
            id: crypto.randomUUID(),
            from, to: 'COMMONS_POOL', amount_c: amount, fee_c: 0,
            memo: memo || '', timestamp: new Date().toISOString(),
            authSigner: opts?.authSigner ?? null,
        };
        db.prepare(`INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp, auth_signer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
            txn.id, txn.from, txn.to, txn.amount_c, 0, txn.memo, txn.timestamp, opts?.authSigner ?? null
        );

        const fromAcc = ledger.getAccount(from);
        db.prepare(`
            INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(public_key) DO UPDATE SET
                balance_c = excluded.balance_c,
                last_demurrage_epoch = excluded.last_demurrage_epoch,
                last_updated_at = excluded.last_updated_at
        `).run(from, fromAcc.balance_c, fromAcc.lastDemurrageEpoch, txn.timestamp);

        persistDecayEvents();
        persistCommonsBalance();   // must come last — it is what makes the credit durable
        return txn;
    });
}

/**
 * Pay a member OUT of the Commons pot, and record it. The mirror of `moveToCommons`.
 *
 * Same reasoning: `transfer('COMMONS_POOL', x, n)` moves the shadow account (pushing it negative, funded
 * from nowhere) rather than drawing on the pot, so the draw has to go through `deductFromCommons`. Returns
 * null if the pot cannot cover it (unless `allowDeficit`), and always when the pot is not a finite number: nothing moves.
 */
export function payFromCommons(
    to: string,
    amount: number,
    memo: string,
    // `allowDeficit` lets the pot go NEGATIVE rather than refusing. Needed wherever refusing would be worse
    // than a visible deficit — a reversal that can't refund a fee would otherwise strand the whole purchase,
    // and docs/commons-pool-transparency.md's Solvency Rule requires a prune to always balance the books.
    // A negative Commons is the honest record of a community that has paid out more than it has collected;
    // the network still sums to zero, which is the invariant that matters.
    // `authSigner` records the admin who authorised the payment on the row's audit column, as `moveToCommons`
    // does; the memo names them in words only (adminActorName).
    opts?: { allowDeficit?: boolean; authSigner?: string },
): Transaction | null {
    // `amount <= 0` alone let NaN through, and `allowDeficit` below would then have set the pot to NaN.
    if (!isBeanAmount(amount) || amount === 0) return null;
    assertBeansOn();
    // Before the pot is drawn down in memory. On a standby the flush below writes nothing (engine/audit.ts), so a payment
    // there wrote its recipient's credit and not the pot's debit: a member in debt deleting their own account left the
    // standby's rows 2,102.34 Beans over its main server's, and every copy after it was refused (review 4117546944).
    assertLedgerWritable();
    // The recipient's balance must stay a finite number (a NULL row reads as null): checked before the pot is drawn down.
    const recipientNow = ledger.getAccount(to).balance_c;
    if (!isHundredths(recipientNow) || !Number.isSafeInteger(recipientNow + amount)) return null;
    // A pot that is unknown (its row held no number at boot, so it is NaN) or not finite pays nothing, `allowDeficit` or
    // not, and nothing moves (#1445 confirmation, NB-3). `allowDeficit` used to go on to credit the recipient and write the
    // history row, and only the flush at the end refused the pot: called outside a conservingTransaction, the credit stayed
    // and the pot's debit was never written, Beans minted (measured, test-commons-pot-edges: 1 Bean per call). Before
    // anything moves, so a caller inside a conservingTransaction gets a plain refusal, not a throw and a ledger resync.
    if (!isHundredths(getCommonsBalanceExact())) {
        console.warn(`[Commons] Refused to pay ${amount} from a Commons pot that is not a number (${String(getCommonsBalanceExact())}). Memo: ${memo}`);
        return null;
    }
    // The pot can't cover it and no deficit is allowed: refused here, before anything moves (deductFromCommons's own test).
    if (!opts?.allowDeficit && getCommonsBalanceExact() < amount) return null;

    // THE WHOLE MOVE IN ONE conservingTransaction (NB-3): the pot drawn down and the recipient credited in memory, the
    // history row, the recipient's row and the pot's row all commit together or not at all, and a failure puts memory back
    // to the rows. It used to be the history row and the recipient's row as separate autocommits, then the pot's row in
    // the flush: only a caller that held a conservingTransaction itself was safe. Nested in one (a prune, a settlement
    // reversal, an escrow write-off), it is a savepoint, as transfer() is.
    const txn = conservingTransaction((): Transaction | null => {
        if (!ledger.deductFromCommons(amount)) {
            if (!opts?.allowDeficit) return null;
            setCommonsBalance(getCommonsBalanceExact() - amount);
            console.warn(`[Commons] Paid ${amount} with an insufficient pot — the Commons is now in deficit. Memo: ${memo}`);
        }

        const toAcc = ledger.getAccount(to);
        toAcc.balance_c += amount;

        const built: Transaction = {
            id: crypto.randomUUID(),
            from: 'COMMONS_POOL', to, amount_c: amount, fee_c: 0,
            memo: memo || '', timestamp: new Date().toISOString(),
            authSigner: opts?.authSigner ?? null,
        };
        db.prepare(`INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp, auth_signer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(built.id, built.from, built.to, built.amount_c, 0, built.memo, built.timestamp, opts?.authSigner ?? null);
        db.prepare(`
            INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(public_key) DO UPDATE SET
                balance_c = excluded.balance_c,
                last_demurrage_epoch = excluded.last_demurrage_epoch,
                last_updated_at = excluded.last_updated_at
        `).run(to, toAcc.balance_c, toAcc.lastDemurrageEpoch, built.timestamp);

        // ledger.getAccount(to) above applies any pending demurrage, which queues decay events. Without this they are
        // stranded and the transactions table drifts from account balances — `moveToCommons` persists them and this must
        // too (review finding). The decay debits and the pot's row, which carries both their credit and this payment's
        // debit, land in the same commit as everything above.
        persistDecayEvents();
        persistCommonsBalance();   // must come last — it is what makes the pot's debit durable
        return built;
    });
    if (!txn) return null;

    afterTransactionCommit(() => {
        const toMember = getMember(to);
        if (toMember?.isTreasury) {
            sweepEnterpriseCeiling(to);
        } else {
            sweepRepayment(to, txn.amount_c);
        }
        payShortStandingDealsAfterCredit(to);
    });

    return txn;
}

/**
 * An account's history, or every account's. Read as the account named: a note withheld from someone who blocked its
 * sender is its sender's to read, and its recipient reads BLOCKED_BEANS_NOTE (engine/withheld-notes.ts). Each row of an
 * account's history says which enterprise is on its other side (engine/ledger-enterprise.ts), named unless `nameEnterprises`
 * is false: a reader who may not read an enterprise's page here.
 */
export function getTransactions(publicKey?: string, limit = 50, offset = 0, nameEnterprises = true): Transaction[] {
    let rows;
    if (publicKey) {
        rows = db.prepare(`SELECT t.*, ${WITHHELD_NOTE_COLUMN}, ${ENTERPRISE_COLUMNS} FROM transactions t ${WITHHELD_NOTE_JOIN} ${ENTERPRISE_JOIN}
                           WHERE t.from_pubkey=? OR t.to_pubkey=? ORDER BY t.timestamp DESC LIMIT ? OFFSET ?`).all(publicKey, publicKey, publicKey, limit, offset) as any[];
    } else {
        rows = db.prepare(`SELECT * FROM transactions ORDER BY timestamp DESC LIMIT ? OFFSET ?`).all(limit, offset) as any[];
    }
    return rows.map(r => ({ id: r.id, from: r.from_pubkey, to: r.to_pubkey, amount_c: r.amount_c, fee_c: r.fee_c || 0, memo: publicKey ? noteAsReadBy(r, publicKey) : r.memo, timestamp: r.timestamp, ...(publicKey ? { enterprise: enterpriseOnRow(r, nameEnterprises) } : {}) }));
}
// ===================== MARKETPLACE =====================

// A local `rowToPost` used to live here. It was a stale duplicate of the one in @beanpool/engine — dead
// since getPosts started delegating (`getPostsEngine`), and never updated for `cash_also_needed`, `reach` or
// `reach_peers`. Removed rather than left as a trap: the next person to need a row mapper would have found
// this one first, and a listing mapped through it would silently lose the poster's reach choice.

// Server-side photo limits. Clients resize to ≤800px JPEG at 0.7 quality, which lands
// well under this cap — anything bigger is a misbehaving or hostile client. Photos are
// stored as base64 in SQLite and replicate to every mirror, so the cap matters.
const MAX_POST_PHOTOS = 5;
export const MAX_PHOTO_BASE64_CHARS = 600_000; // ≈ 440 KB of binary image data

function validatePostPhotos(photos: string[] | undefined): void {
    if (photos === undefined) return;
    if (!Array.isArray(photos)) throw new Error('photos must be an array');
    if (photos.length > MAX_POST_PHOTOS) throw new Error(tr('A post can have at most {n} photos', { n: MAX_POST_PHOTOS }));
    for (const p of photos) {
        if (typeof p !== 'string' || !/^data:image\/(jpeg|jpg|png|webp);base64,/.test(p)) {
            throw new Error(word('Each photo must be a base64 data URL (JPEG, PNG, or WebP)'));
        }
        if (p.length > MAX_PHOTO_BASE64_CHARS) {
            throw new Error(word('Photo too large — resize to 800px JPEG before uploading'));
        }
    }
}

export { COVENANT_REQUIRED_ERROR };

// Offer covenant — BANDED (Trust Model v3). How deep you may spend on credit EARNED by trading scales with how many
// LIVE offers you keep posted (see docs/trust-model-v3.md §3-4): 0 offers → none of it; 1→−200, 2→−500, 3→−1000,
// 4→−1500, 5→−2000. Credit someone gave them opens with one Offer shared, ever (engine/credit-unlock.ts). Stable prefix
// and four fields so clients can detect it and show the ladder with the exact numbers: apps in the stores parse
// `FLOOR_LOCKED:<live>:<need>:<unlockedAt>:<wouldReach>:` byte for byte. Spoken by engine/credit-unlock.ts
// assertCanSpend as its `offers_needed` refusal.
export const FLOOR_LOCKED_PREFIX = 'FLOOR_LOCKED';
export function floorLockedError(publicKey: string, postBalance: number): Error {
    const live = liveOfferCount(publicKey);
    const need = offersRequiredForDepth(Math.abs(postBalance));
    const more = Math.max(1, need - live);
    const unlockedAt = offerCapForCount(live);
    const wouldReach = offerCapForCount(need);
    // Machine-parseable prefix + fields, then a human sentence the client can also show verbatim (in the member's language
    // on the way out, the prefix as it is).
    const unlocked = trn(live, 'Your {n} active Offer unlock a −{unlockedAt} credit line.', 'Your {n} active Offers unlock a −{unlockedAt} credit line.', { unlockedAt });
    const toReach = trn(more, 'Post {n} more Offer to spend down to −{wouldReach}.', 'Post {n} more Offers to spend down to −{wouldReach}.', { wouldReach });
    // None up: the part of their earned credit one Offer would open (DESIGN-credit-unlock-offer-fable.md §2.4: never the
    // whole earned figure, and the gift is not in it: it follows a shared Offer, not a live one). An enterprise's line is
    // its keepers' pledges, never credit earned by trading (§1.1, §2.1 "An enterprise is unchanged"), so its keeper, who
    // reads the enterprise's own reason (§2.2), reads its own sentence: its line, named, opens with an Offer of its own.
    const said = live === 0 ? noneUpSentence(publicKey) : `${unlocked} ${toReach}`;
    return new Error(`${FLOOR_LOCKED_PREFIX}:${live}:${need}:${unlockedAt}:${wouldReach}: ${said}`);
}

/**
 * Has this member shared an Offer, ever (engine posts.ts sharedOffer: their own or, for a keeper, an enterprise's they
 * posted; never one a person removed)? It opens the credit someone gave them, for good (Marty, 4 and 5 Dec 2026). The
 * system admin is exempt: it acts at the system level, not as a participant, as in the two reads below.
 */
export function sharedOffer(publicKey: string): boolean {
    if (isAdminPubkey(publicKey)) return true;
    return sharedOfferEngine(db, publicKey).shared;
}

/**
 * When the earliest Offer of theirs that counts was posted (engine posts.ts sharedOffer `firstAt`), or null when none does:
 * what Home's thank-you is keyed on (engine/credit-unlock-tell.ts homeGift). The system admin has none to be thanked for.
 */
export function sharedOfferAt(publicKey: string): string | null {
    if (isAdminPubkey(publicKey)) return null;
    return sharedOfferEngine(db, publicKey).firstAt;
}

/** Whether a person ever took away an Offer of theirs that would count (engine posts.ts offerRemovedByAPerson). */
export function offerRemovedByAPerson(publicKey: string): boolean {
    if (isAdminPubkey(publicKey)) return false;
    return offerRemovedByAPersonEngine(db, publicKey);
}

export function hasLiveOffer(publicKey: string): boolean {
    if (isAdminPubkey(publicKey)) return true;
    return hasLiveOfferEngine(db, publicKey);
}

export function liveOfferCount(publicKey: string): number {
    if (isAdminPubkey(publicKey)) return OFFER_BANDS.length - 1;
    return liveOfferCountEngine(db, publicKey);
}

/**
 * An enterprise's underlying credit floor, the one the spend check holds it to (getBalance's floor, usableFloor): the
 * engine's, read fresh (engine trust.ts readEnterpriseFloor), so the spend check, the badge and the enterprise page read
 * one limit. That is the bigger of its opening line or its keepers' pledges, never both (Marty, 21 Oct; engine
 * enterpriseAllowance). Two things were once read here that no other reader counted: treasury_operators.backing_c, the
 * figure a keeper pledged as they joined (a released pledge kept its floor and a known pledge counted twice, #2309), and
 * the enterprise's own members.earned_credit_c, which createTreasury sets to its opening line, so the line stacked on the
 * pledges at spending (200 line + 100 pledged spent to -300 where the engine said -200). An enterprise that already owes
 * more than this is spend-frozen; nothing is clawed back.
 */
export function getEnterpriseUnderlyingFloor(enterprisePubkey: string): { floor: number; totalBacking: number; hasBacking: boolean } {
    const ef = engine.readEnterpriseFloor(db, enterprisePubkey);
    if (ef.allowance <= 0) return { floor: 0, totalBacking: 0, hasBacking: false };
    return { floor: ef.floor, totalBacking: ef.derivedAllowance, hasBacking: true };
}

/**
 * The enterprises getEnterpriseUnderlyingFloor read higher before it stopped reading treasury_operators.backing_c (unless a
 * legacy line or the cap held them anyway): open, unfrozen ones whose active, unfrozen keepers' joining figures add up to
 * more than those keepers' earned pledges standing now (a release since, or a known part, which the floor counts once
 * among the known pledges), as it took the larger of the two. `frozen`: how many of them now owe more than their floor
 * lets them, so they are spend-frozen until they earn it back, as when a keeper's pledge is released. Nothing is
 * rewritten and no Bean moves: the figure stays what each keeper pledged as they joined. Counts only, never who
 * (reportBackingFigureDriftAtBoot).
 *
 * Read-only on money: the balance is the stored row, against the usable floor (SQL reads only), never getBalance or
 * ledger.getAccount. Those charge demurrage as they read, and at boot they ran before the Commons restore and the
 * treasuries' exemptions: an exempt treasury was charged and the pot's half lost (#2313). An enterprise is a treasury,
 * exempt, so its stored row is its balance (getBalance's, to the cent).
 */
export function backingFigureDrift(): { enterprises: number; frozen: number } {
    const rows = db.prepare(`
        SELECT o.treasury_pubkey AS pk,
               COALESCE((SELECT a.balance_c FROM accounts a WHERE a.public_key = o.treasury_pubkey), 0) AS balance_c
        FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        JOIN members e ON e.public_key = o.treasury_pubkey
        WHERE m.status = 'active' AND COALESCE(m.credit_frozen, 0) = 0
          AND e.is_treasury = 1 AND e.status != 'completed' AND COALESCE(e.credit_frozen, 0) = 0
        GROUP BY o.treasury_pubkey
        HAVING COALESCE(SUM(o.backing_c), 0) > (
            SELECT COALESCE(SUM(p.amount_c), 0) FROM enterprise_pledges p
            JOIN members k ON k.public_key = p.keeper
            WHERE p.enterprise = o.treasury_pubkey AND p.released_at IS NULL AND p.id NOT LIKE 'known:%'
              AND k.status = 'active' AND COALESCE(k.credit_frozen, 0) = 0)
    `).all() as { pk: string; balance_c: number }[];
    const frozen = rows.filter(r => (Number(r.balance_c)) < usableFloor(r.pk)).length;
    return { enterprises: rows.length, frozen };
}

/** The counts the boot last said (backingFigureDrift), "<enterprises>/<frozen>"; no row is 0/0. Per server. */
const BACKING_DRIFT_SAID_KEY = 'backing_drift_said';

/**
 * Says at boot how many enterprises' spend floors now read their pledges alone (backingFigureDrift), once per change of
 * the counts, not at every boot: a keeper's known pledge keeps its enterprise counted for good (the joining figure holds
 * the known part, which the pledges count among the known ones), so with the confirmation dial on by default the same line
 * would come at every restart. Never throws.
 */
function reportBackingFigureDriftAtBoot(): void {
    try {
        const { enterprises, frozen } = backingFigureDrift();
        const counts = `${enterprises}/${frozen}`;
        const said = (db.prepare('SELECT value FROM node_config WHERE key = ?').get(BACKING_DRIFT_SAID_KEY) as { value: string } | undefined)?.value ?? '0/0';
        if (counts === said) return;
        if (enterprises > 0) {
            console.log(`[Boot] Enterprise spend floors read their keepers' pledges only: ${enterprises} enterprise(s) had a joining figure above what is pledged now, ${frozen} of them owe more than their pledges allow (spend-frozen, nothing moved)`);
        }
        if (enterprises === 0) db.prepare('DELETE FROM node_config WHERE key = ?').run(BACKING_DRIFT_SAID_KEY);
        else db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(BACKING_DRIFT_SAID_KEY, counts);
    } catch (e) {
        console.error('[Boot] Could not count enterprises whose joining figures are above their pledges:', e);
    }
}

/** The keepers' known pledges to this enterprise, as its floor counts them (engine enterpriseKnownShareOf). */
export function enterpriseKnownShareOf(enterprisePubkey: string): number {
    return engine.enterpriseKnownShareOf(db, enterprisePubkey);
}

export function usableFloor(publicKey: string): number {
    return usableFloorWithKnownPledge(publicKey, 0);
}

/**
 * The usable floor as if this member had one Offer up and counting (shared, and at least one live): what sharing a first
 * Offer would open, read by the same function as the floor itself, never worked out from the gift's parts by hand (the
 * cap, a keeper's known pledges and a freeze all change it: DESIGN-credit-unlock-offer-fable.md §9 item 2). An
 * enterprise's floor ignores it (its line is its keepers' pledges).
 */
export function usableFloorIfShared(publicKey: string): number {
    return usableFloorWithKnownPledge(publicKey, 0, true);
}

/**
 * FLOOR_LOCKED's sentence with no Offer up: what one live Offer would open now. A member's is the part of the credit they
 * earned by trading; an enterprise's is the part of its own line (its keepers' pledges or its opening line), with its name.
 */
function noneUpSentence(publicKey: string): string {
    const m = db.prepare('SELECT is_treasury, callsign FROM members WHERE public_key = ?').get(publicKey) as { is_treasury?: number; callsign?: string } | undefined;
    if (m?.is_treasury) {
        const n = formatHundredths(Math.min(Math.abs(getEnterpriseUnderlyingFloor(publicKey).floor), offerCapForCount(1)), 'en');
        return tr("{name}'s credit line opens while it has an Offer up. Post one for {name}, and {n} Beans of it are ready to use.", { name: m.callsign?.trim() ?? '', n });
    }
    const { otherAllowance } = engine.getMemberTrustProfile(db, publicKey, 0);
    const n = formatHundredths(Math.min(engine.creditCap(db), Math.max(0, otherAllowance), offerCapForCount(1)), 'en');
    return tr('Credit you earned by trading is open while you have an Offer up. Post one, and {n} Beans of it are yours to use.', { n });
}

/**
 * A member's usable floor with `extraKnownPledged` more of their known grant pledged than is written: the floor binding
 * them with that pledge would leave (applicantCanBackPledge), read without writing it. An enterprise's own floor never
 * counts what it pledges as a keeper, so it ignores the extra. `ifShared`: as if one Offer were up and counting
 * (usableFloorIfShared).
 */
function usableFloorWithKnownPledge(publicKey: string, extraKnownPledged: number, ifShared = false): number {
    const m = db.prepare("SELECT is_treasury, paused, paused_at, paused_floor_snapshot_c, status FROM members WHERE public_key = ?").get(publicKey) as any;
    if (!m?.is_treasury) {
        const { floor, knownGrant, roomHeld, otherAllowance } = engine.getMemberTrustProfile(db, publicKey, extraKnownPledged);
        const liveOffers = ifShared ? Math.max(1, liveOfferCount(publicKey)) : liveOfferCount(publicKey);
        if (knownGrant <= 0 && roomHeld <= 0) return Math.max(floor, -offerCapForCount(liveOffers));
        // A confirmed member in a known community, or one a voucher or a member gave a credit line: that gift opens whole
        // once they have shared one Offer, ever; the bands on live Offers meter the rest (D7).
        const shared = ifShared || sharedOffer(publicKey);
        const usable = usableAllowance({ knownGrant, roomHeld, otherAllowance, cap: engine.creditCap(db), liveOffers, shared });
        return Math.max(floor, -usable);
    }

    if (m.status === 'completed') return 0;

    const { floor: underlyingFloor } = getEnterpriseUnderlyingFloor(publicKey);
    const underlyingAllowance = Math.abs(underlyingFloor);
    const liveOffers = liveOfferCount(publicKey);
    const covenantAllowance = offerCapForCount(liveOffers);
    const normalDerivedAllowance = Math.min(underlyingAllowance, covenantAllowance);

    // If enterprise is paused (docs/the-commons.md §2.2):
    if (m.paused === 1 && m.paused_floor_snapshot_c != null) {
        const pausedAt = m.paused_at ? new Date(m.paused_at).getTime() : Date.now();
        const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
        const isExpired = (Date.now() - pausedAt) > ninetyDaysMs;

        if (!isExpired) {
            const snapshotAllowance = Math.abs(Number(m.paused_floor_snapshot_c));
            // While paused (up to 90 days):
            // - Covenant floor can never pull it below snapshot (even with 0 offers).
            // - Earned growth still counts (if earned credit raises the floor, use the higher value).
            // - Keeper exits still release backing (if backing is removed, floor drops accordingly).
            // Formula: max(snapshot, derived) where snapshot expires at 90 days. Keeper backing release overrides snapshot floor.
            const effectiveAllowance = underlyingAllowance < snapshotAllowance
                ? underlyingAllowance  // backing withdrawn — override snapshot
                : Math.max(snapshotAllowance, underlyingAllowance);  // earned growth raises it
            return -Math.max(effectiveAllowance, normalDerivedAllowance);
        }
    }

    return -normalDerivedAllowance;
}

/**
 * Does this member hold the treasury operator capability AT ALL — i.e. may they steward *something*?
 * This is the coarse prerequisite (members.can_operate, set via adminSetOperator), plus the system
 * admin who always holds it.
 *
 * ⚠️ This is NOT an authorisation check. It answers "is this person a keeper?", never "may they
 * drive THIS enterprise?" — use canOperateTreasury() for that. Before #106 the two questions had the
 * same answer, which is exactly the bug: granting someone the egg flock also handed them every other
 * treasury on the node.
 *
 * Distinct from the 'Steward' tier (a cosmetic badge) and from node role (replication topology).
 */
export function canOperate(publicKey: string): boolean {
    if (isAdminPubkey(publicKey)) return true;
    // A visitor's row stewards nothing, whatever switch it holds from before visitors were refused one.
    const row = db.prepare("SELECT can_operate, is_visitor FROM members WHERE public_key = ?").get(publicKey) as any;
    return !!row?.can_operate && !row.is_visitor;
}

/**
 * May this member drive THIS specific community enterprise? (#106)
 *
 * Authority requires BOTH the master switch (members.can_operate) and an explicit
 * treasury_operators binding, so an admin can suspend a steward node-wide without losing their
 * per-enterprise assignments. adminAssignTreasuryOperator sets the flag automatically, so a row can
 * never be silently inert.
 *
 * Gated for SPENDING operations: post offer, post need, approve a bid, complete and pay, sweep the balance,
 * and fund a federation commission.
 * NO admin bypass: requires a real treasury_operators row, exactly as for anyone else.
 *
 * An admin can rescue an abandoned enterprise by explicitly appointing themselves via
 * adminAssignTreasuryOperator, which creates a public, recorded, revocable binding.
 *
 * The actor's account must also be 'active'. A suspend_member Decision sets status = 'disabled' and
 * leaves can_operate and the binding alone, so without this a keeper the community suspended could
 * still list, edit and pay out as the enterprise. Checked here rather than in canOperate(), whose other
 * callers (getBalance, keeperOf) only drive what the client shows; admin moderation goes through
 * canAdministerTreasury, which returns before reaching this.
 */
export function canOperateTreasury(publicKey: string, treasuryPubkey: string): boolean {
    if (!canOperate(publicKey)) return false;
    // A visitor's row keeps no enterprise, whatever keeper row it holds from before visitors were refused one.
    const row = db.prepare(`
        SELECT 1 FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.member_pubkey = ? AND o.treasury_pubkey = ? AND m.status = 'active' AND m.is_visitor = 0
    `).get(publicKey, treasuryPubkey);
    return !!row;
}

/**
 * May this actor perform REPAIR AND MODERATION actions on this enterprise?
 * Covers non-spending administrative actions: pausing an enterprise, unbinding a keeper,
 * archiving an abandoned enterprise, taking down a listing.
 *
 * The node admin IS allowed here (break-glass repair / moderation authority), as is any
 * legitimate keeper of the enterprise.
 */
export function canAdministerTreasury(publicKey: string, treasuryPubkey: string): boolean {
    if (publicKey === 'admin' || publicKey === 'owner:password' || isAdminPubkey(publicKey)) return true;
    return canOperateTreasury(publicKey, treasuryPubkey);
}

/**
 * Who hears of an application to keep an enterprise: the applicant, and the people GET .../keepers/requests
 * lets read it (the lead or sole keeper, and node admins). It names the applicant and what they pledge.
 */
function keeperRequestRecipients(enterprisePubkey: string, applicantPubkey: string): string[] {
    const candidates = new Set<string>([
        ...(db.prepare('SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = ?').all(enterprisePubkey) as any[]).map(r => r.member_pubkey),
        ...listNodeRoles().map(r => r.member_pubkey),
        ...(getAdminPubkey() ? [getAdminPubkey()] : []),
    ]);
    return [applicantPubkey, ...[...candidates].filter(pk => pk !== applicantPubkey && isLeadOrSoleKeeperOrAdmin(enterprisePubkey, pk))];
}

/**
 * Authority predicate for enterprise lead-level governance (docs/the-commons.md §2.2, §2.3).
 * Matches the authority predicate initiateWindUp and finaliseWindUp use:
 * the lead keeper, the sole keeper, or a node admin.
 *
 * The ACTOR must be active with the operator switch on. The sole-keeper COUNT is every binding, suspended
 * keepers included: a suspended keeper keeps their row (adminSetOperator, the suspend_member Decision), a
 * removed one does not. Counting only active keepers would let a community's suspension of the lead turn
 * the remaining keeper into a "sole keeper" who could approve keepers and wind the enterprise up alone
 * (PR #838 B1). A visitor's row is no actor here, whatever keeper row it holds from before visitors were refused one; it
 * still counts as a binding, as a suspended keeper does.
 */
export function isLeadOrSoleKeeperOrAdmin(enterprisePubkey: string, actorPubkey: string): boolean {
    if (isAdminPubkey(actorPubkey)) return true;
    const mem = db.prepare("SELECT status, can_operate, is_visitor FROM members WHERE public_key = ?").get(actorPubkey) as any;
    if (!mem || mem.is_visitor || mem.status !== 'active' || mem.can_operate !== 1) return false;
    const op = db.prepare("SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?").get(enterprisePubkey, actorPubkey) as any;
    if (!op) return false;
    const opCount = (db.prepare("SELECT COUNT(*) as c FROM treasury_operators WHERE treasury_pubkey = ?").get(enterprisePubkey) as any)?.c ?? 0;
    const isSoleKeeper = opCount === 1;
    const isLead = op.role === 'lead';
    return isLead || isSoleKeeper;
}

/**
 * Which enterprises does this member keep? Drives the Commons tab's per-enterprise controls —
 * the client needs the list, not a boolean, to know which cards get an operate panel.
 *
 * No admin bypass: an admin sees only the enterprises they have explicitly been appointed to keep.
 */
export function keeperOf(publicKey: string): string[] {
    if (!canOperate(publicKey)) return [];
    // Same account-status rule as canOperateTreasury: a keeper a Decision suspended keeps their binding but
    // cannot act, so the client must not be told they operate anything (#845 follow-up).
    return (db.prepare(`
        SELECT o.treasury_pubkey FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.member_pubkey = ? AND m.status = 'active' AND m.is_visitor = 0
    `).all(publicKey) as any[]).map(r => r.treasury_pubkey);
}

/**
 * Who keeps this enterprise? Public — stewardship is transparent to members by design
 * (docs/community-governance.md), so a community can see who is accountable for what.
 * Suspended keepers (operator switch off, or account not active) are listed with `suspended: true` rather
 * than hidden: they still count toward "sole keeper" (isLeadOrSoleKeeperOrAdmin), so hiding them would
 * show one keeper while the server says there are two. They cannot act; nor can a visitor's row, listed the same way.
 */
export function treasuryKeepers(treasuryPubkey: string): Array<{
    publicKey: string;
    callsign: string;
    avatarUrl: string | null;
    grantedAt: string | null;
    role: string;
    backing_c: number;
    lastActiveAt: string | null;
    suspended: boolean;
}> {
    return (db.prepare(`
        SELECT m.public_key, m.callsign, m.avatar_ref, o.granted_at, o.role, o.backing_c, m.last_active_at, m.joined_at,
               m.can_operate, m.status, m.is_visitor
        FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ?
        ORDER BY o.granted_at
    `).all(treasuryPubkey) as any[]).map(r => ({
        publicKey: r.public_key,
        callsign: r.callsign,
        avatarUrl: avatarUrlOf(r.public_key, r.avatar_ref),
        grantedAt: r.granted_at ?? null,
        role: r.role || 'keeper',
        backing_c: Number(r.backing_c || 0),
        lastActiveAt: lastActiveForViewer(r.last_active_at || r.joined_at, r.public_key),
        suspended: r.can_operate !== 1 || r.status !== 'active' || !!r.is_visitor,
    }));
}

/**
 * Bind a member to one enterprise. Also raises the can_operate master switch, so an assignment is
 * never silently inert. `grantedBy` records the granting admin's pubkey today, and is deliberately
 * untyped so an `appoint` Decision id can be recorded here later without a migration.
 */
export function clearEnterpriseFloorCache(enterprisePubkey?: string): void {
    engine.clearEnterpriseFloorCache(db, enterprisePubkey);
}

export function getEnterpriseFloor(enterprisePubkey: string): engine.EnterpriseFloorInfo {
    return engine.getEnterpriseFloor(db, enterprisePubkey);
}

export function adminAssignTreasuryOperator(treasuryPubkey: string, memberPubkey: string, grantedBy = 'admin'): { ok: true } {
    // A visitor's row keeps nothing, as a key with no row keeps nothing (getActingMember).
    const member = getActingMember(memberPubkey);
    if (!member) throw new Error('Member not found');
    if (member.isTreasury) throw new Error('A treasury cannot keep another treasury');
    const t = db.prepare("SELECT is_treasury FROM members WHERE public_key = ?").get(treasuryPubkey) as any;
    if (!t?.is_treasury) throw new Error('Not a treasury');

    db.transaction(() => {
        // A binding with no backing: a keeper backs an enterprise only by a pledge (pledgeEnterpriseBacking), the rows
        // every floor reads. Assigning someone already bound leaves their binding, and the figure they joined with, as it is.
        const bound = db.prepare(`INSERT INTO treasury_operators (treasury_pubkey, member_pubkey, role, granted_by)
                    VALUES (?, ?, 'keeper', ?)
                    ON CONFLICT(treasury_pubkey, member_pubkey) DO NOTHING`).run(treasuryPubkey, memberPubkey, grantedBy);
        // Only a new binding changes who reads its listings as they are.
        if (bound.changes > 0) engine.keepersChanged(db, treasuryPubkey);
        db.prepare("UPDATE members SET can_operate = 1 WHERE public_key = ?").run(memberPubkey);
    })();
    clearEnterpriseFloorCache(treasuryPubkey);
    broadcast({ type: 'profile_updated', publicKey: memberPubkey });
    return { ok: true };
}

/**
 * Unbind a member from one enterprise. Symmetric with assign (docs/community-governance.md asks for
 * appoint/remove to be one primitive, so removal needs no separate workflow).
 *
 * Clears can_operate once a member keeps nothing, so `canOperate()` keeps meaning "is a keeper"
 * and the fleet manager's display stays truthful.
 *
 * Handles keeper exit backing release/covenant lock (docs/the-commons.md §2.6).
 */
export function adminRevokeTreasuryOperator(treasuryPubkey: string, memberPubkey: string): { ok: true } {
    let promoted: string | null = null;
    db.transaction(() => {
        promoted = keeperLeaves(treasuryPubkey, memberPubkey, 'admin').promoted;
    })();
    clearEnterpriseFloorCache(treasuryPubkey);
    broadcast({ type: 'profile_updated', publicKey: memberPubkey });
    if (promoted) broadcast({ type: 'profile_updated', publicKey: promoted });
    broadcast({ type: 'profile_updated', publicKey: treasuryPubkey });
    return { ok: true };
}

/**
 * The allowance the enterprise would still have from everyone else's pledges if this keeper's pledge went: the spend
 * check's limit without them (engine enterpriseAllowance), the bigger of the legacy floor or the other active, unfrozen
 * keepers' pledges, capped.
 */
function allowanceWithoutKeeper(treasuryPubkey: string, memberPubkey: string): number {
    return engine.enterpriseAllowance(db, treasuryPubkey, memberPubkey).allowance;
}

/**
 * A keeper's pledge makes its enterprise's credit floor (engine trust.ts), so a standby writes none of its own, as it makes
 * no Bean move (config/node-role.ts assertLedgerWritable, director 2026-09-28): its pledges are its main server's, which
 * its import alone writes (engine/sync.ts mergeEnterprisePledges). Every pledge writer calls this before it writes: a pledge,
 * its release (whole, or partial with the rest pledged again under a new id), a keeper's binding with a pledge and an
 * unbinding that settles one; the wind-up's release is inside conservingTransaction, which refuses first. The routes that
 * only write a pledge answer the same refusal before their handler runs (routes/standby-ledger-gate.ts).
 */
function assertPledgeWritable(): void {
    assertLedgerWritable();
}

function activePledgeTotal(treasuryPubkey: string, memberPubkey: string): number {
    const row = db.prepare(
        "SELECT COALESCE(SUM(amount_c), 0) as total FROM enterprise_pledges WHERE keeper = ? AND enterprise = ? AND released_at IS NULL"
    ).get(memberPubkey, treasuryPubkey) as any;
    return Number(row?.total || 0);
}

/** The known part of one keeper's active pledge to one enterprise (engine known-floor.ts KNOWN_PLEDGE_PREFIX). */
function activeKnownPledge(treasuryPubkey: string, memberPubkey: string): number {
    const row = db.prepare(
        "SELECT COALESCE(SUM(amount_c), 0) as total FROM enterprise_pledges WHERE keeper = ? AND enterprise = ? AND released_at IS NULL AND id LIKE 'known:%'"
    ).get(memberPubkey, treasuryPubkey) as any;
    return Number(row?.total || 0);
}

/** A keeper's earned credit not yet pledged (main's Rule 3 headroom; known pledges draw on their known grant instead). */
function earnedPledgeRoom(keeperPubkey: string): number {
    const { earnedCredit } = getMemberTrustProfile(keeperPubkey);
    const row = db.prepare(
        "SELECT COALESCE(SUM(amount_c), 0) as total FROM enterprise_pledges WHERE keeper = ? AND released_at IS NULL AND id NOT LIKE 'known:%'"
    ).get(keeperPubkey) as any;
    return Math.max(0, earnedCredit - Number(row?.total || 0));
}

/**
 * Write one keeper's pledge to one enterprise as up to two rows: the earned part as on main, the known part under the
 * known prefix. Runs inside the caller's transaction.
 */
function insertPledgeRows(keeperPubkey: string, enterprisePubkey: string, earnedPart: number, knownPart: number, at: string): string {
    let id = '';
    if (earnedPart > 0) {
        id = crypto.randomUUID();
        db.prepare(`INSERT INTO enterprise_pledges (id, keeper, enterprise, amount_c, pledged_at, released_at) VALUES (?, ?, ?, ?, ?, NULL)`)
            .run(id, keeperPubkey, enterprisePubkey, earnedPart, at);
    }
    if (knownPart > 0) {
        const knownId = engine.KNOWN_PLEDGE_PREFIX + crypto.randomUUID();
        db.prepare(`INSERT INTO enterprise_pledges (id, keeper, enterprise, amount_c, pledged_at, released_at) VALUES (?, ?, ?, ?, ?, NULL)`)
            .run(knownId, keeperPubkey, enterprisePubkey, knownPart, at);
        if (!id) id = knownId;
    }
    return id;
}

/**
 * Split a new pledge: earned headroom first, then half the keeper's known grant. A known part comes off the keeper's own
 * known line, so it is refused while their own debt is using that line (their balance would fall below their new floor):
 * the same lock a pledge has on the enterprise side. Runs inside the caller's transaction, after the rows are written.
 */
function splitNewPledge(keeperPubkey: string, amount: number): { earnedPart: number; knownPart: number } {
    const earnedRoom = earnedPledgeRoom(keeperPubkey);
    const knownRoom = engine.knownPledgeRoom(db, keeperPubkey);
    if (amount > earnedRoom + knownRoom) {
        // With no known grant to draw on (the dial off, or not confirmed) it is main's refusal, word for word.
        if (engine.memberKnownGrant(db, keeperPubkey) === 0) {
            throw new Error(tr('Pledge amount ({amount}) exceeds available earned credit ({earnedRoom} available to add across all enterprises)', { amount: formatHundredths(amount, 'en'), earnedRoom: formatHundredths(earnedRoom, 'en') }));
        }
        throw new Error(tr('Pledge amount ({amount}) exceeds what you can pledge ({room} available: {earnedRoom} earned credit, {knownRoom} from your known floor)',
            { amount: formatHundredths(amount, 'en'), room: formatHundredths(earnedRoom + knownRoom, 'en'), earnedRoom: formatHundredths(earnedRoom, 'en'), knownRoom: formatHundredths(knownRoom, 'en') }));
    }
    const earnedPart = Math.min(amount, earnedRoom);
    return { earnedPart, knownPart: amount - earnedPart };
}

/**
 * The keeper's own figures go only into their own refusal. Where someone else reads it (the lead keeper or an admin
 * approving them, or the scheduler storing a failed change), the caller passes `othersRefusal`, a refusal in words.
 */
function assertKeeperOwnDebtCovered(keeperPubkey: string, othersRefusal?: string): void {
    const balance = ledger.getAccount(keeperPubkey).balance_c;
    const floor = usableFloor(keeperPubkey);
    if (balance < floor) {
        // A refusal, not a passing database error: the scheduler's applyKeeperChange closes the change instead of retrying it.
        throw new KeeperChangeRefused(othersRefusal ?? tr('Your own balance ({balance} beans) is using your known floor. Pledging that part to an enterprise would take you below your own floor ({floor} beans); pay down first or pledge less.', { balance: formatHundredths(balance, 'en'), floor: formatHundredths(floor, 'en') }));
    }
}

/**
 * Remove one keeper binding and settle their pledge (docs/the-commons.md §2.6). Runs inside the caller's
 * transaction; the caller clears the floor cache and broadcasts.
 * Solvent (or the remaining keepers cover the deficit): the pledge is released in full.
 * Otherwise: the part of the pledge the deficit still needs stays locked, the rest is released (Rule 3).
 */
function unbindKeeper(treasuryPubkey: string, memberPubkey: string): void {
    // Their pledge is settled below, a write of the enterprise's credit floor: never on a standby (assertPledgeWritable),
    // and refused before the binding goes, so the caller's transaction writes nothing.
    const keeperPledge = activePledgeTotal(treasuryPubkey, memberPubkey);
    if (keeperPledge > 0) assertPledgeWritable();
    const unbound = db.prepare("DELETE FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .run(treasuryPubkey, memberPubkey);
    if (unbound.changes > 0) {
        engine.keepersChanged(db, treasuryPubkey);
        // A project's maker no longer stands in for its cancel once a keeper has left it (db.ts mayCancelProject).
        noteKeeperLeftProject(treasuryPubkey);
    }
    const left = db.prepare("SELECT COUNT(*) AS c FROM treasury_operators WHERE member_pubkey = ?")
        .get(memberPubkey) as any;
    if (!left?.c) db.prepare("UPDATE members SET can_operate = 0 WHERE public_key = ?").run(memberPubkey);

    if (keeperPledge > 0) {
        const deficit = Math.max(0, -getBalance(treasuryPubkey).balance_c);
        const otherAllowance = allowanceWithoutKeeper(treasuryPubkey, memberPubkey);
        if (otherAllowance >= deficit) {
            db.prepare(
                "UPDATE enterprise_pledges SET released_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE keeper = ? AND enterprise = ? AND released_at IS NULL"
            ).run(memberPubkey, treasuryPubkey);
        } else {
            const lockedNeeded = Math.min(keeperPledge, deficit - otherAllowance);
            const toRelease = keeperPledge - lockedNeeded;
            if (toRelease > 0) {
                // The known part is released first, as releaseEnterpriseBacking does; what stays locked keeps its kind.
                const knownLocked = Math.max(0, activeKnownPledge(treasuryPubkey, memberPubkey) - toRelease);
                const nowIso = new Date().toISOString();
                db.prepare(
                    "UPDATE enterprise_pledges SET released_at = ? WHERE keeper = ? AND enterprise = ? AND released_at IS NULL"
                ).run(nowIso, memberPubkey, treasuryPubkey);
                insertPledgeRows(memberPubkey, treasuryPubkey, lockedNeeded - knownLocked, knownLocked, nowIso);
            }
        }
    }

    // Nothing pending may still name someone who has left: a change about them, or one they made as lead.
    closePendingKeeperChangesFor(treasuryPubkey, memberPubkey, 'They are no longer a keeper of this enterprise');
}

/**
 * A keeper leaves one enterprise: they step down, an admin unbinds them, or they delete their account (purgeMemberSelf).
 * unbindKeeper; if they were the lead, their place is handed on by answer G's rule (promoteOrPauseAfterLeadLeft); and a
 * succession proposal naming them as the candidate is moot. `by` is who paused the enterprise if nobody is left. Runs
 * inside the caller's transaction; the caller clears the floor cache and broadcasts.
 */
function keeperLeaves(enterprisePubkey: string, memberPubkey: string, by: string): { promoted: string | null; paused: boolean } {
    assertPlainTablesWritable();
    const wasLead = (db.prepare("SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .get(enterprisePubkey, memberPubkey) as any)?.role === 'lead';
    unbindKeeper(enterprisePubkey, memberPubkey);
    const result = wasLead ? promoteOrPauseAfterLeadLeft(enterprisePubkey, by) : { promoted: null, paused: false };
    db.prepare(`UPDATE enterprise_succession_proposals SET status = 'cancelled', closed_reason = 'candidate_gone'
                WHERE enterprise_pubkey = ? AND candidate_pubkey = ? AND status = 'active'`).run(enterprisePubkey, memberPubkey);
    return result;
}

/**
 * The lead has gone (removed by a community Decision, stepped down, unbound by an admin, or deleted their account) — answer G,
 * 2026-09-19. The longest-serving remaining ACTIVE keeper becomes lead at once, marked auto-promoted so the
 * other keepers may run succession immediately to choose someone else. No active keeper left: the enterprise
 * pauses (its next step is wind-up). Runs inside the caller's transaction; the caller broadcasts.
 */
export function promoteOrPauseAfterLeadLeft(enterprisePubkey: string, by: string): { promoted: string | null; paused: boolean } {
    assertPlainTablesWritable();
    if (db.prepare("SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND role = 'lead'").get(enterprisePubkey)) {
        return { promoted: null, paused: false };
    }
    const nowIso = new Date().toISOString();
    // A proposal to replace the departed lead is moot.
    db.prepare(`UPDATE enterprise_succession_proposals SET status = 'cancelled', closed_reason = 'lead_changed'
                WHERE enterprise_pubkey = ? AND status = 'active'`).run(enterprisePubkey);

    // Never a visitor's row: it acts for no enterprise (isActiveKeeperOf).
    const next = db.prepare(`
        SELECT o.member_pubkey FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ? AND m.status = 'active' AND COALESCE(m.can_operate, 0) = 1 AND m.is_visitor = 0
        ORDER BY o.granted_at ASC, o.rowid ASC
        LIMIT 1
    `).get(enterprisePubkey) as any;
    if (next) {
        db.prepare("UPDATE treasury_operators SET role = 'lead', auto_promoted_at = ? WHERE treasury_pubkey = ? AND member_pubkey = ?")
            .run(nowIso, enterprisePubkey, next.member_pubkey);
        return { promoted: next.member_pubkey, paused: false };
    }

    const ent = db.prepare("SELECT paused, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!ent || ent.paused === 1 || ent.status === 'completed') return { promoted: null, paused: ent?.paused === 1 };
    const currentUsable = usableFloor(enterprisePubkey);
    const { floor: underlyingFloor } = getEnterpriseUnderlyingFloor(enterprisePubkey);
    const snapshot = currentUsable !== 0 ? currentUsable : underlyingFloor;
    db.prepare("UPDATE members SET paused = 1, paused_at = ?, paused_by = ?, paused_floor_snapshot_c = ? WHERE public_key = ?")
        .run(nowIso, by, snapshot, enterprisePubkey);
    // Its listings leave the board (engine posts.ts leaves a paused author's out). Its callers announce the pause on the
    // member feed only (profile_updated, enterprise_keeper_stepped_down), which a socket off it never gets.
    ringListingDoorbell('post_removed');
    return { promoted: null, paused: true };
}

/**
 * Available earned credit that a keeper can pledge to back enterprises (docs/the-commons.md §2.4 Rule 3).
 * A keeper's earned credit is never deducted from their personal floor, but is counted once across all
 * enterprises they keep.
 * Pledges are incremental: headroom is earned credit minus ALL active pledges across all enterprises.
 * Returns 0 if account is inactive (disabled/pruned) or credit-frozen.
 */
export function getAvailableBacking(keeperPubkey: string, _forEnterprise?: string): number {
    const km = db.prepare("SELECT status, credit_frozen FROM members WHERE public_key = ?").get(keeperPubkey) as any;
    if (!km || km.status === 'disabled' || km.status === 'pruned' || km.credit_frozen === 1) {
        return 0;
    }
    // Earned credit not yet pledged, plus what is left of half their known grant (0 with the dial off).
    return earnedPledgeRoom(keeperPubkey) + engine.knownPledgeRoom(db, keeperPubkey);
}

/**
 * List active pledges backing an enterprise.
 */
export function getEnterprisePledges(enterprisePubkey: string): Array<{
    id: string;
    keeper: string;
    callsign: string;
    avatarUrl: string | null;
    amount_c: number;
    pledgedAt: string;
}> {
    return (db.prepare(`
        SELECT p.id, p.keeper, p.amount_c, p.pledged_at, m.callsign, m.avatar_ref
        FROM enterprise_pledges p
        JOIN members m ON m.public_key = p.keeper
        WHERE p.enterprise = ? AND p.released_at IS NULL
        ORDER BY p.pledged_at ASC
    `).all(enterprisePubkey) as any[]).map(r => ({
        id: r.id,
        keeper: r.keeper,
        callsign: r.callsign,
        avatarUrl: avatarUrlOf(r.keeper, r.avatar_ref),
        amount_c: Number(r.amount_c),
        pledgedAt: r.pledged_at,
    }));
}

/**
 * The one entry an enterprise's pledge list folds every known pledge into (engine known-floor.ts KNOWN_PLEDGE_PREFIX), for a
 * reader who is no owner or admin of the node. A known pledge is drawn from a confirmed keeper's known grant, so naming it
 * names a keeper the admins confirmed, and a confirmation stays private (Marty, 2026-10-21: "Hide the names").
 */
export const KNOWN_BACKING_ENTRY_ID = 'known';

/**
 * Who reads an enterprise's backing: the signer, if any, and whether they are an owner or admin of the node (a signer
 * isAdminPubkey passes, or the admin routes' own sign-in, which has no member key).
 */
export type BackingReader = { pubkey?: string; nodeAdmin: boolean };

export function backingReaderOf(pubkey: string | undefined): BackingReader {
    return { pubkey, nodeAdmin: !!pubkey && isAdminPubkey(pubkey) };
}

/**
 * The active pledges backing an enterprise, as `reader` may read them. An owner or admin of the node reads every pledge
 * as getEnterprisePledges lists it: they decided the confirmations. Anyone else reads each keeper's own (earned) pledges
 * named as today, and every known pledge folded into one entry last: id `known`, kind `known`, their sum, and no keeper,
 * name, photo or date (a known pledge is written as its keeper joins, so its date would match their row in the keepers list).
 */
export function getEnterprisePledgesForReader(enterprisePubkey: string, reader: BackingReader): Array<{
    id: string;
    kind?: 'known';
    keeper: string;
    callsign: string;
    avatarUrl: string | null;
    amount_c: number;
    pledgedAt: string | null;
}> {
    const pledges = getEnterprisePledges(enterprisePubkey);
    if (reader.nodeAdmin) return pledges;
    const isKnown = (p: { id: string }) => p.id.startsWith(engine.KNOWN_PLEDGE_PREFIX);
    const known = pledges.filter(isKnown);
    const named = pledges.filter(p => !isKnown(p));
    if (known.length === 0) return named;
    const amount = (known.reduce((sum, p) => sum + p.amount_c, 0));
    return [...named, { id: KNOWN_BACKING_ENTRY_ID, kind: 'known', keeper: '', callsign: '', avatarUrl: null, amount_c: amount, pledgedAt: null }];
}

/**
 * Who keeps this enterprise, as `reader` may read it. A keeper's `backing` is what they pledged as they joined, earned and
 * known together (bindApprovedKeeper), so beside the named pledges it would show whose part is known. An owner or admin of
 * the node, and the keeper on their own row, read it as treasuryKeepers gives it. To anyone else every keeper's backing is
 * their named pledges standing now, the ones getEnterprisePledgesForReader names; never their known part.
 */
export function treasuryKeepersForReader(treasuryPubkey: string, reader: BackingReader): ReturnType<typeof treasuryKeepers> {
    const keepers = treasuryKeepers(treasuryPubkey);
    if (reader.nodeAdmin) return keepers;
    const named = new Map((db.prepare(`
        SELECT keeper, SUM(amount_c) AS total FROM enterprise_pledges
        WHERE enterprise = ? AND released_at IS NULL AND id NOT LIKE 'known:%'
        GROUP BY keeper
    `).all(treasuryPubkey) as { keeper: string; total: number }[]).map(r => [r.keeper, (Number(r.total))]));
    return keepers.map(k => k.publicKey === reader.pubkey ? k : { ...k, backing_c: named.get(k.publicKey) ?? 0 });
}

/**
 * An enterprise's pledges changed. It reaches every member socket, so it names the enterprise only: with the keeper whose
 * pledge it was, a member who re-reads would see the folded total move and that keeper's named pledges stay, and so whose
 * known part it was (getEnterprisePledgesForReader). No app reads more of it than its type.
 */
function broadcastPledgesChanged(enterprisePubkey: string): void {
    broadcast({ type: 'enterprise_pledge_updated', enterprise: enterprisePubkey });
}

/**
 * List active pledges made by a keeper.
 */
export function getKeeperPledges(keeperPubkey: string): Array<{
    id: string;
    enterprise: string;
    callsign: string;
    avatarUrl: string | null;
    amount_c: number;
    pledgedAt: string;
}> {
    return (db.prepare(`
        SELECT p.id, p.enterprise, p.amount_c, p.pledged_at, m.callsign, m.avatar_ref
        FROM enterprise_pledges p
        JOIN members m ON m.public_key = p.enterprise
        WHERE p.keeper = ? AND p.released_at IS NULL
        ORDER BY p.pledged_at ASC
    `).all(keeperPubkey) as any[]).map(r => ({
        id: r.id,
        enterprise: r.enterprise,
        callsign: r.callsign,
        avatarUrl: avatarUrlOf(r.enterprise, r.avatar_ref),
        amount_c: Number(r.amount_c),
        pledgedAt: r.pledged_at,
    }));
}

/**
 * Explicit, once-only backing pledge of a keeper's earned credit to back an enterprise (docs/the-commons.md §2.4 Rules 1-4).
 * Gated by keepership (must have a treasury_operators row and can_operate = 1).
 */
export function pledgeEnterpriseBacking(
    enterprisePubkey: string,
    keeperPubkey: string,
    amount: number
): { id: string; enterprise: string; keeper: string; amount_c: number; pledgedAt: string } {
    assertPledgeWritable();
    const res = db.transaction(() => {
        const t = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
        if (!t?.is_treasury) throw new Error(word('Not an enterprise'));
        if (t.status === 'disabled' || t.status === 'pruned') {
            throw new Error(word('This enterprise has been closed, so no backing can be pledged to it.'));
        }

        const km = db.prepare("SELECT status, can_operate, credit_frozen FROM members WHERE public_key = ?").get(keeperPubkey) as any;
        if (!km || km.status === 'disabled' || km.status === 'pruned') {
            throw new Error(word('Your account is not active, so you cannot back this enterprise.'));
        }
        if (km.credit_frozen === 1) {
            throw new Error(word('Your credit is frozen, so you cannot back this enterprise.'));
        }

        if (!canOperateTreasury(keeperPubkey, enterprisePubkey)) {
            throw new Error(word('You are not an authorized keeper of this enterprise'));
        }

        // Whole hundredths above 0 (every boundary asks isHundredths; the routes read it through money-body.ts).
        const parsedAmount = amount;
        if (!isHundredths(parsedAmount) || parsedAmount <= 0) {
            throw new Error(word('Pledge amount must be a positive number'));
        }

        // Earned credit first (main's Rule 3), then half the keeper's known grant (engine known-floor.ts, the bound).
        const { earnedPart, knownPart } = splitNewPledge(keeperPubkey, parsedAmount);

        const pledgeToAdd = parsedAmount;
        const pledgedAt = new Date().toISOString();
        const pledgeId = insertPledgeRows(keeperPubkey, enterprisePubkey, earnedPart, knownPart, pledgedAt);
        if (knownPart > 0) assertKeeperOwnDebtCovered(keeperPubkey);


        return { id: pledgeId, enterprise: enterprisePubkey, keeper: keeperPubkey, amount_c: pledgeToAdd, pledgedAt };
    })();

    clearEnterpriseFloorCache(enterprisePubkey);
    broadcastPledgesChanged(enterprisePubkey);
    return res;
}

/**
 * Release backing pledge from an enterprise (docs/the-commons.md §2.4 Rule 3).
 * Covenant: a keeper can release only what leaves the enterprise above its current deficit.
 */
export function releaseEnterpriseBacking(
    enterprisePubkey: string,
    keeperPubkey: string,
    amountToRelease?: number
): { releasedAmount: number; remainingPledge: number } {
    assertPledgeWritable();
    const res = db.transaction(() => {
        const t = db.prepare("SELECT is_treasury FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
        if (!t?.is_treasury) throw new Error(word('Not an enterprise'));

        const activeRow = db.prepare(
            "SELECT COALESCE(SUM(amount_c), 0) as total FROM enterprise_pledges WHERE keeper = ? AND enterprise = ? AND released_at IS NULL"
        ).get(keeperPubkey, enterprisePubkey) as any;
        const currentKeeperPledge = Number(activeRow?.total || 0);

        const bound = db.prepare("SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?").get(enterprisePubkey, keeperPubkey);
        const hasActivePledge = currentKeeperPledge > 0;
        // A visitor's row is neither, whatever it holds from before visitors were refused a keeper's row.
        if (((!bound && !hasActivePledge) || isVisitorKey(keeperPubkey)) && !isAdminPubkey(keeperPubkey)) {
            throw new Error(word('You are not an authorized keeper or pledge holder of this enterprise'));
        }

        if (currentKeeperPledge <= 0) {
            throw new Error(word('No active backing pledge found for this enterprise'));
        }

        let toRelease = (amountToRelease !== undefined && amountToRelease !== null) ? Number(amountToRelease) : currentKeeperPledge;
        if (!Number.isFinite(toRelease) || toRelease <= 0) {
            throw new Error(word('Release amount must be a positive number'));
        }
        toRelease = Math.min(toRelease, currentKeeperPledge);

        // Covenant check: enterprise balance deficit
        const balance = getBalance(enterprisePubkey).balance_c;
        const deficit = Math.max(0, -balance);

        const remainingPledge = currentKeeperPledge - toRelease;
        // The known part goes first (it gives the keeper their own known line back); the rest is pledged again as before.
        const knownPledge = activeKnownPledge(enterprisePubkey, keeperPubkey);
        const knownRemaining = Math.max(0, knownPledge - toRelease);
        const nowIso = new Date().toISOString();

        if (toRelease <= knownPledge) {
            // Inside the known part, only the known rows are written again: the keeper's named (earned) rows keep their ids
            // and dates. Re-dated beside a fold that moves, they would tie the move to this keeper, and so say whose known
            // part it was (getEnterprisePledgesForReader). The sums are the ones the branch below leaves.
            db.prepare(
                "UPDATE enterprise_pledges SET released_at = ? WHERE keeper = ? AND enterprise = ? AND released_at IS NULL AND id LIKE 'known:%'"
            ).run(nowIso, keeperPubkey, enterprisePubkey);
            insertPledgeRows(keeperPubkey, enterprisePubkey, 0, knownRemaining, nowIso);
        } else {
            db.prepare(
                "UPDATE enterprise_pledges SET released_at = ? WHERE keeper = ? AND enterprise = ? AND released_at IS NULL"
            ).run(nowIso, keeperPubkey, enterprisePubkey);
            insertPledgeRows(keeperPubkey, enterprisePubkey, remainingPledge - knownRemaining, knownRemaining, nowIso);
        }

        // The covenant, on the spend check's limit after the release (engine enterpriseAllowance: the legacy floor or the
        // earned pledges + known pledges as the floor counts them, whichever is bigger); refused, the transaction writes nothing.
        const newAllowance = engine.enterpriseAllowance(db, enterprisePubkey).allowance;
        if (newAllowance < deficit) {
            throw new Error(tr('Cannot release backing: enterprise is in deficit ({deficit} beans) and remaining allowance ({allowance} beans) would not cover it', { deficit: formatHundredths(deficit, 'en'), allowance: formatHundredths(newAllowance, 'en') }));
        }

        return { releasedAmount: toRelease, remainingPledge };
    })();

    clearEnterpriseFloorCache(enterprisePubkey);
    broadcastPledgesChanged(enterprisePubkey);
    return res;
}

// -------------------------------------------------------------------------------------
// Enterprise Keepers: Join Requests & Lead Succession (docs/the-commons.md §2.3, §2.4 Rule 3, §2.6)
// -------------------------------------------------------------------------------------

export interface KeeperJoinRequest {
    id: string;
    enterprisePubkey: string;
    memberPubkey: string;
    callsign?: string;
    avatarUrl?: string | null;
    /** What they pledge as they join, earned and known together; who else reads it whole, keeperPledgeForReader. */
    pledgedBacking: number;
    /** Set by keeperRequestForReader: true when pledgedBacking is the pledge's named part only. */
    namedBackingOnly?: boolean;
    status: 'pending' | 'approved' | 'declined' | 'cancelled';
    createdAt: string;
    decidedAt?: string | null;
    decidedBy?: string | null;
    /**
     * On a pending request, whether approving it would go through as far as the applicant's standing goes
     * (applicantCanBackPledge: not frozen, the pledge fits, the own-debt lock wouldn't refuse); null on a closed one.
     * Everyone who may read the request gets this yes or no; the figure itself is private (it carries their known grant,
     * which an admin may lower, raise or freeze), so it is only ever added to the applicant's own view (myPendingRequest).
     */
    canBackPledge: boolean | null;
    earnedCredit?: number;
    /** Approved by the lead and waiting out the other keepers' 3-day objection window (answer A). */
    pendingChange?: KeeperChangeInfo | null;
}

/**
 * A member asks to join an enterprise as a keeper, with an explicit backing pledge (0 .. available).
 * (docs/the-commons.md §2.3, §2.4 Rule 3).
 * A pledge of 0 is valid. Re-validated at request time AND at approval time.
 */
export function requestToJoinEnterprise(
    enterprisePubkey: string,
    memberPubkey: string,
    pledgedBacking: number
): KeeperJoinRequest {
    assertPlainTablesWritable();
    const ent = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!ent || !ent.is_treasury) {
        throw new Error(word('Not an enterprise'));
    }
    if (ent.status === 'completed') {
        throw new Error(word('Completed enterprise accepts no requests'));
    }
    if (ent.status === 'disabled' || ent.status === 'pruned') {
        throw new Error(word('This enterprise has been closed'));
    }

    // A visitor's row is refused as a key with no row is.
    const km = db.prepare("SELECT status, credit_frozen, is_visitor FROM members WHERE public_key = ?").get(memberPubkey) as any;
    if (!km || km.is_visitor || km.status !== 'active') {
        throw new Error(word('Your account is not active, so you cannot join as a keeper'));
    }
    if (km.credit_frozen === 1) {
        throw new Error(word('Your credit is frozen, so you cannot join as a keeper'));
    }
    if (isOperatorSwitchedOff(memberPubkey)) {
        throw new Error(word('Your operator access is switched off by a node admin, so you cannot join as a keeper'));
    }

    const existingOp = db.prepare(
        "SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?"
    ).get(enterprisePubkey, memberPubkey);
    if (existingOp) {
        throw new Error(word('Already a keeper of this enterprise'));
    }

    const pending = db.prepare(
        "SELECT 1 FROM enterprise_keeper_requests WHERE enterprise_pubkey = ? AND member_pubkey = ? AND status = 'pending'"
    ).get(enterprisePubkey, memberPubkey);
    if (pending) {
        throw new Error(word('A pending request already exists for this enterprise'));
    }

    // Whole hundredths, 0 or more (the route reads it with optionalHundredthsOf; every other caller is asked the same here).
    const parsedAmount = pledgedBacking;
    if (!isHundredths(parsedAmount) || parsedAmount < 0) {
        throw new Error(word('Pledge amount must be non-negative'));
    }

    const available = getAvailableBacking(memberPubkey);
    if (parsedAmount > available) {
        throw new Error(tr('Pledge amount ({amount}) exceeds available earned credit ({available} available to back across all enterprises)', { amount: formatHundredths(parsedAmount, 'en'), available: formatHundredths(available, 'en') }));
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(`
        INSERT INTO enterprise_keeper_requests (id, enterprise_pubkey, member_pubkey, pledged_backing_c, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)
    `).run(id, enterprisePubkey, memberPubkey, parsedAmount, now);

    broadcast({ type: 'enterprise_keeper_request_created', enterprisePubkey, memberPubkey, requestId: id, pledgedBacking: parsedAmount }, keeperRequestRecipients(enterprisePubkey, memberPubkey));

    return {
        id,
        enterprisePubkey,
        memberPubkey,
        pledgedBacking: parsedAmount,
        status: 'pending',
        createdAt: now,
        canBackPledge: true, // checked just above
    };
}

/**
 * List keeper requests for an enterprise, visible to keepers / applicants.
 */
export function getKeeperRequests(enterprisePubkey: string, filterStatus?: string): KeeperJoinRequest[] {
    let sql = `
        SELECT r.id, r.enterprise_pubkey, r.member_pubkey, r.pledged_backing_c, r.status,
               r.created_at, r.decided_at, r.decided_by, m.callsign, m.avatar_ref
        FROM enterprise_keeper_requests r
        JOIN members m ON m.public_key = r.member_pubkey
        WHERE r.enterprise_pubkey = ?
    `;
    const params: any[] = [enterprisePubkey];
    if (filterStatus) {
        sql += ` AND r.status = ?`;
        params.push(filterStatus);
    }
    sql += ` ORDER BY r.created_at DESC`;

    const pendingByRequest = new Map<string, KeeperChangeInfo>();
    for (const c of getKeeperChanges(enterprisePubkey, 'pending')) {
        if (c.requestId) pendingByRequest.set(c.requestId, c);
    }

    return (db.prepare(sql).all(...params) as any[]).map(r => {
        const trust = getMemberTrustProfile(r.member_pubkey);
        const pledged = Number(r.pledged_backing_c);
        return {
            id: r.id,
            enterprisePubkey: r.enterprise_pubkey,
            memberPubkey: r.member_pubkey,
            callsign: r.callsign,
            avatarUrl: avatarUrlOf(r.member_pubkey, r.avatar_ref),
            pledgedBacking: pledged,
            status: r.status,
            createdAt: r.created_at,
            decidedAt: r.decided_at,
            decidedBy: r.decided_by,
            // Only while the request is open: a closed row gives no live view of someone's standing.
            canBackPledge: r.status === 'pending' ? applicantCanBackPledge(r.enterprise_pubkey, r.member_pubkey, pledged) : null,
            earnedCredit: trust.earnedCredit,
            pendingChange: pendingByRequest.get(r.id) ?? null,
        };
    });
}

/** How long the other keepers have to object to a keeper change the lead has made (answers A and M). */
export const KEEPER_CHANGE_OBJECTION_MS = 3 * 24 * 60 * 60 * 1000;
/** How long a succession proposal stays open (answer M). */
export const SUCCESSION_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/** Never a visitor's row, whatever keeper row it holds from before visitors were refused one. */
function isActiveKeeperOf(enterprisePubkey: string, memberPubkey: string): boolean {
    return !!db.prepare(`
        SELECT 1 FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ? AND o.member_pubkey = ? AND COALESCE(m.can_operate, 0) = 1 AND m.status = 'active' AND m.is_visitor = 0
    `).get(enterprisePubkey, memberPubkey);
}

function keeperBindingCount(enterprisePubkey: string): number {
    return Number((db.prepare("SELECT COUNT(*) as c FROM treasury_operators WHERE treasury_pubkey = ?").get(enterprisePubkey) as any)?.c ?? 0);
}

/**
 * A keeper change that can no longer be made for a business reason (the pledge is no longer available, the applicant
 * or keeper is no longer eligible, the lead has changed). The scheduler closes such a change as 'failed'; any other
 * error (a busy or broken database) leaves the change pending so the next tick retries it.
 */
export class KeeperChangeRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'KeeperChangeRefused';
    }
}

/**
 * What the lead keeper, an admin or the scheduler is told when an applicant's standing doesn't cover their pledge. In
 * words only: their figure, balance, floor, known grant and any freeze are theirs alone (they see the detail in their own
 * view), and a failed change keeps this as its reason.
 */
const APPLICANT_STANDING_REFUSAL = word("The applicant's standing doesn't cover this pledge right now, so they can't be approved yet.");

/**
 * Whether approving this applicant with this pledge would go through now, as far as their own standing goes: their
 * credit isn't frozen, the pledge fits what they can back (getAvailableBacking), and a known part of it would not take
 * their own balance below their own floor (assertKeeperOwnDebtCovered). One predicate for the request rows' canBackPledge
 * and the approval check, so a row never says "covers" for a request Approve refuses.
 *
 * Read only: a GET (the requests list, the lead keeper's enterprise read) never writes, waits on the write lock or fails
 * on a write error. The own-debt part reads the floor binding would leave with the known part counted as pledged
 * (usableFloorWithKnownPledge): a member's floor depends on their pledges only through their known pledged total
 * (engine memberUsableKnownGrant), and the binding itself moves neither their balance nor their floor. Approve still
 * writes the rows and checks again in its own transaction (bindApprovedKeeper).
 *
 * With a pledge, all three parts are read whatever the others say and combined at the end, so a freeze, a pledge with no
 * room and the own-debt lock take the same path: the time an answer takes doesn't tell the lead keeper which one it was.
 */
function applicantCanBackPledge(_enterprisePubkey: string, memberPubkey: string, pledged: number): boolean {
    const km = db.prepare("SELECT status, credit_frozen FROM members WHERE public_key = ?").get(memberPubkey) as any;
    if (!km) return false;
    // getAvailableBacking's 0: an inactive or frozen account has nothing to back a pledge with.
    const blocked = km.status === 'disabled' || km.status === 'pruned' || km.credit_frozen === 1;
    if (pledged <= 0) return km.credit_frozen !== 1;
    const earnedRoom = earnedPledgeRoom(memberPubkey);
    const fits = pledged <= earnedRoom + engine.knownPledgeRoom(db, memberPubkey);
    // Split as splitNewPledge does: earned credit first, then the known grant.
    const knownPart = Math.max(0, pledged - Math.min(pledged, earnedRoom));
    const covered = ledger.getAccount(memberPubkey).balance_c >= usableFloorWithKnownPledge(memberPubkey, knownPart);
    return !blocked && fits && (knownPart <= 0 || covered);
}

/**
 * Validate that an approved applicant may still become a keeper, then bind them with their pledge. Runs inside the
 * caller's transaction. Used by an immediate approval and by the scheduler when an objection window closes, so the
 * pledge is re-checked against the applicant's available backing at the moment the binding is made.
 */
function assertApplicantStillEligible(enterprisePubkey: string, memberPubkey: string, pledged: number): void {
    const ent = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!ent || !ent.is_treasury) throw new KeeperChangeRefused(word('Not an enterprise'));
    if (ent.status === 'completed') throw new KeeperChangeRefused(word('Completed enterprise accepts no requests'));
    if (ent.status === 'disabled' || ent.status === 'pruned') throw new KeeperChangeRefused(word('This enterprise has been closed'));

    // A visitor's row, as when it asks (requestToJoinEnterprise): a request it made before visitors were refused one lands on nobody.
    const km = db.prepare("SELECT status, credit_frozen, is_visitor FROM members WHERE public_key = ?").get(memberPubkey) as any;
    if (!km || km.is_visitor || km.status !== 'active') {
        throw new KeeperChangeRefused(word('Applicant account is not active, so they cannot be approved as a keeper'));
    }
    // A lead's approval must never reverse an admin suspension (PR #838 B3).
    if (isOperatorSwitchedOff(memberPubkey)) {
        throw new KeeperChangeRefused(word("Applicant's operator access is switched off by a node admin, so they cannot be approved as a keeper"));
    }
    if (db.prepare("SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?").get(enterprisePubkey, memberPubkey)) {
        throw new KeeperChangeRefused(word('Already a keeper of this enterprise'));
    }
    // A freeze, a pledge beyond what they can back, or the own-debt lock: one refusal in words, never which or by how much.
    if (!applicantCanBackPledge(enterprisePubkey, memberPubkey, pledged)) {
        throw new KeeperChangeRefused(APPLICANT_STANDING_REFUSAL);
    }
}

function bindApprovedKeeper(enterprisePubkey: string, memberPubkey: string, pledged: number, grantedBy: string): void {
    // With a pledge, never on a standby, and before the binding is written (assertPledgeWritable).
    if (pledged > 0) assertPledgeWritable();
    // The operator switch is raised only for a first binding. For anyone who already keeps an
    // enterprise the switch belongs to the admin, and a lead keeper's approval must not change it.
    const hadBinding = !!db.prepare("SELECT 1 FROM treasury_operators WHERE member_pubkey = ?").get(memberPubkey);
    // `backing` records the figure they pledged as they joined, earned and known together, for the keepers list. The pledge
    // itself is the rows written below, which every floor reads; nothing keeps this figure up after a release or a top-up.
    db.prepare(`
        INSERT INTO treasury_operators (treasury_pubkey, member_pubkey, role, granted_by, backing_c)
        VALUES (?, ?, 'keeper', ?, ?)
    `).run(enterprisePubkey, memberPubkey, grantedBy, pledged);
    engine.keepersChanged(db, enterprisePubkey);
    if (!hadBinding) {
        db.prepare("UPDATE members SET can_operate = 1 WHERE public_key = ?").run(memberPubkey);
    }

    if (pledged > 0) {
        // Checked just before (assertApplicantStillEligible); should either still refuse, the lead keeper, an admin or the
        // scheduler reads it, so in words with no figure.
        let split: { earnedPart: number; knownPart: number };
        try {
            split = splitNewPledge(memberPubkey, pledged);
        } catch {
            throw new KeeperChangeRefused(APPLICANT_STANDING_REFUSAL);
        }
        const { earnedPart, knownPart } = split;
        insertPledgeRows(memberPubkey, enterprisePubkey, earnedPart, knownPart, new Date().toISOString());
        if (knownPart > 0) assertKeeperOwnDebtCovered(memberPubkey, APPLICANT_STANDING_REFUSAL);

    }
}

function broadcastKeeperBound(enterprisePubkey: string, memberPubkey: string): void {
    clearEnterpriseFloorCache(enterprisePubkey);
    broadcast({ type: 'profile_updated', publicKey: memberPubkey });
    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    broadcastPledgesChanged(enterprisePubkey);
    broadcast({ type: 'enterprise_keeper_approved', enterprisePubkey, memberPubkey });
}

/**
 * Approve a keeper join request (answer A, 2026-09-19).
 * Gated by lead keeper, sole keeper, or node admin (isLeadOrSoleKeeperOrAdmin).
 *
 * A one-keeper enterprise (and a node admin acting from outside it, break-glass) binds the applicant at once.
 * Otherwise the approval opens a 3-day window in which any other active keeper may object, which cancels it;
 * the scheduler binds the applicant when the window ends, re-checking their pledge then.
 */
export function approveKeeperRequest(requestId: string, actorPubkey: string): {
    ok: true; keeper: string; backing_c: number; applied: boolean; change: KeeperChangeInfo | null;
} {
    assertPlainTablesWritable();
    const req = db.prepare("SELECT * FROM enterprise_keeper_requests WHERE id = ?").get(requestId) as any;
    if (!req) throw new Error(word('Keeper request not found'));
    if (req.status !== 'pending') throw new Error(word('Request is no longer pending'));

    if (!isLeadOrSoleKeeperOrAdmin(req.enterprise_pubkey, actorPubkey)) {
        throw new Error(word('Only the lead keeper, sole keeper, or admin may approve keeper requests'));
    }
    if (db.prepare("SELECT 1 FROM enterprise_keeper_changes WHERE request_id = ? AND status = 'pending'").get(requestId)) {
        throw new Error(word('This request is already approved and waiting out its objection window'));
    }

    const pledged = Number(req.pledged_backing_c || 0);
    assertApplicantStillEligible(req.enterprise_pubkey, req.member_pubkey, pledged);

    const actorIsKeeper = !!db.prepare("SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .get(req.enterprise_pubkey, actorPubkey);
    const immediate = keeperBindingCount(req.enterprise_pubkey) <= 1 || (!actorIsKeeper && isAdminPubkey(actorPubkey));

    const now = new Date().toISOString();
    if (immediate) {
        db.transaction(() => {
            const updateRes = db.prepare(`
                UPDATE enterprise_keeper_requests
                SET status = 'approved', decided_at = ?, decided_by = ?
                WHERE id = ? AND status = 'pending'
            `).run(now, actorPubkey, requestId);
            if (updateRes.changes === 0) throw new Error(word('Request is no longer pending'));
            bindApprovedKeeper(req.enterprise_pubkey, req.member_pubkey, pledged, actorPubkey);
        })();
        broadcastKeeperBound(req.enterprise_pubkey, req.member_pubkey);
        return { ok: true, keeper: req.member_pubkey, backing_c: pledged, applied: true, change: null };
    }

    const changeId = crypto.randomUUID();
    const appliesAt = new Date(Date.now() + KEEPER_CHANGE_OBJECTION_MS).toISOString();
    db.prepare(`
        INSERT INTO enterprise_keeper_changes (id, enterprise_pubkey, kind, member_pubkey, request_id, pledged_backing_c, proposed_by, status, created_at, applies_at)
        VALUES (?, ?, 'add', ?, ?, ?, ?, 'pending', ?, ?)
    `).run(changeId, req.enterprise_pubkey, req.member_pubkey, requestId, pledged, actorPubkey, now, appliesAt);
    broadcast({ type: 'enterprise_keeper_change_proposed', enterprisePubkey: req.enterprise_pubkey, changeId, kind: 'add', memberPubkey: req.member_pubkey, appliesAt });
    return { ok: true, keeper: req.member_pubkey, backing_c: pledged, applied: false, change: getKeeperChange(changeId) };
}

/**
 * Decline a keeper join request.
 * Gated by lead keeper, sole keeper, or node admin (isLeadOrSoleKeeperOrAdmin).
 * Leaves no keeper row and no backing. A request already approved and in its objection window is out of the
 * lead's hands: the other keepers object to it, or it lands.
 */
export function declineKeeperRequest(requestId: string, actorPubkey: string): { ok: true } {
    assertPlainTablesWritable();
    const req = db.prepare("SELECT * FROM enterprise_keeper_requests WHERE id = ?").get(requestId) as any;
    if (!req) throw new Error(word('Keeper request not found'));
    if (req.status !== 'pending') throw new Error(word('Request is no longer pending'));

    if (!isLeadOrSoleKeeperOrAdmin(req.enterprise_pubkey, actorPubkey)) {
        throw new Error(word('Only the lead keeper, sole keeper, or admin may decline keeper requests'));
    }
    if (db.prepare("SELECT 1 FROM enterprise_keeper_changes WHERE request_id = ? AND status = 'pending'").get(requestId)) {
        throw new Error(word('This request is already approved and waiting out its objection window'));
    }

    const now = new Date().toISOString();
    db.prepare(`
        UPDATE enterprise_keeper_requests
        SET status = 'declined', decided_at = ?, decided_by = ?
        WHERE id = ?
    `).run(now, actorPubkey, requestId);

    broadcast({ type: 'enterprise_keeper_declined', enterprisePubkey: req.enterprise_pubkey, memberPubkey: req.member_pubkey }, keeperRequestRecipients(req.enterprise_pubkey, req.member_pubkey));
    return { ok: true };
}

// -------------------------------------------------------------------------------------
// Keeper changes with an objection window (answers A and M, 2026-09-19)
// An enterprise's own membership is the keepers' own work: the lead acts, the other keepers can object.
// -------------------------------------------------------------------------------------

export interface KeeperChangeInfo {
    id: string;
    enterprisePubkey: string;
    kind: 'add' | 'remove';
    memberPubkey: string;
    memberCallsign: string;
    requestId: string | null;
    /** An addition's pledge, earned and known together, as for a request (keeperPledgeForReader); 0 on a removal. */
    pledgedBacking: number;
    /** Set by keeperChangeForReader: true when pledgedBacking is the pledge's named part only. */
    namedBackingOnly?: boolean;
    proposedBy: string;
    proposedByCallsign: string | null;
    status: 'pending' | 'applied' | 'objected' | 'failed';
    createdAt: string;
    appliesAt: string;
    resolvedAt: string | null;
    resolvedBy: string | null;
    resolvedByCallsign: string | null;
    reason: string | null;
}

function toKeeperChangeInfo(r: any): KeeperChangeInfo {
    return {
        id: r.id,
        enterprisePubkey: r.enterprise_pubkey,
        kind: r.kind,
        memberPubkey: r.member_pubkey,
        memberCallsign: r.member_callsign || r.member_pubkey.slice(0, 8),
        requestId: r.request_id ?? null,
        pledgedBacking: Number(r.pledged_backing_c || 0),
        proposedBy: r.proposed_by,
        proposedByCallsign: r.proposer_callsign ?? null,
        status: r.status,
        createdAt: r.created_at,
        appliesAt: r.applies_at,
        resolvedAt: r.resolved_at ?? null,
        resolvedBy: r.resolved_by ?? null,
        resolvedByCallsign: r.resolver_callsign ?? null,
        reason: r.reason ?? null,
    };
}

const KEEPER_CHANGE_SELECT = `
    SELECT c.*, mm.callsign AS member_callsign, pm.callsign AS proposer_callsign, rm.callsign AS resolver_callsign
    FROM enterprise_keeper_changes c
    LEFT JOIN members mm ON mm.public_key = c.member_pubkey
    LEFT JOIN members pm ON pm.public_key = c.proposed_by
    LEFT JOIN members rm ON rm.public_key = c.resolved_by
`;

export function getKeeperChange(changeId: string): KeeperChangeInfo | null {
    const r = db.prepare(`${KEEPER_CHANGE_SELECT} WHERE c.id = ?`).get(changeId);
    return r ? toKeeperChangeInfo(r) : null;
}

/** Keeper changes for an enterprise, newest first. Public, like the keeper list itself. */
export function getKeeperChanges(enterprisePubkey: string, status?: KeeperChangeInfo['status']): KeeperChangeInfo[] {
    // A read that applies what is due first, on a main server. A standby's changes are its main server's, which applies
    // them (config/node-role.ts assertPlainTablesWritable): it answers them as they are.
    if (getNodeRole() !== 'backup') applyDueKeeperChanges(enterprisePubkey);
    const rows = status
        ? db.prepare(`${KEEPER_CHANGE_SELECT} WHERE c.enterprise_pubkey = ? AND c.status = ? ORDER BY c.created_at DESC`).all(enterprisePubkey, status)
        : db.prepare(`${KEEPER_CHANGE_SELECT} WHERE c.enterprise_pubkey = ? ORDER BY c.created_at DESC`).all(enterprisePubkey);
    return (rows as any[]).map(toKeeperChangeInfo);
}

/**
 * The earned part of the pledge a keeper's join bound, released since or not: bindApprovedKeeper writes it as plain-id
 * rows beside any known row, all under one pledged_at no earlier than the moment the join was approved (`boundFrom`).
 */
function boundNamedPledge(enterprisePubkey: string, memberPubkey: string, boundFrom: string | null, pledged: number): number {
    if (!boundFrom || pledged <= 0) return 0;
    const first = db.prepare('SELECT MIN(pledged_at) AS at FROM enterprise_pledges WHERE enterprise = ? AND keeper = ? AND pledged_at >= ?')
        .get(enterprisePubkey, memberPubkey, boundFrom) as { at: string | null } | undefined;
    if (!first?.at) return 0;
    const row = db.prepare("SELECT COALESCE(SUM(amount_c), 0) AS total FROM enterprise_pledges WHERE enterprise = ? AND keeper = ? AND pledged_at = ? AND id NOT LIKE 'known:%'")
        .get(enterprisePubkey, memberPubkey, first.at) as { total: number };
    return Math.min(pledged, Number(row.total));
}

/**
 * The part of a keeper's join pledge `reader` may read (Marty, 2026-10-21: hide it). Its known part is drawn from a known
 * grant, which says the admins confirmed them, and a confirmation stays private: the whole figure beside the named pledges
 * the enterprise lists would give it by subtracting. So it goes whole to an owner or admin of the node, to the member
 * themselves, and, while the join is open, to the lead or sole keeper who decides it. Anyone else, the other keepers in
 * the objection window and the lead once it has closed, reads its named part: on an open join what their earned credit
 * covers now (splitNewPledge's earned-first split), once bound what the binding pledged by name, and 0 for one closed
 * unbound.
 */
function keeperPledgeForReader(
    j: { enterprisePubkey: string; memberPubkey: string; pledged: number; open: boolean; boundFrom: string | null },
    reader: BackingReader,
): { pledgedBacking: number; namedBackingOnly: boolean } {
    if (reader.nodeAdmin || reader.pubkey === j.memberPubkey
        || (j.open && !!reader.pubkey && isLeadOrSoleKeeperOrAdmin(j.enterprisePubkey, reader.pubkey))) {
        return { pledgedBacking: j.pledged, namedBackingOnly: false };
    }
    const named = j.open
        ? Math.min(j.pledged, earnedPledgeRoom(j.memberPubkey))
        : boundNamedPledge(j.enterprisePubkey, j.memberPubkey, j.boundFrom, j.pledged);
    return { pledgedBacking: named, namedBackingOnly: true };
}

/** A keeper change as `reader` may read it: an addition's pledge by keeperPledgeForReader. */
export function keeperChangeForReader(c: KeeperChangeInfo, reader: BackingReader): KeeperChangeInfo {
    if (c.kind !== 'add') return { ...c, namedBackingOnly: false };
    return {
        ...c,
        ...keeperPledgeForReader({
            enterprisePubkey: c.enterprisePubkey, memberPubkey: c.memberPubkey, pledged: c.pledgedBacking,
            open: c.status === 'pending', boundFrom: c.status === 'applied' ? c.resolvedAt : null,
        }, reader),
    };
}

/** A keeper request as `reader` may read it: its pledge by keeperPledgeForReader, and its pending change likewise. */
export function keeperRequestForReader(r: KeeperJoinRequest, reader: BackingReader): KeeperJoinRequest {
    return {
        ...r,
        ...keeperPledgeForReader({
            enterprisePubkey: r.enterprisePubkey, memberPubkey: r.memberPubkey, pledged: r.pledgedBacking,
            open: r.status === 'pending', boundFrom: r.status === 'approved' ? r.decidedAt ?? null : null,
        }, reader),
        pendingChange: r.pendingChange ? keeperChangeForReader(r.pendingChange, reader) : r.pendingChange,
    };
}

/**
 * Close every pending change that names this member — as the keeper being added or removed, or as the lead who
 * made it. Runs inside the caller's transaction.
 */
export function closePendingKeeperChangesFor(enterprisePubkey: string, memberPubkey: string, reason: string): void {
    assertPlainTablesWritable();
    const now = new Date().toISOString();
    const rows = db.prepare(`
        SELECT id, request_id FROM enterprise_keeper_changes
        WHERE enterprise_pubkey = ? AND status = 'pending' AND (member_pubkey = ? OR proposed_by = ?)
    `).all(enterprisePubkey, memberPubkey, memberPubkey) as any[];
    for (const r of rows) {
        db.prepare("UPDATE enterprise_keeper_changes SET status = 'failed', resolved_at = ?, reason = ? WHERE id = ?")
            .run(now, reason, r.id);
        if (r.request_id) {
            db.prepare("UPDATE enterprise_keeper_requests SET status = 'cancelled', decided_at = ? WHERE id = ? AND status = 'pending'")
                .run(now, r.request_id);
        }
    }
}

/**
 * The lead asks to remove an ordinary keeper (answer M, 2026-09-19). Same shape as adding one: any other active
 * keeper (not the keeper being removed) may object within 3 days, which cancels it; otherwise it is applied when
 * the window ends. A node admin acting from outside the enterprise removes at once (break-glass, as the admin
 * route already does). To leave yourself, step down instead.
 */
export function proposeKeeperRemoval(enterprisePubkey: string, actorPubkey: string, memberPubkey: string): {
    ok: true; applied: boolean; change: KeeperChangeInfo | null;
} {
    assertPlainTablesWritable();
    const ent = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!ent || !ent.is_treasury) throw new Error(word('Not an enterprise'));
    if (ent.status === 'completed') throw new Error(word('Enterprise has already wound up'));
    if (!isLeadOrSoleKeeperOrAdmin(enterprisePubkey, actorPubkey)) {
        throw new Error(word('Only the lead keeper may remove a keeper'));
    }
    if (actorPubkey === memberPubkey) throw new Error(word('To leave this enterprise yourself, step down instead'));

    const target = db.prepare("SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .get(enterprisePubkey, memberPubkey) as any;
    if (!target) throw new Error(word('That member is not a keeper of this enterprise'));
    if (target.role === 'lead') {
        throw new Error(word('The lead keeper cannot be removed this way — the lead can step down, or the community can decide'));
    }
    applyDueKeeperChanges(enterprisePubkey);
    if (db.prepare("SELECT 1 FROM enterprise_keeper_changes WHERE enterprise_pubkey = ? AND member_pubkey = ? AND status = 'pending'")
        .get(enterprisePubkey, memberPubkey)) {
        throw new Error(word('A change for this keeper is already waiting out its objection window'));
    }

    const actorIsKeeper = !!db.prepare("SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .get(enterprisePubkey, actorPubkey);
    if (!actorIsKeeper && isAdminPubkey(actorPubkey)) {
        adminRevokeTreasuryOperator(enterprisePubkey, memberPubkey);
        return { ok: true, applied: true, change: null };
    }

    const changeId = crypto.randomUUID();
    // One clock read, so the span is exactly the window (a second read could land a millisecond later).
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const appliesAt = new Date(nowMs + KEEPER_CHANGE_OBJECTION_MS).toISOString();
    db.prepare(`
        INSERT INTO enterprise_keeper_changes (id, enterprise_pubkey, kind, member_pubkey, pledged_backing_c, proposed_by, status, created_at, applies_at)
        VALUES (?, ?, 'remove', ?, 0, ?, 'pending', ?, ?)
    `).run(changeId, enterprisePubkey, memberPubkey, actorPubkey, now, appliesAt);
    broadcast({ type: 'enterprise_keeper_change_proposed', enterprisePubkey, changeId, kind: 'remove', memberPubkey, appliesAt });
    return { ok: true, applied: false, change: getKeeperChange(changeId) };
}

/**
 * Object to a pending keeper change. Any active keeper of the enterprise other than the lead who made it — and,
 * for a removal, other than the keeper being removed — may object while the window is open. One objection cancels.
 */
export function objectToKeeperChange(changeId: string, actorPubkey: string): { ok: true; change: KeeperChangeInfo } {
    assertPlainTablesWritable();
    const c = db.prepare("SELECT * FROM enterprise_keeper_changes WHERE id = ?").get(changeId) as any;
    if (!c) throw new Error(word('Keeper change not found'));
    applyDueKeeperChanges(c.enterprise_pubkey);
    const cur = db.prepare("SELECT * FROM enterprise_keeper_changes WHERE id = ?").get(changeId) as any;
    if (cur.status !== 'pending') throw new Error(word('The objection window for this change has closed'));

    if (!isActiveKeeperOf(c.enterprise_pubkey, actorPubkey)) {
        throw new Error(word('Only an active keeper of this enterprise may object'));
    }
    if (actorPubkey === c.proposed_by) throw new Error(word('You made this change — you cannot object to it'));
    if (actorPubkey === c.member_pubkey) throw new Error(word('You cannot object to your own removal'));

    const now = new Date().toISOString();
    db.transaction(() => {
        const res = db.prepare(`
            UPDATE enterprise_keeper_changes SET status = 'objected', resolved_at = ?, resolved_by = ?, reason = 'A keeper objected'
            WHERE id = ? AND status = 'pending'
        `).run(now, actorPubkey, changeId);
        if (res.changes === 0) throw new Error(word('The objection window for this change has closed'));
        if (c.request_id) {
            db.prepare(`UPDATE enterprise_keeper_requests SET status = 'declined', decided_at = ?, decided_by = ?
                        WHERE id = ? AND status = 'pending'`).run(now, actorPubkey, c.request_id);
        }
    })();
    broadcast({ type: 'enterprise_keeper_change_objected', enterprisePubkey: c.enterprise_pubkey, changeId, kind: c.kind, memberPubkey: c.member_pubkey });
    return { ok: true, change: getKeeperChange(changeId)! };
}

/**
 * Apply one pending change whose window has ended. Everything is re-checked now: the lead who made it must still
 * be the lead, an applicant must still be eligible with their pledge still available, a keeper being removed must
 * still be an ordinary keeper. Anything that no longer holds (a KeeperChangeRefused) closes the change as 'failed'
 * with the reason. Any other error is logged and the change stays pending for the next tick.
 */
function applyKeeperChange(c: any, nowIso: string): 'applied' | 'failed' | 'retry' {
    let outcome: 'applied' | 'failed' = 'applied';
    let failReason: string | null = null;
    try {
        db.transaction(() => {
            if (!isLeadOrSoleKeeperOrAdmin(c.enterprise_pubkey, c.proposed_by)) throw new KeeperChangeRefused(word('The keeper who made this change is no longer the lead'));

            if (c.kind === 'add') {
                assertApplicantStillEligible(c.enterprise_pubkey, c.member_pubkey, Number(c.pledged_backing_c || 0));
                if (c.request_id) {
                    db.prepare(`UPDATE enterprise_keeper_requests SET status = 'approved', decided_at = ?, decided_by = ?
                                WHERE id = ? AND status = 'pending'`).run(nowIso, c.proposed_by, c.request_id);
                }
                bindApprovedKeeper(c.enterprise_pubkey, c.member_pubkey, Number(c.pledged_backing_c || 0), c.proposed_by);
            } else {
                const target = db.prepare("SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
                    .get(c.enterprise_pubkey, c.member_pubkey) as any;
                if (!target) throw new KeeperChangeRefused(word('They are no longer a keeper of this enterprise'));
                if (target.role === 'lead') throw new KeeperChangeRefused(word('They have since become the lead keeper'));
                // Mark this change applied first: unbindKeeper closes whatever else is still pending for this member.
                db.prepare("UPDATE enterprise_keeper_changes SET status = 'applied', resolved_at = ? WHERE id = ?").run(nowIso, c.id);
                unbindKeeper(c.enterprise_pubkey, c.member_pubkey);
            }
            db.prepare("UPDATE enterprise_keeper_changes SET status = 'applied', resolved_at = ? WHERE id = ?").run(nowIso, c.id);
        })();
    } catch (e: any) {
        if (!(e instanceof KeeperChangeRefused)) {
            // Not a reason to refuse the change — most likely a transient database error. The transaction rolled
            // back, so the change is still pending and the next scheduler tick tries again.
            console.error(`[keepers] Could not apply keeper change ${c.id}; will retry:`, e?.message || e);
            return 'retry';
        }
        outcome = 'failed';
        failReason = e?.message || String(e);
        db.transaction(() => {
            db.prepare("UPDATE enterprise_keeper_changes SET status = 'failed', resolved_at = ?, reason = ? WHERE id = ? AND status = 'pending'")
                .run(nowIso, failReason, c.id);
            if (c.request_id) {
                db.prepare("UPDATE enterprise_keeper_requests SET status = 'cancelled', decided_at = ? WHERE id = ? AND status = 'pending'")
                    .run(nowIso, c.request_id);
            }
        })();
    }

    if (outcome === 'applied') {
        if (c.kind === 'add') {
            broadcastKeeperBound(c.enterprise_pubkey, c.member_pubkey);
        } else {
            clearEnterpriseFloorCache(c.enterprise_pubkey);
            broadcast({ type: 'profile_updated', publicKey: c.member_pubkey });
            broadcast({ type: 'profile_updated', publicKey: c.enterprise_pubkey });
            broadcastPledgesChanged(c.enterprise_pubkey);
        }
    }
    // To the people who heard of the request (keeperRequestRecipients: the member, the lead or sole keeper, node admins), never every socket.
    broadcast({ type: 'enterprise_keeper_change_resolved', enterprisePubkey: c.enterprise_pubkey, changeId: c.id, kind: c.kind, memberPubkey: c.member_pubkey, status: outcome, reason: failReason }, keeperRequestRecipients(c.enterprise_pubkey, c.member_pubkey));
    return outcome;
}

/** Apply every change whose objection window has ended (optionally for one enterprise). */
export function applyDueKeeperChanges(enterprisePubkey?: string, asOfTime?: number): { applied: number; failed: number; retrying: number } {
    assertPlainTablesWritable();
    const nowIso = new Date(asOfTime ?? Date.now()).toISOString();
    const rows = (enterprisePubkey
        ? db.prepare("SELECT * FROM enterprise_keeper_changes WHERE status = 'pending' AND applies_at <= ? AND enterprise_pubkey = ? ORDER BY applies_at ASC").all(nowIso, enterprisePubkey)
        : db.prepare("SELECT * FROM enterprise_keeper_changes WHERE status = 'pending' AND applies_at <= ? ORDER BY applies_at ASC").all(nowIso)) as any[];
    let applied = 0, failed = 0, retrying = 0;
    for (const c of rows) {
        // An earlier change in this batch may have closed this one (e.g. its lead was removed).
        const still = db.prepare("SELECT status FROM enterprise_keeper_changes WHERE id = ?").get(c.id) as any;
        if (still?.status !== 'pending') continue;
        const r = applyKeeperChange(c, nowIso);
        if (r === 'applied') applied++; else if (r === 'failed') failed++; else retrying++;
    }
    return { applied, failed, retrying };
}

/**
 * A keeper who steps down leaves the roll of every open Decision of this enterprise (DESIGN-group-decisions §2.6): they
 * chose to have no say, so a vote they cast is no longer counted (decisions-engine.ts reads only electors still 'on').
 * Only stepping down does this. One removed by the lead, an admin or a vote stays on the roll: a removal must not be a
 * way to swing a vote. Runs in the caller's transaction.
 */
function dropFromOpenScopedRolls(enterprisePubkey: string, memberPubkey: string): void {
    db.prepare(`
        UPDATE decision_electors SET status = 'left', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE member_pubkey = ? AND status = 'on' AND decision_id IN (
            SELECT id FROM decisions WHERE scope_kind = 'enterprise' AND scope_id = ? AND status = 'open'
        )
    `).run(memberPubkey, enterprisePubkey);
}

/**
 * Why a keeper can't be removed from an enterprise by its keepers' vote now (decisions-engine.ts remove_keeper), or
 * null: the rules stepping down obeys (stepDownAsKeeper). Never the lead (a vote replaces the lead instead), never the
 * last keeper, and not while their pledge is part of what covers the enterprise's debt.
 */
export function keeperRemovalByVoteRefusal(enterprisePubkey: string, memberPubkey: string): string | null {
    const op = db.prepare("SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .get(enterprisePubkey, memberPubkey) as { role: string } | undefined;
    if (!op) return 'They no longer keep this enterprise';
    if (op.role === 'lead') return 'The lead keeper is replaced by a vote, not removed';
    if (keeperBindingCount(enterprisePubkey) <= 1) return 'They are the only keeper left';
    const pledge = activePledgeTotal(enterprisePubkey, memberPubkey);
    const deficit = Math.max(0, -getBalance(enterprisePubkey).balance_c);
    if (pledge > 0 && allowanceWithoutKeeper(enterprisePubkey, memberPubkey) < deficit) {
        return 'Not yet: their pledge is part of what covers this enterprise\'s debt. They can be removed once the debt is '
            + 'covered without it.';
    }
    return null;
}

/**
 * Removes a keeper as their fellow keepers voted (decisions-engine.ts remove_keeper): the binding goes and their pledge
 * is settled exactly as when the lead removes them (keeperLeaves). Runs in the caller's transaction; the caller clears
 * the floor cache and broadcasts. `by` is the Decision's signer.
 */
export function removeKeeperByVote(enterprisePubkey: string, memberPubkey: string, by: string): void {
    keeperLeaves(enterprisePubkey, memberPubkey, by);
}

/**
 * Makes `memberPubkey`, a keeper, the lead of an ongoing enterprise as its keepers voted (decisions-engine.ts
 * replace_lead): what a passed succession vote does (settleSuccession). The old lead becomes a keeper and keeps their
 * backing. Runs in the caller's transaction.
 */
export function replaceLeadByVote(enterprisePubkey: string, memberPubkey: string): void {
    db.prepare("UPDATE treasury_operators SET role = 'keeper', auto_promoted_at = NULL WHERE treasury_pubkey = ? AND role = 'lead'")
        .run(enterprisePubkey);
    db.prepare("UPDATE treasury_operators SET role = 'lead', auto_promoted_at = NULL WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .run(enterprisePubkey, memberPubkey);
    db.prepare(`UPDATE enterprise_succession_proposals SET status = 'cancelled', closed_reason = 'lead_changed'
                WHERE enterprise_pubkey = ? AND status = 'active'`).run(enterprisePubkey);
    engine.keepersChanged(db, enterprisePubkey);
}

/**
 * Any keeper may step down (answer M, 2026-09-19).
 * - The only keeper cannot: there would be nobody left to run or wind up the enterprise.
 * - A keeper whose pledge is still needed to cover the enterprise's debt cannot yet: the message says how much
 *   the debt must come down, or how much more the others must pledge, first.
 * - A lead stepping down hands the lead role on by answer G's rule (longest-serving active keeper; none → pause).
 * Their pledge is released in full (the check above guarantees the others cover any deficit).
 */
export function stepDownAsKeeper(enterprisePubkey: string, memberPubkey: string): {
    ok: true; promoted: string | null; paused: boolean; releasedBacking: number;
} {
    assertPlainTablesWritable();
    const ent = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!ent || !ent.is_treasury) throw new Error(word('Not an enterprise'));
    if (ent.status === 'completed') throw new Error(word('Enterprise has already wound up'));

    const op = db.prepare("SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?")
        .get(enterprisePubkey, memberPubkey) as any;
    // A visitor's row keeps nothing to step down from, as a key with no row keeps nothing: its row stays until it joins, the
    // lead removes it, or an admin or the community does.
    if (!op || isVisitorKey(memberPubkey)) throw new Error(word('You are not a keeper of this enterprise'));
    if (keeperBindingCount(enterprisePubkey) <= 1) {
        throw new Error(word('You are the only keeper. Add another keeper first, or wind the enterprise up.'));
    }

    const pledge = activePledgeTotal(enterprisePubkey, memberPubkey);
    const deficit = Math.max(0, -getBalance(enterprisePubkey).balance_c);
    const othersCover = allowanceWithoutKeeper(enterprisePubkey, memberPubkey);
    if (pledge > 0 && othersCover < deficit) {
        const gap = ((deficit - othersCover));
        const dr = deficit;
        const oc = othersCover;
        const inDebt = tr('This enterprise is {debt} beans in debt and your pledge is part of what covers it.', { debt: formatHundredths(dr, 'en') });
        const whenFree = tr('You can step down once the debt is down to {covered} beans, or once the other keepers pledge {gap} beans more.', { covered: formatHundredths(oc, 'en'), gap: formatHundredths(gap, 'en') });
        throw new Error(`${inDebt} ${whenFree}`);
    }

    let result = { promoted: null as string | null, paused: false };
    db.transaction(() => {
        result = keeperLeaves(enterprisePubkey, memberPubkey, memberPubkey);
        dropFromOpenScopedRolls(enterprisePubkey, memberPubkey);
    })();

    clearEnterpriseFloorCache(enterprisePubkey);
    broadcast({ type: 'profile_updated', publicKey: memberPubkey });
    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    if (result.promoted) broadcast({ type: 'profile_updated', publicKey: result.promoted });
    broadcastPledgesChanged(enterprisePubkey);
    broadcast({ type: 'enterprise_keeper_stepped_down', enterprisePubkey, memberPubkey, promoted: result.promoted, paused: result.paused });
    return { ok: true, promoted: result.promoted, paused: result.paused, releasedBacking: pledge };
}

// -------------------------------------------------------------------------------------
// Lead Succession Without an Admin (docs/the-commons.md §2.3; answers G and M, 2026-09-19)
// -------------------------------------------------------------------------------------

export interface SuccessionVoteInfo {
    voterPubkey: string;
    callsign: string;
    votedAt: string;
    choice: 'yes' | 'no';
}

export type SuccessionClosedReason = 'rejected' | 'expired' | 'lead_returned' | 'lead_changed' | 'candidate_gone';

export interface SuccessionProposalInfo {
    id: string;
    enterprisePubkey: string;
    leadPubkey: string;
    leadCallsign: string;
    candidatePubkey: string;
    candidateCallsign: string;
    proposerPubkey: string;
    proposerCallsign: string;
    status: 'active' | 'passed' | 'cancelled';
    closedReason: SuccessionClosedReason | null;
    createdAt: string;
    deadlineAt: string;
    executedAt: string | null;
    votes: SuccessionVoteInfo[];
    totalEligible: number;
    requiredVotes: number;
    /** Yes votes. */
    votesCount: number;
    noVotesCount: number;
}

/**
 * Check lead inactivity for an enterprise.
 * Activity signal: members.last_active_at (falling back to joined_at), which is automatically
 * updated whenever the lead performs authenticated node actions via recordActivity.
 *
 * `autoPromoted`: the lead got the role automatically (the community removed the previous lead, or they stepped
 * down). The other keepers may then run succession at once — answer G — so isEligible is true without the wait,
 * and the lead's own activity does not cancel a proposal.
 *
 * A visitor's lead's row (from before the visitors' rule) is eligible at once too, and its activity cancels nothing
 * (leadReturnedSince, recordActivity): it acts for the enterprise in nothing, so its keepers could otherwise add no
 * keeper and choose no lead until a Decision or an admin acted (4111202724).
 */
export function getLeadInactivity(enterprisePubkey: string): {
    leadPubkey: string | null;
    leadCallsign: string | null;
    lastActiveAt: string | null;
    daysInactive: number;
    isEligible: boolean;
    autoPromoted: boolean;
} {
    const leadRow = db.prepare(`
        SELECT o.member_pubkey, o.auto_promoted_at, m.callsign, m.last_active_at, m.joined_at, m.is_visitor
        FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ? AND o.role = 'lead'
    `).get(enterprisePubkey) as any;

    if (!leadRow) {
        return {
            leadPubkey: null,
            leadCallsign: null,
            lastActiveAt: null,
            daysInactive: 0,
            isEligible: false,
            autoPromoted: false,
        };
    }

    const lastActiveStr = leadRow.last_active_at || leadRow.joined_at;
    const lastActiveTime = lastActiveStr ? new Date(lastActiveStr).getTime() : 0;
    const msInactive = Math.max(0, Date.now() - lastActiveTime);
    const daysInactive = msInactive / (24 * 60 * 60 * 1000);
    const autoPromoted = !!leadRow.auto_promoted_at;
    const isEligible = autoPromoted || !!leadRow.is_visitor || daysInactive >= 30;

    return {
        leadPubkey: leadRow.member_pubkey,
        leadCallsign: leadRow.callsign,
        // Served: the day and whole days only (secret ballots — see lastActiveForViewer). isEligible above
        // uses the exact time.
        lastActiveAt: lastActiveForViewer(lastActiveStr, leadRow.member_pubkey),
        daysInactive: Math.floor(daysInactive),
        isEligible,
        autoPromoted,
    };
}

function leadIsAutoPromoted(enterprisePubkey: string, leadPubkey: string): boolean {
    const r = db.prepare("SELECT auto_promoted_at FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ? AND role = 'lead'")
        .get(enterprisePubkey, leadPubkey) as any;
    return !!r?.auto_promoted_at;
}

/**
 * Has the lead a proposal targets done anything on the node since it opened? (Never, for an auto-promoted lead, nor for
 * a visitor's row, which acts for no enterprise: getLeadInactivity.)
 */
function leadReturnedSince(prop: any): boolean {
    if (leadIsAutoPromoted(prop.enterprise_pubkey, prop.lead_pubkey) || isVisitorKey(prop.lead_pubkey)) return false;
    const leadRow = db.prepare("SELECT last_active_at FROM members WHERE public_key = ?").get(prop.lead_pubkey) as any;
    return !!leadRow?.last_active_at && new Date(leadRow.last_active_at).getTime() > new Date(prop.created_at).getTime();
}

/**
 * An automatic promotion (answer G) opens the door to one succession vote, not an endless run of them. Once the
 * first proposal against the promoted lead has been decided — passed, rejected or run out of time — they are an
 * ordinary lead: the 30-day inactivity rule applies again and their own activity cancels a later proposal.
 * Every open proposal is cancelled when a lead is promoted, so any proposal against them came after the promotion.
 */
function endAutoPromotion(prop: any): void {
    db.prepare("UPDATE treasury_operators SET auto_promoted_at = NULL WHERE treasury_pubkey = ? AND member_pubkey = ? AND role = 'lead'")
        .run(prop.enterprise_pubkey, prop.lead_pubkey);
}

function closeSuccession(prop: any, reason: SuccessionClosedReason): void {
    const res = db.prepare("UPDATE enterprise_succession_proposals SET status = 'cancelled', closed_reason = ? WHERE id = ? AND status = 'active'")
        .run(reason, prop.id);
    if (reason === 'expired' && res.changes > 0) endAutoPromotion(prop);
    broadcast({ type: 'enterprise_succession_cancelled', proposalId: prop.id, enterprisePubkey: prop.enterprise_pubkey, leadPubkey: prop.lead_pubkey, reason });
}

/** Close active proposals past their 14-day deadline (optionally for one enterprise). */
export function expireSuccessionProposals(enterprisePubkey?: string, asOfTime?: number): number {
    assertPlainTablesWritable();
    const nowIso = new Date(asOfTime ?? Date.now()).toISOString();
    const rows = (enterprisePubkey
        ? db.prepare("SELECT * FROM enterprise_succession_proposals WHERE status = 'active' AND deadline_at <= ? AND enterprise_pubkey = ?").all(nowIso, enterprisePubkey)
        : db.prepare("SELECT * FROM enterprise_succession_proposals WHERE status = 'active' AND deadline_at <= ?").all(nowIso)) as any[];
    for (const p of rows) closeSuccession(p, 'expired');
    return rows.length;
}

/**
 * Automatically cancel any active succession proposals if the lead keeper records node activity.
 * An auto-promoted lead's activity cancels nothing (answer G), nor a visitor's row's (getLeadInactivity).
 */
export function cancelActiveSuccessionIfLeadActive(leadPubkey: string): void {
    // A standby writes no vote of its own (config/node-role.ts assertPlainTablesWritable): the main server closes it.
    if (isVisitorKey(leadPubkey) || getNodeRole() === 'backup') return;
    const activeProps = db.prepare(
        "SELECT * FROM enterprise_succession_proposals WHERE lead_pubkey = ? AND status = 'active'"
    ).all(leadPubkey) as any[];
    for (const p of activeProps) {
        if (leadIsAutoPromoted(p.enterprise_pubkey, leadPubkey)) continue;
        closeSuccession(p, 'lead_returned');
    }
}

/** Who votes on a succession: the keepers who may act (isActiveKeeperOf), the lead aside. */
function otherActiveKeepers(enterprisePubkey: string, leadPubkey: string): string[] {
    return (db.prepare(`
        SELECT o.member_pubkey FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ? AND o.member_pubkey != ? AND COALESCE(m.can_operate, 0) = 1 AND m.status = 'active' AND m.is_visitor = 0
    `).all(enterprisePubkey, leadPubkey) as any[]).map(r => r.member_pubkey);
}

function successionVotes(proposalId: string): SuccessionVoteInfo[] {
    return (db.prepare(`
        SELECT v.voter_pubkey, v.voted_at, v.choice, m.callsign
        FROM enterprise_succession_votes v
        JOIN members m ON m.public_key = v.voter_pubkey
        WHERE v.proposal_id = ?
        ORDER BY v.voted_at ASC
    `).all(proposalId) as any[]).map(v => ({
        voterPubkey: v.voter_pubkey,
        callsign: v.callsign,
        votedAt: v.voted_at,
        choice: v.choice === 'no' ? 'no' : 'yes',
    }));
}

function toSuccessionInfo(r: any, totalEligible: number): SuccessionProposalInfo {
    const votes = successionVotes(r.id);
    const cs = (pk: string) => getMember(pk)?.callsign || pk.slice(0, 8);
    return {
        id: r.id,
        enterprisePubkey: r.enterprise_pubkey,
        leadPubkey: r.lead_pubkey,
        leadCallsign: cs(r.lead_pubkey),
        candidatePubkey: r.candidate_pubkey,
        candidateCallsign: cs(r.candidate_pubkey),
        proposerPubkey: r.proposer_pubkey,
        proposerCallsign: cs(r.proposer_pubkey),
        status: r.status,
        closedReason: r.closed_reason ?? null,
        createdAt: r.created_at,
        deadlineAt: r.deadline_at,
        executedAt: r.executed_at ?? null,
        votes,
        totalEligible,
        requiredVotes: Math.floor(totalEligible / 2) + 1,
        votesCount: votes.filter(v => v.choice === 'yes').length,
        noVotesCount: votes.filter(v => v.choice === 'no').length,
    };
}

/**
 * Tally an active proposal and act on it, inside the caller's transaction: more than half of the other keepers
 * saying yes moves the lead role; once enough have said no that a yes majority is out of reach, it is rejected.
 */
function settleSuccession(prop: any, nowIso: string): 'passed' | 'rejected' | 'candidate_gone' | 'open' {
    const eligible = otherActiveKeepers(prop.enterprise_pubkey, prop.lead_pubkey);
    const required = Math.floor(eligible.length / 2) + 1;
    const counts = db.prepare(`
        SELECT SUM(CASE WHEN choice = 'yes' THEN 1 ELSE 0 END) AS yes, SUM(CASE WHEN choice = 'no' THEN 1 ELSE 0 END) AS no
        FROM enterprise_succession_votes WHERE proposal_id = ?
    `).get(prop.id) as any;
    const yes = Number(counts?.yes || 0);
    const no = Number(counts?.no || 0);

    if (yes >= required) {
        if (!isActiveKeeperOf(prop.enterprise_pubkey, prop.candidate_pubkey)) {
            db.prepare("UPDATE enterprise_succession_proposals SET status = 'cancelled', closed_reason = 'candidate_gone' WHERE id = ?").run(prop.id);
            return 'candidate_gone';
        }
        // Old lead becomes ordinary keeper and keeps their backing; the chosen lead is not auto-promoted.
        db.prepare("UPDATE treasury_operators SET role = 'keeper', auto_promoted_at = NULL WHERE treasury_pubkey = ? AND member_pubkey = ?")
            .run(prop.enterprise_pubkey, prop.lead_pubkey);
        db.prepare("UPDATE treasury_operators SET role = 'lead', auto_promoted_at = NULL WHERE treasury_pubkey = ? AND member_pubkey = ?")
            .run(prop.enterprise_pubkey, prop.candidate_pubkey);
        db.prepare("UPDATE enterprise_succession_proposals SET status = 'passed', executed_at = ? WHERE id = ?")
            .run(nowIso, prop.id);
        return 'passed';
    }
    if (no > eligible.length - required) {
        db.prepare("UPDATE enterprise_succession_proposals SET status = 'cancelled', closed_reason = 'rejected' WHERE id = ?").run(prop.id);
        endAutoPromotion(prop);
        return 'rejected';
    }
    return 'open';
}

function broadcastSuccessionOutcome(prop: any, outcome: ReturnType<typeof settleSuccession>, voterPubkey: string, info: SuccessionProposalInfo): void {
    if (outcome === 'passed') {
        broadcast({ type: 'enterprise_succession_passed', proposalId: prop.id, enterprisePubkey: prop.enterprise_pubkey, leadPubkey: prop.lead_pubkey, candidatePubkey: prop.candidate_pubkey, executed: true });
        broadcast({ type: 'profile_updated', publicKey: prop.enterprise_pubkey });
    } else if (outcome === 'open') {
        broadcast({ type: 'enterprise_succession_voted', proposalId: prop.id, enterprisePubkey: prop.enterprise_pubkey, voterPubkey, votesCount: info.votesCount, noVotesCount: info.noVotesCount, requiredVotes: info.requiredVotes });
    } else {
        broadcast({ type: 'enterprise_succession_cancelled', proposalId: prop.id, enterprisePubkey: prop.enterprise_pubkey, leadPubkey: prop.lead_pubkey, reason: outcome });
    }
}

/**
 * Propose moving the lead role to an active keeper.
 * Gated by: proposer is an active keeper (other than the lead), and either the lead has no activity for 30 days
 * or the lead was auto-promoted (answer G). Open for 14 days; passes on more than half of the other keepers
 * saying yes (answer M). The proposer's proposal counts as their yes.
 */
export function proposeLeadSuccession(
    enterprisePubkey: string,
    proposerPubkey: string,
    candidatePubkey: string
): { ok: true; proposal: SuccessionProposalInfo; executed: boolean } {
    assertPlainTablesWritable();
    const ent = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!ent || !ent.is_treasury) throw new Error(word('Not an enterprise'));
    if (ent.status === 'completed') throw new Error(word('Completed enterprise cannot have succession'));

    const inactivity = getLeadInactivity(enterprisePubkey);
    if (!inactivity.leadPubkey) {
        throw new Error(word('No lead keeper found for this enterprise'));
    }
    const leadPubkey = inactivity.leadPubkey;

    if (!inactivity.isEligible) {
        throw new Error(word('Lead keeper has recorded node activity within the last 30 days'));
    }

    // A visitor's lead's row is no lead to itself (getLeadInactivity): it is answered below as any key that keeps nothing.
    if (proposerPubkey === leadPubkey && !isVisitorKey(leadPubkey)) {
        throw new Error(word('Lead keeper cannot propose succession against themselves'));
    }
    if (candidatePubkey === leadPubkey) {
        throw new Error(word('Candidate cannot be the current lead keeper'));
    }
    if (!isActiveKeeperOf(enterprisePubkey, proposerPubkey)) {
        throw new Error(word('Only an active keeper of this enterprise may propose succession'));
    }
    if (!isActiveKeeperOf(enterprisePubkey, candidatePubkey)) {
        throw new Error(word('Candidate must be an active keeper of this enterprise'));
    }

    const otherKeepers = otherActiveKeepers(enterprisePubkey, leadPubkey);
    if (otherKeepers.length === 0) {
        throw new Error(word('No other keepers available for succession'));
    }

    expireSuccessionProposals(enterprisePubkey);
    const existingActive = db.prepare(
        "SELECT * FROM enterprise_succession_proposals WHERE enterprise_pubkey = ? AND status = 'active'"
    ).get(enterprisePubkey) as any;
    if (existingActive) {
        if (leadReturnedSince(existingActive)) {
            closeSuccession(existingActive, 'lead_returned');
            throw new Error(word('Lead keeper has returned to activity; active proposal cancelled'));
        }
        throw new Error(word('An active succession proposal already exists for this enterprise'));
    }

    const proposalId = crypto.randomUUID();
    // One clock read, so the span is exactly the window (a second read could land a millisecond later).
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const deadlineAt = new Date(nowMs + SUCCESSION_WINDOW_MS).toISOString();

    let outcome = 'open' as ReturnType<typeof settleSuccession>;
    db.transaction(() => {
        db.prepare(`
            INSERT INTO enterprise_succession_proposals (id, enterprise_pubkey, lead_pubkey, candidate_pubkey, proposer_pubkey, status, created_at, deadline_at)
            VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
        `).run(proposalId, enterprisePubkey, leadPubkey, candidatePubkey, proposerPubkey, now, deadlineAt);
        db.prepare(`
            INSERT INTO enterprise_succession_votes (proposal_id, voter_pubkey, voted_at, choice)
            VALUES (?, ?, ?, 'yes')
        `).run(proposalId, proposerPubkey, now);
        const row = db.prepare("SELECT * FROM enterprise_succession_proposals WHERE id = ?").get(proposalId);
        outcome = settleSuccession(row, now);
    })();

    const row = db.prepare("SELECT * FROM enterprise_succession_proposals WHERE id = ?").get(proposalId) as any;
    const proposal = toSuccessionInfo(row, otherKeepers.length);
    if (outcome === 'open') {
        broadcast({ type: 'enterprise_succession_proposed', proposalId, enterprisePubkey, leadPubkey, candidatePubkey, proposerPubkey, executed: false, deadlineAt });
    } else {
        broadcastSuccessionOutcome(row, outcome, proposerPubkey, proposal);
    }
    return { ok: true, executed: outcome === 'passed', proposal };
}

/**
 * Vote yes or no on an active succession proposal (answer M).
 * Sits behind: voter is an active keeper excluding the lead, lead has not returned, deadline not passed.
 * More than half of the other keepers saying yes moves the role; enough no votes to put that out of reach rejects it.
 * A vote cannot be changed.
 */
export function voteLeadSuccession(
    proposalId: string,
    voterPubkey: string,
    choice: 'yes' | 'no' = 'yes'
): { ok: true; proposal: SuccessionProposalInfo; executed: boolean } {
    assertPlainTablesWritable();
    if (choice !== 'yes' && choice !== 'no') throw new Error("Vote must be 'yes' or 'no'");
    const prop = db.prepare("SELECT * FROM enterprise_succession_proposals WHERE id = ?").get(proposalId) as any;
    if (!prop) throw new Error(word('Succession proposal not found'));
    expireSuccessionProposals(prop.enterprise_pubkey);
    const cur = db.prepare("SELECT status, closed_reason FROM enterprise_succession_proposals WHERE id = ?").get(proposalId) as any;
    if (cur.status !== 'active') {
        throw new Error(cur.closed_reason === 'expired'
            ? 'This succession proposal has passed its 14-day deadline'
            : `Proposal is no longer active (${cur.status})`);
    }

    if (leadReturnedSince(prop)) {
        closeSuccession(prop, 'lead_returned');
        throw new Error(word('Lead keeper has returned to activity; succession proposal was cancelled'));
    }

    if (voterPubkey === prop.lead_pubkey && !isVisitorKey(prop.lead_pubkey)) {
        throw new Error(word('Lead keeper cannot vote on succession'));
    }
    if (!isActiveKeeperOf(prop.enterprise_pubkey, voterPubkey)) {
        throw new Error(word('Only active keepers of this enterprise may vote on succession'));
    }
    if (db.prepare("SELECT 1 FROM enterprise_succession_votes WHERE proposal_id = ? AND voter_pubkey = ?").get(proposalId, voterPubkey)) {
        throw new Error(word('You have already voted on this proposal'));
    }

    const now = new Date().toISOString();
    let outcome = 'open' as ReturnType<typeof settleSuccession>;
    db.transaction(() => {
        db.prepare(`
            INSERT INTO enterprise_succession_votes (proposal_id, voter_pubkey, voted_at, choice)
            VALUES (?, ?, ?, ?)
        `).run(proposalId, voterPubkey, now, choice);
        outcome = settleSuccession(prop, now);
    })();

    const row = db.prepare("SELECT * FROM enterprise_succession_proposals WHERE id = ?").get(proposalId) as any;
    const proposal = toSuccessionInfo(row, otherActiveKeepers(prop.enterprise_pubkey, prop.lead_pubkey).length);
    broadcastSuccessionOutcome(prop, outcome, voterPubkey, proposal);
    if (outcome === 'candidate_gone') {
        throw new Error(word('Succession candidate is no longer an active keeper of this enterprise; proposal cancelled'));
    }
    return { ok: true, executed: outcome === 'passed', proposal };
}

/**
 * Get lead succession proposals and eligibility for an enterprise.
 */
export function getSuccessionProposals(enterprisePubkey: string): {
    inactivity: ReturnType<typeof getLeadInactivity>;
    proposals: SuccessionProposalInfo[];
} {
    // A read that closes what is due first, on a main server. A standby's votes are its main server's, which closes them
    // (config/node-role.ts assertPlainTablesWritable): it answers them as they are.
    const standby = getNodeRole() === 'backup';
    if (!standby) expireSuccessionProposals(enterprisePubkey);
    const inactivity = getLeadInactivity(enterprisePubkey);

    // Cancel active proposal if lead returned
    const active = db.prepare(
        "SELECT * FROM enterprise_succession_proposals WHERE enterprise_pubkey = ? AND status = 'active'"
    ).get(enterprisePubkey) as any;
    if (active && !standby && leadReturnedSince(active)) closeSuccession(active, 'lead_returned');

    const rows = db.prepare(`
        SELECT * FROM enterprise_succession_proposals
        WHERE enterprise_pubkey = ?
        ORDER BY created_at DESC
    `).all(enterprisePubkey) as any[];

    const totalEligible = inactivity.leadPubkey ? otherActiveKeepers(enterprisePubkey, inactivity.leadPubkey).length : 0;
    return { inactivity, proposals: rows.map(r => toSuccessionInfo(r, totalEligible)) };
}

/** Scheduler hook: apply keeper changes whose objection window has ended; close expired succession proposals. */
export function tickEnterpriseKeepers(asOfTime?: number): { applied: number; failed: number; expired: number } {
    assertPlainTablesWritable();
    const { applied, failed } = applyDueKeeperChanges(undefined, asOfTime);
    const expired = expireSuccessionProposals(undefined, asOfTime);
    return { applied, failed, expired };
}



export function createPost(
    type: 'offer' | 'need' | 'poll' | 'event', category: string, title: string, description: string, credits: number,
    priceType: 'fixed' | 'hourly' | 'daily' | 'weekly' | 'monthly' | string, authorPublicKey: string, lat?: number, lng?: number, photos?: string[], repeatable?: boolean, id?: string, cashAlsoNeeded?: boolean,
    options?: {
        reach?: unknown;
        reachPeers?: unknown;
        createdBy?: string;
        pollOptions?: Array<{ id: string; text: string }>;
        durationDays?: number;
        pollOpenVote?: unknown;
        pollOther?: unknown;
        audienceScope?: AudienceScope;
        targetGroupId?: string;
        targetPubkey?: string;
        assignedTo?: string;
        eventStartAt?: unknown;
        eventEndAt?: unknown;
        eventPlaceName?: unknown;
        eventPrivateNote?: unknown;
        eventHostLetsIn?: unknown;
        /** The host's clock and its zone, and online with its link (DESIGN-event-times §2, §9). */
        eventStartLocal?: unknown;
        eventEndLocal?: unknown;
        eventTz?: unknown;
        eventOnline?: unknown;
        eventLink?: unknown;
        /** A repeating event's rule and its last date (engine/event-series-roll.ts). */
        eventRepeat?: unknown;
        eventRepeatUntil?: unknown;
        /** Filled when a clock the host set was adjusted (engine/posts.ts EventTimeOut). */
        out?: EventTimeOut;
        /** A lendable Offer and its terms (engine/posts.ts lendColumnsOnCreate). */
        lendable?: unknown;
        lendMaxDays?: unknown;
        lendTerms?: unknown;
        replacementValue?: unknown;
        /** An Offer priced for each one: how many, and a price for all of them (engine/per-item.ts itemColumnsOnCreate). */
        unitsLeft?: unknown;
        lot?: unknown;
        /** The shop to put it in (engine/shops.ts assertShopForPost). */
        shopId?: unknown;
        /** Its tags: ids from the library in core (engine/post-fields.ts assertPostTags). */
        tags?: unknown;
        /** The tags its author typed (engine/post-fields.ts assertFreeTags). */
        freeTags?: unknown;
        /** No photo needed: for the server's own callers only (tests); no route passes it. */
        allowNoPhoto?: boolean;
        /** A poll a forum topic will hold, in this section (engine/forum.ts addForumPoll): its own pool. No route passes it from a body. */
        forumSectionId?: string;
        shownCopy?: CopyColumns | null;
        /** A caller's own limit, run after every refusal and before anything is stored (engine/posts.ts). */
        beforeWrite?: () => void;
        /** `assistant:<grant id>` for an owner's AI assistant (engine/posts.ts, posts.created_via). */
        createdVia?: string;
        /** Each photo's focus, beside `photos`, raw (engine/posts.ts; @beanpool/core photoFocusList). */
        photoFocus?: unknown;
        /** Filled when this Offer opens a gift: `giftOpened` for the route's answer (engine/credit-unlock-tell.ts offerOpened). */
        opened?: OfferOpened;
    }
): MarketplacePost | null {
    // The same rules an edit is held to (engine/post-fields.ts), before anything else: a price that is not a finite
    // number of Beans never reaches a listing, whichever route made it.
    const postFields: PostFieldsIn = {
        title, description, category, price_c: credits, priceType, lat, lng,
        ...(repeatable !== undefined ? { repeatable } : {}),
        ...(cashAlsoNeeded !== undefined ? { cashAlsoNeeded } : {}),
        tags: options?.tags, freeTags: options?.freeTags,
    };
    assertPostFields(postFields, 'create');
    if (options?.tags !== undefined) options = { ...options, tags: postFields.tags };
    if (options?.freeTags !== undefined) options = { ...options, freeTags: postFields.freeTags };
    title = postFields.title as string;
    description = postFields.description as string;
    category = postFields.category as string;
    if (postFields.repeatable !== undefined) repeatable = postFields.repeatable as boolean;
    if (postFields.cashAlsoNeeded !== undefined) cashAlsoNeeded = postFields.cashAlsoNeeded as boolean;
    credits = beansOffPrice(credits);
    // Every door that makes an Offer comes through here: the givers' notices an opened gift kept (D3) are told once the post
    // has committed, whether or not the caller answers with `giftOpened` (an owner's assistant reads no credit).
    const opened: OfferOpened = options?.opened ?? { notices: [] };
    options = { ...options, opened };
    const post = createPostEngine(broadcast, type, category, title, description, credits, priceType, authorPublicKey, lat, lng, photos, repeatable, id, cashAlsoNeeded, options);
    if (post) for (const n of opened.notices) tellVoucherNotice(n, { broadcast, dispatchPushNotification });
    // A Need for the whole community tells the members who starred its category or a theme one of its tags sits under, at
    // most once a day each, on a community that sends these (engine/asked-push.ts; cold start N3, #3408 I2). Not one an
    // owner's assistant made, nor a copy. Its tags as stored: the read-back's `tags` (engine posts.ts rowToPost).
    if (post && type === 'need') {
        noticeNeedAsked({
            id: post.id, type, status: post.status, category: post.category, tags: post.tags ?? null, author: authorPublicKey, actor: options?.createdBy ?? null,
            audienceScope: options?.audienceScope ?? 'public', copied: !!options?.shownCopy || !!post.originNode, createdVia: options?.createdVia ?? null,
        }, dispatchPushNotification);
    }
    // An event for the whole community tells its members, at most once a day each, under their own switch, on a local
    // community (engine/event-new-push.ts; notifications amend2 slice NEa). Read back as stored: never a group's own or one
    // person's, a copy, an owner's assistant's, a hidden one or one already over.
    if (post && type === 'event') {
        noticeNewEvent({ id: post.id, author: authorPublicKey, actor: options?.createdBy ?? null, copied: !!options?.shownCopy }, dispatchPushNotification);
    }
    // An event or a poll posted to a group shows up in the group's chat as a card line (decision 12). The
    // acting member is named — the keeper or convenor, not an enterprise's own key.
    if (post && options?.audienceScope === 'group' && options.targetGroupId && (type === 'event' || type === 'poll')) {
        try {
            const actor = options.createdBy || authorPublicKey;
            postGroupSystemLine(getMessagingCb(), options.targetGroupId,
                type === 'event' ? GroupSystemType.EVENT_POSTED : GroupSystemType.POLL_POSTED,
                `${callsignOf(actor)} posted ${type === 'event' ? 'an event' : 'a poll'}: ${title}`,
                { postId: post.id, postType: type, actorPubkey: actor });
        } catch (e) { console.warn('[Groups] Could not write the group chat line for a new post:', e); }
    }
    return post;
}

export function getPosts(filter?: PostFilter): MarketplacePost[] {
    return getPostsEngine(db, filter).map(p => readOfCopy(p, filter?.viewerPubkey));
}

/**
 * The photo route's rule for a listing taken off (`active` not 1, routes/marketplace.ts): its photos still go to a
 * signed request from its author, a moderator (nodeRoleOf), or anyone the listing's read by id still lets in (a
 * cancelled event's hosts and the people Going). The lists that hand out a listing's photo URL (a member's trades, their
 * chats) apply the same rule, so they hand a URL only to a reader the route would serve.
 */
export function offListingPhotoShownTo(viewer: string | undefined): engine.OffListingPhotoShown {
    return (postId, authorPubkey) => !!viewer
        && (viewer === authorPubkey || !!nodeRoleOf(viewer) || getPosts({ id: postId, viewerPubkey: viewer }).length > 0);
}

/** One page of the listings in heal order, for a phone whose photo URLs changed shape (engine getPostsForPhotoHeal). */
export function getPostsForPhotoHeal(filter: PostFilter, heal: PhotoHealRead): MarketplacePost[] {
    return getPostsForPhotoHealEngine(db, filter, heal).map(p => readOfCopy(p, filter.viewerPubkey));
}

export function removePost(id: string, authorPublicKey: string): boolean {
    // The push dispatcher is handed in rather than imported by the engine module (it imports this one), so
    // cancelling an event can notify everyone going (docs/events-on-the-map.md §2.2, slice 5).
    return removePostEngine(broadcast, id, authorPublicKey, dispatchPushNotification);
}

/** A device's word that the signer's copies are still in step at home (engine/copy-lease.ts), with this node's broadcast. */
export function confirmCopies(ids: readonly string[], signer: string): string[] {
    return confirmCopiesEngine(broadcast, ids, signer);
}

/** One run of the copies' lease (runMarketplaceHygiene step 6b), with this node's broadcast. */
export function sweepCopyLeases(nowMs = Date.now()): number {
    return sweepCopyLeasesEngine(broadcast, nowMs);
}

/** A member's copy takes questions, or stops (engine/event-copy.ts). Null for anything but the signer's own copy. */
export function setCopyQuestions(id: string, signer: string, on: boolean): boolean | null {
    return setCopyQuestionsEngine(broadcast, id, signer, on);
}

export function updatePost(id: string, authorPublicKey: string, updates: Partial<MarketplacePost> & { pollOptions?: Array<{ id: string; text: string }> }, actorPubkey?: string, out?: EventTimeOut): MarketplacePost | null {
    // Every field the edit names, held to the create path's rules (engine/post-fields.ts) before anything is written: a
    // price of "abc" stored as text poisoned every buyer's balance with NaN (review F1, measured). The listing's own text,
    // sent back unchanged, is not held to a length limit it was stored before (#1493).
    const storedText = db.prepare('SELECT title, description, category, tags, free_tags, price_type FROM posts WHERE id = ?').get(id) as PostTextStored | undefined;
    assertPostFields(updates as PostFieldsIn, 'edit', storedText);
    if (updates.price_c !== undefined) updates = { ...updates, price_c: beansOffPrice(updates.price_c) };
    // A keeper may edit their enterprise's Offer or Need signed with their own key: the signed caller only, by the rule the
    // enterprise's create and remove routes use.
    const keeps = actorPubkey ? (enterprise: string) => isTreasuryKey(enterprise) && canOperateTreasury(actorPubkey, enterprise) : undefined;
    return updatePostEngine(broadcast, id, authorPublicKey, updates, dispatchPushNotification, actorPubkey, out, keeps);
}

/**
 * A post's Beans price, on a node whose `beans` switch is off: none. Refused rather than quietly dropped, so an
 * author never believes they posted a price nobody will see; a price of 0 (or none) is stored as 0. A price that isn't
 * whole hundredths never gets here: engine/post-fields.ts isListingPrice refuses it first. Every route that makes or
 * edits a post comes through createPost/updatePost (marketplace, treasury, events).
 */
function beansOffPrice(credits: unknown): number {
    if (getProfileSwitches().beans) return credits as number;
    if (Number(credits) > 0) throw new BeansOffError(BEANS_OFF_PRICE_MESSAGE);
    return 0;
}

/**
 * Who hears that a deferred wage was paid: the keeper it paid, and the enterprise's keepers who may act for it
 * (canOperateTreasury), the readers of its claims on its page (routes/treasury.ts `deferredClaims`). It names a person
 * and what they were paid, so it never goes to the whole feed (balances and trades are private, 2026-09-28).
 */
function deferredWageRecipients(enterprisePubkey: string, keeperPubkey: string): string[] {
    const out = new Set<string>([keeperPubkey]);
    const keepers = db.prepare('SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = ?').all(enterprisePubkey) as { member_pubkey: string }[];
    for (const k of keepers) if (canOperateTreasury(k.member_pubkey, enterprisePubkey)) out.add(k.member_pubkey);
    return [...out];
}

/**
 * Process pending deferred wage claims for an enterprise (docs/the-commons.md §2.4 Rule 6).
 * Automatically pays claims the moment the enterprise can legitimately pay (positive balance AND sufficient earned surplus).
 */
export function processDeferredWageClaims(enterprisePubkey: string): number {
    assertPlainTablesWritable();
    const ent = db.prepare('SELECT paused, status FROM members WHERE public_key = ?').get(enterprisePubkey) as any;
    if (ent?.paused === 1 || ent?.status === 'completed') {
        return 0; // While paused: no wage payments out
    }
    let paidCount = 0;
    const claims = db.prepare(`
        SELECT * FROM deferred_wage_claims
        WHERE enterprise_pubkey = ? AND status = 'pending'
        ORDER BY created_at ASC
    `).all(enterprisePubkey) as any[];

    for (const claim of claims) {
        if (claim.transaction_id) {
            const tx = db.prepare('SELECT status FROM marketplace_transactions WHERE id = ?').get(claim.transaction_id) as any;
            if (!tx || tx.status === 'cancelled' || tx.status === 'rejected') {
                db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE id = ?").run(claim.id);
                continue;
            }
        }
        if (claim.post_id) {
            const post = db.prepare('SELECT status FROM posts WHERE id = ?').get(claim.post_id) as any;
            if (!post || post.status === 'cancelled') {
                db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE id = ?").run(claim.id);
                continue;
            }
        }

        const { balance_c: balance } = getBalance(enterprisePubkey);
        const trow = db.prepare('SELECT earned_surplus_c FROM members WHERE public_key = ?').get(enterprisePubkey) as any;
        const earnedSurplus = Number(trow?.earned_surplus_c) || 0;

        // Condition: positive balance AND sufficient earned surplus (Rule 5 & Rule 6)
        if (balance >= claim.amount_c && earnedSurplus >= claim.amount_c && balance - claim.amount_c >= 0) {
            let success = false;
            // Whether paying it closed its listing (a one-off one comes off the board).
            let listingDone = false;
            try {
                success = conservingTransaction(() => {
                    const memo = `Deferred wage claim payout for ${claim.post_id || 'keeper work'}`;
                    const txn = transfer(enterprisePubkey, claim.keeper_pubkey, claim.amount_c, memo, 'escrow', false);
                    if (!txn) return false;

                    db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) - ? WHERE public_key = ?')
                        .run(claim.amount_c, enterprisePubkey);
                    db.prepare("UPDATE deferred_wage_claims SET status = 'paid', paid_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
                        .run(claim.id);

                    if (claim.transaction_id) {
                        const tx = db.prepare('SELECT status FROM marketplace_transactions WHERE id = ?').get(claim.transaction_id) as any;
                        if (tx?.status === 'completed') {
                            // Extra hours adjustment: base hold was already completed, increment credits by deferred diff
                            db.prepare("UPDATE marketplace_transactions SET amount_c = amount_c + ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
                                .run(claim.amount_c, claim.transaction_id);
                        } else {
                            db.prepare("UPDATE marketplace_transactions SET status = 'completed', completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND status != 'completed'")
                                .run(claim.transaction_id);
                        }
                    }
                    if (claim.post_id) {
                        // Not a repeatable or a lendable one: it stays on the board (engine/escrow.ts). Nor one priced for
                        // each one: only its count says it is sold out (engine/per-item.ts settleItemDeal). Its take-up never
                        // records a claim (escrow.ts offerHoldChecks), so a claim here is from before its seller priced it so.
                        listingDone = db.prepare("UPDATE posts SET status = 'completed', completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND repeatable = 0 AND lendable = 0 AND COALESCE(price_type, '') != 'each' AND status != 'completed'")
                            .run(claim.post_id).changes > 0;
                    }
                    return true;
                });
            } catch (err) {
                console.error(`[DeferredClaims] Failed to pay claim ${claim.id}:`, err);
                success = false;
            }

            if (success) {
                paidCount++;
                try {
                    broadcast({
                        type: 'deferred_wage_paid',
                        claimId: claim.id,
                        enterprise: enterprisePubkey,
                        keeper: claim.keeper_pubkey,
                        amount_c: claim.amount_c,
                    }, deferredWageRecipients(enterprisePubkey, claim.keeper_pubkey));
                } catch { }
                // deferred_wage_paid goes to its keeper and the enterprise's keepers only; every other socket hears the
                // listing leave the board, if it did.
                if (listingDone) ringListingDoorbell('post_removed');
            }
        }
    }
    return paidCount;
}

/**
 * Automatically sweeps balance above working capital ceiling to COMMONS_POOL (docs/the-commons.md §2.4 Rule 7).
 * Enterprises are decay-exempt; without a ceiling they accumulate indefinitely while members demur.
 * When balance exceeds ceiling, the excess sweeps to COMMONS_POOL via moveToCommons inside a conservingTransaction.
 */
export function sweepEnterpriseCeiling(enterprisePubkey: string): number {
    const row = db.prepare('SELECT working_capital_ceiling_c, is_treasury, earned_surplus_c FROM members WHERE public_key = ?').get(enterprisePubkey) as any;
    if (row?.is_treasury === 1 && row.working_capital_ceiling_c !== null && row.working_capital_ceiling_c !== undefined) {
        const ceiling = Number(row.working_capital_ceiling_c);
        if (ceiling >= 0) {
            const { balance_c: balance } = getBalance(enterprisePubkey);
            const earnedSurplus = Math.max(0, Number(row.earned_surplus_c ?? 0));
            // THE SWEEP TAKES ONLY EARNED SURPLUS, NEVER GRANT MONEY (docs/the-commons.md §2.4 Rule 7).
            // sweepable = max(0, min(balance − working_capital_ceiling, earned_surplus))
            const excess = (Math.max(0, Math.min(balance - ceiling, earnedSurplus)));
            if (excess > 0) {
                let sweptTxn: Transaction | null = null;
                try {
                    sweptTxn = conservingTransaction(() => {
                        const txn = moveToCommons(
                            enterprisePubkey,
                            excess,
                            `Surplus swept to Commons above working capital ceiling (${formatHundredths(ceiling, 'en')} Beans)`
                        );
                        db.prepare('UPDATE members SET earned_surplus_c = MAX(0, COALESCE(earned_surplus_c, 0) - ?) WHERE public_key = ?')
                            .run(excess, enterprisePubkey);
                        return txn;
                    });
                } catch (err) {
                    console.error(`[EnterpriseCeiling] Failed to sweep ${excess} beans from ${enterprisePubkey}:`, err);
                }
                if (sweptTxn) {
                    try {
                        broadcast({
                            type: 'enterprise_ceiling_swept',
                            enterprise: enterprisePubkey,
                            amount: excess,
                            ceiling,
                        });
                    } catch { }
                    return excess;
                }
            }
        }
    }
    return 0;
}

/**
 * Working off a debt (community modes slice 5, engine/names-debts.ts; design §4.2 (b), the Rule 7 sweep pattern): a member
 * an admin confirmed with a repayment flag sends every Bean above 0 they hold to the Commons, until what they repay reaches
 * the debt; then the record is settled and the flag clears. Only what is above 0 moves, never more than is left to repay,
 * and never anything already spent. Runs after a payment to them commits: transfer()'s after-commit hook (direct
 * payments, escrow releases and refunds, a dispute ruling's, stranded pledges returned) and payFromCommons'. A hardship
 * grant Decision (decisions-engine.ts grant_hardship) made while the member is working the debt off (flagged, even while
 * a second admin has yet to agree) is not swept: the community chose to give those Beans for hardship, and taking them
 * straight back would undo its own Decision. They count toward the debt only once spent and earned back: the grant raises
 * the debt's `hardship_held` (the shield), and each sweep keeps back the part of it the member still held before this
 * payment came in (`received`, what it brought them). Spending the grant shrinks the shield, so what is earned afterwards
 * is swept; it shrinks the same way while the work-off waits for its second admin (nothing is swept then), so a grant
 * spent in the wait shields nothing earned in it. A grant made before the work-off was flagged has no shield: those are
 * Beans the member held when it started, and the first payment sweeps them (§9). The shield is this work-off's alone
 * (engine/names-debts.ts): it ends with it.
 * Returns what moved.
 */
const sweptAhead = new Map<string, number>();
/** A work-off waiting for its second admin: what this batch's payments brought the member so far (shrinkWaitingShield). */
const receivedWaiting = new Map<string, number>();
const forgetAtBatchEnd = (memberPubkey: string) => whenPostCommitBatchOver(() => {
    sweptAhead.delete(memberPubkey);
    receivedWaiting.delete(memberPubkey);
});

/**
 * A flagged work-off that is not live yet (a second admin has yet to agree, engine/names-debts.ts repaymentOf) sweeps
 * nothing, but its grant's shield still shrinks to what the member held before this batch of payments: what is left of
 * the grant, never what was earned. Several payments in one commit each add theirs, so the last one's sweep has taken
 * all of them off. Writes only a shield that gets smaller.
 */
function shrinkWaitingShield(memberPubkey: string, received: number): void {
    const held = db.prepare(`SELECT id FROM names_debts WHERE repaying_pubkey = ? AND status = 'open' AND hardship_held_c > 0`).get(memberPubkey) as { id: string } | undefined;
    if (!held) return;
    const brought = (receivedWaiting.get(memberPubkey) ?? 0) + Math.max(0, received);
    receivedWaiting.set(memberPubkey, brought);
    forgetAtBatchEnd(memberPubkey);
    const left = Math.max(0, getBalance(memberPubkey).balance_c - brought);
    db.prepare('UPDATE names_debts SET hardship_held_c = ? WHERE id = ? AND hardship_held_c > ?').run(left, held.id, left);
}

export function sweepRepayment(memberPubkey: string, received = 0): number {
    const debt = repaymentOf(memberPubkey);
    if (!debt) {
        shrinkWaitingShield(memberPubkey, received);
        return 0;
    }
    const { balance_c: balance } = getBalance(memberPubkey);
    // Several payments to one member in one transaction run their sweeps one after another, after it commits: the first
    // already swept what the later ones brought, so a later one must not count that again as money it brought (it would
    // read the grant as spent and sweep it). Cleared when that batch of after-commit hooks is over (db.ts), never later.
    const ahead = sweptAhead.get(memberPubkey) ?? 0;
    const own = Math.max(0, received - ahead);
    const shield = Math.max(0, Math.min(Number(debt.hardship_held_c) || 0, balance - own));
    // Whole hundredths: never more than they hold above the shield, never more than is left on the debt.
    const amount = Math.max(0, Math.min(balance - shield, Number(debt.amount_c) - Number(debt.repaid_c)));
    if (!(amount > 0)) return 0;
    try {
        conservingTransaction(() => {
            const txn = moveToCommons(memberPubkey, amount, 'Working off a debt to the Commons', { allowMemberDebit: true });
            if (!txn) throw new Error('the Commons refused the repayment');
            // The same `repaid` a payment made for the debt adds to (engine/names-debts.ts countDebtPayment): never past the amount.
            const counted = db.prepare(`UPDATE names_debts SET repaid_c = repaid_c + ? WHERE id = ? AND status = 'open' AND repaid_c + ? <= amount_c`)
                .run(amount, debt.id, amount);
            if (counted.changes !== 1) throw new Error('the debt is no longer open, or less is left on it');
            // What is left of the grant: what was spent of it is gone from the shield.
            db.prepare('UPDATE names_debts SET hardship_held_c = ? WHERE id = ?').run(shield, debt.id);
            db.prepare(`UPDATE names_debts SET status = 'settled', settled_how = 'work_off', settled_by = 'node', settled_at = ?, settle_ref = ?, hardship_held_c = 0
                        WHERE id = ? AND status = 'open' AND repaid_c >= amount_c`).run(new Date().toISOString(), txn.id, debt.id);
        });
    } catch (err) {
        console.error(`[NamesDebts] Failed to sweep ${formatHundredths(amount, 'en')} Beans of a repayment:`, err);
        return 0;
    }
    const over = amount - own;
    if (over > 0 || ahead > 0) {
        const next = Math.max(0, ahead - received) + Math.max(0, over);
        sweptAhead.set(memberPubkey, next);
        forgetAtBatchEnd(memberPubkey);
    }
    // To the member alone: who is working off a debt, and how much, is nobody else's business (debts are admins-only).
    try { broadcast({ type: 'debt_repaid', publicKey: memberPubkey, amount_c: amount }, [memberPubkey]); } catch { }
    return amount;
}

/**
 * Paying back a debt (design §4.2 (a)): a member sends Beans they hold to the Commons. Only what is above 0: a payment to
 * the Commons never takes anyone into debt, so it skips no floor rule. With `debtId`, it pays that debt off by its amount
 * in the same transaction (engine/names-debts.ts countDebtPayment), and the payment that clears it settles it.
 *
 * Safe to retry (engine/money-requests.ts): with a `requestId`, a repeat of the same payment gets the first answer back
 * and pays nothing; the same id for a different payment is refused (409). Without one (an older app), paid each time.
 * The checks run before the payment's conservingTransaction (a refusal is no ledger rebuild); the id is written inside it.
 */
export function payToCommons(memberPubkey: string, amount: unknown, debtId?: unknown, requestId?: unknown): PaidToCommons {
    const request = moneyRequestOf(memberPubkey, PAY_COMMONS_ROUTE, requestId, { amount_c: amount, debtId });
    if (request) {
        const first = priorAnswer<PaidToCommons>(request);
        if (first) return first;
    }
    const m = getMember(memberPubkey);
    if (!m || m.status !== 'active' || m.isTreasury || isVisitorKey(memberPubkey) || isSyntheticAccount(memberPubkey)) {
        throw Object.assign(new Error(word('Only an active member pays the Commons.')), { status: 403 });
    }
    // Whole hundredths, at least one (the wire's amount_c): a float, a string, 0, a negative or the old `amount` (which
    // leaves amount_c undefined) is refused as every money body is, 400 amount_c_required (money-body.ts).
    if (!isHundredths(amount) || amount < 1) {
        throw Object.assign(new Error(AMOUNT_C_REQUIRED_TEXT), { status: 400, code: AMOUNT_C_REQUIRED });
    }
    const beans = amount;
    const debt = debtId === undefined || debtId === null ? null : assertPayableDebt(debtId, beans);
    // The same test as ledger.moveToCommons's guard inside the transaction: a refusal is here, in plain words, never a
    // rollback and a ledger rebuild.
    const raw = ledger.getAccount(memberPubkey).balance_c;
    if (raw - beans < 0) {
        throw Object.assign(new Error(tr('You hold {held} Beans: you can pay the Commons only what you hold.', { held: formatHundredths(Math.max(0, raw), 'en') })), { status: 409 });
    }
    const answer = conservingTransaction(() => {
        const t = moveToCommons(memberPubkey, beans, PAID_TO_COMMONS_MEMO, { allowMemberDebit: true, authSigner: memberPubkey });
        if (!t) throw Object.assign(new Error(word('The Commons refused the payment.')), { status: 409 });
        // Made for a debt: it pays that much off at once, and settles the debt when nothing is left.
        const leftAfter = debt ? countDebtPayment(debt.id, t.id, memberPubkey, beans) : undefined;
        const paid: PaidToCommons = { transactionId: t.id, amount_c: t.amount_c, ...(debt ? { left_c: debt.left, leftAfter_c: leftAfter, settled: leftAfter === 0 } : {}) };
        if (request) recordAnswer(request, paid);
        return paid;
    });
    try { broadcast({ type: 'profile_updated', publicKey: memberPubkey }); } catch { }
    return answer;
}

/**
 * POST /api/commons/pay's answer: the payment's reference and the Beans paid; for a debt, what was left on it before the
 * payment, what is left after it, and whether it settled the debt.
 */
export interface PaidToCommons {
    transactionId: string;
    /** Whole hundredths, as every money field here. */
    amount_c: number;
    left_c?: number;
    leftAfter_c?: number;
    settled?: boolean;
}
const PAY_COMMONS_ROUTE = 'POST /api/commons/pay';

export { recordDeferredWageClaim } from './engine/escrow.js';

// ===================== ENTERPRISE LIFECYCLE (PAUSE, WIND-UP, LEDGER) =====================

/**
 * Pause an enterprise for a season (docs/the-commons.md §2.2).
 * Authorised by canAdministerTreasury (a keeper or node admin).
 * Takes a snapshot of the current credit floor (paused_floor_snapshot).
 * Idempotent. Records auth_signer.
 */
export function pauseEnterprise(enterprisePubkey: string, actorPubkey: string): {
    ok: true;
    paused: boolean;
    pausedAt?: string;
    pausedFloorSnapshot?: number;
    alreadyPaused?: boolean;
} {
    const member = db.prepare("SELECT is_treasury, paused, paused_at, paused_floor_snapshot_c, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!member || !member.is_treasury) throw new Error(word('Not an enterprise'));
    if (member.status === 'completed') throw new Error(word('Enterprise has wound up — account closed'));
    if (!canAdministerTreasury(actorPubkey, enterprisePubkey)) {
        throw new Error(word('Not authorised to pause this enterprise'));
    }

    if (member.paused === 1) {
        return {
            ok: true,
            paused: true,
            pausedAt: member.paused_at,
            pausedFloorSnapshot: member.paused_floor_snapshot_c != null ? Number(member.paused_floor_snapshot_c) : undefined,
            alreadyPaused: true,
        };
    }

    const currentUsable = usableFloor(enterprisePubkey);
    const { floor: underlyingFloor } = getEnterpriseUnderlyingFloor(enterprisePubkey);
    const snapshot = currentUsable !== 0 ? currentUsable : underlyingFloor;

    const now = new Date().toISOString();
    db.prepare(`
        UPDATE members
        SET paused = 1, paused_at = ?, paused_by = ?, paused_floor_snapshot_c = ?
        WHERE public_key = ?
    `).run(now, actorPubkey, snapshot, enterprisePubkey);

    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    broadcast({ type: 'enterprise_paused', enterprisePubkey, pausedBy: actorPubkey, pausedAt: now, snapshot });
    // Its listings leave the board while it is paused (engine posts.ts).
    ringListingDoorbell('post_removed');

    return {
        ok: true,
        paused: true,
        pausedAt: now,
        pausedFloorSnapshot: snapshot,
    };
}

/**
 * Resume a paused enterprise (docs/the-commons.md §2.2).
 * Clears the credit floor snapshot; floor recomputes normally.
 * Idempotent.
 */
export function resumeEnterprise(enterprisePubkey: string, actorPubkey: string): {
    ok: true;
    paused: boolean;
    alreadyActive?: boolean;
} {
    const member = db.prepare("SELECT is_treasury, paused, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!member || !member.is_treasury) throw new Error(word('Not an enterprise'));
    if (member.status === 'completed') throw new Error(word('Enterprise has wound up — cannot be resumed'));
    if (!canAdministerTreasury(actorPubkey, enterprisePubkey)) {
        throw new Error(word('Not authorised to resume this enterprise'));
    }

    if (member.paused === 0 || member.paused == null) {
        return {
            ok: true,
            paused: false,
            alreadyActive: true,
        };
    }

    db.prepare(`
        UPDATE members
        SET paused = 0, paused_at = NULL, paused_by = NULL, paused_floor_snapshot_c = NULL
        WHERE public_key = ?
    `).run(enterprisePubkey);

    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    broadcast({ type: 'enterprise_resumed', enterprisePubkey, resumedBy: actorPubkey });
    // Its listings are back on the board.
    ringListingDoorbell('post_updated');

    return {
        ok: true,
        paused: false,
    };
}

/**
 * Set an enterprise's map location (docs/the-commons.md §2.2, §2.3, Slice 6).
 * Only keepers or an admin can set or clear location.
 * Range CHECK is enforced (-90 <= lat <= 90, -180 <= lng <= 180).
 * Recorded with auth_signer.
 */
export function setEnterpriseLocation(
    enterprisePubkey: string,
    actorPubkey: string,
    location: { lat: number | null; lng: number | null } | null
): {
    ok: true;
    lat: number | null;
    lng: number | null;
    locationAuthSigner: string;
    locationUpdatedAt: string;
} {
    const member = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!member || !member.is_treasury) throw new Error(word('Not an enterprise'));
    if (member.status === 'completed') throw new Error(word('Enterprise has wound up — cannot update location'));
    if (!canAdministerTreasury(actorPubkey, enterprisePubkey)) {
        throw new Error(word('Only a keeper of this enterprise (or node admin) may set its location'));
    }

    let latVal: number | null = null;
    let lngVal: number | null = null;

    if (location && (location.lat != null || location.lng != null)) {
        if (location.lat == null || location.lng == null) {
            throw new Error('Both latitude and longitude must be provided');
        }
        const lat = Number(location.lat);
        const lng = Number(location.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            throw new Error('Latitude and longitude must be valid numbers');
        }
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            throw new Error('Latitude must be between -90 and 90, longitude between -180 and 180');
        }
        latVal = lat;
        lngVal = lng;
    }

    return writeEnterpriseLocation(enterprisePubkey, actorPubkey, latVal, lngVal);
}

function writeEnterpriseLocation(enterprisePubkey: string, actorPubkey: string, latVal: number | null, lngVal: number | null) {
    const now = new Date().toISOString();
    db.prepare(`
        UPDATE members
        SET lat = ?, lng = ?, location_auth_signer = ?, auth_signer = ?, location_updated_at = ?, updated_at = ?
        WHERE public_key = ?
    `).run(latVal, lngVal, actorPubkey, actorPubkey, now, now, enterprisePubkey);

    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    broadcast({ type: 'enterprise_location_updated', enterprisePubkey, lat: latVal, lng: lngVal, authSigner: actorPubkey, updatedAt: now });

    return {
        ok: true as const,
        lat: latVal,
        lng: lngVal,
        locationAuthSigner: actorPubkey,
        locationUpdatedAt: now,
    };
}

/**
 * Clear an enterprise's map location (docs/the-commons.md §2.2, §2.3, Slice 6).
 * Only keepers or an admin can clear location.
 * Recorded with auth_signer.
 *
 * A completed (wound-up) enterprise can still be cleared, by a node admin only: its keepers were released at
 * wind-up, and a location left behind must never be stuck (PR #839 Blocker A). Setting one stays refused.
 */
export function clearEnterpriseLocation(
    enterprisePubkey: string,
    actorPubkey: string
): {
    ok: true;
    lat: null;
    lng: null;
    locationAuthSigner: string;
    locationUpdatedAt: string;
} {
    const member = db.prepare("SELECT is_treasury, status FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (member?.is_treasury && member.status === 'completed') {
        if (!(actorPubkey === 'admin' || actorPubkey === 'owner:password' || isAdminPubkey(actorPubkey))) {
            throw new Error('Only a node admin may clear the location of a wound-up enterprise');
        }
        return writeEnterpriseLocation(enterprisePubkey, actorPubkey, null, null) as any;
    }
    return setEnterpriseLocation(enterprisePubkey, actorPubkey, null) as any;
}

/**
 * Step 1 of Enterprise Wind-up: Lead keeper initiates wind-up with 7-day grace period.
 * (docs/the-commons.md §2.2, mirroring §3.8).
 * Sets status to 'winding_up'.
 */
export function initiateWindUp(enterprisePubkey: string, actorPubkey: string): {
    ok: true;
    status: 'winding_up';
    initiatedAt: string;
    initiatedBy: string;
    graceEndsAt: string;
    alreadyInitiated?: boolean;
} {
    const member = db.prepare("SELECT is_treasury, status, wind_up_initiated_at, wind_up_initiated_by FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!member || !member.is_treasury) throw new Error(word('Not an enterprise'));
    if (member.status === 'completed') throw new Error(word('Enterprise has already wound up'));

    if (!isLeadOrSoleKeeperOrAdmin(enterprisePubkey, actorPubkey)) {
        throw new Error(word('Only the lead keeper may initiate wind-up'));
    }

    const currentBal = getBalance(enterprisePubkey).balance_c;
    if (currentBal < 0) {
        throw new Error(word('Cannot wind up an enterprise in deficit — debt must be resolved or written off first'));
    }

    if (member.status === 'winding_up') {
        const graceEndsAt = new Date(new Date(member.wind_up_initiated_at).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
        return {
            ok: true,
            status: 'winding_up',
            initiatedAt: member.wind_up_initiated_at,
            initiatedBy: member.wind_up_initiated_by,
            graceEndsAt,
            alreadyInitiated: true,
        };
    }

    // One clock read, so the span is exactly the window (a second read could land a millisecond later).
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const graceEndsAt = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
        UPDATE members
        SET status = 'winding_up', wind_up_initiated_at = ?, wind_up_initiated_by = ?
        WHERE public_key = ?
    `).run(now, actorPubkey, enterprisePubkey);

    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    broadcast({ type: 'enterprise_winding_up', enterprisePubkey, initiatedBy: actorPubkey, initiatedAt: now, graceEndsAt });
    // Its listings leave the board while it winds up (engine posts.ts).
    ringListingDoorbell('post_removed');

    return {
        ok: true,
        status: 'winding_up',
        initiatedAt: now,
        initiatedBy: actorPubkey,
        graceEndsAt,
    };
}

/**
 * Cancel wind-up during the 7-day grace period.
 * Any keeper may cancel (§2.2, mirroring §3.8). Resets status to 'active'.
 */
export function cancelWindUp(enterprisePubkey: string, actorPubkey: string): {
    ok: true;
    status: 'active';
} {
    const member = db.prepare("SELECT is_treasury, status, wind_up_initiated_at FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!member || !member.is_treasury) throw new Error(word('Not an enterprise'));
    if (member.status === 'completed') throw new Error(word('Enterprise has already wound up'));
    if (member.status !== 'winding_up') throw new Error(word('Enterprise is not winding up'));

    if (!canOperateTreasury(actorPubkey, enterprisePubkey) && !isAdminPubkey(actorPubkey)) {
        throw new Error(word('Only a keeper of this enterprise may cancel wind-up'));
    }

    db.prepare(`
        UPDATE members
        SET status = 'active', wind_up_initiated_at = NULL, wind_up_initiated_by = NULL
        WHERE public_key = ?
    `).run(enterprisePubkey);

    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    broadcast({ type: 'enterprise_wind_up_cancelled', enterprisePubkey, cancelledBy: actorPubkey });
    // Its listings are back on the board.
    ringListingDoorbell('post_updated');

    return {
        ok: true,
        status: 'active',
    };
}

/**
 * Step 2 of Enterprise Wind-up: Finalise after 7-day grace period and 0 open escrows.
 * Sweeps remaining balance to Commons inside conservingTransaction.
 * Releases all operators in treasury_operators and backing pledges.
 * Status -> 'completed'. Name stays reserved.
 */
export function finaliseWindUp(enterprisePubkey: string, actorPubkey: string): {
    ok: true;
    status: 'completed';
    finalisedAt: string;
    sweptAmount: number;
    alreadyCompleted?: boolean;
} {
    const member = db.prepare("SELECT is_treasury, status, wind_up_initiated_at, wind_up_finalised_at FROM members WHERE public_key = ?").get(enterprisePubkey) as any;
    if (!member || !member.is_treasury) throw new Error(word('Not an enterprise'));
    if (member.status === 'completed') {
        return {
            ok: true,
            status: 'completed',
            finalisedAt: member.wind_up_finalised_at || new Date().toISOString(),
            sweptAmount: 0,
            alreadyCompleted: true,
        };
    }
    if (member.status !== 'winding_up') {
        throw new Error(word('Enterprise must be in winding_up state to finalise'));
    }

    if (!isLeadOrSoleKeeperOrAdmin(enterprisePubkey, actorPubkey)) {
        throw new Error(word('Only the lead keeper may finalise wind-up'));
    }

    const initiatedAt = member.wind_up_initiated_at ? new Date(member.wind_up_initiated_at).getTime() : 0;
    const gracePeriodMs = 7 * 24 * 60 * 60 * 1000;
    if (Date.now() - initiatedAt < gracePeriodMs) {
        throw new Error(word('Cannot finalise wind-up before 7-day grace period has elapsed'));
    }

    const currentBal = getBalance(enterprisePubkey).balance_c;
    if (currentBal < 0) {
        throw new Error(word('Cannot wind up an enterprise in deficit — debt must be resolved or written off first'));
    }

    // Deliberately OUTSIDE conservingTransaction. This is an ordinary precondition — a keeper
    // finalising while trades are still open is a normal thing to do, not an exceptional one — and
    // conservingTransaction treats any throw as a possible conservation breach: it rolls back and
    // then runs a full reconcileLedgerFromDb() to resync memory to rows, halting the process if
    // that resync fails. Rebuilding the in-memory ledger every time someone clicks finalise too
    // early is a steep price for a 400. The atomicity it would buy is illusory anyway: the sweep
    // re-reads the balance inside the transaction, and the transaction holds the write lock, so no
    // escrow can open between this check and the sweep.
    const openEscrows = db.prepare(`
        SELECT COUNT(*) as c FROM marketplace_transactions
        WHERE (buyer_pubkey = ? OR seller_pubkey = ?) AND status IN ('requested', 'pending', 'disputed')
    `).get(enterprisePubkey, enterprisePubkey) as any;
    if ((openEscrows?.c ?? 0) > 0) {
        throw new Error(tr('Cannot finalise wind-up: {n} open transaction(s) pending settlement', { n: openEscrows.c }));
    }

    let sweptAmount = 0;
    let hadLocation = false;
    const now = new Date().toISOString();

    conservingTransaction(() => {
        const bal = ledger.getAccount(enterprisePubkey).balance_c;
        if (bal > 0) {
            const swept = moveToCommons(enterprisePubkey, bal, `Final wind-up sweep from ${enterprisePubkey.slice(0, 8)}`, { authSigner: actorPubkey });
            if (!swept) throw new Error(word('Failed to sweep remaining balance to Commons'));
            sweptAmount = bal;
        }

        const ops = db.prepare("SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = ?").all(enterprisePubkey) as any[];
        db.prepare("DELETE FROM treasury_operators WHERE treasury_pubkey = ?").run(enterprisePubkey);
        if (ops.length > 0) {
            engine.keepersChanged(db, enterprisePubkey);
            // Its keepers released: a wound-up project's maker cancels nothing (db.ts mayCancelProject).
            noteKeeperLeftProject(enterprisePubkey);
        }

        for (const op of ops) {
            const remaining = db.prepare("SELECT COUNT(*) as c FROM treasury_operators WHERE member_pubkey = ?").get(op.member_pubkey) as any;
            if (!remaining?.c) {
                db.prepare("UPDATE members SET can_operate = 0 WHERE public_key = ?").run(op.member_pubkey);
            }
        }

        db.prepare("UPDATE enterprise_pledges SET released_at = ? WHERE enterprise = ? AND released_at IS NULL").run(now, enterprisePubkey);
        clearEnterpriseFloorCache(enterprisePubkey);

        // A wound-up enterprise's map location goes with it (PR #839 Blocker A): a keeper may have pinned it
        // on their own house, and once it is completed nobody keeps it any more. The clear is signed by the
        // finalising actor, exactly as a keeper's own clear would be.
        //
        // Only when there WAS a location to clear (#839 review note): an enterprise that was never pinned kept
        // no location signer, and stamping one here recorded a location change that never happened.
        hadLocation = !!(db.prepare("SELECT 1 FROM members WHERE public_key = ? AND (lat IS NOT NULL OR lng IS NOT NULL)").get(enterprisePubkey));
        db.prepare(`
            UPDATE members
            SET status = 'completed', wind_up_finalised_at = ?,
                paused = 0, paused_at = NULL, paused_by = NULL, paused_floor_snapshot_c = NULL
            WHERE public_key = ?
        `).run(now, enterprisePubkey);
        if (hadLocation) {
            db.prepare(`
                UPDATE members
                SET lat = NULL, lng = NULL, location_auth_signer = ?, auth_signer = ?, location_updated_at = ?
                WHERE public_key = ?
            `).run(actorPubkey, actorPubkey, now, enterprisePubkey);
        }

        db.prepare(`
            UPDATE deferred_wage_claims
            SET status = 'cancelled'
            WHERE enterprise_pubkey = ? AND status = 'pending'
        `).run(enterprisePubkey);

        db.prepare(`
            UPDATE posts
            SET status = 'cancelled', active = 0
            WHERE author_pubkey = ? AND status IN ('active', 'pending')
        `).run(enterprisePubkey);
    });

    broadcast({ type: 'profile_updated', publicKey: enterprisePubkey });
    if (hadLocation) {
        broadcast({ type: 'enterprise_location_updated', enterprisePubkey, lat: null, lng: null, authSigner: actorPubkey, updatedAt: now });
    }
    broadcast({ type: 'enterprise_wound_up', enterprisePubkey, finalisedBy: actorPubkey, finalisedAt: now, sweptAmount });

    return {
        ok: true,
        status: 'completed',
        finalisedAt: now,
        sweptAmount,
    };
}

export interface EnterpriseLedgerEntry {
    id: string;
    timestamp: string;
    direction: 'income' | 'spend';
    amount_c: number;
    fee_c: number;
    netAmount: number;
    counterparty: string;
    counterpartyName: string;
    memo: string;
    runningBalance: number;
    /** Who signed, in words: a callsign or "a community admin"; never a key or 'owner:password'. */
    authSigner: string | null;
}

export interface EnterpriseLedgerSummary {
    totalIncome: number;
    totalSpend: number;
    netChange: number;
    startingBalance: number;
    endingBalance: number;
    transactionCount: number;
}

export interface EnterpriseLedgerResponse {
    enterprise: {
        publicKey: string;
        name: string;
        purpose: string | null;
        status: string;
        paused: boolean;
        balance_c: number;
    };
    period: {
        since: string | null;
        until: string | null;
    };
    summary: EnterpriseLedgerSummary;
    entries: EnterpriseLedgerEntry[];
}

/**
 * Read-only accountability ledger (docs/the-commons.md §2.2).
 * Accessible to any member of the node.
 * Resolves counterparties to display names.
 * Computes running totals directly from the transactions table. Excludes nothing.
 */
export function getEnterpriseLedger(
    enterprisePubkey: string,
    opts?: { since?: string; until?: string; limit?: number }
): EnterpriseLedgerResponse {
    const member = db.prepare("SELECT callsign, purpose, status, paused FROM members WHERE public_key = ? AND is_treasury = 1").get(enterprisePubkey) as any;
    if (!member) throw new Error(word('Not an enterprise'));

    const allTxns = db.prepare(`
        SELECT id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp, auth_signer
        FROM transactions
        WHERE from_pubkey = ? OR to_pubkey = ?
        ORDER BY timestamp ASC, rowid ASC
    `).all(enterprisePubkey, enterprisePubkey) as any[];

    const sinceTime = opts?.since ? new Date(opts.since).getTime() : null;
    const untilTime = opts?.until ? new Date(opts.until).getTime() : null;

    let running = 0;
    let startingBalance = 0;
    let periodIncome = 0;
    let periodSpend = 0;
    const filteredEntries: EnterpriseLedgerEntry[] = [];

    const nameCache = new Map<string, string>();
    const resolveName = (pk: string): string => {
        if (nameCache.has(pk)) return nameCache.get(pk)!;
        let resolved = pk;
        if (pk === 'COMMONS_POOL') resolved = 'Commons Pool';
        else if (pk === 'genesis') resolved = 'Genesis';
        else if (pk.startsWith('escrow_')) {
            const postId = pk.replace('escrow_', '');
            const post = db.prepare('SELECT title FROM posts WHERE id = ?').get(postId) as any;
            resolved = post?.title ? `Escrow: ${post.title}` : 'Escrow';
        } else if (pk.startsWith('bridge_')) {
            resolved = `Federation Bridge (${pk.replace('bridge_', '')})`;
        } else {
            const m = db.prepare('SELECT callsign FROM members WHERE public_key = ?').get(pk) as any;
            resolved = m?.callsign || (pk.length > 12 ? `${pk.slice(0, 8)}...` : pk);
        }
        nameCache.set(pk, resolved);
        return resolved;
    };

    let periodEndingBalance = 0;

    for (const tx of allTxns) {
        const txTime = new Date(tx.timestamp).getTime();
        const isIncoming = tx.to_pubkey === enterprisePubkey;
        const fee = Number(tx.fee_c) || 0;
        const gross = Number(tx.amount_c) || 0;
        const netAmount = isIncoming ? (gross - fee) : -gross;

        running = ((running + netAmount));

        const inPeriod = (!sinceTime || txTime >= sinceTime) && (!untilTime || txTime <= untilTime);

        if (sinceTime && txTime < sinceTime) {
            startingBalance = running;
        }

        if (inPeriod) {
            if (isIncoming) {
                periodIncome += gross;
            } else {
                periodSpend += gross;
            }
            periodEndingBalance = running;

            const counterparty = isIncoming ? tx.from_pubkey : tx.to_pubkey;
            filteredEntries.push({
                id: tx.id,
                timestamp: tx.timestamp,
                direction: isIncoming ? 'income' : 'spend',
                amount_c: gross,
                fee_c: fee,
                netAmount: netAmount,
                counterparty,
                counterpartyName: resolveName(counterparty),
                memo: tx.memo || '',
                runningBalance: running,
                // Who signed, in words. For an arbitrated deal the raw signer is the ruling admin's key or
                // 'owner:password'; anyone who can read this book reads the name only. The column keeps the signer.
                authSigner: tx.auth_signer ? adminActorName(tx.auth_signer) : null,
            });
        }
    }

    if (filteredEntries.length === 0) {
        periodEndingBalance = startingBalance;
    }

    const currentBal = getBalance(enterprisePubkey).balance_c;
    const entries = opts?.limit ? filteredEntries.slice(-opts.limit) : filteredEntries;

    return {
        enterprise: {
            publicKey: enterprisePubkey,
            name: member.callsign,
            purpose: member.purpose ?? null,
            status: member.status ?? 'active',
            paused: member.paused === 1,
            balance_c: currentBal,
        },
        period: {
            since: opts?.since ?? null,
            until: opts?.until ?? null,
        },
        summary: {
            totalIncome: periodIncome,
            totalSpend: periodSpend,
            netChange: ((periodEndingBalance - startingBalance)),
            startingBalance: startingBalance,
            endingBalance: periodEndingBalance,
            transactionCount: filteredEntries.length,
        },
        entries,
    };
}

export function closePoll(postId: string, authorPublicKey: string): MarketplacePost | null {
    return closePollEngine(broadcast, postId, authorPublicKey);
}

export { closeExpiredPolls };

export function votePoll(
    postId: string,
    voterPublicKey: string,
    optionId: string,
    signature?: string,
    otherWords?: unknown
): { success: boolean; post: MarketplacePost } {
    return votePollEngine(broadcast, postId, voterPublicKey, optionId, signature, otherWords);
}

export function rsvpEvent(
    postId: string,
    memberPublicKey: string,
    status: 'going' | 'interested' | null,
    signature?: string
): { success: boolean; post: MarketplacePost | null } {
    // The push dispatcher, so a host whose event lets people in hears that people are waiting (at most hourly).
    return rsvpEventEngine(broadcast, postId, memberPublicKey, status, signature, dispatchPushNotification);
}

/** The host lets a Going member in, or everyone waiting, or takes it back (DESIGN-global-member-privacy-fable.md §2.2). */
export function letInEvent(
    postId: string,
    actorPubkey: string,
    target: { memberPublicKey?: string; everyone?: boolean },
    letIn = true,
): { success: true; post: MarketplacePost; changed: number } {
    return letInEventEngine(postId, actorPubkey, target, letIn, dispatchPushNotification);
}

/** "Cancel this date" of a repeating event, or its undo (engine/event-series-roll.ts): the host only. */
export function skipEventDate(postId: string, actorPubkey: string, date: unknown, skipped: boolean): { post: MarketplacePost; skips: string[] } {
    return setSeriesDateSkipped(broadcast, dispatchPushNotification, postId, actorPubkey, date, skipped);
}
// ===================== MARKETPLACE TRANSACTIONS =====================

function getEscrowCb() {
    return {
        broadcast,
        transfer,
        ensureTransactionConversation,
        injectSystemMessage,
        dispatchPushNotification,
        getBalance,
        assertCanSpend,
        SystemMessageType,
        canOperateTreasury,
        conservingTransaction,
        processDeferredWageClaims,
        sweepEnterpriseCeiling,
    };
}

// Every step of a trade refuses on a standby before anything else (config/node-role.ts): those that move Beans would
// underneath (conservingTransaction), and the others would write a trade its main server never made. First, so the
// refusal says why, not that a copied listing belongs to another community.
export function requestPost(postId: string, requesterPublicKey: string, hours?: number): MarketplaceTransaction {
    assertLedgerWritable();
    return requestPostEngine(getEscrowCb(), postId, requesterPublicKey, hours);
}

export function approvePostRequest(transactionId: string, authorPublicKey: string, opts?: { authSigner?: string; standing?: StandingStart }): MarketplaceTransaction | null {
    assertLedgerWritable();
    return approvePostRequestEngine(getEscrowCb(), transactionId, authorPublicKey, opts);
}

export function rejectPostRequest(transactionId: string, authorPublicKey: string): MarketplaceTransaction | null {
    assertLedgerWritable();
    return rejectPostRequestEngine(getEscrowCb(), transactionId, authorPublicKey);
}

export function cancelPostRequest(transactionId: string, requesterPublicKey: string): MarketplaceTransaction | null {
    assertLedgerWritable();
    return cancelPostRequestEngine(getEscrowCb(), transactionId, requesterPublicKey);
}

export function acceptPost(postId: string, buyerPublicKey: string, hours?: number, opts?: { authSigner?: string; standing?: StandingStart; item?: ItemTakeUpIn }): MarketplaceTransaction {
    assertLedgerWritable();
    return acceptPostEngine(getEscrowCb(), postId, buyerPublicKey, hours, opts);
}

export function completePostTransaction(transactionId: string, confirmerPublicKey: string, finalHours?: number, opts?: { authSigner?: string }): MarketplaceTransaction & { alreadyCompleted?: boolean } | null {
    assertLedgerWritable();
    const res = completePostTransactionEngine(getEscrowCb(), transactionId, confirmerPublicKey, finalHours, opts);
    if (res) clearEnterpriseFloorCache();
    // A seller working off a debt: the release is a transfer(), whose after-commit hook sweeps the sale's Beans above 0 to
    // the Commons (sweepRepayment), as it does for a release or refund by an admin's dispute ruling.
    return res;
}

export function cancelPostTransaction(transactionId: string, cancellerPublicKey: string): MarketplaceTransaction | null {
    assertLedgerWritable();
    return cancelPostTransactionEngine(getEscrowCb(), transactionId, cancellerPublicKey);
}

// A standing deal's Stop and Extend (engine/standing-deals.ts): each writes the arrangement that bounds the node's payments,
// so each refuses on a standby first, as every step of a trade does.
export function stopStandingDeal(id: string, actor: string): Record<string, unknown> {
    assertLedgerWritable();
    return stopStandingDealEngine(getEscrowCb(), id, actor);
}

export function extendStandingDeal(id: string, actor: string, standing: StandingStart): Record<string, unknown> {
    assertLedgerWritable();
    return extendStandingDealEngine(getEscrowCb(), id, actor, standing);
}

/**
 * The node's own primitives for a short week's steps, which may pay a short period at once (engine/standing-deals.ts
 * payNowIfShort), as the after-commit hook's: a suite's wrap and pinned clock apply to them too (setStandingHookForTests).
 */
function standingStepHooks(): StandingHooks {
    const hooks: StandingHooks = { ...getEscrowCb(), clearEnterpriseFloorCache };
    return standingHookWrap ? standingHookWrap(hooks) : hooks;
}
const standingStepNow = (): number => (standingHookNow ? standingHookNow() : Date.now());

// A short week (engine/standing-deals.ts; DESIGN-getting-paid-fable §3): a period lowered or an ask to, its answer and its
// take-back. Each writes what a period costs, so each refuses on a standby first; a lowering or a yes in the grace pays.
export function lowerStandingPeriod(id: string, actor: string, body: StandingLowerBody): Record<string, unknown> {
    assertLedgerWritable();
    return lowerStandingPeriodEngine(standingStepHooks(), id, actor, body, standingStepNow());
}

export function answerStandingAsk(id: string, changeId: string, actor: string, yes: unknown): Record<string, unknown> {
    assertLedgerWritable();
    return answerStandingAskEngine(standingStepHooks(), id, changeId, actor, yes, standingStepNow());
}

export function withdrawStandingAsk(id: string, changeId: string, actor: string): Record<string, unknown> {
    assertLedgerWritable();
    return withdrawStandingAskEngine(standingStepHooks(), id, changeId, actor);
}

// Bills (engine/bills.ts; DESIGN-getting-paid-fable §4): a request to pay, never a payment, each step with this node's escrow
// callbacks. Paying one is a transfer(); sending, declining and withdrawing write the bill alone.
export function sendBill(signer: string, body: BillSend): BillView {
    return sendBillEngine(getEscrowCb(), signer, body);
}
export function payBill(payer: string, billId: string, requestId?: unknown): PaidBill {
    return payBillEngine(getEscrowCb(), payer, billId, requestId);
}
export function declineBill(payer: string, billId: string): BillView {
    return declineBillEngine(payer, billId);
}
export function withdrawBill(signer: string, billId: string): BillView {
    return withdrawBillEngine(getEscrowCb(), signer, billId);
}
export function listBills(signer: string, enterprise?: unknown): { toPay: BillView[]; sent: BillView[] } {
    return listBillsEngine(getEscrowCb(), signer, enterprise);
}
/** A report filed on a bill: it is declined, names the report, and three reporters within 7 days hold its sender's bills. */
export function noteBillReported(bill: BillRow, reportId: string): void {
    billReportedEngine(getEscrowCb(), bill, reportId);
}

export type { EscrowDisputeAction };

export function resolveEscrowDispute(
    transactionId: string,
    action: EscrowDisputeAction,
    adminSigner: string,
    opts?: { reason?: string }
): MarketplaceTransaction {
    assertLedgerWritable();
    const res = resolveEscrowDisputeEngine(getEscrowCb(), transactionId, action, adminSigner, opts);
    clearEnterpriseFloorCache();
    return res;
}

export interface EscrowDisputeContext {
    id: string;
    postId: string;
    amount_c: number;
    hours?: number;
    status: string;
    createdAt: string;
    daysInEscrow: number;
    daysStuck: number;
    isStalled: boolean;
    buyerPubkey: string;
    sellerPubkey: string;
    buyerCallsign?: string;
    sellerCallsign?: string;
    resolution?: EscrowDisputeAction | null;
    resolvedAt?: number | null;
    resolvedBy?: string | null;
    disputeResolution?: EscrowDisputeAction | null;
    disputeResolvedAt?: string | null;
    disputeResolvedBy?: string | null;
    post: {
        id: string;
        title: string;
        description: string;
        type: string;
        category: string;
        priceType: string;
        price_c: number;
        authorPubkey: string;
        photos: string[];
    } | null;
    parties: {
        buyer: {
            pubkey: string;
            callsign: string;
            avatarUrl?: string | null;
        };
        seller: {
            pubkey: string;
            callsign: string;
            avatarUrl?: string | null;
        };
    };
    chat?: {
        conversationId: string | null;
        messages: Message[];
    };
    chatContext: {
        id: string;
        senderPubkey: string;
        recipientPubkey?: string;
        senderCallsign?: string;
        content: string;
        createdAt: number;
        type?: string;
    }[];
}

function mapDisputeRow(r: any): EscrowDisputeContext {
    const createdTime = new Date(r.created_at).getTime();
    const now = Date.now();
    const daysInEscrow = Math.max(0, (now - createdTime) / (86400 * 1000));
    const isStalled = daysInEscrow >= 7;

    const photos = (db.prepare('SELECT order_num, updated_at FROM post_photos WHERE post_id = ? ORDER BY order_num ASC').all(r.post_id) as any[])
        .map(p => engine.postPhotoUrl(r.post_id, p.order_num, p.updated_at, r.post_audience_scope));

    // Chat context between buyer and seller: their one-to-one chat only, the one the trade's system messages go to
    // (injectSystemMessage), never a group or event chat the two of them happen to share.
    const convRow = db.prepare(`
        SELECT c.id FROM conversations c
        JOIN conversation_participants cp1 ON c.id = cp1.conversation_id AND cp1.public_key = ?
        JOIN conversation_participants cp2 ON c.id = cp2.conversation_id AND cp2.public_key = ?
        WHERE c.type = 'dm' AND c.post_id IS NULL
          AND (SELECT COUNT(*) FROM conversation_participants cp WHERE cp.conversation_id = c.id) = 2
        LIMIT 1
    `).get(r.buyer_pubkey, r.seller_pubkey) as any;

    let chat: { conversationId: string | null; messages: Message[] } | undefined = undefined;
    if (convRow?.id) {
        // The two members' own messages as they are; of the node's plaintext notices in that chat (escrow placed,
        // released, cancelled, a ruling: amounts and both keys), only this trade's, by the transactionId each notice
        // carries. A repeatable listing the pair traded before shares this post id, so the post id is not enough; a
        // notice without a transactionId is left out.
        const msgs = getConversationMessages(convRow.id, 50, 0).filter(m => {
            if (m.type !== 'system' && m.authorPubkey !== 'SYSTEM') return true;
            try {
                return JSON.parse(m.metadata || '{}')?.transactionId === r.id;
            } catch {
                return false;
            }
        });
        chat = {
            conversationId: convRow.id,
            messages: msgs
        };
    }

    const chatContext = (chat?.messages || []).map(m => ({
        id: m.id,
        senderPubkey: m.authorPubkey,
        recipientPubkey: m.authorPubkey === r.buyer_pubkey ? r.seller_pubkey : r.buyer_pubkey,
        senderCallsign: m.authorPubkey === r.buyer_pubkey ? (r.buyer_callsign || 'Buyer') : (m.authorPubkey === r.seller_pubkey ? (r.seller_callsign || 'Seller') : 'System'),
        content: m.ciphertext,
        createdAt: new Date(m.timestamp).getTime(),
        type: m.type
    }));

    return {
        id: r.id,
        postId: r.post_id,
        amount_c: r.amount_c,
        hours: r.hours ?? undefined,
        status: r.status,
        createdAt: r.created_at,
        daysInEscrow,
        daysStuck: Math.floor(daysInEscrow),
        isStalled,
        buyerPubkey: r.buyer_pubkey,
        sellerPubkey: r.seller_pubkey,
        buyerCallsign: r.buyer_callsign || 'Anonymous',
        sellerCallsign: r.seller_callsign || 'Anonymous',
        resolution: r.dispute_resolution || null,
        resolvedAt: r.dispute_resolved_at ? new Date(r.dispute_resolved_at).getTime() : null,
        resolvedBy: r.dispute_resolved_by ? adminActorName(r.dispute_resolved_by) : null,
        disputeResolution: r.dispute_resolution || null,
        disputeResolvedAt: r.dispute_resolved_at || null,
        disputeResolvedBy: r.dispute_resolved_by ? adminActorName(r.dispute_resolved_by) : null,
        post: (r.post_title || r.post_id) ? {
            id: r.post_id,
            title: r.post_title || 'Untitled Post',
            description: r.post_description || '',
            type: r.post_type || 'offer',
            category: r.post_category || 'general',
            priceType: r.post_price_type || 'fixed',
            price_c: r.post_price_c ?? r.amount_c,
            authorPubkey: r.post_author_pubkey || r.seller_pubkey,
            photos
        } : null,
        parties: {
            buyer: {
                pubkey: r.buyer_pubkey,
                callsign: r.buyer_callsign || 'Anonymous',
                // Each party's photo as its URL, never the photo (#1478): a page of disputes reads none.
                avatarUrl: avatarUrlOf(r.buyer_pubkey, r.buyer_avatar_ref)
            },
            seller: {
                pubkey: r.seller_pubkey,
                callsign: r.seller_callsign || 'Anonymous',
                avatarUrl: avatarUrlOf(r.seller_pubkey, r.seller_avatar_ref)
            }
        },
        chat,
        chatContext
    };
}

export function getEscrowDisputes(minDays = 7, limit = 50, offset = 0, status: 'all' | 'pending' | 'resolved' = 'all'): EscrowDisputeContext[] {
    let query = `
        SELECT mt.*,
               p.title AS post_title,
               p.description AS post_description,
               p.type AS post_type,
               p.category AS post_category,
               p.price_type AS post_price_type,
               p.price_c AS post_price_c,
               p.author_pubkey AS post_author_pubkey,
               p.audience_scope AS post_audience_scope,
               buyer.callsign AS buyer_callsign,
               buyer.avatar_ref AS buyer_avatar_ref,
               seller.callsign AS seller_callsign,
               seller.avatar_ref AS seller_avatar_ref
        FROM marketplace_transactions mt
        LEFT JOIN posts p ON mt.post_id = p.id
        LEFT JOIN members buyer ON mt.buyer_pubkey = buyer.public_key
        LEFT JOIN members seller ON mt.seller_pubkey = seller.public_key
        WHERE ((? = 'all' AND (mt.status = 'pending' OR mt.dispute_resolution IS NOT NULL))
           OR (? = 'resolved' AND mt.dispute_resolution IS NOT NULL)
           OR (? = 'pending' AND mt.status = 'pending'))
    `;
    const params: any[] = [status, status, status];
    if (minDays > 0) {
        query += ` AND (julianday('now') - julianday(mt.created_at)) >= ?`;
        params.push(minDays);
    }
    query += ` ORDER BY mt.created_at ASC LIMIT ? OFFSET ?`;
    params.push(Math.max(1, Math.min(200, limit)), Math.max(0, offset));

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(mapDisputeRow);
}

/** How many disputes each Escrow Disputes tab holds; same filters as getEscrowDisputes. */
export function countEscrowDisputes(minDays = 7): { pending: number; resolved: number; all: number } {
    const row = db.prepare(`
        SELECT COALESCE(SUM(mt.status = 'pending'), 0) AS pending,
               COALESCE(SUM(mt.dispute_resolution IS NOT NULL), 0) AS resolved,
               COALESCE(SUM(mt.status = 'pending' OR mt.dispute_resolution IS NOT NULL), 0) AS all_count
        FROM marketplace_transactions mt
        WHERE (? <= 0 OR (julianday('now') - julianday(mt.created_at)) >= ?)
    `).get(minDays, minDays) as any;
    return { pending: row.pending, resolved: row.resolved, all: row.all_count };
}

/** One trade on the Escrow Disputes list, by id: exactly the trades the list can show (one not finished yet, or one an
 *  admin settled), so a finished or cancelled trade nobody disputed stays out of an admin's view (null → 404). */
export function getEscrowDispute(transactionId: string): EscrowDisputeContext | null {
    const row = db.prepare(`
        SELECT mt.*,
               p.title AS post_title,
               p.description AS post_description,
               p.type AS post_type,
               p.category AS post_category,
               p.price_type AS post_price_type,
               p.price_c AS post_price_c,
               p.author_pubkey AS post_author_pubkey,
               p.audience_scope AS post_audience_scope,
               buyer.callsign AS buyer_callsign,
               buyer.avatar_ref AS buyer_avatar_ref,
               seller.callsign AS seller_callsign,
               seller.avatar_ref AS seller_avatar_ref
        FROM marketplace_transactions mt
        LEFT JOIN posts p ON mt.post_id = p.id
        LEFT JOIN members buyer ON mt.buyer_pubkey = buyer.public_key
        LEFT JOIN members seller ON mt.seller_pubkey = seller.public_key
        WHERE mt.id = ? AND (mt.status = 'pending' OR mt.dispute_resolution IS NOT NULL)
    `).get(transactionId) as any;

    if (!row) return null;
    return mapDisputeRow(row);
}

export function pausePost(postId: string, authorPublicKey: string, actorPubkey?: string): boolean {
    const keeps = actorPubkey ? (enterprise: string) => isTreasuryKey(enterprise) && canOperateTreasury(actorPubkey, enterprise) : undefined;
    return pausePostEngine(broadcast, postId, authorPublicKey, actorPubkey, keeps);
}

export function resumePost(postId: string, authorPublicKey: string, actorPubkey?: string): boolean {
    const keeps = actorPubkey ? (enterprise: string) => isTreasuryKey(enterprise) && canOperateTreasury(actorPubkey, enterprise) : undefined;
    return resumePostEngine(broadcast, postId, authorPublicKey, actorPubkey, keeps);
}

export function getMarketplaceTransaction(transactionId: string): MarketplaceTransaction | null {
    return getMarketplaceTransactionEngine(db, transactionId);
}

export function getMarketplaceTransactions(publicKey: string, filter?: { status?: string }, limit = 50, offset = 0): MarketplaceTransaction[] {
    return getMarketplaceTransactionsEngine(db, publicKey, filter, limit, offset, offListingPhotoShownTo(publicKey));
}

// ===================== COMMUNITY INFO =====================

type CommunityInfo = { memberCount: number; postCount: number; transactionCount: number; commonsBalance_c: number; currency: { type: string, value: string }; profile: NodeProfile; features: NodeFeatures & { door: Door; contacts: boolean } };

interface CommunityCounts { memberCount: number; postCount: number; transactionCount: number }

/**
 * The one member count, for every figure a member or a stranger reads as "N members": the people the directory lists (GET
 * /api/members: routes/community.ts directoryPeople), so Home's "N members", the web's community status panel and its
 * Diagnostics (GET /api/community/health `tree.totalMembers`), the phone's People list and its Database Health read one
 * number (sweep A8: 89 against 78). Never the system account, a treasury (an enterprise's or the BeanPool one every node
 * seeds), an escrow or a project wallet; a retired empty duplicate is no member either (engine/retire-duplicate.ts).
 */
export const PEOPLE_COUNT_SQL = `SELECT COUNT(*) as c FROM members WHERE status != 'pruned' AND ${personAccountSql()}
    AND NOT (status = 'disabled' AND public_key IN (SELECT member_pubkey FROM retired_accounts))`;

/** The people this node counts as its members, counted afresh (PEOPLE_COUNT_SQL). */
export function countPeople(): number {
    return (db.prepare(PEOPLE_COUNT_SQL).get() as { c: number }).c;
}

function countCommunity(): CommunityCounts {
    return {
        memberCount: countPeople(),
        postCount: getActivePostCount(),
        transactionCount: (db.prepare("SELECT COUNT(*) as c FROM transactions").get() as any).c,
    };
}

/**
 * How long the node-wide counts a public read or a /ws greeting carries may be reused. Three full-table counts ran on
 * every GET /api/community/info (throttle-exempt as a peer protocol read) and every socket's connect, on the one event
 * loop (DoS review F4); now at most once in this long, or sooner once a member or a listing changes (the ETag version
 * counters, engine/versions.ts). A card's count a few seconds behind a trade is nothing anyone can see.
 */
export const COMMUNITY_COUNTS_TTL_MS = 30_000;
let countsCache: (CommunityCounts & { at: number; members: number; posts: number }) | null = null;

/** The node-wide counts, from COMMUNITY_COUNTS_TTL_MS's cache. Never for a decision: getCommunityInfo counts afresh. */
export function communityCountsCached(now = Date.now()): CommunityCounts {
    const members = membersVersionNow();
    const posts = postsVersionNow();
    if (countsCache && now >= countsCache.at && now - countsCache.at < COMMUNITY_COUNTS_TTL_MS
        && countsCache.members === members && countsCache.posts === posts) return countsCache;
    countsCache = { ...countCommunity(), at: now, members, posts };
    return countsCache;
}

/** Tests only: forget the cached counts and public health. */
export function resetCommunityReadCaches(): void {
    countsCache = null;
    publicHealthCache = null;
}

function communityInfoWith(counts: CommunityCounts, publicKey?: string): CommunityInfo {
    const txCount = publicKey
        ? (db.prepare("SELECT COUNT(*) as c FROM transactions WHERE from_pubkey = ? OR to_pubkey = ?").get(publicKey, publicKey) as any).c
        : counts.transactionCount;
    const config = getLocalConfig();
    const { memberCount, postCount } = counts;
    // profile + features are additive: the apps read them to know what this node does; older apps ignore them.
    return {
        memberCount, postCount, transactionCount: txCount, commonsBalance_c: COMMONS_BALANCE,
        currency: { type: config.currencyType || 'image', value: config.currencyValue || 'bean' },
        // `contacts` (config/contact-copies.ts): whether members' locked contact lists are kept here. `door` (config/door.ts)
        // last, so older apps ignore it: who may invite here.
        profile: getNodeProfile(), features: { ...getNodeFeatures(), contacts: keepsContactCopies(), door: getDoor() },
    };
}

/**
 * Whether the members table holds any row the seed-invite route counts as a member: every row but a pruned one or a
 * retired duplicate, the system account and treasuries included, as memberCount counted before it counted people only
 * (sweep A8). The route's choice between a tiered invite and seeding a genesis account stays exactly as it was.
 */
export function hasMemberRows(): boolean {
    return !!db.prepare(`SELECT 1 FROM members WHERE status != 'pruned'
        AND NOT (status = 'disabled' AND public_key IN (SELECT member_pubkey FROM retired_accounts)) LIMIT 1`).get();
}

/** The community's counts, profile and features, counted afresh. */
export function getCommunityInfo(publicKey?: string): CommunityInfo {
    return communityInfoWith(countCommunity(), publicKey);
}

/**
 * The same for the public read (GET /api/community/info): the node-wide counts from communityCountsCached; the verified
 * signer's own transaction count, the one per-caller figure, is counted for them (an index lookup, not a scan).
 */
export function getPublicCommunityInfo(publicKey?: string): CommunityInfo {
    return communityInfoWith(communityCountsCached(), publicKey);
}

/**
 * What a reader who is not a member here is told of the community's size, activity and running (security inventory
 * 17 Nov 2026, risk 10): its exact member, listing and trade counts only with the owners' "Share Member Count" on
 * (`publishMembers`), and its activity over 7 and 30 days and the host watchdog's report only with "Share Node Health &
 * Version" on (`publishHealth`). A reader who reads as a member (readsAsMember: a verified signer, not suspended, not a
 * visitor's row) is told all of it, whatever the switches say. Every public answer that carries one of them asks this:
 * GET /api/community/info, /api/community/health, /api/node/info and the /ws greeting.
 */
export function publicFiguresShownTo(reader: string | null | undefined): { counts: boolean; health: boolean } {
    if (readsAsMember(reader)) return { counts: true, health: true };
    const config = getNodeConfig();
    return { counts: config.publishMembers !== false, health: config.publishHealth !== false };
}

/** The node-wide counts a CommunityInfo carries, left out where `shown.counts` is false (publicFiguresShownTo). */
export function communityInfoShown<T extends Partial<CommunityCounts>>(info: T, shown: { counts: boolean }): T {
    if (shown.counts) return info;
    const out = { ...info };
    delete out.memberCount;
    delete out.postCount;
    delete out.transactionCount;
    return out;
}

/**
 * O(1) count of live, listable posts — the same set getPosts({}) returns (active AND
 * status in active/pending), so it EXCLUDES paused posts. Intentionally narrower than
 * getCommunityInfo().postCount (which counts all active=1, paused included).
 */
export function getActivePostCount(): number {
    return getActivePostCountEngine(db);
}

// ===================== MESSAGING =====================

function getMessagingCb() {
    return {
        broadcast,
        dispatchPushNotification,
        rehearsePushNotification: (t: string[], a: string, ti: string, b: string, d: Record<string, any>, c: PushCategory, k: PushNoticeKind) =>
            dispatchPushNotification(t, a, ti, b, d, c, k, true),
        registerVisitor
    };
}

export function createConversation(type: 'dm', participants: string[], createdBy: string, name?: string, beforeWrite?: () => void, opts: { asNode?: boolean } = {}): Conversation | null {
    return createConversationEngine(getMessagingCb(), type, participants, createdBy, name, beforeWrite, opts);
}

export function sendMessage(conversationId: string, authorPubkey: string, ciphertext: string, nonce: string, type: 'text' | 'image' | 'voice' = 'text', attachment?: { data: string; nonce: string; mime?: string }, metadata?: string, clientId?: string, beforeStore?: (stored: { ciphertext: string; metadata?: string }) => void): Message | null {
    return sendMessageEngine(getMessagingCb(), conversationId, authorPubkey, ciphertext, nonce, type, attachment, metadata, clientId, { beforeStore });
}

export function toggleMessageReaction(messageId: string, authorPubkey: string, emoji: string): any {
    return toggleMessageReactionEngine(getMessagingCb(), messageId, authorPubkey, emoji);
}

export function editMessage(messageId: string, authorPubkey: string, ciphertext: string, nonce: string, beforeStore?: () => void, metadata?: unknown): Message {
    return editMessageEngine(getMessagingCb(), messageId, authorPubkey, ciphertext, nonce, beforeStore, metadata);
}

export function deleteOwnMessage(messageId: string, authorPubkey: string): Message {
    return deleteOwnMessageEngine(getMessagingCb(), messageId, authorPubkey);
}

export { MESSAGE_EDIT_WINDOW_MS };

export function injectSystemMessage(postId: string, type: SystemMessageTypeVal | string, meta: TypedMessagePayload, buyerPubkey?: string, sellerPubkey?: string): void {
    return injectSystemMessageEngine(getMessagingCb(), postId, type, meta, buyerPubkey, sellerPubkey);
}

export function getConversationsByMember(pubkey: string): Conversation[] {
    return getConversationsByMemberEngine(db, pubkey, offListingPhotoShownTo(pubkey));
}

export function getConversationMessages(conversationId: string, limit = 50, offset = 0): Message[] {
    return getConversationMessagesEngine(db, conversationId, limit, offset);
}

export function getConversation(id: string): Conversation | undefined {
    return getConversationEngine(db, id);
}

export function markConversationRead(pubkey: string, conversationId: string): void {
    markConversationReadEngine(pubkey, conversationId);
    // Opening a chat takes its notices off the bell, on every app the member has open.
    markBellNoticesSeenWhere(pubkey, 'conversationId', [conversationId]);
}

/**
 * One of the bell's socket events (@beanpool/core notice-bell.ts BELL_EVENTS) to the member's own sockets, found by the
 * socket index's key (an announcement to every member is one lookup each, never every socket per member), and only those
 * whose app said it reads them (`bell=1` on its connect, https-server.ts `_bell`): an app from before them takes any event
 * it doesn't know for a doorbell, and an old phone runs a full sync for each. Never a visitor's socket. Never throws.
 */
function tellBell(pubkey: string, event: { type: string } & Record<string, unknown>): void {
    try {
        const msg = JSON.stringify(event);
        for (const ws of wsClients.reachable([pubkey], null, 0)) {
            if (!ws._bell || ws._visitor || ws._memberPubkey !== pubkey) continue;
            try { ws.send(msg); } catch { wsClients.delete(ws); }
        }
    } catch { /* the app's next read catches up */ }
}

/**
 * The forum's doorbells (engine/forum-notices.ts, slice F5; design §9): to these members' sockets, or with `to` null to every
 * member's, and only those whose app said it reads them (`forum=1` on its connect, https-server.ts `_forum`): an app from
 * before them takes any event it doesn't know for a doorbell, and an old phone runs a full sync for each. Never a visitor's
 * socket, nor one that doesn't read as a member's (a paused member reads no forum). The event names a topic at most, never
 * words. Never throws.
 */
function tellForumSockets(to: readonly string[] | null, event: { type: string } & Record<string, unknown>): void {
    try {
        const msg = JSON.stringify(event);
        const keys = to ? new Set(to) : null;
        for (const ws of keys ? wsClients.reachable([...keys], null, 0) : wsClients) {
            if (!ws._forum || ws._visitor || !ws._memberFeed || !ws._memberPubkey || (keys && !keys.has(ws._memberPubkey))) continue;
            try { ws.send(msg); } catch { wsClients.delete(ws); }
        }
    } catch { /* the app's next read catches up */ }
}

/** The bell rows opening a forum topic takes off (POST /api/forum/topics/:id/read): the forum's own kinds that name a topic. */
const FORUM_TOPIC_READ_KINDS: readonly PushNoticeKind[] = ['forum.reply', 'forum.mention', 'forum.first-look-answer'];

/**
 * What the forum's notices go out by (engine/forum-notices.ts): the dispatcher, the bell's own event for a row a reply folded
 * into (its id again: the apps read their list anew), a bell mark when a member opens a topic, and the forum's doorbells.
 */
const forumNoticeCallbacks = {
    deliverPushNotices: (...args: Parameters<typeof deliverPushNotices>) => deliverPushNotices(...args),
    bellRowChanged: (pubkey: string, id: string, kind: PushNoticeKind) => tellBell(pubkey, { type: 'push_notice', id, kind }),
    // Only the forum's own rows for the topic (a reply's fold, a mention, a first look's answer), never a moderation notice
    // that names it; and through afterBellMark, so a first look's answer (a kept notice) is marked with its kept copy and the
    // web app never shows that alert again after the topic was opened.
    bellSeenWhere: (pubkey: string, topicId: string) =>
        afterBellMark(pubkey, markPushNoticesSeenWhere(pubkey, 'topicId', [topicId], undefined, FORUM_TOPIC_READ_KINDS)),
    tellForum: tellForumSockets,
};
export function forumNoticeCb(): typeof forumNoticeCallbacks {
    return forumNoticeCallbacks;
}

/** The bell's marks told to the member's own sockets, so every open app's count follows. */
function toldBellSeen(pubkey: string, ids: string[]): string[] {
    if (ids.length > 0) tellBell(pubkey, { type: 'push_notices_seen', ids });
    return ids;
}

/**
 * A member takes these of their own notices off the bell (a tap on the row or on its ✕: POST /api/notices/push/seen; a tap on
 * its phone notification: GET /api/notices/push/:id). A kept notice's row marks its alert's kept copy too (engine/kept-notices.ts
 * keptNoticeDetails), so the web app never shows that alert after.
 */
export function markBellNoticesSeen(pubkey: string, ids: readonly string[]): string[] {
    return afterBellMark(pubkey, markPushNoticesSeen(pubkey, ids));
}

/**
 * Rows another member's act took off this member's bell (a voucher's Ask for more answered by a budget change:
 * engine/vouchers.ts clearAskNotices marks them in its transaction): their open apps hear which, as for their own mark.
 */
export function tellBellSeen(pubkey: string, ids: readonly string[]): void {
    toldBellSeen(pubkey, [...ids]);
}

/** Rows just marked: each kept alert's copy is marked with its row, and the member's sockets hear which. */
function afterBellMark(pubkey: string, marked: string[]): string[] {
    const kept = keptNoticeIdsOf(pubkey, marked);
    if (kept.length > 0) markKeptNoticesSeen(pubkey, kept);
    return toldBellSeen(pubkey, marked);
}

/**
 * "Clear all" (POST /api/notices/push/seen { all: true }): every notice of the member's own off the bell at once, and each
 * kept alert's copy with it, as a tap on a row does. Their sockets hear which, so every open app's count follows.
 */
export function markAllBellNoticesSeen(pubkey: string): string[] {
    return afterBellMark(pubkey, markAllPushNoticesSeen(pubkey));
}

/** The member opened the thing these notices are about (a chat; a kept alert acknowledged): off the bell. A forum topic
 *  opened goes by forumNoticeCallbacks.bellSeenWhere, which marks the forum's own kinds only. */
export function markBellNoticesSeenWhere(pubkey: string, field: 'conversationId' | 'noticeId', values: readonly string[]): string[] {
    return toldBellSeen(pubkey, markPushNoticesSeenWhere(pubkey, field, values));
}

export function getUnreadCounts(pubkey: string): Record<string, number> {
    return getUnreadCountsEngine(db, pubkey);
}

/**
 * A member's unread counts over the chats their conversation list shows (engine/event-thread.ts chatListedFor): an event's
 * chat is left out while the event is hidden from them by reports (G3), while nobody has posted in it, and when they are
 * not one of its readers (Marty, 16 Nov 2026). GET /api/messages/conversations and the badge every push carries both read
 * this, so the number on the app icon is always one the member can open and clear.
 */
export function getListedUnreadCounts(pubkey: string): Record<string, number> {
    return Object.fromEntries(listedUnreadChats(pubkey).map(c => [c.id, c.unread]));
}

/** {@link getListedUnreadCounts}, each chat with its type. */
function listedUnreadChats(pubkey: string): { id: string; type: string; unread: number }[] {
    const typeOf = db.prepare('SELECT type FROM conversations WHERE id = ?');
    // A message request for them they haven't accepted is listed apart, with its own count (engine/dm-requests.ts).
    const held = heldFromUnread(pubkey);
    const chats: { id: string; type: string; unread: number }[] = [];
    for (const [id, unread] of Object.entries(getUnreadCounts(pubkey))) {
        if (held.has(id)) continue;
        const type = (typeOf.get(id) as { type: string } | undefined)?.type ?? '';
        if (chatListedFor({ id, type }, pubkey)) chats.push({ id, type, unread });
    }
    return chats;
}

/** The unread lines in the chats a member's list shows: the push's badge, and `unread` in GET /api/me/unread. */
export function getListedUnreadTotal(pubkey: string): number {
    return listedUnreadChats(pubkey).reduce((sum, chat) => sum + chat.unread, 0);
}

/**
 * What waits for a member here, in counts alone (GET /api/me/unread, @beanpool/core UnreadAnswer): the two numbers their
 * conversation list gives as `totalUnread` and `requests.count`, without building that list, and how many of those lines
 * a push told them of: none with Direct Messages off, whichever kind of chat (dispatchPushNotification reads `notify_chat`
 * for them all), and otherwise as engine/chat-mutes.ts `linesPushedAbout` says. A mention is a chat push too, so it stops
 * there as well. `asOf` is taken first, so no line it claims to cover came after the count.
 */
export function getUnreadAnswer(pubkey: string): UnreadAnswer {
    const now = Date.now();
    const chats = listedUnreadChats(pubkey);
    return {
        unread: chats.reduce((sum, chat) => sum + chat.unread, 0),
        alerts: getMemberPreference(pubkey, 'notify_chat') === 'false' ? 0 : linesPushedAbout(pubkey, chats, now),
        requests: countRequestsWaitingFor(pubkey, now),
        // The number of the member's locked contacts list kept here, or null (engine/contact-copies.ts): a phone's rounds
        // learn from it whether this community's copy is behind or ahead, with no extra request (contacts design §4.4).
        contacts: contactCopySeqOf(pubkey),
        asOf: new Date(now).toISOString(),
    };
}

export function ensureTransactionConversation(postId: string, buyerPubkey: string, sellerPubkey: string): string {
    return ensureTransactionConversationEngine(getMessagingCb(), postId, buyerPubkey, sellerPubkey);
}

export function migrateConsolidateConversations(): void {
    return migrateConsolidateConversationsEngine(getMessagingCb());
}

export function repairConsolidatedMessagesMetadata(): void {
    return repairConsolidatedMessagesMetadataEngine();
}

export function ensureEnterpriseThread(enterprisePubkey: string): Conversation {
    return ensureEnterpriseThreadEngine(enterprisePubkey);
}

export function getEnterpriseThreadMessages(enterprisePubkey: string, limit = 50, offset = 0): EnterpriseThreadMessage[] {
    return getEnterpriseThreadMessagesEngine(enterprisePubkey, limit, offset);
}

export function postEnterpriseThreadMessage(enterprisePubkey: string, authorPubkey: string, text: string, clientId?: string): EnterpriseThreadMessage {
    return postEnterpriseThreadMessageEngine(getMessagingCb(), enterprisePubkey, authorPubkey, text, clientId);
}

export function removeEnterpriseThreadMessage(enterprisePubkey: string, messageId: string, actorPubkey: string): EnterpriseThreadMessage {
    return removeEnterpriseThreadMessageEngine(getMessagingCb(), enterprisePubkey, messageId, actorPubkey);
}

export function isKeeperOfEnterprise(actorPubkey: string, enterprisePubkey: string): boolean {
    return isKeeperOfEnterpriseEngine(actorPubkey, enterprisePubkey);
}

export type { EnterpriseThreadMessage };

// ===================== EVENT CHAT (docs/events-on-the-map.md §2.2) =====================

export function getEventThread(postId: string, viewerPubkey: string | undefined, limit = 50, offset = 0): EventThreadView {
    return getEventThreadEngine(postId, viewerPubkey, limit, offset);
}

export function postEventThreadMessage(postId: string, authorPubkey: string, text: string, clientId?: string): EventThreadMessage {
    return postEventThreadMessageEngine(getMessagingCb(), postId, authorPubkey, text, clientId);
}

export function removeEventThreadMessage(postId: string, messageId: string, actorPubkey: string): EventThreadMessage {
    return removeEventThreadMessageEngine(getMessagingCb(), postId, messageId, actorPubkey);
}

export type { EventThreadMessage, EventThreadView };

// ===================== STATE SYNC =====================

export type {
    PostPhoto,
    Project,
    SyncAccount,
    SyncFriend,
    SyncConversationParticipant,
    SyncConversation,
    SyncAbuseReport,
    SyncRecoveryRequest,
    SyncRecoveryApproval,
    SyncMarketplaceTransaction,
    SyncPollVote,
    SyncPayload,
    ImportResult,
    NodeRole
};

export { getNodeRole, setNodeRole, getSyncCursor, setSyncCursor, recordSyncAttempt, getCurrentImportOrigin, writeSyncAuditLog };
export type { SyncAuditEntry };

export function getStateHash(): string {
    return getStateHashEngine(db);
}

function getSyncCb() {
    return {
        getPrivateKey,
        publicKeyToProtobuf,
        publicKeyFromProtobuf,
        // After a replicated copy commits: accounts and the pot from the rows, or halt (resyncMemoryToRows).
        resyncLedgerToRows: () => resyncMemoryToRows(null, 'a replicated copy that landed'),
        broadcast
    };
}

export function exportSyncState(nodeId: string, since?: string | null): Promise<SyncPayload> {
    return exportSyncStateWrapper(getSyncCb(), nodeId, since, COMMONS_BALANCE);
}

/**
 * Before a whole copy (routes/backup.ts): the plain tables' rows past their age rule go, with no tombstone
 * (engine/plain-tables.ts pruneAgedOut), so the copy names none a standby's own age rule would take. On a main server
 * only: a standby's are its main server's. Returns how many rows went.
 */
export function pruneAgedOutRows(): number {
    if (standbyWritesNothing()) return 0;
    const pruned = pruneAgedOut();
    if (pruned.activity_feed) bumpActivityVersion();
    return Object.values(pruned).reduce((n, k) => n + k, 0);
}

export function signSyncPayload(payload: SyncPayload): Promise<SyncPayload> {
    return signSyncPayloadEngine(getSyncCb(), payload);
}

/** This server's signature over a payload's text, as signSyncPayload makes it (engine/sync.ts signSyncBody). */
export function signSyncBody(body: string): Promise<{ signature: string; publicKey: string } | null> {
    return signSyncBodyEngine(getSyncCb(), body);
}

/**
 * `full`: the payload is a whole copy of the main server, not a delta. Only a whole copy shows which recovery copies,
 * which keepers' pledges and which rows of the plain tables the main server no longer holds. `seed`: what the puller
 * decided about the copy's conservation guard (engine/sync.ts ImportOptions); left out, the copy is held to the ledger
 * here. `received`: a whole payload, or every page of one copy served in pages, in order (engine/sync.ts importRemoteState).
 */
export function importRemoteState(received: SyncPayload | readonly SyncPayload[], opts: { full?: boolean } & Omit<ImportOptions, 'part' | 'whole'> = {}): Promise<ImportResult> {
    const remote: SyncPayload = Array.isArray(received) ? mergeCopyPages(received) : received as SyncPayload;
    // An import writes the ledger from outside the money guards, so "this ledger has never moved" is looked at again.
    return importRemoteStateEngine(getSyncCb(), received, { seed: opts.seed, whole: opts.full === true })
        .then((result) => {
            // A standby clears its database of recovery copies deleted before the seal once its main server has sealed,
            // and at a whole copy removes the copies that server deleted before it; after a rollback past the seal (a new
            // seal epoch from its main server, or copies sent in the client's form after it cleared), it clears again
            // (services/recovery-seal-key.ts). Never throws. Copies this import left out (more than one import takes) were
            // neither imported nor compared, and change nothing here.
            const shares = Array.isArray(remote.recoveryShares) && !result.tablesLeftOut.includes('recovery_shares') ? remote.recoveryShares : null;
            clearCopiesDroppedBeforeSeal({
                standby: getNodeRole() === 'backup',
                wholeCopy: opts.full ? shares : null,
                imported: shares,
                mainEpoch: remote.sealEpoch,
            });
            return result;
        })
        .finally(forgetLedgerHistory);
}

/**
 * One page of a whole copy served in pages, into this process's database: a staging database the stager builds the copy
 * in (services/stager.ts), never a standby's live one. As a seed: the conservation guard runs once over the finished copy
 * against the live ledger. The recovery seal's clean-up after an import is not run here: the staging holds nothing but the
 * copy, and the standby runs it once the copy is swapped in (services/backup-puller.ts).
 */
export function importCopyPart(page: SyncPayload, part: CopyPart): Promise<ImportResult> {
    return importRemoteStateEngine(getSyncCb(), page, { seed: true, part }).finally(forgetLedgerHistory);
}

/**
 * A page of a copy served in pages, checked as the importer checks a payload: its signature, and a signer that is the
 * main server this standby is pinned to (engine/sync.ts verifySyncPayload). Returns the signer's PeerId; throws otherwise.
 */
export function verifyCopyPage(page: SyncPayload): Promise<string> {
    if (!isCopyPage(page)) return Promise.reject(new Error('[Sync] Not a page of a copy'));
    return verifySyncPayload(getSyncCb(), page);
}
// ===================== RATINGS =====================

export { addRating, addFriend, removeFriend };

export function getRatings(targetPubkey: string): any[] {
    return getRatingsEngine(db, targetPubkey);
}

export function getRatingsGiven(raterPubkey: string): Rating[] {
    return getRatingsGivenEngine(db, raterPubkey);
}

export function getAverageRating(targetPubkey: string) {
    return getAverageRatingEngine(db, targetPubkey);
}

// ===================== FRIENDS =====================

export function getFriends(pubkey: string): FriendEntry[] {
    return getFriendsEngine(db, pubkey);
}

// ===================== ABUSE REPORTS =====================

/** Reports one member may file in a rolling hour. Each report is a replicated row every operator reads. */
export const REPORTS_PER_REPORTER_PER_HOUR = 10;

/**
 * The reporter's still-pending report on exactly this target (member, post and Pulse item alike),
 * or null. A second report on the same thing adds nothing an operator does not already have. A report of one group chat
 * message keeps its own rule (engine/group-chat-report.ts groupLineReportOnFile) and is never this one.
 */
export function findPendingReport(reporterPubkey: string, targetPubkey: string, targetPostId?: string, targetPulseItemId?: string, targetForumPostId?: string): AbuseReport | null {
    const row = db.prepare(
        `SELECT id, reporter_pubkey, target_pubkey, target_post_id, target_pulse_item_id, reason, created_at
           FROM abuse_reports
          WHERE reporter_pubkey = ? AND target_pubkey = ?
            AND target_post_id IS ? AND target_pulse_item_id IS ? AND target_forum_post_id IS ?
            -- A report of a member's group chat message is its own (engine/group-chat-report.ts), not one of the member.
            AND target_message_id IS NULL
            AND (status = 'pending' OR status IS NULL)
          ORDER BY created_at ASC LIMIT 1`
    ).get(reporterPubkey, targetPubkey, targetPostId || null, targetPulseItemId || null, targetForumPostId || null) as any;
    if (!row) return null;
    return {
        id: row.id, reporterPubkey: row.reporter_pubkey, targetPubkey: row.target_pubkey,
        targetPostId: row.target_post_id ?? undefined, targetPulseItemId: row.target_pulse_item_id ?? undefined,
        reason: row.reason, createdAt: row.created_at, status: 'pending',
    };
}

/**
 * A pending report given the reason its member picked when they reported the same thing again (POST /api/reports: a
 * report changed to "Child safety"). Its updated_at moves, so a standby copies the new reason. Null once it is not
 * pending.
 */
export function updatePendingReportReason(reportId: string, reason: string): AbuseReport | null {
    const res = db.prepare(`UPDATE abuse_reports SET reason = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                             WHERE id = ? AND (status = 'pending' OR status IS NULL)`).run(reason.slice(0, 500), reportId);
    if (res.changes === 0) return null;
    const row = db.prepare(`SELECT id, reporter_pubkey, target_pubkey, target_post_id, target_pulse_item_id, reason, created_at FROM abuse_reports WHERE id = ?`).get(reportId) as any;
    return {
        id: row.id, reporterPubkey: row.reporter_pubkey, targetPubkey: row.target_pubkey,
        targetPostId: row.target_post_id ?? undefined, targetPulseItemId: row.target_pulse_item_id ?? undefined,
        reason: row.reason, createdAt: row.created_at, status: 'pending',
    };
}

/** True once the reporter has filed REPORTS_PER_REPORTER_PER_HOUR reports in the last hour. */
export function isReportRateLimited(reporterPubkey: string, now: number = Date.now()): boolean {
    const since = new Date(now - 60 * 60 * 1000).toISOString();
    const row = db.prepare(`SELECT COUNT(*) AS c FROM abuse_reports WHERE reporter_pubkey = ? AND created_at > ?`)
        .get(reporterPubkey, since) as { c: number };
    return row.c >= REPORTS_PER_REPORTER_PER_HOUR;
}

/**
 * After a report filed elsewhere that may count towards clearing `sender`'s message requests (routes/messaging.ts, a line's
 * report): the limit, if the reports reach one, and they are told (engine/request-limits.ts).
 */
export function weighRequestReports(sender: string): boolean {
    return evaluateRequestReports(moderationNoticeCb, sender);
}

/** A moderator undoes a limit on sending message requests. False when none holds. */
export function liftRequestsLimit(pubkey: string): boolean {
    return liftRequestLimit(moderationNoticeCb, pubkey);
}

export function submitReport(reporterPubkey: string, targetPubkey: string, reason: string, targetPostId?: string, targetPulseItemId?: string, targetForumPostId?: string): AbuseReport | null {
    // A member of this node, not just a row: a pruned account, or a re-keyed phone's old key, reports nobody.
    if (!isNodeMember(reporterPubkey) || reporterPubkey === targetPubkey) return null;
    const existing = findPendingReport(reporterPubkey, targetPubkey, targetPostId, targetPulseItemId, targetForumPostId);
    if (existing) return existing;
    const safeReason = typeof reason === 'string' ? reason.slice(0, 500) : String(reason ?? '').slice(0, 500);
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    // A report of a person who wrote to them as a request counts towards clearing their requests (engine/request-limits.ts):
    // it is how both apps report one whose line is gone. A report of a post, a Pulse item or a forum post is about that.
    const request = targetPostId || targetPulseItemId || targetForumPostId ? null : requestReceived(reporterPubkey, targetPubkey, false);
    db.prepare(`INSERT INTO abuse_reports (id, reporter_pubkey, target_pubkey, target_post_id, target_pulse_item_id, reason, created_at, request_conversation_id, target_forum_post_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, reporterPubkey, targetPubkey, targetPostId || null, targetPulseItemId || null, safeReason, createdAt, request, targetForumPostId || null);
    // On the global profile, enough established reporters hide the post until a moderator looks (G3), a forum post too
    // (engine/forum-moderation.ts, slice F2). A report of a member or a Pulse item never hides anything.
    if (targetPostId && !targetPulseItemId) evaluateAutoHide(moderationNoticeCb, targetPostId);
    if (targetForumPostId) evaluateForumAutoHide(moderationNoticeCb, targetForumPostId);
    if (request) evaluateRequestReports(moderationNoticeCb, targetPubkey);
    return { id, reporterPubkey, targetPubkey, targetPostId, targetPulseItemId, ...(targetForumPostId ? { targetForumPostId } : {}), reason: safeReason, createdAt, status: 'pending' };
}

/**
 * The author of a post here, for reporting it: a report on a post is about its author, whoever the reporter names
 * (engine/burst-cleanup.ts opens the author's group from it). Null when no post here has this id: the phone app files an
 * enterprise's report with the enterprise's key in targetPostId.
 */
export function getReportablePostAuthor(postId: unknown): string | null {
    if (typeof postId !== 'string' || !postId) return null;
    const row = db.prepare('SELECT author_pubkey FROM posts WHERE id = ?').get(postId) as { author_pubkey: string | null } | undefined;
    return row?.author_pubkey || null;
}

/**
 * The owner of a live Pulse item, for reporting it. Null when the item does not exist or is
 * already tombstoned — there is nothing left on the feed to report.
 */
export function getReportablePulseItemOwner(itemId: string): string | null {
    const row = db.prepare('SELECT owner_pubkey FROM pulse_items WHERE id = ? AND deleted_at IS NULL').get(itemId) as { owner_pubkey: string } | undefined;
    return row?.owner_pubkey ?? null;
}

/** How a DM line report's disclosure begins, as submitDmLineReport writes it: {"kind":"dm-line" then , or }. */
const DM_LINE_DISCLOSURE_HEAD = JSON.stringify({ kind: DM_LINE_DISCLOSURE_KIND }).slice(0, -1);
// A line from another community (engine/relay-complaint.ts submitOutsideLineReport), read from its disclosure's first
// characters as a direct line's is; a complaint from another community by its reporter, `community:<home>` (receiveComplaint).
const OUTSIDE_LINE_HEAD = '{"kind":"outside-line",';
const COMPLAINT_REPORTER = 'community:';

export function getReports(statusFilter?: string, limit?: number, offset?: number): { reports: AbuseReport[]; total: number; pendingCount: number } {
    // Open child-safety reports first, read as the alerts read them, in SQL so a page of the queue holds the right ones
    // (the alert says "look at it first, in the Manager's Reports queue": the follow-up to #1895). Once handled, one takes
    // its date's place, so "All" never keeps a dismissed one (a false positive among them) above open ordinary reports
    // (director, 14 Oct, on the review of #1912). It stays marked (childSafety) wherever it is listed.
    ensureChildSafetyFn();
    let whereClause = '';
    const params: any[] = [];

    if (statusFilter && statusFilter !== 'all') {
        if (statusFilter === 'pending') {
            whereClause = "WHERE ar.status = 'pending' OR ar.status IS NULL";
        } else {
            whereClause = 'WHERE ar.status = ?';
            params.push(statusFilter);
        }
    }

    const countSql = `SELECT COUNT(*) as c FROM abuse_reports ar ${whereClause}`;
    const total = (db.prepare(countSql).get(...params) as any)?.c || 0;

    const pendingCount = (db.prepare("SELECT COUNT(*) as c FROM abuse_reports WHERE status = 'pending' OR status IS NULL").get() as any)?.c || 0;

    // The report's own columns by name, never ar.*: a DM line's report keeps what its reporter handed over in disclosure, up
    // to ~1.25 MB with a voice part (engine/dm-line-report.ts), and the queue reads none of it. Its kind is read from the
    // disclosure's first characters, never by parsing the whole of it: a DM line's is written {"kind":"dm-line",...}
    // (submitDmLineReport), a group line's {"epoch":...} (group-chat-report.ts), a poll line's {"kind":"poll-answer",...}.
    let querySql = `
        SELECT ar.id, ar.reporter_pubkey, ar.target_pubkey, ar.target_post_id, ar.target_pulse_item_id, ar.reason, ar.status,
               ar.created_at, ar.target_message_id, ar.target_forum_post_id,
               mr.callsign as reporter_callsign, 
               mt.callsign as target_callsign,
               p.title as post_title, substr(p.description, 1, 500) as post_description,
               p.id as post_row_id, p.active as post_active, p.status as post_status,
               p.hidden_by_reports_at as post_hidden_at, p.removed_by_moderator_at as post_removed_by_moderator_at, p.created_via as post_created_via,
               mp.callsign as post_author_callsign, p.author_pubkey as post_author_pubkey,
               pi.title as pulse_title, pi.platform as pulse_platform, pi.url as pulse_url,
               pi.deleted_at as pulse_deleted_at, pi.owner_pubkey as pulse_owner_pubkey, mpi.callsign as pulse_owner_callsign,
               gm.conversation_id as gm_group_id, gm.type as gm_type, gg.name as gm_group_name,
               CASE WHEN substr(ar.disclosure, 1, ${DM_LINE_DISCLOSURE_HEAD.length + 1}) IN ('${DM_LINE_DISCLOSURE_HEAD},', '${DM_LINE_DISCLOSURE_HEAD}}')
                    THEN '${DM_LINE_DISCLOSURE_KIND}'
                    WHEN substr(ar.disclosure, 1, ${OUTSIDE_LINE_HEAD.length}) = '${OUTSIDE_LINE_HEAD}' THEN 'outside-line' END as disclosure_kind,
               ar.target_home
        FROM abuse_reports ar
        LEFT JOIN members mr ON ar.reporter_pubkey = mr.public_key
        LEFT JOIN members mt ON ar.target_pubkey = mt.public_key
        -- A Pulse report is about its item, whatever post id it carries (reportSubjectOf): no post is joined to it.
        LEFT JOIN posts p ON ar.target_post_id = p.id AND ar.target_pulse_item_id IS NULL
        LEFT JOIN members mp ON p.author_pubkey = mp.public_key
        LEFT JOIN pulse_items pi ON ar.target_pulse_item_id = pi.id
        LEFT JOIN members mpi ON pi.owner_pubkey = mpi.public_key
        -- A group chat message's report: its chat and kind only, never its words (openReportedGroupLine opens it on its own).
        LEFT JOIN messages gm ON ar.target_message_id = gm.id
        LEFT JOIN groups gg ON gm.conversation_id = gg.id
        ${whereClause}
        ORDER BY CASE WHEN (ar.status = 'pending' OR ar.status IS NULL) AND report_is_child_safety(ar.reason) = 1 THEN 1 ELSE 0 END DESC,
                 ar.created_at DESC
    `;

    const queryParams = [...params];
    if (typeof limit === 'number' && limit > 0) {
        querySql += ' LIMIT ?';
        queryParams.push(limit);
        if (typeof offset === 'number' && offset >= 0) {
            querySql += ' OFFSET ?';
            queryParams.push(offset);
        }
    }

    const rows = db.prepare(querySql).all(...queryParams) as any[];
    // A report on a bill keeps its reporter's reason alone (routes/community.ts POST /api/reports): the queue reads what each
    // bill it was filed on was for, and how much, after it. Marked and sorted on the reason kept, the reporter's, never on a
    // bill's words (engine/bills.ts billReportReason).
    const billsOf = billsReportedIn(rows.map((r) => r.id));
    const reports = rows.map(r => {
        const outside = r.disclosure_kind === 'outside-line';
        const complaint = typeof r.reporter_pubkey === 'string' && r.reporter_pubkey.startsWith(COMPLAINT_REPORTER)
            ? { from: r.reporter_pubkey.slice(COMPLAINT_REPORTER.length) } : null;
        const forumPost = r.target_forum_post_id ? reportedForumPost(r.target_forum_post_id) : null;
        // A group chat line's report names its author as the chat serves the line (group-thread.ts groupLineAuthorName): a
        // member by name, a guest of that group in any state by core's guest line, never "@" and a short key for a guest.
        const groupLine = !!r.target_message_id && !r.disclosure_kind && !complaint && !!r.gm_group_id;
        const lineAuthor = groupLine && r.target_pubkey ? groupLineAuthorName(r.gm_group_id, r.target_pubkey, r.target_callsign) : null;
        return {
        // Who the report is about (reportSubjectOf, what actionReport acts on): on a Pulse item its owner, read from the
        // item, whatever post id the row carries; on a post its author, read from the post, never the key the reporter
        // wrote beside it. So every screen that names or freezes the target names the right member.
        id: r.id, reporterPubkey: r.reporter_pubkey,
        targetPubkey: r.target_pulse_item_id ? (r.pulse_owner_pubkey || r.target_pubkey)
            : r.post_row_id ? (r.post_author_pubkey || '') : r.target_pubkey,
        targetPostId: r.target_pulse_item_id ? undefined : r.target_post_id,
        reason: billsOf.has(r.id) ? billReportReason(r.reason, billsOf.get(r.id)!) : r.reason, createdAt: r.created_at,
        childSafety: reportKind(r.reason) === 'child safety',
        status: r.status || 'pending',
        outcome: (r.status === 'reviewed' ? 'dismissed' : r.status === 'actioned' ? 'actioned' : 'open') as AbuseReport['outcome'],
        // A complaint from another community names that community, never a person: its reporter is that community.
        reporterCallsign: complaint ? complaint.from
            : r.reporter_callsign || (r.reporter_pubkey ? `@${r.reporter_pubkey.substring(0, 8)}` : 'Unknown Member'),
        targetCallsign: r.target_pulse_item_id && r.pulse_owner_pubkey
            ? (r.pulse_owner_callsign || `@${r.pulse_owner_pubkey.substring(0, 8)}`)
            : r.post_row_id
            ? (r.post_author_callsign || (r.post_author_pubkey ? `@${r.post_author_pubkey.substring(0, 8)}` : 'Unknown Member'))
            : (lineAuthor || r.target_callsign || (r.target_pubkey ? `@${r.target_pubkey.substring(0, 8)}` : 'Unknown Member')),
        postTitle: r.post_title || null,
        title: r.post_title || null,
        // The reported post, for a moderation list (fields added; the ones above are unchanged for old callers).
        // Only a real post: the phone app files an enterprise report with the enterprise's key in targetPostId.
        postId: r.post_row_id || null,
        postAuthorCallsign: r.post_row_id ? (r.post_author_callsign || null) : null,
        // Who the report is about when it is about a post: its author, whatever targetPubkey the reporter sent.
        postAuthorPubkey: r.post_row_id ? (r.post_author_pubkey || null) : null,
        // What the post says (its first 500 characters), so whoever triages the report can judge it from the report.
        postDescription: r.post_row_id ? (r.post_description ?? null) : null,
        // A post the admins or its author already took down.
        postRemoved: r.post_row_id ? (r.post_active !== 1 || r.post_status === 'cancelled') : null,
        // Hidden by reports, waiting for a moderator (G3): restore it or remove it.
        postHiddenByReports: r.post_row_id ? !!r.post_hidden_at : null,
        // A takedown on hold: "kept" is no longer on offer, whatever a dismissal does. A forum post's too (slice F2b), so a card and the
        // moderators' list read it the same way.
        postOnHold: r.post_row_id ? onHold({ active: r.post_active, status: r.post_status, hidden_by_reports_at: r.post_hidden_at, removed_by_moderator_at: r.post_removed_by_moderator_at })
            : forumPost ? forumPost.onHold : null,
        // Made by an owner's AI assistant (agent/owner-posts.ts): moderators see it; members never do.
        postMadeByAssistant: r.post_row_id ? (typeof r.post_created_via === 'string' && r.post_created_via.startsWith('assistant:')) : null,
        targetPulseItemId: r.target_pulse_item_id || undefined,
        pulseItem: r.target_pulse_item_id
            ? {
                title: r.pulse_title ?? null,
                platform: r.pulse_platform ?? 'unknown',
                url: r.pulse_url ?? null,
                // A missing row (never replicated here) counts as removed: there is nothing to act on.
                removed: !r.pulse_platform || r.pulse_deleted_at !== null,
            }
            : null,
        targetMessageId: r.target_message_id || undefined,
        directMessage: r.disclosure_kind === DM_LINE_DISCLOSURE_KIND
            ? { photo: r.gm_type === 'image', voice: r.gm_type === 'voice', removed: !r.gm_type || r.gm_type === 'removed' }
            // A line from another community: no server keeps it, and what was handed over opens as a direct message's.
            : outside ? { photo: false, voice: false, removed: false }
            : null,
        targetHome: outside ? (r.target_home || null) : null,
        fromAnotherCommunity: complaint,
        // A forum post's report (slice F2): the post with its topic's title, for Settings' list beside reported listings.
        ...(r.target_forum_post_id ? { targetForumPostId: r.target_forum_post_id as string } : {}),
        forumPost,
        groupMessage: r.target_message_id && !r.disclosure_kind && !complaint
            ? {
                groupId: r.gm_group_id ?? null,
                groupName: r.gm_group_name ?? null,
                photo: r.gm_type === 'image',
                voice: r.gm_type === 'voice',
                removed: !r.gm_type || r.gm_type === 'removed',
            }
            : null,
        };
    });

    return { reports, total, pendingCount };
}

export function getReportCount(): number {
    return (db.prepare("SELECT COUNT(*) as c FROM abuse_reports WHERE status = 'pending' OR status IS NULL").get() as any).c;
}

/**
 * Aggregated per-member stats for the Audit tree.
 * Returns one row per member with post counts, message counts, trade volume, and escrow cancellation counts.
 * Single-pass SQL — no per-member queries needed on the frontend.
 */
/**
 * Each member's posts up and messages sent, for the admins' member stats. No trade figures: an admin sees those only
 * as the community's totals (getTradeTotals; queue item 29, Marty 4 Oct: "totals only in member stats").
 */
export function getMemberStats(keys?: string[]): Record<string, { posts: number; messages: number }> {
    // A page's members only (getAdminMembersPage), each count read for them alone, or every member.
    const of = (column: string) => keys ? ` AND ${column} IN (SELECT value FROM json_each(?))` : '';
    const list = keys ? [JSON.stringify(keys)] : [];
    const rows = db.prepare(`
        SELECT m.public_key,
            COALESCE(p.post_count, 0) as post_count,
            COALESCE(msg.msg_count, 0) as msg_count
        FROM members m
        LEFT JOIN (
            SELECT author_pubkey, COUNT(*) as post_count 
            FROM posts WHERE active = 1${of('author_pubkey')}
            GROUP BY author_pubkey
        ) p ON m.public_key = p.author_pubkey
        LEFT JOIN (
            SELECT author_pubkey, COUNT(*) as msg_count 
            FROM messages WHERE author_pubkey != 'SYSTEM'${of('author_pubkey')}
            GROUP BY author_pubkey
        ) msg ON m.public_key = msg.author_pubkey
        WHERE 1=1${of('m.public_key')}
    `).all(...list, ...list, ...list) as any[];

    const stats: Record<string, { posts: number; messages: number }> = {};
    for (const r of rows) stats[r.public_key] = { posts: r.post_count, messages: r.msg_count };
    return stats;
}

/** The community's trades in total, each trade once: how many finished, the Beans they came to, how many cancelled. */
export function getTradeTotals(): { deals: number; volume: number; cancelled: number } {
    const r = db.prepare(`SELECT
            COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS deals,
            COALESCE(SUM(CASE WHEN status = 'completed' THEN amount_c ELSE 0 END), 0) AS volume,
            COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled
        FROM marketplace_transactions`).get() as { deals: number; volume: number; cancelled: number };
    return { deals: r.deals, volume: r.volume, cancelled: r.cancelled };
}

export function dismissReport(reportId: string): boolean {
    // A Pulse report is about its item, whatever post id it carries (reportSubjectOf): no post is rechecked or named.
    const report = db.prepare("SELECT reporter_pubkey, CASE WHEN target_pulse_item_id IS NULL THEN target_post_id END AS target_post_id, target_forum_post_id, status FROM abuse_reports WHERE id = ?").get(reportId) as any;
    // A forum post's report (slice F2): the same, on the forum post. A hidden one whose remaining reports no longer add up
    // is shown again, then the reporter hears it was kept (or only that it is gone).
    if (report?.target_forum_post_id) {
        const res = db.prepare("UPDATE abuse_reports SET status = 'reviewed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(reportId);
        if (res.changes === 0) return false;
        recheckHiddenForumPost(moderationNoticeCb, report.target_forum_post_id);
        if (report.status === 'pending' || report.status == null) tellForumReportDismissed(moderationNoticeCb, report.reporter_pubkey, report.target_forum_post_id);
        return true;
    }
    // updated_at moves with status: the sync export selects on it, and without the bump replicas keep
    // showing the report as pending.
    const res = db.prepare("UPDATE abuse_reports SET status = 'reviewed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(reportId);
    // Its reporter hears the post was reviewed and kept — once, when an open report is dismissed. If the
    // author had already taken it down, "kept" would be untrue: they hear it is no longer up. The same for a takedown on hold: a
    // dismissal doesn't bring it back (recheckHiddenPost refuses), here or on a standby that took over.
    const post = report?.target_post_id ? db.prepare('SELECT active, status, hidden_by_reports_at, removed_by_moderator_at FROM posts WHERE id = ?').get(report.target_post_id) as any : null;
    // A hidden post whose remaining reports no longer add up to a hide is visible again (G3), before the reporter
    // is told it was kept.
    if (res.changes > 0 && report?.target_post_id) recheckHiddenPost(moderationNoticeCb, report.target_post_id);
    if (res.changes > 0 && post && (report.status === 'pending' || report.status == null)) {
        notifyReportDismissed(moderationNoticeCb, report.reporter_pubkey, report.target_post_id, post.active === 1 && post.status !== 'cancelled' && !onHold(post));
    }
    return res.changes > 0;
}

/**
 * A moderator restores a post hidden by reports (G3): visible to everyone again, and every open report on it
 * dismissed, so those reporters hear it was kept and cannot hide it again.
 */
export function restoreHiddenPost(postId: string): 'restored' | 'not_hidden' | 'not_found' {
    return restoreHiddenPostEngine(moderationNoticeCb, postId);
}

/**
 * A moderator restores a forum post hidden while the moderators look (engine/forum-moderation.ts, slice F2): shown to
 * everyone again, and every open report on it dismissed.
 */
export function restoreHiddenForumPost(postId: string): 'restored' | 'not_hidden' | 'not_found' {
    return restoreHiddenForumPostEngine(moderationNoticeCb, postId);
}

/** The callbacks every moderation and forum notice goes out by: the live socket and the push, with its kept copy. */
export function moderationNoticesCb(): typeof moderationNoticeCb {
    return moderationNoticeCb;
}

/** A moderator lifts a member's mute (G3). False when they were not muted. */
export function liftModerationMute(pubkey: string): boolean {
    return liftMuteEngine(moderationNoticeCb, pubkey);
}

/** A moderator hides the posts of a burst's accounts in one action (engine/burst-cleanup.ts), already checked. */
export function hideBurst(anchor: string, keys: string[], byRole: BurstActorRole): BurstActionSummary {
    return hideBurstPosts(moderationNoticeCb, anchor, keys, byRole);
}

/** A moderator undoes a burst hide (engine/burst-cleanup.ts). */
export function undoBurst(actionId: string): UndoOutcome {
    return undoBurstHide(moderationNoticeCb, actionId);
}

/** An owner's AI assistant takes posts down (engine/agent-takedowns.ts). */
export function takeDownPosts(input: TakeDownInput): TakeDownResult {
    return takeDownPostsEngine(moderationNoticeCb, input);
}

/** An owner's or an admin's AI assistant takes one forum post down (engine/forum-takedowns.ts, slice F2b). */
export function takeDownForumPost(input: ForumTakeDownInput): ForumTakeDownResult {
    return takeDownForumPostEngine(moderationNoticeCb, input);
}

/**
 * A person puts an assistant's takedowns back (engine/agent-takedowns.ts), the forum's with them (engine/forum-takedowns.ts): a post
 * id is a listing's or a forum post's, a call's id either kind's, and "since a time" both, so a stolen token's day is one tap.
 */
export function putBackTakedowns(scope: PutBackScope): PutBackResult {
    const listings = putBackTakedownsEngine(moderationNoticeCb, scope);
    const forum = putBackForumTakedowns(moderationNoticeCb, scope);
    return { back: [...listings.back, ...forum.back], stillHidden: [...listings.stillHidden, ...forum.stillHidden], gone: listings.gone + forum.gone };
}

/**
 * Who a report is about, as every moderator's action on it must read it. A report on a Pulse item is about the item's
 * owner, read from the item, whatever post id the row carries: the route sets no post id on one since #1444, but a row
 * filed before, or copied in, may carry any. A report on a post is about the post's author,
 * read from the post here, whatever key the reporter wrote beside it: POST /api/reports writes the author since #1431
 * and refuses a post id that isn't here, but a row filed before, or copied in from another server, may name anyone,
 * and a post's id is its author's choice, so a post can arrive later under an id a report named first. Otherwise (a
 * member, a Pulse item, whose owner the route sets, or an enterprise, whose key the phone sends in both fields) the key
 * the report names. Null when it names nobody.
 */
function reportSubjectOf(report: { target_pubkey?: string | null; target_post_id?: string | null; target_pulse_item_id?: string | null; target_forum_post_id?: string | null }): string | null {
    // A report of a poll's typed answer is about nobody (engine/poll-other.ts): no action on it reaches a member.
    if (report.target_pubkey === POLL_ANSWER_REPORT_SUBJECT) return null;
    // A forum post's report is about its writer, read from the post (slice F2), whatever key the row carries.
    if (report.target_forum_post_id) return forumPostWriter(report.target_forum_post_id) || report.target_pubkey || null;
    if (report.target_pulse_item_id) {
        const item = db.prepare('SELECT owner_pubkey FROM pulse_items WHERE id = ?').get(report.target_pulse_item_id) as { owner_pubkey: string | null } | undefined;
        return item?.owner_pubkey || report.target_pubkey || null;
    }
    const postAuthor = report.target_post_id
        ? (db.prepare('SELECT author_pubkey FROM posts WHERE id = ?').get(report.target_post_id) as { author_pubkey: string | null } | undefined)
        : undefined;
    if (postAuthor) return postAuthor.author_pubkey || null;
    return report.target_pubkey || null;
}

/**
 * Whether actioning this report with suspendUser takes an owner's or admin's role away: its pause deletes the subject's
 * node_roles row, holding it aside until the pause ends (decisions-engine.ts pauseMember), and only an owner may take away
 * an owner or admin role (engine/node-roles.ts), so actionReport refuses it to anyone else. The route asks the phone's
 * step-up on it (routes/admin.ts stepUpIfOwnerOnly).
 */
export function reportSuspensionTakesPrivilegedRole(reportId: string): boolean {
    return !!reportSuspensionTakesRole(reportId);
}

/**
 * Whether actioning this report with suspendUser pauses its member where the chain rules keep that for an owner
 * (decisions-engine.ts repauseNeedsOwner: within 30 days of a vote on removing them that ended without removing them).
 * The route asks the phone's step-up on it (routes/admin.ts stepUpIfOwnerOnly), as on a pause that takes a role.
 */
export function reportPauseNeedsOwner(reportId: string): boolean {
    const subject = reportPauseSubject(reportId);
    return !!subject && repauseNeedsOwner(subject);
}

/** Who actioning this report with suspendUser would pause (reportSubjectOf), or null: it names nobody, or a closed account. */
function reportPauseSubject(reportId: string): string | null {
    const report = db.prepare('SELECT target_pubkey, target_post_id, target_pulse_item_id, target_forum_post_id FROM abuse_reports WHERE id = ?').get(reportId) as
        { target_pubkey: string | null; target_post_id: string | null; target_pulse_item_id: string | null; target_forum_post_id: string | null } | undefined;
    const subject = report ? reportSubjectOf(report) : null;
    return subject && !isClosedAccountKey(subject) ? subject : null;
}

/**
 * Why actioning this report with suspendUser can't pause its member for `actor` now (the chain rules, the cool-down first:
 * decisions-engine.ts pauseChainRefusal), or null: asked by the route before any fresh proof, as actionReport asks it again
 * and pauseMember once more. `reason` is the admin's own, or null for the one the record would give (reportPauseReason).
 * Only for a member the action would pause (not a closed account, an enterprise, or one already paused or held).
 */
export function reportPauseRefusal(
    reportId: string, actor: string | null | undefined, reason: string | null, opts: { freshProof?: boolean; reasonCategory?: string | null } = {},
): PauseRefusal | null {
    const subject = reportPauseSubject(reportId);
    const member = subject ? getMember(subject) : undefined;
    if (!member || member.isTreasury || !mayBePaused(member)) return null;
    const pauseReason = reason || reportPauseReason(member.callsign || member.publicKey.slice(0, 8), opts.reasonCategory);
    return pauseChainRefusal(member.publicKey, actor, pauseReason, { freshProof: opts.freshProof });
}

/** The owner's or admin's role actioning this report with suspendUser would take away, or null (reportSuspensionTakesPrivilegedRole). */
export function reportSuspensionTakesRole(reportId: string): 'owner' | 'admin' | null {
    const subject = reportPauseSubject(reportId);
    return subject ? heldPrivilegedRole(subject) : null;
}

/**
 * The reason a report's pause gives on its record when the admin wrote none: that a report about the member was upheld,
 * with the category the admin chose (REMOVAL_REASON_LABELS), and nothing the reporter wrote, nor who they are. In English
 * (tr, the words layer's): a node never writes what members read in the device language (core words.test N11).
 */
function reportPauseReason(name: string, reasonCategory: string | null | undefined): string {
    const category = normaliseRemovalReason(reasonCategory);
    return category
        ? tr('A report about {name} was upheld: {reason}.', { name, reason: REMOVAL_REASON_LABELS[category] })
        : tr('A report about {name} was upheld.', { name });
}

/**
 * Action a report: take its post or Pulse item down, and with `suspendUser` pause the member it is about. That pause is
 * an admin's emergency suspension's (decisions-engine.ts pauseMember; removal by vote S1, scratch/fable-design/
 * DESIGN-removal-by-vote-fable.md §2 row 4): 'disabled', the node role held aside, the record everyone sees opened, with
 * `opts.reason` or reportPauseReason's, and its listings off the board until it ends. It ended with no vote and no end
 * before (the design's G1), wrote 'suspended' (G3) and took an owner's or admin's role for good.
 */
export function actionReport(
    reportId: string,
    deletePost: boolean = false,
    suspendUser: boolean = false,
    removePulseItem: boolean = false,
    opts?: {
        reasonCategory?: string | null; onRefundShortfall?: (s: EscrowRefundShortfall) => void; actor?: string | null; reason?: string | null;
        /** The route asked the owner's fresh proof, for the chain rules' tripwire (decisions-engine.ts pauseChainRefusal). */
        freshProof?: boolean;
    },
): boolean {
    // Notices go out after the commit, never from inside it: a rollback must not leave a member told of a removal.
    let takedown: { post: NonNullable<ReturnType<typeof removePostByAdmin>>; reporters: string[] } | null = null;
    // The same for a forum post's removal (slice F2, engine/forum-moderation.ts).
    let forumTakedown: { removal: ForumRemoval; reporters: string[] } | null = null;
    // Refund shortfalls are held back for the same reason. This is the report flow — the path a moderator
    // actually uses — so a buyer refunded less than the trade row said has to reach the moderator here too,
    // not just the two direct removal routes; a shortfall only `console.warn` knows about is how the
    // rows-vs-ledger discrepancy stays invisible. Reported only once the removal has actually committed.
    const shortfalls: EscrowRefundShortfall[] = [];
    // The pause's record, announced after the commit as an admin's emergency suspension's is (announcePause): their
    // standing changed, and their open sockets are asked again on it (deliverBroadcast), so they stop getting the member feed.
    let paused: Decision | null = null;
    const ok = db.transaction(() => {
        const report = db.prepare("SELECT * FROM abuse_reports WHERE id = ?").get(reportId) as any;
        if (!report) return false;
        // Pausing holds the subject's node role aside (pauseMember), and only an owner may take away an owner's or admin's
        // role (node-roles; adminEmergencySuspend refuses an owner target the same way). Refused, 403, before any write,
        // so the report stays as it was; actioning it without suspendUser is untouched. `actor` is the authenticated
        // admin actor (routes/admin.ts resolveAdminActor), a pubkey or 'owner:password'; none given counts as no owner.
        const subjectToSuspend = suspendUser ? reportSubjectOf(report) : null;
        // Nor the node's only owner, by anyone (adminEmergencySuspend's 400): the role goes with no vote to give it back,
        // and the first admin to ask makes themselves owner (the deciding review of #1992, NB 2).
        if (subjectToSuspend && !isClosedAccountKey(subjectToSuspend) && isSoleOwner(subjectToSuspend)) {
            const err: any = new Error(SOLE_OWNER_SUSPEND_REFUSAL);
            err.status = 400;
            throw err;
        }
        if (subjectToSuspend && !isClosedAccountKey(subjectToSuspend) && heldPrivilegedRole(subjectToSuspend) && !isOwnerLevelActor(opts?.actor)) {
            const err: any = new Error('Only an owner can suspend an owner or admin');
            err.status = 403;
            throw err;
        }
        // The member to pause: a closed account (removed, or deleted by its owner) has nothing to pause, and 'disabled'
        // would give its key back everything a paused member may still sign, a way back with no vote. Its report is still
        // actioned. Nor an enterprise's account, as adminEmergencySuspend refuses one, before any write. One already
        // paused, or held by a vote, is left as it is, and its report actioned: a second record would only race the first.
        const toPause = subjectToSuspend && !isClosedAccountKey(subjectToSuspend) ? getMember(subjectToSuspend) : undefined;
        if (toPause?.isTreasury) {
            const err: any = new Error(ENTERPRISE_NOT_PAUSED);
            err.status = 400;
            throw err;
        }
        // The admin's own reason, when they give one, is held to an emergency suspension's rule (suspendReasonProblem).
        const givenReason = opts?.reason == null ? null : String(typeof opts.reason === 'string' ? opts.reason : '').trim();
        const reasonProblem = toPause && givenReason !== null ? suspendReasonProblem(givenReason) : null;
        if (reasonProblem) {
            const err: any = new Error(reasonProblem);
            err.status = 400;
            throw err;
        }
        // The chain rules (removal by vote: the cool-down of Amendment A point 5, and S4's, design §3.4), as
        // adminEmergencySuspend refuses them: before any write. Only for a pause this would make; pauseMember asks again.
        const pauseReason = toPause && mayBePaused(toPause)
            ? givenReason || reportPauseReason(toPause.callsign || toPause.publicKey.slice(0, 8), opts?.reasonCategory) : null;
        const chain = toPause && pauseReason !== null ? pauseChainRefusal(toPause.publicKey, opts?.actor, pauseReason, { freshProof: opts?.freshProof }) : null;
        if (chain) throw new PauseRefusedError(chain);
        const wasOpen = report.status === 'pending' || report.status == null;
        
        db.prepare("UPDATE abuse_reports SET status = 'actioned', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(reportId);
        
        // Only a post report takes a post down: a Pulse report is about its item, whatever post id it carries.
        if (deletePost && report.target_post_id && !report.target_pulse_item_id) {
            const removed = removePostByAdmin(report.target_post_id, s => shortfalls.push(s), true);
            if (removed) {
                const reporters = closeOpenReportsOnPost(report.target_post_id);
                if (wasOpen) reporters.push(report.reporter_pubkey);
                takedown = { post: removed, reporters };
            }
        }

        // A forum post's report takes the forum post down (slice F2): its words and photos go, its open reports close, and
        // its writer and the reporters are told after the commit.
        if (deletePost && report.target_forum_post_id) {
            const removal = forumRemovalOf(report.target_forum_post_id);
            if (removal && removeForumPostAsModerator(report.target_forum_post_id)) {
                const reporters = closeOpenReportsOnForumPost(report.target_forum_post_id);
                if (wasOpen) reporters.push(report.reporter_pubkey);
                forumTakedown = { removal, reporters };
            } else if (removal && !removal.wasUp && wasOpen) {
                // Removed already (its writer did, or a moderator before): this report's reporter hears it was removed, as a listing's
                // does on the same call (removePostByAdmin), and nobody else is told anything (slice F2b round 2).
                forumTakedown = { removal, reporters: [report.reporter_pubkey] };
            }
        }

        // Tombstoned exactly as the owner's own delete does. The member is not penalised unless
        // suspendUser is also set. The caller evicts the cached thumbnail, as the owner route does.
        if (removePulseItem && report.target_pulse_item_id) {
            scrubPulseItems({ id: report.target_pulse_item_id });
        }

        // The member the report is about: a post's author, read from the post, never the key the reporter wrote
        // (reportSubjectOf). The pause writes 'disabled', which no re-key code's cancel or completion undoes
        // (member-wizards.ts cancelRekeyCode puts back only its own 'suspended'), so a code waiting for them needs no word
        // of it; one that alone holds them 'suspended' is paused over (mayBePaused), as an admin's suspension is.
        if (toPause && pauseReason !== null) {
            paused = pauseMember(toPause, opts?.actor ?? null, pauseReason, { actor: opts?.actor ?? undefined, how: 'suspended on a report' },
                { freshProof: opts?.freshProof });
        }
        // Whether this report suspended its member, read by a cancel of a code with no prior status (cancelRekeyCode).
        // Recorded on the first action; a later one (a takedown after the fact sends no suspendUser) only ever raises
        // it, and leaves a report actioned before the node kept it (NULL, not known) as it is.
        const record = paused ? 1 : (report.suspended_member ?? (wasOpen ? 0 : null));
        db.prepare('UPDATE abuse_reports SET suspended_member = ? WHERE id = ?').run(record, reportId);
        return true;
    })();
    const pause = paused as Decision | null;
    if (ok && pause) announcePause(pause);
    const done = takedown as { post: NonNullable<ReturnType<typeof removePostByAdmin>>; reporters: string[] } | null;
    if (ok && done) {
        notifyPostTakedown(moderationNoticeCb, done.post, done.reporters, normaliseRemovalReason(opts?.reasonCategory));
        // The third removal in 30 days mutes its author on the global profile (G3).
        if (done.post.wasLive) evaluateAutoMute(moderationNoticeCb, done.post.authorPubkey);
    }
    const forumDone = forumTakedown as { removal: ForumRemoval; reporters: string[] } | null;
    if (ok && forumDone) {
        tellForumRemoval(moderationNoticeCb, forumDone.removal, [...new Set(forumDone.reporters)], normaliseRemovalReason(opts?.reasonCategory));
        // A forum post's removal counts towards the mute as a listing's does (design §6).
        if (forumDone.removal.wasUp) evaluateAutoMute(moderationNoticeCb, forumDone.removal.row.writer_pubkey);
    }
    if (ok) for (const shortfall of shortfalls) opts?.onRefundShortfall?.(shortfall);
    return ok;
}

/**
 * Prune Stale Posts. Each removal closes its open reports, as a single removal does, but nobody is told per
 * post: each author hears once, with the count, that this was routine tidying, not a takedown.
 */
export function adminBulkDeletePosts(postIds: string[], opts?: { onRefundShortfall?: (s: EscrowRefundShortfall) => void }): number {
    // While the Commons pot isn't a number, a listing holding a deal can't be removed (its refund moves Beans). Checked for
    // every listing BEFORE any is removed, so a mixed batch is refused whole in the pause words, naming the held ones,
    // rather than taking some down silently and then failing (#1465 follow-up, A).
    if (!Number.isFinite(COMMONS_BALANCE)) {
        const held = postIds.filter(id => db.prepare("SELECT 1 FROM marketplace_transactions WHERE post_id = ? AND status = 'pending' LIMIT 1").get(id));
        if (held.length > 0) {
            const names = held.map(id => {
                const t = (db.prepare('SELECT title FROM posts WHERE id = ?').get(id) as { title?: string } | undefined)?.title;
                return t ? `"${t}"` : id;
            });
            throw new CommonsPotUnknownError(`${held.length === 1 ? 'This listing holds a deal' : 'These listings hold deals'} that can't be refunded yet: ${names.join(', ')}. None of the listings you chose were removed; take those out of the list and try again.`);
        }
    }
    const removed: NonNullable<ReturnType<typeof removePostByAdmin>>[] = [];
    const reportersByPost = new Map<string, string[]>();
    for (const postId of postIds) {
        const r = removePostByAdmin(postId, opts?.onRefundShortfall);
        if (!r) continue;
        removed.push(r);
        reportersByPost.set(postId, closeOpenReportsOnPost(postId));
    }
    notifyPostsCleared(moderationNoticeCb, removed, reportersByPost);
    return removed.length;
}

// ===================== COMMUNITY HEALTH =====================

/**
 * A new member the cohort_velocity flag names: their whole credit allowance, the part counted (not an owner's or admin's
 * grant), the whole days after joining the check first saw it past the line, and what gave it (engine audit.ts
 * AllowancePart: earned, vouch, gift, known, granted, with `from` the giver's key for a vouch or gift). Hundredths.
 */
export interface CohortAllowance { member: string; allowance_c: number; counted_c: number; daysAfterJoining: number; parts: AllowancePart[] }
export interface HealthFlag {
    type: 'wash_trading' | 'isolated_branch' | 'invite_spam' | 'sybil_funnel' | 'sybil_ring' | 'aggregate_spike' | 'cohort_velocity' | 'delinquency' | 'watchdog_recovery' | 'watchdog_down' | 'unhandled_rejections';
    severity: 'warning' | 'alert' | 'critical'; description: string; members: string[];
    /** cohort_velocity only: each named member's allowance, one per `members` entry. Dropped with the names (alertsSummary). */
    allowances?: CohortAllowance[];
}
export interface WatchdogStatus { present: boolean; lastSeenAt: string | null; status: string | null; recoveries: number; lastRecoveryAt: string | null; healthy: boolean; }
export interface CommunityHealth { nodeName: string; version: string; minAppVersion: string; minAppVersionFrom: string | null; appFloors: Record<AppPlatform, PlatformFloor>; appVersions: AppStoreVersions; currency: { type: string; value: string }; tree: any; activity: any; flags: HealthFlag[]; reportCount: number; watchdog: WatchdogStatus; }

// Reads the host watchdog's status file (dropped into the data dir by
// ops/watchdog). Absent file = no watchdog on this host (not an error). A file
// whose heartbeat is older than WATCHDOG_STALE_MS means a watchdog was running
// and has since died — worth surfacing so the fleet knows a node lost its guard.
const WATCHDOG_STALE_MS = 5 * 60 * 1000;
export function readWatchdogStatus(): WatchdogStatus {
    const empty: WatchdogStatus = { present: false, lastSeenAt: null, status: null, recoveries: 0, lastRecoveryAt: null, healthy: false };
    try {
        const dataDir = process.env.BEANPOOL_DATA_DIR || join(process.cwd(), 'data');
        const file = join(dataDir, 'watchdog-status.json');
        if (!existsSync(file)) return empty;
        const s = JSON.parse(readFileSync(file, 'utf-8'));
        const lastSeenAt = typeof s.lastSeenAt === 'string' ? s.lastSeenAt : null;
        const seenMs = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
        const healthy = Number.isFinite(seenMs) && (Date.now() - seenMs) < WATCHDOG_STALE_MS;
        return {
            present: true,
            lastSeenAt,
            status: typeof s.status === 'string' ? s.status : null,
            recoveries: Number.isFinite(s.recoveries) ? s.recoveries : 0,
            lastRecoveryAt: typeof s.lastRecoveryAt === 'string' ? s.lastRecoveryAt : null,
            healthy,
        };
    } catch { return empty; }
}

/** The health figures that scan tables: the member and activity counts both health reads carry. */
interface HealthCounts {
    totalMembers: number; activeMemberCount: number; inactiveMemberCount: number;
    totalTransactions: number; totalPosts: number; last7Days: number; last30Days: number;
}

function countHealth(t: ReturnType<typeof getThresholds>): HealthCounts {
    // Active vs Inactive member counts (excluding genesis admin account)
    let activeMemberCount = 0;
    let inactiveMemberCount = 0;
    try {
        activeMemberCount = (db.prepare(`
            SELECT COUNT(DISTINCT m.public_key) as c 
            FROM members m 
            WHERE m.status != 'pruned' AND m.invited_by != 'genesis' AND (
                m.joined_at > datetime('now', '-${t.inactiveMemberDays} days') OR
                m.public_key IN (
                    SELECT DISTINCT from_pubkey FROM transactions WHERE timestamp > datetime('now', '-${t.inactiveMemberDays} days')
                    UNION
                    SELECT DISTINCT to_pubkey FROM transactions WHERE timestamp > datetime('now', '-${t.inactiveMemberDays} days')
                )
            )
        `).get() as any).c;
        
        inactiveMemberCount = (db.prepare(`
            SELECT COUNT(DISTINCT m.public_key) as c 
            FROM members m 
            WHERE m.status != 'pruned' AND m.invited_by != 'genesis' AND
            m.joined_at <= datetime('now', '-${t.inactiveMemberDays} days') AND
            m.public_key NOT IN (
                SELECT DISTINCT from_pubkey FROM transactions WHERE timestamp > datetime('now', '-${t.inactiveMemberDays} days')
                UNION
                SELECT DISTINCT to_pubkey FROM transactions WHERE timestamp > datetime('now', '-${t.inactiveMemberDays} days')
            )
        `).get() as any).c;
    } catch (e) { console.error('Failed to calculate member activity stats:', e); }

    // The one member count (countPeople), as Home's: the web shows this one in its status panel and Diagnostics (sweep A8).
    const totalMembers = countPeople();
    return {
        totalMembers, activeMemberCount, inactiveMemberCount,
        totalTransactions: (db.prepare(`SELECT COUNT(*) as c FROM transactions`).get() as any).c,
        totalPosts: (db.prepare(`SELECT COUNT(*) as c FROM posts WHERE status IN ('active', 'pending')`).get() as any).c,
        last7Days: (db.prepare(`SELECT COUNT(*) as c FROM transactions WHERE timestamp > datetime('now', '-7 days')`).get() as any).c,
        last30Days: (db.prepare(`SELECT COUNT(*) as c FROM transactions WHERE timestamp > datetime('now', '-30 days')`).get() as any).c,
    };
}

/** The fields both health reads share, from its counts and what is read live (config, versions, the Commons balance). */
function healthBody(counts: HealthCounts, reportCount: number, watchdog: WatchdogStatus): Omit<CommunityHealth, 'flags'> {
    const config = getLocalConfig();
    return {
        // The name alone (directoryName): getDirectoryInfo also counts the members, a scan this read threw away, and every
        // phone asks it every 30 s (members' photos are inline, so the count read them all: the global load rehearsal).
        nodeName: directoryName(),
        version: getVersion(),
        // The app reads both of these. `minAppVersion` is this node's floor — below it
        // the app says so and will not let you dismiss it. `appVersions` is what the
        // stores are publishing, looked up here so 1.1 MB of Play Store HTML is not
        // downloaded onto a phone on a metered off-grid connection to learn one number.
        // An app that names its platform gets that platform's floor here instead (routes/community.ts); one that
        // doesn't (every build before the full-screen update) gets the lower of the two, never one above its own.
        minAppVersion: getUnnamedAppFloor(),
        // From the build that has the full-screen block (apps/native/utils/force-update.ts): each phone platform's floor
        // as enforced (only once that store has the build), and whether it stops an app yet (the grace date,
        // `minAppVersionFrom`, on this node's clock). Builds before it read `minAppVersion` above, as a banner.
        minAppVersionFrom: getMinAppVersionFrom(),
        appFloors: getAppFloors(),
        appVersions: getAppStoreVersions(),
        currency: { type: config.currencyType || 'image', value: config.currencyValue || 'bean' },
        tree: { totalMembers: counts.totalMembers, maxDepth: 0, widestBranch: { callsign: 'db-optimized', children: 0 }, avgBranchSize: 0 },
        activity: {
            totalTransactions: counts.totalTransactions,
            totalPosts: counts.totalPosts,
            last7Days: counts.last7Days,
            last30Days: counts.last30Days,
            activeMemberCount: counts.activeMemberCount,
            inactiveMemberCount: counts.inactiveMemberCount,
            commonsBalance_c: COMMONS_BALANCE
        },
        reportCount,
        watchdog
    };
}

/**
 * How long GET /api/community/health may reuse its counts, the pending reports and the watchdog's file. The route is
 * public and throttle-exempt (a peer protocol read), every phone asks it every 30 s, and it ran getCommunityHealth
 * whole: eight table scans and the fraud analysis (wash trading, rings, funnels), whose flags it then threw away (DoS
 * review F4). Its floor and store versions, name and currency are read live, so a changed minimum app version reaches
 * the next phone that asks.
 */
export const PUBLIC_HEALTH_TTL_MS = 30_000;
let publicHealthCache: { at: number; counts: HealthCounts; watchdog: WatchdogStatus } | null = null;

/**
 * What GET /api/community/health answers: the health without its flags, which are admin-only, and never computed, and
 * without the pending reports' count (public-routes audit SEC-PUB-03): someone who just harassed a member could watch it
 * go up and guess they were reported. Owners and admins read it from their own routes (getCommunityHealth, alerts-summary).
 */
export function getPublicCommunityHealth(now = Date.now()): Omit<CommunityHealth, 'flags' | 'reportCount'> {
    if (!publicHealthCache || now < publicHealthCache.at || now - publicHealthCache.at >= PUBLIC_HEALTH_TTL_MS) {
        publicHealthCache = { at: now, counts: countHealth(getThresholds()), watchdog: readWatchdogStatus() };
    }
    const { reportCount: _adminsOnly, ...health } = healthBody(publicHealthCache.counts, 0, publicHealthCache.watchdog);
    return health;
}

/**
 * The public health as `reader` may read it (publicFiguresShownTo): a member reads it whole. Anyone else reads the
 * member, listing and trade totals (`tree`, `activity.totalPosts`, `activity.totalTransactions`) only with
 * `publishMembers` on; the trades over 7 and 30 days and the host watchdog's report (recoveries, the last one's time)
 * only with `publishHealth` on; and the active and inactive members only with both, because the two add up to the member
 * count. The name, version, app floors, store versions, currency and the Commons pot are everyone's: the apps read them
 * before anyone signs in (node-version-gate, force-update).
 */
export function getPublicCommunityHealthFor(reader: string | null | undefined, now = Date.now()): Partial<Omit<CommunityHealth, 'flags' | 'reportCount'>> {
    const health: Partial<Omit<CommunityHealth, 'flags' | 'reportCount'>> = getPublicCommunityHealth(now);
    const shown = publicFiguresShownTo(reader);
    if (shown.counts && shown.health) return health;
    const out = { ...health };
    const activity: Record<string, unknown> = { ...(health.activity ?? {}) };
    if (!shown.counts) {
        delete out.tree;
        delete activity.totalTransactions;
        delete activity.totalPosts;
    }
    if (!shown.health) {
        delete out.watchdog;
        delete activity.last7Days;
        delete activity.last30Days;
    }
    delete activity.activeMemberCount;
    delete activity.inactiveMemberCount;
    out.activity = activity;
    return out;
}

/**
 * The fewest members a "tight ring of mostly new accounts" (sybil_ring) can have. Two new members who trade only with each
 * other are how every community starts (Marty, 14 Nov 2026: the owner and an admin were named as a ring): a pair is no
 * ring. Two accounts moving Beans between them are the wash-trading rule's (flaggedPairs, the reciprocal flow), and each
 * partner already counts for at most PER_COUNTERPARTY_VOLUME_CAP of the other's earned credit. A ring takes a third.
 */
export const SYBIL_RING_MIN_MEMBERS = 3;

/** Whether a component of the wash analysis is a ring the owners are told about: insular, mostly new, and three or more. */
function isSybilRingFlag(d: { size: number; insularity: number; newRatio: number }): boolean {
    return d.size >= SYBIL_RING_MIN_MEMBERS && d.insularity >= 0.8 && d.newRatio >= 0.5;
}

export function getCommunityHealth(): CommunityHealth {
    const now = Date.now();
    const t = getThresholds();
    const counts = countHealth(t);

    // ========== HEALTH FLAG DETECTION ==========
    const flags: HealthFlag[] = [];
    
    // There is no check 1. Members with no trades for a while are no flag: the owner does not need a scan for it (Marty,
    // 4 Nov 2026). The count stays in `activity`; `inactiveMemberDays` still sets what that count looks back over.

    // 2. Wash Trading / Sybil Ring soft enforcement (Change 3)
    try {
        const enforcement = getWashTradingEnforcement();
        // Callsigns only for members who can appear in a flag. A healthy community has none, so
        // the common path reads no member rows at all (#673); a flagged one reads just those keys.
        const ringsToName = enforcement.clusterDetails.filter(isSybilRingFlag);
        const keysToName = new Set<string>([
            ...[...enforcement.flaggedPairs].flatMap(pairKey => pairKey.split('|')),
            ...ringsToName.flatMap(d => d.members),
        ]);
        const callsignsMap = new Map<string, string>(keysToName.size === 0 ? [] :
            (db.prepare("SELECT public_key, callsign FROM members WHERE public_key IN (SELECT value FROM json_each(?))")
                .all(JSON.stringify([...keysToName])) as any[]).map(m => [m.public_key, m.callsign]));
        for (const pairKey of enforcement.flaggedPairs) {
            const [a, b] = pairKey.split('|');
            // Skip if all involved accounts are already credit-frozen by admin
            const frozenCount = (db.prepare("SELECT COUNT(*) as cnt FROM members WHERE public_key IN (?, ?) AND credit_frozen = 1").get(a, b) as any)?.cnt || 0;
            if (frozenCount >= 2) continue;

            const callsignA = callsignsMap.get(a) || a.substring(0, 8);
            const callsignB = callsignsMap.get(b) || b.substring(0, 8);
            const details = enforcement.pairDetails.find(p => (p.a === a && p.b === b) || (p.a === b && p.b === a));
            const gross = details ? details.gross : 0;
            const r = details ? details.r : 0;
            flags.push({
                type: 'wash_trading',
                severity: 'alert',
                description: `Wash trading detected: reciprocal flow ratio ${r.toFixed(3)} < 0.15 for pair ${callsignA} ↔ ${callsignB} (gross: ${formatHundredths(gross, 'en')} Beans)`,
                members: [a, b]
            });
        }
        for (const detail of enforcement.clusterDetails) {
            if (isSybilRingFlag(detail)) {
                // Skip if all members of the ring are already credit-frozen by admin
                const placeholders = detail.members.map(() => '?').join(',');
                const frozenCount = (db.prepare(`SELECT COUNT(*) as cnt FROM members WHERE public_key IN (${placeholders}) AND credit_frozen = 1`).get(...detail.members) as any)?.cnt || 0;
                if (frozenCount >= detail.members.length) continue;

                const names = detail.members.map((m: string) => {
                    return callsignsMap.get(m) || m.substring(0, 8);
                }).join(', ');
                flags.push({
                    type: 'sybil_ring',
                    severity: 'critical',
                    description: `Suspected Sybil ring: component of ${detail.size} members with ${detail.insularity.toFixed(2)} insularity and ${(detail.newRatio * 100).toFixed(0)}% new members (${names})`,
                    members: detail.members
                });
            }
        }
    } catch (e) { console.error('Health flag check (wash trading / sybil ring) failed:', e); }

    // 3. Sybil Funnel: invitees purchasing from their inviter via marketplace
    try {
        // The sums are whole hundredths; the owner's threshold is Beans (thresholds.sybilFunnelMinAmount, fractions allowed),
        // so it is compared in hundredths, to the nearest one.
        const funnelMin_c = Math.round(t.sybilFunnelMinAmount * HUNDREDTHS_PER_BEAN);
        // Primary: completed marketplace deals where buyer was invited by seller
        const funnelRows = db.prepare(`
            SELECT
                seller.public_key as farmer_pubkey,
                seller.callsign as farmer_callsign,
                COUNT(DISTINCT mt.buyer_pubkey) as puppet_count,
                SUM(mt.amount_c) as total_funneled,
                GROUP_CONCAT(DISTINCT buyer.callsign) as puppet_names,
                GROUP_CONCAT(DISTINCT buyer.public_key) as puppet_keys
            FROM marketplace_transactions mt
            JOIN members buyer ON mt.buyer_pubkey = buyer.public_key
            JOIN members seller ON mt.seller_pubkey = seller.public_key
            WHERE buyer.invited_by = seller.public_key
              AND mt.status = 'completed'
              AND mt.created_at > datetime('now', ? || ' days')
            GROUP BY seller.public_key
            HAVING puppet_count >= ?
               AND total_funneled >= ?
        `).all(`-${t.sybilFunnelWindowDays}`, t.sybilFunnelMinInvitees, funnelMin_c) as any[];

        // Secondary: direct transfers (for Resident+ accounts that graduated past Ghost)
        const directFunnelRows = db.prepare(`
            SELECT
                inviter.public_key as farmer_pubkey,
                inviter.callsign as farmer_callsign,
                COUNT(DISTINCT txn.from_pubkey) as puppet_count,
                SUM(txn.amount_c) as total_funneled,
                GROUP_CONCAT(DISTINCT puppet.callsign) as puppet_names,
                GROUP_CONCAT(DISTINCT puppet.public_key) as puppet_keys
            FROM transactions txn
            JOIN members puppet ON txn.from_pubkey = puppet.public_key
            JOIN members inviter ON puppet.invited_by = inviter.public_key
            WHERE txn.to_pubkey = inviter.public_key
              AND txn.from_pubkey NOT LIKE 'escrow_%'
              AND txn.to_pubkey NOT LIKE 'escrow_%'
              AND txn.from_pubkey NOT LIKE 'project_%'
              AND txn.to_pubkey != 'commons'
              AND txn.from_pubkey != 'SYSTEM'
              AND txn.timestamp > datetime('now', ? || ' days')
            GROUP BY inviter.public_key
            HAVING puppet_count >= ?
               AND total_funneled >= ?
        `).all(`-${t.sybilFunnelWindowDays}`, t.sybilFunnelMinInvitees, funnelMin_c) as any[];

        // Merge & deduplicate by farmer
        const seen = new Set<string>();
        for (const row of [...funnelRows, ...directFunnelRows]) {
            if (seen.has(row.farmer_pubkey)) continue;
            seen.add(row.farmer_pubkey);

            // ⚡ Bolt: O(1) batch query to count isolated puppets instead of running 2N queries per invitee loop
            const puppetPubkeys = db.prepare(`
                SELECT public_key FROM members WHERE invited_by = ?
            `).all(row.farmer_pubkey) as { public_key: string }[];

            let isolatedPuppets = 0;
            if (puppetPubkeys.length > 0) {
                const puppetKeysJson = JSON.stringify(puppetPubkeys.map(p => p.public_key));
                const nonIsolatedCount = (db.prepare(`
                    SELECT COUNT(DISTINCT puppet) as cnt FROM (
                        SELECT buyer_pubkey as puppet FROM marketplace_transactions
                        WHERE buyer_pubkey IN (SELECT value FROM json_each(?)) AND seller_pubkey != ? AND status = 'completed'
                        UNION
                        SELECT seller_pubkey as puppet FROM marketplace_transactions
                        WHERE seller_pubkey IN (SELECT value FROM json_each(?)) AND buyer_pubkey != ? AND status = 'completed'
                        UNION
                        SELECT from_pubkey as puppet FROM transactions
                        WHERE from_pubkey IN (SELECT value FROM json_each(?)) AND to_pubkey != ?
                          AND to_pubkey NOT LIKE 'escrow_%' AND to_pubkey NOT LIKE 'project_%'
                          AND to_pubkey != 'commons' AND to_pubkey != 'SYSTEM'
                        UNION
                        SELECT to_pubkey as puppet FROM transactions
                        WHERE to_pubkey IN (SELECT value FROM json_each(?)) AND from_pubkey != ?
                          AND from_pubkey NOT LIKE 'escrow_%' AND from_pubkey NOT LIKE 'project_%'
                          AND from_pubkey != 'commons' AND from_pubkey != 'SYSTEM'
                    )
                `).get(puppetKeysJson, row.farmer_pubkey, puppetKeysJson, row.farmer_pubkey, puppetKeysJson, row.farmer_pubkey, puppetKeysJson, row.farmer_pubkey) as any)?.cnt || 0;

                isolatedPuppets = puppetPubkeys.length - nonIsolatedCount;
            }

            flags.push({
                type: 'sybil_funnel',
                severity: 'alert',
                description: `Invite funnel: ${row.puppet_count} invitees of "${row.farmer_callsign}" sent ${formatHundredths(row.total_funneled, 'en')} Beans back (${isolatedPuppets} with 0 other partners)`,
                members: [row.farmer_pubkey, ...(row.puppet_keys?.split(',') || [])]
            });
        }
    } catch (e) { console.error('Health flag check (sybil funnel) failed:', e); }

    // 4. Aggregate Credit Spike (Do Day-over-Day Growth check)
    //
    // Every read below orders by `timestamp DESC, id DESC`, never timestamp alone. system_metrics
    // timestamps are millisecond-precision strftime defaults, so two writes in the same millisecond
    // tie — and SQLite then returns an ARBITRARY one of them for `LIMIT 1`. "The latest metric"
    // silently becomes "one of the latest metrics", which is how an alert fails to fire on exactly
    // the busy node that most needs it. The table has an AUTOINCREMENT id; insertion order is the
    // tiebreak. (Found via a 15%-flaky test-backend-monitors: audit.ts records the same metric key,
    // and when its write landed in the same millisecond as the test's the spike went undetected.)
    try {
        const currentMetricRow = db.prepare(`
            SELECT metric_value FROM system_metrics 
            WHERE metric_key = 'total_negative_balance' 
            ORDER BY timestamp DESC, id DESC LIMIT 1
        `).get() as any;

        const previousMetricRow = db.prepare(`
            SELECT metric_value FROM system_metrics 
            WHERE metric_key = 'total_negative_balance' 
              AND datetime(timestamp) < datetime('now', '-23 hours')
            ORDER BY timestamp DESC, id DESC LIMIT 1
        `).get() as any;

        if (currentMetricRow && previousMetricRow) {
            const current = currentMetricRow.metric_value;
            const previous = previousMetricRow.metric_value;
            if (previous > 0) {
                const growthRatio = (current - previous) / previous;
                // The metric is whole hundredths (engine audit.ts: SUM(balance_c)), so the 500-Bean floor is beans(500).
                const absoluteGrowth = current - previous;
                if (growthRatio > 0.20 && absoluteGrowth >= beans(500)) {
                    flags.push({
                        type: 'aggregate_spike',
                        severity: 'alert',
                        description: `Aggregate credit spike: total negative balance increased by ${(growthRatio * 100).toFixed(1)}% (+${formatHundredths(absoluteGrowth, 'en')} Beans) in 24h`,
                        members: []
                    });
                }
            }
        }
    } catch (e) { console.error('Health flag check (aggregate credit spike) failed:', e); }

    // 5. New members whose credit allowance reached the line within two weeks of joining: who, from the metrics audit's last
    // cohort check (cohort_allowance_members; engine audit.ts), each with how deep, when, and what gave it. Only owners and
    // admins read flags (the admin routes; a look at one that names members is logged). About the allowance, not spending;
    // an owner's or admin's grant is never counted. The old count rows (system_metrics 'cohort_anomalies') are not read.
    try {
        const rows = db.prepare(`SELECT member_pubkey, allowance_c, counted_c, days_after_joining, parts FROM cohort_allowance_members
            ORDER BY counted_c DESC, member_pubkey ASC`).all() as { member_pubkey: string; allowance_c: number; counted_c: number; days_after_joining: number; parts: string }[];
        if (rows.length > 0) {
            const allowances: CohortAllowance[] = rows.map(r => {
                let parts: CohortAllowance['parts'] = [];
                try { const p = JSON.parse(r.parts); if (Array.isArray(p)) parts = p; } catch { /* a row that can't be read names its member with no parts */ }
                return { member: r.member_pubkey, allowance_c: r.allowance_c, counted_c: r.counted_c, daysAfterJoining: r.days_after_joining, parts };
            });
            flags.push({
                type: 'cohort_velocity',
                severity: 'warning',
                description: `${rows.length} new member${rows.length === 1 ? '' : 's'} reached a credit allowance of ${formatHundredths(-PROTOCOL_CONSTANTS.RESIDENT_THRESHOLD, 'en')} Beans or more within 14 days of joining, not counting what an owner or admin gave. This is about how much credit they may use, not what they spent.`,
                members: rows.map(r => r.member_pubkey),
                allowances,
            });
        }
    } catch (e) { console.error('Health flag check (cohort velocity) failed:', e); }

    // 6. Delinquency (Realized Loss Risk)
    try {
        const delinquentRow = db.prepare(`
            SELECT metric_value FROM system_metrics 
            WHERE metric_key = 'delinquent_accounts' 
            ORDER BY timestamp DESC, id DESC LIMIT 1
        `).get() as any;
        if (delinquentRow && delinquentRow.metric_value > 0) {
            flags.push({
                type: 'delinquency',
                severity: 'warning',
                description: `Realized loss risk: ${delinquentRow.metric_value} credit-drawn account(s) are dormant for 7+ days`,
                members: []
            });
        }
    } catch (e) { console.error('Health flag check (delinquency) failed:', e); }

    // 7. Watchdog: surface auto-recoveries from event-loop freezes (see the
    // 2026-07-18 incident) and a watchdog that has gone silent. The fleet
    // manager turns these flags into alerts automatically.
    const watchdog = readWatchdogStatus();
    try {
        if (watchdog.recoveries > 0) {
            flags.push({
                type: 'watchdog_recovery',
                severity: 'critical',
                description: `Node auto-recovered from ${watchdog.recoveries} event-loop freeze${watchdog.recoveries > 1 ? 's' : ''}${watchdog.lastRecoveryAt ? ` (last: ${watchdog.lastRecoveryAt})` : ''} — a hang recurred and the host watchdog restarted the node`,
                members: []
            });
        }
        if (watchdog.present && !watchdog.healthy) {
            flags.push({
                type: 'watchdog_down',
                severity: 'alert',
                description: `Host watchdog heartbeat is stale${watchdog.lastSeenAt ? ` (last seen ${watchdog.lastSeenAt})` : ''} — this node is currently running without freeze auto-recovery`,
                members: []
            });
        }
    } catch (e) { console.error('Health flag check (watchdog) failed:', e); }

    // 8. Stray rejected promises the process-level net caught. Each one used to end the process and drop
    // every connected member for about a minute; now the node keeps serving and this says so instead. The
    // count resets on restart, so a figure here means it happened during THIS run. The error text is
    // deliberately not repeated: `flags` carries member public keys and fraud findings and is admin-only,
    // but the detail belongs on the diagnostics screen, next to the log file that holds the stack.
    try {
        const rejections = getUnhandledRejectionSummary();
        if (rejections.count > 0) {
            flags.push({
                type: 'unhandled_rejections',
                severity: 'warning',
                description: `${rejections.count} background task${rejections.count > 1 ? 's' : ''} failed without being handled since this node last started${rejections.lastAt ? ` (last: ${rejections.lastAt})` : ''} — the node kept serving; see Diagnostics and data/unhandled-rejections.log`,
                members: []
            });
        }
    } catch (e) { console.error('Health flag check (unhandled rejections) failed:', e); }

    const { reportCount, watchdog: watchdogStatus, ...rest } = healthBody(counts, getReportCount(), watchdog);
    return { ...rest, flags, reportCount, watchdog: watchdogStatus };
}

// ===================== ADMIN CONTROLS =====================

/**
 * @deprecated Replaced by explicit node_roles. Use getFirstNodeAdminPubkey() or isNodeAdmin().
 */
export function getAdminPubkey(): string {
    const row = db.prepare("SELECT public_key FROM members WHERE invited_by = 'genesis' AND UPPER(public_key) != 'SYSTEM' AND public_key != '' AND status = 'active' ORDER BY rowid ASC LIMIT 1").get() as { public_key: string } | undefined;
    // Empty string, not 'system', when a node has no human admin. Every override site is
    // guarded via isAdminPubkey() so an empty admin key can never match an empty actor.
    return (row?.public_key && typeof row.public_key === 'string') ? row.public_key.trim() : '';
}

/**
 * Check whether a public key belongs to an active genesis administrator or holds a node admin/owner role.
 * Guards against the empty-string sentinel hazard: an empty or missing public key
 * must never match an empty getAdminPubkey() fallback.
 */
export function isAdminPubkey(publicKey: string): boolean {
    if (!publicKey || typeof publicKey !== 'string') return false;
    if (isNodeAdmin(publicKey)) return true;
    const admin = getAdminPubkey();
    return Boolean(admin && publicKey === admin);
}
/**
 * Write the status row only, with no broadcast.
 *
 * Split out because a WebSocket broadcast cannot be rolled back (review finding). `adminPruneUser` runs
 * inside a transaction that can still fail after this point, and a `profile_updated` sent from inside it
 * would tell every connected client the member was pruned while the database reverted — the clients would
 * be showing a state the node does not have, until something refreshed them.
 *
 * The row write and the announcement are therefore separate, and the prune announces after it commits. The one thing
 * asked from here is the listings' doorbell when a pause starts or ends, which only asks the apps to read again and goes
 * once the work in hand is done (ringListingDoorbell).
 */
export function setUserStatusRow(publicKey: string, status: 'active' | 'disabled' | 'pruned', by?: RoleChangeBy) {
    // An account its owner deleted stays closed, whoever asks (isDeletedByOwner). Each path that could ask answers first in
    // its own words (a reinstate vote, an admin halting a removal); this is the last line, and throws inside the caller's
    // transaction so nothing it wrote alongside stays either.
    if (status !== 'pruned' && isDeletedByOwner(publicKey)) throw new Error(OWNER_DELETED_REFUSAL);
    const was = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(publicKey) as { status: string | null } | undefined)?.status;
    // A retired empty duplicate is out of the member directory (withoutRetired) while it stays 'disabled'.
    const wasRetired = was === 'disabled' && !!db.prepare('SELECT 1 FROM retired_accounts WHERE member_pubkey = ?').get(publicKey);
    db.prepare("UPDATE members SET status=? WHERE public_key=?").run(status, publicKey);
    // Back in the member directory (GET /api/members) from a removal (a reinstate vote) or a retire (Bring back): the card
    // moved for every phone that dropped it at a whole read, so a phone's delta read (joined_at or profile_updated_at after
    // its cursor) must carry the row, as a node role's change does (node-roles.ts noteRoleChanged). Neither moved.
    if (status !== 'pruned' && (was === 'pruned' || (wasRetired && status !== 'disabled'))) {
        db.prepare('UPDATE members SET profile_updated_at = ? WHERE public_key = ?').run(new Date().toISOString(), publicKey);
    }
    // Into or out of 'active', a role holder's listed role shows or goes (node-roles.ts noteListedRoleStatus).
    if (was !== undefined && (was === 'active') !== (status === 'active')) noteListedRoleStatus(publicKey);
    // Into or out of 'pruned', the key leaves or rejoins every group chat roster they hold a row in (isNodeMember; a
    // prune keeps the group rows, so a reinstate vote brings the key back): stale, and the roster to the guests' homes.
    // A pause ('disabled') changes no roster: the account keeps every membership and its key while it lasts.
    if (was !== undefined && (was === 'pruned') !== (status === 'pruned')) markGroupEpochsStaleFor(publicKey);
    // A retired empty duplicate's mark (retired_accounts, engine/retire-duplicate.ts) holds only while the account stays
    // 'disabled' from that retire. Every way out of 'disabled' but one comes through here (Bring back, a passed unsuspend
    // or reinstate vote, Lift, a prune), so the mark goes here: a later pause is then a pause, with its own vote and its
    // own Lift, and never reads as "retired". The one, the account deleting itself, drops it too (purgeMemberSelf).
    if (status !== 'disabled') deletePlainRows('retired_accounts', 'member_pubkey = ?', publicKey);
    // A paused account's listings are off the board (engine posts.ts ENTERPRISE_ON_BOARD_SQL), and back when it is active
    // again; members_touch_board_standing moves its standing, which a phone's delta reads. Every other socket hears the
    // listings' doorbell, as for a holiday (setHolidayMode). Asked inside the caller's transaction, it goes once that is
    // done (ringListingDoorbell). A closed account's listings close with it, and its prune rings its own.
    if (status === 'disabled' && was !== 'disabled') ringListingDoorbell('post_removed');
    else if (status === 'active' && was === 'disabled') {
        ringListingDoorbell('post_updated');
        // A re-key code made while the pause held them recorded 'disabled' as the status its cancel puts back
        // (member-wizards.ts cancelRekeyCode), and a code made over it once it expires inherits that. The pause is over:
        // what a cancel puts back now is 'active', or a lifted pause would come back with no record and no end.
        db.prepare(`UPDATE rekey_requests SET prior_status = 'active', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                    WHERE old_pubkey = ? AND status IN ('pending', 'expired') AND prior_status = 'disabled'`).run(publicKey);
    }
    // A role it takes away is told to the owners (engine/node-roles.ts dropNodeRoleRow), as by whom the caller says.
    if (status !== 'active') {
        try { dropNodeRoleRow(publicKey, by ?? { how: status === 'pruned' ? 'removed from the community' : 'suspended' }); } catch { }
    }
    // Either way the owner set may have changed: an owner disabled or pruned, or one made active again.
    noteTakeoverInputsChanged(`member ${status === 'active' ? 'reactivated' : status}`);
    clearEnterpriseFloorCache();
}

export function adminSetUserStatus(publicKey: string, status: 'active' | 'disabled' | 'pruned') {
    setUserStatusRow(publicKey, status);
    broadcast({ type: 'profile_updated', publicKey });
}

/**
 * Who may freeze or unfreeze a member's whole credit line by hand (the manager's "Freeze", POST
 * /api/local/admin/users/:pubkey/freeze; Marty, 14 Nov 2026: an admin could freeze the owner and himself). Nobody their
 * own account, either way: a frozen admin can't lift it himself. Only an owner an owner (one whose role acts or is held
 * aside by a suspension, heldPrivilegedRole), either way; an admin freezes a member or another admin. The route asks
 * this of the person's own key session only (no automation token), and the phone's step-up on an owner
 * (decisions-engine adminActionNeedsOwner 'freeze'). A community vote's freeze (decisions-engine) asks none of it.
 */
export const CREDIT_FREEZE_WORDS = {
    own: word("You can't freeze or unfreeze your own account. Another owner or admin can."),
    owner: word('Only an owner can freeze or unfreeze an owner.'),
    keyOnly: word('Sign in with your own key to freeze or unfreeze a member, so it is logged in your name.'),
} as const;

export function creditFreezeRefusal(actor: string, target: string): { status: number; code: string; error: string } | null {
    const { t } = wordsFor('en');
    if (actor === target) return { status: 403, code: 'own_account', error: t(CREDIT_FREEZE_WORDS.own) };
    if (heldPrivilegedRole(target) === 'owner' && !isNodeOwner(actor)) return { status: 403, code: 'owner_only', error: t(CREDIT_FREEZE_WORDS.owner) };
    return null;
}

export function adminSetCreditFrozen(publicKey: string, frozen: boolean): boolean {
    const res = db.prepare("UPDATE members SET credit_frozen=? WHERE public_key=?").run(frozen ? 1 : 0, publicKey);
    if (res.changes === 0) return false;
    clearEnterpriseFloorCache(publicKey);
    clearEnterpriseFloorCache();
    broadcast({ type: 'profile_updated', publicKey });
    return true;
}

/**
 * Grant or revoke the treasury operator capability. Admin-only.
 * Toggling can_operate mints no beans and changes no floors. Idempotent.
 */
export function adminSetOperator(publicKey: string, granted: boolean): { ok: true } {
    // Switched on only for a member: a visitor's row keeps nothing, as a key with no row keeps nothing (getActingMember).
    // Switching it off is always allowed.
    if (!(granted ? getActingMember(publicKey) : getMember(publicKey))) throw new Error('Member not found');
    db.prepare("UPDATE members SET can_operate=? WHERE public_key=?").run(granted ? 1 : 0, publicKey);
    broadcast({ type: 'profile_updated', publicKey });
    return { ok: true };
}

/**
 * Create a community treasury — a real member account that is the Commons' trading face for an
 * enterprise: it authors the enterprise's offers/needs and settles escrow, but (unlike a person)
 * is exempt from demurrage (its held balance doesn't erode), granted a bounded credit line so it
 * can run the enterprise at a deficit (repaid by income — and only while it keeps ≥1 live Offer,
 * the "offer covenant"), and flagged is_treasury=1 so it stays out of the member directory.
 * Balance-safe: mints no beans (creditLine is a borrowing *limit*, capped at CREDIT_FLOOR_CAP). A
 * keypair is generated so an operator can load the treasury identity onto a device later; day to
 * day it is driven server-side through operator-authenticated routes.
 */
export function createTreasury(
    name: string,
    avatar: string,
    creditLine = 0,
    // #143 step 3: a federation link is created AUTOMATICALLY when a peer gains a credit cap, so there is
    // no operator present to choose a picture. The Commons card already falls back to a glyph on a blank
    // avatar, so an avatarless enterprise renders fine. Opt-in rather than dropping the guard, which stays
    // as it was for every operator-created treasury.
    // opts.workingCapitalCeiling sets Rule 7 ceiling (docs/the-commons.md §2.4).
    // Unified enterprise fields (docs/the-commons.md §2.1, Slice 3): purpose, lifecycle, goalAmount, deadlineAt, paused.
    opts: {
        systemCreated?: boolean;
        workingCapitalCeiling?: number | null;
        purpose?: string;
        lifecycle?: 'ongoing' | 'bounded';
        goalAmount?: number | null;
        deadlineAt?: string | null;
        paused?: boolean;
        publicKeyHex?: string;
        leadKeeperPubkey?: string;
        lat?: number | null;
        lng?: number | null;
        locationAuthSigner?: string;
    } = {},
): { publicKey: string } {
    const trimmed = (name || '').trim();
    if (trimmed.length < 2) throw new Error(word('Treasury name must be at least 2 characters'));
    if (!avatar && !opts.systemCreated) throw new Error(word('Treasury needs an avatar image'));
    // Bare base64 is judged by the photo rule in both routes that pass a sender's value (POST /api/treasury and
    // /api/enterprise, POST /api/local/admin/treasury); the other callers pass a bundled:// name or nothing.
    const avatarRefusal = avatarValueRefusal(avatar);
    if (avatarRefusal) throw photoRefusalError(avatarRefusal, AVATAR_FORMAT_ERROR);
    // Served by /api/avatar/<enterprise key> to anyone who asks, so it is stored without its metadata (G9a-3).
    avatar = stripImageValue(avatar);
    const incomingBytes = incomingPhotoBytes(avatar);
    if (incomingBytes > 0 && opts.leadKeeperPubkey) {
        assertMayStorePhotoBytes(opts.leadKeeperPubkey, incomingBytes);
    }
    // Same predicate as idx_members_callsign_unique (`status NOT IN ('migrated', 'pruned')`),
    // so this pre-check agrees with the index that will actually enforce it on INSERT. Under
    // the old `status!='migrated'` a pruned member's callsign still read as taken here, while
    // the index happily allowed it — a treasury name refused for a member the node has let go.
    if (db.prepare("SELECT 1 FROM members WHERE callsign_fold = ? AND status NOT IN ('migrated', 'pruned')").get(engine.foldName(trimmed))) {
        throw new Error(word('That name is already taken'));
    }
    if (opts.leadKeeperPubkey && isOperatorSwitchedOff(opts.leadKeeperPubkey)) {
        throw new Error(OPERATOR_SWITCHED_OFF_CREATE_ERROR);
    }
    // Whole hundredths: anything else is no line.
    const line = isHundredths(creditLine) ? Math.max(0, Math.min(PROTOCOL_CONSTANTS.CREDIT_FLOOR_CAP, creditLine)) : 0;
    let ceiling: number | null = null;
    if (opts.workingCapitalCeiling !== undefined && opts.workingCapitalCeiling !== null) {
        const num = Number(opts.workingCapitalCeiling);
        if (!Number.isFinite(num) || num < 0) {
            throw new Error('Working capital ceiling must be a non-negative finite number or null');
        }
        ceiling = num;
    }

    const purpose = opts.purpose || '';
    const lifecycle = opts.lifecycle || 'ongoing';
    const goalAmount = opts.goalAmount != null ? Number(opts.goalAmount) : null;
    if (!isAcceptableGoal(goalAmount)) throw new Error(GOAL_AMOUNT_ERROR);
    const deadlineAt = opts.deadlineAt || null;
    const paused = opts.paused ? 1 : 0;

    let latVal: number | null = null;
    let lngVal: number | null = null;
    if (opts.lat != null || opts.lng != null) {
        if (opts.lat == null || opts.lng == null) {
            throw new Error('Both latitude and longitude must be provided');
        }
        const lat = Number(opts.lat);
        const lng = Number(opts.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            throw new Error('Latitude and longitude must be valid numbers');
        }
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            throw new Error('Latitude must be between -90 and 90, longitude between -180 and 180');
        }
        latVal = lat;
        lngVal = lng;
    }

    let pubKeyHex = opts.publicKeyHex;
    if (!pubKeyHex) {
        const { publicKey } = crypto.generateKeyPairSync('ed25519', {
            publicKeyEncoding: { type: 'spki', format: 'pem' },
        });
        pubKeyHex = crypto.createPublicKey(publicKey).export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
    }

    db.transaction(() => {
        // invited_by/invite_code left NULL: a treasury is system-created, it has no inviter
        // (and invited_by is an FK to members — 'genesis' is not itself a member row).
        // Enterprise credit model: earned_surplus = 0, working_capital_ceiling = ceiling (docs/the-commons.md §2.4 Rules 6 & 7)
        const signerVal = opts.locationAuthSigner || opts.leadKeeperPubkey || null;
        const now = new Date().toISOString();
        db.prepare(`INSERT INTO members (public_key, callsign, joined_at, status, is_treasury, earned_credit_c, earned_surplus_c, working_capital_ceiling_c, purpose, goal_amount_c, deadline_at, lifecycle, paused, lat, lng, location_auth_signer, auth_signer, location_updated_at)
                    VALUES (?, ?, ?, 'active', 1, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(pubKeyHex, trimmed, now, line, ceiling, purpose, goalAmount, deadlineAt, lifecycle, paused, latVal, lngVal, latVal != null ? signerVal : null, latVal != null ? signerVal : null, latVal != null ? now : null);
        setMemberPhoto(db, pubKeyHex, avatar);
        db.prepare(`INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)`).run(pubKeyHex);
        if (opts.leadKeeperPubkey) {
            const bound = db.prepare(`INSERT OR IGNORE INTO treasury_operators (treasury_pubkey, member_pubkey, role, granted_at, granted_by)
                        VALUES (?, ?, 'lead', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'creator')`).run(pubKeyHex, opts.leadKeeperPubkey);
            if (bound.changes > 0) engine.keepersChanged(db, pubKeyHex);
            raiseCreatorOperatorSwitch(opts.leadKeeperPubkey, pubKeyHex);
        }
        db.prepare(`INSERT OR IGNORE INTO conversations (id, type, name, created_by, created_at)
                    VALUES (?, 'enterprise_thread', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
            .run(pubKeyHex, trimmed, opts.leadKeeperPubkey || pubKeyHex);
        // Its shop, made with it (DESIGN-shops-and-tools-fable.md §9.1): named by the enterprise, so a rename carries over
        // (engine/shops.ts). For one a member starts, who leads it; not for one the node makes for itself (a federation
        // link, the Pulse's own), which sells nothing. One the admin makes gets its shop when a keeper opens it.
        if (opts.leadKeeperPubkey) openShop(pubKeyHex);
    })();

    if (incomingBytes > 0 && opts.leadKeeperPubkey) {
        recordStoredPhotoBytes(opts.leadKeeperPubkey, incomingBytes);
    }

    clearEnterpriseFloorCache(pubKeyHex);
    ledger.initializeGenesisAccount(pubKeyHex);
    ledger.setDecayExempt(pubKeyHex);
    // The card, never the whole row: every member socket gets this (engine/members.ts registerMemberInternal).
    broadcast({ type: 'member_joined', member: publicMemberCard(getMember(pubKeyHex)!) });
    broadcast({ type: 'treasury_created', publicKey: pubKeyHex, name: trimmed });
    console.log(`🏛️ Treasury created: "${trimmed}" (${pubKeyHex.substring(0, 12)}…) creditLine=${line}`);
    return { publicKey: pubKeyHex };
}

/** The post as it stood before an admin removal: who wrote it and whether it was still live. */
type PostBeforeTakedown = { id: string; title: string | null; authorPubkey: string | null; wasLive: boolean; createdAt: string | null };
function postBeforeTakedown(postId: string): PostBeforeTakedown | null {
    const row = db.prepare('SELECT id, title, author_pubkey, active, status, created_at FROM posts WHERE id = ?').get(postId) as any;
    if (!row) return null;
    return { id: row.id, title: row.title ?? null, authorPubkey: row.author_pubkey ?? null, wasLive: row.active === 1 && row.status !== 'cancelled', createdAt: row.created_at ?? null };
}

/**
 * Remove the post, without telling anyone yet. Returns what the notices need, or null when nothing was removed.
 *
 * `onRefundShortfall` is how a removal reports that a pending trade's escrow held less than the trade row
 * said, so its buyer could not be made whole. The engine refunds what the escrow actually holds and calls
 * this; it never tops the difference up out of nothing.
 *
 * `takedown`: a moderator removed this one post, as opposed to the stale-post prune. A takedown of a live post is
 * recorded on it (`removed_by_moderator_at`), which is what auto-mute counts and what makes it not a kept post.
 */
function removePostByAdmin(postId: string, onRefundShortfall?: (s: EscrowRefundShortfall) => void, takedown = false): PostBeforeTakedown | null {
    const before = postBeforeTakedown(postId);
    // The push dispatcher is passed so an admin removing a reported EVENT tells everyone marked Going
    // that it is off (docs/events-on-the-map.md §2.5); it is a no-op for every other post type.
    const ok = adminDeletePostEngine(broadcast, postId, transfer, conservingTransaction, dispatchPushNotification, {
        // Straight off the in-memory ledger, which is what `transfer()` checks its floor against — a
        // refund capped by any other reading of the balance could still be refused, or still overdraw.
        balanceOf: (escrowAccount: string) => ledger.getAccount(escrowAccount).balance_c,
        onRefundShortfall,
    });
    if (ok && before && takedown && before.wasLive) recordModeratorRemoval(postId);
    // Removed by a person while an assistant's takedown held it: it is final now, and the sweep has nothing to do.
    if (ok) markTakedownFinal(postId);
    return ok && before ? before : null;
}

/**
 * What makes an assistant's takedown final (engine/agent-takedowns.ts sweepTakedowns). Never on a post with a pending deal, and
 * with no transfer function, so adminDeletePost has no way to move a Bean: removePostByAdmin's refund is a person's, on a
 * person's account. Never on a post with a Child safety report open either: this closes what is open, and that one waits for a
 * person. The takedown stamped the removal and told the author, so neither happens again here; an event is cancelled
 * and its goers told now, unless it ended during the hold: they heard nothing of the takedown, so it may well have gone ahead, and
 * no push says otherwise. A report filed while it was hidden closes, and its reporter hears the post was removed.
 */
function makeTakedownFinal(postId: string): boolean {
    if (hasPendingDeal(postId) || hasOpenChildSafetyReport(postId)) return false;
    const before = postBeforeTakedown(postId);
    const end = (db.prepare('SELECT event_end_at FROM posts WHERE id = ?').get(postId) as { event_end_at: string | null } | undefined)?.event_end_at;
    const ended = !!end && Date.parse(end) <= Date.now();
    if (!before || !adminDeletePostEngine(broadcast, postId, undefined, undefined, ended ? undefined : dispatchPushNotification)) return false;
    notifyPostTakedown(moderationNoticeCb, { ...before, wasLive: false }, closeOpenReportsOnPost(postId));
    return true;
}

/**
 * What makes an assistant's forum takedown final (engine/forum-takedowns.ts sweepForumTakedowns): a moderator's removal, its words
 * and photos gone. Its writer heard at the takedown, so nothing more; a report filed while it was hidden closes, and its reporter
 * hears it was removed. It counts towards the mute now, the hold being over (G3's rule, as a moderator's removal counts).
 */
function makeForumTakedownFinal(postId: string): boolean {
    const removal = forumRemovalOf(postId);
    if (!removal) return false;
    let reporters: string[] = [];
    const done = db.transaction(() => {
        if (!removeForumPostAsModerator(postId)) return false;
        reporters = closeOpenReportsOnForumPost(postId);
        return true;
    })();
    if (!done) return false;
    tellForumRemoval(moderationNoticeCb, { ...removal, wasUp: false }, reporters, null);
    evaluateAutoMute(moderationNoticeCb, removal.row.writer_pubkey);
    return true;
}

/**
 * An admin removes a post. Its author is told, in words and without naming the admin; every still-open
 * report on it is closed and its reporter told the post was removed. `reasonCategory` is one of
 * REMOVAL_REASON_LABELS' keys, or ignored.
 */
export function adminDeletePost(
    postId: string,
    opts?: { reasonCategory?: string | null; onRefundShortfall?: (s: EscrowRefundShortfall) => void },
): boolean {
    const removed = removePostByAdmin(postId, opts?.onRefundShortfall, true);
    if (!removed) return false;
    const reporters = closeOpenReportsOnPost(postId);
    notifyPostTakedown(moderationNoticeCb, removed, reporters, normaliseRemovalReason(opts?.reasonCategory));
    // The third removal in 30 days mutes its author on the global profile (G3).
    if (removed.wasLive) evaluateAutoMute(moderationNoticeCb, removed.authorPubkey);
    return true;
}

const moderationNoticeCb = {
    broadcast: (event: any, recipients?: string[], opts?: BroadcastOptions) => broadcast(event, recipients, opts),
    dispatchPushNotification: (...args: Parameters<typeof dispatchPushNotification>) => dispatchPushNotification(...args),
};

/** The refusal to suspend the node's only owner (isSoleOwner): an emergency suspension's and a report's. */
export const SOLE_OWNER_SUSPEND_REFUSAL = "The node's only owner cannot be suspended";

/**
 * Whether this member is the node's only owner: an owner, and no other owner whose role acts. An owner whose key waits on
 * a re-key code is still an owner here (engine/node-roles.ts isOwnerWaitingOnRekey): the only owner recovering a lost
 * phone is not suspended, removed or offboarded meanwhile, which would leave the node to the first admin who makes
 * themselves owner (the deciding review of #1992). The other owners are still only those who can act now.
 */
export function isSoleOwner(publicKey: string): boolean {
    if (!isNodeOwner(publicKey) && !isOwnerWaitingOnRekey(publicKey)) return false;
    // Other owners whose role acts (NODE_ROLE_ACTS): a visitor's row's owner role can't keep the node.
    const ownerCount = (db.prepare(
        `SELECT COUNT(*) as c FROM node_roles nr
         JOIN members m ON nr.member_pubkey = m.public_key
         WHERE nr.role = 'owner' AND ${NODE_ROLE_ACTS} AND nr.member_pubkey != ?`
    ).get(publicKey) as any)?.c || 0;
    return ownerCount === 0;
}

/**
 * The actor a community Decision acts as when it prunes (grace expiry, an admin speeding up a passed removal).
 * The community's vote is what authorises it, so it counts as owner level for the prune gate below.
 */
export const COMMUNITY_DECISION_ACTOR = 'system:community-decision';

/** Owner level: an owner's key, or the password (only owners hold it). */
export function isOwnerLevelActor(actor: string | null | undefined): boolean {
    if (!actor) return false;
    return actor === 'owner:password' || isNodeOwner(actor);
}

/**
 * Whether pruning this member by this actor is a change only an owner may make (assertMayPrune's condition, whoever is
 * acting): they hold or have held aside an owner or admin role, and it is neither their own leaving nor a community
 * Decision. The admin routes ask the phone's step-up on exactly this (routes/admin.ts stepUpIfOwnerOnly).
 */
export function pruneNeedsOwner(publicKey: string, actor: string): boolean {
    return !!heldPrivilegedRole(publicKey) && actor !== publicKey && actor !== COMMUNITY_DECISION_ACTOR;
}

/**
 * What a removal an admin makes is answered where the community votes (removal by vote S3: scratch/fable-design/
 * DESIGN-removal-by-vote-fable.md §2 row 1, §10 Q4): removing a member is the community's vote, and the admins' act is the
 * pause that opens it. The operator's own words, to the owners and admins (routes/admin.ts, the manager).
 */
export const REMOVAL_IS_THE_VOTE = "Removing a member is the community's vote here. Pause them instead: that opens the vote, and the community decides.";
/**
 * The same refusal for an owner or an admin (heldPrivilegedRole, a role a pause holds aside included). No vote removes one
 * (decisions-engine NODE_OPERATOR_EFFECTS, docs/the-commons.md §3.8), so a pause would only park them until its vote closes:
 * an owner takes the role away first, and then they are a member like any other (design §2 row 9; review 4397436971).
 */
export const REMOVAL_OF_A_ROLE_HOLDER = "Removing a member is the community's vote here, and no vote removes an owner or admin of this community's server. "
    + 'An owner can take that role away first; after that, they are a member like any other, and pausing them opens the vote.';
/** The `code` a refusal of a removal or an offboarding answers with where the community votes. */
export const REMOVAL_IS_THE_VOTE_CODE = 'removal_is_the_vote';

/**
 * How a removal reaches adminPruneUser, for the rule where the community votes (removalVoteRefusal). Each way but the first
 * is let through only on its own condition, checked there, never on the caller's word:
 *  - 'direct': an admin's own removal (Prune, a burst's removal, the offboarding wizard where votes are off);
 *  - 'owner-branch': an owner's prune branch (adminPruneBranch), the one exception kept until the branch vote (slice S5;
 *    design §10 Q5), by an owner-level actor only, and for a branch of more than one member (branchPruneDoor);
 *  - 'settles-removal': the offboarding wizard settling a removal the community voted for (§2 row 5, Q6), only while one
 *    waits out its grace window for this member (member-wizards.ts executeOffboard).
 */
export type PruneDoor = 'direct' | 'owner-branch' | 'settles-removal';

/**
 * The removal waiting out its grace window for this member, if there is one: one the community voted for, or, too few being
 * able to vote, one an owner decided (`decidedByOwner`, decisions-engine ownerDecideTooFew; removal by vote S6), which no
 * vote passed, so nothing may say the community voted for it.
 */
export function removalInGraceOf(publicKey: string): { id: string; gracePeriodEndsAt: string | null; decidedByOwner: boolean } | null {
    // A branch's vote names its accounts in its params, not its subject (decisions-engine pauseBranch, namesMemberSql).
    const row = db.prepare(`
        SELECT id, grace_period_ends_at, owner_decision_carried_at FROM decisions d
        WHERE (d.subject = @pk OR (d.subject IS NULL AND EXISTS (
                SELECT 1 FROM json_each(CASE WHEN json_valid(d.params) THEN d.params ELSE '{}' END, '$.branch') bm
                WHERE json_extract(bm.value, '$.pubkey') = @pk)))
          AND d.effect = 'remove_member' AND d.status = 'execution_pending_grace'
        ORDER BY d.created_at DESC LIMIT 1
    `).get({ pk: publicKey }) as { id: string; grace_period_ends_at: string | null; owner_decision_carried_at: string | null } | undefined;
    return row ? { id: row.id, gracePeriodEndsAt: row.grace_period_ends_at, decidedByOwner: !!row.owner_decision_carried_at } : null;
}

/**
 * Why this removal may not be made here, or null (removal by vote S3). Where the community votes (the `decisions` switch),
 * only its vote removes a member: the vote carries it out as COMMUNITY_DECISION_ACTOR, at the end of the grace window or
 * when an admin speeds it up. Nobody else removes a member there, an owner and the password included (Q4), but for the
 * member's own leaving and the two ways PruneDoor names. With the switch off (the global node, or an operator who turned
 * votes off: Q11) the admins remove members, as before. The routes ask it before an owner's fresh proof is spent.
 */
export function removalVoteRefusal(publicKey: string, actor: string, door: PruneDoor = 'direct'): string | null {
    if (!getProfileSwitches().decisions) return null;
    if (actor === COMMUNITY_DECISION_ACTOR || actor === publicKey) return null;
    // A row stored under another spelling of a key is no member's account: nobody can sign for it, and the wizards send an
    // operator to Prune it (member-wizards.ts MISSPELT_ROW_ERROR). Removing it removes nobody.
    if (!isMemberKeySpelling(publicKey)) return null;
    if (door === 'owner-branch' && isOwnerLevelActor(actor)) return null;
    if (door === 'settles-removal' && removalInGraceOf(publicKey)) return null;
    return heldPrivilegedRole(publicKey) ? REMOVAL_OF_A_ROLE_HOLDER : REMOVAL_IS_THE_VOTE;
}

/**
 * Where the community votes, only its vote removes a member (removalVoteRefusal, 400 in words). Then node_roles: only an
 * owner may grant (so only an owner may take away) an owner or admin role, and pruning takes it away for good. A plain
 * admin gets a 403. Leaving yourself and a community Decision are allowed.
 */
export function assertMayPrune(publicKey: string, actor: string, door: PruneDoor = 'direct'): void {
    const refusal = removalVoteRefusal(publicKey, actor, door);
    if (refusal) {
        const err: any = new Error(refusal);
        err.status = 400;
        err.code = REMOVAL_IS_THE_VOTE_CODE;
        throw err;
    }
    const role = heldPrivilegedRole(publicKey);
    if (!role || actor === publicKey || actor === COMMUNITY_DECISION_ACTOR || isOwnerLevelActor(actor)) return;
    // Not "propose a Decision instead": no community vote removes an owner or an admin (decisions-engine NODE_OPERATOR_EFFECTS).
    const err: any = new Error(`Only an owner can remove ${role === 'owner' ? 'an owner' : 'an admin'}`);
    err.status = 403;
    throw err;
}

/**
 * The posts a closed account (adminPruneUser, purgeMemberSelf) leaves behind, as SQL lists. A post's status is one of
 * active, pending (a deal in escrow), paused, completed and cancelled. The last two are where a post ends; each of the
 * first three can come back up (pending when its deal is cancelled, paused when its author resumes it), so the account's
 * posts in those are cancelled, and its open or paused polls closed with their votes kept and their typed answers gone
 * (engine/poll-other.ts pollWordsGoWithThePoll). Paused was missed until 4109713263: its author, removed or self-deleted, put
 * it back up and moved it.
 */
const PRUNE_CLOSES_POSTS_IN = "('active', 'pending', 'paused')";
const POLLS_A_PRUNE_CLOSES = "('active', 'paused')";

/**
 * `actor` is the authenticated admin actor (a pubkey or 'owner:password'), the member themselves, or
 * COMMUNITY_DECISION_ACTOR — never one read from a request body. `door` is how the removal comes here (PruneDoor): where
 * the community votes, only its vote removes a member (assertMayPrune).
 */
export function adminPruneUser(publicKey: string, actor: string, door: PruneDoor = 'direct') {
    if (isSoleOwner(publicKey)) {
        throw new Error('Cannot prune the sole node owner; appoint another owner first');
    }
    assertMayPrune(publicKey, actor, door);

    // `conservingTransaction`, not a bare `db.transaction` (review finding). Both branches below mutate the
    // in-memory ledger and the COMMONS_BALANCE global as well as the rows, and two statements run AFTER
    // them — `adminSetUserStatus` and the posts cancellation. If either throws, SQLite rolls the rows back
    // and memory would keep the write-off or the confiscation: a permanent split between the two, and the
    // next persistCommonsBalance() would make the wrong figure durable. Reachable, not theoretical —
    // adminPruneBranch drives this recursively over a whole invite subtree.
    conservingTransaction(() => {
        // Their standing deals end at once (engine/standing-deals.ts): nothing more is held for or from them. A period still
        // held stays for the other side to close, as every open deal of a removed member does.
        endStandingDealsOf(publicKey);
        // Their bills end (engine/bills.ts): the ones they sent are withdrawn, the ones waiting on them expire. None holds Beans.
        endBillsOf(publicKey);
        const account = ledger.getAccount(publicKey);
        const balance = account.balance_c;

        // #124. These used to go through `transfer(..., 'COMMONS_POOL', ...)`, which moves the COMMONS_POOL
        // *account* — only the persisted shadow of the `COMMONS_BALANCE` global, rewritten from that global
        // after every transfer. So the confiscation was discarded and the write-off was funded from nowhere,
        // minting beans. Both directions broke conservation; only the direction differed.
        //
        // `allowDeficit` on the write-off is required by the documented Solvency Rule
        // (docs/commons-pool-transparency.md): "to delete the account and maintain the zero-sum invariant,
        // the community must pay off the debt". So a prune must ALWAYS balance the books, even when the pot
        // is empty — that document names an empty pot as a threat to balance, not a reason to refuse. A
        // negative Commons is the honest record of a community that has written off more than it collected,
        // and the network still sums to zero, which is the invariant that matters.
        // Memos carry the SHORT pubkey: these rows surface in activity feeds and the CSV audit export,
        // where a 64-character hex string wraps and buries the sentence. Nothing is lost — the full key is
        // already the row's `from_pubkey`/`to_pubkey`, which is what any audit actually joins on.
        const who = publicKey.slice(0, 8);
        if (balance < 0) {
            const D = Math.abs(balance);
            payFromCommons(publicKey, D, `Settle bad debt for pruned user: ${who}`, { allowDeficit: true });
        } else if (balance > 0) {
            // THROW on refusal. The prune below marks the member 'pruned' and anonymises the row; if the
            // confiscation quietly returned null the account would keep its balance with nobody able to
            // reach it, and the network would stop summing to zero — the precise invariant the comment
            // above says a prune must always preserve. We are inside a conservingTransaction.
            const confiscated = moveToCommons(publicKey, balance, `Confiscate credit for pruned user: ${who}`,
                { allowMemberDebit: true });
            if (!confiscated) throw new Error(`Could not confiscate the balance of ${who} — prune aborted`);
        }

        // `setUserStatusRow`, not `adminSetUserStatus` — the latter broadcasts, and a broadcast cannot be
        // rolled back. The posts UPDATE below can still fail, so announcing from in here would tell every
        // client the member was pruned while the database reverted.
        setUserStatusRow(publicKey, 'pruned', { actor, how: 'removed from the community' });
        // Removed within a day of joining through the open door: their network asks the most door work for 7 days from
        // the join (engine/door-signal.ts). Local, and nothing happens for anyone else.
        noteRemovedNewcomer(publicKey);
        // A person's coarse area (G4) goes too: a pruned account can't sign the request that clears it.
        db.prepare('UPDATE members SET area_lat = NULL, area_lng = NULL, area_updated_at = NULL WHERE public_key = ? AND area_lat IS NOT NULL').run(publicKey);
        // Every post that could come back (PRUNE_CLOSES_POSTS_IN): a paused one too, or its author could put it back up
        // and move it (4109713263). The cancel now stamps updated_at, as the poll close does, so it replicates.
        db.prepare(`UPDATE posts SET status='completed', active=0, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE author_pubkey=? AND type='poll' AND status IN ${POLLS_A_PRUNE_CLOSES}`).run(publicKey);
        db.prepare(`UPDATE posts SET status='cancelled', active=0, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE author_pubkey=? AND status IN ${PRUNE_CLOSES_POSTS_IN}`).run(publicKey);
        // Same scrub as purgeMemberSelf, and it has to happen here rather than being left to the
        // member: a pruned account can no longer sign a request, deleteChannel is owner-scoped, and
        // there is no admin route for it — so anything left behind stays on every mirror and backup
        // permanently, with nobody able to remove it.
        const prunedAt = new Date().toISOString();
        scrubChannelRows({ ownerPubkey: publicKey }, prunedAt);
        scrubPulseItems({ ownerPubkey: publicKey }, prunedAt);
        // The node role went with setUserStatusRow above, told once; the one a suspension held aside goes here.
        deletePlainRows('suspended_node_roles', 'member_pubkey = ?', publicKey);
        // A badge an admin gave them (engine/badges.ts), with a tombstone so a standby drops it too.
        deletePlainRows('member_badges', 'member_pubkey = ?', publicKey);
        // Their groups' chats are locked to a roster they are no longer in: the next line waits for a rotation (§2.3).
        markGroupEpochsStaleFor(publicKey);
        // Their phones, with a tombstone each, so a standby drops them too (a plain table, design G4).
        deletePlainRows('push_tokens', 'public_key = ?', publicKey);
        // A pruned account can't sign the request that removes a place watch (G5), and must hear nothing from one.
        dropPlaceWatches(publicKey);
        // What they wrote when they asked to join (G6) goes with them; the record of the knock stays.
        scrubKnocksOf(publicKey);
        // Their asks that an admin invite someone go whole, with a tombstone each (engine/invite-asks.ts).
        deletePlainRows('invite_asks', 'asker_pubkey = ?', publicKey);
        // And their suggestions of Local knowledge, those photos and their "This helped" taps (engine/knowledge-drafts.ts); the
        // pages already showing are cancelled with all their posts.
        dropKnowledgeOf(publicKey);
        // Their forum posts blanked as markers, the topics they started with them, their photos and earlier wordings deleted
        // (engine/forum.ts): taken down with their listings.
        dropForumOf(publicKey);
        // The moderation notices kept for them, and their pushes' details: nobody can read them now (engine/kept-notices.ts,
        // engine/push-notices.ts).
        dropKeptNoticesOf(publicKey);
        dropPushNoticesOf(publicKey);
        // Their block list: nobody can read it or change it now (engine/member-blocks.ts). The lists that block them are
        // their owners' and stay.
        dropBlocksOf(publicKey);
        // Their tools' private copies, tombstoned: nobody can read them now (engine/tool-state.ts). Their phone keeps its own.
        dropToolStateOf(publicKey);
        // And their shop, with a tombstone; their listings name it no more (engine/shops.ts).
        dropShopOf(publicKey);
        // The lines and conversations kept for them alone (engine/withheld-lines.ts): nobody can read them now.
        dropWithheldOf(publicKey);
        // The message requests they made, and the ones waiting for them, with a tombstone each; one of theirs nobody accepted,
        // in a real conversation, is ignored instead, so it never becomes an ordinary chat (engine/dm-requests.ts).
        dropRequestsOf(publicKey);
        // Any limit on sending them, with a tombstone each (engine/request-limits.ts).
        dropRequestLimitsOf(publicKey);
        // And the notes on Beans they sent to someone who had blocked them (engine/withheld-notes.ts). Their rows stay.
        dropWithheldNotesOf(publicKey);
        // Their confirmation against the names list is revoked, and they no longer count as holding its key (engine/names-list.ts).
        dropNamesListHoldOf(publicKey, 'removed', balance);
        // Their locked contacts list (engine/contact-copies.ts), with a tombstone: their devices and other communities keep theirs.
        dropContactCopyOf(publicKey);
        // Any budget to vouch from stops, and the room they held is stamped with the debt the Commons paid (engine/vouchers.ts):
        // the Commons' row above is the record, unchanged; this never throws.
        vouchingOnDeparture(publicKey, actor, balance);
    });
    // Both announcements happen only once the transaction has committed.
    broadcast({ type: 'profile_updated', publicKey });
    broadcast({ type: 'user_pruned', publicKey });
    // Their listings, cancelled above, leave the board. A community removal (decisions-engine tickDecisions) comes here.
    ringListingDoorbell('post_removed');
}

/**
 * Delete account (#99): the key's owner permanently erases their account on this node, provided no deal of theirs is in
 * escrow and no payment between communities is in flight. The route takes the key from the signature, never the body.
 *
 * One rule for three kinds of row (Marty's card removed-member-delete, 2026-09-27: "Erase their profile"; the director's
 * call for a visitor's row):
 * - a member's own account, which closes ('pruned');
 * - an account the community closed (adminPruneUser: an admin, or a `remove_member` vote). The removal kept the profile so
 *   a vote could bring it back; its owner deleting it erases that profile the same way. Their sign-in account is not
 *   freed (below), and the key stays refused (the signature middleware lets it sign this route alone);
 * - a visitor's row (a key a member messaged or paid, or a member of another community): its generated name goes, and the
 *   Beans it holds go to the Commons, as a member's do.
 * Each is marked deleted by its owner (members.deleted_by_owner_at, isDeletedByOwner): nothing brings it back, no
 * reinstate vote and no admin path. They rejoin with a new invite, under a new key. Asking again changes nothing and is
 * answered as before.
 *
 * Atomically:
 * 1. Validates no active escrows as buyer or seller, and no settlement in flight.
 * 2. Settles positive or negative balance with COMMONS_POOL (a removal already settled it: then nothing moves).
 * 3. Anonymizes the profile (callsign -> 'Deleted Member', removes avatar, bio, archetype, contact, coarse area) and marks
 *    it deleted by its owner.
 * 4. Closes its open and paused polls, and cancels every other post that could come back (active, pending, paused). Every
 *    post but a poll, whatever its status, then loses its title, description, photos and place (engine/post-scrub.ts).
 *    Every line it wrote in a chat becomes a tombstone, and the photos it sent go (engine/message-tombstone.ts). So does
 *    its reply to the case on each vote on removing it, open or closed (decisions-engine.ts eraseRepliesOf).
 * 5. Purges push tokens, recovery copies, friend links, preferences, and recovery state.
 * 6. Writes tombstones for delta-sync replication.
 * 7. Leaves each enterprise they keep as a keeper who steps down does (keeperLeaves): a lead's place goes to the
 *    longest-serving active keeper, or the enterprise pauses with nobody left. Closes the keeper changes naming them.
 * 8. Takes their name and key out of this server's log (system_logs): each reads "a deleted member" (logger.ts).
 * Once it has committed, empties the WAL, which still holds what the transaction replaced (db/wal-truncate.ts), and
 * deletes the objects of the photos it removed. Their profile picture was a value in their row, never a stored object,
 * so it went with the row. Snapshots and backups made before keep all of it until they go (services/snapshot-scheduler.ts).
 */
export function purgeMemberSelf(publicKey: string): { ok: boolean; message: string } {
    // Any row the key has here: a member's, a closed one, or a visitor's. A key with no row has no account to delete.
    const member = getMember(publicKey);
    if (!member) {
        throw new Error(word('Member not found'));
    }
    if (isDeletedByOwner(publicKey)) {
        return { ok: true, message: 'Account is already pruned' };
    }
    // Closed by the community (or, on a row from before deleted_by_owner_at, by its owner): the profile a removal keeps.
    const closed = member.status === 'pruned';

    if (isNodeOwner(publicKey)) {
        const ownerCount = (db.prepare(
            `SELECT COUNT(*) as c FROM node_roles nr
             JOIN members m ON nr.member_pubkey = m.public_key
             WHERE nr.role = 'owner' AND ${NODE_ROLE_ACTS} AND nr.member_pubkey != ?`
        ).get(publicKey) as any)?.c || 0;
        if (ownerCount === 0) {
            throw new Error(word('Cannot purge the sole node owner; appoint another owner first'));
        }
    }

    // The guards, before the transaction: a refusal thrown inside conservingTransaction is taken for a possible
    // conservation breach and rebuilds the ledger. Nothing can slip in between (better-sqlite3 is synchronous).
    // 1. Guard against active or pending escrows (as buyer or seller)
    const activeEscrows = db.prepare(`
        SELECT COUNT(*) as c FROM marketplace_transactions
        WHERE (buyer_pubkey = ? OR seller_pubkey = ?)
          AND status IN ('requested', 'pending')
    `).get(publicKey, publicKey) as any;

    if (activeEscrows && activeEscrows.c > 0) {
        // A closed account can't complete or cancel the deal itself (the middleware refuses its key): say who can.
        throw new Error(closed ? CLOSED_ACCOUNT_DEAL_UNDER_WAY
            : word("You can't delete your account while you have a deal under way or a request waiting for an answer. Finish or cancel it first."));
    }

    // 2. Guard against in-flight cross-node settlements
    const activeSettlements = db.prepare(`
        SELECT COUNT(*) as c FROM settlements
        WHERE (buyer_pubkey = ? OR seller_pubkey = ?)
          AND state IN ('escrowed', 'reserved', 'committed', 'held')
    `).get(publicKey, publicKey) as any;

    if (activeSettlements && activeSettlements.c > 0) {
        throw new Error(closed ? CLOSED_ACCOUNT_DEAL_UNDER_WAY
            : 'Cannot delete account while you have cross-node settlements in flight. Please wait for pending settlements to finalize.');
    }

    // The enterprises they leave (step 7), announced once the transaction has committed.
    const leftEnterprises: { enterprise: string; promoted: string | null }[] = [];
    // The votes whose reply to the case went with them (step 4), announced then too.
    const repliesErased: string[] = [];
    // Atomically settle balance, anonymize profile, cancel listings, and purge personal records
    conservingTransaction(() => {
        // Their standing deals end (engine/standing-deals.ts): the guard above already refused while a period is held.
        endStandingDealsOf(publicKey);
        // Their bills end (engine/bills.ts): the ones they sent are withdrawn, the ones waiting on them expire.
        endBillsOf(publicKey);
        // 3. Settle balance with Commons Pool. A removal settled it already, so a closed account's is 0 and nothing moves.
        const account = ledger.getAccount(publicKey);
        const balance = account.balance_c;
        const who = publicKey.slice(0, 8);

        if (balance < 0) {
            const D = Math.abs(balance);
            payFromCommons(publicKey, D, `Settle bad debt for self-purged user: ${who}`, { allowDeficit: true });
        } else if (balance > 0) {
            // Same as adminPruneUser: an ignored refusal strands the balance on an anonymised account.
            const returned = moveToCommons(publicKey, balance, `Return balance to Commons for self-purged user: ${who}`, { allowMemberDebit: true });
            if (!returned) throw new Error('Could not return your balance to the Commons — account deletion aborted');
        }

        const now = new Date().toISOString();

        // 4. Anonymize member record and reset privileges
        // The photo first: its writer stamps the row, and the UPDATE below sets the stamp this deletion is.
        setMemberPhoto(db, publicKey, null);
        db.prepare(`
            UPDATE members 
            SET status = 'pruned',
                callsign = 'Deleted Member',
                bio = NULL,
                contact_value = NULL,
                contact_visibility = NULL,
                archetype = NULL,
                can_operate = 0,
                credit_frozen = 0,
                area_lat = NULL,
                area_lng = NULL,
                area_updated_at = NULL,
                deleted_by_owner_at = ?,
                profile_updated_at = ?,
                updated_at = ?
            WHERE public_key = ?
        `).run(now, now, now, publicKey);
        // The activity feed's own copies of their name (its join line, a ruling's other party): every other line reads it
        // from the row above.
        renameMemberInActivity(publicKey, 'Deleted Member');

        // 5. Close open polls immediately, retaining votes; cancel every other post that could come back (as adminPruneUser)
        db.prepare(`
            UPDATE posts 
            SET status = 'completed', 
                active = 0, 
                updated_at = ? 
            WHERE author_pubkey = ? AND type = 'poll' AND status IN ${POLLS_A_PRUNE_CLOSES}
        `).run(now, publicKey);
        db.prepare(`
            UPDATE posts
            SET status = 'cancelled',
                active = 0,
                updated_at = ?
            WHERE author_pubkey = ? AND status IN ${PRUNE_CLOSES_POSTS_IN}
        `).run(now, publicKey);
        // Then every post they wrote but a poll, whatever its status, loses its words, photos and place (report C14,
        // engine/post-scrub.ts). Not in a try, as deleteAllShares below: a post left behind would keep what they wrote.
        scrubPostsOf(publicKey, now);
        // And what they typed on an open vote, where the vote says which line it was. An anonymous poll's can't be found.
        dropOpenVoteWordsOf(publicKey, now);
        // And every line they wrote, in a group's, an enterprise's or an event's chat and their half of each DM, reads
        // "This message was deleted", with the photos they sent gone (data-at-rest report F1, engine/message-tombstone.ts).
        // Not in a try either, for the same reason.
        blankMessagesOf(publicKey);
        // And each of those lines in a group with guests from other communities is taken down for them too: no copy still
        // queued for their communities goes, and each is told, as at their own delete (engine/group-guests.ts takeDownLinesOf).
        takeDownLinesOf(publicKey);
        // And their reply to the case on each vote on removing them, open or closed, which every member reads beside it
        // (decisions-engine.ts eraseRepliesOf). Not in a try either.
        repliesErased.push(...eraseRepliesOf(publicKey, now));

        // 6. Purge private device tokens, communication links, and recovery metadata. The plain tables' rows (design G4)
        // with a tombstone each, so a standby drops them too.
        deletePlainRows('push_tokens', 'public_key = ?', publicKey);
        deletePlainRows('member_badges', 'member_pubkey = ?', publicKey);
        // A retired empty duplicate may delete itself (https-server.ts isOwnDeleteAccount): its mark goes too, as
        // setUserStatusRow drops it on every other way out of 'disabled' (this one writes 'pruned' itself, above).
        deletePlainRows('retired_accounts', 'member_pubkey = ?', publicKey);
        dropPlaceWatches(publicKey);
        scrubKnocksOf(publicKey);
        deletePlainRows('invite_asks', 'asker_pubkey = ?', publicKey);
        dropKnowledgeOf(publicKey);
        dropForumOf(publicKey);
        dropKeptNoticesOf(publicKey);
        dropPushNoticesOf(publicKey);
        // Their block list goes with the profile, under one tombstone for the list, so a standby deletes it too (engine/member-blocks.ts).
        dropBlocksOf(publicKey);
        // And their tools' private copies, a tombstone each (engine/tool-state.ts).
        dropToolStateOf(publicKey);
        // And their shop, with a tombstone; their listings name it no more (engine/shops.ts).
        dropShopOf(publicKey);
        // And what they sent to someone who had blocked them, kept for them alone (engine/withheld-lines.ts). Never copied.
        dropWithheldOf(publicKey);
        // And their message requests, made or waiting for them, a tombstone each; one of theirs nobody accepted, in a real
        // conversation, is ignored instead, so it never becomes an ordinary chat (engine/dm-requests.ts).
        dropRequestsOf(publicKey);
        // Any limit on sending them, with a tombstone each (engine/request-limits.ts).
        dropRequestLimitsOf(publicKey);
        // And the notes on Beans they sent to such a person (engine/withheld-notes.ts). Never copied either.
        dropWithheldNotesOf(publicKey);
        try { db.prepare("DELETE FROM member_preferences WHERE public_key = ?").run(publicKey); } catch { }
        deletePlainRows('chat_mutes', 'member_pubkey = ?', publicKey);
        deletePlainRows('thread_read_cursors', 'member_pubkey = ?', publicKey);
        // Their groups' chats are locked to a roster they have left: the next line waits for a member to rotate (§2.3).
        markGroupEpochsStaleFor(publicKey);
        // Channels are tombstoned rather than deleted, and their links are cleared with them: the
        // row has to survive so the removal replicates to the backup, but a member who has just
        // erased their profile should not leave their Instagram handle behind on a mirror.
        try {
            scrubChannelRows({ ownerPubkey: publicKey }, now);
            scrubPulseItems({ ownerPubkey: publicKey }, now);
        } catch { }
        // Through deleteAllShares, which writes the tombstone that deletes them on a standby too. Not in a try: a copy left
        // behind here would still bring the deleted account back, so a failure fails the deletion instead.
        deleteAllShares(publicKey);
        // And their community copy (engine/community-copy.ts), with its tombstone: the same reason, not in a try either.
        deleteCommunityCopy(publicKey);
        try {
            // By the owner each row names, which a server that took over has too (its sessions stay each server's own), and
            // by their sessions here, for a row made before rows named their owner.
            deletePlainRows('recovery_releases', 'owner_pubkey = ? OR collection_id IN (SELECT id FROM recovery_collections WHERE owner_pubkey = ?)', publicKey, publicKey);
            db.prepare("DELETE FROM recovery_collections WHERE owner_pubkey = ?").run(publicKey);
        } catch { }
        // A member who deletes their own account frees the sign-in account they joined with through the open door,
        // so it can join again; the join itself stays on record and still counts for its address. Not while
        // suspended or disabled (the signature middleware lets them sign this route), or deleting the account
        // would be a way out of the sanction with the same sign-in; never on adminPruneUser, so a member the
        // community removed cannot walk straight back in (engine/open-join.ts); and so not when that member deletes
        // the account afterwards either, nor for a visitor's row, which joined through no door.
        if (!closed && member.status !== 'suspended' && member.status !== 'disabled' && !isVisitorKey(publicKey)) {
            releaseOpenJoin(publicKey);
            // With their connection label goes every record of a burst action that names them (engine/burst-cleanup.ts).
            forgetBurstActionsOf(publicKey);
        }
        // Their posts leave what an assistant took down, whatever else their leaving keeps (engine/agent-takedowns.ts).
        if (!closed) forgetTakedownsOf(publicKey);
        try {
            const existingFriends = db.prepare("SELECT owner_pubkey, friend_pubkey FROM friends WHERE owner_pubkey = ? OR friend_pubkey = ?").all(publicKey, publicKey) as { owner_pubkey: string; friend_pubkey: string }[];
            for (const f of existingFriends) {
                try { writeTombstone('friends', `${f.owner_pubkey}|${f.friend_pubkey}`); } catch { }
            }
            db.prepare("DELETE FROM friends WHERE owner_pubkey = ? OR friend_pubkey = ?").run(publicKey, publicKey);
        } catch { }
        // Every keeper change still waiting that names them, as the keeper added or removed or as the lead who made it, in
        // any enterprise: it closes now rather than landing on a deleted account or failing days later.
        const pendingIn = db.prepare(`SELECT DISTINCT enterprise_pubkey FROM enterprise_keeper_changes
                                      WHERE status = 'pending' AND (member_pubkey = ? OR proposed_by = ?)`).all(publicKey, publicKey) as { enterprise_pubkey: string }[];
        for (const { enterprise_pubkey } of pendingIn) closePendingKeeperChangesFor(enterprise_pubkey, publicKey, 'They deleted their account');
        // Each enterprise they keep, left the way a keeper leaves one (keeperLeaves: step down, an admin's unbind), never by
        // a bare DELETE of their bindings (4113694084). That left a lead's enterprise with no lead and no way to choose one:
        // succession needs a lead to replace, a remove_lead_keeper Decision a lead to remove, and an admin binds only
        // keepers. Now the longest-serving active keeper takes the lead, or the enterprise pauses with nobody left; their
        // pledge is settled as when they step down. No Beans move: an enterprise's stay the enterprise's. Not in a try, as
        // deleteAllShares above.
        const kept = db.prepare("SELECT treasury_pubkey FROM treasury_operators WHERE member_pubkey = ?").all(publicKey) as { treasury_pubkey: string }[];
        for (const { treasury_pubkey } of kept) {
            const { promoted } = keeperLeaves(treasury_pubkey, publicKey, publicKey);
            leftEnterprises.push({ enterprise: treasury_pubkey, promoted });
        }
        // An enterprise's own key deleting it: its keepers' bindings go with it.
        try {
            if (db.prepare("DELETE FROM treasury_operators WHERE treasury_pubkey = ?").run(publicKey).changes > 0) engine.keepersChanged(db, publicKey);
        } catch { }
        try { dropNodeRoleRow(publicKey, { actor: publicKey, how: 'by deleting their own account' }); } catch { }
        // The same line `adminPruneUser` carries, and for the same reason. A SUSPENDED member's node
        // role is not in node_roles at all — the suspension parked it in `suspended_node_roles`, to be
        // given back if the community does not keep the suspension — and the request-signing middleware
        // does not check `members.status`, so a suspended member can still sign this route. Without this,
        // a suspended owner who deletes their account leaves an `owner` row naming a member who has been
        // anonymized and can never be reinstated: `nodeHasOwner()` would report an owner forever on a
        // node that genuinely has none, and the admin-key bootstrap it guards would be blocked for good
        // (#1006 review). Removing the member outright removes what was being held for them.
        deletePlainRows('suspended_node_roles', 'member_pubkey = ?', publicKey);
        // Their confirmation against the names list is revoked, and they no longer count as holding its key (engine/names-list.ts).
        // The entry an admin keeps is the community's record, not theirs: an admin deletes it.
        dropNamesListHoldOf(publicKey, 'account_deleted', balance);
        // Their locked contacts list (engine/contact-copies.ts), with a tombstone.
        dropContactCopyOf(publicKey);
        // As adminPruneUser: a budget stops, and the room they held is stamped with the debt the Commons paid (never throws).
        vouchingOnDeparture(publicKey, publicKey, balance);
        // 8. Last, so a line logged above is caught too: their name and key out of this server's log, as "a deleted member"
        // (data-at-rest report F5, logger.ts scrubMemberFromLogs). With the keys a re-key replaced, which a re-key's
        // line names. Not in a try, as deleteAllShares above: a line left behind would keep their name.
        const formerKeys = (db.prepare(`
            WITH RECURSIVE replaced(k) AS (
                SELECT public_key FROM invalidated_keys WHERE rekeyed_to = ? COLLATE NOCASE
                UNION SELECT i.public_key FROM invalidated_keys i JOIN replaced r ON i.rekeyed_to = r.k COLLATE NOCASE
            ) SELECT k FROM replaced`).all(publicKey) as { k: string }[]).map((r) => r.k);
        // Their name and keys out of the push notices kept for the people they wrote to, too (engine/push-notices.ts).
        neutralisePushNoticesNaming(member.callsign, [publicKey, ...formerKeys], publicKey);
        scrubMemberFromLogs(member.callsign, [publicKey, ...formerKeys]);
    });
    noteTakeoverInputsChanged('member purged their account');
    // Their picture's bytes as the avatar route last decoded them, held in memory: never served again (the route checks
    // the row), but nor kept until the cache happens to drop them (data-at-rest report F6).
    getAvatarService().delete(publicKey);

    broadcast({ type: 'profile_updated', publicKey });
    broadcast({ type: 'user_pruned', publicKey });
    // Each vote that lost their reply, as members read it now.
    for (const id of repliesErased) announceDecisionUpdated(id);
    // What adminRevokeTreasuryOperator announces for a keeper it unbinds: the keeper promoted to lead, and the enterprise.
    for (const { enterprise, promoted } of leftEnterprises) {
        clearEnterpriseFloorCache(enterprise);
        if (promoted) broadcast({ type: 'profile_updated', publicKey: promoted });
        broadcast({ type: 'profile_updated', publicKey: enterprise });
    }
    // Their listings, cancelled above, leave the board (and an enterprise they led alone, paused, rings its own).
    ringListingDoorbell('post_removed');
    // What the transaction replaced is zeroed in state.db, but state.db-wal still holds it as it was (report F2).
    truncateWalAfterDelete('a member deleted their account');

    return { ok: true, message: 'Account successfully purged from node.' };
}

/** The member and everyone in their invite subtree: what adminPruneBranch prunes. */
export function inviteBranchOf(rootPublicKey: string): string[] {
    const branch: string[] = [];
    const seen = new Set<string>();
    function walk(pubkey: string) {
        if (seen.has(pubkey)) return;
        seen.add(pubkey);
        branch.push(pubkey);
        const children = db.prepare("SELECT public_key FROM members WHERE invited_by=?").all(pubkey) as any[];
        children.forEach(c => walk(c.public_key));
    }
    walk(rootPublicKey);
    return branch;
}

/**
 * What an owner's prune of this branch would do, for its confirmation (GET /api/local/admin/branches/:pubkey/prune): the
 * whole subtree adminPruneBranch walks (inviteBranchOf), not the console's pages. `members` counts the rows it would mark
 * pruned (each one not pruned already). Each one's balance as the prune settles it (adminPruneUser): a debt the Commons
 * pays (`badDebt_c`), a surplus it takes back (`surplus_c`), and what the Commons gains or pays overall (`net_c`), each in
 * whole hundredths. Totals only, and no names; `keys` are the members whose balances they hold, for the route's access-log lines.
 */
export function branchPrunePreview(rootPublicKey: string): { members: number; badDebt_c: number; surplus_c: number; net_c: number; keys: string[] } {
    const status = db.prepare('SELECT status FROM members WHERE public_key = ?');
    const keys = inviteBranchOf(rootPublicKey).filter((pubkey) => {
        const row = status.get(pubkey) as { status: string } | undefined;
        return !!row && row.status !== 'pruned';
    });
    let badDebt = 0;
    let surplus = 0;
    for (const pubkey of keys) {
        const balance = ledger.getAccount(pubkey).balance_c;
        if (balance < 0) badDebt += -balance;
        else if (balance > 0) surplus += balance;
    }
    return { members: keys.length, badDebt_c: badDebt, surplus_c: surplus, net_c: surplus - badDebt, keys };
}

/**
 * The way an owner's prune branch reaches adminPruneUser (PruneDoor): 'owner-branch' only for a branch. A member who invited
 * nobody, or whose invitees are all gone already, is a branch of one, and removing them alone is the direct removal that
 * only the community's vote makes where it votes (§10 Q4), not the exception kept for a branch until the branch vote (Q5;
 * review 4397436860). So it counts whom the prune would remove: the members' accounts in the subtree (a stray row is
 * nobody's) that are not removed already.
 */
export function branchPruneDoor(branch: string[]): PruneDoor {
    const removes = branch.filter((pubkey) => isMemberKeySpelling(pubkey)
        && (db.prepare('SELECT status FROM members WHERE public_key = ?').get(pubkey) as { status: string } | undefined)?.status !== 'pruned').length;
    return removes > 1 ? 'owner-branch' : 'direct';
}

/** Why this owner's prune branch may not be made here, or null: the check adminPruneBranch makes, which the route asks first. */
export function branchRemovalRefusal(rootPublicKey: string, actor: string): string | null {
    const branch = inviteBranchOf(rootPublicKey);
    const door = branchPruneDoor(branch);
    for (const pubkey of branch) {
        const refusal = removalVoteRefusal(pubkey, actor, door);
        if (refusal) return refusal;
    }
    return null;
}

/**
 * An owner removes a member and their whole invite subtree. Where the community votes, this is the one removal an owner
 * still makes without it, until the branch vote (removal by vote S5; design §10 Q5): PruneDoor 'owner-branch', for a
 * branch of more than one (branchPruneDoor).
 */
export function adminPruneBranch(rootPublicKey: string, actor: string) {
    // Walk the whole invite subtree first and check every member, so a branch holding an owner or admin the
    // actor may not remove is refused before anyone in it is pruned (each prune commits on its own).
    const branch = inviteBranchOf(rootPublicKey);
    const door = branchPruneDoor(branch);
    for (const pubkey of branch) assertMayPrune(pubkey, actor, door);
    // The node must keep an active owner. Checked for the branch as a whole, not member by member: two
    // co-owners in one branch are each not the sole owner until the first is pruned.
    // Same terms as isSoleOwner: an owner in the branch (an active one, or one whose key waits on a re-key code), and no
    // active owner left outside it.
    const inBranch = new Set(branch);
    const owners = db.prepare(
        `SELECT nr.member_pubkey, (${NODE_ROLE_ACTS}) AS acts FROM node_roles nr JOIN members m ON nr.member_pubkey = m.public_key
         WHERE nr.role = 'owner' AND ((${NODE_ROLE_ACTS}) OR (${KEY_HELD_FOR_REKEY}))`
    ).all() as { member_pubkey: string; acts: number }[];
    if (owners.some(o => inBranch.has(o.member_pubkey)) && !owners.some(o => o.acts && !inBranch.has(o.member_pubkey))) {
        throw new Error("This branch holds the node's only owner, so nobody in it was pruned. Appoint another owner outside the branch first");
    }
    for (const pubkey of branch) adminPruneUser(pubkey, actor, door);
}

export function adminBroadcastAnnouncement(title: string, body: string, severity: 'info'|'warning'|'critical') {
    broadcast({ type: 'system_announcement', title, body, severity });

    // Also dispatch as a native push notification to all active members. Not to a visitor's row: the /ws copy never reaches
    // its socket (visitorMayReceive), and its push token gets what is sent to it, its messages and Beans, and no member's news.
    try {
        const activeMembers = db.prepare("SELECT public_key FROM members WHERE status != 'disabled' AND status != 'pruned' AND is_visitor = 0").all() as { public_key: string }[];
        const targetPubkeys = activeMembers.map(m => m.public_key);
        // The push says only "Your community has a notice for you" (D3): the operator's words are the notice's details.
        dispatchPushNotification(targetPubkeys, 'SYSTEM', title, body, { type: 'system_announcement' }, 'marketplace', 'community.notice');
    } catch (e: any) {
        console.error('[Push Announcement] Failed to send push notification broadcast:', e.message);
    }
}

/**
 * One notice to every member (config/community-shape-write.ts: how this community works changed). Not
 * adminBroadcastAnnouncement's live copy for all: each member's copy is kept (engine/kept-notices.ts), so a web member
 * whose tab is closed sees it when it next opens, and goes live to their own sockets with that copy's id, so a web app
 * that shows it live never shows it again; then one push to them all, "Your community has a notice for you" (D3). Not to
 * a visitor's row, an enterprise's key or a closed account, which keep no notice, nor the node's own SYSTEM row. Returns
 * how many it was for.
 */
export function noticeToEveryMember(title: string, body: string, data: Record<string, unknown>): number {
    // People by the one rule (core personAccountSql): never the SYSTEM row, a treasury, an escrow or a project wallet.
    const members = (db.prepare(`SELECT public_key FROM members WHERE status != 'disabled' AND status != 'pruned' AND ${personAccountSql()}
                                 AND COALESCE(is_visitor, 0) = 0`).all() as { public_key: string }[])
        .map(m => m.public_key);
    tellMembers(moderationNoticeCb, members, title, body, data);
    return members.length;
}

export function adminSendMessage(targetPubkey: string, body: string, senderPubkey?: string) {
    let adminPubkey = senderPubkey || getFirstNodeAdminPubkey() || getAdminPubkey();
    if (!adminPubkey) throw new Error('No genesis admin configured');
    if (adminPubkey.toLowerCase() === 'system') adminPubkey = 'system';
    // The node's own words, so a block never withholds the conversation (engine/messaging.ts) nor the line.
    const conv = createConversation('dm', [adminPubkey, targetPubkey], adminPubkey, undefined, undefined, { asNode: true });
    // The operator typed this on the node's admin page, so the node has the words already: it is the node's own
    // line, stored readable, not a member's DM (which must arrive encrypted — engine/messaging.ts). Marked so (core
    // dm-crypto DM_FROM_ADMINS_KEY): both apps show it as the community admins' message, which the server can read, and
    // never as a private one; a readable line in a DM without the mark is shown as nobody's words.
    if (conv) {
        sendMessageEngine(getMessagingCb(), conv.id, adminPubkey, Buffer.from(body, 'utf-8').toString('base64'), 'plaintext-v1',
            'text', undefined, JSON.stringify({ [DM_FROM_ADMINS_KEY]: true }), undefined, { nodeAuthored: true });
    }
}

// ===================== ACTIVITY =====================

export { recordActivity };

// getCommunityHealth, HealthFlag, and CommunityHealth defined above near reports section

// ===================== NODE CONFIG =====================

export function getNodeConfig(): NodeConfig {
    const row = db.prepare("SELECT value FROM node_config WHERE key='node_config'").get() as any;
    // Reliability fix: gracefully handle JSON parse errors on corrupted DB config values
    let config: any = {};
    if (row && row.value) {
        try {
            config = JSON.parse(row.value);
        } catch {
            config = {};
        }
    }

    let migrated = false;
    if ('publishToDirectory' in config || 'password' in config) {
        migrated = true;
        const pub = config.publishToDirectory !== false;
        config.publishLocation = pub;
        config.publishMembers = pub;
        config.publishHealth = pub;
        delete config.publishToDirectory;
        delete config.password;
    }

    const finalConfig: NodeConfig = {
        serviceRadius: config.serviceRadius,
        areaName: typeof config.areaName === 'string' ? cleanLabel(config.areaName, AREA_NAME_MAX) ?? null : null,
        publishLocation: config.publishLocation !== false,
        publishMembers: config.publishMembers !== false,
        publishContactEmail: config.publishContactEmail === true,
        publishContactPhone: config.publishContactPhone === true,
        publishHealth: config.publishHealth !== false,
        publishListingsFromHere: config.publishListingsFromHere !== false,
        directoryPushIntervalHours: typeof config.directoryPushIntervalHours === 'number' ? config.directoryPushIntervalHours : 12,
        lastDirectoryPush: config.lastDirectoryPush,
        publicAddress: config.publicAddress ?? null,
        ...(Array.isArray(config.ownerAddresses) ? { ownerAddresses: config.ownerAddresses.filter((a: unknown) => typeof a === 'string') } : {}),
        ...(Array.isArray(config.registrarNames) ? { registrarNames: config.registrarNames } : {}),
        ...(typeof config.mainAddress === 'string' ? { mainAddress: config.mainAddress } : {}),
        ...(config.addressList && typeof config.addressList === 'object' ? { addressList: config.addressList } : {}),
        ...(Array.isArray(config.addressSpares) ? { addressSpares: config.addressSpares.filter((a: unknown) => typeof a === 'string') } : {}),
        ...(Number.isSafeInteger(config.addressListFloorOwed) && config.addressListFloorOwed >= 0 ? { addressListFloorOwed: config.addressListFloorOwed } : {}),
    };

    if (migrated) {
        db.prepare(`INSERT INTO node_config (key, value) VALUES ('node_config', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify(finalConfig));
    }

    return finalConfig;
}

/**
 * Whether a stored `publicAddress` is an own address (this server's IP, `ip`, or the owner's domain, `own`) rather than
 * the registrar's record: nothing about it is asked of the registrar, and no tunnel runs for it.
 */
export function isOwnPublicAddress(pa: unknown): pa is { mode: 'ip' | 'own'; hostname: string } {
    const mode = pa && typeof pa === 'object' ? (pa as { mode?: unknown }).mode : undefined;
    return (mode === 'ip' || mode === 'own') && typeof (pa as { hostname?: unknown }).hostname === 'string';
}

let publicAddressWrites = 0;
/**
 * How many times the stored public address has been written since this server started, by any writer (Settings' claim and
 * Take offline, the address agent, a take-over). A registrar call that began at one count stores its answer only while the
 * count is the same (services/tunnel-connector.ts persistAddressIfUnchanged): a late answer never overwrites an address
 * set after the call began.
 */
export const publicAddressGeneration = (): number => publicAddressWrites;

export function updateNodeConfig(update: Partial<NodeConfig>): NodeConfig {
    const current = getNodeConfig();
    const next = { ...current, ...update };
    db.prepare(`INSERT INTO node_config (key, value) VALUES ('node_config', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify(next));
    if ('publicAddress' in update) publicAddressWrites++;
    // The public address (with its tunnel token) is in the take-over envelope.
    if ('publicAddress' in update) noteTakeoverInputsChanged('public address changed');
    if ('ownerAddresses' in update) noteTakeoverInputsChanged('confirmed app addresses changed');
    if ('registrarNames' in update) noteTakeoverInputsChanged('registrar names changed');
    if ('mainAddress' in update) noteTakeoverInputsChanged('main address changed');
    if ('addressList' in update) noteTakeoverInputsChanged('address list changed');
    if ('addressSpares' in update) noteTakeoverInputsChanged('spares changed');
    return next;
}

/**
 * The hosts of this key's registrar names marked lost (engine/registrar-names.ts `lost`, services/registrar-name-watch.ts):
 * another community holds each and answers there, or this node released it and the hold is over. Read from the stored
 * record directly, so this module needs nothing from registrar-names.ts at run time.
 */
export function lostRegistrarHosts(config: NodeConfig = getNodeConfig()): Set<string> {
    const out = new Set<string>();
    const list: unknown = (config as any).registrarNames;
    if (!Array.isArray(list)) return out;
    for (const e of list) {
        if (!e || typeof e !== 'object' || typeof e.address !== 'string' || !e.lost || typeof e.lost !== 'object') continue;
        // As registrar-names.ts reads a mark: a malformed one marks nothing (the name is accepted, so it stays published).
        if (typeof e.lost.since !== 'string' || !Number.isFinite(Date.parse(e.lost.since))
            || (e.lost.why !== 'another-key' && e.lost.why !== 'released')) continue;
        const host = audienceOf(e.address);
        if (host) out.add(host);
    }
    return out;
}

/** Where resolvePublicNodeUrl looks for this community's address, per caller (PUBLIC_URL_RULES). */
export interface PublicUrlRules {
    /**
     * `any`: a plain-string `publicAddress`, else its `hostname`, else its `name` (`<name>.beanpool.org` when it has no
     * dot, as for a claim the registrar hasn't answered with a hostname yet). `hostname`: its `hostname` only.
     */
    publicAddress: 'any' | 'hostname';
    /** When `publicAddress` gives none: CF_RECORD_NAME, a bare name as `<name>.beanpool.org` (`in-zone`) or as set (`as-set`); or none (`never`). */
    cfRecordName: 'in-zone' | 'as-set' | 'never';
    /** `skip`: never a name marked lost (lostRegistrarHosts); the next source is tried. `keep`: lost or not. */
    lostNames: 'skip' | 'keep';
}

/**
 * Each caller's rules. They differ as the callers did before they shared this one resolver (#1112's note): the
 * differences are kept, and written here rather than in copies (test-public-url-callers.ts pins every caller's output).
 */
export const PUBLIC_URL_RULES = {
    /** The directory's `publicUrl` (getDirectoryInfo) and this community's own names (engine/own-addresses.ts item 1). */
    community: { publicAddress: 'any', cfRecordName: 'in-zone', lostNames: 'skip' },
    /** Where this server asks for its own identity-epoch statement (services/identity-epoch.ts ownPublicEpochUrl). */
    identityEpoch: { publicAddress: 'hostname', cfRecordName: 'as-set', lostNames: 'skip' },
    /**
     * Where a standby, before it takes over, asks whether another server took over with the same keys (services/identity-
     * epoch.ts newerTakeoverAnswering): the community's address from the keys only, never this standby's own CF_RECORD_NAME.
     */
    takeoverCheck: { publicAddress: 'hostname', cfRecordName: 'never', lostNames: 'skip' },
    /** The `buyerHomeNode` a cross-community purchase or commission sends (routes/federation-*.ts); the peer works it out when null. */
    buyerHomeNode: { publicAddress: 'hostname', cfRecordName: 'never', lostNames: 'keep' },
} as const satisfies Record<string, PublicUrlRules>;

/**
 * This community's public address, `https://<host>`, or null: by default (`community`) the registrar's
 * `publicAddress.hostname`, else `<name>.beanpool.org`, else CF_RECORD_NAME, never a lost name: the directory's `publicUrl`
 * and this community's own names must not send anyone to a name another community holds. A scheme and trailing slashes
 * are taken off; a host that is nothing else is none. With no `config` it reads node_config, and one it can't read is
 * none (a purchase or the epoch check never fails over it).
 */
export function resolvePublicNodeUrl(rules: PublicUrlRules = PUBLIC_URL_RULES.community, config?: NodeConfig | null): string | null {
    if (config === undefined) {
        try { config = getNodeConfig(); } catch { config = null; }
    }
    const lost = config && rules.lostNames === 'skip' ? lostRegistrarHosts(config) : new Set<string>();
    const usable = (host: string | null): string | null => {
        if (!host) return null;
        const clean = host.replace(/^https?:\/\//, '').replace(/\/+$/, '');
        if (!clean) return null;
        const h = audienceOf(clean);
        return h && lost.has(h) ? null : clean;
    };
    let host: string | null = null;
    const pa: any = config?.publicAddress;
    // A name still waiting for approval has no route. Where a claim of it replaced an address, kept on the owner-confirmed
    // list (engine/own-addresses.ts keepReplacedAddress), that is where this community lives until the name is approved:
    // the directory, the card and an assistant are not sent to a name that leads nowhere. As primaryAddress says.
    const waiting = !!pa && typeof pa === 'object' && pa.status === 'pending';
    const kept = waiting && Array.isArray(config?.ownerAddresses)
        ? preferredAddress(config.ownerAddresses.flatMap((a) => usable(typeof a === 'string' ? a : null) ?? []).filter(reachableFromInternet))
        : null;
    if (pa && !kept) {
        if (rules.publicAddress === 'any' && typeof pa === 'string' && pa.trim()) {
            host = usable(pa.trim());
        } else if (typeof pa === 'object') {
            if (typeof pa.hostname === 'string' && pa.hostname.trim()) {
                host = usable(pa.hostname.trim());
            } else if (rules.publicAddress === 'any' && typeof pa.name === 'string' && pa.name.trim()) {
                const n = pa.name.trim();
                host = usable(n.includes('.') ? n : `${n}.beanpool.org`);
            }
        }
    }
    const cf = (process.env.CF_RECORD_NAME ?? '').trim();
    if (!host && cf && rules.cfRecordName !== 'never') {
        host = usable(rules.cfRecordName === 'in-zone' && !cf.includes('.') ? `${cf}.beanpool.org` : cf);
    }
    return host || kept ? `https://${host || kept}` : null;
}

/** The community's name as the directory is told it, and the health reads give it: no count and no node config read. */
export function directoryName(): string {
    const localConfig = getLocalConfig();
    return localConfig.communityName || localConfig.callsign || process.env.BEANPOOL_NODE_NAME || process.env.CF_RECORD_NAME || 'BeanPool Node';
}

/**
 * What the directory is told about this community. Whether it is told at all is the push interval (0 = never) and the
 * profile's publishToDirectory (services/directory-publisher.ts), never these switches: while the node pushes, the
 * directory gets the community's name and web address, so people on the global node can find it and ask to join, with
 * every switch off. The switches leave out only what each covers, sent as null so the directory drops what it had.
 */
export function getDirectoryInfo(): any {
    const config = getNodeConfig();
    const localConfig = getLocalConfig();
    const info: any = {
        name: directoryName(),
        // Where it lives: the owner's main address once chosen (engine/own-addresses.ts mainPublicUrl, design several-addresses §2.1).
        publicUrl: mainPublicUrl(),
        communityName: localConfig.communityName || null,
    };

    // The centre as /api/node/config gives it to a stranger (config/community-place.ts): to two decimals (~1 km) with
    // "Share Location & Radius" on, null with it off. This is served unsigned at /api/directory/info and pushed to the
    // directory, and the pin may be the operator's home. An area needs no closer place to warn a neighbour before they
    // start a second community there.
    info.serviceRadius = placeAs(config.serviceRadius, placeShownTo({ ownerOrAdmin: false }));

    if (config.publishMembers) {
        // The same count (members not pruned) from communityCountsCached: GET /api/directory/info is public and ran the
        // scan on every hit. Counted afresh once a member changes (the members version), else at most
        // COMMUNITY_COUNTS_TTL_MS old.
        info.memberCount = communityCountsCached().memberCount;
    } else {
        info.memberCount = null;
    }

    // Each only when the owner turned it on; otherwise null, so the directory drops one it was sent before.
    info.contactEmail = config.publishContactEmail && localConfig.contactEmail ? localConfig.contactEmail : null;
    info.contactPhone = config.publishContactPhone && localConfig.contactPhone ? localConfig.contactPhone : null;

    // Always said, true or false: absent at the registry reads as on (a node from before the switch), so a community that
    // turned it off says so at every push. A global node draws no from-line and no door on its members' copies while false.
    info.listingsFromHere = config.publishListingsFromHere !== false;

    if (config.publishHealth) {
        const realVersion = getVersion();
        info.version = realVersion;
        info.nodeVersion = realVersion;
        info.status = 'online';
    } else {
        info.version = null;
        info.nodeVersion = null;
        info.status = null;
    }

    return info;
}

// ===================== AUDIT EXPORT =====================
export function exportLedgerAudit(): { balancesCsv: string; transactionsCsv: string } {
    return exportLedgerAuditEngine();
}

/** One member's own ledger export (engine/audit.ts exportLedgerFor): the Community Pool, their balance, their trades. */
export function exportLedgerFor(publicKey: string): { balancesCsv: string; transactionsCsv: string } {
    return exportLedgerForEngine(publicKey);
}

// ===================== COMMUNITY COMMONS =====================

export function createProject(proposerPubkey: string, title: string, description: string, requestedAmount: unknown): CommunityProject | null {
    const member = getMember(proposerPubkey);
    // A2-5: reject non-finite/non-positive requested amounts (NaN/Infinity would
    // poison the grant + conservation math). The upper bound on what can actually
    // be funded is enforced at round close by deductFromCommons (≤ commons balance).
    if (!member || !title.trim() || !isHundredths(requestedAmount) || requestedAmount <= 0) return null;
    // A project proposal creates an enterprise the proposer leads, so the enterprise-creation rules apply.
    if (member.status !== 'active') throw new Error(INACTIVE_MEMBER_CREATE_ERROR);
    // Checked before any write: a member whose operator switch an admin turned off must not get it back by proposing.
    if (isOperatorSwitchedOff(proposerPubkey)) throw new Error(OPERATOR_SWITCHED_OFF_CREATE_ERROR);

    const project: CommunityProject = {
        id: crypto.randomUUID(),
        title: title.trim().slice(0, 100),
        description: description.trim().slice(0, 500),
        proposerPubkey, proposerCallsign: member.callsign,
        requestedAmount_c: requestedAmount,
        status: 'proposed', createdAt: new Date().toISOString()
    };
    
    // For simplicity, we store projects as JSON in node_config (since they are rare)
    // Or normally we'd make a table for them. Let's store in config to avoid more schema migrations for now.
    const row = db.prepare("SELECT value FROM node_config WHERE key='commons_projects'").get() as any;
    const projects: CommunityProject[] = row ? JSON.parse(row.value) : [];
    projects.push(project);
    
    // Enterprise / Project unification (docs/the-commons.md §2.1, Slice 3):
    // A Commons project proposal IS an enterprise with lifecycle = 'bounded'.
    const now = new Date().toISOString();
    const callsign = engine.projectRowName(db, project.title, project.id);

    db.transaction(() => {
        db.prepare(`INSERT INTO node_config (key, value) VALUES ('commons_projects', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify(projects));
        const existingMember = db.prepare("SELECT public_key FROM members WHERE public_key = ?").get(project.id);
        if (!existingMember) {
            // The description is its purpose; its About (members.bio) is its keepers' own words, so it starts with none.
            db.prepare(`
                INSERT INTO members (
                    public_key, callsign, joined_at, status,
                    is_treasury, earned_credit_c, earned_surplus_c,
                    purpose, goal_amount_c, lifecycle, paused, updated_at
                ) VALUES (?, ?, ?, 'proposed', 1, 0, 0, ?, ?, 'bounded', 0, ?)
            `).run(
                project.id, callsign, now,
                project.description || project.title, project.requestedAmount_c, now
            );
            db.prepare("INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)").run(project.id);
            ledger.initializeGenesisAccount(project.id);
            ledger.setDecayExempt(project.id);
            if (proposerPubkey) {
                const bound = db.prepare(`
                    INSERT OR IGNORE INTO treasury_operators (
                        treasury_pubkey, member_pubkey, role, granted_at, granted_by
                    ) VALUES (?, ?, 'lead', ?, 'creator')
                `).run(project.id, proposerPubkey, now);
                if (bound.changes > 0) engine.keepersChanged(db, project.id);
                raiseCreatorOperatorSwitch(proposerPubkey, project.id);
            }
        }
    })();

    broadcast({ type: 'project_created', project });
    return project;
}

export function updateProject(proposerPubkey: string, projectId: string, title: string, description: string, requestedAmount: unknown): boolean {
    if (!title.trim() || !isHundredths(requestedAmount) || requestedAmount <= 0) return false;
    const row = db.prepare("SELECT value FROM node_config WHERE key='commons_projects'").get() as any;
    const projects: CommunityProject[] = row ? JSON.parse(row.value) : [];
    const index = projects.findIndex(p => p.id === projectId);
    if (index === -1) return false;
    if (projects[index].proposerPubkey !== proposerPubkey) return false;
    if (projects[index].status !== 'proposed') return false;

    projects[index].title = title.trim().slice(0, 100);
    projects[index].description = description.trim().slice(0, 500);
    projects[index].requestedAmount_c = requestedAmount;
    
    const now = new Date().toISOString();
    // The enterprise row's name, by the one name rule, as at the create (engine projectRowName): the title is kept as typed.
    // Its name and purpose, never its About (members.bio): that is its keepers' (PUT /api/treasury/:t/profile).
    const rowName = engine.projectRowName(db, projects[index].title, projectId);
    db.transaction(() => {
        db.prepare(`UPDATE node_config SET value=? WHERE key='commons_projects'`).run(JSON.stringify(projects));
        db.prepare(`
            UPDATE members
            SET callsign = ?, purpose = ?, goal_amount_c = ?, updated_at = ?
            WHERE public_key = ?
        `).run(
            rowName,
            projects[index].description || projects[index].title,
            projects[index].requestedAmount_c,
            now,
            projectId
        );
        // Its chat is titled by its name: a rename carries over, as the face's does (engine/enterprise-shopfront.ts).
        db.prepare("UPDATE conversations SET name = ? WHERE id = ? AND type = 'enterprise_thread'").run(rowName, projectId);
    })();
    broadcast({ type: 'project_updated', project: projects[index] });
    return true;
}

export function deleteProject(proposerPubkey: string, projectId: string): boolean {
    const row = db.prepare("SELECT value FROM node_config WHERE key='commons_projects'").get() as any;
    const projects: CommunityProject[] = row ? JSON.parse(row.value) : [];
    const index = projects.findIndex(p => p.id === projectId);
    if (index === -1) return false;
    if (projects[index].proposerPubkey !== proposerPubkey) return false;
    if (projects[index].status !== 'proposed') return false;

    const acc = db.prepare('SELECT balance_c FROM accounts WHERE public_key = ?').get(projectId) as { balance_c: number } | undefined;
    if (acc && acc.balance_c !== 0) {
        throw new Error(tr('Cannot delete enterprise account with non-zero balance ({balance} Beans). Sweep or refund funds first.', { balance: formatHundredths(acc.balance_c, 'en') }));
    }
    const acct = ledger.getAccount(projectId);
    if (acct && acct.balance_c !== 0) {
        throw new Error(word('Cannot delete project with non-zero balance: would violate ledger conservation'));
    }

    projects.splice(index, 1);
    db.transaction(() => {
        db.prepare(`UPDATE node_config SET value=? WHERE key='commons_projects'`).run(JSON.stringify(projects));
        if (db.prepare(`DELETE FROM treasury_operators WHERE treasury_pubkey = ?`).run(projectId).changes > 0) engine.keepersChanged(db, projectId);
        db.prepare(`DELETE FROM accounts WHERE public_key = ? AND balance_c = 0`).run(projectId);
        db.prepare(`UPDATE members SET status = 'pruned', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE public_key = ?`).run(projectId);
        writeTombstone('projects', projectId);
        writeTombstone('members', projectId);
    })();
    broadcast({ type: 'project_deleted', projectId });
    return true;
}

export function adminRejectProject(projectId: string): boolean {
    const row = db.prepare("SELECT value FROM node_config WHERE key='commons_projects'").get() as any;
    const blobProjects: CommunityProject[] = row ? JSON.parse(row.value) : [];
    const project = blobProjects.find(p => p.id === projectId);
    let found = false;
    if (project) {
        project.status = 'rejected';
        db.prepare(`UPDATE node_config SET value=? WHERE key='commons_projects'`).run(JSON.stringify(blobProjects));
        found = true;
    }
    const member = db.prepare("SELECT public_key FROM members WHERE public_key = ? AND is_treasury = 1").get(projectId);
    if (member) {
        db.prepare("UPDATE members SET status = 'rejected' WHERE public_key = ?").run(projectId);
        found = true;
    }
    return found;
}

export function getProjects(): CommunityProject[] {
    return getAllProjects().filter(p => p.status !== 'rejected');
}

export function getAllProjects(): CommunityProject[] {
    const row = db.prepare("SELECT value FROM node_config WHERE key='commons_projects'").get() as any;
    const blobProjects: CommunityProject[] = row ? JSON.parse(row.value) : [];
    const knownIds = new Set(blobProjects.map(p => p.id));

    // Unify with bounded enterprises from members table (docs/the-commons.md §2.1, Slice 3)
    try {
        const enterprises = db.prepare(`
            SELECT m.public_key, m.callsign, m.bio, m.purpose, m.goal_amount_c, m.status, m.joined_at,
                   (SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = m.public_key AND role = 'lead' LIMIT 1) as lead_keeper,
                   (SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = m.public_key LIMIT 1) as any_keeper
            FROM members m
            WHERE m.is_treasury = 1 AND m.lifecycle = 'bounded' AND m.status NOT IN ('pruned', 'deleted')
              AND m.public_key NOT IN (SELECT id FROM projects)
        `).all() as any[];
        // The proposer's name only: getMember read their photo too, once a project (#1478).
        const callsignOfKey = db.prepare('SELECT callsign FROM members WHERE public_key = ?');

        for (const e of enterprises) {
            const lead = e.lead_keeper || e.any_keeper || e.public_key;
            const leadMember = callsignOfKey.get(lead) as { callsign: string } | undefined;
            const existing = blobProjects.find(p => p.id === e.public_key);
            if (existing) {
                // Keep live values from members table so blob doesn't shadow SQL
                existing.title = e.callsign || existing.title;
                existing.description = e.purpose || e.bio || existing.description;
                if (e.goal_amount_c != null) existing.requestedAmount_c = Number(e.goal_amount_c);
                if (e.status) existing.status = e.status.toLowerCase() as any;
            } else {
                blobProjects.push({
                    id: e.public_key,
                    title: e.callsign,
                    description: e.purpose || e.bio || '',
                    proposerPubkey: lead,
                    proposerCallsign: leadMember?.callsign || e.callsign,
                    requestedAmount_c: Number(e.goal_amount_c || 0),
                    status: (e.status || 'proposed').toLowerCase() as any,
                    createdAt: e.joined_at || new Date().toISOString(),
                });
                knownIds.add(e.public_key);
            }
        }
    } catch { }

    const prunedIds = new Set(
        (db.prepare("SELECT public_key FROM members WHERE status IN ('pruned', 'deleted')").all() as any[]).map(r => r.public_key)
    );
    return blobProjects.filter(p => !prunedIds.has(p.id) && (p.status as string) !== 'pruned' && (p.status as string) !== 'deleted');
}

/** The Commons pot, whole hundredths (exact: there is nothing to round). */
export function getCommonsBalance(): number {
    return COMMONS_BALANCE;
}

/** The Commons pot, whole hundredths, for snapshot and restore: the same figure as getCommonsBalance. */
export function getCommonsBalanceExact(): number {
    return COMMONS_BALANCE;
}

export { setCommonsBalance };

/**
 * Persist the in-memory COMMONS_BALANCE to SQLite so it survives restarts.
 * Called periodically (every 5 min) and after significant balance events.
 */
export function persistCommonsBalance(): void {
    persistCommonsBalanceEngine();
}

/**
 * Persist demurrage decay events as ledger transaction rows (account → COMMONS_POOL).
 * Decay is applied lazily in-memory by LedgerManager; without these rows the
 * transaction history can never reconcile to account balances, making demurrage
 * invisible to audits. Also syncs the decayed balances/epochs back to the accounts table.
 */
export function persistDecayEvents(): void {
    persistDecayEventsEngine();
}

/**
 * Persist the demurrage PAIR — the decay debits and the matching Commons credit — in ONE commit.
 * Use this anywhere the two would otherwise be flushed as separate autocommits; see engine/audit.ts.
 */
export function persistDecayAndCommons(): void {
    persistDecayAndCommonsEngine();
}

/**
 * The 5-minute demurrage flush (initStateEngine's timer): persistDecayAndCommons, where Beans are on. Where they are off
 * nothing can decay (the switch can only be off on a ledger that never moved, config/node-profile.ts), so the tick writes
 * nothing and costs the one core nothing (DESIGN-global-lounge-fable.md §5.2 item 5, slice L0). The switch is read on
 * every tick: Beans switched back on are flushed from the next one. Whether it flushed.
 */
export function decayFlushTick(): boolean {
    if (!getProfileSwitches().beans) return false;
    try {
        persistDecayAndCommons();
        return true;
    } catch (e) {
        console.warn('[Ledger] Failed to persist the demurrage flush:', e);
        return false;
    }
}

/**
 * Ledger conservation audit. Every internal operation (transfer, fee, demurrage,
 * escrow) moves value between rows of the accounts table, so the system-wide sum
 * of balances must stay CONSTANT over time. Historical data (deleted members,
 * pre-audit demurrage) means the constant isn't necessarily zero — so the first
 * run stores a baseline in node_config and later runs alert on drift. Also flags
 * escrow wallets holding funds for settled transactions (always a bug).
 */
export function runLedgerAudit(): { sumBalances: number; baseline: number; drift: number; strandedEscrows: number; badBalances: number; ok: boolean } {
    return runLedgerAuditEngine();
}

/** Null where Beans are off: the audit does not run there (engine/audit.ts). */
export function runWashSybilMetricsAudit(): engine.WashSybilMetrics | null {
    return runWashSybilMetricsEngine();
}

/** runWashSybilMetricsAudit a slice at a time, as the node's timers run it (engine/audit.ts). */
export function runWashSybilMetricsAuditSliced(opts: { sliceMs?: number; onYield?: () => void } = {}): Promise<engine.WashSybilMetrics | null> {
    return runWashSybilMetricsAuditInSlices(opts);
}

export type { ReplicaConsistency };

/**
 * Replica-fidelity check (backup side). After a backup imports a full snapshot,
 * compare the PRIMARY's row counts / total balance / commons (carried in the
 * just-pulled, SIGNED payload) against this node's local DB. A faithful replica
 * matches exactly. Cheap and side-effect-free.
 *
 * This answers a DIFFERENT question than runLedgerAudit(): that one asks "is the
 * ledger internally zero-sum?" (and is already enforced unconditionally inside
 * importRemoteState on every pull). This one asks "does the backup actually hold
 * the same data the primary sent?" — catching a partial/dropped import or silent
 * divergence that a self-consistent-but-incomplete replica would otherwise hide.
 */
export function getReplicaConsistency(payload: SyncPayload): ReplicaConsistency {
    return getReplicaConsistencyEngine(payload);
}

/**
 * Phase 1 (one-directional backup): cheap go/no-go check run at FAILOVER
 * PROMOTION, when a backup is restarted as the new primary. The backup's state
 * is whatever the last snapshot pull imported; before it starts taking live
 * writes we confirm the replicated ledger is internally consistent (zero-sum vs
 * the conservation baseline, no stranded escrows) rather than silently promoting
 * a corrupt replica. Reuses the existing conservation audit — no new math.
 *
 * Logs a prominent PASS/FAIL banner and returns the audit result so a caller
 * (boot path) can decide whether to proceed. Run once after a take-over, at the
 * next boot (services/takeover.ts, promotionAuditPending).
 */
export function promotionSanityCheck(): { sumBalances: number; baseline: number; drift: number; strandedEscrows: number; badBalances: number; ok: boolean } {
    return promotionSanityCheckEngine();
}

// ===================== REPLICATION ACCESS LOG =====================
// The snapshot-pull endpoint hands out the entire ledger (incl. DMs + recovery
// data), so on the PRIMARY we record who pulls it — to attribute legitimate
// backup traffic AND to surface rejected attempts (a leaked-credential / probing
// signal) on the admin dashboard. Each entry's address is kept 7 days, then
// null ("address no longer kept"): services/address-retention.ts.

export interface ReplicationAccessEvent { at: number; ip: string | null; auth: 'token' | 'rejected'; reason?: string; }
export interface ReplicationAccessLog {
    totalPulls: number;
    lastPullAt: number | null;
    lastPullIp: string | null;
    lastPullAuth: 'token' | null;
    totalRejected: number;
    lastRejectedAt: number | null;
    lastRejectedIp: string | null;
    recent: ReplicationAccessEvent[];
}

const EMPTY_ACCESS_LOG: ReplicationAccessLog = {
    totalPulls: 0, lastPullAt: null, lastPullIp: null, lastPullAuth: null,
    totalRejected: 0, lastRejectedAt: null, lastRejectedIp: null, recent: [],
};

export function getReplicationAccessLog(): ReplicationAccessLog {
    try {
        const row = db.prepare(`SELECT value FROM node_config WHERE key='replication_access'`).get() as any;
        if (row?.value) return withoutOldAddresses('replication_access', { ...EMPTY_ACCESS_LOG, ...JSON.parse(row.value) });
    } catch { /* fall through to empty */ }
    return { ...EMPTY_ACCESS_LOG, recent: [] };
}

export function recordReplicationAccess(ev: ReplicationAccessEvent): void {
    try {
        const log = getReplicationAccessLog();
        if (ev.auth === 'rejected') {
            log.totalRejected++;
            log.lastRejectedAt = ev.at;
            log.lastRejectedIp = ev.ip;
        } else {
            log.totalPulls++;
            log.lastPullAt = ev.at;
            log.lastPullIp = ev.ip;
            log.lastPullAuth = ev.auth;
        }
        log.recent = [ev, ...(log.recent || [])].slice(0, 20);
        withoutOldAddresses('replication_access', log);
        db.prepare(`INSERT OR REPLACE INTO node_config (key, value) VALUES ('replication_access', ?)`).run(JSON.stringify(log));
    } catch (e) {
        console.warn('[Replication] Failed to record access event:', e);
    }
}

// ===================== PUSH NOTIFICATIONS =====================

/**
 * Adds this key's row for the device token and touches no other key's row. Every community a phone registered with
 * holds its token, so a take-over by token would let any of them remove a member's rows and silence their recovery
 * alerts (#1184 review 4110460184). The phone removes a leaving account's rows itself, signed by that account's key
 * (apps/native utils/account-leaves-phone.ts), with a DELETE or a leave statement ({@link applyPushLeave}). The key is
 * the request's signer (routes/community.ts).
 *
 * `registeredAt` is the phone's own stamp for this registration (null from an app before leave statements), ordered
 * only against the same phone's leave statements, never against this node's clock. A registration stamped no later than
 * a leave statement for the same key and token applied here in the last day is refused ('left'): the phone sent it
 * before the account left and it arrived after the statement. A registration never replaces the row's stamp with an
 * earlier one, or with none (an older app on the phone), so one delivered late can't bring the row back within reach of
 * a statement made after a later one.
 *
 * A key with no row here (no member's, no visitor's) is anyone's to make, so what it stores is capped
 * (STRANGER_PUSH_RULES, #1295 review 4126286269): a new token of one, from `address` (the request's, as the limiters key
 * it, client-ip.ts), is refused past the address's day ('rate_limited') or the node's ('busy'), and its tokens not
 * registered again for a month are pruned as the next one registers. Its rows never go into a standby's copy either
 * (engine/replication-manifest.ts MEMBERS_OWN). Every key, a member's too, keeps at most so many tokens and adds at most
 * so many a day (KEY_PUSH_RULES, review 4126900225): past its day a new token is refused ('key_rate_limited'), and past
 * its live tokens the stalest goes. Registering an existing (key, token) again is never refused: it adds no row.
 * `address` null (this server's own code) counts toward the node's day only.
 *
 * The token is stored locked (services/push-token-seal.ts): the row is keyed by its id, and holds it only in a box this
 * server's key opens. Without the key ('failed') nothing is stored.
 *
 * `lang` is the language the phone writes in, from its registration (one of core's LANGS, or null for English): its pushes
 * are written in it (dispatchPushNotification). Each registration names it again, so a member who changes language is
 * written to in the new one from their app's next start.
 */
export function registerPushToken(
    publicKey: string, token: string, platform: string = 'ios', registeredAt: number | null = null, address: string | null = null,
    lang: Lang | null = null,
): PushRegistration {
    // A standby's tokens are its main server's (a plain table, design G4): the phone registers there.
    assertPlainTablesWritable();
    try {
        const { tokenId, tokenBox } = lockPushToken(publicKey, token);
        return db.transaction((): PushRegistration => {
            if (registeredAt !== null) {
                // A leave applied under a key since replaced (a carried one) names the token by the id it had then.
                const leftStmt = db.prepare(`SELECT 1 FROM push_token_leaves WHERE public_key = ? AND token_id = ? AND left_at >= ?
                    AND applied_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`);
                const left = [tokenId, ...retiredPushTokenIds(token)].some((id) => leftStmt.get(publicKey, id, registeredAt, PUSH_LEAVE_REMEMBERED));
                if (left) {
                    console.log(`[Push] A registration for ${publicKey.slice(0, 8)} from before its leave statement arrived late; not registered`);
                    return 'left';
                }
            }
            const held = !!db.prepare('SELECT 1 FROM push_tokens WHERE public_key = ? AND token_id = ?').get(publicKey, tokenId);
            if (!held) {
                if (newTokensToday(publicKey) >= KEY_PUSH_RULES.newTokensPerDay) {
                    console.log(`[Push] A new token for ${publicKey.slice(0, 8)} is over its key's day; not registered`);
                    return 'key_rate_limited';
                }
                if (!hasMembersRow(publicKey)) {
                    const refused = admitStrangersToken(address);
                    if (refused) {
                        console.log(`[Push] A new token for ${publicKey.slice(0, 8)}, a key with no row here, is over the ${refused === 'busy' ? "node's" : "address's"} day; not registered`);
                        return refused;
                    }
                }
            }
            // The same phone again keeps its box: it opens to this token, and a new one would only be churn.
            db.prepare(`INSERT INTO push_tokens (public_key, token_id, token_box, platform, lang, registered_at) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (public_key, token_id) DO UPDATE SET
                    platform = excluded.platform, lang = excluded.lang, created_at = excluded.created_at,
                    registered_at = COALESCE(excluded.registered_at, push_tokens.registered_at)
                WHERE excluded.registered_at IS NULL OR push_tokens.registered_at IS NULL
                    OR excluded.registered_at >= push_tokens.registered_at`).run(publicKey, tokenId, tokenBox, platform, lang, registeredAt);
            if (!held) dropStalestTokens(publicKey, tokenId);
            console.log(`[Push] Registered a phone for ${publicKey.slice(0, 8)}`);
            return 'registered';
        })();
    } catch (e) {
        console.error('[Push] Failed to register token:', e);
        return 'failed';
    }
}

export type PushRegistration = 'registered' | 'left' | 'key_rate_limited' | 'rate_limited' | 'busy' | 'failed';

/** Whether this key has a row here, a member's or a visitor's (a key with none is a stranger: STRANGER_PUSH_RULES). */
export function hasMembersRow(publicKey: string): boolean {
    return !!db.prepare('SELECT 1 FROM members WHERE public_key = ?').get(publicKey);
}

/**
 * Whether this key already holds a row for this phone's token (a registration again adds none, and is never refused:
 * routes/community.ts POST /api/push-tokens). Throws without this server's key ({@link registerPushToken} then fails too).
 */
export function holdsPushToken(publicKey: string, token: string): boolean {
    return !!db.prepare('SELECT 1 FROM push_tokens WHERE public_key = ? AND token_id = ?').get(publicKey, pushTokenId(token));
}

/**
 * What one key may keep and add of its push rows, a member's included (#1295 review 4126900225; design
 * scratch/global-node/DESIGN-replica-flood-bounds-opus.md §6.1). A member's rows go into every standby's copy
 * (engine/replication-manifest.ts MEMBERS_OWN), and the leave route is charged to an address, not a key, so without these
 * one member's key could fill every copy. An app registers the same token at every start, which is no new one; a
 * reinstall makes one new token; an account leaving a phone presents one statement for it. No real account comes near
 * them. Refused, a registration or a leave answers 429, and the app keeps it and tries again later
 * (apps/native utils/push-registrations.ts, utils/push-leave.ts).
 */
export const KEY_PUSH_RULES = {
    /**
     * Tokens a key holds at once. A new one past this drops the key's stalest (registered again longest ago), with a
     * tombstone (it travelled); a phone still in use registers again at its next start. An account on four phones, with a
     * reinstall or two, is far inside it.
     */
    liveTokens: 10,
    /**
     * New tokens a key may register in any 24 hours, then 'key_rate_limited'. Counted as its tokens registered in the last
     * day (a registration of a held token refreshes `created_at`, so those count too, though they are never refused) and
     * its tokens removed in the last day (their tombstones): so what one key's churn writes to every copy is bounded as
     * well, to about 30 tombstones a day.
     */
    newTokensPerDay: 20,
    /**
     * Leave statements a key may have applied in any 24 hours, then 'key_rate_limited': a new (key, token), counted from
     * push_token_leaves.applied_at (the day-old ones are pruned anyway). The same one presented again is not new, and is
     * never refused.
     */
    leavesPerDay: 20,
} as const;

/** A key's tokens registered in the last day and its tokens removed in the last day (KEY_PUSH_RULES.newTokensPerDay). */
function newTokensToday(publicKey: string): number {
    const dayAgo = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')`;
    // A tombstone of push_tokens is keyed `<key>|<token_id>` (db.ts deletePlainRows): this key's are a range of the primary key.
    return (db.prepare(`SELECT
            (SELECT COUNT(*) FROM push_tokens WHERE public_key = ? AND created_at > ${dayAgo})
          + (SELECT COUNT(*) FROM tombstones WHERE table_name = 'push_tokens' AND row_key >= ? AND row_key < ? AND deleted_at > ${dayAgo}) AS n`)
        .get(publicKey, `${publicKey}|`, `${publicKey}}`) as { n: number }).n;
}

/** Past KEY_PUSH_RULES.liveTokens, the key's stalest tokens go, never `kept` (the id of the one just registered), each with a tombstone. */
function dropStalestTokens(publicKey: string, kept: string): void {
    const stale = db.prepare(`SELECT token_id FROM push_tokens WHERE public_key = ? AND token_id != ?
        ORDER BY updated_at DESC, created_at DESC, token_id DESC LIMIT -1 OFFSET ?`).pluck().all(publicKey, kept, KEY_PUSH_RULES.liveTokens - 1) as string[];
    for (const t of stale) deletePlainRows('push_tokens', 'public_key = ? AND token_id = ?', publicKey, t);
    if (stale.length > 0) console.log(`[Push] ${publicKey.slice(0, 8)} holds more than ${KEY_PUSH_RULES.liveTokens} tokens: its ${stale.length} stalest removed`);
}

/**
 * What a key with no row here (neither a member's nor a visitor's) may store of push tokens (registerPushToken). Such a
 * key registers while it waits for the answer to its request to join here: the route takes a new token of one only with a
 * request members can still answer (routes/community.ts POST /api/push-tokens; web push W4), and what it sends such a key
 * is that answer, `join.answered`, and nothing else (engine/knocks.ts tellAskerAnswered). Its rows go when the request is
 * cancelled, declined or lapses (engine/knocks.ts dropAskerPhonesOf, tidyKnocks); once the key joins, none of this
 * applies. A key joining by an invite has its row by then. Refused, the app tries again within a minute, then less often
 * (apps/native utils/push-registrations.ts).
 */
export const STRANGER_PUSH_RULES = {
    /**
     * New tokens from one address in any 24 hours: a household, or a hall of newcomers setting up behind one address,
     * is well inside it; one address flooding stores at most 300 rows (about 200 KB) before the oldest are pruned.
     * Counted over writes_by_address (db/writes-by-address.ts), which is deleted once a day old.
     */
    perAddressPerDay: 10,
    /**
     * New tokens on this node in any 24 hours, from every address together, with one answer, 'busy', as the knocks' node
     * ceiling (engine/knocks.ts): an address costs nothing (an IPv6 /48 is 65,536 /64s), and so 30 days of these hold at
     * most about 20 MB. Far above the knocks' 30 a day, since joiners who register before their row is made count too.
     */
    perNodePerDay: 1000,
    /**
     * A token not registered again this many days is pruned (the app registers again at each start). As long as a knock
     * stays open (KNOCK_RULES.openDays), so an applicant whose phone registered as they knocked is reached as soon as
     * the answer makes their row.
     */
    keptDays: 30,
} as const;

/**
 * A new token of a key with no row here, or why not (STRANGER_PUSH_RULES): null when it may be stored, with its address
 * recorded; the month-old tokens of such keys go first. Only a new row counts: the same key and token again adds none.
 * Inside registerPushToken's transaction, on a main server.
 */
function admitStrangersToken(address: string | null): 'rate_limited' | 'busy' | null {
    // No tombstones: a key with no row's tokens never travel (engine/replication-manifest.ts MEMBERS_OWN).
    deletePlainRows('push_tokens', `created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
        AND public_key NOT IN (SELECT m.public_key FROM members m)`, `-${STRANGER_PUSH_RULES.keptDays} days`);
    return admitByAddress('push_token', address === null ? null : writeAddressHash(address), STRANGER_PUSH_RULES);
}

/**
 * What a key with no row here may have applied of leave statements (applyPushLeave; #1295 review 4126901144). Such a
 * key's leave only refuses a late registration of its own token, and never travels (engine/replication-manifest.ts
 * MEMBERS_OWN), but the route is open to anyone with a key, charged only to an address, and each is kept a day: without
 * these, one /64 could add about 270 MB a day. A phone presents one statement when an account leaves it; a key with no
 * row here is an account that never joined. Refused, the phone keeps the statement and presents it again later.
 */
export const STRANGER_LEAVE_RULES = {
    /** New leaves of keys with no row from one address in any 24 hours: a household's phones, many times over. */
    perAddressPerDay: 20,
    /** New leaves of keys with no row on this node in any 24 hours, from every address together ('busy'): about 3 MB. */
    perNodePerDay: 2000,
} as const;

/** How long a leave statement applied here refuses a registration the phone sent before it (SQLite date modifier). */
const PUSH_LEAVE_REMEMBERED = '-1 day';

/**
 * Clears the leaves applied longer ago than `?` (PUSH_LEAVE_REMEMBERED), on every leave applied, but for the key `?` and
 * token id `?` being applied: that row's upsert moves its stamp instead. Keys with no row here can add leaves too, so this
 * reads idx_push_token_leaves_applied_at (schema.sql), never a scan of the table (#1258 review 4116631125).
 *
 * No tombstones. A leave applied more than a day ago refuses nothing, and a standby deletes it by the same age rule
 * (engine/replication-manifest.ts `agedOut`) after each copy it imports. A tombstone would share its millisecond with the
 * same key and token's new row when that leave is applied again, and a standby that applies it after the row would lose
 * the new leave (#1295 review 4126285975). It would also let any key fill every copy with tombstones for 30 days
 * (review 4126286269).
 */
export const PUSH_LEAVE_PRUNE_SQL = `DELETE FROM push_token_leaves
    WHERE applied_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?) AND NOT (public_key = ? AND token_id = ?)`;

/**
 * A leave statement from `publicKey`, already verified (routes/community.ts `/api/push-tokens/leave/:publicKey`): that
 * key's row for `token` goes when its stamp is not later than `leftAt`, or it has none (an app from before leave
 * statements). A row stamped later is a registration made after the leave, on purpose (the same account back on the
 * same phone), and stays. No other key's row and no other token's is touched. For a day, a registration of the same key
 * and token stamped no later than `leftAt` is refused ({@link registerPushToken}). Returns how many rows went (0 or 1).
 *
 * A new (key, token) is refused past the key's day ('key_rate_limited', KEY_PUSH_RULES.leavesPerDay), and, for a key
 * with no row here, past its address's day or the node's ('rate_limited', 'busy'; STRANGER_LEAVE_RULES), from `address`
 * (the request's, as the limiters key it; null, this server's own code, counts toward the node's day only). Refused, it
 * changes nothing. The same (key, token) again is never refused.
 *
 * The token is named here by its id only (services/push-token-seal.ts); throws without this server's key.
 */
export function applyPushLeave(publicKey: string, token: string, leftAt: number, address: string | null = null): PushLeave {
    assertPlainTablesWritable();
    const tokenId = pushTokenId(token);
    return db.transaction((): PushLeave => {
        db.prepare(PUSH_LEAVE_PRUNE_SQL).run(PUSH_LEAVE_REMEMBERED, publicKey, tokenId);
        if (!db.prepare('SELECT 1 FROM push_token_leaves WHERE public_key = ? AND token_id = ?').get(publicKey, tokenId)) {
            const today = (db.prepare(`SELECT COUNT(*) AS n FROM push_token_leaves WHERE public_key = ?
                AND applied_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`).get(publicKey, PUSH_LEAVE_REMEMBERED) as { n: number }).n;
            const refused = today >= KEY_PUSH_RULES.leavesPerDay ? 'key_rate_limited'
                : hasMembersRow(publicKey) ? null
                    : admitByAddress('push_leave', address === null ? null : writeAddressHash(address), STRANGER_LEAVE_RULES);
            if (refused) {
                console.log(`[Push] A leave statement for ${publicKey.slice(0, 8)} is over the ${refused === 'busy' ? "node's" : refused === 'rate_limited' ? "address's" : "key's"} day; not applied`);
                return refused;
            }
        }
        // The phone's row goes with a tombstone, so a standby's copy drops it too (plain tables, design G4).
        const removed = deletePlainRows('push_tokens', 'public_key = ? AND token_id = ? AND (registered_at IS NULL OR registered_at <= ?)',
            publicKey, tokenId, leftAt);
        db.prepare(`INSERT INTO push_token_leaves (public_key, token_id, left_at) VALUES (?, ?, ?)
            ON CONFLICT (public_key, token_id) DO UPDATE SET
                left_at = MAX(push_token_leaves.left_at, excluded.left_at), applied_at = excluded.applied_at`).run(publicKey, tokenId, leftAt);
        console.log(`[Push] Leave statement for ${publicKey.slice(0, 8)}: ${removed} registration(s) removed`);
        return removed;
    })();
}

/** How many registrations a leave removed, or why it was refused (applyPushLeave). */
export type PushLeave = number | 'key_rate_limited' | 'rate_limited' | 'busy';

export function removePushToken(publicKey: string, token?: string): boolean {
    assertPlainTablesWritable();
    try {
        if (token) {
            deletePlainRows('push_tokens', 'public_key = ? AND token_id = ?', publicKey, pushTokenId(token));
        } else {
            // Remove all tokens for this user (logout from all devices)
            deletePlainRows('push_tokens', 'public_key = ?', publicKey);
        }
        console.log(`[Push] Removed token(s) for ${publicKey.slice(0, 8)}`);
        return true;
    } catch (e) {
        console.error('[Push] Failed to remove token:', e);
        return false;
    }
}

/**
 * A member's phones, each token opened for sending to it now (services/push-token-seal.ts): what the caller holds in
 * memory, never stores. A row this server's key doesn't open is left out (its boot removes such rows). `open`: a send to
 * many members passes one opener, so the key file is read once.
 */
export function getPushTokens(publicKey: string, open: PushTokenOpener = pushTokenOpener()): { tokenId: string; token: string; platform: string; lang: Lang | null }[] {
    const rows = db.prepare(`SELECT token_id, token_box, platform, lang FROM push_tokens WHERE public_key = ?`).all(publicKey) as
        { token_id: string; token_box: string; platform: string; lang: string | null }[];
    const phones: { tokenId: string; token: string; platform: string; lang: Lang | null }[] = [];
    for (const r of rows) {
        const token = open(publicKey, r.token_id, r.token_box);
        // Only a language BeanPool writes: a row a hand or an older build wrote otherwise is English.
        if (token !== null) phones.push({ tokenId: r.token_id, token, platform: r.platform, lang: isLang(r.lang) ? r.lang : null });
    }
    return phones;
}

// ===================== MEMBER PREFERENCES =====================

export function getMemberPreference(publicKey: string, prefKey: string): string {
    const row = db.prepare(`SELECT pref_value FROM member_preferences WHERE public_key = ? AND pref_key = ?`).get(publicKey, prefKey) as any;
    if (prefKey === 'notify_knocks') return row?.pref_value ?? 'false';
    return row?.pref_value ?? 'true'; // Default to 'true' (enabled)
}

/**
 * The push settings a member sets (setMemberPreferences): which pushes reach their phone, one per dispatchPushNotification
 * category (`notify_<category>`), and their event reminders, as the apps send them. Holiday mode is not one of them;
 * setHolidayMode alone switches it, after its open-trades check. A visitor's row sets these too (visitor-allowlist.ts). The
 * only other preferences a member sets are their Home's (HOME_PREFERENCE_KEYS, engine/home-preferences.ts), a member's alone.
 */
export const PUSH_PREFERENCE_KEYS: readonly string[] = ['notify_chat', 'notify_marketplace', 'notify_escrow', 'notify_recovery', 'notify_knocks', ASKED_PUSH_PREF, FORUM_PUSH_PREF, NEW_EVENT_PUSH_PREF, 'eventReminderOffsets'];

/**
 * "Show me as a connection in common" (docs/trust-profile-and-trade-safety.md §2), on unless the member turns it off: off,
 * getTrustProfileForViewer never names them to anyone, nor counts them. Set with the push settings (setMemberPreferences,
 * true or false) by a member, never a visitor; served to the member alone.
 */
export const SHOW_AS_CONNECTION_PREF = 'show_as_connection_in_common';

/** A body of preferences that names push settings and nothing else: an object, not a list, whose every key is in PUSH_PREFERENCE_KEYS. */
export function namesOnlyPushSettings(preferences: unknown): preferences is Record<string, unknown> {
    return !!preferences && typeof preferences === 'object' && !Array.isArray(preferences)
        && Object.keys(preferences).every(key => PUSH_PREFERENCE_KEYS.includes(key));
}

export const HOLIDAY_NOT_A_PREFERENCE_MESSAGE =
    word("Holiday mode isn't saved with your preferences. Switch it with Holiday mode in Settings, which first checks you have no trades in progress.");
export const SHOW_AS_CONNECTION_MEMBERS_ONLY_MESSAGE = word('Only a member of this community shows as a connection in common.');
/** Requests to join go to members who may answer (front doors S1, design §5.2): a visitor's row can't, so it isn't told. */
export const KNOCK_PUSH_MEMBERS_ONLY_MESSAGE = word('Only a member of this community is told when someone asks to join.');
/** A body naming a key that is neither a push setting nor a Home key. */
export const NOT_A_PUSH_SETTING_MESSAGE =
    `Only your notification settings, your Home and whether you show as a connection in common are saved here: ${[...PUSH_PREFERENCE_KEYS, ...HOME_PREFERENCE_KEYS, SHOW_AS_CONNECTION_PREF].join(', ')}, each sent by name.`;
export const PUSH_TOGGLE_MESSAGE = 'A notification setting is on or off: send true or false.';

/**
 * Every preference this member has, with the defaults for the ones they have never touched, and holiday mode once
 * setHolidayMode has written it. A row under any other key (setMemberPreferences stored whatever it was given until it
 * took only PUSH_PREFERENCE_KEYS) stays in the table and is served to nobody.
 *
 * `eventReminderOffsets` is the odd one out and is spelled in camelCase, as a real array: the notification
 * toggles are booleans-as-strings because that is all they have ever needed, while a reminder choice is a
 * list of minutes (docs/events-on-the-map.md §2.2). Serving it here rather than as a raw `pref_value` means
 * the client never has to know it is stored as JSON, and never has to guess the `[1440]` default.
 *
 * `reader`, the verified signer: when it is the member, their Home's keys too (engine/home-preferences.ts), each one they
 * have saved. Nobody else is ever served them, whatever ENFORCE_READ_AUTH says: a layout says what someone cares about.
 */
export function getMemberPreferences(publicKey: string, reader?: string): Record<string, string | number[] | string[] | HomeLayout | TourRecord> {
    const rows = db.prepare(`SELECT pref_key, pref_value FROM member_preferences WHERE public_key = ?`).all(publicKey) as any[];
    const prefs: Record<string, string | number[] | string[] | HomeLayout | TourRecord> = {
        notify_chat: 'true',
        notify_marketplace: 'true',
        notify_escrow: 'true',
        notify_recovery: 'true',
        notify_knocks: 'false',
        // "When a neighbour asks for something I'm into" (engine/asked-push.ts): on until the member turns it off.
        [ASKED_PUSH_PREF]: 'true',
        // The Forum switch (engine/forum-notices.ts, slice F5): its four kinds, on until the member turns it off.
        [FORUM_PUSH_PREF]: 'true',
        // "When someone posts a new event" (engine/event-new-push.ts, slice NEa): on until the member turns it off.
        [NEW_EVENT_PUSH_PREF]: 'true',
    };
    for (const r of rows) {
        // The stored reminders key (EVENT_REMINDER_PREF_KEY) isn't one of these either: it is served as eventReminderOffsets below.
        if (r.pref_key === 'holiday_mode' || PUSH_PREFERENCE_KEYS.includes(r.pref_key)) prefs[r.pref_key] = r.pref_value;
    }
    prefs.eventReminderOffsets = getMemberDefaultReminderOffsets(publicKey);
    if (reader === publicKey) {
        Object.assign(prefs, ownHomePreferences(publicKey));
        prefs[SHOW_AS_CONNECTION_PREF] = rows.find(r => r.pref_key === SHOW_AS_CONNECTION_PREF)?.pref_value === 'false' ? 'false' : 'true';
    }
    return prefs;
}

/**
 * THROWS on a body it refuses: a key that is neither one of PUSH_PREFERENCE_KEYS nor one of HOME_PREFERENCE_KEYS
 * (holiday mode among them, which only setHolidayMode switches, after its open-trades check), a notification toggle that
 * isn't true or false, a rejected `eventReminderOffsets`, a Home key engine/home-preferences.ts refuses, or a Home key
 * from a key that isn't a member here. Still returns false for a storage failure — the route turns the throw into a 400
 * and the false into its existing `{ success: false }`. A refused body writes nothing: silently storing four valid
 * toggles and dropping a fifth, invalid value is how a member ends up believing they set a reminder they will never get.
 * A Home layout older than the one kept is not a refusal: the rest of the body is written and the newer layout stays.
 */
export function setMemberPreferences(publicKey: string, preferences: unknown): boolean {
    // Validated BEFORE the transaction opens: anything refused here refuses the whole write.
    if (!!preferences && typeof preferences === 'object' && Object.prototype.hasOwnProperty.call(preferences, 'holiday_mode')) {
        throw new Error(HOLIDAY_NOT_A_PREFERENCE_MESSAGE);
    }
    const isHomeKey = (key: string) => HOME_PREFERENCE_KEYS.includes(key);
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)
        || !Object.keys(preferences).every(key => PUSH_PREFERENCE_KEYS.includes(key) || isHomeKey(key) || key === SHOW_AS_CONNECTION_PREF)) {
        throw new Error(NOT_A_PUSH_SETTING_MESSAGE);
    }
    const body = preferences as Record<string, unknown>;
    for (const [key, value] of Object.entries(body)) {
        if (key !== 'eventReminderOffsets' && !isHomeKey(key) && typeof value !== 'boolean') throw new Error(PUSH_TOGGLE_MESSAGE);
    }
    const hasOffsets = Object.prototype.hasOwnProperty.call(body, 'eventReminderOffsets');
    const offsets = hasOffsets ? parseReminderOffsets(body.eventReminderOffsets) : undefined;
    if (hasOffsets && offsets === null) {
        // There is no "my default" above a default. `[]` is how a member turns reminders off.
        throw new Error(BAD_OFFSETS_MESSAGE);
    }
    // A Home is a member's: a key with no row here, or a visitor's row, keeps none (the visitor gate refuses it first).
    const namesHome = Object.keys(body).some(isHomeKey);
    if (namesHome && !getActingMember(publicKey)) throw new Error(HOME_MEMBERS_ONLY_MESSAGE);
    if (Object.prototype.hasOwnProperty.call(body, SHOW_AS_CONNECTION_PREF) && !getActingMember(publicKey)) throw new Error(SHOW_AS_CONNECTION_MEMBERS_ONLY_MESSAGE);
    // Turning it off is anyone's (a visitor's row keeps its push switches); turning it on, a member's alone.
    if (body.notify_knocks === true && !getActingMember(publicKey)) throw new Error(KNOCK_PUSH_MEMBERS_ONLY_MESSAGE);
    const homeWrites = namesHome ? homePreferenceWrites(publicKey, body) : [];
    const nonHomeEntries = Object.entries(body).filter(([k]) => k !== 'eventReminderOffsets' && !isHomeKey(k));
    if (nonHomeEntries.length === 0 && homeWrites.length === 0 && offsets === undefined) {
        return true;
    }
    try {
        const stmt = db.prepare(`INSERT OR REPLACE INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, ?, ?)`);
        const tx = db.transaction(() => {
            for (const [key, value] of Object.entries(body)) {
                if (key === 'eventReminderOffsets' || isHomeKey(key)) continue;
                stmt.run(publicKey, key, String(value));
            }
            for (const [key, value] of homeWrites) stmt.run(publicKey, key, value);
            // A preference is on no column of the member's row, so the row is stamped here, as setHolidayMode does: delta
            // sync carries a member's preferences with their row, to a standby (engine sync.ts exportSyncState).
            db.prepare(`UPDATE members SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE public_key = ?`).run(publicKey);
            if (offsets != null) setMemberDefaultReminderOffsets(publicKey, offsets);
        });
        tx();
        // Keys only: a Home layout and interests say what someone cares about, and stay out of the log.
        console.log(`[Prefs] Updated preferences for ${publicKey.slice(0, 8)}: ${Object.keys(body).join(', ')}`);
        return true;
    } catch (e) {
        console.error('[Prefs] Failed to set preferences:', e);
        return false;
    }
}

// ===================== HOLIDAY MODE =====================

// Is this member on holiday? Queried directly (NOT via getMemberPreference, which defaults
// UNSET keys to 'true' — that default would read every member as away). Absent → false.
export function isOnHoliday(publicKey: string): boolean {
    const row = db.prepare(`SELECT pref_value FROM member_preferences WHERE public_key = ? AND pref_key = 'holiday_mode'`).get(publicKey) as any;
    return row?.pref_value === 'true';
}

// Open (in-flight) trades where this member is a party — a requested or escrow-funded deal.
// Holiday mode may only be switched ON when this is zero: going away mid-deal would strand a
// counterparty's escrow or an open request.
export function countOpenTrades(publicKey: string): number {
    // A standing deal's period where this member is the payee doesn't count (DESIGN-standing-deals-fable §2.5): a payee may
    // go on holiday while their standing deals run. The payer is held back by setHolidayMode's own standing-deal check.
    const row = db.prepare(
        `SELECT COUNT(*) as n FROM marketplace_transactions WHERE (buyer_pubkey = ? OR seller_pubkey = ?) AND status IN ('requested','pending')
           AND NOT (standing_id IS NOT NULL AND seller_pubkey = ?)`
    ).get(publicKey, publicKey, publicKey) as any;
    return row?.n || 0;
}

// Stable prefix so clients can detect the holiday-block and prompt "turn off holiday mode".
export const HOLIDAY_MODE_ERROR = 'HOLIDAY_MODE: turn off holiday mode in Settings before trading.';

export function assertNotOnHoliday(publicKey: string): void {
    if (isOnHoliday(publicKey)) throw new Error(HOLIDAY_MODE_ERROR);
}

/**
 * Switch holiday mode on/off. Turning it ON is gated on having zero open trades — otherwise a
 * counterparty would be left with escrow locked or an unanswered request. On holiday, the
 * member's Offers are hidden from the marketplace feed (getPosts) and they can neither post nor
 * initiate trades (assertNotOnHoliday). No trades or floors change. Throws with `.openTrades`
 * set when blocked so the client can name the count.
 */
export function setHolidayMode(publicKey: string, enabled: boolean): { ok: true; openTrades: number } {
    if (!getActingMember(publicKey)) throw new Error(word('Member not found'));
    // A payer with a standing deal still running (between its periods too) stops it first (DESIGN-standing-deals-fable §2.5).
    const standingTitle = enabled ? standingDealBlockingHoliday(publicKey) : null;
    if (standingTitle !== null) {
        const err: any = new Error(standingLines.holidayPayer(standingTitle));
        err.openTrades = Math.max(1, countOpenTrades(publicKey));
        err.code = 'standing_deal_running';
        throw err;
    }
    const open = countOpenTrades(publicKey);
    if (enabled && open > 0) {
        const err: any = new Error(trn(open, 'You have {n} active trade in progress. Complete or cancel it before switching on holiday mode.',
            'You have {n} active trades in progress. Complete or cancel them before switching on holiday mode.'));
        err.openTrades = open;
        throw err;
    }
    const was = isOnHoliday(publicKey);
    db.transaction(() => {
        db.prepare(`INSERT OR REPLACE INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, 'holiday_mode', ?)`).run(publicKey, enabled ? 'true' : 'false');
        // Holiday is on no listing and no column of the member's row, so a real switch stamps the row's
        // board_standing_changed_at itself: a phone's delta sync takes their listings off its Market by it, and puts
        // them back (engine posts.ts getPosts). And updated_at with it, so delta sync takes the stamp to a standby.
        if (was !== enabled) {
            db.prepare(`UPDATE members SET board_standing_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE public_key = ?`).run(publicKey);
        }
    })();
    broadcast({ type: 'profile_updated', publicKey });
    // Their listings leave the board, or come back.
    if (was !== enabled) ringListingDoorbell(enabled ? 'post_removed' : 'post_updated');
    return { ok: true, openTrades: open };
}

// ===================== GENERIC PUSH DISPATCHER =====================

/**
 * A push's category: the member's preference that gates it (`notify_<category>`), and its Android channel. `forum`: the
 * forum's four kinds (engine/forum-notices.ts), on the phone's own BeanPool channel, which every phone already has.
 */
export type PushCategory = 'chat' | 'marketplace' | 'escrow' | 'recovery' | 'knocks' | 'forum';

/**
 * Notices to a node's owners about the server itself (services/alerts.ts, services/standby-health.ts), and to its owners and
 * admins about someone several members have blocked (engine/blocked-by-count.ts): sent whatever their category toggles say.
 * They ride the marketplace category only for its Android channel; turning off
 * "Marketplace Activity" is about requests and approvals, not the server (#1738 review).
 */
const OWNER_SERVER_KINDS: ReadonlySet<PushNoticeKind> = new Set<PushNoticeKind>(['owner.alert', 'owner.standby', 'owner.blocks']);

/**
 * The kinds of push that carry a member's own line, which nobody who has blocked them gets (dispatchPushNotification). The
 * forum's reply and mention too: engine/forum-notices.ts leaves those members out already, and this holds it here as well.
 */
const BLOCKED_AUTHORS_LINE_KINDS: ReadonlySet<PushNoticeKind> = new Set<PushNoticeKind>(['chat.group', 'chat.mention', 'forum.reply', 'forum.mention']);

/**
 * Generic push notification dispatcher with category-based preference gating,
 * app icon badge counts, and Android channelId routing.
 * Fire-and-forget pattern. Returns how many notifications it handed to the push service
 * (one per registered phone of each recipient who has this category on).
 *
 * The only way a push leaves this server: every sender comes here, and nothing else calls the push service. On a
 * standby, nothing is sent and it answers 0 (design G4): the tokens it holds are its main server's, copied so a server
 * that takes over reaches every phone at once, and every push a member is owed is the main server's to send. A standby
 * that sent its own would double it, or send one about something only the standby did.
 *
 * A push says nothing private (scratch/global-node/DESIGN-push-relay-fable.md §4.1, §4.3; @beanpool/core push-notice.ts):
 * it goes out with `kind`'s fixed words and a signed notice as its `data` (the kind, a random id new for each recipient,
 * the time, the community, the signature), and nothing else. `title`, `body` and `data` are what the sender wrote (who,
 * which listing, how many beans, where a tap lands): they stay on this server as the notice's details, which only the
 * recipient reads (engine/push-notices.ts, GET /api/notices/push/:id), and none of them reaches Expo, Apple or Google.
 *
 * Browsers too (services/web-push.ts, DESIGN-web-notifications-fable.md §2.2), after Expo's part, with the same words and
 * notice, encrypted to the browser (engine/web-push-subscriptions.ts webPushTargetOpener): every kind to a member's own
 * browsers (W2), under the same switch as their phones, and `join.answered` to the browser an applicant asked to be told
 * on (W1), for `options.ttlSeconds`. Each kind's TTL, urgency and topic are webPushDelivery's (a chat's topic is its kind,
 * so a browser away for a while gets one message of it, not every one).
 *
 * Answers how many messages went to the push services (a phone's to Expo, a browser's by web push). {@link deliverPushNotices}
 * also says how many members were told: a notice kept for them is on their bell (web notifications W0), a phone or not.
 */
export function dispatchPushNotification(...args: Parameters<typeof deliverPushNotices>): number {
    return deliverPushNotices(...args).sent;
}

/**
 * {@link dispatchPushNotification}, answering both counts: `sent`, the messages handed to Expo and to web push, and `told`,
 * the members a notice was kept for (each one's bell lists it, whether a phone of theirs is registered here or not). A
 * sender that tells one member instead of another asks `told`: a member with only the web app is told by their bell.
 */
export function deliverPushNotices(
    targetPubkeys: string[],
    actorPubkey: string,
    title: string,
    body: string,
    data: Record<string, any>,
    categoryId: PushCategory,
    kind: PushNoticeKind,
    /**
     * Do every step of the work but the last two: the notices are not kept and nothing goes to Expo. A line that is
     * withheld from its recipient (engine/withheld-lines.ts) takes the load a stored line's push does, so the sender's next
     * request can't tell the two apart (#1403 re-review).
     */
    rehearsal = false,
    /**
     * `ttlSeconds`: how long a browser's push may wait (web push W1). `detailsFor`: what one recipient's details carry beside
     * `data` (their kept copy, `noticeId`: kept-notices.ts keptNoticeDetails), never in the push. `bellOnly`: the notices are
     * kept and each member's open apps hear of theirs, under the same switch, but nothing goes to Expo or a browser (a forum
     * mention from someone who was pushed about within the hour, engine/forum-notices.ts).
     */
    options: { ttlSeconds?: number; detailsFor?: PushDetailsFor; bellOnly?: boolean } = {},
): { sent: number; told: number } {
    const none = { sent: 0, told: 0 };
    if (getNodeRole() === 'backup') return none;
    // Filter out the actor and SYSTEM from targets. A push that carries the blocked member's own line never reaches
    // someone who has blocked them (engine/member-blocks.ts): a line or an @mention in a group's chat, which is shared and
    // shows them the line, comes with no push. Only those kinds: a direct line from them is withheld before any push
    // (engine/messaging.ts sendMessage), so `chat.message` here is someone else's or the node's own (the admin page's
    // message, under the operator's key), and a vote to replace a convenor (`group.lead`), a trade's, a recovery's and
    // every other notice still go, whoever caused them (#1403 review).
    const blockers = BLOCKED_AUTHORS_LINE_KINDS.has(kind) ? blockersOf(actorPubkey) : null;
    const recipients = targetPubkeys.filter(pk => pk !== actorPubkey && pk !== 'SYSTEM' && !blockers?.has(pk));
    if (recipients.length === 0) return none;

    const prefKey = `notify_${categoryId}`;
    
    // Map categoryId to Android channelId
    const channelMap: Record<string, string> = {
        chat: 'chat',
        marketplace: 'marketplace',
        escrow: 'escrow',
        recovery: 'recovery',
        knocks: 'knocks',
        forum: 'default',
    };

    // Map categoryId to notification sound
    const soundMap: Record<string, string> = {
        chat: 'default',      // Softer sound for chat (uses system default for now)
        marketplace: 'default',
        escrow: 'default',
        recovery: 'default',
        knocks: 'default',
        forum: 'default',
    };

    // The kind's words in each phone's language (its registration's `lang`; English without one), once per language a send.
    const wordsByLang = new Map<Lang | null, { title: string; body: string }>();
    const phoneWords = (lang: Lang | null) => {
        let w = wordsByLang.get(lang);
        if (!w) wordsByLang.set(lang, w = pushNoticeWords(kind, wordsIn(lang)));
        return w;
    };
    const sentAt = Math.floor(Date.now() / 1000);
    const allMessages: any[] = [];
    // Whose phone each message is for, by position: Expo answers with a ticket per message, in the order sent. The token
    // is here only for the ticket's check, in memory, while this send lasts.
    const phones: { publicKey: string; tokenId: string; token: string }[] = [];
    const notices: PushNoticeRow[] = [];
    const webSends: WebPushSend[] = [];
    // The key read once for the whole send (an announcement reaches every member's phones and browsers).
    const open = pushTokenOpener();
    const browsersOf = webPushTargetOpener();

    for (const pk of recipients) {
        // Check user's notification preference for this category
        // Owners and admins are always told someone asked to join (front doors S1, design §5.2): their switch isn't read
        // for it. The role is looked up for that kind only.
        // The applicant who tapped "Tell me when they answer" asked for exactly this one (web push W1), and has no switches.
        const alwaysTold = OWNER_SERVER_KINDS.has(kind) || kind === 'join.answered'
            || ((kind === 'community.knock' || kind === 'community.knock-shared') && ['owner', 'admin'].includes(nodeRoleOf(pk) ?? ''));
        const pref = alwaysTold ? null : getMemberPreference(pk, prefKey);
        if (pref === 'false') {
            console.log(`[Push] Skipped ${pk.slice(0, 8)} — ${prefKey} disabled`);
            continue;
        }

        // The bell (DESIGN-web-notifications-fable.md §2.1): the notice is kept for every member here it is for, a phone
        // or not, so the web app, and a phone with no push, list what the phone is buzzed with. Not for a key that can't
        // read it here (no member, a visitor's row, a closed account) unless a phone of theirs is registered, as before;
        // a key with no row at all is a phone waiting for the answer to its request to join (web push W4), and is told
        // that answer and nothing else, as its browser is (engine/web-push-subscriptions.ts webPushTargetOpener). The row
        // is looked up only for a key with a phone here.
        const held = getPushTokens(pk, open);
        const tokens = held.length === 0 || kind === 'join.answered' || hasMembersRow(pk) ? held : [];
        const browsers = browsersOf(pk, kind);
        if (tokens.length === 0 && browsers.length === 0 && !passesReadGate(pk)) continue;

        // One notice per recipient, the same on each of their phones and browsers.
        const notice = newPushNotice(kind, pk, sentAt);
        const extra = options.detailsFor?.(pk);
        notices.push({ id: notice.id, recipient: pk, kind, title, body, data: extra ? { ...data, ...extra } : data, sentAt });
        if (tokens.length === 0 && browsers.length === 0) continue;

        // The badge sets the app icon: the unread lines in the chats the member's list shows, and no others.
        const totalUnread = getListedUnreadTotal(pk);

        for (const { tokenId, token, platform, lang } of tokens) {
            const words = phoneWords(lang);
            const msg: any = {
                to: token,
                sound: soundMap[categoryId] || 'default',
                title: words.title,
                body: words.body,
                data: notice.data,
                badge: totalUnread,
                categoryId,
            };

            // iOS: a chat's notice wakes the app, as it did when a conversation id in the data decided it. The forum's sit in the
            // Chat tab too, but the app has nothing to fetch in the background for them.
            if (platform === 'ios' && PUSH_NOTICE_KINDS[kind].tab === 'chats' && !kind.startsWith('forum.')) {
                msg._contentAvailable = true;
            }

            // Android: route to the correct notification channel
            if (platform === 'android') {
                msg.channelId = channelMap[categoryId] || 'default';
            }

            allMessages.push(msg);
            phones.push({ publicKey: pk, tokenId, token });
        }

        for (const { subId, lang, target } of browsers) {
            const words = phoneWords(lang);
            webSends.push({
                publicKey: pk, subId, target, ...webPushDelivery(kind, options.ttlSeconds),
                payload: { title: words.title, body: words.body, data: notice.data, tab: PUSH_NOTICE_KINDS[kind].tab },
            });
        }
    }

    if (rehearsal || notices.length === 0) return none;
    keepPushNotices(notices);
    // Each member's open apps hear of their own at once (the bell's count): the id and kind, never the words.
    for (const n of notices) tellBell(n.recipient, { type: 'push_notice', id: n.id, kind: n.kind });
    const told = notices.length;
    if (options.bellOnly || (allMessages.length === 0 && webSends.length === 0)) return { sent: 0, told };

    // Batch send to Expo (max 100 per request)
    for (let i = 0; i < allMessages.length; i += 100) {
        const batch = allMessages.slice(i, i + 100);
        const batchPhones = phones.slice(i, i + 100);
        // With EXPO_ACCESS_TOKEN set, `Authorization: Bearer` it too (config/expo-access-token.ts); unset, as it always was.
        fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: expoPushHeaders(),
            body: JSON.stringify(batch),
        }).then(async res => {
            if (!res.ok) console.warn(`[Push] Expo API returned ${res.status}`);
            else console.log(`[Push] Sent ${batch.length} notification(s) for category=${categoryId}`);
            await readExpoAnswer(res, batchPhones);
        }).catch(err => {
            console.warn('[Push] Failed to send push notification:', sanitizeMessage(String(err?.message ?? err)));
        });
    }
    sendWebPushes(webSends);
    return { sent: allMessages.length + webSends.length, told };
}

/**
 * What Expo said about a batch beyond its HTTP status (design §4.4): a ticket per message, in the order sent. A phone Expo
 * says is gone (`DeviceNotRegistered`: the app was removed, or its token no longer works) has that one registration here
 * removed, with its tombstone so a standby drops it too. Any other refusal (`UNAUTHORIZED` for a missing or refused access
 * token, a rate limit, credentials) is logged once per code and counted for diagnostics (pushServiceRefusals). Never
 * logs a push token. Never throws.
 */
async function readExpoAnswer(res: Response, phones: readonly { publicKey: string; tokenId: string; token: string }[]): Promise<void> {
    let answer: any;
    try {
        answer = await res.json();
    } catch {
        return;
    }
    if (Array.isArray(answer?.errors)) {
        for (const e of answer.errors) notePushRefusal(typeof e?.code === 'string' ? e.code : `HTTP ${res.status}`);
    }
    const tickets: any[] = Array.isArray(answer?.data) ? answer.data : [];
    let gone = 0;
    for (let i = 0; i < Math.min(tickets.length, phones.length); i++) {
        const ticket = tickets[i];
        if (ticket?.status !== 'error') continue;
        const code = typeof ticket?.details?.error === 'string' ? ticket.details.error : 'unknown';
        if (code !== 'DeviceNotRegistered') {
            notePushRefusal(code);
            continue;
        }
        const phone = phones[i];
        // A ticket naming another token than the one sent in its place is not about this registration.
        const named = ticket?.details?.expoPushToken;
        if (typeof named === 'string' && named !== phone.token) continue;
        try {
            gone += deletePlainRows('push_tokens', 'public_key = ? AND token_id = ?', phone.publicKey, phone.tokenId);
        } catch (e: any) {
            console.warn('[Push] Could not remove a phone Expo says is gone:', sanitizeMessage(String(e?.message ?? e)));
        }
    }
    if (gone > 0) console.log(`[Push] Expo says ${gone} phone(s) no longer take notifications: their registrations were removed.`);
}

const pushRefusals = new Map<string, { count: number; firstAt: string; lastAt: string }>();

function notePushRefusal(code: string): void {
    const at = new Date().toISOString();
    const seen = pushRefusals.get(code);
    if (seen) {
        seen.count++;
        seen.lastAt = at;
        return;
    }
    pushRefusals.set(code, { count: 1, firstAt: at, lastAt: at });
    const why = code === 'UNAUTHORIZED'
        ? 'Expo wants an access token for these notifications, and this server sends none it accepts (EXPO_ACCESS_TOKEN).'
        : 'some notifications were not delivered.';
    console.warn(`[Push] Expo refused notifications (${code}): ${why} Said once; diagnostics count each one.`);
}

/** What Expo refused since this server started, by Expo's code: for diagnostics. Never a token. */
export function pushServiceRefusals(): Record<string, { count: number; firstAt: string; lastAt: string }> {
    return Object.fromEntries([...pushRefusals].map(([code, r]) => [code, { ...r }]));
}

/**
 * The members a push of this category would reach now, as dispatchPushNotification decides it: a phone of theirs has
 * registered its token here, and they haven't switched the category off. Only `publicKey`, when given.
 */
export function pushableMembers(categoryId: 'chat' | 'marketplace' | 'escrow' | 'recovery', publicKey?: string): Set<string> {
    const off = `NOT EXISTS (SELECT 1 FROM member_preferences p WHERE p.public_key = t.public_key AND p.pref_key = ? AND p.pref_value = 'false')`;
    const rows = (publicKey === undefined
        ? db.prepare(`SELECT DISTINCT t.public_key AS pk FROM push_tokens t WHERE ${off}`).all(`notify_${categoryId}`)
        : db.prepare(`SELECT DISTINCT t.public_key AS pk FROM push_tokens t WHERE t.public_key = ? AND ${off}`).all(publicKey, `notify_${categoryId}`)) as { pk: string }[];
    return new Set(rows.map(r => r.pk));
}

/**
 * Dispatches Expo Push Notifications for Escrow lifecycle events.
 * Delegates to the generic dispatchPushNotification with categoryId='escrow'.
 */
export function sendPushNotification(postId: string, type: SystemMessageType, meta: SystemMessageMetadata, participantPubkeys: string[]) {
    // Build notification payload based on event type
    const post = db.prepare("SELECT title FROM posts WHERE id = ?").get(postId) as any;
    const postTitle = post?.title || 'a post';
    const actorMember = meta.actorPubkey ? (getMember(meta.actorPubkey) as any) : null;
    const actorName = actorMember?.callsign || 'Someone';

    const notificationMap: Partial<Record<SystemMessageType, { title: string; body: string; data: any }>> = {
        [SystemMessageType.ESCROW_CREATED]: {
            title: '🤝 Deal Under Way',
            body: `A deal is under way for "${postTitle}"`,
            data: { screen: 'post', postId }
        },
        [SystemMessageType.ESCROW_FUNDED]: {
            title: '🤝 Beans Held in Trust',
            body: `${formatHundredths(meta.amount_c, 'en')} Beans are held in trust for "${postTitle}"`,
            data: { screen: 'post', postId }
        },
        [SystemMessageType.ESCROW_RELEASED]: {
            title: '✅ Beans Released!',
            body: `Payment of ${formatHundredths(meta.amount_c, 'en')} Beans released for "${postTitle}"`,
            data: { screen: 'post', postId }
        },
        [SystemMessageType.ESCROW_CANCELLED]: {
            title: '❌ Deal Cancelled',
            body: `Deal for "${postTitle}" was cancelled. Any Beans held in trust went back to the buyer.`,
            data: { screen: 'post', postId }
        },
        [SystemMessageType.DISPUTE_OPENED]: {
            title: '⚠️ Dispute Opened',
            body: `A dispute has been opened for "${postTitle}"`,
            data: { screen: 'post', postId }
        },
        [SystemMessageType.ESCROW_DISPUTE_RESOLVED]: {
            title: '⚖️ Dispute Resolved',
            body: `Dispute arbitrated by ${meta.resolvedByName || 'a community admin'} for "${postTitle}": ${meta.resolution || 'Resolved'}`,
            data: { screen: 'post', postId }
        },
        [SystemMessageType.REVIEW_LEFT]: {
            title: '⭐ New Review',
            body: `${actorName} left a review on "${postTitle}"`,
            data: { screen: 'post', postId }
        }
    };

    const notification = notificationMap[type];
    if (!notification) return;

    dispatchPushNotification(
        participantPubkeys,
        meta.actorPubkey || 'SYSTEM',
        notification.title,
        notification.body,
        notification.data,
        'escrow',
        type === SystemMessageType.REVIEW_LEFT ? 'review.new' : 'trade.update'
    );
}

// ===================== GROUPS & CONVENOR MODERATION (§9) =====================

// Seeded from the clock like the other list versions (engine/versions.ts): starting at 1 on every boot handed
// out ETags a client had already cached from before a restart or a restore, and it got a 304 for stale groups.
let _groupsVersion = Date.now();
export function getGroupsVersion(): number { return _groupsVersion; }
export function bumpGroupsVersion(): void { _groupsVersion++; }

function getGroupActiveMemberRecipients(groupId: string, extraPubkeys: string[] = []): string[] {
    const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(groupId) as any[];
    return Array.from(new Set([...rows.map(r => r.member_pubkey), ...extraPubkeys.filter(Boolean)]));
}

/**
 * Who hears that an invitation to a group was made, declined or withdrawn: the group's active convenors, the person invited
 * and the member who made it. Never the group at large: who is invited is for the people who may read it
 * (GET /api/groups/:id/invitations, engine/group-invitations.ts).
 */
function invitationAudience(groupId: string, ...extraPubkeys: Array<string | null | undefined>): string[] {
    const convenors = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND role = 'convenor' AND status = 'active'").all(groupId) as any[];
    return Array.from(new Set([...convenors.map(r => r.member_pubkey as string), ...extraPubkeys.filter((k): k is string => !!k)]));
}

/**
 * A group's picture as it is stored: it rides in every group listing, so without its metadata (G9a-3). Held to the
 * photo rule first (a JPEG, PNG, WebP or GIF whose bytes really are one, as a data URL or bare base64), because a
 * format the strip does not know — HEIC, AVIF, TIFF — would keep its GPS, and no app sends one. Any other string
 * (a URL, a `bundled://` name) is unchanged.
 */
function storableGroupPicture(avatarUrl: string | undefined): string | undefined {
    const refusal = photoValueRefusal(avatarUrl);
    if (refusal) throw photoRefusalError(refusal, AVATAR_FORMAT_ERROR);
    return stripImageValue(avatarUrl);
}

export function createGroup(params: CreateGroupParams): Group {
    const incomingBytes = incomingPhotoBytes(params.avatarUrl);
    if (incomingBytes > 0) assertMayStorePhotoBytes(params.createdBy, incomingBytes);
    // The creator holds the chat's keys from its first epoch (engine/group-keys.ts fromEpochOf), written with the row.
    const res = db.transaction(() => {
        const made = createGroupEngine(db, { ...params, avatarUrl: storableGroupPicture(params.avatarUrl) });
        setMembershipFromEpoch(made.id, params.createdBy, 1);
        return made;
    })();
    if (incomingBytes > 0) recordStoredPhotoBytes(params.createdBy, incomingBytes);
    // Every group owns its chat from the start, with its convenor in it (decision 3).
    ensureGroupThread(res.id);
    bumpGroupsVersion();
    // As a list sends it (#1493): a description stored before its limit goes to every socket as its preview, never whole.
    if (res.joinPolicy === 'open') {
        broadcast({ type: 'group_created', group: groupAsListed(res) });
    } else {
        const recipients = getGroupActiveMemberRecipients(res.id, [params.createdBy]);
        broadcast({ type: 'group_created', group: groupAsListed(res) }, recipients);
    }
    return res;
}

/** A place circle, made by the node for `createdBy` and the people near them (engine/place-circles.ts). */
export function createPlaceCircle(createdBy: string, placeCell: string): string {
    return createGroup({
        name: PLACE_CIRCLE_WORDS.name, description: PLACE_CIRCLE_WORDS.purpose, category: 'working_group',
        // Hidden from everyone outside it, so an outsider's read of it is the 404 of no group at all (the engine's header).
        joinPolicy: 'invite_only', createdBy, kind: GROUP_KIND_CIRCLE, placeCell,
    }).id;
}

/**
 * Seats someone in a place circle on their own "I'd help start one here". As an old app's join does: no epoch, so the
 * chat's current key (if it has one yet) goes stale and the next writer's app rotates it to everyone seated.
 */
export function addPlaceCircleMember(groupId: string, pubkey: string): void {
    const wasActive = isGroupMemberEngine(db, groupId, pubkey);
    const res = withMembershipEpoch(groupId, pubkey, undefined, () => addCircleMemberEngine(db, groupId, pubkey),
        { allowed: ['join', 'invite'], subject: pubkey });
    afterGroupMembershipChange(groupId, pubkey, wasActive);
    bumpGroupsVersion();
    broadcast({ type: 'group_member_updated', groupId, member: res }, getGroupActiveMemberRecipients(groupId, [pubkey]));
    const group = getGroupEngine(db, groupId, pubkey);
    if (group) broadcast({ type: 'group_created', group: groupAsListed(group) }, [pubkey]);
}

/** Whether a place circle may hold this key: a member here, and not suspended (a group's chat would reach them). */
export function maySitInPlaceCircle(pubkey: string): boolean {
    return isNodeMember(pubkey) && !engine.isSuspendedAccount(db, pubkey);
}

/** A retired circle's 30 days are up: it closes as a group closed by a vote does, its row and its lines kept. */
export function closePlaceCircle(groupId: string): void {
    const cancelledPosts = db.transaction(() => closeGroupByVote(groupId, CIRCLE_CLOSED_BY))();
    afterGroupVote(groupId, { kind: 'closed', text: PLACE_CIRCLE_CLOSED, cancelledPosts });
}

export function getGroup(idOrSlug: string, viewerPubkey?: string): Group | null {
    return getGroupEngine(db, idOrSlug, viewerPubkey);
}

export function listGroups(filter?: ListGroupsFilter, viewerPubkey?: string): Group[] {
    return listGroupsEngine(db, filter, viewerPubkey);
}

export function getGroupMembers(groupId: string, filter?: { status?: GroupMemberStatus; role?: GroupRole }): GroupMember[] {
    return getGroupMembersEngine(db, groupId, filter);
}

export function getGroupMember(groupId: string, memberPubkey: string): GroupMember | null {
    return getGroupMemberEngine(db, groupId, memberPubkey);
}

export function isGroupConvenor(groupId: string, memberPubkey: string): boolean {
    return isGroupConvenorEngine(db, groupId, memberPubkey);
}

/** A convenor whose account is not suspended: their convenor powers are not resting (engine isActingGroupConvenor). */
export function isActingGroupConvenor(groupId: string, memberPubkey: string): boolean {
    return isActingGroupConvenorEngine(db, groupId, memberPubkey);
}

export function isGroupMember(groupId: string, memberPubkey: string): boolean {
    return isGroupMemberEngine(db, groupId, memberPubkey);
}

export function getGroupLead(groupId: string): string | null {
    return getGroupLeadEngine(db, groupId);
}

export function isGroupLead(groupId: string, memberPubkey: string): boolean {
    return isGroupLeadEngine(db, groupId, memberPubkey);
}

/**
 * The lead convenor hands the lead on (2026-09-23). An active member becomes a convenor in the same step; the
 * outgoing lead stays a convenor. The group's chat says so — who leads a group is the group's business, not a
 * quiet database change.
 */
/**
 * A convenor's or lead's action on a group: only from a member of this node (isNodeMember). The group's own role tests
 * read group_members alone, which a prune and a pending re-key both leave as they were, so a pruned convenor, or the
 * old key of one being re-keyed, would otherwise still run the group. (Succession needs nothing more: its electorate
 * already asks for members.status = 'active', engine/group-succession.ts.)
 */
function assertGroupActorIsMember(actorPubkey: string): void {
    if (!isNodeMember(actorPubkey)) throw new Error(unauthorized(NOT_A_MEMBER_ERROR));
}

export function handOverGroupLead(groupId: string, leadPubkey: string, targetPubkey: string): GroupMember {
    assertGroupActorIsMember(leadPubkey);
    const res = handOverGroupLeadEngine(db, groupId, leadPubkey, targetPubkey);
    try {
        syncGroupThreadMembership(groupId, targetPubkey);
        postGroupSystemLine(getMessagingCb(), groupId, GroupSystemType.LEAD_HANDED_OVER,
            `${callsignOf(leadPubkey)} made ${callsignOf(targetPubkey)} the group's lead convenor`,
            { actorPubkey: leadPubkey, targetPubkey, role: res.role });
    } catch (e) { console.warn('[Groups] Could not write the lead hand-over line:', e); }
    bumpGroupsVersion();
    const recipients = getGroupActiveMemberRecipients(groupId, [targetPubkey]);
    broadcast({ type: 'group_member_updated', groupId, member: res }, recipients);
    const group = getGroupEngine(db, groupId);
    if (group) broadcast({ type: 'group_updated', group: groupAsListed(group) }, recipients);
    return res;
}

export function getMemberGroupIds(memberPubkey: string): string[] {
    return getMemberGroupIdsEngine(db, memberPubkey);
}

const ROLE_WORDS: Record<GroupRole, string> = { convenor: 'a convenor', member: 'a member', observer: 'an observer' };

/**
 * After any membership change: the chat's participant mirror follows the group, and a person who has just
 * become an active member gets a "joined" line (decision 12). A pending request or an invitation writes
 * nothing — they are not in the group yet.
 */
function afterGroupMembershipChange(groupId: string, targetPubkey: string, wasActive: boolean, meta: Record<string, unknown> = {}): void {
    // Invited again, joined or admitted: an earlier "Declined" is no longer how things stand (engine/group-invitations.ts).
    clearInviteDecline(groupId, targetPubkey);
    try {
        syncGroupThreadMembership(groupId, targetPubkey);
        const nowActive = isGroupMemberEngine(db, groupId, targetPubkey);
        if (!wasActive && nowActive) {
            postGroupSystemLine(getMessagingCb(), groupId, GroupSystemType.MEMBER_JOINED,
                `${callsignOf(targetPubkey)} joined`, { targetPubkey, ...meta });
        }
    } catch (e) { console.warn('[Groups] Could not update the group chat after a membership change:', e); }
}

/** Why a closed group takes nobody new and no new line (DESIGN-group-decisions §2.3, close_group). */
export const GROUP_CLOSED = 'This group was closed by a vote of its members. It takes nobody new and no new messages.';

/** When the group's members closed it by a vote (decisions-engine closeGroupByVote), or null. */
export function groupClosedAt(groupId: string): string | null {
    return (db.prepare('SELECT closed_at FROM group_closures WHERE group_id = ?').get(groupId) as { closed_at: string } | undefined)?.closed_at ?? null;
}

/** When each of these groups was closed, for those that were, in one read (the group list, #1784 review N4). */
export function groupClosedAtMany(groupIds: string[]): Map<string, string> {
    if (groupIds.length === 0) return new Map();
    const rows = db.prepare('SELECT group_id, closed_at FROM group_closures WHERE group_id IN (SELECT value FROM json_each(?))')
        .all(JSON.stringify(groupIds)) as Array<{ group_id: string; closed_at: string }>;
    return new Map(rows.map(r => [r.group_id, r.closed_at]));
}

function assertGroupNotClosed(groupId: string): void {
    if (groupClosedAt(groupId)) throw new Error(groupClosedBy(groupId) === CIRCLE_CLOSED_BY ? PLACE_CIRCLE_CLOSED : GROUP_CLOSED);
}

/** Why a place circle that finished takes nobody new and no new line: no vote closed it. */
export const PLACE_CIRCLE_CLOSED = word('This circle has finished. It takes nobody new and no new messages.');

function groupClosedBy(groupId: string): string | null {
    return (db.prepare('SELECT decision_id FROM group_closures WHERE group_id = ?').get(groupId) as { decision_id: string } | undefined)?.decision_id ?? null;
}

/**
 * Leaving a group mid-vote (§2.6): the leaver chose to have no say, so they leave the roll of its open votes and their vote
 * is dropped. A removal by a convenor or the lead writes nothing here: a removal must not be a way to swing a vote.
 */
function dropFromOpenGroupRolls(groupId: string, memberPubkey: string): void {
    db.prepare(`
        UPDATE decision_electors SET status = 'left', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE member_pubkey = ? AND status = 'on' AND decision_id IN (
            SELECT id FROM decisions WHERE scope_kind = 'group' AND scope_id = ? AND status = 'open'
        )
    `).run(memberPubkey, groupId);
}

/**
 * The row changes a chat group's passed vote makes (decisions-engine.ts, DESIGN-group-decisions §2.3), inside its
 * transaction. No convenor acts, so no convenor's power is asked for: the vote is the authority, and the preflight has
 * already checked the subject is where the vote left them. Nothing here touches money, trust or a node role.
 * A membership row's stamp moves strictly past its last one, as every other membership writer's does
 * (groupMembershipWriteAt): a clock step or a promoted standby behind the main must not let a standby skip it (#1777 R2).
 */
export function setGroupRoleByVote(groupId: string, subject: string, role: 'convenor' | 'member'): void {
    reconcileGroupLeadEngine(db, groupId);
    const now = groupMembershipWriteAt(db, groupId, subject);
    db.prepare(
        "UPDATE group_members SET role = ?, role_since = CASE WHEN role = ? THEN role_since ELSE ? END, updated_at = ? WHERE group_id = ? AND member_pubkey = ? AND status = 'active'"
    ).run(role, role, now, now, groupId, subject);
}

export function replaceGroupLeadByVote(groupId: string, subject: string): void {
    const now = groupMembershipWriteAt(db, groupId, subject);
    db.prepare("UPDATE group_members SET role = 'convenor', role_since = CASE WHEN role = 'convenor' THEN role_since ELSE ? END, updated_at = ? WHERE group_id = ? AND member_pubkey = ? AND status = 'active'")
        .run(now, now, groupId, subject);
    // A groups row is stamped by the clock, as every groups writer stamps it.
    db.prepare('UPDATE groups SET lead_pubkey = ?, updated_at = ? WHERE id = ?').run(subject, new Date().toISOString(), groupId);
}

/** The removal a convenor's removal writes (the 'removed' row, so it sticks); the chat's key goes stale, as with no epoch. */
export function removeGroupMemberByVote(groupId: string, subject: string): void {
    const before = groupKeyRoster(groupId).join(',');
    const now = groupMembershipWriteAt(db, groupId, subject);
    db.prepare("UPDATE group_members SET status = 'removed', role = 'member', role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?")
        .run(now, now, groupId, subject);
    reconcileGroupLeadEngine(db, groupId);
    if (groupKeyRoster(groupId).join(',') !== before) markGroupEpochStale(groupId);
    afterLeavingCircle(groupId, subject);
}

export function setGroupJoinPolicyByVote(groupId: string, policy: JoinPolicy): void {
    db.prepare('UPDATE groups SET join_policy = ?, updated_at = ? WHERE id = ?').run(policy, new Date().toISOString(), groupId);
}

/**
 * close_group (§2.3): the row stays and is marked closed, so "Your groups" and its history stay honest; its posts are
 * cancelled as a delete cancels one (engine/posts.ts cancelClosedGroupPosts), but they keep their group, so nobody
 * outside it ever sees them. What it returns goes to afterGroupVote, which announces the posts after the commit.
 */
export function closeGroupByVote(groupId: string, decisionId: string): ReturnType<typeof cancelClosedGroupPosts> {
    const now = new Date().toISOString();
    db.prepare('INSERT OR IGNORE INTO group_closures (group_id, decision_id, closed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(groupId, decisionId, now, now, now);
    const cancelled = cancelClosedGroupPosts(groupId);
    db.prepare('UPDATE groups SET updated_at = ? WHERE id = ?').run(now, groupId);
    afterClosingCircle(groupId);
    // Its guests from other communities are removed and their homes told (engine/group-guests.ts closeGroupGuests).
    closeGroupGuests(groupId);
    return cancelled;
}

/** After a group's vote was carried out (after its commit): the chat follows, the group hears, a line says what changed. */
export function afterGroupVote(groupId: string, change: { kind: 'role' | 'lead' | 'removed' | 'policy' | 'closed'; target?: string | null; text: string; cancelledPosts?: ReturnType<typeof cancelClosedGroupPosts> }): void {
    const target = change.target || null;
    if (change.cancelledPosts) {
        try { announceClosedGroupPosts(broadcast, change.cancelledPosts, dispatchPushNotification); }
        catch (e) { console.warn('[Groups] Could not announce a closed group\'s posts:', e); }
    }
    try {
        if (target) syncGroupThreadMembership(groupId, target);
        const type = change.kind === 'role' ? GroupSystemType.ROLE_CHANGED
            : change.kind === 'lead' ? GroupSystemType.LEAD_HANDED_OVER
            : change.kind === 'removed' ? GroupSystemType.MEMBER_REMOVED
            : change.kind === 'closed' ? GroupSystemType.CLOSED : null;
        if (type) {
            postGroupSystemLine(getMessagingCb(), groupId, type, change.text, { targetPubkey: target, byVote: true },
                change.kind === 'removed' && target ? [target] : []);
        }
    } catch (e) { console.warn('[Groups] Could not write the line for a group vote:', e); }
    bumpGroupsVersion();
    const recipients = getGroupActiveMemberRecipients(groupId, target ? [target] : []);
    if (target && change.kind === 'removed') broadcast({ type: 'group_member_removed', groupId, memberPubkey: target }, recipients);
    else if (target) {
        const member = getGroupMemberEngine(db, groupId, target);
        if (member) broadcast({ type: 'group_member_updated', groupId, member }, recipients);
    }
    const group = getGroupEngine(db, groupId);
    if (group) broadcast({ type: 'group_updated', group: groupAsListed(group) }, recipients);
}

/**
 * Joining, and accepting an invitation, take the joiner's own epoch in the same transaction (group chat encryption design
 * §2.3, engine/group-keys.ts withMembershipEpoch): reason 'join' or 'invite', made by the joiner, wrapped to every active
 * member after the change. Without one (an old app) the join applies and the current epoch goes stale.
 */
export function joinGroup(groupId: string, memberPubkey: string, epoch?: unknown): GroupMember {
    assertGroupNotClosed(groupId);
    const wasActive = isGroupMemberEngine(db, groupId, memberPubkey);
    const res = withMembershipEpoch(groupId, memberPubkey, epoch, () => joinGroupEngine(db, groupId, memberPubkey),
        { allowed: ['join', 'invite'], subject: memberPubkey });
    afterGroupMembershipChange(groupId, memberPubkey, wasActive);
    bumpGroupsVersion();
    const recipients = getGroupActiveMemberRecipients(groupId, [memberPubkey]);
    broadcast({ type: 'group_member_updated', groupId, member: res }, recipients);
    return res;
}

/** Why a convenor can't remove or demote the person an open vote may make the group's lead (#1777 review N4). */
export const GROUP_LEAD_CANDIDATE_HELD = 'The group is voting on making them its lead convenor, so they stay as they are until that vote closes.';

/**
 * A removal must not be a way to swing a vote (DESIGN-group-decisions §2.6): while a vote to make someone the lead is
 * open (or passed and not yet carried out), no convenor may remove them or lower their role; the vote would only go
 * void. Leaving is still their own business, and a vote of the group may still remove them. The 30-day silence vote's
 * candidate is held the same way (#1777 R3, the director's call on decision (a)).
 *
 * Asked only of a convenor who can act now (not suspended): anyone else is refused by the engine's own authority check, and
 * answering them first would tell an outsider who a lead vote's candidate is (#1777 R1).
 */
function assertNotOpenLeadCandidate(groupId: string, actorPubkey: string, subject: string): void {
    if (actorPubkey === subject || !isActingGroupConvenorEngine(db, groupId, actorPubkey)) return;
    const held = db.prepare(`
        SELECT 1 FROM decisions WHERE scope_kind = 'group' AND scope_id = ? AND effect = 'replace_lead_convenor' AND subject = ?
          AND status IN ('open', 'passed', 'execution_pending_grace', 'passed_queued_for_funds')
        UNION ALL
        SELECT 1 FROM group_convenor_proposals WHERE group_id = ? AND candidate_pubkey = ? AND status = 'active'
    `).get(groupId, subject, groupId, subject);
    if (held) throw new Error(GROUP_LEAD_CANDIDATE_HELD);
}

export function setMemberRole(groupId: string, convenorPubkey: string, targetPubkey: string, newRole: GroupRole): GroupMember {
    assertGroupActorIsMember(convenorPubkey);
    const before = getGroupMemberEngine(db, groupId, targetPubkey);
    const rank = { observer: 0, member: 1, convenor: 2 } as Record<string, number>;
    if (before?.status === 'active' && (rank[newRole] ?? 0) < (rank[before.role] ?? 0)) assertNotOpenLeadCandidate(groupId, convenorPubkey, targetPubkey);
    const res = setMemberRoleEngine(db, groupId, convenorPubkey, targetPubkey, newRole);
    try {
        syncGroupThreadMembership(groupId, targetPubkey);
        if (before && before.status === 'active' && before.role !== res.role) {
            const text = convenorPubkey === targetPubkey
                ? `${callsignOf(targetPubkey)} is now ${ROLE_WORDS[res.role]}`
                : `${callsignOf(convenorPubkey)} made ${callsignOf(targetPubkey)} ${ROLE_WORDS[res.role]}`;
            postGroupSystemLine(getMessagingCb(), groupId, GroupSystemType.ROLE_CHANGED, text,
                { actorPubkey: convenorPubkey, targetPubkey, role: res.role, previousRole: before.role });
        }
    } catch (e) { console.warn('[Groups] Could not write the role-change line:', e); }
    bumpGroupsVersion();
    const recipients = getGroupActiveMemberRecipients(groupId, [targetPubkey]);
    broadcast({ type: 'group_member_updated', groupId, member: res }, recipients);
    return res;
}

export function removeGroupMember(groupId: string, actorPubkey: string, targetPubkey: string, epoch?: unknown): boolean {
    // Leaving is anyone's own business; removing someone else is a convenor's.
    if (actorPubkey !== targetPubkey) assertGroupActorIsMember(actorPubkey);
    assertNotOpenLeadCandidate(groupId, actorPubkey, targetPubkey);
    const wasActive = isGroupMemberEngine(db, groupId, targetPubkey);
    const before = getGroupMemberEngine(db, groupId, targetPubkey);
    // A removal is the rotation (§2.4): the convenor's epoch, wrapped to everyone but the removed member, in the same
    // transaction. Leaving carries none (the leaver would know the key): the current epoch goes stale instead.
    const res = withMembershipEpoch(groupId, actorPubkey, epoch, () => {
        const removed = removeGroupMemberEngine(db, groupId, actorPubkey, targetPubkey);
        if (removed && actorPubkey === targetPubkey) {
            // Their own leaving ends any earlier "Declined"; declining an open invitation is the one leaving that leaves one,
            // for the member who made the invitation to read and nobody else (engine/group-invitations.ts).
            clearInviteDecline(groupId, targetPubkey);
            if (before?.status === 'invited') recordInviteDecline(groupId, targetPubkey, before.invitedBy, before.joinedAt, new Date().toISOString());
        }
        return removed;
    }, { allowed: ['remove'], subject: targetPubkey });
    if (res) {
        afterLeavingCircle(groupId, targetPubkey);
        // Leaving drops their vote on the group's open votes; a removal by a convenor keeps it (§2.6).
        if (actorPubkey === targetPubkey) dropFromOpenGroupRolls(groupId, targetPubkey);
        try {
            // Out of the chat at once (and out of its live updates and pushes).
            syncGroupThreadMembership(groupId, targetPubkey);
            if (wasActive) {
                const self = actorPubkey === targetPubkey;
                postGroupSystemLine(getMessagingCb(), groupId,
                    self ? GroupSystemType.MEMBER_LEFT : GroupSystemType.MEMBER_REMOVED,
                    self ? `${callsignOf(targetPubkey)} left` : `${callsignOf(actorPubkey)} removed ${callsignOf(targetPubkey)}`,
                    { actorPubkey, targetPubkey },
                    // The person removed gets the line that explains why the chat just closed on them.
                    self ? [] : [targetPubkey]);
            }
        } catch (e) { console.warn('[Groups] Could not update the group chat after a removal:', e); }
        bumpGroupsVersion();
        // An invitation declined or withdrawn is not the group's business: only the convenors, the person invited and the
        // member who made it hear of it. Everyone else hears of a member leaving or being removed.
        const recipients = before?.status === 'invited'
            ? invitationAudience(groupId, targetPubkey, before.invitedBy)
            : getGroupActiveMemberRecipients(groupId, [targetPubkey]);
        broadcast({ type: 'group_member_removed', groupId, memberPubkey: targetPubkey }, recipients);
    }
    return res;
}

/**
 * "Withdraw" on a group's invitations list (DELETE /api/groups/:id/invitations/:pubkey): takes back an invitation ONLY
 * while it is still open. The engine refuses, inside the transaction that would delete it, a person who has accepted
 * since the list was read (INVITATION_ALREADY_JOINED): the list may be minutes old, and removeGroupMember would remove
 * the member who just joined. Nobody invited is in the chat, so no key changes and no line is written; it is not the
 * group's business, so only the convenors, the person invited and the member who made it hear of it.
 */
export function withdrawGroupInvitation(groupId: string, actorPubkey: string, targetPubkey: string): boolean {
    assertGroupActorIsMember(actorPubkey);
    const before = withdrawGroupInvitationEngine(db, groupId, actorPubkey, targetPubkey);
    bumpGroupsVersion();
    broadcast({ type: 'group_member_removed', groupId, memberPubkey: targetPubkey }, invitationAudience(groupId, targetPubkey, before.invitedBy));
    return true;
}

export function updateGroupPolicy(groupId: string, convenorPubkey: string, joinPolicy: JoinPolicy): Group {
    assertGroupActorIsMember(convenorPubkey);
    const res = updateGroupPolicyEngine(db, groupId, convenorPubkey, joinPolicy);
    bumpGroupsVersion();
    if (res.joinPolicy === 'open') {
        broadcast({ type: 'group_updated', group: groupAsListed(res) });
    } else {
        const recipients = getGroupActiveMemberRecipients(groupId);
        broadcast({ type: 'group_updated', group: groupAsListed(res) }, recipients);
    }
    return res;
}

export function updateGroup(groupId: string, convenorPubkey: string, updates: UpdateGroupParams): Group {
    assertGroupActorIsMember(convenorPubkey);
    const incomingBytes = incomingPhotoBytes(updates.avatarUrl);
    if (incomingBytes > 0) assertMayStorePhotoBytes(convenorPubkey, incomingBytes);
    const res = updateGroupEngine(db, groupId, convenorPubkey, { ...updates, avatarUrl: storableGroupPicture(updates.avatarUrl) });
    if (incomingBytes > 0) recordStoredPhotoBytes(convenorPubkey, incomingBytes);
    // The chat is titled by the group's name; a rename carries over (and replicates: the conversations import
    // updates name on conflict).
    db.prepare("UPDATE conversations SET name = ? WHERE id = ? AND type = 'group_thread'").run(res.name, groupId);
    bumpGroupsVersion();
    if (res.joinPolicy === 'open') {
        broadcast({ type: 'group_updated', group: groupAsListed(res) });
    } else {
        const recipients = getGroupActiveMemberRecipients(groupId);
        broadcast({ type: 'group_updated', group: groupAsListed(res) }, recipients);
    }
    return res;
}

export function approveGroupMember(groupId: string, convenorPubkey: string, targetPubkey: string, epoch?: unknown): GroupMember {
    assertGroupActorIsMember(convenorPubkey);
    assertGroupNotClosed(groupId);
    const wasActive = isGroupMemberEngine(db, groupId, targetPubkey);
    // The approving convenor makes the new member's first epoch (§2.3), in the same transaction.
    const res = withMembershipEpoch(groupId, convenorPubkey, epoch, () => approveGroupMemberEngine(db, groupId, convenorPubkey, targetPubkey),
        { allowed: ['approve'], subject: targetPubkey });
    afterGroupMembershipChange(groupId, targetPubkey, wasActive, { approvedBy: convenorPubkey });
    bumpGroupsVersion();
    const recipients = getGroupActiveMemberRecipients(groupId, [targetPubkey]);
    broadcast({ type: 'group_member_updated', groupId, member: res }, recipients);
    return res;
}

/**
 * How often an invitation to one group pushes the member it names: a convenor who withdraws it and invites them again,
 * over and over, sends one push an hour, not one each time (as a deal made again does, engine/escrow.ts
 * REPEAT_DEAL_PUSH_EVERY_MS). The invitation itself is as any other's: on the member's Home and in Commons. In memory: a
 * restart may send one more. It keeps at most GROUP_INVITE_PUSHES_KEPT: past that, even within the hour, the oldest goes
 * (an invitation wave can't grow it without end), and that pair may push once more.
 */
export const REPEAT_GROUP_INVITE_PUSH_EVERY_MS = 60 * 60 * 1000;
export const GROUP_INVITE_PUSHES_KEPT = 10_000;
/** `<group id>|<member>` → when it last pushed. In the order the pushes went, so the first key is the oldest. */
const groupInvitePushSentAt = new Map<string, number>();

/** For a suite: forget when each invitation last pushed, as a restart does. */
export function resetGroupInvitePushes(): void {
    groupInvitePushSentAt.clear();
}

/** For a suite: how many invitations' last pushes are kept. */
export function groupInvitePushesKept(): number {
    return groupInvitePushSentAt.size;
}

/**
 * A new invitation's push, to the member invited and no one else: not the convenor who sent it, not the group's other
 * members. Not to someone who has blocked that convenor (engine/member-blocks.ts: an approach from them comes with no
 * push, as a deal request from them does), nor to a key that can't take the invitation up (a visitor's row joins no
 * group; a suspended or disabled member is shown no line and can't join, GROUP_JOIN_PAUSED). The lock screen shows the kind's fixed words; who invited them and to which group stay here as the notice's
 * details, which only they read (GET /api/notices/push/:id), and a tap opens the invitation (the phone's invite landing).
 * The member's chat notifications switch (notify_chat) applies, as for every group push.
 */
function pushGroupInvite(groupId: string, convenorPubkey: string, targetPubkey: string, role: GroupRole): void {
    if (!isNodeMember(targetPubkey) || engine.isSuspendedAccount(db, targetPubkey) || hasBlocked(targetPubkey, convenorPubkey)) return;
    const key = `${groupId}|${targetPubkey}`;
    const now = Date.now();
    const last = groupInvitePushSentAt.get(key);
    if (last !== undefined && now - last < REPEAT_GROUP_INVITE_PUSH_EVERY_MS) return;
    if (groupInvitePushSentAt.size >= GROUP_INVITE_PUSHES_KEPT) {
        // Oldest first, so the expired ones are a run at the front: the scan stops at the first from the last hour.
        for (const [k, t] of groupInvitePushSentAt) {
            if (now - t < REPEAT_GROUP_INVITE_PUSH_EVERY_MS) break;
            groupInvitePushSentAt.delete(k);
        }
        const oldest = groupInvitePushSentAt.keys().next().value;
        if (groupInvitePushSentAt.size >= GROUP_INVITE_PUSHES_KEPT && oldest !== undefined) groupInvitePushSentAt.delete(oldest);
    }
    // Moved to the end, not updated where it sits: an hour-old pair pushing again is now the newest.
    groupInvitePushSentAt.delete(key);
    groupInvitePushSentAt.set(key, now);
    const groupName = (db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId) as { name: string } | undefined)?.name ?? 'A group';
    dispatchPushNotification(
        [targetPubkey],
        convenorPubkey,
        `👥 ${groupName}`,
        `${callsignOf(convenorPubkey)} invited you to join${role === 'convenor' ? ' as a convenor' : role === 'observer' ? ' as an observer' : ''}`,
        { screen: 'invite', groupId },
        'chat',
        'group.invite',
    );
}

export function inviteGroupMember(groupId: string, convenorPubkey: string, targetPubkey: string, role: GroupRole = 'member', epoch?: unknown): GroupMember {
    assertGroupActorIsMember(convenorPubkey);
    assertGroupNotClosed(groupId);
    const wasActive = isGroupMemberEngine(db, groupId, targetPubkey);
    const before = getGroupMemberEngine(db, groupId, targetPubkey);
    // An invitation lets nobody in, so it takes no epoch; inviting someone who had asked admits them, and then the
    // convenor's epoch is an approval's.
    const res = withMembershipEpoch(groupId, convenorPubkey, epoch, () => inviteGroupMemberEngine(db, groupId, convenorPubkey, targetPubkey, role),
        { allowed: ['approve'], subject: targetPubkey });
    // Inviting someone who had asked to join admits them at once.
    afterGroupMembershipChange(groupId, targetPubkey, wasActive, { approvedBy: convenorPubkey });
    bumpGroupsVersion();
    broadcast({ type: 'group_member_invited', groupId, member: res }, invitationAudience(groupId, convenorPubkey, targetPubkey));
    // Only an invitation this call made: one already open, or someone who had asked and is now admitted, is no new
    // invitation. After the answer, never inside it: the push is skipped for a member who has blocked the convenor, and
    // its work in the answer would tell the convenor so by how fast the answer came (#1403 review).
    if (res.status === 'invited' && before?.status !== 'invited') {
        setImmediate(() => {
            try { pushGroupInvite(groupId, convenorPubkey, targetPubkey, res.role); }
            catch (e: any) { console.warn('[Push] A group invitation push failed:', e?.message ?? e); }
        });
    }
    return res;
}

// ===================== A GROUP'S CHAT, CONVENOR SUCCESSION, "YOUR GROUPS" =====================

export function getGroupThread(groupId: string, viewerPubkey: string | undefined, limit = 50, offset = 0): GroupThreadView {
    return getGroupThreadEngine(groupId, viewerPubkey, limit, offset);
}

export function postGroupThreadMessage(groupId: string, authorPubkey: string, line: GroupLineIn, clientId?: string): EventThreadMessage {
    assertGroupNotClosed(groupId);
    return postGroupThreadMessageEngine(getMessagingCb(), groupId, authorPubkey, line, clientId);
}

/** A guest's line from another community (engine/group-guests.ts takeGuestItem, which checked they are in): as a member's. */
export function postGuestGroupLine(groupId: string, guestKey: string, line: GroupLineIn, clientId?: string): EventThreadMessage {
    assertGroupNotClosed(groupId);
    return postGroupThreadMessageEngine(getMessagingCb(), groupId, guestKey, line, clientId, { guest: true });
}

export function removeGroupThreadMessage(groupId: string, messageId: string, actorPubkey: string): EventThreadMessage {
    assertGroupActorIsMember(actorPubkey);
    return removeGroupThreadMessageEngine(getMessagingCb(), groupId, messageId, actorPubkey);
}

export function proposeGroupConvenor(groupId: string, proposerPubkey: string, candidatePubkey: string) {
    // A group its members closed takes nothing new, a silence vote for its lead included (#1784 review N3).
    assertGroupNotClosed(groupId);
    const res = proposeGroupConvenorEngine(getMessagingCb(), groupId, proposerPubkey, candidatePubkey);
    bumpGroupsVersion();
    return res;
}

export function voteGroupConvenor(proposalId: string, voterPubkey: string, choice: 'yes' | 'no') {
    const res = voteGroupConvenorEngine(getMessagingCb(), proposalId, voterPubkey, choice);
    bumpGroupsVersion();
    return res;
}

export function getGroupSuccession(groupId: string, viewerPubkey?: string) {
    const res = getGroupSuccessionEngine(getMessagingCb(), groupId, viewerPubkey);
    // The convenor's last activity to the UTC day and whole days, as everywhere else it is served (#923,
    // answer I): an exact time would let members time a vote to its voter. The convenor sees their own.
    const s = res.silence;
    return {
        ...res,
        canPropose: res.canPropose && !groupClosedAt(groupId),
        silence: {
            ...s,
            lastActiveAt: s.convenorPubkey ? lastActiveForViewer(s.lastActiveAt, s.convenorPubkey, viewerPubkey) : null,
            daysInactive: Math.floor(s.daysInactive),
        },
    };
}

export function tickGroupSuccession(asOfMs?: number): { passed: number; closed: number } {
    const res = tickGroupSuccessionEngine(getMessagingCb(), asOfMs);
    if (res.passed + res.closed > 0) bumpGroupsVersion();
    return res;
}

export function listYourChats(pubkey: string) {
    return listYourChatsEngine(pubkey);
}

export function deleteGroupPost(groupId: string, convenorPubkey: string, postId: string): boolean {
    assertGroupActorIsMember(convenorPubkey);
    assertPostWagesWritable(postId);
    const res = deleteGroupPostEngine(db, groupId, convenorPubkey, postId);
    if (res) {
        bumpPostsVersion();
        const recipients = getGroupActiveMemberRecipients(groupId);
        // Only a group post is deleted here (deleteGroupPostEngine matches audience_scope = 'group').
        broadcast({ type: 'post_removed', id: postId, audienceScope: 'group' }, recipients);
    }
    return res;
}
