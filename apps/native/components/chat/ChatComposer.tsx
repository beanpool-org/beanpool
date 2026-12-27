/**
 * The message box, tuned for Android, now shared by every chat.
 *
 * Everything in here was paid for in field reports on the DM screen (2026-07-18) and must not be softened:
 *
 *  - The text that gets SENT comes from a ref written synchronously in onChangeText, never from state.
 *    State reaches the press handler through a render closure, and renders commit late whenever the JS
 *    thread is busy — reading state at press time sent a stale prefix of the box ("Go test your core
 *    business" went out as "Go test your", on two devices).
 *  - The box is UNCONTROLLED. A controlled value re-rendered on every keystroke and fought the IME.
 *  - JS owns the height: Android's multiline TextInput grows on keystrokes but never shrinks after a
 *    programmatic clear until the next real keystroke, so the box stayed tall after a send.
 *  - `inputRef.clear()` can be silently DROPPED (Android's ReactEditText skips stale-counted updates), so
 *    a clear sweep re-clears — but only on positive evidence that the residue is a dropped-clear echo.
 *    See scheduleClearSweep for the three designs that failed before this one.
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../app/ThemeContext';
import { CHAT_INPUT_MAX_HEIGHT, CHAT_INPUT_MIN_HEIGHT, CHAT_INPUT_V_PADDING, type ChatStyles } from './styles';
import { t } from '@beanpool/core';
import { VoiceRecorderHost, type VoiceRecorderParts, type VoiceSend } from './VoiceRecorder';
import { newVoiceAudioOwner } from '../../utils/voice-audio';
import { chatFieldCap } from '../../utils/chat-column-fit';

export interface ChatComposerHandle {
    /** Put text in the box and in both mirrors — the way an Edit fills it. */
    setText: (text: string) => void;
    /** Empty the box, both mirrors and the height. */
    reset: () => void;
    focus: () => void;
    /** What would be sent right now, trimmed. */
    currentText: () => string;
}

interface Props {
    styles: ChatStyles;
    /** Called with the box's text. The box is already cleared; throw and the screen tells the member. */
    onSend: (text: string) => void | Promise<void>;
    placeholder: string;
    accessibilityLabel: string;
    /** The DM's photo button; nothing in a node-readable chat, where the node refuses images. */
    leading?: React.ReactNode;
    /**
     * A locked group chat's photo button (DESIGN-group-chat-photos-fable.md §5 S3): 48 × 48 before the box, never shrinking
     * it or Send at 320 dp and 1.3× text. Absent, no button.
     */
    onAttach?: () => void;
    /** A photo waiting to go, shown above the box: Send sends it with the box's words as its caption, or with none. */
    attachment?: React.ReactNode;
    /** The honest line about who can read this chat, above the box. */
    notice?: string | null;
    /** A spinner on the send button while the node is being waited on (node-readable chats). */
    busy?: boolean;
    disabled?: boolean;
    /**
     * Asked once, synchronously, BEFORE the box is emptied. A screen with a guard of its own (the DM's
     * "an image is already going out") answers false here rather than dropping the text in onSend — the
     * box is cleared before onSend is awaited, so a refusal after that point loses what was typed.
     */
    canSend?: () => boolean;
    maxLength?: number;
    bottomPadding: number;
    /**
     * The most the composer may take (the DM's column, utils/chat-column-fit: the room less the Editing or Replying to
     * banner). Past it the field stops growing and scrolls within itself, never under its one line, so the banner over the
     * box stays whole while typing (deciding review of #3283 at f4bbcfa4, finding 1). Absent, the field grows to
     * CHAT_INPUT_MAX_HEIGHT as it always has.
     */
    maxHeight?: number;
    /**
     * Voice messages (DESIGN-cross-chat-voice-fable.md §5.3, slice V3): with the box empty and no photo waiting, Send becomes a
     * microphone; while a recording runs or waits, it takes the box's place. Absent (an event's or enterprise's chat, a
     * request), no microphone. Each recording comes with its one line id, the same on every try of it. Throw and the recorder
     * keeps the recording and says the voice message wasn't sent (VoiceNotSentError: the screen already said why).
     */
    onVoice?: VoiceSend;
    /**
     * The chat screen's owner of its audio holds (utils/voice-audio.ts newVoiceAudioOwner), the one its VoicePlaybackProvider
     * has, so a recording waiting here holds that chat's player and no other. Absent: the composer's own.
     */
    voiceOwner?: string;
}

export const ChatComposer = forwardRef<ChatComposerHandle, Props>(function ChatComposer(
    { styles, onSend, placeholder, accessibilityLabel, leading, onAttach, attachment, notice, busy, disabled, maxLength, canSend: canSendNow, bottomPadding, maxHeight, onVoice, voiceOwner }, ref,
) {
    const { colors } = useTheme();
    const inputRef = useRef<TextInput>(null);
    const [draft, setDraft] = useState('');
    const [inputHeight, setInputHeight] = useState(CHAT_INPUT_MIN_HEIGHT);
    // Under a maxHeight: the composer's frame (all of it but the field: padding, border, a line over the field), measured,
    // and the field shown at most what that room leaves. inputHeight stays the text's own height, so the field grows back
    // without a keystroke when the room returns.
    const [frame, setFrame] = useState(0);
    const fieldHeight = Math.min(inputHeight, chatFieldCap(maxHeight, frame));
    const sendingRef = useRef(false);

    // Mirror of the native input's text for SEND LOGIC — see the note at the top of this file.
    const draftRef = useRef('');
    // Counts draft writes so the clear sweep can tell a dropped-clear echo (one write carrying the full
    // sent text) from the member re-typing the same text (one write per keystroke).
    const draftWritesRef = useRef(0);
    const updateDraft = (text: string) => {
        draftWritesRef.current += 1;
        draftRef.current = text;
        setDraft(text);
    };

    const resetInputBox = () => {
        updateDraft('');
        inputRef.current?.clear();
        setInputHeight(CHAT_INPUT_MIN_HEIGHT);
    };

    // Field history (2026-07-18, keep for context — three designs failed before this):
    //  v1.1.79  no sweep: stuck box + dead button.
    //  v1.1.80  sweep gated on OBSERVING the pending event drain back within 600ms: never fired — the drain
    //           can take seconds under JS-thread blocks.
    //  v1.1.81  added unconditional rungs: rescued the stuck box but acted BLINDLY while the member typed
    //           the next message before their keystrokes drained — squishing the growing box ("glitching").
    //
    // Current design: act only on POSITIVE EVIDENCE. A dropped clear always leaves its rejected-count event
    // in flight, and in-flight events always drain eventually — so wait for the drain: when the residue
    // equals the just-sent text and it arrived as EXACTLY ONE write (the echo signature; human re-typing is
    // one write per keystroke), re-clear — that retry carries a current event count and sticks. Rungs spread
    // to 6s to outlast multi-second JS blocks (2.4s observed).
    const clearSweepTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const scheduleClearSweep = (sentText: string) => {
        if (!sentText) return;
        const writesBaseline = draftWritesRef.current;
        clearSweepTimersRef.current.forEach(clearTimeout);
        clearSweepTimersRef.current = [400, 1200, 3000, 6000].map(ms => setTimeout(() => {
            if (draftWritesRef.current - writesBaseline === 1 && draftRef.current.trim() === sentText) {
                console.log(`[Chat] clear sweep: re-clearing dropped-clear residue at ${ms}ms`);
                resetInputBox();
            }
        }, ms));
    };
    useEffect(() => () => clearSweepTimersRef.current.forEach(clearTimeout), []);

    useImperativeHandle(ref, () => ({
        setText: (text: string) => {
            // A draft the screen puts back on purpose (Edit on the message just sent, a refused send's text) is one
            // write of exactly the sent text: the echo signature. Cancel the pending sweep, or it empties the box.
            clearSweepTimersRef.current.forEach(clearTimeout);
            clearSweepTimersRef.current = [];
            updateDraft(text);
            // Uncontrolled input: push the text into the native field explicitly. The height follows from
            // the native onContentSizeChange the assignment triggers.
            inputRef.current?.setNativeProps({ text });
        },
        reset: () => {
            const prior = draftRef.current.trim();
            resetInputBox();
            scheduleClearSweep(prior);
        },
        focus: () => {
            const box = inputRef.current;
            // Android 8 leaves the cursor in the box when the keyboard is closed, and focus() on a box that has it does
            // nothing: it lets go first, so the keyboard comes up.
            if (box?.isFocused()) box.blur();
            box?.focus();
        },
        currentText: () => draftRef.current.trim(),
    }));

    const handleSend = async () => {
        // Guard and payload both come from draftRef, never `draft` state. Guarding on state made the button
        // silently swallow presses whenever state lagged the box (the "chat locked up" report).
        const text = draftRef.current.trim();
        // A waiting photo goes with no words too: its caption is optional.
        if ((!text && !attachment) || disabled || sendingRef.current) return;
        if (canSendNow && !canSendNow()) return; // asked before the box is emptied — see the prop's note
        sendingRef.current = true;
        try {
            resetInputBox();
            scheduleClearSweep(text);
            await onSend(text);
        } finally {
            sendingRef.current = false;
        }
    };

    const canSend = (draft.trim().length > 0 || !!attachment) && !disabled && !busy;
    // The microphone in Send's place: the box empty, no photo waiting, nothing being waited on.
    const micInsteadOfSend = !!onVoice && !draft.trim() && !attachment && !busy;
    // Once this chat has had the microphone, its recorder stays mounted when onVoice goes for a while (an Edit, a photo
    // waiting): with onVoice absent the microphone isn't shown and a hold is refused; a recording already running goes to the
    // last onVoice given. The recorder is a leaf (VoiceRecorderHost) that hands its parts up: the tree below is the same
    // element from the first render, so the box, which is uncontrolled, is never remounted and never drops its words when the
    // microphone arrives (in a DM that is when the conversation row or the node's answer comes in; PR #3112 review).
    const lastOnVoice = useRef<VoiceSend | null>(null);
    if (onVoice) lastOnVoice.current = onVoice;
    const sendVoice = useCallback<VoiceSend>((voice, lineId) => lastOnVoice.current!(voice, lineId), []);
    const [ownVoiceOwner] = useState(() => newVoiceAudioOwner('composer'));
    const [voice, setVoice] = useState<VoiceRecorderParts | null>(null);

    return (
        <View onLayout={maxHeight === undefined ? undefined : (e) => {
            // While a recording stands in for the field it is hidden, so the frame is read only with the field shown.
            if (!voice?.bar) setFrame(Math.max(0, Math.round(e.nativeEvent.layout.height) - fieldHeight));
        }}>
            {!!notice && <Text style={styles.composerNotice}>{notice}</Text>}
            {!!voice?.hint && <Text testID="voice-hint" style={{ fontSize: 11, color: colors.text.muted, paddingHorizontal: 12, paddingTop: 6 }}>{voice.hint}</Text>}
            {attachment}
            {/* One block with the waiting photo above it: the photo's row draws the line between the chat and the box. */}
            <View style={[styles.inputContainer, { paddingBottom: bottomPadding }, attachment ? { borderTopWidth: 0 } : null]}>
                {voice?.bar}
                {!voice?.bar && leading}
                {!voice?.bar && !!onAttach && (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('Attach image')}
                        accessibilityState={{ disabled: !!disabled || !!busy }}
                        disabled={!!disabled || !!busy}
                        style={styles.composerAttachBtn}
                        onPress={onAttach}
                    >
                        <MaterialCommunityIcons name="plus-circle-outline" size={26} color={colors.text.muted} />
                    </Pressable>
                )}
                <TextInput
                    ref={inputRef}
                    accessibilityLabel={accessibilityLabel}
                    // Kept mounted while a recording takes its place, so nothing typed or focused is lost.
                    style={[styles.input, { height: fieldHeight }, voice?.bar ? { display: 'none' } : null]}
                    onContentSizeChange={e => setInputHeight(Math.min(CHAT_INPUT_MAX_HEIGHT,
                        Math.max(CHAT_INPUT_MIN_HEIGHT, Math.ceil(e.nativeEvent.contentSize.height) + CHAT_INPUT_V_PADDING)))}
                    placeholder={placeholder}
                    placeholderTextColor={colors.text.muted}
                    onChangeText={updateDraft}
                    editable={!disabled}
                    maxLength={maxLength}
                    multiline
                    submitBehavior="newline"
                />
                {voice && (micInsteadOfSend || voice.bar) ? voice.mic : (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('Send message')}
                        accessibilityState={{ disabled: !canSend, busy: !!busy }}
                        style={[styles.sendBtn, canSend ? styles.sendBtnActive : styles.sendBtnInactive]}
                        onPress={handleSend}
                    >
                        {busy
                            ? <ActivityIndicator size="small" color={canSend ? colors.text.onAccent : colors.text.inverse} />
                            : <MaterialCommunityIcons name="send" size={20} color={canSend ? colors.text.onAccent : colors.text.muted} />}
                    </Pressable>
                )}
            </View>
            {lastOnVoice.current ? <VoiceRecorderHost onSend={sendVoice} owner={voiceOwner ?? ownVoiceOwner} disabled={!!disabled || !onVoice} onParts={setVoice} /> : null}
        </View>
    );
});
