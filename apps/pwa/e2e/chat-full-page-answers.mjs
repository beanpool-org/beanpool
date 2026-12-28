/** The stand-in node for the drivers of chat-full-page.html (chat-full-page-shots.mjs, chat-menu-shots.mjs, chat-real-back.mjs): one DM, one event chat, one group. */
/* global URL */
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const DM = 'c0ffee00-0000-4000-8000-0000000000d1';
const EVENT = 'c0ffee00-0000-4000-8000-0000000000e1';
const GROUP = 'c0ffee00-0000-4000-8000-0000000000a1';
const ME = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(7)));
const BOB = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(9)));
const AGO = new Date(Date.now() - 86_400_000).toISOString();

const dm = { id: DM, type: 'dm', name: null, participants: [ME, BOB], createdBy: ME, peerCallsign: 'Bob', unreadCount: 0, mute: null, createdAt: AGO, lastMessageAt: AGO, lastMsgType: 'system', lastSysType: 'ESCROW_FUNDED', lastSysData: { amount_c: 0 } };
const event = { id: EVENT, type: 'event_thread', name: 'Working bee at the hall', participants: [ME], createdBy: BOB, unreadCount: 0, mute: null, createdAt: AGO, lastMessageAt: AGO, lastMsgType: 'system', lastSysType: 'EVENT_CHAT_OPENED' };
const group = { id: GROUP, type: 'group_thread', name: 'Riverside garden and seed library', participants: [ME, BOB], createdBy: ME, unreadCount: 0, mute: null, createdAt: AGO, lastMessageAt: AGO };
const line = (n) => ({ id: `line-${n}`, conversationId: DM, authorPubkey: 'SYSTEM', ciphertext: '', nonce: '00000', type: 'system', systemType: 'ESCROW_FUNDED', metadata: JSON.stringify({ amount_c: 0 }), timestamp: new Date(Date.now() - (10 - n) * 3_600_000).toISOString() });
const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
export function answer(url, method) {
    const u = new URL(url);
    if (u.pathname === '/api/community/info') return json({ name: 'Riverside', features: { beans: true } });
    if (u.pathname === `/api/community/membership/${ME}`) return json({ isMember: true, callsign: 'Alice' });
    if (u.pathname === `/api/messages/conversations/${ME}`) return json({ conversations: [dm, event, group], totalUnread: 0 });
    if (u.pathname === `/api/messages/${DM}`) return json({ conversation: dm, messages: [line(1), line(2), line(3)] });
    if (u.pathname === `/api/marketplace/posts/${EVENT}/chat`) {
        return json({
            conversation: event, messages: [{ ...line(4), conversationId: EVENT, systemType: 'EVENT_CHAT_OPENED', ciphertext: 'The chat is open to everyone going.', metadata: undefined }], readOnly: false, readOnlyReason: null, canPost: true, isHost: false, title: event.name,
            eventEndAt: new Date(Date.now() + 86_400_000).toISOString(), eventState: 'scheduled', privateNote: null,
            notice: "Visible to the host, everyone going, and this node's operator.",
        });
    }
    if (u.pathname === `/api/groups/${GROUP}/chat`) return json({ conversation: group, messages: [], canPost: true, isConvenor: true, mute: null });
    if (u.pathname === `/api/groups/${GROUP}/members`) return json([ME, BOB].map((k) => ({ groupId: GROUP, memberPubkey: k, callsign: k === ME ? 'Alice' : 'Bob', role: k === ME ? 'convenor' : 'member', status: 'active', joinedAt: AGO })));
    if (u.pathname === '/api/community/members') return json([{ publicKey: BOB, callsign: 'Bob', role: 'member' }]);
    if (u.pathname === '/api/marketplace/transactions') return json([]);
    if (method === 'POST') return json({ success: true });
    return { status: 404, contentType: 'application/json', body: '{"error":"not here"}' };
}
