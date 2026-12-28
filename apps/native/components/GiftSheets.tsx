/**
 * Credit someone gave you, on the phone (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.6–§2.8, slice FO3;
 * Marty, 4 + 5 Dec 2026: "yes to all credit unlock picks, go"): the giver's photo, the spending sheet, the thank-you and
 * the ideas door. Every word, every choice of sheet and every row is core's (gift-card.ts giftSpendSheet, giftCard,
 * giftIdeasSheet): this file only draws them, as the web does from the same answers.
 *
 * - **The spending sheet** (§2.7, mockup frame 4) is drawn from the node's refusal (its `code` and `gift`), never from a
 *   guess: wherever a spend needs the waiting gift (an Offer, Pay now, a helper's yes, a bill) or a Need the Beans held do
 *   not cover (the Need door). "Post my Offer" opens the ideas; "Not now" closes it and nothing else changes.
 * - **The thank-you** (§2.8, frame 5) right after the Post that opened the gift: words only, no payout.
 * - **The ideas** (§2.6, frame 3): Marty's five, then what the member starred, then Something else; a row opens the Offer
 *   composer filled in through the starter sheet's own door (tools/doors.ts openStarterOffer), and the composer still asks
 *   for the photo (D5) and the place. Opened from a sheet in the middle of something, the composer goes back there after Post.
 * - **The photo is not a button** (small cards never open a profile) and is hidden from a screen reader: the words name the giver.
 *
 * Colours are the central tokens (the commit green, the card hues), so light and dark follow the theme. No device permission
 * is asked here.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { openPage } from '../utils/open-tab';
import {
    giftIdeasSheet, t, type GiftCardThanks, type GiftGiver, type GiftSpendSheet, type PricingGuideItem, type StarterRow,
} from '@beanpool/core';
import type { AppColors } from '../constants/colors';
import { MemberAvatar } from './MemberAvatar';
import { HOME_TARGET_DP } from './home/HomeParts';
import { StarterOffersSheet } from './home/StarterOffersSheet';
import { sheetStyles } from './home/sheet-parts';
import { createConversationApi, getMemberProfile } from '../utils/db';
import { readPricingGuide } from '../utils/starter-offers';
import { anchorUrl } from '../utils/node-post';
import { getSavedNodes } from '../utils/nodes';
import { communityName } from '../utils/community-name';

/**
 * The community's name as this phone keeps it (the saved alias the node's own name is written into, else its host), for a
 * gift the community gave part of: the sentences name it after the people (core giftNames). Empty until it is read.
 */
export function useCommunityHere(): string {
    const [name, setName] = useState('');
    useEffect(() => {
        let live = true;
        void (async () => {
            const url = await anchorUrl();
            const saved = await getSavedNodes().catch(() => []);
            if (live && url) setName(communityName({ url, alias: saved.find((n) => n.url === url)?.alias ?? null }));
        })().catch(() => undefined);
        return () => { live = false; };
    }, []);
    return name;
}

/**
 * The giver's photo: their own picture as this phone holds it (the members list), else the ready-made picture their key
 * picks (MemberAvatar never draws a blank disc). Only the community gave: the bean, on the card's orange tint.
 */
export function GiftFace({ giver, size, colors }: { giver: GiftGiver | null; size: number; colors: AppColors }) {
    const key = giver?.pubkey ?? null;
    const [avatar, setAvatar] = useState<{ key: string; url: string | null } | null>(null);
    useEffect(() => {
        if (!key) return;
        let live = true;
        getMemberProfile(key)
            .then((m) => { if (live) setAvatar({ key, url: typeof m?.avatar_url === 'string' ? m.avatar_url : null }); })
            .catch(() => undefined);
        return () => { live = false; };
    }, [key]);
    const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
    if (giver && key) {
        return (
            <View {...hidden} style={giftStyles.faceBox} testID="gift-face">
                <MemberAvatar avatarUrl={avatar?.key === key ? avatar.url : null} pubkey={key} callsign={giver.name} size={size} />
            </View>
        );
    }
    return (
        <View {...hidden} style={[giftStyles.faceBox, giftStyles.bean, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.card.orange.tint }]} testID="gift-face-community">
            <Image source={require('../assets/images/bean.png')} style={{ width: Math.round(size * 0.6), height: Math.round(size * 0.6), resizeMode: 'contain' }} />
        </View>
    );
}

/** A sheet's button: the commit green (primary) or a plain outline; 48 dp, its words wrap rather than shrink. */
function GiftButton({ text, onPress, colors, primary, testID }: { text: string; onPress: () => void; colors: AppColors; primary?: boolean; testID: string }) {
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                giftStyles.button,
                primary
                    ? { backgroundColor: pressed ? colors.brand.fillPressed : colors.brand.fill, borderColor: colors.brand.fill }
                    : { backgroundColor: pressed ? colors.surface.subtle : 'transparent', borderColor: colors.border.strong },
            ]}
            accessibilityRole="button"
            accessibilityLabel={text}
            testID={testID}
        >
            <Text style={[giftStyles.buttonText, { color: primary ? colors.text.onBrand : colors.text.body }]}>{text}</Text>
        </Pressable>
    );
}

/** The bottom sheet both moments use: Back and a tap on the dimmed screen close it. */
function GiftSheetFrame({ visible, onClose, colors, testID, children }: { visible: boolean; onClose: () => void; colors: AppColors; testID: string; children: React.ReactNode }) {
    const insets = useSafeAreaInsets();
    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent>
            <View style={sheetStyles.backdrop}>
                <Pressable style={giftStyles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close')} testID={`${testID}-scrim`} />
                <View style={[sheetStyles.sheet, giftStyles.sheet, { backgroundColor: colors.surface.card, paddingBottom: 16 + insets.bottom, marginTop: insets.top + 24 }]} testID={testID}>
                    <ScrollView contentContainerStyle={giftStyles.sheetBody}>{children}</ScrollView>
                </View>
            </View>
        </Modal>
    );
}

/**
 * The spending sheet (§2.7, frame 4): "Your 100 Beans from Marty are waiting." with the giver's photo, the line, Post my
 * Offer and Not now. At the Need door with no gift (OFFER_FIRST) there is no title: the line is the heading.
 */
export function GiftSpendSheetView({ sheet, colors, onPost, onClose }: {
    /** core giftSpendSheet(refusal, community); null: shut. */
    sheet: GiftSpendSheet | null;
    colors: AppColors;
    onPost: () => void;
    onClose: () => void;
}) {
    return (
        <GiftSheetFrame visible={!!sheet} onClose={onClose} colors={colors} testID="gift-spend-sheet">
            {sheet?.title ? (
                <View style={giftStyles.who}>
                    <GiftFace giver={sheet.giver} size={40} colors={colors} />
                    <Text style={[giftStyles.title, giftStyles.whoTitle, { color: colors.text.heading }]} accessibilityRole="header" testID="gift-spend-title">{sheet.title}</Text>
                </View>
            ) : null}
            <Text
                style={sheet?.title ? [giftStyles.line, { color: colors.text.body }] : [giftStyles.title, { color: colors.text.heading }]}
                accessibilityRole={sheet?.title ? undefined : 'header'}
                testID="gift-spend-line"
            >
                {sheet?.line ?? ''}
            </Text>
            <GiftButton primary text={sheet?.post ?? ''} onPress={onPost} colors={colors} testID="gift-spend-post" />
            <GiftButton text={sheet?.notNow ?? ''} onPress={onClose} colors={colors} testID="gift-spend-not-now" />
        </GiftSheetFrame>
    );
}

/** The thank-you (§2.8, frame 5): "Thank you, Sam", its two lines on the green, See my Offer and Done. Words only. */
export function GiftThanksSheetView({ card, colors, onSee, onDone }: {
    /** core giftCard({ opened }) when it is the thank-you; null: shut. */
    card: GiftCardThanks | null;
    colors: AppColors;
    /** Absent: no Offer to open (Home's thank-you after another device's Post): Done alone. */
    onSee?: () => void;
    onDone: () => void;
}) {
    return (
        <GiftSheetFrame visible={!!card} onClose={onDone} colors={colors} testID="gift-thanks-sheet">
            <Text style={[giftStyles.title, { color: colors.text.heading }]} accessibilityRole="header" testID="gift-thanks-title">{card?.title ?? ''}</Text>
            <View style={[giftStyles.thanks, { backgroundColor: colors.card.green.tint }]}>
                <Text style={[giftStyles.thanksText, { color: colors.card.green.ink }]} testID="gift-thanks-lines">{(card?.lines ?? []).join(' ')}</Text>
            </View>
            {onSee ? <GiftButton primary text={card?.seeOffer ?? ''} onPress={onSee} colors={colors} testID="gift-thanks-see" /> : null}
            <GiftButton primary={!onSee} text={card?.done ?? ''} onPress={onDone} colors={colors} testID="gift-thanks-done" />
        </GiftSheetFrame>
    );
}

/**
 * Sent when a thank-you closes anywhere but Home (the composer's, right after the Post): Home stamps its own `dismissed` key
 * with the moment, so the same thank-you is not shown again there (core gift-card.ts GIFT_THANKED_KEY).
 */
export const GIFT_THANKED_EVENT = 'beanpool:gift-thanked';

/**
 * A chat with whoever gave the credit ("Not sure? Ask Marty ›"), through the door the welcome's "Say hello" uses.
 * `beforePush`: run once the chat is made, just before it opens, as Bills' own Message does (components/Bills.tsx BillsTab):
 * a screen drawn inside a Modal (Your deals) closes it there, so the chat opens on top and not behind it. No chat, no close.
 */
export async function chatWithGiver(me: string | null | undefined, key: string, beforePush?: () => void,
    go: (href: `/chat/${string}`) => void = openPage): Promise<void> {
    if (!me || !key || me === key) return;
    const conv = await createConversationApi('dm', [me, key], me);
    beforePush?.();
    go(`/chat/${conv.id}`);
}

/**
 * The ideas sheet, as a door any screen can open (§2.6): the rows are core's giftIdeasSheet, made as it opens with the
 * community's price guide (read then) and the member's stars. `back`: opened in the middle of something (the spending
 * sheet on a listing), so after Post the composer goes back there instead of on to Your deals. `pick` and `other`: a screen
 * that is itself the composer (the Need door) fills its own form instead of opening another. `ask`: a screen drawn inside a
 * Modal (Bills in Your deals) opens the chat with the giver itself, closing that Modal first (chatWithGiver's `beforePush`).
 */
export function useGiftIdeas({ gift, beans, stars, colors, me, back, pick, other, ask }: {
    /** The gift from any answer that carries it (Home's me.gift, a refusal's gift): for "Not sure? Ask {name} ›". */
    gift: unknown;
    beans: boolean;
    stars?: readonly unknown[] | null;
    colors: AppColors;
    /** The member's key, for the chat with the giver. */
    me: string | null | undefined;
    back?: boolean;
    pick?: (row: StarterRow) => void;
    other?: () => void;
    ask?: (key: string) => void;
}): { open: () => void; sheet: React.ReactNode } {
    const [open, setOpen] = useState(false);
    const [guide, setGuide] = useState<PricingGuideItem[] | null>(null);
    const busy = useRef(false);
    useEffect(() => {
        if (!open) return;
        let live = true;
        void anchorUrl().then((url) => readPricingGuide(url)).then((g) => { if (live && g) setGuide(g); }).catch(() => undefined);
        return () => { live = false; };
    }, [open]);
    const sheet = useMemo(() => (open ? giftIdeasSheet({ stars, beans, guide, gift }) : null), [open, stars, beans, guide, gift]);
    const onPick = useCallback((row: StarterRow) => {
        if (pick) { setOpen(false); pick(row); return; }
        if (busy.current) return;
        busy.current = true;
        void import('../tools/doors').then((doors) => doors.openStarterOffer(row.opening, { back }))
            .then((opened) => { if (opened) setOpen(false); }, () => { /* the composer did not open: the sheet stays, nothing was posted */ })
            .finally(() => { busy.current = false; });
    }, [back, pick]);
    const onOther = useCallback(() => {
        setOpen(false);
        if (other) { other(); return; }
        if (back) router.push({ pathname: '/new-listing', params: { newPost: 'offer', after: 'back' } });
        else router.push({ pathname: '/new-listing', params: { newPost: 'offer' } });
    }, [back, other]);
    const onAsk = useCallback((key: string) => {
        setOpen(false);
        if (ask) { ask(key); return; }
        void chatWithGiver(me, key).catch(() => undefined);
    }, [me, ask]);
    return {
        open: useCallback(() => setOpen(true), []),
        sheet: <StarterOffersSheet visible={open} sheet={sheet} colors={colors} onPick={onPick} onOther={onOther} onAsk={onAsk} onClose={() => setOpen(false)} />,
    };
}

/** Exported for the layout checks at 320 dp (utils/__tests__/gift-card-320-render.test.ts). */
export const giftStyles = StyleSheet.create({
    faceBox: { flexShrink: 0 },
    bean: { alignItems: 'center', justifyContent: 'center' },
    scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    sheet: { width: '100%' },
    sheetBody: { paddingHorizontal: 16, paddingTop: 16, gap: 10 },
    who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { fontSize: 17, lineHeight: 22, fontWeight: '800' },
    whoTitle: { flex: 1, minWidth: 0 },
    line: { fontSize: 14, lineHeight: 20 },
    thanks: { borderRadius: 12, padding: 12 },
    thanksText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
    button: {
        minHeight: HOME_TARGET_DP, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10,
        alignItems: 'center', justifyContent: 'center',
    },
    buttonText: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
});
