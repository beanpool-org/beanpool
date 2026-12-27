/**
 * "Your way back in" in Settings (DESIGN-account-safety-words-2612-fable.md §2.2 and §2.3, slice AS4): the member's 12 words,
 * a sign-in, their community's admins, and every place a copy is kept. Its words are core's (@beanpool/core
 * way-back-screen.ts), the same as the web's screen reads.
 *
 * The one place in Settings the 12 words are drawn. Settings holds them and asks the phone's lock before it reads them
 * (`words` is null until that has passed); nothing here reads, keeps or sends them. The sign-in block, the admins' row and
 * the last row are Settings' own, drawn in their places.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SIGN_OUT_WORDS, t, wayBackLine, WAY_BACK_SCREEN_WORDS as W } from '@beanpool/core';
import type { AppColors } from '../../constants/colors';
import { ADD_WORDS_COPY } from '../../utils/add-words';
import { RecoveryKitButtons } from '../RecoveryKitButtons';
import { CopyClearsNote, NoScreenCapture, NoScreenLockNote } from '../WordsOnScreen';
import { settingsLineWords } from './settings-lines';
import { SheetButton } from './SignOutSheet';

export function WayBackScreen({ colors, wordsHere, kept, signedIn, signInElsewhere, words, asking, copied, justAdded, onShow, onHide, onCopy, onKept, onAddWords, alert, signIn, children }: {
    colors: AppColors;
    /** This phone holds the 12 words (utils/identity.ts `hasMnemonic`). */
    wordsHere: boolean;
    /** The member said the words are kept safe, here or on another device. */
    kept: boolean;
    /** Whether a sign-in brings this account back; null when that isn't known: nothing is said. */
    signedIn: boolean | null;
    /** Where the only one that does has its copy at another community: core's sentence that names it. The block below is about this one. */
    signInElsewhere: string | null;
    /** The 12 words, once the phone's lock let them through; null while they are put away. */
    words: readonly string[] | null;
    /** The phone's lock is being asked. */
    asking: boolean;
    copied: boolean;
    /** The add form just saved the words on this phone. */
    justAdded: boolean;
    onShow: () => void;
    onHide: () => void;
    onCopy: () => void;
    /** The tick, on or off, and a Yes after the recovery kit. */
    onKept: (kept: boolean) => void;
    onAddWords: () => void;
    /** Someone is trying to get into the account: above everything. */
    alert: React.ReactNode;
    /** The sign-in block, as it is. It may still be asking; the words never wait for it. */
    signIn: React.ReactNode;
    /** The community's admins, and "Where your account can be brought back from". */
    children: React.ReactNode;
}): React.JSX.Element {
    const line = [styles.line, { color: colors.text.body }];
    const note = [styles.note, { color: colors.text.secondary }];
    const good = colors.feedback.success;
    const heading = (title: string, state: string | null, isGood: boolean) => (
        <View style={styles.head}>
            <Text accessibilityRole="header" style={[styles.blockTitle, { color: colors.text.heading }]}>{title}</Text>
            {state && <Text style={[styles.state, { color: isGood ? good.fg : colors.text.secondary }]}>{isGood ? `✓ ${state}` : state}</Text>}
        </View>
    );
    return (
        <View style={styles.stack}>
            <View style={styles.block}>
                <Text accessibilityRole="header" style={[styles.title, { color: colors.text.heading }]}>{t(W.title)}</Text>
                <Text style={line}>{wayBackLine(null, null, 'phone')}</Text>
            </View>
            {alert}
            {justAdded && (
                <View style={[styles.box, { backgroundColor: good.bg, borderColor: good.border }]}>
                    <Text style={[styles.line, { color: good.fg }]} accessibilityLiveRegion="polite">{settingsLineWords(ADD_WORDS_COPY.done)}</Text>
                </View>
            )}

            <View style={styles.block} testID="way-back-words">
                {heading(t(W.wordsTitle), kept ? t(W.wordsKept) : null, true)}
                {wordsHere ? (
                    <>
                        <Text style={line}>{t(W.wordsOpen)}</Text>
                        <Text style={line}>{t(W.wordsPrivate)}</Text>
                    </>
                ) : (
                    <Text style={line}>{t(W.noCopy.phone)}</Text>
                )}
                {!wordsHere ? (
                    <SheetButton button={{ label: t(W.addWords), look: 'main' }} colors={colors} onPress={onAddWords} />
                ) : !words ? (
                    <SheetButton button={{ label: t(SIGN_OUT_WORDS.showWords), look: 'main' }} colors={colors} disabled={asking} onPress={onShow} />
                ) : (
                    <>
                        <View style={styles.grid}>
                            <NoScreenCapture>
                                {/* One stop per word for a screen reader: its number and the word together. */}
                                {words.map((word, i) => (
                                    <View key={i} accessible accessibilityLabel={t('Word {n}: {word}', { n: i + 1, word })} style={[styles.word, { backgroundColor: colors.surface.subtle }]}>
                                        <Text style={[styles.number, { color: colors.text.secondary }]}>{i + 1}.</Text>
                                        <Text style={[styles.wordText, { color: colors.text.heading }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{word}</Text>
                                    </View>
                                ))}
                            </NoScreenCapture>
                        </View>
                        <Pressable style={styles.tick} onPress={() => onKept(!kept)} accessibilityRole="checkbox" accessibilityState={{ checked: kept }} accessibilityLabel={t(W.writtenDown)} testID="way-back-written-down">
                            <View style={[styles.tickBox, { borderColor: colors.text.secondary }, kept && { backgroundColor: colors.brand.fill, borderColor: colors.brand.fill }]}>
                                {kept && <Text style={[styles.tickMark, { color: colors.text.onBrand }]} accessibilityElementsHidden importantForAccessibility="no">✓</Text>}
                            </View>
                            <Text style={[styles.line, styles.fill, { color: colors.text.heading }]}>{t(W.writtenDown)}</Text>
                        </Pressable>
                        <SheetButton button={{ label: copied ? t(W.copied) : t(W.copy), look: 'plain' }} colors={colors} onPress={onCopy} />
                        <CopyClearsNote style={note} />
                        <RecoveryKitButtons words={words} colors={colors} onKept={() => onKept(true)} />
                        <SheetButton button={{ label: t(W.hide), look: 'plain' }} colors={colors} onPress={onHide} />
                        <NoScreenLockNote style={note} />
                    </>
                )}
            </View>

            <View style={styles.block} testID="way-back-sign-in">
                {heading(t(W.signInTitle), signedIn === null ? null : signedIn ? t(W.signInOn) : t(W.signInNone), signedIn === true)}
                {signInElsewhere && <Text style={line}>{signInElsewhere}</Text>}
                {signIn}
            </View>
            {children}
        </View>
    );
}

const styles = StyleSheet.create({
    stack: { gap: 20 },
    block: { gap: 10 },
    title: { fontSize: 18, fontWeight: 'bold' },
    // The state drops under the title where both don't fit (320 dp at 1.3x text, a longer language).
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, rowGap: 2 },
    blockTitle: { flexShrink: 1, fontSize: 16, fontWeight: 'bold' },
    state: { flexShrink: 1, fontSize: 13, fontWeight: '700' },
    line: { fontSize: 14, lineHeight: 20 },
    note: { fontSize: 12, lineHeight: 17 },
    box: { borderWidth: 1, borderRadius: 12, padding: 12 },
    // Two to a row: at 320 dp and 1.3x text the longest words need the width. A word is never cut or broken in two: it is copied
    // onto paper from here, so past that it shrinks (a bigger text setting).
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
    word: { width: '49%', flexDirection: 'row', alignItems: 'center', borderRadius: 8, paddingHorizontal: 4, paddingVertical: 10 },
    number: { fontSize: 11, marginRight: 3 },
    wordText: { flexShrink: 1, fontSize: 13.5, fontWeight: '600' },
    tick: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
    tickBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
    tickMark: { fontSize: 14, fontWeight: '800' },
    fill: { flex: 1 },
});
