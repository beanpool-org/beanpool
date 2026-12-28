/**
 * NewPollModal — Modal for creating a Community Poll (apps/native).
 *
 * Implements docs/the-commons.md §3.2, §3.8:
 * - Author enters question (title), optional description.
 * - 2 to 4 options.
 * - Duration selector: 3, 7 (default), or 14 days.
 * - Open vote: off by default, so the poll is anonymous (everyone sees only the totals). On, members see who chose
 *   what. Fixed once someone has voted (Marty, 2026-09-28).
 * - Rate limit awareness: 1 open poll per member, 5 per node, and one community poll started a week per member. A member who
 *   cannot start one yet is told the day when the form opens, in place of its fields (the node's answer, @beanpool/core
 *   poll-week). The week counts polls for the whole community; one for a group is not held to it, so picking the group in Who
 *   sees it (above the notice) gives the form back.
 * - Franchise: active members only, credit_frozen = 0.
 */

import React, { useEffect, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Modal,
    TextInput,
    Pressable,
    ScrollView,
    ActivityIndicator,
    Platform,
} from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import * as Crypto from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, useStyles, type ThemeContextType } from '../app/ThemeContext';
import { useIdentity } from '../app/IdentityContext';
import { createPost, getPollNextStart, isOwnerOrAdminHere } from '../utils/db';
import { pageSheetTopInset } from '../utils/modal-safe-area';
import { AUDIENCE_WORDS, audienceSent, placelessListingNoteText, POLL_DAYS_DEFAULT, pollDayChoices, pollOtherLines, pollWeekGroupNote, pollWeekNotice, t, tn, type PollDays } from '@beanpool/core';
import { useWhoSeesIt, WhoSeesItRow, type GroupDoor } from './WhoSeesIt';
import { useNodeProfile } from '../utils/use-node-profile';
import { nearbyListingsOn, useMyArea } from '../utils/member-area';
import { signedRequestWords } from './signed-request-lines';
import { useKeepCaretVisible } from './useKeepCaretVisible';
import { useScreenKeyboardOffset } from './useScreenKeyboardOffset';

const HEADER_PAD_TOP = 14;

interface NewPollModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    /** The group whose own page opened it: the poll starts for that group. */
    group?: GroupDoor | null;
    /** The Modal has actually been shown (utils/screen-presented.ts: a refused one never fires it). */
    onShow?: () => void;
}

export function NewPollModal({ visible, onClose, onSuccess, group = null, onShow }: NewPollModalProps) {
    const { colors } = useTheme();
    const styles = useStyles(makeStyles);
    const { identity } = useIdentity();
    // Android draws this pageSheet full-screen under the status bar; see utils/modal-safe-area.
    const topInset = pageSheetTopInset(Platform.OS, useSafeAreaInsets().top);
    const { scrollRef, scrollProps: keepCaretVisible, reveal } = useKeepCaretVisible();
    // A page sheet starts below the window's top, so the keyboard view needs that much offset to lift the form clear of
    // the keyboard (and the caret-follow above needs that lift: it keeps the field inside the visible part of the form).
    const screenKeyboard = useScreenKeyboardOffset();

    const [question, setQuestion] = useState('');
    const [description, setDescription] = useState('');
    const [options, setOptions] = useState<Array<{ id: string; text: string }>>([
        { id: '1', text: '' },
        { id: '2', text: '' },
    ]);
    const [durationDays, setDurationDays] = useState<PollDays>(POLL_DAYS_DEFAULT);
    // 30 and 90 days are an owner's and an admin's (@beanpool/core poll-length). Asked each time the form opens; a role the node could not
    // say offers 3, 7 and 14, which every member may use. The node checks at Create, so this only decides what is offered.
    const [longRuns, setLongRuns] = useState(false);
    const [openVote, setOpenVote] = useState(false);
    // A typed Other, off unless the maker asks, and offered only where the node says it can (@beanpool/core poll-other).
    const [offerOther, setOfferOther] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    // The poll goes to exactly who the row shows (components/WhoSeesIt.tsx).
    const who = useWhoSeesIt(visible, identity?.publicKey, group);
    // A poll has no place. On a community that syncs by area it takes its author's area (design §3.4): the form says the
    // poll is shown there, or, to an author with none, that members nearby won't see it in their list.
    const nodeProfile = useNodeProfile();
    const nodeHasOther = nodeProfile?.features?.pollOther === true;
    const byArea = nearbyListingsOn(nodeProfile?.features);
    const placelessNote = placelessListingNoteText(byArea, useMyArea(visible && byArea, identity));
    // A member starts one community poll a week: asked each time the form opens, so a member who can't yet reads the day before typing a
    // word. Nothing is held back while it is asked, or when the node can't say (an older node, offline): the node checks at Create.
    const [nextStart, setWaitUntil] = useState<number | null>(null);
    const waitUntil = who.audience.scope === 'public' ? nextStart : null;
    useEffect(() => {
        if (!visible || !identity?.publicKey) { setWaitUntil(null); return; }
        let cancelled = false;
        getPollNextStart().then((at) => { if (!cancelled) setWaitUntil(at); });
        return () => { cancelled = true; };
    }, [visible, identity?.publicKey]);

    useEffect(() => {
        if (!visible || !identity?.publicKey) { setLongRuns(false); return; }
        let cancelled = false;
        isOwnerOrAdminHere().then((yes) => { if (!cancelled) setLongRuns(yes); }, () => {});
        return () => { cancelled = true; };
    }, [visible, identity?.publicKey]);
    const dayChoices = pollDayChoices(longRuns);
    // A length the form no longer offers (the role was lost between two openings) falls back to the default instead of being sent.
    const days: PollDays = dayChoices.includes(durationDays) ? durationDays : POLL_DAYS_DEFAULT;

    const handleAddOption = () => {
        if (options.length < 4) {
            const nextId = String(Date.now() + Math.random());
            setOptions(prev => [...prev, { id: nextId, text: '' }]);
        }
    };

    const handleRemoveOption = (id: string) => {
        if (options.length > 2) {
            setOptions(prev => prev.filter(o => o.id !== id));
        }
    };

    const handleOptionChange = (text: string, id: string) => {
        setOptions(prev => prev.map(o => o.id === id ? { ...o, text } : o));
    };

    const handleCreatePoll = async () => {
        const cleanQuestion = question.trim();
        if (!cleanQuestion) {
            Alert.alert(t('Required Field'), t('Please enter a poll question.'));
            return;
        }

        const validOptions = options.map(o => o.text.trim()).filter(Boolean);
        if (validOptions.length < 2) {
            Alert.alert(t('Options Required'), t('A poll must have at least 2 non-empty options.'));
            return;
        }
        const uniqueOptions = new Set(validOptions.map(o => o.toLowerCase()));
        if (uniqueOptions.size !== validOptions.length) {
            Alert.alert(t('Duplicate Options'), t('Each poll option must have distinct text.'));
            return;
        }
        if (validOptions.length > 4) {
            Alert.alert(t('Too Many Options'), t('A poll can have at most 4 options.'));
            return;
        }

        if (who.held) {
            Alert.alert(t('Who can see this?'), t(AUDIENCE_WORDS.held));
            return;
        }

        if (!identity?.publicKey) {
            Alert.alert(t('Error'), t('No member identity found. Please set up your profile.'));
            return;
        }

        setSubmitting(true);
        try {
            const pollId = Crypto.randomUUID();
            const cleanOptionsObj = validOptions.map((text, idx) => ({
                id: `opt_${idx + 1}`,
                text,
            }));

            await createPost({
                id: pollId,
                type: 'poll',
                category: 'community',
                title: cleanQuestion,
                description: description.trim(),
                // A poll is never priced: 0 hundredths of a Bean.
                price_c: 0,
                price_type: 'fixed',
                author_pubkey: identity.publicKey,
                created_at: new Date().toISOString(),
                poll_options: JSON.stringify(cleanOptionsObj),
                durationDays: days,
                pollOpenVote: openVote,
                ...(offerOther && nodeHasOther ? { pollOther: true } : {}),
                ...audienceSent(who.audience),
            });

            // Reset form
            setQuestion('');
            setDescription('');
            setOptions([{ id: '1', text: '' }, { id: '2', text: '' }]);
            setDurationDays(POLL_DAYS_DEFAULT);
            setOpenVote(false);
            setOfferOther(false);
            who.fresh();

            Alert.alert(t('Poll Created'), who.groupName ? t('Your post has been shared with {name}.', { name: who.groupName }) : t('Your poll has been published to the community feed!'));
            onSuccess?.();
            onClose();
        } catch (err: any) {
            // Refused for a group they are no longer in, or one that closed: the list says so, and the row asks.
            if (who.audience.scope === 'group') who.reload();
            // The node's own words as it sent them (slice S4).
            Alert.alert(t('Failed to Create Poll'), err.message ? signedRequestWords(err.message) : t('Server rejected the poll.'));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={onClose}
            onShow={onShow}
        >
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior="padding"
                keyboardVerticalOffset={screenKeyboard.keyboardVerticalOffset}
                onLayout={screenKeyboard.onScreenLayout}
            >
                <View style={styles.container}>
                    {/* Header */}
                    <View style={[styles.header, { paddingTop: HEADER_PAD_TOP + topInset }]}>
                        <Pressable
                            onPress={onClose}
                            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            style={styles.cancelBtn}
                            accessibilityRole="button"
                            accessibilityLabel={t('Cancel')}
                        >
                            <Text style={styles.cancelText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Cancel')}</Text>
                        </Pressable>
                        <Text style={styles.headerTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>{t('New Community Poll')}</Text>
                        {waitUntil !== null ? (
                            <View style={styles.postBtnGap} />
                        ) : (
                        <Pressable
                            onPress={handleCreatePoll}
                            disabled={submitting}
                            hitSlop={12}
                            style={[styles.postBtn, submitting && { opacity: 0.5 }]}
                            accessibilityRole="button"
                            accessibilityLabel={submitting ? t('Creating poll') : t('Create poll')}
                            accessibilityHint={t('Publishes your community poll')}
                            accessibilityState={{ disabled: submitting, busy: submitting }}
                        >
                            {submitting ? (
                                <ActivityIndicator size="small" color={colors.pollCard.on} />
                            ) : (
                                <Text style={styles.postText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Create')}</Text>
                            )}
                        </Pressable>
                        )}
                    </View>

                    {waitUntil !== null ? (
                    <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 40 }} testID="poll-week-notice">
                        <WhoSeesItRow who={who} reveal={reveal} />
                        <View style={styles.waitBanner}>
                            <Text style={styles.noticeIcon}>🗳️</Text>
                            <View style={{ flex: 1, marginLeft: 10 }}>
                                <Text style={styles.waitText} accessibilityLiveRegion="polite">{pollWeekNotice(waitUntil)}</Text>
                                {who.groups.length > 0 && <Text style={[styles.waitText, { marginTop: 8, fontWeight: '500' }]} testID="poll-week-group-note">{pollWeekGroupNote()}</Text>}
                            </View>
                        </View>
                        <Pressable
                            onPress={onClose}
                            style={styles.waitClose}
                            accessibilityRole="button"
                            accessibilityLabel={t('Close')}
                            testID="poll-week-close"
                        >
                            <Text style={styles.waitCloseText}>{t('Close')}</Text>
                        </Pressable>
                    </ScrollView>
                    ) : (
                    <ScrollView
                        ref={scrollRef}
                        {...keepCaretVisible}
                        style={styles.body}
                        contentContainerStyle={{ paddingBottom: 40 }}
                        keyboardShouldPersistTaps="handled"
                    >
                        <WhoSeesItRow who={who} reveal={reveal} />

                        {/* Notice Banner */}
                        <View style={styles.noticeBanner}>
                            <Text style={styles.noticeIcon}>🗳️</Text>
                            <View style={{ flex: 1, marginLeft: 10 }}>
                                <Text style={styles.noticeTitle}>{t('Village Polling')}</Text>
                                <Text style={styles.noticeBody}>
                                    {t('One member, one vote. Transparent and open — tallies and signed votes are visible to all members.')}
                                </Text>
                            </View>
                        </View>

                        {/* Question Input */}
                        <Text style={styles.label}>{t('QUESTION *')}</Text>
                        <TextInput
                            style={styles.input}
                            placeholder={t('e.g. Should the market move to Sunday?')}
                            placeholderTextColor={colors.text.muted}
                            value={question}
                            onChangeText={setQuestion}
                            maxLength={140}
                        />

                        {/* Description (Optional) */}
                        <Text style={styles.label}>{t('CONTEXT / NOTES (OPTIONAL)')}</Text>
                        <TextInput
                            style={[styles.input, styles.textArea]}
                            placeholder={t('Add any extra background for your neighbours...')}
                            placeholderTextColor={colors.text.muted}
                            value={description}
                            onChangeText={setDescription}
                            multiline
                            numberOfLines={3}
                            maxLength={400}
                        />

                        {/* Options */}
                        <View style={styles.optionsHeaderRow}>
                            <Text style={styles.label}>{t('OPTIONS (2–4) *')}</Text>
                            {options.length < 4 && (
                                <Pressable
                                    onPress={handleAddOption}
                                    style={styles.addOptionBtn}
                                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('Add another poll option')}
                                >
                                    <Text style={styles.addOptionText}>{t('+ Add Option')}</Text>
                                </Pressable>
                            )}
                        </View>

                        {options.map((opt, idx) => (
                            <View key={opt.id} style={styles.optionInputRow}>
                                <Text style={styles.optionIndexBadge}>{idx + 1}</Text>
                                <TextInput
                                    style={styles.optionInput}
                                    placeholder={t('Option {n}', { n: idx + 1 })}
                                    placeholderTextColor={colors.text.muted}
                                    value={opt.text}
                                    onChangeText={(val) => handleOptionChange(val, opt.id)}
                                    maxLength={80}
                                />
                                {options.length > 2 && (
                                    <Pressable
                                        onPress={() => handleRemoveOption(opt.id)}
                                        style={styles.removeOptionBtn}
                                        hitSlop={8}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Remove Option {n}', { n: idx + 1 })}
                                    >
                                        <Text style={styles.removeOptionText}>✕</Text>
                                    </Pressable>
                                )}
                            </View>
                        ))}

                        {/* Duration Selector */}
                        <Text style={[styles.label, { marginTop: 18 }]}>{t('DURATION')}</Text>
                        <View style={styles.durationRow}>
                            {dayChoices.map(choice => (
                                <Pressable
                                    key={choice}
                                    onPress={() => setDurationDays(choice)}
                                    style={[
                                        styles.durationBtn,
                                        days === choice && styles.durationBtnActive,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: days === choice }}
                                    // "1 Day" would be the singular; the choices are 3, 7, 14, 30 or 90, so it reads "Days".
                                    accessibilityLabel={days === choice ? tn(choice, '{n} Day duration, selected', '{n} Days duration, selected') : tn(choice, '{n} Day duration', '{n} Days duration')}
                                >
                                    <Text
                                        style={[
                                            styles.durationBtnText,
                                            days === choice && styles.durationBtnTextActive,
                                        ]}
                                    >
                                        {tn(choice, '{n} Day', '{n} Days')}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>

                        {/* Open vote: anonymous unless ticked; can't change once someone has voted */}
                        <Pressable
                            onPress={() => setOpenVote(v => !v)}
                            style={[styles.openVoteRow, openVote && styles.openVoteRowActive]}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: openVote }}
                            accessibilityLabel={t('Open vote: members see who chose what')}
                            testID="poll-open-vote"
                        >
                            <Text style={styles.openVoteBox}>{openVote ? '☑' : '☐'}</Text>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={styles.openVoteTitle}>{t('👁️ Open vote')}</Text>
                                <Text style={styles.openVoteHint}>
                                    {openVote
                                        ? t("Members will see who chose what. You can't change this once someone has voted.")
                                        : t("Off: the vote is anonymous. Everyone sees only the totals. Tick it to let members see who chose what; you can't change it once someone has voted.")}
                                </Text>
                            </View>
                        </Pressable>
                        {nodeHasOther && (
                            <Pressable
                                onPress={() => setOfferOther(v => !v)}
                                style={[styles.openVoteRow, offerOther && styles.openVoteRowActive]}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: offerOther }}
                                accessibilityLabel={pollOtherLines.tick()}
                                testID="poll-other"
                            >
                                <Text style={styles.openVoteBox}>{offerOther ? '☑' : '☐'}</Text>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={styles.openVoteTitle}>{pollOtherLines.tick()}</Text>
                                    <Text style={styles.openVoteHint}>{pollOtherLines.tickHint()}</Text>
                                    {!openVote && <Text style={styles.openVoteHint}>{pollOtherLines.tickHintAnonymous()}</Text>}
                                </View>
                            </Pressable>
                        )}
                        {placelessNote && (
                            <Text style={styles.openVoteHint} testID="poll-placeless-note" accessibilityLiveRegion="polite">{t('📍 {note}', { note: placelessNote })}</Text>
                        )}
                    </ScrollView>
                    )}
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const makeStyles = ({ colors }: ThemeContextType) =>
    StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: colors.surface.app,
        },
        header: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingTop: HEADER_PAD_TOP,
            paddingBottom: 14,
            gap: 8,
            borderBottomWidth: 1,
            borderBottomColor: colors.border.default,
        },
        // At 320 wide and 1.3x text the title pushed Create off the right edge; it now shrinks instead, onto two lines in a
        // longer language, and Cancel and Create shrink too.
        headerTitle: {
            flex: 1,
            textAlign: 'center',
            fontSize: 16,
            fontWeight: '800',
            color: colors.text.body,
        },
        cancelBtn: {
            paddingHorizontal: 10,
            paddingVertical: 10,
            minHeight: 48,
            minWidth: 48,
            flexShrink: 0,
            justifyContent: 'center',
            alignItems: 'center',
        },
        cancelText: {
            fontSize: 15,
            color: colors.text.secondary,
        },
        postBtn: {
            backgroundColor: colors.pollCard.fill,
            paddingHorizontal: 16,
            minHeight: 40,
            borderRadius: 20,
            justifyContent: 'center',
            alignItems: 'center',
            flexShrink: 0,
        },
        postText: {
            fontSize: 14,
            fontWeight: '800',
            color: colors.pollCard.on,
        },
        // Where Create stood, while the form is a notice: Cancel and the title keep their places.
        postBtnGap: {
            minWidth: 48,
            flexShrink: 0,
        },
        // The notice and its Close are drawn from the central colour tokens, so light and dark are one place's job.
        waitBanner: {
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.surface.card,
            borderColor: colors.border.strong,
            borderWidth: 1,
            borderRadius: 12,
            padding: 14,
            marginBottom: 18,
        },
        waitText: {
            fontSize: 15,
            lineHeight: 21,
            fontWeight: '600',
            color: colors.text.body,
        },
        waitClose: {
            minHeight: 48,
            borderRadius: 12,
            paddingVertical: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface.subtle,
        },
        waitCloseText: {
            fontSize: 15,
            fontWeight: '700',
            color: colors.text.body,
        },
        body: {
            flex: 1,
            padding: 16,
        },
        noticeBanner: {
            flexDirection: 'row',
            backgroundColor: colors.pollCard.tint,
            borderColor: colors.pollCard.border,
            borderWidth: 1,
            borderRadius: 12,
            padding: 12,
            marginBottom: 18,
            alignItems: 'center',
        },
        noticeIcon: {
            fontSize: 24,
        },
        noticeTitle: {
            fontSize: 13,
            fontWeight: '800',
            color: colors.pollCard.ink,
        },
        noticeBody: {
            fontSize: 12,
            color: colors.pollCard.ink,
            marginTop: 2,
            lineHeight: 16,
        },
        label: {
            fontSize: 11,
            fontWeight: '800',
            color: colors.text.secondary,
            letterSpacing: 0.5,
            marginBottom: 6,
        },
        input: {
            backgroundColor: colors.surface.card,
            borderWidth: 1,
            borderColor: colors.border.field,
            borderRadius: 12,
            paddingHorizontal: 14,
            paddingVertical: 10,
            fontSize: 15,
            color: colors.text.body,
            marginBottom: 16,
        },
        textArea: {
            minHeight: 70,
            textAlignVertical: 'top',
        },
        // Wraps: the label and "+ Add Option" in a longer language are wider than 320 dp.
        optionsHeaderRow: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 6,
        },
        addOptionBtn: {
            paddingVertical: 6,
            paddingHorizontal: 10,
            minHeight: 44,
            justifyContent: 'center',
            alignItems: 'center',
        },
        addOptionText: {
            fontSize: 12,
            fontWeight: '700',
            color: colors.pollCard.ink,
        },
        optionInputRow: {
            flexDirection: 'row',
            alignItems: 'center',
            marginBottom: 8,
            gap: 8,
        },
        optionIndexBadge: {
            width: 24,
            textAlign: 'center',
            fontSize: 13,
            fontWeight: '700',
            color: colors.text.secondary,
        },
        optionInput: {
            flex: 1,
            backgroundColor: colors.surface.card,
            borderWidth: 1,
            borderColor: colors.border.field,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            fontSize: 14,
            color: colors.text.body,
        },
        removeOptionBtn: {
            padding: 8,
            minHeight: 44,
            minWidth: 44,
            justifyContent: 'center',
            alignItems: 'center',
        },
        removeOptionText: {
            fontSize: 14,
            color: colors.feedback.danger.fg,
            fontWeight: '800',
        },
        // Wraps: an owner or an admin has five lengths, three then two at 320 dp and 130% text; a member's three share one row as before.
        durationRow: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 10,
        },
        durationBtn: {
            flexGrow: 1,
            flexBasis: '28%',
            paddingVertical: 10,
            paddingHorizontal: 4,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border.field,
            backgroundColor: colors.surface.card,
            alignItems: 'center',
        },
        durationBtnActive: {
            borderColor: colors.pollCard.ink,
            backgroundColor: colors.pollCard.tint,
        },
        durationBtnText: {
            fontSize: 13,
            fontWeight: '600',
            color: colors.text.secondary,
        },
        durationBtnTextActive: {
            fontWeight: '800',
            color: colors.pollCard.ink,
        },
        openVoteRow: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 10,
            marginTop: 18,
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border.field,
            backgroundColor: colors.surface.card,
        },
        openVoteRowActive: {
            borderColor: colors.pollCard.ink,
            backgroundColor: colors.pollCard.tint,
        },
        openVoteBox: {
            fontSize: 20,
            color: colors.pollCard.ink,
            lineHeight: 22,
        },
        openVoteTitle: {
            fontSize: 14,
            fontWeight: '800',
            color: colors.text.body,
            marginBottom: 2,
        },
        openVoteHint: {
            fontSize: 12,
            color: colors.text.secondary,
            lineHeight: 17,
        },
    });
