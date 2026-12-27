/**
 * "Sign out of this phone" in Settings (DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2): the sheet core picks for
 * what is known now (@beanpool/core sign-out-sheet.ts), its words, and its buttons one under another. The web's twin is
 * apps/pwa/src/components/SignOutSheet.tsx.
 *
 * The facts are read as the sheet opens and again whenever the member comes back to it from the 12 words or a sign-in
 * (utils/sign-out-facts.ts). "I still have my 12 words" counts at once here, and is kept on the account.
 *
 * Settings does the leaving (`onSignOut`, behind the phone's lock). When the names list's copy isn't confirmed on the
 * community's server (admins only), it answers with those words, and they stay in the sheet with their choices.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { signOutQuestion, signOutSheet, t, type SignOutAction, type SignOutButton, type SignOutFacts } from '@beanpool/core';
import type { AppColors } from '../../constants/colors';
import type { BeanPoolIdentity } from '../../utils/identity';
import { NAMES_COPY, type namesSignOutWords } from '../../utils/names-list';
import { readSignOutFacts } from '../../utils/sign-out-facts';
import { settingsLineWords } from './settings-lines';

export type NamesNote = NonNullable<ReturnType<typeof namesSignOutWords>>;

export function SignOutSheet({ identity, colors, question, busy, onQuestion, onShowWords, onStillHave, onAddSignIn, onSignOut, onSavePdf, onClose }: {
    identity: BeanPoolIdentity;
    colors: AppColors;
    /** The question behind the quiet link is up (Settings keeps it, so Android's Back can take it down). */
    question: boolean;
    busy: boolean;
    onQuestion: (up: boolean) => void;
    onShowWords: () => void;
    onStillHave: () => void;
    onAddSignIn: () => void;
    /** Signs out, the phone's lock first; answers with the names list's words when its copy isn't confirmed. `anyway`: go on without it. */
    onSignOut: (anyway: boolean) => Promise<NamesNote | null>;
    onSavePdf: () => void;
    onClose: () => void;
}): React.JSX.Element {
    const [facts, setFacts] = useState<SignOutFacts | null>(null);
    const [note, setNote] = useState<NamesNote | null>(null);
    const turn = useRef(0);
    useEffect(() => {
        const mine = ++turn.current;
        setFacts(null);
        void readSignOutFacts(identity).then((found) => { if (mine === turn.current) setFacts(found); });
        return () => { turn.current += 1; };
    }, [identity]);
    // The names list's words go with the step they were said on: the next Sign out asks again.
    useEffect(() => setNote(null), [question]);

    if (!facts) {
        return (
            <View style={styles.stack}>
                <View style={styles.checking} accessibilityLiveRegion="polite">
                    <ActivityIndicator size="small" color={colors.text.secondary} />
                    <Text style={[styles.line, { color: colors.text.body }]}>{t('Checking…')}</Text>
                </View>
                <SheetButton button={{ action: 'cancel', label: t('Cancel'), look: 'plain' }} colors={colors} onPress={onClose} />
            </View>
        );
    }

    const sheet = question ? signOutQuestion() : signOutSheet(facts);
    const careful = question || signOutSheet(facts).kind !== 'ready';
    const signOut = (anyway: boolean) => { void onSignOut(anyway).then(setNote); };
    const act: Record<SignOutAction, () => void> = {
        'sign-out': () => signOut(false),
        'show-words': onShowWords,
        'still-have': () => { setFacts({ ...facts, saidKept: true }); onStillHave(); },
        'add-sign-in': onAddSignIn,
        'leave-anyway': () => onQuestion(true),
        'go-back': () => onQuestion(false),
        cancel: onClose,
    };
    return (
        <View style={styles.stack}>
            <View style={styles.stack} accessibilityLiveRegion="polite">
                <Text accessibilityRole="header" style={[styles.title, { color: colors.text.heading }]}>{sheet.title}</Text>
                <View style={!careful ? styles.lines : [styles.box, { backgroundColor: colors.feedback.warning.bg, borderColor: colors.feedback.warning.border }]}>
                    {sheet.lines.map((line) => (
                        <Text key={line} style={[styles.line, { color: careful ? colors.feedback.warning.fg : colors.text.body }]}>{line}</Text>
                    ))}
                </View>
            </View>
            {note ? (
                <>
                    <View style={[styles.box, { backgroundColor: colors.feedback.info.bg, borderColor: colors.feedback.info.border }]} accessibilityLiveRegion="polite">
                        <Text style={[styles.line, styles.bold, { color: colors.text.body }]}>{settingsLineWords(NAMES_COPY.title)}</Text>
                        <Text style={[styles.line, { color: colors.text.body }]}>{settingsLineWords(note.text)}</Text>
                    </View>
                    <SheetButton button={{ action: 'sign-out', label: settingsLineWords(NAMES_COPY.tryAgain), look: 'main' }} colors={colors} disabled={busy} onPress={() => signOut(false)} />
                    {note.pdf && <SheetButton button={{ action: 'sign-out', label: settingsLineWords(NAMES_COPY.savePdf), look: 'plain' }} colors={colors} disabled={busy} onPress={onSavePdf} />}
                    <SheetButton button={{ action: 'sign-out', label: settingsLineWords(NAMES_COPY.signOutAnyway), look: 'danger' }} colors={colors} disabled={busy} onPress={() => signOut(true)} />
                    <SheetButton button={{ action: 'cancel', label: t('Cancel'), look: 'quiet' }} colors={colors} disabled={busy} onPress={onClose} />
                </>
            ) : sheet.buttons.map((b) => (
                <SheetButton key={b.action} button={busy && b.action === 'sign-out' ? { ...b, label: t('Signing Out...') } : b} colors={colors} disabled={busy} onPress={act[b.action]} />
            ))}
        </View>
    );
}

/** Full width, 48 dp or more, its label free to take two lines (320 dp at 1.3x text). The delete page's buttons too (DeleteAccountPage.tsx). */
export function SheetButton({ button, colors, disabled = false, onPress }: { button: Pick<SignOutButton, 'label' | 'look'>; colors: AppColors; disabled?: boolean; onPress: () => void }): React.JSX.Element {
    const { look, label } = button;
    const fill = look === 'main' ? colors.brand.fill : look === 'danger' ? colors.feedback.danger.solid : look === 'plain' ? colors.surface.card : 'transparent';
    const ink = look === 'main' ? colors.text.onBrand : look === 'danger' ? colors.text.onDanger : look === 'plain' ? colors.text.heading : colors.text.secondary;
    return (
        <Pressable
            style={[styles.button, { backgroundColor: fill, borderColor: look === 'plain' ? colors.border.default : 'transparent' }, disabled && styles.off]}
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
        >
            <Text style={[styles.label, { color: ink }, look === 'quiet' && styles.link]}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    stack: { gap: 12 },
    checking: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
    lines: { gap: 8 },
    title: { fontSize: 18, fontWeight: 'bold' },
    box: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
    line: { fontSize: 14, lineHeight: 20 },
    bold: { fontWeight: '700' },
    button: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
    label: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
    link: { fontWeight: '600', textDecorationLine: 'underline' },
    off: { opacity: 0.5 },
});
