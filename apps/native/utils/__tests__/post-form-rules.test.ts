/**
 * The map's Offer/Need form where Beans are off (rehearsal 2026-10-14 B4; global review M2, S6): a newcomer's first post
 * may be a Need, with no Offer listed first, no listing photo and no profile photo. Where Beans are on, or the node says
 * nothing yet, every photo rule stays. No Need waits on the form for an Offer anywhere (Marty, 5 Dec 2026, D1 of
 * DESIGN-credit-unlock-offer-fable.md): the node decides a Need, and its refusal is the gift's sheet (slice FO3).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { composerNeedsProfilePhoto, postFormRules, postFormButton, type PostFormState } from '../market-global';
import { readNodeProfile } from '../node-profile';

const postFormSubmitLabel = (s: PostFormState, features: Parameters<typeof postFormButton>[1]) => postFormButton(s, features).label;

const GLOBAL = readNodeProfile({ profile: 'global', features: { beans: false, escrow: false } })!;
const LOCAL = readNodeProfile({ profile: 'local', features: { beans: true, escrow: true } })!;
const OLD = readNodeProfile({})!;

const needNoPhoto: PostFormState = {
    posting: false, postType: 'need', category: 'general', hasLocation: true, photoCount: 0,
    priceText: '', title: 'Help moving a couch', description: 'Saturday morning',
};

describe('postFormRules', () => {
    it('Beans off: no profile photo is asked for, but a listing photo is required', () => {
        expect(postFormRules(GLOBAL.features, 'need')).toEqual({ photoRequired: true, profilePhoto: false });
        // An Offer still carries a photo.
        expect(postFormRules(GLOBAL.features, 'offer').photoRequired).toBe(true);
    });

    it('Beans on, or a node that says nothing: both photos are required, and no Need waits on the form (D1: the node decides)', () => {
        for (const features of [LOCAL.features, OLD.features, null, undefined]) {
            expect(postFormRules(features, 'need')).toEqual({ photoRequired: true, profilePhoto: true });
            expect(postFormRules(features, 'offer')).toEqual({ photoRequired: true, profilePhoto: true });
        }
    });

    it('the button: a Need with no photo asks for one everywhere (Beans on and off), and never says "List an Offer first"', () => {
        const off = postFormRules(GLOBAL.features, 'need');
        expect(postFormSubmitLabel({ ...needNoPhoto, photoRequired: off.photoRequired }, GLOBAL.features)).toBe('Add a photo');
        const on = postFormRules(LOCAL.features, 'need');
        // Where Beans are on the button walks the same steps for a newcomer as for anyone (D1: the node decides the Need):
        // the photo, then the price, then Post Need.
        expect(postFormSubmitLabel({ ...needNoPhoto, photoRequired: on.photoRequired }, LOCAL.features)).toBe('Add a photo');
        expect(postFormSubmitLabel({ ...needNoPhoto, photoRequired: on.photoRequired, photoCount: 1 }, LOCAL.features)).toBe('Set a price');
        expect(postFormSubmitLabel({ ...needNoPhoto, photoRequired: on.photoRequired, photoCount: 1, priceText: '5' }, LOCAL.features)).toBe('Post Need');
    });

    it('the listing form (app/new-listing.tsx, out of map.tsx since MAP-FORM) reads the rules, never the raw blocked flag or a bare photo count', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../app/new-listing.tsx'), 'utf-8');
        expect(src).toContain('const { photoRequired } = postFormRules(nodeFeatures, postType);');
        expect(src).toContain("if (photoRequired && postPhotos.length < 1) errors.add('photos');");
        expect(src).toContain('photoCount: postPhotos.length, photoRequired,');
        expect(src).toContain("const avatarOk = !(await composerNeedsProfilePhoto(nodeFeatures, readCachedProfile)) || await hasUsableAvatar();");
        expect(src).not.toContain('blockedFromTrading');
        expect(src).not.toContain('Contributions First');
        // The photo label says "* (min 1)" only where a photo is required (review #1936 N4).
        // Its words go through t() (words S3m), the label in capitals the language's way.
        expect(src).toContain("{upperCase(t('Photos'))}{photoRequired ? <>{' '}<Text style={styles.requiredStar}>*</Text>{' '}<Text style={styles.sectionLabelHint}>{t('(min 1)')}</Text></> : null}</Text>");
        expect(src).not.toContain('Photos <Text style={styles.requiredStar}>*</Text>');
        expect(src).not.toContain("{upperCase(t('Photos'))} <Text style={styles.requiredStar}>*</Text>");
    });
});

/*
 * The post form opened from another tab (review #1936 N1): a `?newPost=` link mounts the map and opens the form before
 * the screen has the node's profile (useNodeProfile is still null), so the phone's saved copy decides the photo rule.
 */
describe('composerNeedsProfilePhoto', () => {
    const never = async () => { throw new Error('the saved copy is not read when the screen has the profile'); };

    it('the screen has no profile yet: the saved copy of the global node says no profile photo', async () => {
        expect(await composerNeedsProfilePhoto(null, async () => GLOBAL)).toBe(false);
        expect(await composerNeedsProfilePhoto(undefined, async () => GLOBAL)).toBe(false);
    });

    it('the screen has no profile yet: a local copy, no copy, or one that cannot be read keeps the photo', async () => {
        expect(await composerNeedsProfilePhoto(null, async () => LOCAL)).toBe(true);
        expect(await composerNeedsProfilePhoto(null, async () => null)).toBe(true);
        expect(await composerNeedsProfilePhoto(null, async () => { throw new Error('storage'); })).toBe(true);
    });

    it('the screen has the profile: it decides, and the saved copy is not read', async () => {
        expect(await composerNeedsProfilePhoto(GLOBAL.features, never)).toBe(false);
        expect(await composerNeedsProfilePhoto(LOCAL.features, never)).toBe(true);
    });
});
