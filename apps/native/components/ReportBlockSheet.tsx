/**
 * Reporting and blocking a member, from every door on the phone that offers them: a member's profile (its ⋯ menu), a
 * listing, an event and an enterprise's page (DESIGN-web-phone-parity-2612-fable.md §2.3, slice R1). The words and the rule
 * for what goes are core's (member-report.ts), the same on the web; what is sent and kept is utils/member-report.ts.
 *
 * One Modal from the menu to "Sam is blocked": iOS refuses a Modal asked for while another is closing, so the menu, the
 * sheet it opens and what is said at the end are views of this one, never one Modal after another nor an alert over it.
 *
 * Cancel and the main button stay at the foot while the rest scrolls, so both can be reached at 320 dp with 1.3× text and
 * the keyboard up (useModalKeyboardLift; never a KeyboardProvider in a Modal).
 */
import React, { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { blockSheet, memberMenu, planReportOrBlock, reportSheet, t } from '@beanpool/core';
import { useTheme, useStyles } from '../app/ThemeContext';
import { memberSeesReports } from '../utils/members-lookup';
import { NotBlockedError, reportNotGoneWords, sendReportOrBlock } from '../utils/member-report';
import { signedRequestWords } from './signed-request-lines';
import { ReportReasonFields } from './ReportReasonBox';
import { ScrollFieldContext } from './ScrollFieldContext';
import { useModalKeyboardLift } from './useModalKeyboardLift';
import { useScrollFieldIntoView } from './useScrollFieldIntoView';

/** What a door opens: the profile's menu, or a sheet straight away. */
export type ReportBlockView = 'menu' | 'report' | 'block';

interface Props {
    /** Null while closed. */
    open: ReportBlockView | null;
    /** The person's key (or an enterprise's), and their name as the screen has it: none, and each sentence is one without it. */
    target: string;
    name: string | null | undefined;
    /** The account on this phone. */
    me: string;
    /** They are on the member's block list: the menu offers Unblock in Block's place, and the Report sheet no block. */
    blocked?: boolean;
    onUnblock?: () => void;
    onClose: () => void;
    /** The sheet was closed after a block: the screen leaves the person's page. In place of `onClose`. */
    onBlocked: () => void;
}

export function ReportBlockSheet(props: Props) {
    const { open } = props;
    /** Android's back, as the view shown has it. */
    const back = useRef<() => void>(() => {});
    return (
        <Modal visible={open !== null} animationType="slide" transparent onRequestClose={() => back.current()}>
            {open !== null && <SheetBody {...props} open={open} back={back} />}
        </Modal>
    );
}

function SheetBody({ open, target, name, me, blocked = false, onUnblock, onClose, onBlocked, back }: Omit<Props, 'open'> & {
    open: ReportBlockView;
    back: MutableRefObject<() => void>;
}) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const lift = useModalKeyboardLift(insets.top + 8, 0.92);
    const fieldScroll = useScrollFieldIntoView();
    const styles = useStyles(sheetStyles);

    const [view, setView] = useState<ReportBlockView | 'done'>(open);
    /** The tick on the sheet shown: "Also report" on Block, "Also block" on Report. Off until the member taps it. */
    const [also, setAlso] = useState(false);
    const [reason, setReason] = useState('');
    const [words, setWords] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [said, setSaid] = useState('');
    // Whether they could read a report of themself: asked as the sheet opens. Until it is known, the sheet says "if they do".
    const [inQueue, setInQueue] = useState<boolean | null>(null);
    useEffect(() => {
        let live = true;
        memberSeesReports(target).then((seen) => { if (live) setInQueue(seen); }).catch(() => {});
        return () => { live = false; };
    }, [target]);

    const report = view === 'report' || (view === 'block' && also);
    const block = view === 'block' || (view === 'report' && also);
    const plan = planReportOrBlock({ report, block, reason, words });
    const ready = plan.sends.length > 0 && !sending;
    /** They are blocked by this sheet: closing it leaves their page. */
    const [blockedNow, setBlockedNow] = useState(false);
    const close = blockedNow ? onBlocked : onClose;
    // Not while it sends: what became of the report and the block is always said.
    back.current = sending ? () => {} : close;

    const send = async () => {
        if (!ready) return;
        Keyboard.dismiss();
        setSending(true);
        setError(null);
        try {
            const went = await sendReportOrBlock(me, target, plan.sends, name);
            setSaid([
                ...(block ? [blockSheet({ name, alsoReport: report }).done] : []),
                ...(went === 'sent' ? [reportSheet({ name }).done] : []),
                ...reportNotGoneWords(went, plan.sends),
            ].join(' '));
            setBlockedNow(block);
            setView('done');
        } catch (e) {
            const message = (e as { message?: unknown } | null)?.message;
            setError(e instanceof NotBlockedError
                ? (e.reported ? t('Reported, but not blocked. Please try again.') : t('That did not go through. Please try again.'))
                : typeof message === 'string' && message ? signedRequestWords(message) : t('Your report could not be sent.'));
        } finally {
            setSending(false);
        }
    };

    if (view === 'menu') {
        const menu = memberMenu({ name });
        const rows: Array<{ id: string; icon: 'flag-outline' | 'cancel' | 'account-check-outline'; label: string; onPress: () => void }> = [
            { id: 'report', icon: 'flag-outline', label: menu.report, onPress: () => setView('report') },
            blocked
                ? { id: 'unblock', icon: 'account-check-outline', label: menu.unblock, onPress: () => { onClose(); onUnblock?.(); } }
                : { id: 'block', icon: 'cancel', label: menu.block, onPress: () => setView('block') },
        ];
        return (
            <View style={styles.backdrop}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close menu')} />
                <View style={[styles.sheet, { paddingTop: 8, paddingBottom: Math.max(insets.bottom, 12) }]} testID="member-more-menu">
                    {rows.map((r) => (
                        <Pressable key={r.id} testID={`member-more-${r.id}`} style={styles.menuRow} onPress={r.onPress} accessibilityRole="button">
                            <MaterialCommunityIcons name={r.icon} size={22} color={r.id === 'unblock' ? colors.text.body : colors.feedback.danger.fg} />
                            <Text style={[styles.menuLabel, r.id !== 'unblock' && { color: colors.feedback.danger.fg }]} numberOfLines={2}>{r.label}</Text>
                        </Pressable>
                    ))}
                </View>
            </View>
        );
    }

    if (view === 'done') {
        return (
            <View style={styles.backdrop}>
                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12), maxHeight: lift.maxHeight }]} testID="member-sheet-done">
                    <ScrollView style={styles.scroll} contentContainerStyle={[styles.body, { paddingTop: 20 }]}>
                        <Text style={styles.text} accessibilityRole="alert" accessibilityLiveRegion="polite">{said}</Text>
                    </ScrollView>
                    <View style={styles.foot}>
                        <Pressable accessibilityRole="button" onPress={close} style={[styles.btn, styles.quiet]} testID="member-sheet-ok">
                            <Text style={styles.quietText}>{t('OK')}</Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        );
    }

    const onBlock = view === 'block' ? blockSheet({ name, alsoReport: also, inQueue }) : null;
    const onReport = view === 'report' ? reportSheet({ name, inQueue }) : null;
    const sheet = (onBlock ?? onReport)!;
    const tick = onBlock ? onBlock.alsoReport : onReport!.alsoBlock;
    // The Report sheet's "Also block" is not for someone blocked already.
    const tickRow = (onBlock || !blocked) && (
        <Pressable
            testID="member-sheet-also" style={styles.tickRow} disabled={sending} onPress={() => setAlso((on) => !on)}
            accessibilityRole="checkbox" accessibilityLabel={tick} accessibilityState={{ checked: also, disabled: sending }}
        >
            <MaterialCommunityIcons name={also ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={also ? colors.brand.fill : colors.text.muted} />
            <Text style={styles.tickText}>{tick}</Text>
        </Pressable>
    );
    const fields = report && (
        <View>
            <Text style={styles.why}>{sheet.why}</Text>
            <ReportReasonFields placeholder={sheet.fewWords} reason={reason} words={words} onReason={setReason} onWords={setWords} />
        </View>
    );

    return (
        <View style={[styles.backdrop, { paddingTop: insets.top + 8 }]}>
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12), maxHeight: lift.maxHeight, marginBottom: lift.lift }]} testID={`member-sheet-${view}`}>
                <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{sheet.title}</Text>
                <ScrollView {...fieldScroll.scrollProps} style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                    <ScrollFieldContext.Provider value={fieldScroll}>
                        {onBlock ? (
                            <>
                                <Text style={styles.text}>{onBlock.body}</Text>
                                {!!onBlock.countLine && <Text style={styles.text}>{onBlock.countLine}</Text>}
                                {tickRow}
                                {!!onBlock.reportNote && <Text style={styles.text} testID="member-sheet-note">{onBlock.reportNote}</Text>}
                                {fields}
                            </>
                        ) : (
                            <>
                                <Text style={styles.text} testID="member-sheet-note">{onReport!.note}</Text>
                                {fields}
                                {tickRow}
                            </>
                        )}
                    </ScrollFieldContext.Provider>
                </ScrollView>
                {!!error && <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="member-sheet-error">{error}</Text>}
                <View style={styles.foot}>
                    <Pressable accessibilityRole="button" onPress={onClose} disabled={sending} style={[styles.btn, styles.quiet]} testID="member-sheet-cancel">
                        <Text style={styles.quietText}>{sheet.cancel}</Text>
                    </Pressable>
                    <Pressable
                        accessibilityRole="button" accessibilityLabel={sheet.submit} accessibilityState={{ disabled: !ready, busy: sending }}
                        disabled={!ready} onPress={send} testID="member-sheet-submit"
                        style={[styles.btn, { backgroundColor: ready || sending ? colors.feedback.danger.solid : colors.border.default }]}
                    >
                        {sending
                            ? <ActivityIndicator size="small" color={colors.text.onDanger} />
                            : <Text style={[styles.quietText, { color: ready ? colors.text.onDanger : colors.text.secondary }]}>{sheet.submit}</Text>}
                    </Pressable>
                </View>
            </View>
        </View>
    );
}

const sheetStyles = ({ colors }: ReturnType<typeof useTheme>) => StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: colors.overlay.scrim, justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.surface.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, flexShrink: 1 },
    menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 20, paddingVertical: 8 },
    menuLabel: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text.body },
    title: { fontSize: 18, fontWeight: '800', color: colors.text.heading, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4 },
    scroll: { flexShrink: 1 },
    body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
    text: { fontSize: 14, lineHeight: 20, color: colors.text.body, marginBottom: 8 },
    why: { fontSize: 14, fontWeight: '700', color: colors.text.body, marginTop: 4, marginBottom: 8 },
    tickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 6 },
    tickText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text.body },
    error: { fontSize: 13, fontWeight: '700', lineHeight: 19, color: colors.feedback.danger.fg, paddingHorizontal: 16, paddingTop: 8 },
    foot: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border.default },
    btn: { flexGrow: 1, minHeight: 48, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
    quiet: { borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.card },
    quietText: { fontSize: 15, fontWeight: '700', textAlign: 'center', color: colors.text.body },
});
