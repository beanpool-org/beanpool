/**
 * The two strips above the message box — "Replying to Ana" and "Editing message" — and the ⋮ sheet.
 *
 * All three were one-screen-only before: the banners belonged to the DM screen, the sheet to the group
 * chat. Both chats now carry both.
 */

import React from 'react';
import { View, Text, Pressable, Modal } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../app/ThemeContext';
import { SheetBackdrop } from '../SheetBackdrop';
import type { ChatStyles } from './styles';
import { t, word, type WordKey } from '@beanpool/core';

interface BannerProps {
    styles: ChatStyles;
    /** "You", or the other person's name. */
    author: string;
    /** One line of the message being replied to or edited. */
    text: string;
    onCancel: () => void;
}

export function ChatReplyBanner({ styles, author, text, note, onCancel }: BannerProps & { note?: string | null }) {
    const { colors } = useTheme();
    return (
        <View style={styles.replyPreviewContainer}>
            <View style={styles.replyPreviewBar}>
                <View style={{ flex: 1, borderLeftWidth: 3, borderLeftColor: colors.accent.primary, paddingLeft: 8 }}>
                    <Text style={styles.replyPreviewAuthor}>{t('Replying to {name}', { name: author })}</Text>
                    <Text style={styles.replyPreviewText} numberOfLines={1}>{text}</Text>
                    {note ? <Text style={[styles.replyPreviewText, { fontStyle: 'italic', fontSize: 11 }]}>⚠️ {note}</Text> : null}
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t('Cancel reply')} onPress={onCancel} style={styles.replyPreviewClose}>
                    <MaterialCommunityIcons name="close" size={20} color={colors.text.secondary} />
                </Pressable>
            </View>
        </View>
    );
}

export function ChatEditBanner({ styles, text, onCancel }: Omit<BannerProps, 'author'>) {
    const { colors } = useTheme();
    return (
        <View style={styles.replyPreviewContainer}>
            <View style={styles.replyPreviewBar}>
                <View style={{ flex: 1, borderLeftWidth: 3, borderLeftColor: colors.brand.primary, paddingLeft: 8 }}>
                    <Text style={[styles.replyPreviewAuthor, { color: colors.brand.primary }]}>{t('Editing message')}</Text>
                    <Text style={styles.replyPreviewText} numberOfLines={1}>{text}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t('Cancel edit')} onPress={onCancel} style={styles.replyPreviewClose}>
                    <MaterialCommunityIcons name="close" size={20} color={colors.text.secondary} />
                </Pressable>
            </View>
        </View>
    );
}

export interface ChatMenuItem {
    icon: string;
    label: string;
    onPress: () => void;
    hidden?: boolean;
}

/** The mute choices, in the one wording every chat uses: word() keys, shown through t(). */
export const MUTE_CHOICES: Array<{ key: '8h' | '1w' | 'always'; label: WordKey }> = [
    { key: '8h', label: word('For 8 hours') },
    { key: '1w', label: word('For a week') },
    { key: 'always', label: word('Always', 'mute for') },
];

interface SheetProps {
    styles: ChatStyles;
    menuOpen: boolean;
    muteOpen: boolean;
    title: string;
    items: ChatMenuItem[];
    /** Shown under the mute choices, e.g. "@mentions still reach you." */
    muteHint?: string | null;
    onClose: () => void;
    onPickMute: (duration: '8h' | '1w' | 'always') => void;
    bottomInset: number;
    /** The sheet has gone (iOS): the moment a row that opens another Modal may open it (utils/screen-presented.ts useAfterDismiss). */
    onDismiss?: () => void;
}

/** A small sheet, not a popover: the rows are full-width 56dp targets at 320dp. */
export function ChatMenuSheet({ styles, menuOpen, muteOpen, title, items, muteHint, onClose, onPickMute, bottomInset, onDismiss }: SheetProps) {
    const { colors } = useTheme();
    return (
        <Modal visible={menuOpen || muteOpen} transparent animationType="fade" onRequestClose={onClose} onDismiss={onDismiss}>
            <View style={styles.menuBackdrop}>
                <SheetBackdrop onPress={onClose} label={t('Close menu')} />
                <View style={[styles.menuSheet, { paddingBottom: Math.max(bottomInset, 12) }]}>
                    <Text style={styles.menuTitle} numberOfLines={1}>{muteOpen ? t('Mute notifications') : title}</Text>
                    {muteOpen ? (
                        <>
                            {MUTE_CHOICES.map(c => (
                                <Pressable key={c.key} style={styles.menuRow} onPress={() => onPickMute(c.key)} accessibilityRole="button">
                                    <Text style={styles.menuLabel}>{t(c.label)}</Text>
                                </Pressable>
                            ))}
                            {!!muteHint && <Text style={styles.menuHint}>{muteHint}</Text>}
                        </>
                    ) : items.filter(m => !m.hidden).map(m => (
                        <Pressable key={m.label} style={styles.menuRow} onPress={m.onPress} accessibilityRole="button">
                            <MaterialCommunityIcons name={m.icon as any} size={22} color={colors.text.body} />
                            {/* Two lines, not one: a longer language's label wraps at 320dp with 1.3× text instead of being cut. */}
                            <Text style={styles.menuLabel} numberOfLines={2}>{m.label}</Text>
                        </Pressable>
                    ))}
                </View>
            </View>
        </Modal>
    );
}
