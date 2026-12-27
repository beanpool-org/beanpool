import React from 'react';
import { View, Text, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { t, type ChatSide, type ChatSideEntry } from '@beanpool/core';
import { useStyles } from '../app/ThemeContext';
import { isSmallScreen } from '../utils/small-screen';
import { SWITCH_LABEL_MIN_SCALE, switchLines } from '../utils/switch-label';

/**
 * The Chat tab's top where this community's forum is on (slice T0; DESIGN-forums-messaging-joint-fable.md §2.1): Chats ·
 * Forum, in the place of the big "Chat" title (core chatSides). Two tabs across, WhatsApp's top tabs: the side shown is
 * underlined, the other reads in the quieter colour. Drawn by app/(tabs)/chats.tsx above Messages · Groups · People, and
 * above the Forum's pane (components/forum/ForumPane.tsx).
 *
 * **No height added** with today's words. The title it replaces is PAGE_TITLE_TOP + its 36 dp line + the gap under it. On a
 * small screen (utils/small-screen.ts) that is 44 dp at any text size, so this row is its 44 dp touch row and no margin, the
 * underline lifted FRAME_SWITCH_BOTTOM inside it to keep the air above what follows. Otherwise the title is 48 dp (58.8 with
 * text at 1.3x: the line scales, capped there) and this row the touch row plus FRAME_SWITCH_BOTTOM, 48 dp. Its words are
 * capped at 1.3x too (utils/__tests__/chat-frame-render.test.ts holds both, at several screen sizes). A name too long for its
 * half that has a space wraps to two lines, and the row grows, before it shrinks by 15 % at most (utils/switch-label.ts); no
 * language's name needs that today.
 */
export const FRAME_SWITCH_ROW = 44;
export const FRAME_SWITCH_BOTTOM = 4;
const LABEL_SIZE = 17;
const LABEL_LINE = 22;

export function ChatFrameSwitch({ sides, side, onChange, testID }: {
    sides: ReadonlyArray<ChatSideEntry>;
    side: ChatSide;
    onChange: (side: ChatSide) => void;
    /** e2e selector (the Maestro smoke flow finds the Chat tab's top by it, title or switch). */
    testID?: string;
}) {
    const { width, fontScale } = useWindowDimensions();
    const small = isSmallScreen(width, fontScale);
    const styles = useStyles(({ colors }) => StyleSheet.create({
        bar: {
            flexDirection: 'row',
            marginHorizontal: 16,
        },
        tab: {
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: FRAME_SWITCH_ROW,
            paddingVertical: 6,
            paddingHorizontal: 8,
        },
        label: { fontSize: LABEL_SIZE, lineHeight: LABEL_LINE, fontWeight: '700', color: colors.text.secondary },
        labelActive: { color: colors.text.heading, fontWeight: '800' },
        // Inside the row's 44 dp, at its foot: the side shown.
        underline: { position: 'absolute', left: 8, right: 8, height: 3, borderRadius: 2, backgroundColor: colors.accent.fill },
    }));
    return (
        <View style={[styles.bar, { marginBottom: small ? 0 : FRAME_SWITCH_BOTTOM }]} accessibilityRole="tablist" accessibilityLabel={t('Chat')} testID={testID}>
            {sides.map((entry) => {
                const active = entry.id === side;
                return (
                    <Pressable
                        key={entry.id}
                        testID={`chat-side-${entry.id}`}
                        onPress={() => { if (!active) onChange(entry.id); }}
                        style={styles.tab}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={t(entry.label)}
                    >
                        {/* Half the row each: a longer name wraps to two lines, then shrinks 15 % at most (utils/switch-label.ts). */}
                        <Text
                            style={[styles.label, active && styles.labelActive, { textAlign: 'center' }]}
                            numberOfLines={switchLines(t(entry.label))}
                            adjustsFontSizeToFit
                            minimumFontScale={SWITCH_LABEL_MIN_SCALE}
                            maxFontSizeMultiplier={1.3}
                        >
                            {t(entry.label)}
                        </Text>
                        {active && <View style={[styles.underline, { bottom: small ? FRAME_SWITCH_BOTTOM : 0 }]} pointerEvents="none" />}
                    </Pressable>
                );
            })}
        </View>
    );
}
