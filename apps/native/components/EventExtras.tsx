/**
 * The three things an event screen offers once it is in your diary: Share, Add to calendar, and Remind me.
 *
 * Share and Add to calendar need no node at all — the link is built from the community's own address and
 * the calendar entry from the event in hand — so they are there whatever the node's age. Remind me DOES
 * need the new routes, and a node that does not have them answers 404; the row then removes itself without
 * a word, because a member on an older community should see an event screen that simply has no reminders,
 * not an error about a feature they never asked for.
 *
 * Add to calendar offers a choice between a calendar file (.ics) for any calendar app, and Google Calendar.
 * On Android, the file option writes the .ics to cache, gets a content URI (FileSystem.getContentUriAsync),
 * and starts ACTION_VIEW with type text/calendar and read permission through expo-intent-launcher (which adds
 * a native module for the 1.2.85 native build). If no calendar app answers, it falls back to expo-sharing so
 * the member can still save or share the file, telling them plainly. On iOS, the file option hands the .ics
 * to expo-sharing, which iOS opens straight into "Add to Calendar". Google Calendar opens its template URL
 * on both platforms.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Share, Alert, Linking, Platform, ActivityIndicator, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useStyles, useTheme, type ThemeContextType } from '../app/ThemeContext';
import { useCardShell } from './market-card-shell';

let _intentLauncher: typeof import('expo-intent-launcher') | null | undefined;
async function getIntentLauncher(): Promise<typeof import('expo-intent-launcher') | null> {
    if (_intentLauncher !== undefined) return _intentLauncher;
    try {
        _intentLauncher = await import('expo-intent-launcher');
    } catch {
        _intentLauncher = null;
    }
    return _intentLauncher;
}
import { fetchMemberPreferences, fetchMyEvents, isRouteMissing, setEventReminder } from '../utils/db';
import { eventShareWhen } from '../utils/events';
import {
    DEFAULT_REMINDER_OFFSETS, REMINDER_OFFSETS, REMINDER_PREF_KEY, buildIcs, buildShareText, eventLink, eventNoticesComing,
    googleCalendarUrl, icsFileName, normaliseReminderOffsets, parseReminderOffsets, type EventReminderChoiceRead, type ShareableEvent,
} from '../utils/event-extras';
import { NOTIFY_TRUE_WORDS, notifyRemindersOff, t, tn } from '@beanpool/core';
import { notePhoneChanged, useNotifyPhone } from './useNotifyPhone';
import { Sentence } from './Sentence';
import { ShareButton } from './SharePost';
import { reminderBeforeWords } from './settings/settings-lines';
import { eventLineWords } from './event-lines';

/** One offset on its own ("1 week"), as utils/event-extras.ts reminderOffsetLabel writes it, in the member's language. */
function offsetWords(minutes: number): string {
    switch (minutes) {
        case 10080: return t('1 week');
        case 1440: return t('1 day');
        case 120: return t('2 hours');
        case 60: return t('1 hour');
        case 30: return t('30 minutes');
        default: return tn(minutes, '{n} minutes', '{n} minutes');
    }
}

/**
 * utils/event-extras.ts formatReminderChoice in the member's language, whole sentences: "Off", "1 day before (your
 * default)", "1 week and 2 hours before", "1 week, 1 day and 30 minutes before". English reads exactly as it does.
 */
export function reminderChoiceWords(offsets: number[] | null, fallback: number[] = DEFAULT_REMINDER_OFFSETS): string {
    const clean = normaliseReminderOffsets(offsets ?? fallback);
    let choice: string;
    if (clean.length === 0) choice = t('Off', undefined, 'reminder');
    else if (clean.length === 1) choice = reminderBeforeWords(clean[0]);
    else {
        const parts = clean.map(offsetWords);
        let list = parts[0];
        for (const item of parts.slice(1, -1)) list = t('{list}, {item}', { list, item });
        choice = t('{list} and {last} before', { list, last: parts[parts.length - 1] });
    }
    return offsets === null ? t('{choice} (your default)', { choice }) : choice;
}

/** The event as the share text and the calendar entry need it, from either row shape. */
export function shareableEvent(post: any): ShareableEvent {
    return {
        id: post.id,
        title: post.title || t('Event'),
        startAt: post.eventStartAt ?? post.event_start_at ?? '',
        endAt: post.eventEndAt ?? post.event_end_at ?? null,
        placeName: post.eventPlaceName ?? post.event_place_name ?? null,
        description: post.description || null,
        tz: post.eventTz ?? post.event_tz ?? null,
    };
}

async function anchorOrThrow(): Promise<string> {
    const url = await AsyncStorage.getItem('beanpool_anchor_url');
    if (!url) throw new Error(t('You are currently offline.'));
    return url;
}

/**
 * Two buttons of the event page's quiet row (DESIGN-detail-pages-fable.md §2.4, row 8): 🔗 Share and 📅 Add to calendar,
 * outlined in the neutral border with the body's words. Colour marks the commit (the answer buttons above); these are not one.
 * The page owns the row (EventDetail's quiet row, the chat first): these are its items, and wrap in it by whole buttons.
 */
/** `calendar` false: Share alone, for an event that has ended (core eventPageOffers). */
export function EventShareAndCalendar({ post, calendar = true }: { post: any; calendar?: boolean }) {
    const insets = useSafeAreaInsets();
    const styles = useStyles(makeStyles);
    const shell = useCardShell();
    const btn = [shell.pageButton, styles.btn];
    const btnText = [shell.pageButtonText, styles.btnText];
    const event = shareableEvent(post);
    // Labelled with the place's zone ("Sat 17 Oct, 20:50 Lagos time"), so it is right wherever it is pasted (§4).
    const when = eventShareWhen(post);
    const [choiceOpen, setChoiceOpen] = useState(false);

    const share = async () => {
        try {
            const link = eventLink(await anchorOrThrow(), event.id);
            await Share.share({ message: buildShareText(event, when, link), title: event.title });
        } catch (e: any) {
            Alert.alert(t('Not shared'), e?.message || t('Could not share this event.'));
        }
    };

    const addCalendarFile = async () => {
        try {
            const link = eventLink(await anchorOrThrow(), event.id);
            const path = `${FileSystem.cacheDirectory}${icsFileName(event)}`;
            await FileSystem.writeAsStringAsync(path, buildIcs(event, link), { encoding: FileSystem.EncodingType.UTF8 });
            if (Platform.OS === 'ios') {
                await Sharing.shareAsync(path, { mimeType: 'text/calendar', UTI: 'com.apple.ical.ics', dialogTitle: t('Add to calendar') });
                setChoiceOpen(false);
                return;
            }
            setChoiceOpen(false);
            const launcher = await getIntentLauncher();
            if (!launcher) {
                await Sharing.shareAsync(path, { mimeType: 'text/calendar', dialogTitle: t('Add to calendar') });
                return;
            }
            try {
                const contentUri = await FileSystem.getContentUriAsync(path);
                await launcher.startActivityAsync('android.intent.action.VIEW', {
                    data: contentUri,
                    type: 'text/calendar',
                    flags: 1,
                });
            } catch {
                Alert.alert(t('No calendar app'), t('Nothing on this phone could open a calendar entry.'));
                await Sharing.shareAsync(path, { mimeType: 'text/calendar', dialogTitle: t('Add to calendar') });
            }
        } catch (e: any) {
            setChoiceOpen(false);
            Alert.alert(t('Not added'), e?.message || t('Could not make a calendar entry.'));
        }
    };

    const addGoogleCalendar = async () => {
        setChoiceOpen(false);
        try {
            const link = eventLink(await anchorOrThrow(), event.id);
            const url = googleCalendarUrl(event, link);
            const opened = await Linking.openURL(url).then(() => true).catch(() => false);
            if (!opened) Alert.alert(t('No calendar app'), t('Nothing on this phone could open a calendar entry.'));
        } catch (e: any) {
            Alert.alert(t('Not added'), e?.message || t('Could not make a calendar entry.'));
        }
    };

    return (
        <>
            {/* ONE Share (DESIGN-detail-pages-fable.md §2.5): the members' link, outside the community, Invite and share and
                the ask are the sheet's ways, each with its sentence (components/SharePost.tsx ShareButton). */}
            <ShareButton post={post} onShareMembers={share} accessibilityLabel={t('Share this event')} style={styles.rowItem}
                buttonStyle={btn} textStyle={btnText} oneLine />
            {/* The calendar's choice sheet rides with its button: a Modal takes no room in the row. */}
            {calendar && <View style={styles.rowItem}>
                <Pressable onPress={() => setChoiceOpen(true)} style={btn} accessibilityRole="button" accessibilityLabel={t('Add this event to your calendar')}>
                    <Text style={btnText} numberOfLines={1} maxFontSizeMultiplier={1.3} adjustsFontSizeToFit minimumFontScale={0.7}>{t('📅 Add to calendar')}</Text>
                </Pressable>

                <Modal
                    visible={choiceOpen}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setChoiceOpen(false)}
                    statusBarTranslucent
                >
                    <View style={styles.sheetBackdrop}>
                        <Pressable
                            style={StyleSheet.absoluteFill}
                            onPress={() => setChoiceOpen(false)}
                            accessibilityRole="button"
                            accessibilityLabel={t('Close calendar choices')}
                        />
                        <View style={[styles.sheetCard, { paddingBottom: 16 + insets.bottom }]}>
                            <Text style={styles.sheetTitle} accessibilityRole="header">{t('Add to calendar')}</Text>
                            <Pressable
                                onPress={addCalendarFile}
                                style={({ pressed }) => [styles.sheetItem, pressed && styles.sheetItemPressed]}
                                accessibilityRole="button"
                                accessibilityLabel={t('Calendar file (.ics) for any calendar app')}
                                testID="event-add-calendar-file"
                            >
                                <Text style={styles.sheetItemText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{t('Calendar file (.ics)')}</Text>
                                <Text style={styles.sheetItemSubtext} numberOfLines={1} maxFontSizeMultiplier={1.3}>{t('For any calendar app')}</Text>
                            </Pressable>
                            <Pressable
                                onPress={addGoogleCalendar}
                                style={({ pressed }) => [styles.sheetItem, pressed && styles.sheetItemPressed]}
                                accessibilityRole="button"
                                accessibilityLabel={t('Google Calendar')}
                                testID="event-add-google-calendar"
                            >
                                <Text style={styles.sheetItemText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{t('Google Calendar')}</Text>
                            </Pressable>
                            <Pressable
                                onPress={() => setChoiceOpen(false)}
                                style={({ pressed }) => [styles.sheetCancelBtn, pressed && styles.sheetItemPressed]}
                                accessibilityRole="button"
                                accessibilityLabel={t('Cancel')}
                                testID="event-add-calendar-cancel"
                            >
                                <Text style={styles.sheetCancelText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{t('Cancel')}</Text>
                            </Pressable>
                        </View>
                    </View>
                </Modal>
            </View>}
        </>
    );
}

/** What the page holds of the member's reminder choice for this event (useEventReminderChoice). */
export interface EventReminderChoice extends EventReminderChoiceRead {
    /** The community keeps reminders: a 404 from `/api/events/mine` or from a save takes the whole box away. */
    supported: boolean;
    /** This event's own choice saved (null: back to the default). */
    setOffsets: (next: number[] | null) => void;
    /** A 404 on a save: the community keeps no reminders after all. */
    setUnsupported: () => void;
}

const CHOICE_UNREAD = { supported: true, offsets: null, defaults: DEFAULT_REMINDER_OFFSETS, marketplaceOn: true, known: false };

/**
 * The member's reminder choice for an event they answered: what this event is set to comes from `/api/events/mine`, because
 * that is the one place the contract puts it; the member's default and their Marketplace switch from their preferences. A
 * 404 from the first takes the reminder box away. A member who has just tapped Going may not be in the list yet; they read as
 * "my default", which is exactly what the node will do for them (a new answer starts with no choice of its own).
 *
 * Held by the event page (components/EventDetail.tsx), which draws both the reminder box and the named line under the
 * answer: each says only what the node will send by this choice (utils/event-extras.ts eventNoticesComing), and a choice
 * changed in the box changes both. Read again whenever the member answers after having none; with no answer it is unread.
 * `known` only once both reads have answered: offline, nothing is promised.
 */
export function useEventReminderChoice(postId: string, viewerPublicKey: string | null | undefined, answered: boolean): EventReminderChoice {
    const [choice, setChoice] = useState<EventReminderChoiceRead & { supported: boolean }>(CHOICE_UNREAD);
    useEffect(() => {
        if (!answered) {
            // No answer: no row and no choice of its own; the next answer starts again from the member's default.
            setChoice((c) => (!c.known && c.offsets === null ? c : { ...CHOICE_UNREAD, supported: c.supported }));
            return;
        }
        let cancelled = false;
        (async () => {
            let supported = true;
            let offsets: number[] | null = null;
            let mineRead = false;
            try {
                const mine = await fetchMyEvents();
                const row = mine.find(r => r.postId === postId);
                offsets = row ? parseReminderOffsets(row.reminderOffsets) : null;
                mineRead = true;
            } catch (e) {
                if (isRouteMissing(e)) supported = false;
                // Anything else (offline, a node having a bad minute) leaves the line reading "your default", which is what
                // the node would in fact do; but nothing is promised from it.
            }
            if (cancelled) return;
            if (mineRead) setChoice((c) => ({ ...c, supported, offsets }));
            else if (!supported) setChoice((c) => ({ ...c, supported: false }));
            if (!supported || !viewerPublicKey) return;
            try {
                const prefs = await fetchMemberPreferences(viewerPublicKey);
                if (cancelled) return;
                setChoice((c) => ({
                    ...c,
                    defaults: parseReminderOffsets(prefs?.[REMINDER_PREF_KEY]) ?? DEFAULT_REMINDER_OFFSETS,
                    // Settings' reading of the switch (app/(tabs)/settings.tsx): on unless it says false.
                    marketplaceOn: String(prefs?.notify_marketplace) !== 'false',
                    known: mineRead,
                }));
            } catch {
                // Keep the documented default for the line; it is right for everyone who has not changed it. Unknown, so
                // nothing is promised from it.
            }
        })();
        return () => { cancelled = true; };
    }, [answered, postId, viewerPublicKey]);
    const setOffsets = useCallback((next: number[] | null) => setChoice((c) => ({ ...c, offsets: next })), []);
    const setUnsupported = useCallback(() => setChoice((c) => ({ ...c, supported: false })), []);
    return { ...choice, setOffsets, setUnsupported };
}

interface ReminderProps {
    post: any;
    /** Shown only to someone with an RSVP; the host gets no RSVP buttons, so they get no reminders either. */
    myRsvp: 'going' | 'interested' | null | undefined;
    /** Whose phone the true line's Turn on turns on. */
    viewerPublicKey?: string | null;
    /** The member's choice for this event, held by the page (useEventReminderChoice), so the line can say which it is. */
    choice: EventReminderChoice;
}

/**
 * "Remind me": the choice that applies to this event, and a way to change it or hand it back to the
 * member's default (read by useEventReminderChoice, held by the page).
 *
 * While this phone can't notify (core's notifyRemindersOff: it could have notifications and doesn't allow them) and a
 * reminder is still to come for this member (utils/event-extras.ts eventNoticesComing, the node's own rule: an event still
 * on, a moment still ahead, their Marketplace switch on), the line is the true one instead (DESIGN-notify-and-backup-asks-fable-amend2.md §6,
 * slice N2b): "⏰ Reminders need notifications on." [Turn on]. Not a soft ask but the state of something they asked for, so it
 * shows every time, after a "Later" and after the phone's "no" alike. Its Turn on is the shared one
 * (utils/notification-permission.ts turnOnNotifications): the phone's own pop-up where it can still show it, else the one
 * line before the phone's settings. The line goes once the phone allows them, and is never drawn where no reminder is coming
 * (an event today past its day-before moment, a choice of none, the Marketplace switch off, an event cancelled, removed,
 * hidden or ended, which the node reminds no one about): there turning notifications on
 * would bring nothing, so the box is Remind me as it was, with its Change.
 */
export function EventReminder({ post, myRsvp, viewerPublicKey, choice }: ReminderProps) {
    const styles = useStyles(makeStyles);
    const { colors } = useTheme();
    // A box on the page (the style box's page box): the line is its own label.
    const shell = useCardShell();
    const { supported, offsets, defaults, setOffsets, setUnsupported } = choice;
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<number[]>([]);
    const [saving, setSaving] = useState(false);
    // A reminder still to come by the node's own rule: only then can turning notifications on bring one.
    // The event's own state goes in whole (cancelled, removed, not active, hidden, ended: utils/event-extras.ts eventStillOn).
    const reminderComing = eventNoticesComing({ answer: myRsvp, event: post, choice, nowMs: Date.now() }).reminders.length > 0;
    // The phone's own answer, for the true line; null until read (the line reads as it always did until then). Read only
    // while the true line could be drawn: a reminder still to come for a member Going or Interested.
    const phone = useNotifyPhone(!!myRsvp && supported && reminderComing);
    const remindersOff = reminderComing && notifyRemindersOff(phone);
    const [turningOn, setTurningOn] = useState(false);
    const turnOn = async () => {
        if (turningOn) return;
        setTurningOn(true);
        try {
            await (await import('../utils/notification-permission')).turnOnNotifications(viewerPublicKey);
        } catch {
            // Nothing changed: the line stays true as it is.
        } finally {
            setTurningOn(false);
            notePhoneChanged();
        }
    };

    if (!supported || !myRsvp) return null;

    const save = async (next: number[] | null) => {
        setSaving(true);
        try {
            const cleaned = next === null ? null : normaliseReminderOffsets(next);
            await setEventReminder(post.id, cleaned);
            setOffsets(cleaned);
            setOpen(false);
        } catch (e: any) {
            if (isRouteMissing(e)) {
                setUnsupported();
                return;
            }
            Alert.alert(t('Reminder not saved'), e?.message ? eventLineWords(e.message) : t('Could not reach the node.'));
        } finally {
            setSaving(false);
        }
    };

    if (remindersOff) {
        return (
            <View style={[shell.pageBox, styles.reminderBox]} testID="event-reminder-box">
                <View style={styles.reminderHeadRow} testID="event-reminders-off">
                    <Text style={styles.reminderLine} numberOfLines={3}>{t(NOTIFY_TRUE_WORDS.reminders)}</Text>
                    <Pressable
                        onPress={turnOn}
                        disabled={turningOn}
                        style={styles.smallBtn}
                        accessibilityRole="button"
                        accessibilityLabel={t('Turn on')}
                        accessibilityState={{ busy: turningOn, disabled: turningOn }}
                        testID="event-reminders-turn-on"
                    >
                        <Text style={styles.smallBtnText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{t('Turn on')}</Text>
                    </Pressable>
                </View>
            </View>
        );
    }

    return (
        <View style={[shell.pageBox, styles.reminderBox]} testID="event-reminder-box">
            <View style={styles.reminderHeadRow}>
                <Text style={styles.reminderLine} numberOfLines={3}>
                    <Sentence text={t('⏰ Remind me: {choice}')} parts={{ choice: <Text style={styles.reminderChoice}>{reminderChoiceWords(offsets, defaults)}</Text> }} />
                </Text>
                <Pressable
                    onPress={() => { if (!open) setDraft(offsets ?? defaults); setOpen(o => !o); }}
                    style={styles.smallBtn}
                    accessibilityRole="button"
                    accessibilityLabel={open ? t('Close reminder choices') : t('Change the reminder for this event')}
                    accessibilityState={{ expanded: open }}
                >
                    <Text style={styles.smallBtnText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{open ? t('Close') : t('Change')}</Text>
                </Pressable>
            </View>

            {open && (
                <View>
                    <Text style={styles.reminderHint}>{t('Tell me before it starts. With none ticked you get no reminder for this event.')}</Text>
                    {REMINDER_OFFSETS.map(minutes => {
                        const on = draft.includes(minutes);
                        return (
                            <Pressable
                                key={minutes}
                                onPress={() => setDraft(d => (on ? d.filter(m => m !== minutes) : [...d, minutes]))}
                                style={styles.tickRow}
                                accessibilityRole="checkbox"
                                accessibilityLabel={reminderBeforeWords(minutes)}
                                accessibilityState={{ checked: on }}
                            >
                                <View style={[styles.tickBox, on && styles.tickBoxOn]}>
                                    {on && <Text style={styles.tickMark}>✓</Text>}
                                </View>
                                <Text style={styles.tickLabel} numberOfLines={2}>{reminderBeforeWords(minutes)}</Text>
                            </Pressable>
                        );
                    })}
                    <Pressable
                        onPress={() => save(draft)}
                        disabled={saving}
                        style={styles.saveBtn}
                        accessibilityRole="button"
                        accessibilityLabel={saving ? t('Saving reminder for this event...') : t('Save for this event')}
                        accessibilityState={{ busy: saving, disabled: saving }}
                    >
                        {saving ? <ActivityIndicator size="small" color={colors.event.on} /> : <Text style={styles.saveBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Save for this event')}</Text>}
                    </Pressable>
                    {offsets !== null && (
                        <Pressable
                            onPress={() => save(null)}
                            disabled={saving}
                            style={styles.resetBtn}
                            accessibilityRole="button"
                            accessibilityLabel={t('Use my default reminder for this event')}
                        >
                            <Text style={styles.resetBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Use my default')}</Text>
                        </Pressable>
                    )}
                </View>
            )}
        </View>
    );
}

const makeStyles = ({ colors }: ThemeContextType) =>
    StyleSheet.create({
        // An item of the page's quiet row (EventDetail), which lines its items up from the top: a note under Share (an ask taken) never
        // stretches Add to calendar beside it.
        // Sized to its label and growing to share the line, never shrunk under it: at 320 dp and 1.3x text "📅 Add to calendar"
        // needs more than half the row, so it takes a line of its own rather than ellipsize (the answer buttons' rule).
        rowItem: { flexGrow: 1, flexBasis: 'auto', flexShrink: 0, maxWidth: '100%' },
        // The quiet outline (§2.7): the strong border, the card ground, the body's words. The page button's height and corners.
        btn: { borderWidth: 1.5, borderColor: colors.border.strong, paddingHorizontal: 8, backgroundColor: colors.surface.card },
        btnText: { color: colors.text.body },
        // The page box pads 12 all round; the line's own button (48 tall) holds the head row's height.
        reminderBox: { paddingVertical: 4, marginBottom: 16 },
        reminderHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
        reminderLine: { flex: 1, flexBasis: 150, fontSize: 14, color: colors.text.body },
        reminderChoice: { fontWeight: '800', color: colors.text.heading },
        reminderHint: { fontSize: 13, color: colors.text.secondary, marginTop: 8 },
        smallBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8, flexShrink: 0 },
        smallBtnText: { fontSize: 14, fontWeight: '700', color: colors.event.ink },
        tickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
        tickBox: {
            width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.event.ink,
            alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        },
        tickBoxOn: { backgroundColor: colors.event.fill, borderColor: colors.event.fill },
        tickMark: { color: colors.event.on, fontSize: 14, fontWeight: '900', lineHeight: 16 },
        tickLabel: { flex: 1, fontSize: 15, color: colors.text.body },
        saveBtn: {
            minHeight: 48, borderRadius: 12, backgroundColor: colors.event.fill, alignItems: 'center',
            justifyContent: 'center', marginTop: 8, paddingHorizontal: 12,
        },
        saveBtnText: { fontSize: 15, fontWeight: '800', color: colors.event.on },
        resetBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
        resetBtnText: { fontSize: 15, fontWeight: '700', color: colors.event.ink },
        sheetBackdrop: {
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'flex-end',
        },
        sheetCard: {
            backgroundColor: colors.surface.card,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            paddingTop: 16,
            paddingHorizontal: 16,
        },
        sheetTitle: {
            fontSize: 16,
            fontWeight: '800',
            color: colors.text.heading,
            marginBottom: 12,
            paddingHorizontal: 4,
        },
        sheetItem: {
            minHeight: 52,
            justifyContent: 'center',
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border.default,
            marginBottom: 8,
            backgroundColor: colors.surface.card,
        },
        sheetItemPressed: {
            backgroundColor: colors.surface.subtle,
        },
        sheetItemText: {
            fontSize: 15,
            fontWeight: '700',
            color: colors.text.heading,
        },
        sheetItemSubtext: {
            fontSize: 13,
            fontWeight: '500',
            color: colors.text.secondary,
            marginTop: 2,
        },
        sheetCancelBtn: {
            minHeight: 48,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 12,
            marginTop: 4,
        },
        sheetCancelText: {
            fontSize: 15,
            fontWeight: '700',
            color: colors.event.ink,
        },
    });
