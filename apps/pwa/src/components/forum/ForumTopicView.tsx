/**
 * One topic on the web (slice F4; DESIGN-forums-fable.md §2, §6, §9, §14 "A topic"): its title and opening words, then the
 * replies in time order, full-width rows with a name on top (bubbles waste a 320 px screen on long writing), the member's
 * own faintly tinted and still on the left. Each post's ⋯ holds Reply (a quote of it) · Copy · Report · Block · Remove, each
 * only where it applies. The topic's bell follows or leaves it; its ⋯ mutes it or closes it. The reply box: the words on the
 * row's whole width (so its hint reads whole at 320 px with 1.3x text), 📎 and Send under them, and a quoted reply above
 * it. Opening the topic marks it read up to the last post drawn, which takes the forum's own bell rows for it off (POST
 * /read, slice F5).
 *
 * - **The reader's range.** A topic is read 30 posts at a time. Every read again (opening it, a reply sent, a ⋯ action) reads
 *   through the last post the member had drawn, never only the first 30, and after Send on through their own reply.
 * - **Gone.** When the node says the topic isn't there for this member any more (`not_found`: its opening post removed with
 *   no reply, or its writer blocked), the kept copy is dropped and the member is back on the list with one line saying so.
 * - **Opened from a search** (`at`, slice F6): read on through the post found, and scrolled to it once it is drawn.
 * - **The sheet** on a public forum: the page holds the told stamp (`onTold`), so it shows once, not again on the next reply.
 * - **Links** (slice F9, components/forum/ForumLinks.tsx): the chips under the opening words, exactly as the node answered this
 *   reader. The ⋯ holds Link (the writer adds; the writer, an owner or an admin takes one off) and, for the writer, Make this
 *   a Need: the Market's Need form filled with the title and words (`onMakeNeed`), linked to the topic once posted.
 * - **Where no reply goes** (review of #3339): the topic's own read says whether this member may reply now (`canReply`: the
 *   topic open, its section not archived, theirs to write in). Where not, there is no reply box, no Reply and no offer to hear
 *   of replies, and one line says why: closed (a closed topic, an archived section), or only the group's convenors and
 *   members write here.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FORUM_LIMITS, blockCountLine, currentLanguage, forumSectionName, forumWriterLine, t, timeAgo, word, type ForumFollow } from '@beanpool/core';
import {
    closeForumTopic, followForumTopic, forgetForumTopic, getForumTopic, keptTopic, linkForumThing, markForumTold, readForumTopic, removeForumPost, replyInForum,
    reportForumPost, type ForumFront, type ForumPost, type ForumTopicPage, type ForumWriter,
} from '../../lib/forum';
import { blockUser } from '../../lib/blocklist';
import { useCoversScreen } from '../../lib/screen-cover';
import { useGrowingComposer } from '../../lib/use-growing-composer';
import { draftKey, draftSent, useKeptDraft } from '../../lib/chat-drafts';
import { ReportModal } from '../ReportModal';
import { useNotifyLine } from '../NotifyLine';
import { ForumPhotoAttach, ForumPhotos, ForumToldSheet, ForumWords } from './ForumBits';
import { ForumLinkChips, ForumLinkSheet, LINK_WORDS, linkDoor, linksTaken, needDraftOf, type LinkPick } from './ForumLinks';
import type { ComposerDraft } from '../../tools/builder';
import { afterBlockWords } from '../../lib/blocked-here';

export const TOPIC_WORDS = {
    back: word('Back to the forum'),
    removedByWriter: word('Removed by its writer'),
    removedByModerator: word('Removed by a moderator'),
    removedTopic: word('A removed topic'),
    hidden: word('Hidden while moderators look'),
    edited: word('edited'),
    closed: word('This topic is closed, so it takes no new replies.'),
    readsOnly: word('Only this group’s convenors and members write here. You can read it.'),
    writeReply: word('Write a reply…'),
    send: word('Send'),
    replyingTo: word('Replying to {name}: {words}'),
    quoteLine: word('{name}: {words}'),
    cancelQuote: word('Don’t quote'),
    moreReplies: word('Show more replies'),
    follow: word('Follow this topic'),
    following: word('Following: tap to stop'),
    mute: word('Mute this topic'),
    unmute: word('Unmute this topic'),
    close: word('Close this topic'),
    topicMenu: word('More for this topic'),
    postMenu: word('More for this post'),
    reply: word('Reply'),
    copy: word('Copy'),
    report: word('Report'),
    block: word('Block {name}'),
    remove: word('Remove'),
    blockSure: word('Block {name}? You won’t see their posts or messages. You can unblock them in Settings.'),
    goneBlocked: word('You blocked {name}, so their topic no longer shows for you.'),
    removeSure: word('Remove this post? Its words and photos go for everyone.'),
    reportTitle: word('Report this post'),
    reportNote: word('The community’s moderators see this post and your reason.'),
    cancel: word('Cancel'),
    failed: word('Couldn’t load this topic. Check your connection and try again.'),
    again: word('Try again'),
    tooLong: word('At most {n} characters.'),
};

type Menu = { kind: 'post'; post: ForumPost; confirm?: 'block' | 'remove' } | { kind: 'topic' } | null;
type MenuItem = [string, (() => void) | null, boolean?];

/** The number of the last post a read drew (0: none). */
const lastOf = (p: ForumTopicPage | null) => (p?.posts.length ? p.posts[p.posts.length - 1].number : 0);

/**
 * `onTold`: the member agreed to the public forum's sheet (the page marks its front told, so it shows once).
 * `onGone`: the topic isn't there for them any more; the page goes back to its list and says `words`.
 * `onOpenProfile`: a writer's name opens their profile by key, only through this (App.tsx's one profile overlay).
 * `onNavigate`: a link's chip opens its thing (App's navigateToTab). `onMakeNeed`: Make this a Need opens the Market's form.
 * `staff`: the member is an owner or an admin, who may take a link off someone's topic.
 */
export function ForumTopicView({ topicId, at, front, me, staff = false, onBack, onTold, onGone, onOpenProfile, onNavigate, onMakeNeed }: {
    topicId: string; at?: number; front: ForumFront | null; me: string; staff?: boolean; onBack: () => void; onTold: () => void; onGone: (words: string) => void;
    onOpenProfile?: (pubkey: string) => void; onNavigate?: (tab: string, contextId?: string) => void; onMakeNeed?: (draft: ComposerDraft) => void;
}) {
    const [page, setPage] = useState<ForumTopicPage | null>(() => keptTopic(topicId));
    const [failed, setFailed] = useState(false);
    const [menu, setMenu] = useState<Menu>(null);
    const [reporting, setReporting] = useState<ForumPost | null>(null);
    const [words, setWords] = useState('');
    // A reply left unsent waits in the box while the page is open (lib/chat-drafts.ts): ‹, or Chat in the menu, keeps it.
    const boxKey = draftKey(me, 'forum', topicId);
    useKeptDraft(boxKey, words, setWords);
    const topicShown = useRef(topicId);
    topicShown.current = topicId;
    const [photos, setPhotos] = useState<string[]>([]);
    const [quote, setQuote] = useState<ForumPost | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [telling, setTelling] = useState(false);
    const [linking, setLinking] = useState(false);
    const box = useRef<HTMLTextAreaElement>(null);
    useGrowingComposer(box);
    useCoversScreen(menu !== null);
    // Whether this topic is still the one on screen: an answer that lands after the member left it changes nothing there
    // (a late "not here any more" for it never takes them out of the topic they opened next).
    const shown = useRef(true);
    // A topic followed may bring one named line under the bell, "Hear when someone replies here." [Tell me] (slice N5b, the
    // phone's N2b; core's rule decides, once in this browser). Leaving the topic, another opened in its place, is its no.
    const [followedOn, setFollowedOn] = useState<string | null>(null);
    const notify = useNotifyLine(me, followedOn === null || followedOn === topicId);

    /**
     * Reads the posts after number `from` afresh, on through post `upTo` (or the topic's end), 30 a read: posts drawn up to
     * `from` stay as they are, so a long topic keeps the reader's range. `goneWords`: what to say if the topic went because
     * of the member's own action (else the node's words).
     */
    async function readThrough(from: number, upTo: number, goneWords?: string) {
        try {
            let p = await getForumTopic(topicId, from);
            while (p.next != null && p.next > from && lastOf(p) < upTo) {
                from = p.next;
                p = await getForumTopic(topicId, from);
            }
            if (!shown.current) return;
            setPage(p);
            setFailed(false);
            const last = lastOf(p);
            if (last > p.lastRead) void readForumTopic(topicId, last).catch(() => { /* the next open marks it */ });
        } catch (e) {
            const err = e as Error & { status?: number; code?: string };
            // Not there for this member any more: never the old copy left on screen with nothing said.
            if (err?.status === 404 && err.code === 'not_found') {
                forgetForumTopic(topicId);
                if (shown.current) onGone(goneWords ?? err.message);
            } else if (shown.current) {
                setFailed(true);
            }
        }
    }
    useEffect(() => {
        shown.current = true;
        void readThrough(0, Math.max(lastOf(keptTopic(topicId)), at ?? 0));
        return () => { shown.current = false; };
    }, [topicId]);
    // A search's hit: once its post is drawn, bring it into view, once.
    const scrolledTo = useRef(false);
    useEffect(() => {
        if (!at || scrolledTo.current || !page?.posts.some((p) => p.number === at)) return;
        scrolledTo.current = true;
        document.querySelector(`[data-testid="forum-post-${at}"]`)?.scrollIntoView?.({ block: 'center' });
    }, [page, at]);

    const topic = page?.topic;
    const opening = page?.posts.find((p) => p.number === 1) ?? null;
    const replies = page?.posts.filter((p) => p.number > 1) ?? [];
    const section = front?.sections.find((s) => s.id === topic?.sectionId);
    const open = !!topic && !topic.closed;
    // Whether this member may reply here now: open, and the node's own word in the topic's read (its section not archived,
    // theirs to write in: a group's observers, owners and moderators read only; review of #3339), as the phone's
    // app/forum/[id].tsx. The reply box, Reply, the line that says why there is none and the offer to hear of replies all
    // follow it. Archived is the topic read's word alone, never the front's section list (review of #3345).
    const archived = !!topic?.sectionArchived;
    const canReply = open && !archived && topic?.canReply !== false;
    // Why no reply goes: the topic is closed or its section archived (the closed line), or this member only reads here.
    const readsOnly = open && !archived && !canReply;
    const writer = !!topic && topic.writer.publicKey === me;
    // What the node showed this member of the topic's links (a placeholder has no id, so nothing of it can be taken off).
    const shownLinks: LinkPick[] = (topic?.links ?? []).flatMap((l) => (l.shown ? [{ kind: l.kind, id: l.id, title: l.title }] : []));
    /** Links (or takes off) one thing; the node's answer is the topic as it now reads for this member, chips and all. */
    async function linkThing(pick: LinkPick, on: boolean) {
        if (!topic) return;
        const next = await linkForumThing(topic.id, pick.kind, pick.id, on);
        if (shown.current) setPage((p) => (p && p.topic.id === next.id ? { ...p, topic: next } : p));
    }
    const tooLong = Array.from(words.trim()).length > FORUM_LIMITS.reply;

    /** `told`: they just agreed to the sheet (the front they were handed still says not). */
    async function send(told = false) {
        if (!topic || busy || !words.trim() || tooLong) return;
        if (front?.public && !front.told && !told) { setTelling(true); return; }
        setBusy(true);
        setError(null);
        // This topic's key and the words, taken now: the member may have left the topic when the answer lands (lib/chat-drafts.ts).
        const sentFrom = boxKey;
        const sent = words.trim();
        let mine: ForumPost;
        try {
            mine = await replyInForum(topic.id, { words: sent, quotes: quote?.number ?? null, lang: currentLanguage(), photos });
        } catch (e) {
            setError((e as Error)?.message || t('Couldn’t save this in the forum.'));
            setBusy(false);
            return;
        }
        // The reply went: not this topic's draft any more, wherever the member is now (a topic shown since is left be).
        draftSent(sentFrom, sent);
        if (topicShown.current === topic.id) {
            setPhotos([]);
            setQuote(null);
        }
        // On from the last post drawn, through their own reply: it shows where it went, and nothing read is lost.
        await readThrough(lastOf(page), mine.number);
        setBusy(false);
    }

    /** One of the member's own ⋯ actions, then every post they had drawn read again. `goneWords`: if it takes the topic away. */
    async function act(fn: () => Promise<unknown>, goneWords?: string | (() => string)) {
        setMenu(null);
        setError(null);
        try {
            await fn();
        } catch (e) {
            setError((e as Error)?.message || t('Couldn’t save this in the forum.'));
            return;
        }
        await readThrough(0, lastOf(page), typeof goneWords === 'function' ? goneWords() : goneWords);
    }

    /**
     * The member's follow saved (the bell, Mute), drawn from the save's own answer at once: the read again after it may
     * fail, and the bell must never then show the topic as it was before the save (N2b notes, #3348).
     */
    async function saveFollow(id: string, to: ForumFollow | null): Promise<ForumFollow | null> {
        const saved = await followForumTopic(id, to);
        if (shown.current) setPage((p) => (p && p.topic.id === id ? { ...p, topic: { ...p.topic, follow: saved } } : p));
        return saved;
    }

    const quoted = (n: number | null) => (n ? page?.posts.find((p) => p.number === n) ?? null : null);
    const name = (p: { writer: ForumWriter }) => forumWriterLine(p.writer, t('A member'));

    // Plain calls, not components: defined in this render, a component would mount afresh at every keystroke in the reply box.
    function postBody(post: ForumPost) {
        if (post.removed) return <p className="m-0 italic text-sm" style={{ color: 'var(--text-muted)' }}>{post.removed === 'moderator' ? t(TOPIC_WORDS.removedByModerator) : t(TOPIC_WORDS.removedByWriter)}</p>;
        if (post.hidden && !post.words) return <p className="m-0 italic text-sm" style={{ color: 'var(--text-muted)' }}>{t(TOPIC_WORDS.hidden)}</p>;
        return (
            <>
                {post.hidden && <p className="m-0 mb-1 text-xs font-semibold" style={{ color: 'var(--bp-chip-warn-ink)' }}>{t(TOPIC_WORDS.hidden)}</p>}
                <ForumWords words={post.words} linksOn={post.linksOn} testId={`forum-words-${post.number}`} />
                <ForumPhotos id={post.id} count={post.photos} />
            </>
        );
    }

    function byline(post: ForumPost) {
        return (
            <div className="flex items-center gap-2 min-w-0 text-xs" style={{ color: 'var(--text-muted)' }}>
                <button type="button" onClick={() => onOpenProfile?.(post.writer.publicKey)} className="font-bold min-w-0 min-h-[44px] text-left" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{name(post)}</button>
                <span className="shrink-0">· {timeAgo(Math.max(0, Date.now() - Date.parse(post.createdAt)))}</span>
                {post.editedAt && <span className="shrink-0" aria-hidden="true">·</span>}
                {post.editedAt && <span className="shrink-0">{t(TOPIC_WORDS.edited)}</span>}
                <button type="button" onClick={() => setMenu({ kind: 'post', post })} aria-label={t(TOPIC_WORDS.postMenu)} data-testid={`forum-post-menu-${post.number}`}
                    className="ml-auto min-w-[44px] min-h-[44px] text-lg shrink-0" style={{ color: 'var(--text-muted)' }}>⋯</button>
            </div>
        );
    }

    return (
        <div data-testid="forum-topic" className="flex flex-col gap-3 pb-4">
            <div className="flex items-center gap-1">
                <button type="button" onClick={onBack} aria-label={t(TOPIC_WORDS.back)} data-testid="forum-back" className="min-w-[44px] min-h-[44px] text-xl" style={{ color: 'var(--text-primary)' }}>‹</button>
                <span className="text-sm font-semibold truncate min-w-0 flex-1" style={{ color: 'var(--text-secondary)' }}>{section ? forumSectionName(section) : ''}</span>
                {topic && (
                    <button type="button" data-testid="forum-follow" aria-pressed={topic.follow === 'following'}
                        aria-label={topic.follow === 'following' ? t(TOPIC_WORDS.following) : t(TOPIC_WORDS.follow)} title={topic.follow === 'following' ? t(TOPIC_WORDS.following) : t(TOPIC_WORDS.follow)}
                        onClick={() => {
                            const next = topic.follow === 'following' ? null : 'following';
                            void act(async () => {
                                await saveFollow(topic.id, next);
                                // Followed: the member's own act, the moment for "Hear when someone replies here." Never where
                                // no reply can go (a closed topic, an archived section, a section this member only reads): the
                                // node refuses them (forum.ts), so none can be heard.
                                // The topic is kept only once its line is drawn: a refused offer leaves none behind.
                                if (next && canReply) {
                                    const on = topic.id;
                                    void notify.offer({ kind: 'follow', align: 'end' }).then((ok) => { if (ok) setFollowedOn(on); });
                                }
                            });
                        }}
                        className="min-w-[44px] min-h-[44px] text-lg" style={{ opacity: topic.follow === 'following' ? 1 : 0.55 }}>
                        <span aria-hidden="true">{topic.follow === 'muted' ? '🔕' : '🔔'}</span>
                    </button>
                )}
                {topic && <button type="button" onClick={() => setMenu({ kind: 'topic' })} aria-label={t(TOPIC_WORDS.topicMenu)} data-testid="forum-topic-menu" className="min-w-[44px] min-h-[44px] text-lg" style={{ color: 'var(--text-muted)' }}>⋯</button>}
            </div>
            {/* Under the bell, while the topic is still followed. */}
            {topic?.follow === 'following' && notify.view && <div data-testid="forum-follow-line" className="flex flex-col -mt-2">{notify.view}</div>}

            {failed && !page && (
                <div className="flex flex-col items-start gap-2">
                    <p className="m-0 text-sm" style={{ color: 'var(--text-secondary)' }}>{t(TOPIC_WORDS.failed)}</p>
                    <button type="button" onClick={() => void readThrough(0, 0)} className="min-h-[44px] px-4 rounded-lg font-semibold" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-primary)' }}>{t(TOPIC_WORDS.again)}</button>
                </div>
            )}

            {topic && (
                <article className="flex flex-col gap-1">
                    <h2 data-testid="forum-topic-title" className="m-0 text-lg font-bold leading-snug" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                        {topic.pinned && <span aria-hidden="true">📌 </span>}{topic.removed ? t(TOPIC_WORDS.removedTopic) : topic.title}
                    </h2>
                    {topic.place && <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>📍 {topic.place}</p>}
                    {opening && byline(opening)}
                    {opening && postBody(opening)}
                    {!topic.removed && <ForumLinkChips links={topic.links} onOpen={(link) => { const door = linkDoor(link); if (door) onNavigate?.(door[0], door[1]); }} />}
                </article>
            )}

            {replies.map((post) => {
                const q = quoted(post.quotes);
                return (
                    <article key={post.id} data-testid={`forum-post-${post.number}`} className="flex flex-col gap-1 pt-2 px-2 rounded-lg"
                        style={{ borderTop: '1px solid var(--border-primary)', background: post.writer.publicKey === me ? 'var(--bg-secondary)' : undefined }}>
                        {byline(post)}
                        {q && (
                            <p className="m-0 pl-2 text-xs truncate" style={{ borderLeft: '3px solid var(--bp-accent-fill)', color: 'var(--text-secondary)' }}>
                                {t(TOPIC_WORDS.quoteLine, { name: name(q), words: q.words || (q.removed ? t(TOPIC_WORDS.removedByWriter) : t(TOPIC_WORDS.hidden)) })}
                            </p>
                        )}
                        {postBody(post)}
                    </article>
                );
            })}
            {page?.next != null && (
                <button type="button" onClick={() => void readThrough(page.next!, 0)} className="min-h-[44px] rounded-lg font-semibold" style={{ background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-primary)' }}>{t(TOPIC_WORDS.moreReplies)}</button>
            )}

            {error && <p role="alert" className="m-0 text-sm" style={{ color: 'var(--bp-ink-danger)' }}>{error}</p>}

            {/* With no reply box (a closed topic, an archived section, one this member only reads), the line that says why. */}
            {topic && !canReply && (readsOnly
                ? <p data-testid="forum-reads-only" className="m-0 text-sm italic" style={{ color: 'var(--text-muted)' }}>{t(TOPIC_WORDS.readsOnly)}</p>
                : <p data-testid="forum-closed" className="m-0 text-sm italic" style={{ color: 'var(--text-muted)' }}>{t(TOPIC_WORDS.closed)}</p>)}
            {topic && canReply && (
                // In the flow at the topic's end, after the last post: a reply follows what it answers, and nothing sits over a post.
                <div data-testid="forum-reply" className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--border-primary)' }}>
                    {quote && (
                        <div className="flex items-center gap-2 pl-2 text-xs" style={{ borderLeft: '3px solid var(--bp-accent-fill)', color: 'var(--text-secondary)' }} data-testid="forum-quote">
                            <span className="truncate flex-1 min-w-0">{t(TOPIC_WORDS.replyingTo, { name: name(quote), words: quote.words })}</span>
                            <button type="button" onClick={() => setQuote(null)} aria-label={t(TOPIC_WORDS.cancelQuote)} className="min-w-[44px] min-h-[44px]">✕</button>
                        </div>
                    )}
                    {/* The box has the row's whole width, 📎 and Send on the line under it (walk 2, 15 Nov): between them at 320 px with
                        1.3x text the box was ~120 px of words wide and its hint showed only "Write a". */}
                    <div className="flex flex-wrap items-end gap-2">
                        <textarea ref={box} value={words} onChange={(e) => setWords(e.target.value)} rows={1} placeholder={t(TOPIC_WORDS.writeReply)}
                            aria-label={t(TOPIC_WORDS.writeReply)} data-testid="forum-reply-box"
                            className="w-full min-w-0 min-h-[44px] rounded-lg px-3 py-2 text-[0.95rem] resize-none"
                            style={{ background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border-input)' }} />
                        {front?.linksOn && <ForumPhotoAttach photos={photos} onChange={setPhotos} disabled={busy} />}
                        <button type="button" onClick={() => void send()} disabled={busy || !words.trim() || tooLong} data-testid="forum-send" aria-label={t(TOPIC_WORDS.send)} title={t(TOPIC_WORDS.send)}
                            className="ml-auto min-w-[44px] min-h-[44px] px-3 rounded-lg font-bold text-lg disabled:opacity-50" style={{ background: 'var(--bp-commit-fill)', color: 'var(--bp-commit-on)' }}><span aria-hidden="true">➤</span></button>
                    </div>
                    {tooLong && <p className="m-0 text-xs" style={{ color: 'var(--bp-ink-danger)' }}>{t(TOPIC_WORDS.tooLong, { n: FORUM_LIMITS.reply })}</p>}
                </div>
            )}

            {menu && createPortal(
                <div role="dialog" aria-modal="true" aria-label={menu.kind === 'post' ? t(TOPIC_WORDS.postMenu) : t(TOPIC_WORDS.topicMenu)} data-testid="forum-menu"
                    className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/60" onClick={() => setMenu(null)}>
                    <div className="w-full max-w-sm rounded-2xl p-2 flex flex-col" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }} onClick={(e) => e.stopPropagation()}>
                        {menuItems(menu).map(([label, fn, danger]) => (fn
                            ? <button key={label} type="button" onClick={fn} className="min-h-[48px] px-4 text-left rounded-lg font-semibold"
                                style={{ color: danger ? 'var(--bp-ink-danger)' : 'var(--text-primary)', overflowWrap: 'anywhere' }}>{label}</button>
                            : <p key={label} className="m-0 px-4 py-3 text-sm" style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{label}</p>))}
                    </div>
                </div>,
                document.body,
            )}

            {reporting && (
                <ReportModal isOpen onClose={() => setReporting(null)} reporterPubkey={me} targetPubkey={reporting.writer.publicKey} targetName={name(reporting)}
                    title={t(TOPIC_WORDS.reportTitle)} note={t(TOPIC_WORDS.reportNote)} onSubmitReason={(reason) => reportForumPost(reporting.id, reason)} />
            )}

            {linking && topic && (
                <ForumLinkSheet me={me} linked={shownLinks} room={FORUM_LIMITS.topicLinks - linksTaken(topic)} onClose={() => setLinking(false)}
                    onPick={writer ? (pick) => linkThing(pick, true) : undefined}
                    onTakeOff={writer || staff ? (pick) => linkThing(pick, false) : undefined} />
            )}

            {telling && (
                <ForumToldSheet busy={busy} onNotNow={() => setTelling(false)} onPost={() => {
                    setTelling(false);
                    setBusy(true);
                    void markForumTold().then(() => { onTold(); setBusy(false); return send(true); })
                        .catch((e) => { setBusy(false); setError((e as Error)?.message || t('Couldn’t save this in the forum.')); });
                }} />
            )}
        </div>
    );

    /** What the open menu offers, each [label, action, danger] (no action: a sentence), only where it applies here. */
    function menuItems(m: NonNullable<Menu>): MenuItem[] {
        if (m.kind === 'topic') {
            if (!topic) return [];
            const items: MenuItem[] = [[
                topic.follow === 'muted' ? t(TOPIC_WORDS.unmute) : t(TOPIC_WORDS.mute),
                () => void act(() => saveFollow(topic.id, topic.follow === 'muted' ? null : 'muted')),
            ]];
            if (open && (topic.writer.publicKey === me || front?.moderator)) items.push([t(TOPIC_WORDS.close), () => void act(() => closeForumTopic(topic.id))]);
            // Links (slice F9): the writer adds them; the writer, an owner or an admin takes one off. Not on a removed topic.
            if (!topic.removed && (writer || (staff && shownLinks.length > 0))) items.push([t(LINK_WORDS.link), () => { setMenu(null); setLinking(true); }]);
            // Make this a Need: only with room for its link (the Need is posted in the Market, then linked here).
            if (!topic.removed && writer && onMakeNeed && linksTaken(topic) < FORUM_LIMITS.topicLinks) {
                items.push([t(LINK_WORDS.makeNeed), () => { setMenu(null); onMakeNeed(needDraftOf(topic, opening?.words ?? '')); }]);
            }
            items.push([t(TOPIC_WORDS.cancel), () => setMenu(null)]);
            return items;
        }
        const post = m.post;
        const mine = post.writer.publicKey === me;
        if (m.confirm === 'block') {
            // The writer named as in the rows around it, community label and all.
            const counted = blockCountLine(name(post));
            return [
                [t(TOPIC_WORDS.blockSure, { name: name(post) }), null],
                // What the moderators see of a block, the Block sheet's line (core member-report.ts).
                ...(counted ? [[counted, null] as [string, null]] : []),
                // Blocking the topic's own writer takes their topic away for this member: the list says why.
                // A web block holds in this community only: the confirmation says so (design S7 section 3.4, slice S7b).
                [t(TOPIC_WORDS.block, { name: name(post) }), () => {
                    // The block first, as on a profile: the sentence (which reads the community's card) only after it.
                    let words = t(TOPIC_WORDS.goneBlocked, { name: name(post) });
                    void act(async () => { await blockUser(post.writer.publicKey); words = await afterBlockWords(words); }, () => words);
                }, true],
                [t(TOPIC_WORDS.cancel), () => setMenu(null)],
            ];
        }
        if (m.confirm === 'remove') {
            return [
                [t(TOPIC_WORDS.removeSure), null],
                [t(TOPIC_WORDS.remove), () => void act(() => removeForumPost(post.id)), true],
                [t(TOPIC_WORDS.cancel), () => setMenu(null)],
            ];
        }
        const items: MenuItem[] = [];
        if (canReply && !post.removed && post.words) items.push([t(TOPIC_WORDS.reply), () => { setQuote(post); setMenu(null); box.current?.focus(); }]);
        if (post.words) items.push([t(TOPIC_WORDS.copy), () => { void navigator.clipboard?.writeText(post.words).catch(() => {}); setMenu(null); }]);
        if (!mine && !post.removed) items.push([t(TOPIC_WORDS.report), () => { setReporting(post); setMenu(null); }]);
        if (!mine) items.push([t(TOPIC_WORDS.block, { name: name(post) }), () => setMenu({ ...m, confirm: 'block' }), true]);
        if (mine && !post.removed) items.push([t(TOPIC_WORDS.remove), () => setMenu({ ...m, confirm: 'remove' }), true]);
        items.push([t(TOPIC_WORDS.cancel), () => setMenu(null)]);
        return items;
    }
}
