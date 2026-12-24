import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ActivityIndicator } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAwareScrollView, KeyboardController, useKeyboardState } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams, ErrorBoundary } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export { ErrorBoundary };
import { StatusBar } from 'expo-status-bar';
import { createEnterpriseApi } from '../utils/db';
import { AvatarPickerSheet } from '../components/AvatarPickerSheet';
import { MemberAvatar } from '../components/MemberAvatar';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CurrencyDisplay } from '../components/CurrencyDisplay';
import { palette } from '../constants/colors';
import { useTheme, useStyles } from './ThemeContext';
import { DEFAULT_PROJECT_EXPIRY_DAYS, PROJECT_GOAL_MAX_CHARS, formatDate, formatNumber, inCapitalsOf, localDay, projectDeadlineAt, projectDeadlineRefusal, readProjectGoal, t } from '@beanpool/core';
import { Sentence } from '../components/Sentence';
import { signedRequestWords } from '../components/signed-request-lines';

export default function ProposeProjectModal() {
    const { theme, colors } = useTheme();
    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surface.page },
        header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: theme === 'dark' ? colors.surface.card : colors.text.heading },
        backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'flex-start' },
        // In capitals by inCapitalsOf (the language's way), never a textTransform (the phone's).
        headerTitle: { flexShrink: 1, textAlign: 'center', fontSize: 16, fontWeight: 'bold', color: colors.brand.onDark, letterSpacing: 0.5 },
        infoBox: { flexDirection: 'row', backgroundColor: theme === 'dark' ? colors.brand.tint : palette.emerald50, padding: 16, borderRadius: 12, marginBottom: 20, borderWidth: 1, borderColor: theme === 'dark' ? colors.brand.primary : palette.emerald200 },
        infoText: { flex: 1, fontSize: 13, color: theme === 'dark' ? colors.text.body : palette.emerald800, lineHeight: 19 },
        scroll: { padding: 20 },
        field: { marginBottom: 20 },
        label: { fontSize: 11, fontWeight: 'bold', color: theme === 'dark' ? colors.text.secondary : palette.gray700, letterSpacing: 0.5, marginBottom: 8 },
        hint: { fontSize: 12, color: colors.text.secondary, marginTop: 6 },
        input: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.strong, borderRadius: 12, padding: 14, fontSize: 15, color: colors.text.body },
        priceInput: { fontSize: 22, fontWeight: 'bold', color: colors.brand.primary },
        textarea: { height: 120, paddingTop: 14 },
        typeSelectorRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
        typeBtn: { flex: 1, padding: 14, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border.default, backgroundColor: colors.surface.card },
        typeBtnActive: { borderColor: colors.brand.primary, backgroundColor: colors.brand.tint },
        typeBtnTitle: { fontSize: 14, fontWeight: 'bold', color: colors.text.heading, marginBottom: 4 },
        typeBtnDesc: { fontSize: 11, color: colors.text.secondary, lineHeight: 15 },
        footer: { padding: 20, borderTopWidth: 1, borderTopColor: colors.border.default, backgroundColor: colors.surface.app },
        submitBtn: { paddingVertical: 16, borderRadius: 14, alignItems: 'center', backgroundColor: colors.brand.fill, shadowColor: colors.brand.dark, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 5 },
        submitBtnDisabled: { opacity: 0.5 },
        submitBtnText: { color: colors.text.inverse, fontSize: 14, fontWeight: 'bold', letterSpacing: 0.5 },
        toast: { position: 'absolute', bottom: 100, left: 20, right: 20, backgroundColor: theme === 'dark' ? colors.feedback.warning.bg : palette.amber100, borderColor: theme === 'dark' ? colors.feedback.warning.border : palette.amber500, borderWidth: 1, padding: 12, borderRadius: 12, alignItems: 'center' },
        toastText: { color: theme === 'dark' ? colors.feedback.warning.fg : palette.amber800, fontWeight: '700', fontSize: 13 },
    }));

    const { kind } = useLocalSearchParams<{ kind?: string }>();
    const [lifecycle, setLifecycle] = useState<'bounded' | 'ongoing' | null>(() => {
        if (kind === 'ongoing' || kind === 'bounded') return kind;
        return null;
    });

    useEffect(() => {
        if (kind === 'ongoing' || kind === 'bounded') {
            setLifecycle(kind);
        }
    }, [kind]);

    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [goalAmount, setGoalAmount] = useState('');
    const [deadlineDate, setDeadlineDate] = useState<Date | null>(null);
    const [showPicker, setShowPicker] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const [photos, setPhotos] = useState<string[]>([]);
    const [pickingLogo, setPickingLogo] = useState(false);
    const [validationErrors, setValidationErrors] = useState<Set<string>>(new Set());
    const [validationToast, setValidationToast] = useState('');
    const keyboardVisible = useKeyboardState(s => s.isVisible);

    const [maxExpiryDays, setMaxExpiryDays] = useState<number>(DEFAULT_PROJECT_EXPIRY_DAYS);
    useEffect(() => {
        AsyncStorage.getItem('beanpool_max_expiry_days').then(val => {
            if (val) setMaxExpiryDays(Number(val));
        });
    }, []);

    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + maxExpiryDays);

    const fieldBorder = (field: string) => validationErrors.has(field) ? { borderColor: colors.feedback.danger.solid, borderWidth: 2 } : {};

    const handleSubmit = async () => {
        if (submittingRef.current) return;
        // An Alert opened over a raised keyboard leaves phantom keyboard-height padding behind.
        await KeyboardController.dismiss();

        const errors = new Set<string>();
        if (!lifecycle) errors.add('lifecycle');
        if (!title.trim() || title.trim().length < 2) errors.add('title');
        if (!description.trim()) errors.add('description');
        // The goal in the language's decimal mark, to whole hundredths, and the deadline as a day on the member's calendar,
        // by the web's rule (core project-form.ts): fr "12,5" is 1,250, not refused; "1.000", which could be a thousand, and
        // a third decimal are refused in words that say so.
        const goal = readProjectGoal(goalAmount);
        if (lifecycle === 'bounded' && !goal.ok) errors.add('goalAmount');
        // The picker's Date carries the time of day it opened: only its day counts, sent as the start of that day here (S13).
        const deadlineDay = lifecycle === 'bounded' && deadlineDate ? localDay(deadlineDate) : null;
        const deadlineWhy = deadlineDay ? projectDeadlineRefusal(deadlineDay, maxExpiryDays) : null;
        if (deadlineWhy) errors.add('deadline');
        setValidationErrors(errors);
        if (errors.size > 0) {
            if (errors.has('lifecycle')) {
                setValidationToast(t('Choose a project or an enterprise first'));
                setTimeout(() => setValidationToast(''), 3000);
                return;
            }
            const goalWhy = errors.has('goalAmount') && !goal.ok ? goal.words : null;
            setValidationToast(goalWhy ?? deadlineWhy ?? t('⚠️ Please complete all required fields'));
            setTimeout(() => setValidationToast(''), 3000);
            return;
        }

        const parsedDeadline = deadlineDay ? projectDeadlineAt(deadlineDay) : null;

        submittingRef.current = true;
        setSubmitting(true);
        try {
            const res = await createEnterpriseApi({
                name: title.trim(),
                purpose: description.trim(),
                description: description.trim(),
                lifecycle: lifecycle!,
                // Whole hundredths of a Bean, as the node takes a project's goal (goalAmount_c).
                goalAmount_c: lifecycle === 'bounded' && goal.ok ? goal.value : null,
                deadlineAt: parsedDeadline,
                photos,
                avatar: photos.length > 0 ? photos[0] : undefined,
            });
            if (lifecycle === 'ongoing' && res?.publicKey) {
                router.replace({ pathname: '/treasury-detail', params: { publicKey: res.publicKey, name: title.trim() } });
            } else {
                Alert.alert(
                    lifecycle === 'bounded' ? t('Project started 🌱') : t('Enterprise started 🏛️'),
                    lifecycle === 'bounded'
                        ? t('Your project is open for backing.')
                        : t('Your enterprise is in the Commons.'),
                    [{ text: t('OK'), onPress: () => router.back() }]
                );
            }
        } catch (e: any) {
            // The node's own words as it sent them (slice S4).
            Alert.alert(t('Creation Failed'), e.message ? signedRequestWords(e.message) : t('Could not start enterprise.'));
        } finally {
            setSubmitting(false);
            submittingRef.current = false;
        }
    };

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
            <View style={styles.header}>
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('Close')}>
                    <MaterialCommunityIcons name="close" size={28} color={colors.text.inverse} />
                </Pressable>
                <Text style={styles.headerTitle}>
                    {inCapitalsOf(lifecycle === 'bounded' ? t('Start a project') : lifecycle === 'ongoing' ? t('Start an enterprise') : t('Start a project or an enterprise'))}
                </Text>
                <View style={{ width: 40 }} />
            </View>

            {/* The scroll view owns keyboard avoidance (as treasury-post does): it scrolls the field being typed in, and the
                caret of a growing multiline one, above the keyboard. The Start button is hidden while the keyboard is up
                (below), so the form gets the whole space and the bottom offset is only a margin. This replaced a
                KeyboardAvoidingView around a plain ScrollView, which shrank the form but never scrolled to the field. */}
            <View style={{ flex: 1 }}>
                <KeyboardAwareScrollView contentContainerStyle={styles.scroll} bottomOffset={24}>
                    <View style={styles.infoBox}>
                        <MaterialCommunityIcons name="information" size={20} color={colors.brand.primary} style={{ marginRight: 8 }} />
                        <Text style={styles.infoText}>
                            {t('An enterprise keeps going and trades; its keepers run it together. A project has a leader, a goal in Beans and usually an end date.')}
                        </Text>
                    </View>

                    {/* Type Selector */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{t('WHAT IS IT?')}</Text>
                        <View style={styles.typeSelectorRow}>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t('Project: a leader, a goal, an end date')}
                                accessibilityState={{ selected: lifecycle === 'bounded' }}
                                style={[styles.typeBtn, lifecycle === 'bounded' && styles.typeBtnActive]}
                                onPress={() => {
                                    setLifecycle('bounded');
                                    if (validationErrors.has('lifecycle')) {
                                        const n = new Set(validationErrors);
                                        n.delete('lifecycle');
                                        setValidationErrors(n);
                                    }
                                }}
                            >
                                <Text style={styles.typeBtnTitle}>{t('🌱 Project')}</Text>
                                <Text style={styles.typeBtnDesc}>{t('A leader, a goal, an end date')}</Text>
                            </Pressable>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t('Enterprise: keepers, it keeps going')}
                                accessibilityState={{ selected: lifecycle === 'ongoing' }}
                                style={[styles.typeBtn, lifecycle === 'ongoing' && styles.typeBtnActive]}
                                onPress={() => {
                                    setLifecycle('ongoing');
                                    if (validationErrors.has('lifecycle')) {
                                        const n = new Set(validationErrors);
                                        n.delete('lifecycle');
                                        setValidationErrors(n);
                                    }
                                }}
                            >
                                <Text style={styles.typeBtnTitle}>{t('🏛️ Enterprise')}</Text>
                                <Text style={styles.typeBtnDesc}>{t('Keepers; it keeps going')}</Text>
                            </Pressable>
                        </View>
                    </View>

                    {/* Name / Title */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{t('NAME / TITLE *')}</Text>
                        <TextInput
                            accessibilityLabel={t('Enterprise name or project title')}
                            style={[styles.input, fieldBorder('title')]}
                            // Short enough for one line at 320dp + 1.3x: Android wraps a long placeholder inside a
                            // one-line input and clips the second line.
                            placeholder={t('e.g. Community Tool Shed')}
                            placeholderTextColor={colors.text.muted}
                            value={title}
                            onChangeText={(v) => { setTitle(v); if (validationErrors.has('title')) { const n = new Set(validationErrors); n.delete('title'); setValidationErrors(n); } }}
                            maxLength={60}
                        />
                    </View>

                    {/* Purpose Statement (required per docs/the-commons.md §2.1) */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{t('PURPOSE STATEMENT *')}</Text>
                        <TextInput
                            accessibilityLabel={t('Purpose statement')}
                            style={[styles.input, styles.textarea, fieldBorder('description')]}
                            placeholder={t("State clearly what this enterprise exists to do (e.g. 'We build and maintain a communal shade house by November').")}
                            placeholderTextColor={colors.text.muted}
                            value={description}
                            onChangeText={(v) => { setDescription(v); if (validationErrors.has('description')) { const n = new Set(validationErrors); n.delete('description'); setValidationErrors(n); } }}
                            multiline
                            textAlignVertical="top"
                        />
                        <Text style={styles.hint}>{t('The purpose statement is what the community judges the project or enterprise against.')}</Text>
                    </View>

                    {/* Bounded Project Fields: Goal & Deadline */}
                    {lifecycle === 'bounded' && (
                        <>
                            <View style={styles.field}>
                                <Text style={styles.label}>
                                    <Sentence text={t('FUNDING GOAL ({currency}) *')} parts={{ currency: <CurrencyDisplay hideAmount={true} /> }} />
                                </Text>
                                <TextInput
                                    accessibilityLabel={t('Funding goal amount')}
                                    style={[styles.input, styles.priceInput, fieldBorder('goalAmount')]}
                                    placeholder={formatNumber(0)}
                                    placeholderTextColor={colors.text.muted}
                                    keyboardType="numeric"
                                    value={goalAmount}
                                    onChangeText={(v) => { setGoalAmount(v); if (validationErrors.has('goalAmount')) { const n = new Set(validationErrors); n.delete('goalAmount'); setValidationErrors(n); } }}
                                    maxLength={PROJECT_GOAL_MAX_CHARS}
                                />
                                <Text style={styles.hint}>{t('Pledges are held safely in the enterprise account.')}</Text>
                            </View>

                            <View style={styles.field}>
                                <Text style={styles.label}>{t('FUNDING DEADLINE (OPTIONAL)')}</Text>
                                <Pressable
                                    style={[styles.input, { justifyContent: 'center' }, fieldBorder('deadline')]}
                                    onPress={() => setShowPicker(true)}
                                    accessibilityRole="button"
                                    accessibilityLabel={deadlineDate ? t('Funding deadline: {date}', { date: formatDate(deadlineDate, 'day-month-year') }) : t('Select funding deadline date')}
                                >
                                    <Text style={{ color: deadlineDate ? colors.text.heading : colors.text.muted, fontSize: 15 }}>
                                        {/* The day picked, through core's formatDate ("30 Nov 2026"; was its UTC ISO date). */}
                                        {deadlineDate ? formatDate(deadlineDate, 'day-month-year') : t('Select Deadline Date (Optional)')}
                                    </Text>
                                </Pressable>
                                {showPicker && (
                                    <DateTimePicker
                                        value={deadlineDate || new Date()}
                                        mode="date"
                                        display="default"
                                        minimumDate={new Date()}
                                        maximumDate={maxDate}
                                        onChange={(event: DateTimePickerEvent, selectedDate?: Date) => {
                                            setShowPicker(false);
                                            if (event.type === 'set' && selectedDate) {
                                                setDeadlineDate(selectedDate);
                                                if (validationErrors.has('deadline')) { const n = new Set(validationErrors); n.delete('deadline'); setValidationErrors(n); }
                                            }
                                        }}
                                    />
                                )}
                                {deadlineDate && (
                                    <Pressable
                                        onPress={() => {
                                            setDeadlineDate(null);
                                            if (validationErrors.has('deadline')) { const n = new Set(validationErrors); n.delete('deadline'); setValidationErrors(n); }
                                        }}
                                        style={{ marginTop: 4 }}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Clear deadline')}
                                    >
                                        <Text style={{ fontSize: 12, color: colors.feedback.danger.fg }}>{t('Clear deadline')}</Text>
                                    </Pressable>
                                )}
                            </View>
                        </>
                    )}

                    {/* Its logo, the one picture made with it (its avatar, drawn round). Its banner is its shop's photo (Marty, 24 Oct
                        2026: "avatar and cover photo are different"): an enterprise is offered it right after Start, so only an
                        enterprise's form says so; a project's is still chosen later in Manage. */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{t('LOGO')}</Text>
                        {lifecycle === 'ongoing' && (
                            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text.secondary }}>{t('You can add a banner photo next.')}</Text>
                        )}
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 4, padding: 4 }}>
                            {photos.map((uri, idx) => (
                                uri && typeof uri === 'string' && uri.trim() !== '' && uri !== 'null' && uri !== 'undefined' ? (
                                    <View key={idx} style={{ position: 'relative' }}>
                                        <MemberAvatar avatarUrl={uri} pubkey="" callsign={title || t('Logo')} size={80} />
                                        <Pressable
                                            onPress={() => setPhotos(prev => prev.filter((_, i) => i !== idx))}
                                            style={{ position: 'absolute', top: -5, right: -5, backgroundColor: colors.feedback.danger.solid, borderRadius: 12, width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}
                                            accessibilityRole="button"
                                            accessibilityLabel={t('Remove photo')}
                                        >
                                            <MaterialCommunityIcons name="close" size={16} color={colors.text.inverse} />
                                        </Pressable>
                                    </View>
                                ) : null
                            ))}
                            {photos.length < 1 && (
                                <Pressable
                                    onPress={() => setPickingLogo(true)}
                                    style={{ width: 80, height: 80, borderRadius: 40, borderWidth: 2, borderColor: colors.border.default, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface.app }}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('Choose a logo')}
                                >
                                    <MaterialCommunityIcons name="image-plus" size={28} color={colors.text.muted} />
                                </Pressable>
                            )}
                        </View>
                        <AvatarPickerSheet
                            visible={pickingLogo}
                            title={t('Its logo')}
                            colors={colors}
                            onClose={() => setPickingLogo(false)}
                            onSelectImage={(uri) => setPhotos([uri])}
                        />
                    </View>

                </KeyboardAwareScrollView>

                {validationToast ? (
                    <View style={styles.toast}>
                        <Text style={styles.toastText}>{validationToast}</Text>
                    </View>
                ) : null}

                {/* Hidden while typing so the form, not the button, gets the space above the keyboard.
                    Back, the keyboard's done key, or a tap elsewhere in the form closes it and brings the button back. */}
                {!keyboardVisible && (
                    <View style={styles.footer}>
                        <Pressable
                            style={[styles.submitBtn, (!lifecycle || submitting || photos.length < 1) && styles.submitBtnDisabled]}
                            onPress={handleSubmit}
                            disabled={!lifecycle || submitting || photos.length < 1}
                            accessibilityRole="button"
                            accessibilityLabel={
                                submitting
                                    ? (lifecycle === 'bounded' ? t('Starting the project...') : t('Starting the enterprise...'))
                                    : !lifecycle
                                        ? t('Choose a project or an enterprise first')
                                        : photos.length < 1
                                        ? t('Choose a logo')
                                        : (lifecycle === 'bounded' ? t('Start the project 🌱') : t('Start the enterprise 🏛️'))
                            }
                            accessibilityHint={t('Creates enterprise or project and opens it for community backing')}
                            accessibilityState={{ disabled: !lifecycle || submitting || photos.length < 1, busy: submitting }}
                        >
                            {submitting ? (
                                <ActivityIndicator color={colors.text.inverse} />
                            ) : (
                                <Text style={styles.submitBtnText}>
                                    {!lifecycle
                                        ? t('Choose a project or an enterprise first')
                                        : photos.length < 1
                                        ? t('Choose a logo')
                                        : (lifecycle === 'bounded' ? t('Start the project 🌱') : t('Start the enterprise 🏛️'))}
                                </Text>
                            )}
                        </Pressable>
                    </View>
                )}
            </View>
        </SafeAreaView>
    );
}
