/**
 * ProfileSetup — the re-runnable Name → Avatar → "how BeanPool works" wizard for
 * the EXISTING identity. Reached from Settings ("Re-run Setup") and from the
 * "finish your profile" gates on listing/accepting. Name + avatar are mandatory;
 * bio/contact/visibility (edited on the full Profile screen) are never sent from here,
 * and the photo only when the member chose another (core profileChangesToSend), so
 * nothing the wizard did not read is saved back. A read that failed says so with
 * Try again, and the wizard waits for it (sweep B1, S1).
 *
 * The name is a rename, as the phone's wizard sends it (/api/profile/update): up to a member's name (core
 * MEMBER_NAME_MAX), with the line under the box saying as the member types what the node would refuse and whether the
 * name is free (core memberNameLine; sweep B20). It went as a register, which keeps a join's 20 characters.
 */
import { useState, useEffect, useRef } from 'react';
import { AVATAR_PICTURE, MEMBER_NAME_MAX, memberNameLine, postRulesFor, profileChangesToSend, t, type ReadState } from '@beanpool/core';
import { updateMemberProfile, getMemberProfile, nodeAddress } from '../lib/api';
import { updateCallsign, type BeanPoolIdentity } from '../lib/identity';
import { adoptNodeName, nodeNameFor } from '../lib/member-name';
import { resolveAvatarUrl } from '../lib/avatar';
import { lastPhotoToOffer, lastPhotoFrom } from '../lib/last-photo';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { AvatarPresetPicker } from './AvatarPresetPicker';
import { OnboardingGuide } from './OnboardingGuide';
import { usePictureCrop } from './PictureCropDialog';
import { NameLine } from './NameLine';
import { useNameAvailability } from '../lib/use-name-availability';

type Step = 'name' | 'avatar' | 'guide';
const ORDER: Step[] = ['name', 'avatar', 'guide'];

interface Props {
    identity: BeanPoolIdentity;
    onDone: () => void;
    onIdentityUpdated?: (identity: BeanPoolIdentity) => void;
}

export function ProfileSetup({ identity, onDone, onIdentityUpdated }: Props) {
    const [step, setStep] = useState<Step>('name');
    const [callsign, setCallsign] = useState(identity.callsign ?? '');
    const [avatar, setAvatar] = useState<string | null>(null);
    // The photo the member used last, in another community, offered while this one holds none for them (Profile S3,
    // lib/last-photo.ts). A tickbox that starts OFF: ticking it makes it the pick, and only then is it shown as the photo or sent (left off, the offer row shows it small).
    const [photoOffer, setPhotoOffer] = useState<{ avatar: string; from: string | null } | null>(null);
    // Whether the community has answered with this profile, and the photo it holds: Done sends the photo only when it differs.
    const [readState, setReadState] = useState<ReadState>('loading');
    const avatarReadRef = useRef<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    // Whether this community asks for a photo before a post (core postRulesFor), from the node's Beans switch in the page's
    // shared read, as the post gate reads it (pages/MapPage.tsx tryOpenComposer). A read that fails keeps the local rule (it
    // asks), and so does the wizard until the read answers. The accept gate asks wherever deals are on, which is only where
    // Beans are on (the server switches escrow off with Beans).
    const [photoAsked, setPhotoAsked] = useState(true);

    useEffect(() => {
        let cancelled = false;
        Promise.resolve().then(() => communityInfoOnce()).catch(() => null).then((info) => {
            if (!cancelled) setPhotoAsked(postRulesFor((info?.features as { beans?: unknown } | undefined)?.beans !== false).profilePhoto);
        });
        return () => { cancelled = true; };
    }, []);

    async function readProfile() {
        setReadState('loading');
        let p: Awaited<ReturnType<typeof getMemberProfile>> | null = null;
        try {
            p = await getMemberProfile(identity.publicKey, identity.publicKey);
        } catch { /* no read: said below */ }
        // The node answers every member's own profile (a new member's too, with nothing filled in): no profile is no read.
        if (!p) {
            setReadState('failed');
            return;
        }
        // Only once this community has said what it holds: an answer that never came offers nothing. The offer is a
        // nicety, so a slip in it never counts as the read failing.
        try {
            setPhotoOffer(lastPhotoToOffer(nodeAddress(), p.avatar ?? null));
        } catch {
            setPhotoOffer(null);
        }
        avatarReadRef.current = p.avatar ?? null;
        setAvatar(p.avatar ?? null);
        // Open at the first missing step so someone who only needs a
        // photo isn't walked back through their name.
        const nameOk = (identity.callsign?.trim().length ?? 0) >= 2;
        if (nameOk && !resolveAvatarUrl(p.avatar)) setStep('avatar');
        setReadState('read');
    }

    useEffect(() => {
        void readProfile();
        // eslint-disable-next-line
    }, []);

    const nameOk = callsign.trim().length >= 2;
    // The line under the name box (core memberNameLine, as Edit profile and the phone draw it): Next waits on a name the
    // node would refuse or another member holds, never on a check still out or one that could not answer.
    const [nameAvailability, nameTakenAtSave] = useNameAvailability(callsign, identity.callsign, identity);
    const nameLine = memberNameLine(callsign, identity.callsign, nameAvailability);
    const nameReady = nameOk && !nameLine?.blocksSave;
    const avatarOk = !!resolveAvatarUrl(avatar);
    // The wizard never says Done while the app still counts the profile unfinished here. Where this community asks for a
    // photo, the photo step's Next waits for one the member picks (or the one it holds already): the default picture the
    // step shows is no photo to the post and accept gates (lib/profile-status.ts), and a Done that went on with it sent the
    // member from the gate's "Set up profile" back to the same gate. Elsewhere Next goes on with the default.
    const photoWaits = photoAsked && !avatarOk;
    // Ticked exactly while the offered photo is the pick: choosing another photo un-ticks it, and un-ticking takes it back
    // out (this community held none when it was offered, so none comes back).
    const offerTicked = photoOffer !== null && avatar === photoOffer.avatar;
    const offerFrom = photoOffer ? lastPhotoFrom(photoOffer) : null;
    const offerLabel = offerFrom ? t('Use the photo from {community}?', { community: offerFrom }) : t('Use the photo you chose last?');
    const idx = ORDER.indexOf(step);

    // A photo opens the crop dialog: the part the member chooses in the circle is their avatar, 512 px
    // (components/PictureCropDialog.tsx). Cancel there keeps what they had.
    const cropper = usePictureCrop();
    function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setError(null);
        cropper.crop(file, AVATAR_PICTURE)
            .then((cropped) => { if (cropped) setAvatar(cropped); })
            .catch(() => setError(t("That picture couldn't be read. Try another.")));
    }

    /** This browser takes the name the community kept (lib/member-name.ts), and the app is handed it. */
    async function keepName(sent: string, answer: unknown) {
        const updated = await updateCallsign(sent);
        if (!updated) return;
        const named = await adoptNodeName(updated, nodeNameFor(updated, answer));
        onIdentityUpdated?.(named ?? updated);
    }

    async function handleFinish() {
        if (!navigator.onLine) { setError(t('You need to be online to save your profile.')); return; }
        if (!nameOk) return;
        // A name the node would refuse: back on the name step, where the line under the box says why.
        if (nameLine?.blocksSave) { setError(null); setStep('name'); return; }
        // Not reached from the photo step while it waits (photoWaits); from a later step, back there, where the step says why.
        if (photoWaits) { setError(null); setStep('avatar'); return; }
        // The photo only when the member chose another than the one read; never the bio or the contact, which this wizard
        // neither shows nor edits. Nothing read, nothing sent (the wizard waits on Try again then).
        const changes = profileChangesToSend(readState === 'read' ? { avatar: avatarReadRef.current } : null, { avatar });
        if (!changes) return;
        // The name only when the member changed it: the box starts from this browser's copy of it, and a photo's Done must
        // not rename them back to it.
        const name = callsign.trim();
        const renames = !!name && name !== identity.callsign;
        setSaving(true);
        setError(null);
        try {
            if (changes.avatar !== undefined || renames) {
                // One save: the photo and the name land together, or neither does (a name taken meanwhile is a 409).
                const answer = await updateMemberProfile(identity.publicKey, renames ? { ...changes, callsign: name } : changes);
                if (changes.avatar !== undefined) avatarReadRef.current = changes.avatar ?? null;
                if (renames) await keepName(name, answer?.profile);
            }
            onDone();
        } catch (err: any) {
            // Someone took the name since it was checked: back to the name step, where the line under the box now says it
            // is taken (not the "✓ Available" said before) and Next waits until a new check says otherwise (review of #3460).
            if (renames && err?.status === 409) {
                nameTakenAtSave(name);
                setStep('name');
                setError(null);
                return;
            }
            setError(err?.message || t('Could not save your profile. Try again.'));
        } finally {
            setSaving(false);
        }
    }

    if (readState === 'loading') {
        return (
            <div className="min-h-full bg-white dark:bg-nature-900 p-8 text-center text-nature-500 dark:text-nature-300 font-medium animate-pulse">
                {t('Loading profile...')}
            </div>
        );
    }

    // Not read: said, with Try again and Cancel. The steps wait, or a Done would send a photo over one the community holds.
    if (readState === 'failed') {
        return (
            <div className="min-h-full bg-white dark:bg-nature-900 p-6">
                <div className="max-w-[480px] mx-auto">
                    <p role="alert" data-testid="profile-read-failed" className="m-0 mb-4 text-sm font-semibold text-bp-ink-danger break-words">
                        {t("Couldn't load your profile. Check your connection and try again.")}
                    </p>
                    <button
                        onClick={() => { void readProfile(); }}
                        className="w-full min-h-[44px] py-3.5 rounded-xl font-bold text-[15px] transition-all shadow-md bg-nature-900 dark:bg-white text-white dark:text-nature-900 hover:opacity-90 cursor-pointer border-none"
                    >
                        {t('Try again')}
                    </button>
                    <button onClick={onDone} className="w-full min-h-[44px] mt-3 py-2 bg-transparent border-none text-nature-500 hover:text-nature-700 dark:text-nature-400 dark:hover:text-nature-300 text-sm font-semibold cursor-pointer">
                        {t('Cancel')}
                    </button>
                </div>
            </div>
        );
    }

    const resolvedAvatar = resolveAvatarUrl(avatar);

    return (
        <div className="min-h-full bg-white dark:bg-nature-900 p-6">
            <div className="max-w-[480px] mx-auto">
                {/* Step indicator */}
                <div className="flex items-center gap-2 mb-6">
                    {ORDER.map((s, i) => (
                        <div
                            key={s}
                            className={`h-1.5 rounded-full flex-1 transition-colors ${i <= idx ? 'bg-nature-900 dark:bg-white' : 'bg-nature-200 dark:bg-nature-800'}`}
                        />
                    ))}
                    <span className="ml-2 text-xs font-semibold text-nature-500 dark:text-nature-400 whitespace-nowrap">
                        {t('Step {n} of {total}', { n: idx + 1, total: ORDER.length })}
                    </span>
                </div>

                {step === 'name' && (
                    <>
                        <h2 className="text-xl font-bold text-nature-950 dark:text-white mb-1">{t('👋 Your name')}</h2>
                        <p className="text-sm text-nature-500 dark:text-nature-400 mb-5 leading-relaxed">
                            {t('This is how neighbours will know you. You can change it any time.')}
                        </p>
                        <input
                            aria-label={t('Your name')}
                            type="text"
                            value={callsign}
                            onChange={(e) => { setCallsign(e.target.value); setError(null); }}
                            maxLength={MEMBER_NAME_MAX}
                            aria-describedby={nameLine ? 'setup-callsign-line' : undefined}
                            aria-invalid={nameLine?.blocksSave || undefined}
                            placeholder={t('Your name (e.g. Sally)')}
                            className="w-full py-3 px-4 rounded-xl border border-terra-400 dark:border-terra-600 bg-terra-50/40 dark:bg-terra-950/30 text-nature-900 dark:text-white text-base focus:outline-none focus:ring-2 focus:ring-terra-300 font-semibold transition-all"
                        />
                        <NameLine id="setup-callsign-line" line={nameLine} />
                        {error && <p className="text-red-500 dark:text-red-300 text-sm mt-3">{error}</p>}
                        <button
                            onClick={() => { if (nameReady) { setError(null); setStep('avatar'); } }}
                            disabled={!nameReady}
                            className={`w-full mt-6 py-3.5 rounded-xl font-bold text-[15px] transition-all shadow-md ${nameReady ? 'bg-nature-900 dark:bg-white text-white dark:text-nature-900 hover:opacity-90 cursor-pointer' : 'bg-nature-300 dark:bg-nature-700 text-white/70 cursor-not-allowed'}`}
                        >
                            {t('Next →')}
                        </button>
                        <button onClick={onDone} className="w-full mt-3 py-2 bg-transparent border-none text-nature-400 hover:text-nature-600 dark:hover:text-nature-300 text-sm font-semibold cursor-pointer">
                            {t('Cancel')}
                        </button>
                    </>
                )}

                {step === 'avatar' && (
                    <>
                        <h2 className="text-xl font-bold text-nature-950 dark:text-white mb-1">{t('📸 Choose your look')}</h2>
                        <p className="text-sm text-nature-500 dark:text-nature-400 mb-5 leading-relaxed">
                            {t('Add a photo — whatever feels like you.')}
                        </p>
                        <div className="text-center mb-6">
                            <div
                                className="w-24 h-24 rounded-full flex items-center justify-center mx-auto text-4xl shadow-md border-4 border-terra-300 dark:border-terra-600 bg-oat-100 dark:bg-nature-800 overflow-hidden"
                                style={{ background: `url("${resolvedAvatar || resolveAvatarUrl(null, identity.publicKey) || '/avatars/avatar_bean_green.webp'}") center/cover` }}
                            >
                            </div>
                            {photoOffer && (
                                <label className="flex items-center gap-3 text-left mt-4 p-3 rounded-xl border border-nature-300 dark:border-nature-600 bg-nature-50 dark:bg-nature-800 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        data-testid="last-photo-offer"
                                        checked={offerTicked}
                                        onChange={() => { cropper.cancel(); setAvatar(offerTicked ? null : photoOffer.avatar); }}
                                        className="w-5 h-5 shrink-0 cursor-pointer accent-nature-900 dark:accent-white"
                                    />
                                    <span
                                        aria-hidden="true"
                                        className="w-10 h-10 rounded-full shrink-0 overflow-hidden bg-oat-100 dark:bg-nature-700"
                                        style={{ background: `url("${resolveAvatarUrl(photoOffer.avatar) || ''}") center/cover` }}
                                    />
                                    <span className="flex-1 min-w-0 break-words text-sm font-semibold text-nature-800 dark:text-nature-100">{offerLabel}</span>
                                </label>
                            )}
                            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleAvatarUpload} className="hidden" />
                            <div className="flex flex-wrap justify-center gap-3 mt-4">
                                <button onClick={() => cameraInputRef.current?.click()} className="bg-white dark:bg-nature-800 border border-nature-200 dark:border-nature-700 rounded-xl px-4 py-2 text-nature-700 dark:text-nature-200 text-xs font-bold cursor-pointer hover:bg-nature-50 dark:hover:bg-nature-700 shadow-sm transition-all">
                                    {t('📸 Camera')}
                                </button>
                                <button onClick={() => fileInputRef.current?.click()} className="bg-white dark:bg-nature-800 border border-nature-200 dark:border-nature-700 rounded-xl px-4 py-2 text-nature-700 dark:text-nature-200 text-xs font-bold cursor-pointer hover:bg-nature-50 dark:hover:bg-nature-700 shadow-sm transition-all">
                                    {t('🖼️ Gallery')}
                                </button>
                            </div>
                            <AvatarPresetPicker
                                selected={avatar}
                                onSelect={(uri) => { cropper.cancel(); setAvatar(uri); }}
                            />
                            {cropper.dialog}
                        </div>
                        {error && <p className="text-red-500 dark:text-red-300 text-sm mt-3">{error}</p>}
                        {/* Why Next waits: only while it does. */}
                        {photoWaits && (
                            <p data-testid="photo-step-wait" aria-live="polite" className="text-sm text-center font-semibold text-nature-700 dark:text-nature-200 mb-3 leading-relaxed">
                                {t('Posting here needs a photo you choose.')}
                            </p>
                        )}
                        <button
                            onClick={() => { setError(null); setStep('guide'); }}
                            disabled={photoWaits}
                            className={`w-full py-3.5 rounded-xl font-bold text-[15px] transition-all shadow-md ${photoWaits ? 'bg-nature-300 dark:bg-nature-700 text-white/70 cursor-not-allowed' : 'bg-nature-900 dark:bg-white text-white dark:text-nature-900 hover:opacity-90 cursor-pointer'}`}
                        >
                            {t('Next →')}
                        </button>
                        <button onClick={() => { setError(null); setStep('name'); }} className="w-full mt-3 py-2 bg-transparent border-none text-nature-400 hover:text-nature-600 dark:hover:text-nature-300 text-sm font-semibold cursor-pointer">
                            {t('← Back')}
                        </button>
                    </>
                )}

                {step === 'guide' && (
                    <>
                        <h2 className="text-xl font-bold text-nature-950 dark:text-white mb-1">{t('🫘 How BeanPool works')}</h2>
                        <p className="text-sm text-nature-500 dark:text-nature-400 mb-5 leading-relaxed">
                            {t('A quick look at this community economy.')}
                        </p>
                        <OnboardingGuide />
                        {error && <p className="text-red-500 dark:text-red-300 text-sm mt-3">{error}</p>}
                        <button
                            onClick={handleFinish}
                            disabled={saving}
                            className={`w-full mt-6 py-3.5 rounded-xl font-bold text-[15px] transition-all shadow-md ${saving ? 'bg-nature-400 text-white cursor-not-allowed' : 'bg-nature-900 dark:bg-white text-white dark:text-nature-900 hover:opacity-90 cursor-pointer'}`}
                        >
                            {saving ? t('Saving...') : t('Done ✓')}
                        </button>
                        <button onClick={() => { setError(null); setStep('avatar'); }} disabled={saving} className="w-full mt-3 py-2 bg-transparent border-none text-nature-400 hover:text-nature-600 dark:hover:text-nature-300 text-sm font-semibold cursor-pointer">
                            {t('← Back')}
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}

export default ProfileSetup;
