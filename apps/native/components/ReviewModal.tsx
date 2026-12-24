import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, Modal, ActivityIndicator, StyleSheet, ScrollView, Platform, Keyboard } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { submitRating, getDb, whileChatInPlace } from '../utils/db';
import { useIdentity } from '../app/IdentityContext';
import { palette } from '../constants/colors';
import { useTheme, useStyles, type ThemeContextType } from '../app/ThemeContext';
import { t, tn } from '@beanpool/core';
import { Sentence } from './Sentence';
import { useScrollFieldIntoView } from './useScrollFieldIntoView';
import { signedRequestWords } from './signed-request-lines';

interface ReviewModalProps {
    visible: boolean;
    txId: string;
    targetPubkey: string;
    targetCallsign: string;
    onClose: () => void;
    onSuccess: () => void;
    /** A deal of a chat open in place (slice S6c): the deal's own community, where the rating goes. Nothing is read of the one in use. */
    community?: string;
}

export function ReviewModal({ visible, txId, targetPubkey, targetCallsign, onClose, onSuccess, community }: ReviewModalProps) {
    const { colors } = useTheme();
    const fieldScroll = useScrollFieldIntoView();
    const styles = useStyles(makeStyles);
    const { identity } = useIdentity();
    const [stars, setStars] = useState(5);
    const [comment, setComment] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [isExisting, setIsExisting] = useState(false);
    const [keyboardShown, setKeyboardShown] = useState(false);

    React.useEffect(() => {
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

        const showSubscription = Keyboard.addListener(showEvent, () => {
            setKeyboardShown(true);
        });
        const hideSubscription = Keyboard.addListener(hideEvent, () => {
            setKeyboardShown(false);
        });

        return () => {
            showSubscription.remove();
            hideSubscription.remove();
        };
    }, []);

    React.useEffect(() => {
        if (visible && txId && identity?.publicKey && !community) {
            (async () => {
                try {
                    const db = await getDb();
                    const existing = await db.getFirstAsync<any>(
                        "SELECT stars, comment FROM ratings WHERE transaction_id=? AND rater_pubkey=?",
                        [txId, identity.publicKey]
                    );
                    if (existing) {
                        setStars(existing.stars);
                        setComment(existing.comment || '');
                        setIsExisting(true);
                    } else {
                        setStars(5);
                        setComment('');
                        setIsExisting(false);
                    }
                } catch (e) {
                    console.error("[ReviewModal] Failed to load existing rating:", e);
                }
            })();
        }
    }, [visible, txId, identity?.publicKey, community]);

    const handleSubmit = async () => {
        if (!identity) return;
        setSubmitting(true);
        try {
            await whileChatInPlace(community, () => submitRating(identity.publicKey, targetPubkey, stars, comment, txId, community));
            onSuccess();
        } catch (e: any) {
            Alert.alert(t('Error'), e.message ? signedRequestWords(e.message) : t('Failed to submit review'));
        } finally {
            setSubmitting(false);
        }
    };

    // Android's Back is Skip: closes it, except while the review is being sent (Skip is off then too).
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { if (!submitting) onClose(); }}>
            <KeyboardAvoidingView
                style={styles.overlay}
                behavior="padding"
            >
                <ScrollView
                    {...fieldScroll.scrollProps}
                    contentContainerStyle={[
                        styles.scrollContent,
                        keyboardShown && { justifyContent: 'flex-start', paddingTop: Platform.OS === 'ios' ? 80 : 50 }
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.card}>
                        <Text style={styles.emoji}>🎉</Text>
                        <Text style={styles.title}>{isExisting ? t('Edit Your Review') : t('Deal Complete!')}</Text>
                        <Text style={styles.subtitle}>
                            <Sentence text={t('How was your experience with {name}?')} parts={{ name: <Text style={styles.bold}>{targetCallsign}</Text> }} />
                        </Text>

                        <View style={styles.starsRow}>
                            {[1, 2, 3, 4, 5].map(s => (
                                <Pressable key={s} accessibilityRole="button" accessibilityLabel={tn(s, 'Rate {n} stars', 'Rate {n} stars')} accessibilityState={{ selected: s <= stars }} onPress={() => setStars(s)}>
                                    <Text style={[styles.star, s <= stars ? styles.starActive : styles.starInactive]}>{s <= stars ? '★' : '☆'}</Text>
                                </Pressable>
                            ))}
                        </View>

                        <TextInput
                            {...fieldScroll.inputProps}
                            style={styles.input}
                            accessibilityLabel={t('Review comment')}
                            placeholder={t('Write a short review (optional)...')}
                            placeholderTextColor={colors.text.muted}
                            multiline
                            numberOfLines={3}
                            value={comment}
                            onChangeText={setComment}
                        />

                        <View style={styles.buttonRow}>
                            <Pressable style={styles.skipBtn} accessibilityRole="button" accessibilityState={{ disabled: submitting }} onPress={onClose} disabled={submitting}>
                                <Text style={styles.skipText}>{t('Skip for now')}</Text>
                            </Pressable>
                            <Pressable
                                style={[styles.submitBtn, submitting && styles.btnDisabled]}
                                accessibilityRole="button"
                                accessibilityLabel={submitting ? (isExisting ? t('Updating rating...') : t('Submitting rating...')) : (isExisting ? t('Update Rating') : t('Submit Rating'))}
                                accessibilityState={{ disabled: submitting, busy: submitting }}
                                onPress={handleSubmit}
                                disabled={submitting}
                            >
                                {submitting ? (
                                    <ActivityIndicator size="small" color={colors.text.inverse} />
                                ) : (
                                    <Text style={styles.submitText}>{isExisting ? t('Update Rating') : t('Submit Rating')}</Text>
                                )}
                            </Pressable>
                        </View>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </Modal>
    );
}

// Themed: the review card was a white sheet in dark chats and posts. Light keeps its grays.
const makeStyles = ({ colors, theme }: ThemeContextType) => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
    scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
    card: { backgroundColor: colors.surface.card, borderRadius: 24, padding: 24, width: '100%', alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 10 },
    emoji: { fontSize: 40, marginBottom: 16 },
    title: { fontSize: 20, fontWeight: '900', color: colors.text.body, marginBottom: 8 },
    subtitle: { fontSize: 14, color: theme === 'dark' ? colors.text.secondary : palette.gray600, textAlign: 'center', marginBottom: 24 },
    bold: { fontWeight: '800', color: colors.text.heading },
    starsRow: { flexDirection: 'row', gap: 8, marginBottom: 24 },
    star: { fontSize: 40 },
    // The star gold: amber-400 in dark; a deeper gold in light (amber-400 was 1.67:1 on the white card).
    starActive: { color: colors.trust.star },
    // Empty stars were border.default, 1.2:1 on the card. Dark takes text.muted (3.60:1) rather than text.secondary,
    // which sits too close to the gold of a chosen star (1.52:1 against amber400). In light the deeper gold is as close
    // to text.secondary (1.49:1), so an empty star is also drawn hollow (☆): the shape tells them apart, not the colour.
    starInactive: { color: theme === 'dark' ? colors.text.muted : colors.text.secondary },
    input: { width: '100%', backgroundColor: colors.surface.app, borderWidth: 1, borderColor: colors.border.default, borderRadius: 12, padding: 16, fontSize: 14, minHeight: 80, marginBottom: 24, color: colors.text.body },
    buttonRow: { flexDirection: 'row', gap: 12, width: '100%' },
    skipBtn: { flex: 1, backgroundColor: colors.surface.subtle, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
    skipText: { fontWeight: '700', color: theme === 'dark' ? colors.text.secondary : palette.gray600, fontSize: 14 },
    // White on amber500 was 2.15:1 in both schemes; amber700 (the post screen's offer button) is 5.02:1.
    submitBtn: { flex: 1.5, backgroundColor: palette.amber700, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
    submitText: { fontWeight: '700', color: colors.text.inverse, fontSize: 14 },
    btnDisabled: { opacity: 0.7 },
});
