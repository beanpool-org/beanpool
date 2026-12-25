/**
 * ProfilePage — Edit your avatar, bio, and contact details
 *
 * Accessible from Settings. Contact visibility controls let
 * members choose who sees their contact info.
 */

import { useState, useEffect, useRef } from 'react';
import { updateMemberProfile, getMemberProfile } from '../lib/api';
import { updateCallsign, type BeanPoolIdentity } from '../lib/identity';
import { resolveAvatarUrl } from '../lib/avatar';
import { AvatarPresetPicker } from '../components/AvatarPresetPicker';
import { ArchetypeQuizModal } from '../components/ArchetypeQuizModal';
import { usePictureCrop } from '../components/PictureCropDialog';
import { parseArchetype, ARCHETYPES, AVATAR_PICTURE, CONTACT_VALUE_LIMIT, MEMBER_NAME_MAX, memberNameLine, profileChangesToSend, t, word, type ProfileFields, type QuizResult, type ReadState } from '@beanpool/core';
import { useNameAvailability } from '../lib/use-name-availability';
import { adoptWorkingStyle, keepQuizResult, publishQuizResult, shownWorkingStyle, workingStyleToCarry } from '../lib/working-style';
import { RemoveWorkingStyleButton } from '../components/RemoveWorkingStyleButton';
import { NameLine } from '../components/NameLine';

/** Who can see the contact details: the phone's Settings → Profile options and words (word() keys, shown through t()). */
const CONTACT_VISIBILITY = [
    { value: 'hidden', emoji: '🔒', label: word('Hidden', 'who can see your contact details'), desc: word('Only you can see it') },
    { value: 'trade_partners', emoji: '🤝', label: word('Trade Partners'), desc: word('Visible when you enter a trade') },
    { value: 'friends', emoji: '👥', label: word('Friends'), desc: word('People you have added as friends') },
    { value: 'community', emoji: '🌍', label: word('Community'), desc: word('Anyone on this node') },
] as const;

interface Props {
    identity: BeanPoolIdentity;
    onBack: () => void;
    onIdentityUpdated?: (identity: BeanPoolIdentity) => void;
}

export function ProfilePage({ identity, onBack, onIdentityUpdated }: Props) {
    const [avatar, setAvatar] = useState<string | null>(null);
    const [callsign, setCallsign] = useState(identity.callsign);
    // The line under the name box as the member types (core memberNameLine, the phone's too): what the node would refuse
    // (too short, too long, an invite or a web address), else whether the community says the name is free, asked once the
    // field rests. The name this browser holds is left alone: nothing said, nothing checked, nothing sent.
    const [nameAvailability, nameTakenAtSave] = useNameAvailability(callsign, identity.callsign, identity);
    const nameLine = memberNameLine(callsign, identity.callsign, nameAvailability);
    const [bio, setBio] = useState('');
    const [contactValue, setContactValue] = useState('');
    const [contactVisibility, setContactVisibility] = useState<'hidden' | 'trade_partners' | 'community' | 'friends'>('hidden');
    const [archetype, setArchetype] = useState<string | null>(null);
    // A retake whose publish failed. A Save sends it ahead of the rule, which can't tell it from a row dated the same day.
    const [unsentArchetype, setUnsentArchetype] = useState<string | null>(null);
    // The node has shown its row for this key: a Save carries the working style only then (lib/working-style.ts).
    const [rowRead, setRowRead] = useState(false);
    const [showQuizModal, setShowQuizModal] = useState(false);
    const [quizInitialMode, setQuizInitialMode] = useState<'quick' | 'deep'>('quick');
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    // Whether the community has answered with this profile. Only a read profile is shown and saved: a read that failed says
    // so with Try again and offers no Save, or a Save would send the empty form over the photo, bio and contact (sweep B1, S1).
    const [readState, setReadState] = useState<ReadState>('loading');
    // What the form showed as read: a Save sends only what differs from it (core profileChangesToSend).
    const shownRef = useRef<ProfileFields | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    useEffect(() => {
        loadProfile();
        return () => clearTimeout(savedTimer.current);
    }, []);

    async function loadProfile() {
        setReadState('loading');
        try {
            const profile = await getMemberProfile(identity.publicKey, identity.publicKey);
            // The node answers every member's own profile (a new member's too, with nothing filled in): no profile is no read.
            if (!profile) throw new Error('no profile');
            const avatarRead = profile.avatar ?? null;
            const bioRead = profile.bio || '';
            const contactRead = profile.contact?.value
                ? { value: profile.contact.value, visibility: profile.contact.visibility }
                : null;
            setAvatar(avatarRead);
            setBio(bioRead);
            if (contactRead) {
                setContactValue(contactRead.value);
                setContactVisibility(contactRead.visibility);
            }
            shownRef.current = { avatar: avatarRead, bio: bioRead, contact: contactRead };
            setRowRead(true);
            if (profile.archetype) {
                setArchetype(profile.archetype);
                adoptWorkingStyle(identity.publicKey, profile.archetype);
            }
            setReadState('read');
        } catch {
            shownRef.current = null;
            setReadState('failed');
        }
    }

    async function handleSave() {
        if (!navigator.onLine) {
            alert(t('You must be online to update your profile.'));
            return;
        }
        // A name the node would refuse (core memberNameLine: too short or long, an invite or a web address, taken) is said
        // under the box, and Save waits (it is not drawn as ready then). The name already held is not checked, whatever it
        // is (no conversion code), and not sent. A check still out, or one that could not answer, holds nothing back.
        if (nameLine?.blocksSave) return;
        // Only what the member changed from what was read: the node keeps a field it is not sent, and reads null or '' as
        // "clear it". Nothing read, nothing sent (the Save is not drawn then).
        const changes = profileChangesToSend(shownRef.current, {
            avatar,
            bio,
            contact: contactValue.trim() ? { value: contactValue.trim(), visibility: contactVisibility } : null,
        });
        if (!changes) return;
        setSaving(true);
        setSaved(false);
        // The name too only when the member changed it: the box starts from this browser's copy of it, which the
        // community may hold differently (renamed elsewhere), and a bio Save must not rename them back.
        const sentName = callsign.trim() && callsign.trim() !== identity.callsign ? callsign.trim() : undefined;
        try {
            const unsent = rowRead ? unsentArchetype : null;
            await updateMemberProfile(identity.publicKey, {
                ...changes,
                callsign: sentName,
                archetype: (unsent ?? (rowRead ? workingStyleToCarry(identity.publicKey, archetype) : null)) ?? undefined,
            });
            // Taken: what the form shows is now what the community holds, so the next Save compares with it.
            shownRef.current = { ...shownRef.current, ...changes };
            if (unsent) {
                setArchetype(unsent);
                setUnsentArchetype(null);
            }
            // Update callsign if changed
            if (callsign.trim() && callsign.trim() !== identity.callsign) {
                const updated = await updateCallsign(callsign.trim());
                if (updated) {
                    onIdentityUpdated?.(updated);
                }
            }
            setSaved(true);
            clearTimeout(savedTimer.current);
            savedTimer.current = setTimeout(() => setSaved(false), 2000);
        } catch (err: any) {
            // Someone took the name since it was checked: the line under the box says it is taken now, not "✓ Available",
            // and Save waits until a new check says otherwise (review of #3460).
            if (sentName && err?.status === 409) nameTakenAtSave(sentName);
            alert(err.message || t('Failed to save profile'));
        } finally {
            setSaving(false);
        }
    }

    const handleQuizComplete = async (quizResult: QuizResult) => {
        const taken = keepQuizResult(identity.publicKey, quizResult);
        try {
            // Only once it is there: this holds what the community holds, so a publish that failed is still newer at a Save.
            if (await publishQuizResult(identity.publicKey, quizResult)) {
                setArchetype(taken);
                setUnsentArchetype(null);
            }
        } catch (e) {
            console.warn('[Archetype] Save failed:', e);
            setUnsentArchetype(taken);
            throw e;
        }
    };

    // A photo from the camera or the files opens the crop dialog: the part the member chooses in the circle is their avatar,
    // 512 px (components/PictureCropDialog.tsx; Marty, 25 Oct 2026). Cancel there keeps the avatar they had.
    const cropper = usePictureCrop();
    const [avatarUnread, setAvatarUnread] = useState(false);
    function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setAvatarUnread(false);
        cropper.crop(file, AVATAR_PICTURE)
            .then((cropped) => { if (cropped) setAvatar(cropped); })
            .catch(() => setAvatarUnread(true));
    }

    if (readState === 'loading') {
        return (
            <div className="p-8 text-center text-nature-500 font-medium animate-pulse">
                {t('Loading profile...')}
            </div>
        );
    }

    // Not read: said, with Try again and Back, and no form to save (an empty one would wipe what the community holds).
    if (readState === 'failed') {
        return (
            <div className="p-6 max-w-[480px] mx-auto min-h-full bg-white dark:bg-nature-900 transition-colors">
                <div className="flex items-center gap-3 mb-6">
                    <button
                        onClick={onBack}
                        className="bg-transparent border-none text-nature-600 dark:text-nature-400 hover:text-nature-900 dark:hover:text-white text-sm cursor-pointer px-1 transition-colors font-semibold"
                    >
                        {t('← Back')}
                    </button>
                    <h2 className="min-w-0 text-xl font-bold text-nature-950 dark:text-white m-0 tracking-tight break-words">{t('Your Profile')}</h2>
                </div>
                <p role="alert" data-testid="profile-read-failed" className="m-0 mb-4 text-sm font-semibold text-bp-ink-danger break-words">
                    {t("Couldn't load your profile. Check your connection and try again.")}
                </p>
                <button
                    onClick={() => { void loadProfile(); }}
                    className="w-full min-h-[44px] py-3 rounded-xl font-bold text-[15px] cursor-pointer bg-bp-commit-fill text-bp-commit-on hover:bg-bp-commit-hover border-none shadow-md"
                >
                    {t('Try again')}
                </button>
            </div>
        );
    }

    return (
        <div className="p-6 max-w-[480px] mx-auto min-h-full bg-white dark:bg-nature-900 transition-colors">
            <div className="flex items-center gap-3 mb-6">
                <button
                    onClick={onBack}
                    className="bg-transparent border-none text-nature-600 dark:text-nature-400 hover:text-nature-900 dark:hover:text-white text-sm cursor-pointer px-1 transition-colors font-semibold"
                >
                    {t('← Back')}
                </button>
                <h2 className="min-w-0 text-xl font-bold text-nature-950 dark:text-white m-0 tracking-tight break-words">{t('Your Profile')}</h2>
            </div>

            {/* Avatar */}
            <div className="text-center mb-8 relative">
                <div
                    className="w-24 h-24 rounded-full flex items-center justify-center mx-auto text-4xl shadow-md border-4 border-terra-300 dark:border-terra-600 bg-oat-100 dark:bg-nature-800 overflow-hidden relative group transition-transform hover:scale-105"
                    style={{ background: resolveAvatarUrl(avatar) ? `url("${resolveAvatarUrl(avatar)}") center/cover` : undefined }}
                >
                    {!resolveAvatarUrl(avatar) && '👤'}
                    <div className="absolute inset-0 bg-black/30 hidden group-hover:flex items-center justify-center transition-opacity">
                        <span className="text-white text-xs font-bold bg-black/60 px-2 py-1 rounded-full backdrop-blur-sm">{t('Edit')}</span>
                    </div>
                </div>

                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                />
                <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleAvatarUpload}
                    className="hidden"
                />
                <div className="flex flex-wrap justify-center gap-3 mt-4">
                    <button
                        onClick={() => cameraInputRef.current?.click()}
                        className="bg-white dark:bg-nature-800 border border-nature-200 dark:border-nature-700 rounded-xl px-4 py-2 text-nature-700 dark:text-nature-200 text-xs font-bold cursor-pointer hover:bg-nature-50 dark:hover:bg-nature-700 shadow-sm transition-all"
                    >
                        {t('📸 Camera')}
                    </button>
                    <button
                        onClick={() => fileInputRef.current?.click()}
                        className="bg-white dark:bg-nature-800 border border-nature-200 dark:border-nature-700 rounded-xl px-4 py-2 text-nature-700 dark:text-nature-200 text-xs font-bold cursor-pointer hover:bg-nature-50 dark:hover:bg-nature-700 shadow-sm transition-all"
                    >
                        {t('🖼️ Gallery')}
                    </button>
                </div>
                {avatarUnread && (
                    <p role="alert" className="m-0 mt-3 text-sm font-semibold text-bp-ink-danger">{t("That picture couldn't be read. Try another.")}</p>
                )}
                <AvatarPresetPicker
                    selected={avatar}
                    onSelect={(uri) => { cropper.cancel(); setAvatar(uri); }}
                />
                {cropper.dialog}
                {avatar && (
                    <button
                        onClick={() => setAvatar(null)}
                        className="bg-transparent mt-3 border-none text-red-500 dark:text-red-300 hover:text-red-700 text-xs font-semibold cursor-pointer transition-colors px-2 py-1 rounded-md hover:bg-red-50 dark:hover:bg-red-950/30 dark:hover:text-red-300"
                    >
                        {t('Remove photo')}
                    </button>
                )}
            </div>

            {/* Callsign */}
            <div className="mb-6">
                <label htmlFor="profile-callsign" className="block text-[14px] font-bold text-nature-950 dark:text-white mb-2">{t('Callsign ✏️')}</label>
                <input
                    id="profile-callsign"
                    type="text"
                    value={callsign}
                    onChange={(e) => setCallsign(e.target.value)}
                    maxLength={MEMBER_NAME_MAX}
                    aria-describedby={nameLine ? 'profile-callsign-line' : undefined}
                    aria-invalid={nameLine?.blocksSave || undefined}
                    className="w-full py-3 px-4 rounded-xl border border-terra-400 dark:border-terra-600 bg-terra-50/40 dark:bg-terra-950/30 text-nature-900 dark:text-white text-base focus:outline-none focus:ring-2 focus:ring-terra-300 font-semibold transition-all"
                />
                <NameLine id="profile-callsign-line" line={nameLine} />
                <p className="text-nature-500 dark:text-nature-400 text-xs mt-2 font-medium">
                    {t('Changing your callsign updates your display name everywhere')}
                </p>
            </div>

            {/* Bio */}
            <div className="mb-6">
                <label htmlFor="profile-bio" className="block text-[14px] font-bold text-nature-950 dark:text-white mb-2">{t('Bio')}</label>
                <textarea
                    id="profile-bio"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder={t('A short bio about yourself...')}
                    maxLength={200}
                    className="w-full py-3 px-4 rounded-xl border border-nature-200 dark:border-nature-800 bg-oat-50/50 dark:bg-nature-950/50 text-nature-900 dark:text-white text-base focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm min-h-[90px] resize-none transition-all placeholder:text-nature-400"
                />
                <p className="text-nature-400 dark:text-nature-400 text-xs text-right mt-1 font-medium">
                    {bio.length}/200
                </p>
            </div>

            {/* Contact Details */}
            <div className="bg-oat-50/50 dark:bg-nature-950/40 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 mb-8 shadow-sm">
                <label htmlFor="profile-contact" className="block text-[14px] font-bold text-nature-950 dark:text-white mb-2">{t('Contact Details')}</label>
                <input
                    id="profile-contact"
                    type="text"
                    value={contactValue}
                    onChange={(e) => setContactValue(e.target.value)}
                    maxLength={CONTACT_VALUE_LIMIT.chars}
                    placeholder={t('Phone, email, or WhatsApp')}
                    className="w-full py-3 px-4 mb-4 rounded-xl border border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-900 text-nature-900 dark:text-white text-base focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm transition-all placeholder:text-nature-400"
                />

                {contactValue.trim() && (
                    <div className="animate-in fade-in slide-in-from-top-2 duration-300">
                        <label className="block text-xs font-bold text-nature-700 dark:text-nature-300 uppercase tracking-wider mb-2.5 mt-2">{t('Who can see this?')}</label>
                        <div className="flex flex-col gap-2">
                            {CONTACT_VISIBILITY.map(opt => (
                                <button
                                    key={opt.value}
                                    onClick={() => setContactVisibility(opt.value)}
                                    className={`flex items-center gap-3 p-3.5 rounded-xl border transition-all text-left w-full cursor-pointer shadow-sm ${
                                        contactVisibility === opt.value
                                            ? 'border-terra-500 bg-terra-50 dark:bg-terra-950/30 shadow-md ring-1 ring-terra-500'
                                            : 'border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-900 hover:bg-nature-50 dark:hover:bg-nature-800'
                                    }`}
                                >
                                    <span className="text-xl leading-none">{opt.emoji}</span>
                                    <div className="flex-1">
                                        <div className={`text-[14px] font-bold ${contactVisibility === opt.value ? 'text-terra-900 dark:text-terra-300' : 'text-nature-900 dark:text-white'}`}>
                                            {t(opt.label)}
                                        </div>
                                        <div className={`text-xs mt-0.5 ${contactVisibility === opt.value ? 'text-terra-700 dark:text-terra-400' : 'text-nature-500 dark:text-nature-400'}`}>
                                            {t(opt.desc)}
                                        </div>
                                    </div>
                                    {contactVisibility === opt.value && (
                                        <div className="text-terra-500 dark:text-terra-400 text-lg font-bold">✓</div>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Working style (self) */}
            {(() => {
                const mine = parseArchetype(unsentArchetype ?? shownWorkingStyle(identity.publicKey, archetype));
                const primary = mine ? ARCHETYPES[mine.primary] : null;
                const secondary = mine ? ARCHETYPES[mine.secondary] : null;

                if (mine && primary) {
                    return (
                        <div className="bg-oat-50/50 dark:bg-nature-950/40 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 mb-8 shadow-sm space-y-3">
                            <div className="flex items-center gap-3">
                                <span className="text-3xl select-none" aria-hidden="true">{primary.emoji}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="text-[15px] font-bold text-nature-950 dark:text-white break-words">
                                        {t(primary.name)}
                                    </div>
                                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 break-words">
                                        {t(primary.tagline)}
                                    </div>
                                </div>
                            </div>

                            <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 leading-relaxed m-0">
                                {t(primary.description)}
                            </p>

                            {secondary && (
                                <div className="text-xs font-semibold text-nature-700 dark:text-nature-300">
                                    {t('Secondary rhythm: {emoji} {name}', { emoji: secondary.emoji, name: t(secondary.name) })}
                                </div>
                            )}

                            <div className="space-y-1.5 pt-1">
                                {primary.superpowers.map((_, idx) => (
                                    <div key={idx} className="flex items-start gap-2 text-xs text-nature-700 dark:text-nature-300">
                                        <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">✓</span>
                                        <span>{t(primary.superpowers[idx])}</span>
                                    </div>
                                ))}
                            </div>

                            <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 text-xs text-emerald-900 dark:text-emerald-300 leading-normal">
                                💡 <strong className="font-bold">{t('How you work best:')}</strong> <>{t(primary.collaborationStyle)}</>
                            </div>

                            <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2">
                                {mine.mode === 'quick' && (
                                    <button
                                        type="button"
                                        aria-label={t('Take the longer 27 question quiz for a more accurate result')}
                                        onClick={() => {
                                            setQuizInitialMode('deep');
                                            setShowQuizModal(true);
                                        }}
                                        className="flex-1 min-w-0 py-2.5 px-3 rounded-xl text-xs font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm break-words"
                                    >
                                        {t('🧭 More accurate')}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    aria-label={t('Retake community working style quiz')}
                                    onClick={() => {
                                        setQuizInitialMode('quick');
                                        setShowQuizModal(true);
                                    }}
                                    className={`min-w-0 py-2.5 px-3 rounded-xl text-xs font-bold border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-900 hover:bg-nature-50 dark:hover:bg-nature-800 text-nature-800 dark:text-nature-200 cursor-pointer transition-colors shadow-sm break-words ${
                                        mine.mode === 'quick' ? 'flex-1' : 'w-full'
                                    }`}
                                >
                                    {t('🔄 Retake')}
                                </button>
                            </div>
                            <RemoveWorkingStyleButton publicKey={identity.publicKey} onRemoved={() => { setArchetype(null); setUnsentArchetype(null); }} />
                        </div>
                    );
                }

                return (
                    <div className="bg-oat-50/50 dark:bg-nature-950/40 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 mb-8 shadow-sm">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="text-xl" aria-hidden="true">✨</span>
                            <div className="text-[15px] font-bold text-nature-950 dark:text-white">
                                {t('Your Working Style')}
                            </div>
                        </div>
                        <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 leading-relaxed mb-4 m-0">
                            {t('Take the 60-second quiz on how you prefer to work. Neighbours then get tips for working with you.')}
                        </p>
                        <button
                            type="button"
                            aria-label={t('Take 60 second community working style quiz')}
                            onClick={() => {
                                setQuizInitialMode('quick');
                                setShowQuizModal(true);
                            }}
                            className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm"
                        >
                            {t('⚡ Take 60s Quiz')}
                        </button>
                    </div>
                );
            })()}

            {/* Save Button */}
            <button
                onClick={handleSave}
                disabled={saving || !!nameLine?.blocksSave}
                className={`w-full py-4 rounded-xl font-bold transition-all shadow-md text-[15px] cursor-pointer ${
                    saved 
                        ? 'bg-bp-commit-fill text-bp-commit-on border-bp-commit-fill' 
                        : saving || nameLine?.blocksSave
                            ? 'bg-nature-300 text-white cursor-not-allowed' 
                            : 'bg-bp-commit-fill text-bp-commit-on hover:bg-bp-commit-hover'
                }`}
            >
                {saved ? t('✓ Profile Saved Successfully!') : saving ? t('Saving...') : t('Save Profile Changes')}
            </button>

            <ArchetypeQuizModal
                visible={showQuizModal}
                initialMode={quizInitialMode}
                onClose={() => setShowQuizModal(false)}
                onComplete={handleQuizComplete}
            />
        </div>
    );
}
