/**
 * The doors' writers (scratch/tools/DESIGN-tool-template-fable.md §1.4, slice T0.2): what `offerDoor` (through the List
 * sheet) and `needDoor` do, and how a picked photo is kept. Only the host and its sheets call these; the eslint fence
 * refuses a tool any import of this file, so a tool reaches them only through the functions its permissions grant.
 *
 * A door writes the composer's own draft (app/new-listing.tsx `OFFER_DRAFT_KEY`, read there, never changed here), marked
 * as the tool's, and opens the composer with `?newPost=<type>`; the composer opens it prefilled without asking "Unfinished
 * post?" (utils/compose-options.ts decideDraftOpen, while the draft is a minute old at most), and nothing is posted until
 * the member taps Post there. The composer was the map's (map.tsx, edited once for this by #2291) until MAP-FORM moved it
 * to its own screen; nothing here edits the map files.
 */
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Crypto from 'expo-crypto';
import { EVERYONE, t, type ShopCategory, type StarterOpening, type ToolNeedDraft, type ToolOfferDraft, type ToolPhoto } from '@beanpool/core';
import { keepToolPhoto, toolPhotoDataUri } from './photos';
import { communityKey } from './community';
import { clearShopChoice, rememberShopChoice } from '../utils/shop-choice';
import { needAsideComesBack, readNeedAside } from '../utils/need-aside';

/** The Offer composer's draft key (app/new-listing.tsx `OFFER_DRAFT_KEY`, read there and never changed here). */
export const OFFER_DRAFT_KEY = 'beanpool_offer_draft';
/** The composer keeps at most this many photos (app/new-listing.tsx pickPhoto). */
const DRAFT_PHOTOS = 5;

/** A photo picked or taken: 800 px wide JPEG (the Offer form's downsize), kept in the tool's folder under a new ref. */
export async function keepPicked(community: string, owner: string, tool: string, result: ImagePicker.ImagePickerResult): Promise<ToolPhoto | null> {
    const asset = !result.canceled ? result.assets?.[0] : undefined;
    if (!asset?.uri) return null;
    const small = await ImageManipulator.manipulateAsync(asset.uri, [{ resize: { width: 800 } }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG });
    return keepToolPhoto(community, owner, tool, small, Crypto.randomUUID());
}

/** The fee the List sheet set: free, Beans per day or per week, or a fixed number of Beans. */
export interface ToolListFee {
    kind: 'free' | 'daily' | 'weekly' | 'fixed';
    beans: number;
}

/**
 * The map composer's own draft (map.tsx persistDraft's shape) from a tool's: its title and words as the tool wrote them,
 * the fee as the List sheet set it (0 where Beans are off), the tool's photos as the composer keeps them (data URIs), no
 * pin, and `savedAt` now. With `tool`, it also carries the tool's marker, `source: 'tool'` and `tool: <id>`, so the
 * composer opens it without asking while it is fresh (utils/compose-options.ts decideDraftOpen), and clears the marker
 * once it has. The fields a server slice adds (lendable, availableFrom…) are dropped until that slice lands; `shop` is the
 * List sheet's to say, beside the draft ({@link openOfferComposer}).
 */
export function composerDraft(
    type: 'offer' | 'need', draft: ToolOfferDraft | ToolNeedDraft, anchorUrl: string | null, photos: readonly string[], fee: ToolListFee | null, now: number,
    tool?: string,
): Record<string, unknown> {
    const offer = type === 'offer' ? draft as ToolOfferDraft : null;
    const beans = fee && fee.kind !== 'free' ? Math.max(0, Math.floor(fee.beans)) : 0;
    return {
        anchorUrl,
        postType: type,
        postCategory: draft.category ?? '',
        postTags: Array.isArray((draft as any).tags) ? (draft as any).tags : [],
        postFreeTags: [],
        postTitle: draft.title,
        postDescription: draft.description ?? '',
        postCredits: type === 'offer' ? String(fee ? beans : (offer?.credits ?? 0)) : '',
        postPriceType: fee ? (fee.kind === 'free' ? 'fixed' : fee.kind) : (offer?.priceType ?? 'fixed'),
        // How many and the price for all of them: the composer's own two boxes for an Offer priced for each one. A tool's draft is
        // never priced each (its unit is free, per day, per week or a fixed number of Beans), so both are empty.
        postItemCount: '',
        postItemLot: '',
        postRepeatable: !!offer?.repeatable,
        postCashAlsoNeeded: !!offer?.cashAlsoNeeded,
        postPhotos: photos.slice(0, DRAFT_PHOTOS),
        postLat: null,
        postLng: null,
        // No pin yet, so neither of the form's two location buttons set one.
        postPinSource: null,
        postReach: 'local',
        postReachPeers: [],
        // For everyone, said: a draft that doesn't say who it is for is never read as Everyone's (core keptAudience).
        postAudience: EVERYONE,
        // The photo box's helping line (D5): empty here; the Offer an idea opens sets it (openStarterOffer).
        postPhotoHint: '',
        savedAt: now,
        ...(tool ? { source: 'tool', tool } : {}),
    };
}

/** Whether the phone holds an unfinished post the member started on the map for this community (map.tsx's own test). */
export async function unfinishedPostHere(): Promise<boolean> {
    try {
        const [raw, anchorUrl] = await Promise.all([AsyncStorage.getItem(OFFER_DRAFT_KEY), AsyncStorage.getItem('beanpool_anchor_url')]);
        const d = raw ? JSON.parse(raw) : null;
        return !!d && d.anchorUrl === anchorUrl && !!(d.postTitle?.trim() || d.postDescription?.trim() || d.postPhotos?.length);
    } catch {
        return false;
    }
}

/** The composer's draft written from the tool's; its community and the photos it holds, as the composer will post them. */
async function writeDraft(type: 'offer' | 'need', owner: string, tool: string, draft: ToolOfferDraft | ToolNeedDraft, fee: ToolListFee | null): Promise<{ anchorUrl: string | null; photos: string[] }> {
    const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
    const community = communityKey(anchorUrl);
    const refs = type === 'offer' ? ((draft as ToolOfferDraft).photos ?? []) : [];
    const photos = (await Promise.all(refs.slice(0, DRAFT_PHOTOS).map((ref) => toolPhotoDataUri(community, owner, tool, ref)))).filter((p): p is string => !!p);
    await AsyncStorage.setItem(OFFER_DRAFT_KEY, JSON.stringify(composerDraft(type, draft, anchorUrl, photos, fee, Date.now(), tool)));
    return { anchorUrl, photos };
}

/**
 * The List sheet's button: the draft written for the map's composer, which opens it. Nothing is posted here. "Put this in
 * your shop" (`inShop`) is kept beside the draft, known by the title, words and photos it hands the composer
 * (utils/shop-choice.ts), since the composer carries only its own fields; off, any earlier choice is forgotten. In the
 * shop, a draft with no category of its own starts in the shop's (`shopCategory`; Marty, 25 Oct 2026), which the member can
 * change in the composer like any.
 */
export async function openOfferComposer(owner: string, tool: string, draft: ToolOfferDraft, fee: ToolListFee, inShop = false, shopCategory: ShopCategory | null = null): Promise<void> {
    const listed = inShop && !draft.category && shopCategory ? { ...draft, category: shopCategory } : draft;
    const { anchorUrl, photos } = await writeDraft('offer', owner, tool, listed, fee);
    await rememberShopChoice(anchorUrl, { title: draft.title, description: draft.description, photos }, inShop);
    router.push('/new-listing?newPost=offer');
}

/** Asked before a door replaces the member's unfinished post on the map (the composer keeps one draft): true to go on. */
function replaceUnfinishedPost(): Promise<boolean> {
    return new Promise((resolve) => {
        Alert.alert(t('Replace your unfinished post?'), t('You have an unfinished post on the map. Going on replaces it.'), [
            { text: t('Cancel'), style: 'cancel', onPress: () => resolve(false) },
            { text: t('Go on'), style: 'destructive', onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) });
    });
}

/**
 * Said, and nothing opened, when a Need already waits aside for the member's first Offer (utils/need-aside.ts, the Need door
 * of DESIGN-credit-unlock-offer-fable.md §2.7). The phone keeps one Need aside and one draft, so a second Need in the form
 * would push one of them out at the next refusal or Continue; and the node refuses this one too until an Offer is posted.
 */
function needAlreadyWaiting(): void {
    Alert.alert(t('A Need is already waiting'), t('Post your first Offer, and the Need you started comes back to you. Then you can post this one.'), [{ text: t('OK') }]);
}

/**
 * Said when the Need set aside no longer waits: the node takes it by now (an Offer of theirs posted elsewhere, or Beans that
 * cover it: utils/need-aside.ts needAsideComesBack). OK opens the form, whose Continue brings that Need back; this one is next.
 */
function needComesBackFirst(): void {
    Alert.alert(t('A Need is already waiting'), t('The Need you started can be posted now. Continue it first, then you can post this one.'), [
        { text: t('OK'), onPress: () => router.push('/new-listing?newPost=need') },
    ]);
}

/**
 * `needDoor`: the Need composer, prefilled. Nothing is posted until the member taps Post. It has no sheet, so an
 * unfinished post on the map that it would replace is asked about first, as the List sheet says it for an Offer. The
 * composer keeps one draft, so a List sheet's "Put this in your shop" goes with the Offer this replaces. With a Need set
 * aside at the Need door on this community, it says so plainly and opens nothing ({@link needAlreadyWaiting}): the draft (the
 * Offer on its way) and the Need both stay as they were. Once the node takes that Need by now, it says so and opens the form
 * on it instead ({@link needComesBackFirst}).
 */
export async function openNeedComposer(owner: string, tool: string, draft: ToolNeedDraft): Promise<void> {
    const aside = await readNeedAside(await AsyncStorage.getItem('beanpool_anchor_url'));
    if (aside) {
        if (await needAsideComesBack(aside, owner)) needComesBackFirst();
        else needAlreadyWaiting();
        return;
    }
    if (await unfinishedPostHere() && !await replaceUnfinishedPost()) return;
    await writeDraft('need', owner, tool, draft, null);
    await clearShopChoice();
    router.push('/new-listing?newPost=need');
}

/**
 * Whether the draft on the phone is a starter draft the composer never opened: its marker is still on it (the composer
 * clears the marker as it opens the draft), as when it stopped at "Finish your profile first". The member never saw it,
 * so replacing it with another pick asks nothing; once the composer has opened it, it is theirs and is asked about.
 */
async function unopenedStarterDraft(): Promise<boolean> {
    try {
        const d = JSON.parse(await AsyncStorage.getItem(OFFER_DRAFT_KEY) ?? 'null');
        return !!d && d.source === 'tool' && d.tool === STARTER_DRAFT_SOURCE;
    } catch {
        return false;
    }
}

/** The marker the starter sheet's draft carries as its `tool` ({@link composerDraft}): not a tool, but the same "a door has just opened the composer". */
export const STARTER_DRAFT_SOURCE = 'starter-offers';

/**
 * The composer's draft for a starter opening (an idea): the guide's whole Beans as the price box's text, an empty box where
 * the guide has no figure, and the photo box's helping line (D5). The Need door fills its own form from it in place
 * (app/new-listing.tsx), so the figure becomes the box's text in this one place.
 */
export function starterOfferDraft(opening: StarterOpening, anchorUrl: string | null, now: number): Record<string, unknown> {
    const draft = composerDraft(
        'offer', { title: opening.title, description: opening.description, category: opening.category, credits: opening.credits ?? 0, priceType: opening.priceType },
        anchorUrl, [], null, now, STARTER_DRAFT_SOURCE,
    );
    // A paid draft the guide has no figure for: the price box starts empty, so the composer asks for one (Post stays off until the member sets a price or taps FREE).
    if (opening.credits === null) draft.postCredits = '';
    if (opening.photoHint) draft.postPhotoHint = opening.photoHint;
    return draft;
}

/**
 * The "What could you offer?" sheet's door (components/home/StarterOffersSheet.tsx, slice O2): the Offer composer, opened
 * with one starter draft filled in (core `starterRows`' `opening`: the category, the title, the words, the price type and
 * the community guide's figure, or the price left empty for the member). Nothing is posted until the member taps Post, and
 * the composer still asks for the photo and the place. It writes the draft a tool's door writes and opens the composer the
 * same way, so the composer opens it without asking while it is fresh and checks the member's name and photo as it opens.
 * An unfinished post on the map that this would replace is asked about first, as {@link openNeedComposer} does, and a
 * refusal leaves everything as it was. A "Put this in your shop" choice from an earlier List sheet is forgotten: this is
 * not that Offer. Returns false when the member chose to keep their unfinished post.
 *
 * The draft carries the photo box's helping line (`postPhotoHint`, D5 of DESIGN-credit-unlock-offer-fable.md §2.6): the
 * composer shows it until a photo is in. `back`: opened from the middle of something (the spending sheet on a listing, the
 * Need door), so after Post the composer goes back there (`after=back`), not on to Your deals (§2.7).
 */
export async function openStarterOffer(opening: StarterOpening, opts: { back?: boolean } = {}): Promise<boolean> {
    if (await unfinishedPostHere() && !await unopenedStarterDraft() && !await replaceUnfinishedPost()) return false;
    const draft = starterOfferDraft(opening, await AsyncStorage.getItem('beanpool_anchor_url'), Date.now());
    await AsyncStorage.setItem(OFFER_DRAFT_KEY, JSON.stringify(draft));
    await clearShopChoice();
    if (opts.back) router.push({ pathname: '/new-listing', params: { newPost: 'offer', after: 'back' } });
    else router.push('/new-listing?newPost=offer');
    return true;
}
