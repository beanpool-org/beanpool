/**
 * "Pay now" on an Offer priced for each one (scratch/fable-design/DESIGN-stall-consignment-fable.md §5.2 row a, §6 slice 6): a
 * member with the goods in hand takes the Offer up and pays its seller at once (the node's door, POST
 * /api/marketplace/posts/pay-now, holds and releases in one request). Drawn beside the member's own take-up, which stays as
 * it is; a tap opens the same count picker (components/PerItemTakeUp) with one sentence under it in place of "into trust …
 * when you release them": it pays the seller straight away, so use it only with the goods in hand. The web's
 * components/PayNow.tsx is the same, and every rule, figure and sentence is @beanpool/core pay-now.ts.
 *
 * Confirm sends exactly the total the sheet showed (`expect_c`) with a retry id. The sale is kept in the app's book of
 * unanswered sales (core takeUpUnansweredBook, keyed by the member's own key) from the moment it goes until the node
 * answers: an answer that never came says the member may have paid already, and Confirm sends that same sale again, which
 * the node answers with the first sale, so it is never paid twice. For a day at most from the first sending (core
 * MONEY_RESEND_HOURS, inside the days the node remembers the id); after that it is never sent again and one line says it may
 * have gone through. The node's own refusal stays in the sheet in plain words. Colours are the existing roles, so dark mode
 * comes with them. Drawn in place inside the page's ScrollView (never a Modal of its own, so no keyboard provider here).
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
    ITEM_BOX_START, PAY_NOW_WORDS, itemTakeUpBox, payNowAgedLine, payNowAnswerOf, payNowLostLine, payNowRefusalText, payNowSentence,
    takeUpConfirm, takeUpListingMoved, takeUpOutcomeOf, takeUpSettle, takeUpUnansweredBook, t,
    type ItemBoxState, type TakeUpAnswer, type TakeUpBody, type TakeUpRequest, type TakeUpUnansweredBook,
} from '@beanpool/core';
import { useTheme } from '../app/ThemeContext';
import { PerItemTakeUp } from './PerItemTakeUp';
import { signedRequestWords } from './signed-request-lines';

/** Every Pay now sent whose answer hasn't come back, for as long as the app runs: a closed sheet or a page left keeps them. */
const UNANSWERED = takeUpUnansweredBook();

export interface PayNowProps {
    /** The listing as the page holds it (core perItemOf reads the phone's row). */
    listing: unknown;
    postId: string;
    /** The member's own key: who pays, and the book's key for their sales. */
    me: string;
    sellerName: string;
    disabled?: boolean;
    /** The member's own take-up's checks before its box opens (a name and a photo; a member able to trade): false keeps it shut. */
    beforeOpen?: () => Promise<boolean>;
    /** utils/db.ts payNowMarketplacePost: the node's answer, or a thrown refusal (its `code`, `unitsLeft`, `message`). */
    send: (body: TakeUpBody) => Promise<unknown>;
    /** The listing moved on (a count, a price, gone, a deal already open) or an answer was lost: read it again. */
    onListingMoved?: () => void;
    /** The node answered (released, or held with where to find it). */
    onDone: (answer: TakeUpAnswer) => void;
    /** The book of unanswered sales; the app's own unless a test hands one in. */
    unanswered?: TakeUpUnansweredBook;
    /**
     * A refusal the page answers with its own sheet (credit someone gave them waiting for a first Offer, GIFT_WAITING:
     * DESIGN-credit-unlock-offer-fable.md §2.7): true closes this box and leaves the words to that sheet.
     */
    onRefused?: (e: unknown) => boolean;
}

export function PayNow({ listing, postId, me, sellerName, disabled = false, beforeOpen, send, onListingMoved, onDone, unanswered = UNANSWERED, onRefused }: PayNowProps) {
    const { colors } = useTheme();
    const [open, setOpen] = React.useState(false);
    const [state, setState] = React.useState<ItemBoxState>(ITEM_BOX_START);
    const [refusal, setRefusal] = React.useState<string | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [request, setRequest] = React.useState<TakeUpRequest | null>(null);
    // The book is the app's, not this screen's: drawn again when a Confirm finds it changed since the last draw.
    const [, redraw] = React.useReducer((n: number) => n + 1, 0);
    const s = React.useMemo(() => StyleSheet.create({
        button: { marginTop: 10, minHeight: 48, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.card, alignItems: 'center', justifyContent: 'center' },
        buttonText: { color: colors.text.heading, fontSize: 15, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
        off: { opacity: 0.6 },
        sheet: { marginTop: 10, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.app },
        title: { color: colors.text.heading, fontSize: 15, fontWeight: '800', textAlign: 'center', marginBottom: 8 },
        sentence: { color: colors.text.body, fontSize: 14, lineHeight: 20, marginBottom: 12 },
        refusal: { color: colors.feedback.danger.fg, fontSize: 13, lineHeight: 19, fontWeight: '600', marginBottom: 12 },
        // Money and caution are amber (feedback.warning): an answer that never came is not a refusal.
        lost: { color: colors.feedback.warning.fg, fontSize: 13, lineHeight: 19, fontWeight: '600', marginBottom: 12 },
        row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
        // Each takes what its words need and they share what is left; too long for one row, Confirm takes its own, so no word is
        // broken ("Processing." / ".." at 320 dp × 1.3, walk of 1.4.11).
        cancel: { flexGrow: 1, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: colors.border.default, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
        cancelText: { color: colors.text.secondary, fontSize: 15, fontWeight: '700', textAlign: 'center' },
        confirm: { flexGrow: 1, minHeight: 48, borderRadius: 10, backgroundColor: colors.feedback.success.solid, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
        confirmText: { color: colors.text.inverse, fontSize: 15, fontWeight: '800', textAlign: 'center' },
    }), [colors]);

    const close = () => { setOpen(false); setState(ITEM_BOX_START); setRefusal(null); setRequest(null); };
    if (!open) {
        return (
            <Pressable accessibilityRole="button" testID="pay-now" disabled={disabled || busy} style={[s.button, disabled && s.off]}
                onPress={async () => {
                    if (beforeOpen && !(await beforeOpen())) return;
                    setState(ITEM_BOX_START); setRefusal(null); setRequest(null); setOpen(true);
                }}>
                <Text style={s.buttonText}>{t(PAY_NOW_WORDS.button)}</Text>
            </Pressable>
        );
    }

    // A Pay now sent here whose answer hasn't come back: Confirm sends it again exactly, and the count picker waits.
    const kept = unanswered.get(me, postId);
    // One past its day is never sent again and never in the way: the picker shows the listing, and a line says it may have gone.
    const aged = kept ? null : unanswered.aged(me, postId);
    const box = kept ? null : itemTakeUpBox(listing, state, sellerName);
    // The one sentence says where the Beans go; the member's own "into trust … when you release them" does not apply.
    const shown = box ? { ...box, trust: null } : null;
    const fresh = payNowSentence(box?.send, sellerName);
    const sentence = kept ? kept.sentence : fresh;
    const canSend = !busy && !disabled && (!!kept || (!!box?.send && !!fresh));
    const confirm = async () => {
        if (busy) return;
        const go = takeUpConfirm({ book: unanswered, request, enterprise: me, postId, send: box?.send, sentence: fresh });
        if (!go) { redraw(); return; }
        setRequest(go.request);
        setBusy(true);
        setRefusal(null);
        // Kept from the moment it goes: a page left and opened again before the answer finds it, and sends it again, not a new one.
        unanswered.keep(go.sale);
        let answer: TakeUpAnswer;
        try {
            answer = payNowAnswerOf(await send(go.sale.body));
        } catch (e: any) {
            const outcome = takeUpOutcomeOf(e);
            takeUpSettle(unanswered, go, outcome);
            if (outcome === 'refused' && onRefused?.(e)) { close(); return; }
            // A lost answer is never shown as a refusal: the kept sale's line says it may have gone through (drawn below).
            // A refusal with a code has core's line; anything else is the node's words, or the phone's own (db.ts) in the language.
            const text = payNowRefusalText(e);
            setRefusal(outcome === 'lost' ? null : typeof e?.code === 'string' ? text : signedRequestWords(text));
            if (outcome === 'lost' || (outcome === 'refused' && (takeUpListingMoved(e) || e?.code === 'deal_open'))) onListingMoved?.();
            return;
        } finally {
            setBusy(false);
        }
        // The node answered: forgotten here, outside the catch, so nothing the page does next can put it back as unanswered.
        takeUpSettle(unanswered, go, 'answered');
        close();
        onDone(answer);
    };
    return (
        <View style={s.sheet} testID="pay-now-sheet">
            <Text style={s.title}>{box?.title ?? t(PAY_NOW_WORDS.button)}</Text>
            {!!aged && !busy && (
                <Text style={s.lost} testID="pay-now-aged" accessibilityLiveRegion="polite">{payNowAgedLine(sellerName)}</Text>
            )}
            {shown && (
                <PerItemTakeUp listing={listing} box={shown} state={state} disabled={busy}
                    onState={(next) => { setState(next); setRefusal(null); }} />
            )}
            {!!sentence && <Text style={s.sentence} testID="pay-now-sentence">{sentence}</Text>}
            {!!kept && !busy && (
                <Text style={s.lost} testID="pay-now-lost" accessibilityLiveRegion="polite">{payNowLostLine(sellerName)}</Text>
            )}
            {!!refusal && <Text style={s.refusal} testID="pay-now-refusal" accessibilityLiveRegion="polite">{refusal}</Text>}
            <View style={s.row}>
                <Pressable accessibilityRole="button" testID="pay-now-cancel" style={s.cancel} onPress={close} disabled={busy}>
                    <Text style={s.cancelText}>{t('Cancel')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" testID="pay-now-confirm" style={[s.confirm, !canSend && s.off]} disabled={!canSend} onPress={confirm}>
                    <Text style={s.confirmText}>{busy ? t('Processing...') : t('Confirm')}</Text>
                </Pressable>
            </View>
        </View>
    );
}
