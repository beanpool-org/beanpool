import React, { useState } from 'react';
import { View, Text, Pressable, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import type { AppColors } from '../../constants/colors';
import { categoryEmoji, categoryLabel } from '../../constants/categories';
import { MemberAvatar } from '../MemberAvatar';
import { ExampleListings } from '../ExampleListings';
import { CategoryTile, type CategoryTileKind } from '../CategoryTile';
import { ListPhoto } from '../ListPhoto';
import { interestChipStyles } from './interest-chip-styles';
import { resolvePulseThumbnailUrl } from '../../utils/pulse';
import { eventHomeWhen, formatDistance } from '../../utils/events';
import { closesInWords, type NeedsYouEntry } from '../../utils/needs-you';
import {
    SEARCH_OFFLINE_LINE, searchEmptyLine, searchFirstLine,
    RSVP_SAID, RSVP_WORDS, beansAmount, beansLines, communityLines, dealsLine, decideLines, enterpriseLine, eventLine,
    groupLine, joinedLine, joinedNames, needsLineA11y, pulseTitle, sentence, DECIDE_HREF, formatBeans,
    askedFacts, communitiesListed, decideOnNode, interestChips, timeAgoInWords, withPin,
    type HomeAnswer, type HomeCards, type HomeMarketItem, type HomeNeedItem, type HomeSearchCard, type StepLine,
} from '../../utils/home-cards';
import { INTERESTS_WORDS, LEARN_HOME_WORDS, foldInterestChips, learnFigureCount, pollClosesWords } from '@beanpool/core';
import { monthLine, ARRANGE_WORDS, ASKED_PUSH_WORDS, HOME_DECIDE_ROWS_MAX, TIPS_DONT_SHOW, decisionShownTitle, TIPS_DONT_SHOW_LABEL, copyFromLine, eventCopyOf, formatCount, inviteAskNoticeHere, isHundredths, notifyInterestsPromise, readSearchSettings, signedBeans, t, tipText, tipsNextLabel, tn, communityShapeRow, type CommunityShapeFeatures, type Interest, type NotifyPhone, type SkyToday, type TipsView } from '@beanpool/core';
import { useNotifyLine } from '../NotifyLine';
import { TIER_WORDS } from '../../utils/trust-tier';
import { getBundledGuide } from '../../utils/guide';
import { FabAware, HOME_TARGET_DP, HomeButton, HomeLink, HomeRow, communityLinksStyle, homeStyles, onNode } from './HomeParts';
import { MarketTiles, marketItemWords } from './MarketTiles';
import { ProgressRing } from './WelcomeTile';

/**
 * What each Home card says (design §3.1, §9), from the answer the screen holds. Every line is one target into a screen
 * that already exists; the words come from utils/home-cards.ts.
 */

/** Lines kept as word() in utils/home-cards.ts and core, shown here in the member's language. */
const LINES = { searchOffline: SEARCH_OFFLINE_LINE, tipsDontShow: TIPS_DONT_SHOW, tipsDontShowLabel: TIPS_DONT_SHOW_LABEL };

export function NeedsBody({ entries, colors, onOpen }: { entries: NeedsYouEntry[]; colors: AppColors; onOpen: (e: NeedsYouEntry) => void }) {
    const s = homeStyles(colors);
    return (
        <>
            {entries.map(e => (
                <HomeRow
                    key={e.kind}
                    colors={colors}
                    text={e.label}
                    a11y={needsLineA11y(e)}
                    strong={e.accent}
                    onPress={() => onOpen(e)}
                    testID={`home-needs-${e.kind}`}
                    // Never colour alone (§10): the accent is a ▲ too, and the words say it.
                    left={<Text style={[s.trailing, { width: 14, color: e.accent ? colors.feedback.warning.fg : colors.text.muted }]} importantForAccessibility="no">{e.accent ? '▲' : '•'}</Text>}
                />
            ))}
        </>
    );
}

/**
 * First steps as a tick list (scratch/fable-design/DESIGN-onboarding-home-landing-fable.md §4.1 item 4, slice S5): a progress
 * ring beside "1 of 4 done" on top, then one round tick per line, each an action a few words long. A line left opens its
 * action; a line done is ticked and opens nothing. The card still leaves when no line is left or its days are up.
 */
export function StepsBody({ lines, left, count, note, colors, onStep }: {
    /** Every line, done or not, in their order: the done ones ticked. */
    lines: StepLine[];
    /** The lines left: each opens its action. */
    left: StepLine[];
    /** "2 of 5 done" (core `firstStepsCount`), beside the ring. */
    count: string;
    /** The global node's new-account limits in a sentence (utils/home-cards.ts `probationSentence`), under the lines. */
    note?: string | null;
    colors: AppColors;
    onStep: (id: StepLine['id']) => void;
}) {
    const s = homeStyles(colors);
    const offerUndone = left.some(l => l.id === 'offer');
    const done = lines.filter(l => l.done).length;
    const tick = (on: boolean) => (
        <View
            style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? colors.brand.primary : colors.text.secondary, backgroundColor: on ? colors.brand.primary : 'transparent', alignItems: 'center', justifyContent: 'center', marginRight: 10 }}
            importantForAccessibility="no-hide-descendants"
            testID={on ? 'home-steps-tick-on' : 'home-steps-tick-off'}
        >
            {on && <Text style={{ fontSize: 14, lineHeight: 16, fontWeight: '900', color: colors.surface.card }}>✓</Text>}
        </View>
    );
    return (
        <>
            {/* Its colours inline, where the contrast check reads them (s.* from homeStyles is a table it cannot follow). */}
            {!!count && (
                <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 12, marginBottom: 6 }}>
                    <ProgressRing done={done} of={lines.length} ink={colors.brand.primary} track={colors.border.strong} hole={colors.surface.card} />
                    <Text style={{ flex: 1, fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.text.heading }} testID="home-steps-count">{count}</Text>
                </View>
            )}
            {lines.map(l => (
                <HomeRow
                    key={l.id}
                    colors={colors}
                    text={l.text}
                    a11y={l.done ? t('{step}, done', { step: l.text }) : t('{step}, not done yet', { step: l.text })}
                    onPress={l.done ? undefined : () => onStep(l.id)}
                    testID={`home-step-${l.id}`}
                    lines={4}
                    left={tick(l.done)}
                    right={l.done ? undefined : <Text style={[s.trailing, { fontSize: 18, color: colors.text.secondary }]} importantForAccessibility="no">›</Text>}
                />
            ))}
            {!!note && <Text style={[s.note, { marginTop: 4 }]} testID="home-steps-limits">{note}</Text>}
            {offerUndone && (
                <FabAware id="steps:offer" style={s.buttonRow}>
                    <HomeButton primary colors={colors} text={t('Post an Offer')} onPress={() => onStep('offer')} testID="home-step-post-offer" />
                </FabAware>
            )}
        </>
    );
}

/** The phone's answer once a Tell me on this card was allowed (the note's promise is true from that moment). */
const ALLOWED_HERE: NotifyPhone = { available: true, granted: true, canAskAgain: true };

/** The chips a community that names no list keeps (a server from before #3408 I2): the Market's 17 categories, as before. */
const OLDER_SERVER_CHIPS = interestChips(null);

/**
 * What are you into? Eight chips, the member's stars first, then More. `chips`: the interests this community keeps, in the picker's order (utils/home-cards.ts interestChips,
 * from the answer's `features.interestIds`; #3408 slice I4), each drawn in core's short word so it fits the card whole at
 * 320dp and 1.3x. A star the community doesn't name is kept as it is, never drawn and never dropped by a tap on another.
 * `askedPush`: the community tells a member when a neighbour asks for something they starred (core
 * askedPushOn, cold start N3). The note says so only there, and only while this phone allows notifications (`phone`, the
 * phone's own answer; core notifyInterestsPromise, slice N2b's true line): off, or not read yet, it promises nothing.
 * Where the community sends that push, a star brings one named line under the chips, "Hear when a neighbour asks for one of
 * these." [Tell me], by core's rule (once on a phone, one soft ask a day, never after the phone's no); `showing` is whether
 * Home is the screen in front, as leaving is the line's no.
 */
export function InterestsBody({ interests, chips = OLDER_SERVER_CHIPS, colors, onToggle, askedPush = false, phone = null, showing = true }: {
    interests: readonly string[]; chips?: readonly Interest[]; colors: AppColors; onToggle: (id: string) => void; askedPush?: boolean; phone?: NotifyPhone | null; showing?: boolean;
}) {
    const s = homeStyles(colors);
    const ic = interestChipStyles(colors);
    const notify = useNotifyLine(null, showing);
    const promise = notifyInterestsPromise(askedPush, notify.line?.state === 'done' ? ALLOWED_HERE : phone);
    // Eight chips and More (core foldInterestChips, the web's rule too). The stars the card opened with lead; a tap after that
    // stars a chip where it stands, and a chip tapped here stays when its star comes off again.
    const [first] = useState<readonly string[]>(() => [...interests]);
    const [tapped, setTapped] = useState<readonly string[]>([]);
    const [more, setMore] = useState(false);
    const at = foldInterestChips(chips, first, more ? first : [...interests, ...tapped]);
    const drawn = more ? [...at.shown, ...at.rest] : at.shown;
    // Small as the design has it: the window's width against the text size.
    const { width, fontScale } = useWindowDimensions();
    const tiles = width / fontScale < 360;
    const toggle = (id: string) => {
        const starring = !interests.includes(id);
        setTapped(was => [...was, id]);
        onToggle(id);
        if (starring && askedPush) void notify.offer({ kind: 'star' });
    };
    return (
        <>
            <Text style={s.note} testID="home-interests-note">{promise ? t(ASKED_PUSH_WORDS.interestsNote) : t(INTERESTS_WORDS.line)}</Text>
            <FabAware id="interests:chips" style={[ic.chips, tiles && ic.tiles]}>
                {drawn.map(c => {
                    const on = interests.includes(c.id);
                    const label = t(c.short);
                    return (
                        <Pressable
                            key={c.id}
                            onPress={() => toggle(c.id)}
                            style={({ pressed }) => [ic.chip, tiles && ic.tile, on && ic.chipOn, pressed && !on && ic.pressed]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            accessibilityLabel={on ? t('{category}, starred', { category: label }) : t('{category}, not starred', { category: label })}
                            testID={`home-interest-${c.id}`}
                        >
                            {tiles ? (
                                <>
                                    <Text style={[ic.chipText, on && ic.chipTextOn]}>{c.emoji}</Text>
                                    {/* One word shrinks to its tile rather than breaking; two or more take two lines. */}
                                    <Text style={[ic.chipText, ic.tileText, on && ic.chipTextOn]} numberOfLines={label.includes(' ') ? 2 : 1} adjustsFontSizeToFit minimumFontScale={0.7}>{label}{on ? ' ★' : ''}</Text>
                                </>
                            ) : (
                                <Text style={[ic.chipText, on && ic.chipTextOn]}>{c.emoji} {label}{on ? ' ★' : ''}</Text>
                            )}
                        </Pressable>
                    );
                })}
                {!more && at.rest.length > 0 && (
                    <Pressable
                        onPress={() => setMore(true)}
                        style={({ pressed }) => [ic.chip, tiles && ic.tile, ic.chipMore, pressed && ic.pressed]}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: false }}
                        testID="home-interest-more"
                    >
                        <Text style={ic.chipText}>{t('More')}</Text>
                        <Text style={ic.chipText} importantForAccessibility="no">›</Text>
                    </Pressable>
                )}
            </FabAware>
            {notify.view}
        </>
    );
}

export function DealsBody({ card, colors }: { card: NonNullable<HomeCards['deals']>; colors: AppColors }) {
    if (card.items && card.items.length > 0) {
        return (
            <>
                {card.items.slice(0, 3).map(item => {
                    const title = item.title?.trim() || t('Deal');
                    const line = item.with
                        ? t('{title} · with {name}', { title, name: item.with })
                        : title;
                    const waitText = item.waitsOnMe ? t('waiting on you') : t('waiting on them');
                    const when = timeAgoInWords(item.at);
                    const sub = when ? `${waitText} · ${when}` : waitText;
                    const a11y = t('{line} {sub} Opens the deal.', { line: sentence(line), sub: sentence(sub) });
                    return (
                        <HomeRow
                            key={item.txId}
                            colors={colors}
                            text={line}
                            sub={sub}
                            strong={item.waitsOnMe}
                            a11y={a11y}
                            onPress={() => router.push({ pathname: '/post/[id]', params: { id: item.postId, txId: item.txId } })}
                            testID={`home-deal-${item.txId}`}
                        />
                    );
                })}
                <HomeLink
                    id="deals:all"
                    colors={colors}
                    text={t('All deals')}
                    a11y={t('All deals, in the Market')}
                    onPress={() => router.push({ pathname: '/(tabs)/market', params: { tab: 'deals' } })}
                    testID="home-deals-all"
                />
            </>
        );
    }
    const line = dealsLine(card);
    const w = card.waitingOnMe;
    return (
        <HomeRow
            colors={colors}
            text={line}
            a11y={w ? t('{line} Opens the deal.', { line: sentence(line) }) : t('{line} Opens your deals.', { line: sentence(line) })}
            strong={!!w}
            onPress={() => (w
                ? router.push({ pathname: '/post/[id]', params: { id: w.postId, txId: w.txId } })
                : router.push({ pathname: '/(tabs)/market', params: { tab: 'deals' } }))}
            testID="home-deals-line"
        />
    );
}

export function EnterpriseBody({ card, colors }: { card: NonNullable<HomeCards['enterprise']>; colors: AppColors }) {
    const s = homeStyles(colors);
    if (typeof card.keepers === 'number') {
        const lifecycleWord = card.lifecycle === 'bounded' ? t('project') : t('enterprise');
        const nameLine = t('{name} · {lifecycle}', { name: card.name, lifecycle: lifecycleWord });
        // Every figure on the card is whole hundredths of a Bean (`*_c`); one that isn't draws no line (isHundredths).
        const balanceLine = isHundredths(card.balance_c)
            ? t('Balance {balance} · {keepers}', {
                balance: beansAmount(card.balance_c),
                keepers: tn(card.keepers, '{n} keeper', '{n} keepers', { n: card.keepers }),
            })
            : tn(card.keepers, '{n} keeper', '{n} keepers', { n: card.keepers });
        const openTreasury = () => router.push({ pathname: '/treasury-detail', params: { publicKey: card.id, name: card.name } });

        let monthText: string | null = null;
        if (card.month) {
            monthText = monthLine(card.month);
        }

        let latestLine: string | null = null;
        if (card.latest && isHundredths(card.latest.amount_c)) {
            // core's signedBeans puts a gain's "+" on the number wherever the language puts it (Korean "콩 +12개").
            const amountStr = signedBeans(card.latest.amount_c);
            const when = timeAgoInWords(card.latest.at);
            const who = card.latest.who
                ?? (card.latest.kind === 'commons' ? t('the Commons')
                    : card.latest.kind === 'deal' ? t('a deal')
                    : null);
            if (card.latest.amount_c < 0) {
                if (who && when) {
                    latestLine = t('Latest: {amount} to {who} · {when}', { amount: amountStr, who, when });
                } else if (who) {
                    latestLine = t('Latest: {amount} to {who}', { amount: amountStr, who });
                } else if (when) {
                    latestLine = t('Latest: {amount} · {when}', { amount: amountStr, when });
                } else {
                    latestLine = t('Latest: {amount}', { amount: amountStr });
                }
            } else {
                if (who && when) {
                    latestLine = t('Latest: {amount} from {who} · {when}', { amount: amountStr, who, when });
                } else if (who) {
                    latestLine = t('Latest: {amount} from {who}', { amount: amountStr, who });
                } else if (when) {
                    latestLine = t('Latest: {amount} · {when}', { amount: amountStr, when });
                } else {
                    latestLine = t('Latest: {amount}', { amount: amountStr });
                }
            }
        }

        const requestsText = card.requests > 0
            ? tn(card.requests, '{n} request to approve', '{n} requests to approve', { n: card.requests })
            : null;

        return (
            <>
                <HomeRow
                    colors={colors}
                    text={nameLine}
                    a11y={card.lifecycle === 'bounded' ? t('{name}. Opens the project.', { name: card.name }) : t('{name}. Opens the enterprise.', { name: card.name })}
                    onPress={openTreasury}
                    testID="home-enterprise-name"
                />
                <HomeRow
                    colors={colors}
                    text={balanceLine}
                    a11y={isHundredths(card.balance_c)
                        ? t('{line}. Opens the enterprise ledger.', { line: balanceLine })
                        : (card.lifecycle === 'bounded'
                            ? t('{line}. Opens the project.', { line: balanceLine })
                            : t('{line}. Opens the enterprise.', { line: balanceLine }))}
                    onPress={openTreasury}
                    testID="home-enterprise-balance"
                />
                {monthText && (
                    <HomeRow
                        colors={colors}
                        text={monthText}
                        a11y={t('{line}. Opens the enterprise ledger.', { line: monthText })}
                        onPress={openTreasury}
                        testID="home-enterprise-month"
                    />
                )}
                {latestLine && (
                    <HomeRow
                        colors={colors}
                        text={latestLine}
                        a11y={t('{line}. Opens the enterprise ledger.', { line: latestLine })}
                        onPress={openTreasury}
                        testID="home-enterprise-latest"
                    />
                )}
                {requestsText && (
                    <HomeRow
                        colors={colors}
                        text={requestsText}
                        strong
                        a11y={t('{requests}. Opens Manage.', { requests: requestsText }, "Manage: an enterprise's keepers' console")}
                        onPress={() => router.push({ pathname: '/treasury-manage', params: { publicKey: card.id, name: card.name } })}
                        testID="home-enterprise-requests"
                    />
                )}
                {card.others > 0 && (
                    <Text style={s.trailing}>{tn(card.others, 'and {n} more you keep', 'and {n} more you keep')}</Text>
                )}
            </>
        );
    }
    const line = enterpriseLine(card);
    // Its requests are approved in its keepers' console (S7), never on its page: with any waiting, the line opens Manage.
    // The card is only ever a keeper's (home-answer keeperOf).
    const manage = card.requests > 0;
    return (
        <HomeRow
            colors={colors}
            text={card.name}
            sub={line}
            strong
            a11y={manage
                ? t('{name}: {line} Opens Manage.', { name: card.name, line: sentence(line) }, "Manage: an enterprise's keepers' console")
                : card.lifecycle === 'bounded'
                    ? t('{name}: {line} Opens the project.', { name: card.name, line: sentence(line) })
                    : t('{name}: {line} Opens the enterprise.', { name: card.name, line: sentence(line) })}
            onPress={() => router.push({ pathname: manage ? '/treasury-manage' : '/treasury-detail', params: { publicKey: card.id, name: card.name } })}
            testID="home-enterprise-line"
        />
    );
}

export function EventsBody({ card, colors }: { card: NonNullable<HomeCards['events']>; colors: AppColors }) {
    const s = homeStyles(colors);
    return (
        <>
            {card.items.map(e => {
                const rsvp = e.rsvp ? t(RSVP_WORDS[e.rsvp]) : null;
                const far = formatDistance(e.distanceKm);
                const trailing = [rsvp, far].filter(Boolean).join(' · ');
                // Whole sentences for the screen reader, each in the member's language, said one after another.
                const what = e.place ? t('{title}, at {place}', { title: e.title, place: e.place }) : e.title;
                const when = t('{when}: {what}', { when: eventHomeWhen(e), what: sentence(what) });
                const copyFrom = eventCopyOf(e)?.from;
                const from = copyFrom ? sentence(copyFromLine(copyFrom)) : null;
                const marked = e.rsvp ? t(RSVP_SAID[e.rsvp]) : null;
                const away = far ? t('{distance} away.', { distance: far }) : null;
                const opens = t('Opens the event.');
                return (
                    <HomeRow
                        key={e.id}
                        colors={colors}
                        text={eventLine(e)}
                        a11y={[when, from, marked, away, opens].filter(Boolean).join(' ')}
                        onPress={() => router.push({ pathname: '/post/[id]', params: { id: e.id } })}
                        right={trailing ? <Text style={s.trailing}>{trailing}</Text> : undefined}
                        testID={`home-event-${e.id}`}
                    />
                );
            })}
            <View style={communityLinksStyle}>
                <HomeLink id="events:calendar" colors={colors} text={t('Calendar')} a11y={t('Calendar')}
                    onPress={() => router.push('/calendar')} testID="home-events-calendar" />
                <HomeLink id="events:all" colors={colors} text={t('All events')} a11y={t('All events, in the Market')}
                    onPress={() => router.push({ pathname: '/(tabs)/market', params: { filter: 'events' } })} testID="home-events-all" />
            </View>
        </>
    );
}

/**
 * A row's picture, or its category's tile. A picture that will not load gives way to the tile, never an empty box (an
 * enterprise's banner from before it changed it, a weak connection: review of #2565, finding 8). The URL that failed is
 * kept, not a flag, so a new one is tried.
 */
function Thumb({ uri, category, kind, colors }: { uri: string | null; category?: string | null; kind?: CategoryTileKind; colors: AppColors }) {
    const s = homeStyles(colors);
    // The picture's own URL: ListPhoto asks the node for the small copy, then steps down to this, then to the tile.
    return (
        <ListPhoto
            photo={uri}
            style={s.thumb}
            contentFit="cover"
            accessibilityIgnoresInvertColors
            fallback={(
                <View style={[s.thumb, { overflow: 'hidden' }]}>
                    <CategoryTile category={category} kind={kind} size="thumb" />
                </View>
            )}
        />
    );
}

export function MarketBody({ items, examples, nodeUrl, showsBeans, colors, onSeeAll }: {
    items: HomeMarketItem[];
    examples: boolean;
    nodeUrl: string | null;
    showsBeans: boolean;
    colors: AppColors;
    onSeeAll: () => void;
}) {
    return (
        <>
            {/* Picture tiles, two a row (slice S8, MarketTiles.tsx); a saved search's card keeps the rows (MarketRow). */}
            <MarketTiles items={items} nodeUrl={nodeUrl} showsBeans={showsBeans} colors={colors} />
            {items.length === 0 && (
                <View testID="home-market-empty-tiles" style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, paddingVertical: 12 }}>
                    {(['food', 'services', 'tools', 'garden'] as const).map(cat => (
                        <View key={cat} style={{ width: 48, height: 48, borderRadius: 12, overflow: 'hidden' }}>
                            <CategoryTile category={cat} size="thumb" />
                        </View>
                    ))}
                </View>
            )}
            {/* A node that asks for them, with fewer than a handful of real listings: the made-up ones, each marked Example (§6.1). */}
            {examples && <View style={{ marginHorizontal: -14 }}><ExampleListings /></View>}
            <HomeLink id="market:all" colors={colors} text={t('See all')} a11y={t('See all listings in the Market')} onPress={onSeeAll} testID="home-market-all" />
        </>
    );
}

/** One listing as a saved search's card draws it: photo, title, price or distance, Offer or Need; opens the listing. */
function MarketRow({ p, nodeUrl, showsBeans, colors, testID }: { p: HomeMarketItem; nodeUrl: string | null; showsBeans: boolean; colors: AppColors; testID: string }) {
    const s = homeStyles(colors);
    const type = p.type === 'need' ? colors.market.need : colors.market.offer;
    const word = p.type === 'need' ? t('NEED') : t('OFFER');
    // The facts line and the screen reader's sentence are the Market card's tile's own (MarketTiles.tsx marketItemWords).
    const { facts, a11y, category } = marketItemWords(p, showsBeans);
    return (
        <HomeRow
            colors={colors}
            text={withPin(p.title, p)}
            sub={facts || category}
            subWhole
            a11y={a11y}
            onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id } })}
            left={<Thumb uri={onNode(nodeUrl, p.photoUrl || p.bannerUrl)} category={p.category} kind="listing" colors={colors} />}
            subBadge={<View style={[s.badge, { backgroundColor: type.bg }]}><Text style={[s.badgeText, { color: type.fg }]} maxFontSizeMultiplier={1.2}>{word}</Text></View>}
            testID={testID}
        />
    );
}

/**
 * "Asked near you" (cold-start N2): the open Needs of neighbours, one row each (the Market row's photo or category tile, the
 * title, and "20 Beans · 2h ago"); the whole row opens the Need. The node sends only real, open Needs and none of the
 * reader's own, so there is nothing to draw an empty box for: the screen draws the card only while there is a row.
 */
export function AskedBody({ items, nodeUrl, showsBeans, colors, now, onSeeAll }: {
    items: HomeNeedItem[];
    nodeUrl: string | null;
    showsBeans: boolean;
    colors: AppColors;
    now: number;
    onSeeAll: () => void;
}) {
    return (
        <>
            {items.map(p => <AskedRow key={p.id} p={p} nodeUrl={nodeUrl} showsBeans={showsBeans} colors={colors} now={now} />)}
            <HomeLink id="asked:all" colors={colors} text={t('See all Needs')} a11y={t('See all Needs, in the Market')} onPress={onSeeAll} testID="home-asked-all" />
        </>
    );
}

function AskedRow({ p, nodeUrl, showsBeans, colors, now }: { p: HomeNeedItem; nodeUrl: string | null; showsBeans: boolean; colors: AppColors; now: number }) {
    const facts = askedFacts(p, showsBeans, now);
    const category = categoryLabel(p.category);
    const values = { title: sentence(p.title), facts, category };
    // The Market row's own sentence for a Need, so a screen reader hears the same thing on both.
    const a11y = facts ? t('Need: {title} {facts}. {category}. Opens the listing.', values) : t('Need: {title} {category}. Opens the listing.', values);
    return (
        <HomeRow
            colors={colors}
            text={p.title}
            sub={facts || category}
            subWhole
            a11y={a11y}
            onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id } })}
            left={<Thumb uri={onNode(nodeUrl, p.photoUrl)} category={p.category} kind="listing" colors={colors} />}
            testID={`home-asked-${p.id}`}
        />
    );
}

/** One line per place (utils/home-cards.ts `decideLines`): Decisions open Commons → Decide, polls the Market's Polls. */
export function DecideBody({ card, features, colors, now }: { card: NonNullable<HomeCards['decide']>; features: HomeAnswer['features']; colors: AppColors; now: number }) {
    if ((card.items && card.items.length > 0) || card.poll) {
        const pollsLine = (card.polls > 1 || card.pollsMore || (!card.poll && card.polls > 0))
            ? decideLines(card, features, now).find(l => l.id === 'polls')
            : null;
        return (
            <>
                {/* As many rows as the node sent for the card's setting (core HOME_DECIDE_ROWS): three, or five for "All open" and "My votes". */}
                {(card.items || []).slice(0, HOME_DECIDE_ROWS_MAX).map(item => {
                    const closes = closesInWords(item.closesAt, now);
                    const vote = item.voted ? t('You voted') : t('Not yet');
                    const sub = `${closes} · ${vote}`;
                    const subA11y = t('{closes}, {vote}', { closes, vote });
                    // A Decision to forgive a debt is worded from its figures in the reader's language, as Commons → Decide words it.
                    const title = decisionShownTitle(item);
                    const a11y = t('{title} {sub} Opens Decide.', {
                        title: sentence(title),
                        sub: sentence(subA11y),
                    });
                    return (
                        <HomeRow
                            key={item.id}
                            colors={colors}
                            text={title}
                            sub={sub}
                            a11y={a11y}
                            onPress={() => router.push(DECIDE_HREF)}
                            testID={`home-decide-${item.id}`}
                        />
                    );
                })}
                {card.poll && (
                    <HomeRow
                        colors={colors}
                        text={withPin(t('Poll: {title}', { title: card.poll.title }), card.poll)}
                        sub={pollClosesWords(card.poll.closesAt, false, now)}
                        a11y={t('Poll: {title} {closes} Opens the poll.', {
                            title: sentence(card.poll.title),
                            closes: sentence(pollClosesWords(card.poll.closesAt, false, now)),
                        })}
                        onPress={() => router.push({ pathname: '/post/[id]', params: { id: card.poll!.id } })}
                        testID="home-decide-poll"
                    />
                )}
                {pollsLine && (
                    <HomeRow
                        key="polls"
                        colors={colors}
                        text={pollsLine.text}
                        a11y={pollsLine.a11y}
                        onPress={() => router.push(pollsLine.href)}
                        testID="home-decide-polls"
                    />
                )}
                {decideOnNode(features) && (card.items?.length ?? 0) > 0 && (
                    <HomeLink id="decide:all" colors={colors} text={t('Decide')} a11y={t('Open Decide, in Commons')}
                        onPress={() => router.push(DECIDE_HREF)} testID="home-decide-all" />
                )}
            </>
        );
    }
    return (
        <>
            {decideLines(card, features, now).map(l => (
                <HomeRow key={l.id} colors={colors} text={l.text} a11y={l.a11y} onPress={() => router.push(l.href)} testID={`home-decide-${l.id}`} />
            ))}
        </>
    );
}

export function GroupsBody({ card, colors }: { card: NonNullable<HomeCards['groups']>; colors: AppColors }) {
    return (
        <>
            {card.items.map(g => {
                const line = groupLine(g);
                let sub: string | null = null;
                if (g.last) {
                    const when = timeAgoInWords(g.last.at);
                    if (g.last.who && when) {
                        sub = t('{who}, {when}: {text}', { who: g.last.who, when, text: g.last.text });
                    } else if (g.last.who) {
                        sub = t('{who}: {text}', { who: g.last.who, text: g.last.text });
                    } else {
                        sub = g.last.text;
                    }
                }
                return (
                    <HomeRow
                        key={g.id}
                        colors={colors}
                        text={line}
                        sub={sub}
                        strong={g.unread > 0 && !g.muted}
                        a11y={sub
                            ? t('{line} {sub} Opens the chat.', { line: sentence(line), sub: sentence(sub) })
                            : t('{line} Opens the chat.', { line: sentence(line) })}
                        onPress={() => router.push(g.kind === 'event'
                            ? { pathname: '/chat/[id]', params: { id: g.id, event: '1' } }
                            : { pathname: '/chat/[id]', params: { id: g.id, [g.kind]: '1' } })}
                        testID={`home-group-${g.id}`}
                    />
                );
            })}
            {card.total > card.items.length && (
                <HomeLink id="groups:all" colors={colors} text={tn(card.total, 'All {n} group', 'All {n} groups')} a11y={tn(card.total, 'Your {n} group, in Chat', 'All {n} of your groups, in Chat')}
                    onPress={() => router.push({ pathname: '/(tabs)/chats', params: { view: 'groups' } })} testID="home-groups-all" />
            )}
        </>
    );
}

/** Faces and names on a local community; on the global node a count by area and nothing to open (utils/home-cards.ts `joinedNames`). */
export function JoinedBody({ card, profile, colors }: { card: NonNullable<HomeCards['joined']>; profile: string; colors: AppColors }) {
    const s = homeStyles(colors);
    const line = joinedLine(card, profile);
    const names = joinedNames(card, profile);
    return (
        <>
            <HomeRow
                colors={colors}
                text={line}
                a11y={names.length ? t('{line} Opens People.', { line }) : line}
                onPress={names.length ? () => router.push('/(tabs)/people') : undefined}
                left={names.length ? (
                    <View style={s.faces} importantForAccessibility="no-hide-descendants">
                        {names.slice(0, 3).map((n, i) => (
                            <View key={`${n.callsign}-${i}`} style={{ marginLeft: i ? -10 : 0 }}>
                                <MemberAvatar avatarUrl={n.avatarUrl} pubkey={n.callsign} callsign={n.callsign} size={32} />
                            </View>
                        ))}
                    </View>
                ) : undefined}
                testID="home-joined-line"
            />
        </>
    );
}

export function PulseBody({ card, nodeUrl, colors }: { card: NonNullable<HomeCards['pulse']>; nodeUrl: string | null; colors: AppColors }) {
    return (
        <>
            {card.items.map(p => {
                const title = pulseTitle(p);
                const when = timeAgoInWords(p.publishedAt);
                const sub = when
                    ? t('by {name} · {when}', { name: p.callsign, when })
                    : t('by {name}', { name: p.callsign });
                const a11y = when
                    ? t('{title}, by {name}, {when}. Opens the Pulse.', { title, name: p.callsign, when })
                    : t('{title}, by {name} Opens the Pulse.', { title, name: sentence(p.callsign) });
                return (
                    <HomeRow
                        key={p.id}
                        colors={colors}
                        text={title}
                        sub={sub}
                        a11y={a11y}
                        // The post's id goes with the tap: the Pulse opens the row it is folded in, when it is (core pulse-fold.ts).
                        onPress={() => router.push({ pathname: '/(tabs)/pulse', params: { open: p.id } })}
                        left={<Thumb uri={resolvePulseThumbnailUrl(nodeUrl, p)} kind="pulse" colors={colors} />}
                        testID={`home-pulse-${p.id}`}
                    />
                );
            })}
            <HomeLink id="pulse:all" colors={colors} text={t('See all')} a11y={t('See all of the Pulse')} onPress={() => router.push('/(tabs)/pulse')} testID="home-pulse-all" />
        </>
    );
}

export function BeansBody({ card, colors }: { card: NonNullable<HomeCards['beans']>; colors: AppColors }) {
    const s = homeStyles(colors);
    const { main, sub } = beansLines(card);
    if (card.month) {
        const monthText = monthLine(card.month);
        const tier = card.tier && Object.prototype.hasOwnProperty.call(TIER_WORDS, card.tier) ? t(TIER_WORDS[card.tier as keyof typeof TIER_WORDS]) : card.tier || null;
        const tierKey = card.tier ? card.tier.toLowerCase() : undefined;
        const trustToken = tierKey && tierKey !== 'star' && tierKey in colors.trust
            ? colors.trust[tierKey as 'resident' | 'newcomer' | 'parent' | 'steward' | 'elder' | 'founding']
            : colors.trust.resident;
        const badgeNode = tier ? (
            <View style={[s.badge, { backgroundColor: trustToken.bg, borderColor: trustToken.border, borderWidth: 1 }]}>
                <Text style={[s.badgeText, { color: trustToken.fg }]} maxFontSizeMultiplier={1.2}>{tier}</Text>
            </View>
        ) : undefined;
        const operationalSub = (card.frozen || !card.activated) ? sub : undefined;
        return (
            <>
                <HomeRow
                    colors={colors}
                    text={main}
                    sub={operationalSub}
                    strong
                    a11y={operationalSub
                        ? t('{main} {sub} Opens your Ledger.', { main: sentence(main), sub: sentence(operationalSub) })
                        : t('{main} Opens your Ledger.', { main: sentence(main) })}
                    onPress={() => router.push('/(tabs)/ledger')}
                    testID="home-beans-line"
                />
                <HomeRow
                    colors={colors}
                    text={monthText}
                    lines={3}
                    right={badgeNode}
                    a11y={tier ? t('{month}. {tier}. Opens your Ledger.', { month: monthText, tier }) : t('{month}. Opens your Ledger.', { month: monthText })}
                    onPress={() => router.push('/(tabs)/ledger')}
                    testID="home-beans-month"
                />
            </>
        );
    }
    return (
        <HomeRow colors={colors} text={main} sub={sub} strong
            a11y={sub ? t('{main} {sub} Opens your Ledger.', { main: sentence(main), sub: sentence(sub) }) : t('{main} Opens your Ledger.', { main: sentence(main) })}
            onPress={() => router.push('/(tabs)/ledger')} testID="home-beans-line" />
    );
}

export function NoticesBody({ card, colors, onOpen }: { card: NonNullable<HomeCards['notices']>; colors: AppColors; onOpen: (id: string) => void }) {
    const more = card.unseen - 1;
    const [title, line] = [inviteAskNoticeHere(card.first.title), inviteAskNoticeHere(card.first.line)];
    const values = { title: sentence(title), line: sentence(line) };
    return (
        <HomeRow colors={colors} text={title} sub={more > 0 ? tn(more, '{line} · {n} more', '{line} · {n} more', { line }) : line} strong
            a11y={more > 0 ? tn(more, '{title} {line} {n} more unread. Opens it.', '{title} {line} {n} more unread. Opens it.', values) : t('{title} {line} Opens it.', values)}
            onPress={() => onOpen(card.first.id)} testID="home-notice-line" />
    );
}

export function InviteBody({ colors }: { colors: AppColors }) {
    const s = homeStyles(colors);
    return (
        <FabAware id="invite:button" style={s.buttonRow}>
            <HomeButton colors={colors} text={t('Invite someone')} onPress={() => router.push({ pathname: '/(tabs)/people', params: { view: 'invites' } })} testID="home-invite" />
        </FabAware>
    );
}

/**
 * "{n} things worth knowing ›" on the community card (DESIGN-local-knowledge-amend-fable.md §3.6, slice K7): the pages Learn
 * shows, from 1, and only where Learn is on (the node sends the count only then); the card's one figure that opens a place.
 */
function LearnFigure({ n, colors, onLearn }: { n: unknown; colors: AppColors; onLearn?: () => void }) {
    const count = learnFigureCount(n);
    if (count === null || !onLearn) return null;
    const text = tn(count, LEARN_HOME_WORDS.figure.one, LEARN_HOME_WORDS.figure.other, { n: formatCount(count) });
    return <HomeRow colors={colors} text={`${text} ›`} a11y={text} lines={2} onPress={onLearn} testID="home-community-learn" />;
}

/**
 * The community's card, last on Home, with the frame's two ways in (CARD-FRAME §1.1): "Add a card ›" and "Arrange ›",
 * each its own 48 dp target in a row that wraps (at 320 dp with text at 1.3× they stand on two rows, right-aligned).
 */
export function CommunityBody({ card, profile, invitesOn, features, colors, onOpenShape, onAdd, onArrange, arrangeRef, onLearn, welcomeAgain }: {
    card: HomeCards['community'] | undefined;
    profile: string;
    invitesOn: boolean;
    features?: CommunityShapeFeatures | null;
    colors: AppColors;
    onOpenShape?: () => void;
    /** Absent for a visitor, who tailors nothing here (utils/home-cards.ts `canTailor`). */
    onAdd?: () => void;
    onArrange?: () => void;
    /** Arrange ›, where Done gives focus back. */
    arrangeRef?: React.RefObject<View | null>;
    /** Opens Learn, from the "{n} things worth knowing" figure (slice K7). */
    onLearn?: () => void;
    /**
     * "Riverside's welcome ›" (DESIGN-onboarding-home-landing-fable.md §4.2 "Day 30", slice S7): the owners' words again once
     * the community's welcome card has gone (CommunityWelcomeCard.tsx CommunityWelcomeAgain); absent where there are none.
     */
    welcomeAgain?: React.ReactNode;
}) {
    const shapeRow = communityShapeRow(features);
    const isFirstMember = profile !== 'global' && (card?.members ?? 0) <= 1;
    const hasNarrowSlice = !isFirstMember && card && (card.joined7d !== undefined || card.commonsPot_c !== undefined || card.eventsSoon !== undefined || (profile === 'global' && card.listings !== undefined));
    if (hasNarrowSlice) {
        const membersStr = tn(card.members, '{n} member', '{n} members', { n: formatCount(card.members) });
        const joinedStr = typeof card.joined7d === 'number'
            ? tn(card.joined7d, '{n} joined this week', '{n} joined this week', { n: formatCount(card.joined7d) })
            : null;
        const row1Text = joinedStr ? t('{members} · {joined}', { members: membersStr, joined: joinedStr }) : membersStr;

        const tradesStr = typeof card.tradesThisMonth === 'number'
            ? tn(card.tradesThisMonth, '{n} trade this month', '{n} trades this month', { n: formatCount(card.tradesThisMonth) })
            : null;
        const potStr = isHundredths(card.commonsPot_c)
            ? t('Commons pot {amount}', { amount: beansAmount(card.commonsPot_c) })
            : null;
        const communitiesStr = typeof card.communities === 'number'
            ? communitiesListed(card.communities)
            : null;
        const row2Text = profile === 'global'
            ? communitiesStr
            : (tradesStr && potStr
                ? t('{trades} · {pot}', { trades: tradesStr, pot: potStr })
                : (tradesStr || potStr || null));

        const listingsStr = typeof card.listings === 'number'
            ? tn(card.listings, '{n} listing', '{n} listings', { n: formatCount(card.listings) })
            : null;
        const eventsStr = typeof card.eventsSoon === 'number'
            ? tn(card.eventsSoon, '{n} event coming up', '{n} events coming up', { n: formatCount(card.eventsSoon) })
            : null;
        const row3Text = listingsStr && eventsStr
            ? t('{listings} · {events}', { listings: listingsStr, events: eventsStr })
            : (listingsStr || eventsStr || null);

        return (
            <>
                <HomeRow colors={colors} text={row1Text} a11y={row1Text} lines={2} testID="home-community-row-members" />
                {row2Text && <HomeRow colors={colors} text={row2Text} a11y={row2Text} lines={2} testID="home-community-row-trades" />}
                {row3Text && <HomeRow colors={colors} text={row3Text} a11y={row3Text} lines={2} testID="home-community-row-listings" />}
                {welcomeAgain}
                <LearnFigure n={card.knowledge} colors={colors} onLearn={onLearn} />
                {shapeRow && <HomeRow colors={colors} text={`${shapeRow.title} ›`} sub={shapeRow.sub} a11y={`${shapeRow.title}. ${shapeRow.sub}`} lines={4} strong onPress={onOpenShape} testID="home-community-shape-summary" />}
                {(onAdd || onArrange) && (
                    <View style={communityLinksStyle}>
                        {onAdd && <HomeLink id="community:add" colors={colors} text={t('Add a card')} a11y={t('Add a card to Home')} onPress={onAdd} testID="home-add-card" />}
                        {onArrange && <HomeLink id="community:arrange" colors={colors} text={t(ARRANGE_WORDS.name)} a11y={t(ARRANGE_WORDS.link)} onPress={onArrange} testID="home-arrange-open" linkRef={arrangeRef} />}
                    </View>
                )}
            </>
        );
    }
    const { line } = communityLines(card, profile, invitesOn);
    return (
        <>
            {!!line && <HomeRow colors={colors} text={line} a11y={line} lines={3} testID="home-community-line" />}
            {welcomeAgain}
            <LearnFigure n={card?.knowledge} colors={colors} onLearn={onLearn} />
            {shapeRow && <HomeRow colors={colors} text={`${shapeRow.title} ›`} sub={shapeRow.sub} a11y={`${shapeRow.title}. ${shapeRow.sub}`} lines={4} strong onPress={onOpenShape} testID="home-community-shape-summary" />}
            {(onAdd || onArrange) && (
                <View style={communityLinksStyle}>
                    {onAdd && <HomeLink id="community:add" colors={colors} text={t('Add a card')} a11y={t('Add a card to Home')} onPress={onAdd} testID="home-add-card" />}
                    {onArrange && <HomeLink id="community:arrange" colors={colors} text={t(ARRANGE_WORDS.name)} a11y={t(ARRANGE_WORDS.link)} onPress={onArrange} testID="home-arrange-open" linkRef={arrangeRef} />}
                </View>
            )}
        </>
    );
}

/**
 * Tips (scratch/home/TIPS-DESIGN-fable.md §1, §5): one tip, its whole text; Next (Done on the last) and Read more when the
 * tip names a guide page, in a band the floating button steps aside for; then "Don't show tips again", full width,
 * allowed to wrap. Next is the same element from tip to tip, so focus stays on it.
 */
export function TipsBody({ view, colors, onNext, onReadMore, onDontShow }: {
    view: TipsView;
    colors: AppColors;
    onNext: () => void;
    onReadMore: (slug: string) => void;
    onDontShow: () => void;
}) {
    const s = homeStyles(colors);
    const slug = view.tip.guide;
    const page = slug ? getBundledGuide().guides.find(g => g.slug === slug) : undefined;
    return (
        <>
            <Text style={{ fontSize: 15, lineHeight: 21, color: colors.text.body }} testID="home-tip-text">{tipText(view.tip, true)}</Text>
            <FabAware id="tips:buttons" style={s.buttonRow}>
                <HomeButton primary colors={colors} text={view.last ? t('Done') : t('Next')} a11y={tipsNextLabel(view)} onPress={onNext} testID="home-tip-next" />
                {page && slug && (
                    <HomeButton colors={colors} text={t('Read more')} a11y={t('Read more in the guide: {page}', { page: page.title })} onPress={() => onReadMore(slug)} testID="home-tip-read-more" />
                )}
            </FabAware>
            <FabAware id="tips:dont-show">
                <Pressable
                    onPress={onDontShow}
                    style={({ pressed }) => [{ minHeight: HOME_TARGET_DP, justifyContent: 'center', alignSelf: 'stretch' }, pressed && s.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t(LINES.tipsDontShowLabel)}
                    testID="home-tips-dont-show"
                >
                    <Text style={s.linkText}>{t(LINES.tipsDontShow)}</Text>
                </Pressable>
            </FabAware>
        </>
    );
}

/**
 * Sun and moon (CARD-FRAME §4): one line worked out on the phone ("🌔 Waxing gibbous, 72% · Sunrise 6:12 · Sunset 17:48"),
 * nothing to open. It wraps at the floor and is never cut; a screen reader hears it in words, no picture read aloud.
 */
export function SkyBody({ sky, colors }: { sky: SkyToday; colors: AppColors }) {
    const s = homeStyles(colors);
    return (
        <View accessible accessibilityLabel={sky.label} testID="home-sky-line">
            <Text style={[s.rowLine, s.rowStrong]}>{sky.text}</Text>
        </View>
    );
}

/**
 * A saved search (CARD-FRAME §4): its caption is fixed and its words stand in the first row, bounded, with the distance
 * ("eggs · within 5 km"), never in the caption (member text clips there). Then up to four listings as the Market card
 * draws them, each opening the listing, and "See more" opening the Market with the words filled in. A search that finds
 * nothing says so; before the node has answered for these words, it says it shows when the community answers.
 */
export function SearchBody({ settings, card, nodeUrl, showsBeans, colors, onMore }: {
    settings: unknown;
    /** The node's body for these words (utils/home-cards.ts `searchCardFor`), or null when it hasn't answered for them. */
    card: HomeSearchCard | null;
    nodeUrl: string | null;
    showsBeans: boolean;
    colors: AppColors;
    onMore: (q: string) => void;
}) {
    const s = homeStyles(colors);
    const { q, km } = readSearchSettings(settings);
    // The distance as the node applied it (none where it had no point); the stored one until it answers.
    const shownKm = card ? card.km : km ?? null;
    const first = searchFirstLine(q, shownKm);
    return (
        <>
            <HomeRow colors={colors} text={first} a11y={t('Looks for {words}.', { words: first })} strong testID="home-search-words" />
            {!card && <Text style={s.note} testID="home-search-offline">{t(LINES.searchOffline)}</Text>}
            {card && !card.items.length && <Text style={s.note} testID="home-search-empty">{searchEmptyLine(q, card.km)}</Text>}
            {card?.items.map(p => <MarketRow key={p.id} p={p} nodeUrl={nodeUrl} showsBeans={showsBeans} colors={colors} testID={`home-search-row-${p.id}`} />)}
            {card?.more && (
                <HomeLink id="search:more" colors={colors} text={t('See more')}
                    a11y={q ? t('See more listings for {words} in the Market', { words: q }) : t('See more listings for this search in the Market')} onPress={() => onMore(q)} testID="home-search-more" />
            )}
        </>
    );
}
