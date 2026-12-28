/**
 * "Delete my account" in Settings (DESIGN-account-safety-words-2612-fable.md §2.5, slice AS3): one screen, its words from
 * core (@beanpool/core delete-account.ts), the same as the web's (apps/pwa/src/components/DeleteAccountPanel.tsx).
 *
 * Read what goes and what stays, type the name, tap Delete my account; then the phone asks its lock (`onDelete`, Settings'
 * handleDeleteAccount) and there is no further pop-up. The button waits for the other communities' answers, so what the
 * member reads is what happens. Beside core's words are the phone's own two: BeanPool's key vault's line, and the notice for
 * a phone that holds no 12 words.
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { deleteAccountScreen, SIGN_OUT_WORDS, t, typedToDelete } from '@beanpool/core';
import type { AppColors } from '../../constants/colors';
import type { DeletePlan } from '../../utils/delete-here';
import { NO_WORDS_CHECK_FIRST } from '../../utils/no-words-copy';
import { NoWordsNotice } from '../NoWordsNotice';
import { SheetButton } from './SignOutSheet';
import { deletePlanFailedWords, settingsLineWords, vaultCopyGoesWords } from './settings-lines';

export function DeleteAccountPage({ colors, community, names, beans, wordsHere, withVault, plan, planError, typed, busy, onType, onAskAgain, onShowWords, onWaysBack, onSignOut, onHoliday, onDelete, onBack, onRoomBelowName }: {
    colors: AppColors;
    /** The community's name, until the plan names it. */
    community: string | null;
    /** The member's names: the one this community shows first, then the phone's own. */
    names: ReadonlyArray<string | null | undefined>;
    beans: boolean;
    wordsHere: boolean;
    /** This build has BeanPool's key vault: its copies go first, at the last community. */
    withVault: boolean;
    /** What the delete does on this phone; null while the other communities are asked. */
    plan: DeletePlan | null;
    planError: string | null;
    typed: string;
    busy: boolean;
    onType: (typed: string) => void;
    onAskAgain: () => void;
    onShowWords: () => void;
    onWaysBack: () => void;
    onSignOut: () => void;
    onHoliday: () => void;
    onDelete: () => void;
    onBack: () => void;
    /** The height from the name's box to the delete button's foot, so the form can keep the button above the keyboard. */
    onRoomBelowName?: (height: number) => void;
}): React.JSX.Element {
    const s = deleteAccountScreen({
        on: 'phone',
        community: plan?.hereName ?? community,
        name: names.find((name) => !!name?.trim()),
        beans,
        wordsHere,
        others: !plan ? null : plan.kind === 'last' ? [] : plan.keeps.map((c) => ({ name: c.name, reached: c.membership === 'member' })),
        next: plan?.kind === 'this-one' ? plan.next.name : undefined,
    });
    const danger = colors.feedback.danger;
    const info = colors.feedback.info;
    return (
        <View style={styles.stack}>
            <Text accessibilityRole="header" style={[styles.title, { color: danger.fg }]}>{s.title}</Text>
            <View style={[styles.box, { backgroundColor: danger.bg, borderColor: danger.border }]}>
                {s.points.map((point) => (
                    <View key={point} style={styles.point}>
                        <Text style={[styles.line, { color: danger.fg }]} importantForAccessibility="no" accessibilityElementsHidden>•</Text>
                        <Text style={[styles.line, styles.fill, { color: danger.fg }]}>{point}</Text>
                    </View>
                ))}
            </View>

            {planError ? (
                <>
                    <Text style={[styles.line, { color: danger.fg }]} accessibilityLiveRegion="polite">{deletePlanFailedWords(planError)}</Text>
                    <SheetButton button={{ label: t('Try Again'), look: 'plain' }} colors={colors} onPress={onAskAgain} />
                </>
            ) : s.checking ? (
                <View style={styles.checking} accessibilityLiveRegion="polite">
                    <ActivityIndicator size="small" color={colors.text.secondary} />
                    <Text style={[styles.line, styles.fill, { color: colors.text.body }]}>{s.checking}</Text>
                </View>
            ) : (
                <View style={[styles.box, { backgroundColor: info.bg, borderColor: info.border }]} accessibilityLiveRegion="polite">
                    {s.stays.map((line) => <Text key={line} style={[styles.line, { color: colors.text.body }]}>{line}</Text>)}
                    {plan?.kind === 'last' && withVault && (
                        <Text style={[styles.line, { color: colors.text.body }]}>{vaultCopyGoesWords(!!plan.vaultSignIn)}</Text>
                    )}
                    {s.keepWords && (
                        <>
                            <Text style={[styles.line, styles.bold, { color: colors.text.body }]}>{s.keepWords}</Text>
                            <SheetButton button={{ label: t(SIGN_OUT_WORDS.showWords), look: 'plain' }} colors={colors} disabled={busy} onPress={onShowWords} />
                        </>
                    )}
                </View>
            )}
            {plan?.kind === 'last' && !wordsHere && (
                <NoWordsNotice kind="before-wipe" colors={colors} action={{ label: settingsLineWords(NO_WORDS_CHECK_FIRST), onPress: onWaysBack }} />
            )}

            <View>
                {[{ ...s.signOut, go: onSignOut }, { ...s.holiday, go: onHoliday }].map(({ line, link, go }) => (
                    <Pressable key={link} style={styles.wayOut} onPress={go} disabled={busy} accessibilityRole="button" accessibilityLabel={[line, link].join(' ')} accessibilityState={{ disabled: busy }}>
                        <Text style={[styles.line, { color: colors.text.body }]}>{line}</Text>
                        <Text style={[styles.line, styles.link, { color: colors.text.heading }]}>{link} <Text importantForAccessibility="no">›</Text></Text>
                    </Pressable>
                ))}
            </View>

            <Text style={[styles.line, styles.bold, { color: colors.text.heading }]}>{s.typeLabel}</Text>
            <TextInput
                style={[styles.input, { color: colors.text.heading, backgroundColor: colors.surface.card, borderColor: danger.border }]}
                value={typed}
                onChangeText={onType}
                editable={!busy}
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel={s.orWord ? `${s.typeLabel}. ${s.orWord}` : s.typeLabel}
            />
            <View style={styles.stack} onLayout={(e) => onRoomBelowName?.(e.nativeEvent.layout.height + STACK_GAP)}>
                {s.orWord && <Text style={[styles.line, { color: colors.text.secondary }]}>{s.orWord}</Text>}
                <SheetButton button={{ label: busy ? s.working : s.button, look: 'danger' }} colors={colors} disabled={busy || !plan || !typedToDelete(typed, names)} onPress={onDelete} />
            </View>
            <SheetButton button={{ label: t('Back to Settings'), look: 'quiet' }} colors={colors} onPress={onBack} />
        </View>
    );
}

const STACK_GAP = 12;

const styles = StyleSheet.create({
    stack: { gap: STACK_GAP },
    title: { fontSize: 18, fontWeight: 'bold' },
    box: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
    point: { flexDirection: 'row', gap: 8 },
    fill: { flex: 1 },
    line: { fontSize: 14, lineHeight: 20 },
    bold: { fontWeight: '700' },
    checking: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
    wayOut: { minHeight: 48, justifyContent: 'center', paddingVertical: 6 },
    link: { fontWeight: '700', textDecorationLine: 'underline' },
    input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
