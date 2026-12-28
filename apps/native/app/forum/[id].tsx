/**
 * One topic on the phone (slice F3; DESIGN-forums-fable.md §2, §6, §9, §14 "A topic"), as the web's
 * components/forum/ForumTopicView.tsx: its title and opening words, then the replies in time order, full-width rows with a name
 * on top (bubbles waste a 320 dp screen on long writing), the member's own faintly tinted and still on the left. Each post's ⋯
 * holds Reply (a quote of it) · Copy · Report · Block · Remove, each only where it applies. The topic's bell follows or leaves
 * it; its ⋯ mutes it or closes it. The reply box is the chat's own (components/chat/ChatComposer.tsx), with a quoted reply
 * above it. Opening the topic marks it read up to the last post drawn (POST /read, slice F5).
 *
 * - **The reader's range.** A topic is read 30 posts at a time. Every read again (opening it, a reply sent, a ⋯ action) reads
 *   through the last post the member had drawn, never only the first 30, and after Send on through their own reply.
 * - **Kept copy.** The last read draws at once (utils/forum-kept.ts); with no connection it is what shows.
 * - **A draft** (design §14): a reply not posted (no connection, a refusal, or the member left the topic with words in the box)
 *   is kept on the phone with its quote and photos, and is back in the box the next time the topic opens.
 * - **Photos:** where the forum takes this member's links and photos (`linksOn`), the box's photo button adds up to 3, each
 *   fitted within 800 px on the phone (components/forum/ForumBits.tsx pickForumPhoto), as the web's 📎.
 * - **At a post:** a search's hit opens the topic at the post found (`at`), read through to it.
 * - **Gone.** When the node says the topic isn't there for this member any more (`not_found`: on a read, on Send, or on a tap
 *   it refuses so, which a read again then confirms), the kept copy and the draft are dropped, nothing writes a draft for it
 *   again (not even leaving with words in the box), and the member is back on the list with one line saying so.
 * - **Links** (slice F9 part 3, components/forum/ForumLinks.tsx): the chips under the opening words, exactly as the node answered
 *   them for this member; the writer's ⋯ adds Link (the picker) and Make this a Need (utils/forum-need.ts). After a pick the topic
 *   is read again, so a chip is only ever the node's answer.
 * - **Follow** (DESIGN-notify-and-backup-asks-fable-amend2.md §12.3 slice N2b): the bell's follow, once saved, may bring one
 *   named line under it, "Hear when someone replies here." [Tell me], by core's rule (components/NotifyLine.tsx); it shows
 *   while the topic stays followed, and leaving the topic is its no.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { leaveScreen } from '../../utils/leave-screen';
import { useAfterDismiss } from '../../utils/screen-presented';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { FORUM_LIMITS, blockCountLine, currentLanguage, forumSectionName, forumWriterLine, t, timeAgo, type ForumFollow } from '@beanpool/core';
import { useStyles, useTheme } from '../ThemeContext';
import { Alert } from '../../utils/keyboard-alert';
import { blockUser } from '../../utils/blocklist';
import { loadIdentity } from '../../utils/identity';
import { reportedAlertBody } from '../../utils/reportReasons';
import {
    closeForumTopic, followForumTopic, forgetForumTopic, getForumFront, getForumTopic, keepForumDraft, keptForumDraft, keptForumFront, keptForumTopic, markForumTold, noteForumBack,
    linkForumTarget, readForumTopic, removeForumPost, replyInForum, reportForumPost, type ForumFront, type ForumPost, type ForumTopicPage, type ForumWriter,
} from '../../utils/forum';
import { handNeedSeed, needSeedFrom, takeNeedLinked } from '../../utils/forum-need';
import { ForumLinkChips, ForumLinkPicker } from '../../components/forum/ForumLinks';
import { ChatComposer, type ChatComposerHandle } from '../../components/chat/ChatComposer';
import { makeChatStyles } from '../../components/chat/styles';
import { ReportMessageSheet } from '../../components/ReportMessageSheet';
import { ForumAttached, ForumMenu, ForumPhotos, ForumWords, askForumTold, pickForumPhoto, type ForumMenuItem } from '../../components/forum/ForumBits';
import type { ForumDraft } from '../../utils/forum-kept';
import { useForumStyles } from '../../components/forum/forum-style';
import { LINK_WORDS, TOPIC_WORDS } from '../../components/forum/forum-words';
import { useScreenKeyboardOffset } from '../../components/useScreenKeyboardOffset';
import { useNotifyLine, useScreenShowing } from '../../components/NotifyLine';

type Menu = { kind: 'post'; post: ForumPost; confirm?: 'block' | 'remove' } | { kind: 'topic' } | null;

/** The number of the last post a read drew (0: none). */
const lastOf = (p: ForumTopicPage | null) => (p?.posts.length ? p.posts[p.posts.length - 1].number : 0);
/** The node's answer that something isn't there for this member (a topic, or on a ⋯ action a post). */
const isNotFound = (e: unknown) => (e as { status?: number; code?: string })?.status === 404 && (e as { code?: string }).code === 'not_found';

export default function ForumTopicScreen() {
    const { id, at } = useLocalSearchParams<{ id: string; at?: string }>();
    const topicId = String(id);
    // A search's hit: the post to open the topic at (0: none).
    const atPost = Math.max(0, Number(at) || 0);
    const styles = useForumStyles();
    const chatStyles = useStyles(makeChatStyles);
    const { colors } = useTheme();
    // The screen's top in the window, for the KeyboardAvoidingView (an iPhone sheet starts ~50 pt down: utils/screen-keyboard-offset).
    const screenKeyboard = useScreenKeyboardOffset();
    const insets = useSafeAreaInsets();
    const [me, setMe] = useState<string | null>(null);
    // A topic followed may bring one named line under the bell, "Hear when someone replies here." [Tell me] (slice N2b; core's
    // rule decides, once on a phone). Leaving the topic is its no.
    const inFront = useScreenShowing();
    const notify = useNotifyLine(me, inFront);
    const [front, setFront] = useState<ForumFront | null>(null);
    const [page, setPage] = useState<ForumTopicPage | null>(null);
    const [failed, setFailed] = useState(false);
    const [menu, setMenu] = useState<Menu>(null);
    const [reporting, setReporting] = useState<ForumPost | null>(null);
    const [picking, setPicking] = useState(false);
    // A ⋯ row that opens another Modal (the Link picker, Report): on iOS a Modal can't open while the menu is still closing
    // (UIKit drops it; React Native never retries, utils/screen-presented.ts), so there it opens once the menu has gone.
    const afterMenu = useAfterDismiss<() => void>((open) => open());
    const closeMenuThen = (open: () => void) => {
        setMenu(null);
        if (Platform.OS === 'ios') afterMenu.hold(open);
        else open();
    };
    const [quote, setQuote] = useState<ForumPost | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [photos, setPhotos] = useState<string[]>([]);
    // The draft read from the phone, until the box is there to take it; `draftRead`: read (or none), so leaving may keep the box.
    const [draft, setDraft] = useState<ForumDraft | null>(null);
    const draftRead = useRef(false);
    const composer = useRef<ChatComposerHandle>(null);
    const quoteRef = useRef(quote);
    useEffect(() => { quoteRef.current = quote; }, [quote]);
    const photosRef = useRef(photos);
    useEffect(() => { photosRef.current = photos; }, [photos]);
    const scroller = useRef<ScrollView>(null);
    const jumped = useRef(false);
    const pageRef = useRef(page);
    useEffect(() => { pageRef.current = page; }, [page]);
    // Whether this topic is still the one on screen: an answer that lands after the member left it changes nothing.
    const shown = useRef(true);
    // The node said the topic is gone for this member: its draft went with its kept copy, and nothing keeps one again.
    const gone = useRef(false);

    /** The topic isn't there for this member any more: its kept copy and draft dropped, and back to the list with `words`. */
    const leaveGone = useCallback(async (words: string) => {
        gone.current = true;
        await forgetForumTopic(topicId);
        // Back to the list the line shows on; on a cold start (a forum link) nothing is under this screen: the Forum side itself.
        if (shown.current) { noteForumBack({ kind: 'gone', words }); leaveScreen(router, 'forum/[id]'); }
    }, [topicId]);

    /** Reads the posts after number `from` afresh, on through post `upTo` (or the topic's end), 30 a read. */
    const readThrough = useCallback(async (from: number, upTo: number, goneWords?: string) => {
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
            // Not there for this member any more: never the old copy left on screen with nothing said.
            if (isNotFound(e)) await leaveGone(goneWords ?? (e as Error).message);
            else if (shown.current) setFailed(true);
        }
    }, [topicId, leaveGone]);

    useEffect(() => {
        shown.current = true;
        void loadIdentity().then((i) => setMe(i?.publicKey ?? null));
        // The front says the section's name, whether the forum is public (the sheet before a first post) and whether this member
        // moderates (Close): the kept copy at once, then the node's, also when the topic was opened from a notice with none kept.
        void keptForumFront().then((f) => { if (f && shown.current) setFront((now) => now ?? f); });
        void getForumFront().then((f) => { if (shown.current) setFront(f); }).catch(() => { /* the kept front stands */ });
        void keptForumTopic(topicId).then((kept) => {
            if (kept && shown.current) setPage((now) => now ?? kept);
            void readThrough(0, Math.max(lastOf(kept), atPost));
        });
        void keptForumDraft(topicId).then((d) => {
            if (!shown.current) return;
            if (d) setDraft(d);
            else draftRead.current = true;
        });
        return () => { shown.current = false; };
    }, [topicId, readThrough, atPost]);

    // Back from the Need form with a Need linked here (Make this a Need): read again, so its chip is the node's answer.
    useFocusEffect(useCallback(() => {
        if (takeNeedLinked(topicId)) void readThrough(0, lastOf(pageRef.current));
    }, [topicId, readThrough]));

    // Leaving the topic with words or photos not posted keeps them as its draft (the parent's cleanup runs before the box's
    // handle is let go, so what is in the box is still readable here). Nothing is touched before the kept draft was read, nor
    // once the topic is gone (its draft was dropped with it).
    useLayoutEffect(() => () => {
        if (!draftRead.current || gone.current || !composer.current) return;
        void keepForumDraft(topicId, { words: composer.current.currentText(), quotes: quoteRef.current?.number ?? null, photos: photosRef.current });
    }, [topicId]);

    const topic = page?.topic;
    const opening = page?.posts.find((p) => p.number === 1) ?? null;
    const replies = page?.posts.filter((p) => p.number > 1) ?? [];
    const section = front?.sections.find((s) => s.id === topic?.sectionId);
    const open = !!topic && !topic.closed;
    // Whether this member may reply here now: open, and the node's own word in the topic's read (its section not archived,
    // theirs to write in: a group's observers, owners and moderators read only; review of #3339). The reply box, the line
    // that says why there is none, and the offer to hear of replies all follow it. Archived is the topic read's word alone,
    // never the front's section list: a kept front from before an unarchive would hide the box over the node's fresh answer
    // until the fresh front landed (review of #3345).
    const archived = !!topic?.sectionArchived;
    const canReply = !!topic && open && !archived && topic.canReply !== false;
    // Why no reply goes: the topic is closed or its section archived (the closed line), or this member only reads here.
    const readsOnly = open && !archived && !canReply;
    const name = (p: { writer: ForumWriter }) => forumWriterLine(p.writer, t(TOPIC_WORDS.member));

    // The kept draft goes into the box once, when the box is drawn (an open topic), with its quote if that post is drawn then (a
    // quote of a post gone or blocked since is dropped; the words stay). Once only: never again over what the member types next.
    useEffect(() => {
        if (!draft || !canReply || !composer.current) return;
        composer.current.setText(draft.words);
        setPhotos(draft.photos);
        const q = draft.quotes ? page?.posts.find((p) => p.number === draft.quotes && !p.removed) ?? null : null;
        if (q) setQuote(q);
        setDraft(null);
        draftRead.current = true;
    }, [draft, canReply, page]);

    /** Up to 3 photos with the reply, each fitted within 800 px; past 3 the web's line. */
    async function attach() {
        if (photosRef.current.length >= FORUM_LIMITS.photos) {
            Alert.alert(t('Photos'), t('At most {n} photos.', { n: FORUM_LIMITS.photos }));
            return;
        }
        const photo = await pickForumPhoto();
        if (photo && shown.current) setPhotos((now) => (now.length < FORUM_LIMITS.photos ? [...now, photo] : now));
    }

    /** The box's words, sent (the box is already empty: a refusal puts them back). `told`: they just agreed to the sheet. */
    async function send(words: string, told = false) {
        if (!topic || !words) return;
        if (front?.public && !front.told && !told) {
            composer.current?.setText(words);
            if (!(await askForumTold())) return;
            try {
                await markForumTold();
            } catch (e) {
                setError((e as Error)?.message || t(TOPIC_WORDS.saveFailed));
                return;
            }
            setFront((f) => (f ? { ...f, told: true } : f));
            composer.current?.reset();
            return send(words, true);
        }
        setBusy(true);
        setError(null);
        let mine: ForumPost;
        const sending = photos;
        try {
            mine = await replyInForum(topic.id, { words, quotes: quote?.number ?? null, lang: currentLanguage(), photos: sending });
        } catch (e) {
            // The topic is gone (the reply's only `not_found`): no draft for it, and back to the list with the node's line.
            if (isNotFound(e)) { await leaveGone((e as Error).message); setBusy(false); return; }
            composer.current?.setText(words);
            // Not posted (no connection, or refused): kept on the phone as this topic's draft, its photos and quote with it.
            void keepForumDraft(topic.id, { words, quotes: quote?.number ?? null, photos: sending });
            setError((e as Error)?.message || t(TOPIC_WORDS.saveFailed));
            setBusy(false);
            return;
        }
        void keepForumDraft(topic.id, null);
        // Emptied the way it was filled. A box filled by setText (a draft put back, a refused send's words) and sent untouched
        // kept its words on Android 8 with Send greyed (F3 part 2 walk): the composer's own clear was dropped as stale and no
        // echo came for its sweep. setText('') writes the native box itself, as the draft's setText did.
        composer.current?.setText('');
        setPhotos([]);
        setQuote(null);
        // On from the last post drawn, through their own reply: it shows where it went, and nothing read is lost.
        await readThrough(lastOf(pageRef.current), mine.number);
        setBusy(false);
    }

    /** One of the member's own ⋯ actions, then every post they had drawn read again. `goneWords`: if it takes the topic away. */
    async function act(fn: () => Promise<unknown>, goneWords?: string) {
        setMenu(null);
        setError(null);
        try {
            await fn();
        } catch (e) {
            setError((e as Error)?.message || t(TOPIC_WORDS.saveFailed));
            // Something not there any more (the topic, or the post): a read again says which, and leaves a topic gone.
            if (isNotFound(e)) await readThrough(0, lastOf(pageRef.current), goneWords);
            return;
        }
        await readThrough(0, lastOf(pageRef.current), goneWords);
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

    function postBody(post: ForumPost) {
        if (post.removed) return <Text style={styles.italic}>{post.removed === 'moderator' ? t(TOPIC_WORDS.removedByModerator) : t(TOPIC_WORDS.removedByWriter)}</Text>;
        if (post.hidden && !post.words) return <Text style={styles.italic}>{t(TOPIC_WORDS.hidden)}</Text>;
        return (
            <>
                {post.hidden && <Text style={[styles.small, { color: colors.feedback.warning.fg, fontWeight: '700' }]}>{t(TOPIC_WORDS.hidden)}</Text>}
                <ForumWords words={post.words} linksOn={post.linksOn} testID={`forum-words-${post.number}`} />
                <ForumPhotos id={post.id} count={post.photos} />
            </>
        );
    }

    function byline(post: ForumPost) {
        const when = timeAgo(Math.max(0, Date.now() - Date.parse(post.createdAt)));
        return (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/public-profile', params: { publicKey: post.writer.publicKey, callsign: post.writer.name } })}
                    style={{ minHeight: 48, justifyContent: 'center', flexShrink: 1 }}>
                    <Text style={[styles.small, { fontWeight: '800', color: colors.text.heading }]}>{name(post)}</Text>
                </Pressable>
                <Text style={[styles.muted, { flex: 1 }]}>{['', when, post.editedAt ? t(TOPIC_WORDS.edited) : ''].filter((x, i) => i === 0 || x).join(' · ')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t(TOPIC_WORDS.postMenu)} testID={`forum-post-menu-${post.number}`} onPress={() => setMenu({ kind: 'post', post })} style={styles.iconBtn}>
                    <MaterialCommunityIcons name="dots-horizontal" size={22} color={colors.text.muted} />
                </Pressable>
            </View>
        );
    }

    /** What the open menu offers, each [label, action, danger] (no action: a sentence), only where it applies here. */
    function menuItems(m: NonNullable<Menu>): ForumMenuItem[] {
        if (m.kind === 'topic') {
            if (!topic) return [];
            const items: ForumMenuItem[] = [[
                topic.follow === 'muted' ? t(TOPIC_WORDS.unmute) : t(TOPIC_WORDS.mute),
                () => void act(() => saveFollow(topic.id, topic.follow === 'muted' ? null : 'muted')),
            ]];
            if (open && (topic.writer.publicKey === me || front?.moderator)) items.push([t(TOPIC_WORDS.close), () => void act(() => closeForumTopic(topic.id))]);
            // Only its writer links (the node refuses anyone else) and makes a Need of it (design §10.2, §10.4).
            if (topic.writer.publicKey === me && !topic.removed) {
                items.push([t(LINK_WORDS.link), () => closeMenuThen(() => setPicking(true))]);
                items.push([t(LINK_WORDS.makeNeed), () => {
                    setMenu(null);
                    handNeedSeed(needSeedFrom(topic.id, topic.title, opening?.words ?? ''));
                    router.push({ pathname: '/new-listing', params: { newPost: 'need', fromTopic: topic.id } });
                }]);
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
                [t(TOPIC_WORDS.block, { name: name(post) }), () => void act(() => blockUser(post.writer.publicKey), t(TOPIC_WORDS.goneBlocked, { name: name(post) })), true],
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
        const items: ForumMenuItem[] = [];
        if (canReply && !post.removed && post.words) items.push([t(TOPIC_WORDS.reply), () => { setQuote(post); setMenu(null); composer.current?.focus(); }]);
        if (post.words) items.push([t(TOPIC_WORDS.copy), () => { void Clipboard.setStringAsync(post.words).catch(() => {}); setMenu(null); }]);
        if (!mine && !post.removed) items.push([t(TOPIC_WORDS.report), () => closeMenuThen(() => setReporting(post))]);
        if (!mine) items.push([t(TOPIC_WORDS.block, { name: name(post) }), () => setMenu({ ...m, confirm: 'block' }), true]);
        if (mine && !post.removed) items.push([t(TOPIC_WORDS.remove), () => setMenu({ ...m, confirm: 'remove' }), true]);
        items.push([t(TOPIC_WORDS.cancel), () => setMenu(null)]);
        return items;
    }

    const following = topic?.follow === 'following';
    const topicTitle = topic ? (topic.pinned ? '📌 ' : '') + (topic.removed ? t(TOPIC_WORDS.removedTopic) : topic.title) : '';
    return (
        <SafeAreaView style={styles.page} edges={['top']} testID="forum-topic" onLayout={screenKeyboard.onScreenLayout}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={screenKeyboard.keyboardVerticalOffset}>
                <View style={styles.head}>
                    <Pressable accessibilityRole="button" accessibilityLabel={t(TOPIC_WORDS.back)} testID="forum-back" onPress={() => leaveScreen(router, 'forum/[id]')} style={styles.iconBtn}>
                        <MaterialCommunityIcons name="chevron-left" size={28} color={colors.text.body} />
                    </Pressable>
                    <Text style={styles.headWords} numberOfLines={2}>{section ? forumSectionName(section) : ''}</Text>
                    {topic && (
                        <Pressable accessibilityRole="button" testID="forum-follow" accessibilityState={{ selected: following }}
                            accessibilityLabel={following ? t(TOPIC_WORDS.following) : t(TOPIC_WORDS.follow)}
                            onPress={() => {
                                const next = following ? null : 'following';
                                void act(async () => {
                                    await saveFollow(topic.id, next);
                                    // Followed: the member's own act, the moment for "Hear when someone replies here."
                                    // Never where no reply can go (a closed topic, an archived section, a section this member only reads):
                                    // the node refuses them (forum.ts), so none can be heard.
                                    if (next && canReply) void notify.offer({ kind: 'follow', align: 'end' });
                                });
                            }} style={styles.iconBtn}>
                            <MaterialCommunityIcons name={topic.follow === 'muted' ? 'bell-off-outline' : following ? 'bell' : 'bell-outline'} size={22} color={following ? colors.accent.primary : colors.text.muted} />
                        </Pressable>
                    )}
                    {topic && (
                        <Pressable accessibilityRole="button" accessibilityLabel={t(TOPIC_WORDS.topicMenu)} testID="forum-topic-menu" onPress={() => setMenu({ kind: 'topic' })} style={styles.iconBtn}>
                            <MaterialCommunityIcons name="dots-vertical" size={22} color={colors.text.muted} />
                        </Pressable>
                    )}
                </View>
                {/* Under the bell, while the topic is still followed. */}
                {following && notify.view ? <View style={{ paddingHorizontal: 12 }} testID="forum-follow-line">{notify.view}</View> : null}
                <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={[styles.pad, { paddingTop: 10 }]} keyboardShouldPersistTaps="handled">
                    {failed && !page && (
                        <View style={{ gap: 8, alignItems: 'flex-start' }}>
                            <Text style={styles.small}>{t(TOPIC_WORDS.failed)}</Text>
                            <Pressable accessibilityRole="button" onPress={() => void readThrough(0, 0)} style={styles.quiet}><Text style={styles.quietText}>{t(TOPIC_WORDS.again)}</Text></Pressable>
                        </View>
                    )}
                    {topic && (
                        <View style={{ gap: 2 }}>
                            <Text style={styles.title} accessibilityRole="header" testID="forum-topic-title">{topicTitle}</Text>
                            {topic.place ? <Text style={styles.muted}>📍 {topic.place}</Text> : null}
                            {opening && byline(opening)}
                            {opening && postBody(opening)}
                            <ForumLinkChips links={topic.links} />
                        </View>
                    )}
                    {replies.map((post) => {
                        const q = quoted(post.quotes);
                        return (
                            <View key={post.id} testID={`forum-post-${post.number}`}
                                onLayout={post.number === atPost ? (e) => {
                                    if (jumped.current) return;
                                    jumped.current = true;
                                    scroller.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 8), animated: false });
                                } : undefined}
                                style={[styles.row, { flexDirection: 'column', alignItems: 'stretch', gap: 2, paddingHorizontal: 8, borderRadius: 8 }, post.writer.publicKey === me && styles.mine]}>
                                {byline(post)}
                                {q && (
                                    <Text style={[styles.small, styles.quote]} numberOfLines={2}>
                                        {t(TOPIC_WORDS.quoteLine, { name: name(q), words: q.words || (q.removed ? t(TOPIC_WORDS.removedByWriter) : t(TOPIC_WORDS.hidden)) })}
                                    </Text>
                                )}
                                {postBody(post)}
                            </View>
                        );
                    })}
                    {page?.next != null && (
                        <Pressable accessibilityRole="button" onPress={() => void readThrough(page.next!, 0)} style={styles.quiet}><Text style={styles.quietText}>{t(TOPIC_WORDS.moreReplies)}</Text></Pressable>
                    )}
                    {/* With no reply box (a closed topic, an archived section, one this member only reads), the line ends the posts;
                        with one, it sits just above the box (below). */}
                    {error && !(topic && canReply) && <Text style={styles.danger} accessibilityRole="alert">{error}</Text>}
                    {topic && !canReply && (readsOnly
                        ? <Text style={styles.italic} testID="forum-reads-only">{t(TOPIC_WORDS.readsOnly)}</Text>
                        : <Text style={styles.italic} testID="forum-closed">{t(TOPIC_WORDS.closed)}</Text>)}
                </ScrollView>
                {topic && canReply && (
                    <View testID="forum-reply">
                        {/* Why a send didn't go (no connection: the words wait in the box, kept as the draft), where the eye is: the
                            box is pinned at the foot, so a line at the end of a long topic's posts was never seen (F3 part 2 walk). */}
                        {error && <Text style={[styles.danger, { marginHorizontal: 12, marginTop: 6 }]} accessibilityRole="alert" testID="forum-reply-error">{error}</Text>}
                        {quote && (
                            <View style={[styles.quote, { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 6 }]} testID="forum-quote">
                                <Text style={[styles.small, { flex: 1 }]} numberOfLines={2}>{t(TOPIC_WORDS.replyingTo, { name: name(quote), words: quote.words })}</Text>
                                <Pressable accessibilityRole="button" accessibilityLabel={t(TOPIC_WORDS.cancelQuote)} onPress={() => setQuote(null)} style={styles.iconBtn}>
                                    <MaterialCommunityIcons name="close" size={20} color={colors.text.muted} />
                                </Pressable>
                            </View>
                        )}
                        {/* The photos waiting, on the box's band just above it, never handed to the composer as its `attachment`: the
                            composer counts that as something to send and draws Send live with no words, and a reply has words, as on
                            the web (Send stays off until there are some; the photos wait with the box). */}
                        <ForumAttached photos={photos} onChange={setPhotos} disabled={busy} band />
                        <ChatComposer ref={composer} styles={chatStyles} onSend={(words) => send(words.trim())} placeholder={t(TOPIC_WORDS.writeReply)}
                            accessibilityLabel={t(TOPIC_WORDS.writeReply)} busy={busy} disabled={busy} maxLength={FORUM_LIMITS.reply} bottomPadding={Math.max(insets.bottom, 12)}
                            onAttach={front?.linksOn ? () => void attach() : undefined} />
                    </View>
                )}
            </KeyboardAvoidingView>
            <ForumMenu items={menu ? menuItems(menu) : null} onClose={() => setMenu(null)}
                onDismiss={afterMenu.release} />
            <ForumLinkPicker open={picking && !!topic} me={me} linked={(topic?.links ?? []).flatMap((l) => (l.shown ? [l.id] : []))} onClose={() => setPicking(false)}
                onPick={(kind, targetId, on) => { setPicking(false); if (topic) void act(() => linkForumTarget(topic.id, kind, targetId, on)); }} />
            <ReportMessageSheet isOpen={!!reporting} photo={false} title={t(TOPIC_WORDS.reportTitle)} note={t(TOPIC_WORDS.reportNote)} onClose={() => setReporting(null)}
                onSubmit={async (reason) => {
                    if (!reporting) return;
                    try {
                        await reportForumPost(reporting.id, reason);
                    } catch (e) {
                        Alert.alert(t('Not saved'), (e as Error)?.message || t(TOPIC_WORDS.saveFailed));
                        throw e;
                    }
                    setReporting(null);
                    Alert.alert(t('Reported'), reportedAlertBody(undefined, reason));
                }} />
        </SafeAreaView>
    );
}
