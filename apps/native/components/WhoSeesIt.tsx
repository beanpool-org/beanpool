/**
 * Who sees it: the one row that says who a new post is for, on the Offer / Need form (app/new-listing.tsx), the poll form
 * (NewPollModal) and the event form (NewEventModal). DESIGN-market-small-screens-2612 §5.4; the web's row is MapPage's.
 *
 * The rule is core's (post-audience.ts): the post goes to exactly the audience the row showed. A form sends
 * `who.audience` and nothing it worked out itself, and sends nothing while `who.held`: the post is for a group that isn't one
 * the member can post to now, and the row asks. Drawn only for a member in a group; everyone else posts to Everyone.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AUDIENCE_WORDS, audienceOfGroup, EVERYONE, groupNameShown, groupsToPostTo, mustAskAudience, sameAudience, t, type PostAudience } from '@beanpool/core';
import { useStyles } from '../app/ThemeContext';
import { fetchGroups } from '../utils/db';

/** The group whose own page opened the form, by the name that page showed. */
export interface GroupDoor { id: string; name: string }
export interface GroupToPostTo extends GroupDoor { convenor: boolean }

export interface WhoSeesIt {
    audience: PostAudience;
    /** The row asks: nothing may be sent until the member picks. */
    held: boolean;
    /** The group it is for, as the row names it; null for Everyone, and while the row asks. */
    groupName: string | null;
    groups: readonly GroupToPostTo[];
    /** The list has answered, or couldn't be read: only then does the row say why it asks. */
    known: boolean;
    /** The community couldn't be asked: "Try again" beside the question. */
    failed: boolean;
    /** Something to show: a group to pick, a question, or the member's answer to one. */
    shown: boolean;
    /** The member's own choice. */
    choose: (next: PostAudience) => void;
    /** The form's own change: what it holds now was written for `next` (a draft put back, a copy). */
    put: (next: PostAudience) => void;
    /** A new post: for the group whose page opened the form, else Everyone. */
    fresh: () => void;
    /** The list, asked again: after "Try again", and after the node refused a group's post. */
    reload: () => void;
}

/** One form's audience. `open`: the form is up, so the member's groups are asked for. */
export function useWhoSeesIt(open: boolean, me: string | undefined, door: GroupDoor | null = null): WhoSeesIt {
    const first = door ? audienceOfGroup(door.id) : EVERYONE;
    const [audience, setAudience] = useState<PostAudience>(first);
    const [answered, setAnswered] = useState(false);
    const [read, setRead] = useState<GroupToPostTo[] | null>(null);
    const [failed, setFailed] = useState(false);
    const asked = useRef(0);
    const reload = useCallback(() => {
        if (!me) return;
        const turn = ++asked.current;
        // The community couldn't be asked: the list is the copy this phone keeps, so what it lacks may still be there.
        let kept = false;
        setFailed(false);
        fetchGroups({ memberPubkey: me }, { onStale: () => { kept = true; } }).then(
            (list) => {
                if (turn !== asked.current) return;
                setRead(groupsToPostTo(list).map((g) => ({ id: g.id, name: groupNameShown(g), convenor: g.viewerRole === 'convenor' })));
                setFailed(kept);
            },
            () => { if (turn === asked.current) setFailed(true); },
        );
    }, [me]);
    useEffect(() => { if (open) reload(); }, [open, reload]);
    // Until the community answers, the group whose page this came from is one of them.
    const groups = read && (!failed || !door || read.some((g) => g.id === door.id)) ? read : [...(read ?? []), ...(door ? [{ ...door, convenor: false }] : [])];
    const held = mustAskAudience(audience, groups);
    const put = (next: PostAudience) => { setAnswered(false); setAudience(next); };
    return {
        audience, held, groups, failed,
        groupName: audience.scope === 'group' ? groups.find((g) => g.id === audience.groupId)?.name ?? null : null,
        known: read !== null || failed,
        shown: groups.length > 0 || held || answered,
        choose: (next) => { if (held) setAnswered(true); setAudience(next); },
        put,
        fresh: () => put(first),
        reload,
    };
}

/** The row, its choices under it once tapped, and why it asks. `everyoneOnly`: why no group can be picked (an enterprise hosts). */
export function WhoSeesItRow({ who, everyoneOnly, reveal }: { who: WhoSeesIt; everyoneOnly?: string; reveal?: (view: View | null) => void }) {
    const styles = useStyles(makeStyles);
    const [open, setOpen] = useState(false);
    // The form's `reveal` (useKeepCaretVisible): the row ends each form, so its choices open below what the form shows.
    const wrap = useRef<View>(null);
    if (!who.shown) return null;
    const value = who.held ? (who.known ? t(AUDIENCE_WORDS.ask) : '…') : who.groupName ?? t(AUDIENCE_WORDS.everyone);
    const option = (id: string, label: string, next: PostAudience) => {
        const selected = !who.held && sameAudience(who.audience, next);
        return (
            <Pressable
                key={id}
                testID={`who-sees-it-${id}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={label}
                style={styles.option}
                onPress={() => { who.choose(next); setOpen(false); }}
            >
                <Text style={[styles.optionText, selected && styles.optionTextOn]}>{label}</Text>
                {selected && <Text style={styles.optionTextOn}>✓</Text>}
            </Pressable>
        );
    };
    return (
        <View style={styles.wrap} testID="who-sees-it" ref={wrap}>
            <Pressable
                testID="who-sees-it-row"
                accessibilityRole="button"
                accessibilityLabel={t(AUDIENCE_WORDS.label)}
                accessibilityValue={{ text: value }}
                accessibilityState={{ expanded: open }}
                style={styles.row}
                onPress={() => setOpen((v) => !v)}
            >
                <Text style={styles.label}>{t(AUDIENCE_WORDS.label)}</Text>
                <Text style={styles.value}><Text testID="who-sees-it-value">{value}</Text> {open ? '▴' : '▾'}</Text>
            </Pressable>
            {open && (
                <View style={styles.options} accessibilityRole="radiogroup" onLayout={() => reveal?.(wrap.current)}>
                    {option('everyone', t(AUDIENCE_WORDS.everyone), EVERYONE)}
                    {!everyoneOnly && who.groups.map((g) => option(g.id, g.name, audienceOfGroup(g.id)))}
                </View>
            )}
            {!!everyoneOnly && <Text style={styles.note}>{everyoneOnly}</Text>}
            {who.held && who.known && (
                <View style={styles.asks} testID="who-sees-it-asks">
                    <Text style={styles.asksText} accessibilityLiveRegion="polite">{t(AUDIENCE_WORDS.held)}</Text>
                    {who.failed && (
                        <Pressable accessibilityRole="button" onPress={who.reload} style={styles.again}>
                            <Text style={[styles.asksText, styles.againText]}>{t('Try again')}</Text>
                        </Pressable>
                    )}
                </View>
            )}
        </View>
    );
}

const makeStyles = ({ colors }: Parameters<Parameters<typeof useStyles>[0]>[0]) => StyleSheet.create({
    wrap: { marginTop: 8, marginBottom: 8 },
    row: {
        flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, minHeight: 48,
        paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.app,
    },
    label: { fontSize: 14, fontWeight: '600', color: colors.text.secondary },
    value: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: colors.text.heading },
    options: { marginTop: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.app },
    option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, paddingVertical: 8, paddingHorizontal: 12 },
    optionText: { flexShrink: 1, fontSize: 15, color: colors.text.body },
    optionTextOn: { fontSize: 15, fontWeight: '800', color: colors.brand.primary },
    note: { marginTop: 6, fontSize: 13, lineHeight: 18, color: colors.text.secondary },
    asks: { marginTop: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.feedback.warning.border, backgroundColor: colors.feedback.warning.bg },
    asksText: { fontSize: 14, lineHeight: 20, color: colors.feedback.warning.fg },
    again: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    againText: { fontWeight: '800', textDecorationLine: 'underline' },
});
