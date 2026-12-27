/**
 * Credit someone gave you, on the web (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5-§2.8 and its mockup,
 * slice FO4; Marty, 4 + 5 Dec 2026). The phone's FO3 draws the same from the same core: `giftCard` (Home's card, its one-line
 * band after "Not now", the thank-you), `giftIdeasSheet` (Marty's five ideas, then what the member starred, then "Something
 * else") and `giftSpendSheet` (the one sheet at a spending door, drawn from the node's refusal). No sentence, figure or choice
 * of card is made here.
 *
 * - **Personal and warm**: the giver's photo and name on an amber band (`--bp-card-amber-*`), the commit green button, both
 *   from the central tokens, light and dark. The photo is never a button (small cards never open a profile).
 * - **A door, never a post**: a tap on an idea opens the composer filled in, with the photo box's helping line (D5). Nothing
 *   posts until the member taps Post; the camera is asked for only at the photo's own tap.
 * - **Every control is at least 48 px**, and the card holds at 320 px with text at 130% (e2e/gift-card-shots.mjs).
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
    giftCard, giftIdeasSheet, giftSpendSheet, t, type GiftCard, type GiftCardFull, type GiftCardThanks, type GiftGiver,
    type GiftIdeasSheet, type GiftSpendSheet, type PricingGuideItem, type StarterRow,
} from '@beanpool/core';
import { membersByKeys } from '../lib/members-on-demand';
import { readPricingGuide } from '../lib/starter-offers';
import { giftContext, noteAppCommunity, showGiftMoment, noteGiftThanked, useGiftMoment, type GiftMoment } from '../lib/gift-moment';
import { composerDraft, type ComposerDraft } from '../tools/builder';
import { MemberAvatar } from './MemberAvatar';
import { CardBody, PackedBlock } from './HomeCard';
import { useDialogFocus } from './dialog-focus';
import { useOverChat } from '../lib/chat-back';

const AMBER: CSSProperties = { backgroundColor: 'var(--bp-card-amber-tint)' };
const AMBER_INK: CSSProperties = { color: 'var(--bp-card-amber-ink)' };
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill';
const LINK = `min-h-[48px] px-2 bg-transparent border-0 rounded-lg text-sm font-bold cursor-pointer text-left break-words ${FOCUS}`;
const PRIMARY = `w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border-0 text-base font-extrabold cursor-pointer break-words bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on ${FOCUS}`;
const SECOND = `w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-border-primary bg-transparent text-sm font-bold cursor-pointer break-words text-text-primary hover:bg-bg-hover ${FOCUS}`;

/** The composer opened from an idea: its fields, never a shop by itself, and the photo box's line (D5). */
export function ideaDraft(row: StarterRow): ComposerDraft {
    const o = row.opening;
    const draft = composerDraft('offer', { title: o.title, description: o.description, category: o.category, credits: o.credits ?? undefined, priceType: o.priceType, shop: false });
    return o.photoHint ? { ...draft, photoHint: o.photoHint } : draft;
}

/** The giver's photo, read by their key (the ready-made picture their key picks until it comes, or if it can't). */
function useGiverPhoto(key: string | null): string | null {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        setUrl(null);
        if (!key) return;
        let live = true;
        membersByKeys([key]).then((cards) => {
            const card = cards.find((c) => c.publicKey === key);
            if (live && card?.avatarUrl) setUrl(card.avatarUrl);
        }).catch(() => {});
        return () => { live = false; };
    }, [key]);
    return url;
}

/** Who gave it: their face, or the community's bean when only the community gave. The name is beside it, so it says nothing. */
export function GiftFace({ giver, size = 40 }: { giver: GiftGiver | null; size?: number }) {
    const url = useGiverPhoto(giver?.pubkey ?? null);
    if (!giver) {
        return (
            <span aria-hidden="true" data-testid="gift-face-community" className="shrink-0 rounded-full flex items-center justify-center"
                style={{ width: size, height: size, fontSize: size / 2, backgroundColor: 'var(--bp-card-orange-tint)', color: 'var(--bp-card-orange-ink)' }}>🫘</span>
        );
    }
    return <MemberAvatar avatarUrl={url} pubkey={giver.pubkey} callsign={giver.name} size={size} alt="" />;
}

function IdeaRow({ emoji, title, price, label, testId, onClick }: { emoji: string; title: string; price?: string | null; label: string; testId: string; onClick: () => void }) {
    return (
        <li className="border-t border-border-primary first:border-t-0 min-w-0">
            <button type="button" data-testid={testId} aria-label={label} onClick={onClick}
                className={`w-full min-h-[48px] flex items-center gap-2.5 py-2 text-left bg-transparent border-0 cursor-pointer rounded-lg text-text-primary hover:bg-bg-hover ${FOCUS}`}>
                <span aria-hidden="true" className="shrink-0 w-7 text-center text-lg">{emoji}</span>
                <span className="flex-1 min-w-0 break-words">
                    <span className="block text-sm font-semibold">{title}</span>
                    {price ? <span data-testid={`${testId}-price`} className="block text-xs text-text-secondary">{price}</span> : null}
                </span>
                <span aria-hidden="true" className="shrink-0 text-text-secondary">›</span>
            </button>
        </li>
    );
}

function Chip({ emoji, title, label, testId, onClick }: { emoji: string; title: string; label: string; testId: string; onClick: () => void }) {
    return (
        <button type="button" data-testid={testId} aria-label={label} onClick={onClick}
            className={`min-h-[48px] px-3.5 py-2 rounded-full border border-border-primary bg-bg-secondary hover:bg-bg-hover text-sm font-semibold text-text-primary cursor-pointer break-words text-left ${FOCUS}`}>
            <span aria-hidden="true">{emoji} </span>{title}
        </button>
    );
}

export interface HomeGiftCardProps {
    id: string;
    card: GiftCard;
    /** Home stands in two or more columns: Marty's whole sentence, the five ideas and "Something else" as chips. */
    wide: boolean;
    /** The ideas sheet's "Something else" and "Not sure? Ask {name} ›", for the wide card. */
    ideas: GiftIdeasSheet | null;
    onPick: (row: StarterRow) => void;
    onOther: () => void;
    onAsk: (giver: GiftGiver) => void;
    onMore: () => void;
    /** "Not now", and the thank-you's Done: the card's `dismiss` key, stamped now. */
    onPutAway: () => void;
    onExpand: () => void;
    onSeeOffer: () => void;
    quiet?: boolean;
    style?: CSSProperties;
    onHeight?: (height: number) => void;
}

/**
 * Home's card (§2.5, mockup frames 1, 2 and 5, and the web's wide card): a full row of Home's grid in the welcome row's way.
 * Not on the member's list: no "…", no hold, no arrows; in Arrange it goes quiet. `id` names it for the packing.
 */
export function HomeGiftCard({ id, card, wide, ideas, onPick, onOther, onAsk, onMore, onPutAway, onExpand, onSeeOffer, quiet, style, onHeight }: HomeGiftCardProps) {
    const titleId = useId();
    let body: ReactNode;
    if (card.kind === 'band') {
        body = (
            <div data-testid="home-gift-card" data-shape="band" className="min-w-0 rounded-2xl border border-border-primary" style={AMBER}>
                {/* Its name is its words (WCAG 2.5.3); the › is drawn, not read. */}
                <button type="button" data-testid="home-gift-band" onClick={onExpand}
                    className={`w-full min-h-[52px] flex items-center gap-2.5 px-3 py-2 text-left bg-transparent border-0 rounded-2xl cursor-pointer ${FOCUS}`}>
                    <GiftFace giver={card.giver} size={28} />
                    <span className="flex-1 min-w-0 text-sm font-bold text-text-primary break-words">{card.text}</span>
                    <span aria-hidden="true" className="shrink-0 text-text-secondary">›</span>
                </button>
            </div>
        );
    } else if (card.kind === 'thanks') {
        body = <Thanks card={card} titleId={titleId} onSeeOffer={onSeeOffer} onDone={onPutAway} testId="home-gift-card" />;
    } else {
        body = <FullCard card={card} titleId={titleId} wide={wide} ideas={ideas} onPick={onPick} onOther={onOther} onAsk={onAsk} onMore={onMore} onNotNow={onPutAway} />;
    }
    return (
        <PackedBlock data-testid={`home-card-${id}`} onHeight={onHeight} style={style} className="mb-3 min-w-0">
            <CardBody id={id} quiet={quiet}>{body}</CardBody>
        </PackedBlock>
    );
}

function FullCard({ card, titleId, wide, ideas, onPick, onOther, onAsk, onMore, onNotNow }: {
    card: GiftCardFull; titleId: string; wide: boolean; ideas: GiftIdeasSheet | null;
    onPick: (row: StarterRow) => void; onOther: () => void; onAsk: (giver: GiftGiver) => void; onMore: () => void; onNotNow: () => void;
}) {
    return (
        <section data-testid="home-gift-card" data-shape="card" data-wide={wide ? 'true' : 'false'} aria-labelledby={titleId}
            className="min-w-0 overflow-hidden rounded-2xl border border-border-primary bg-bg-card shadow-sm">
            <div className="flex items-start gap-2.5 p-3.5" style={AMBER}>
                <GiftFace giver={card.giver} />
                <div className="min-w-0 flex-1">
                    <h2 id={titleId} tabIndex={-1} data-testid="home-gift-headline" className="m-0 text-[0.9375rem] leading-snug font-extrabold text-text-primary break-words focus:outline-none">{card.headline}</h2>
                    <p data-testid="home-gift-sub" className="m-0 mt-1 text-sm leading-snug break-words" style={AMBER_INK}>{card.sub}</p>
                </div>
            </div>
            {/* A full row on a wide window: the words keep a reading width (the mockup's 65ch), the chips take the row. */}
            <p data-testid="home-gift-ask" className="m-0 px-3.5 pt-3 pb-1 text-sm leading-snug text-text-primary break-words max-w-[65ch]">{card.ask}</p>
            {wide && card.more && <p data-testid="home-gift-more" className="m-0 px-3.5 pb-1 text-sm leading-snug text-text-secondary break-words max-w-[65ch]">{card.more}</p>}
            {wide ? (
                <div className="flex flex-wrap gap-2 px-3.5 pt-1.5 pb-1">
                    {card.rows.map((row) => <Chip key={row.id} emoji={row.emoji} title={row.title} label={row.label} testId={`home-gift-idea-${row.id}`} onClick={() => onPick(row)} />)}
                    {ideas && <Chip emoji="✏️" title={ideas.other.title} label={ideas.other.label} testId="home-gift-other" onClick={onOther} />}
                </div>
            ) : (
                <ul className="list-none m-0 px-3.5 py-0">
                    {card.rows.map((row) => <IdeaRow key={row.id} emoji={row.emoji} title={row.title} price={row.price} label={row.label} testId={`home-gift-idea-${row.id}`} onClick={() => onPick(row)} />)}
                </ul>
            )}
            <div className="mx-2 mt-1 px-1.5 pb-1 flex flex-wrap items-center justify-between gap-x-3 border-t border-border-primary">
                {wide
                    ? (ideas?.ask ? <button type="button" data-testid="home-gift-ask-giver" onClick={() => onAsk(ideas.ask!.giver)} className={`${LINK} text-link`}>{ideas.ask.text}</button> : <span />)
                    : <button type="button" data-testid="home-gift-more-ideas" onClick={onMore} className={`${LINK} text-link`}>{card.moreIdeas}</button>}
                <button type="button" data-testid="home-gift-not-now" onClick={onNotNow} className={`${LINK} font-medium text-text-secondary`}>{card.notNow}</button>
            </div>
        </section>
    );
}

/** The thank-you: Home's card, or (`inSheet`) the sheet's own body, with no second card drawn inside the sheet. */
function Thanks({ card, titleId, onSeeOffer, onDone, testId, inSheet = false }: { card: GiftCardThanks; titleId: string; onSeeOffer: () => void; onDone: () => void; testId: string; inSheet?: boolean }) {
    return (
        <section data-testid={testId} data-shape="thanks" aria-labelledby={titleId} className={`min-w-0 flex flex-col gap-2.5 ${inSheet ? '' : 'rounded-2xl border border-border-primary bg-bg-card shadow-sm p-4'}`}>
            <h2 id={titleId} tabIndex={-1} className="m-0 text-lg font-extrabold text-text-primary break-words focus:outline-none">{card.title}</h2>
            <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--bp-card-green-tint)' }}>
                {card.lines.map((line) => <p key={line} className="m-0 text-sm font-semibold break-words" style={{ color: 'var(--bp-card-green-ink)' }}>{line}</p>)}
            </div>
            <button type="button" data-testid="gift-thanks-see" onClick={onSeeOffer} className={PRIMARY}>{card.seeOffer}</button>
            <button type="button" data-testid="gift-thanks-done" onClick={onDone} className={SECOND}>{card.done}</button>
        </section>
    );
}

/** A sheet over any screen: from the bottom on a narrow window, centred on a wide one; Escape and the scrim close it. */
function Sheet({ testId, titleId, onClose, children }: { testId: string; titleId: string; onClose: () => void; children: ReactNode }) {
    const dialog = useRef<HTMLDivElement | null>(null);
    useDialogFocus(dialog, onClose);
    // A refused Release opens it over a chat: Back closes it, not the chat under it.
    useOverChat(true, onClose);
    return (
        <div className="fixed inset-0 flex items-end sm:items-center justify-center" style={{ zIndex: 1100, background: 'rgba(0,0,0,0.45)' }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testId}
                className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-bg-card rounded-t-2xl sm:rounded-2xl shadow-2xl p-4 min-w-0 flex flex-col gap-2.5">
                {children}
            </div>
        </div>
    );
}

/** The moment of spending (§2.7, frame 4), and the Need door with no gift: one line, "Post my Offer", "Not now". */
export function GiftSpendDialog({ sheet, onPost, onClose }: { sheet: GiftSpendSheet; onPost: () => void; onClose: () => void }) {
    const titleId = useId();
    return (
        <Sheet testId="gift-spend-sheet" titleId={titleId} onClose={onClose}>
            {sheet.title ? (
                <>
                    <div className="flex items-center gap-2.5 min-w-0">
                        <GiftFace giver={sheet.giver} />
                        <h2 id={titleId} tabIndex={-1} className="m-0 flex-1 min-w-0 text-lg leading-snug font-extrabold text-text-primary break-words focus:outline-none">{sheet.title}</h2>
                    </div>
                    <p data-testid="gift-spend-line" className="m-0 text-sm leading-snug text-text-primary break-words">{sheet.line}</p>
                </>
            ) : (
                <h2 id={titleId} tabIndex={-1} data-testid="gift-spend-line" className="m-0 text-lg leading-snug font-extrabold text-text-primary break-words focus:outline-none">{sheet.line}</h2>
            )}
            <button type="button" data-testid="gift-spend-post" onClick={onPost} className={PRIMARY}>{sheet.post}</button>
            <button type="button" data-testid="gift-spend-not-now" onClick={onClose} className={SECOND}>{sheet.notNow}</button>
        </Sheet>
    );
}

/** "More ideas ›" and "Post my Offer" (§2.6, frame 3): the five ideas, then what the member starred, then "Something else". */
export function GiftIdeasDialog({ sheet, onPick, onOther, onAsk, onClose }: {
    sheet: GiftIdeasSheet; onPick: (row: StarterRow) => void; onOther: () => void; onAsk: (giver: GiftGiver) => void; onClose: () => void;
}) {
    const titleId = useId();
    return (
        <Sheet testId="gift-ideas-sheet" titleId={titleId} onClose={onClose}>
            <div className="flex items-start gap-2">
                <h2 id={titleId} tabIndex={-1} className="m-0 flex-1 min-w-0 text-lg font-extrabold text-text-primary break-words focus:outline-none">{sheet.title}</h2>
                <button type="button" data-testid="gift-ideas-cancel" onClick={onClose} className={`${LINK} text-text-secondary`}>{t('Cancel')}</button>
            </div>
            <p className="m-0 text-sm text-text-secondary break-words">{sheet.lead} {sheet.note}</p>
            <ul className="list-none m-0 px-3 py-0 rounded-xl border border-border-primary">
                {sheet.rows.map((row) => <IdeaRow key={row.id} emoji={row.emoji} title={row.title} price={row.price} label={row.label} testId={`gift-idea-${row.id}`} onClick={() => onPick(row)} />)}
                <IdeaRow emoji="✏️" title={sheet.other.title} label={sheet.other.label} testId="gift-idea-other" onClick={onOther} />
            </ul>
            {sheet.ask && <button type="button" data-testid="gift-ideas-ask" onClick={() => onAsk(sheet.ask!.giver)} className={`${LINK} self-start text-link`}>{sheet.ask.text}</button>}
        </Sheet>
    );
}

export function GiftThanksDialog({ card, onSeeOffer, onDone }: { card: GiftCardThanks; onSeeOffer: () => void; onDone: () => void }) {
    const titleId = useId();
    return (
        <Sheet testId="gift-thanks-sheet" titleId={titleId} onClose={onDone}>
            <Thanks card={card} titleId={titleId} onSeeOffer={onSeeOffer} onDone={onDone} testId="gift-thanks" inSheet />
        </Sheet>
    );
}

/** The community's price guide, read while an ideas sheet is open (null until it comes, or if it can't). */
export function useIdeasGuide(open: boolean): PricingGuideItem[] | null {
    const [guide, setGuide] = useState<PricingGuideItem[] | null>(null);
    useEffect(() => {
        if (!open) return;
        let live = true;
        void readPricingGuide().then((g) => { if (live && g) setGuide(g); });
        return () => { live = false; };
    }, [open]);
    return guide;
}

/**
 * App's one host for the moments of lib/gift-moment.ts, over every screen: the spending sheet, the ideas sheet it opens, and
 * the thank-you after the Post that opened the gift. An idea opens the composer (`onComposer`); "Something else" the blank
 * Offer; "Not sure? Ask {name} ›" a chat with them, the door "Say hello" uses; "See my Offer" the Offer just made.
 */
export function GiftMomentHost({ community: named, me, beans, onComposer, onNavigate }: {
    /**
     * The community's name as App has it (the health answer), until Home has said its own (lib/gift-moment.ts noteGiftContext).
     * Noted for every door's check too (noteAppCommunity), so a door opened before Home draws finds it.
     */
    community: string;
    me: string;
    beans: boolean;
    onComposer: (draft: ComposerDraft) => void;
    onNavigate: (tab: string, contextId?: string) => void;
}) {
    const moment: GiftMoment | null = useGiftMoment();
    useEffect(() => { noteAppCommunity(named); }, [named]);
    const guide = useIdeasGuide(moment?.kind === 'ideas');
    const close = () => showGiftMoment(null);
    if (!moment) return null;
    const { stars, community: known } = giftContext();
    const community = known || named;
    if (moment.kind === 'spend') {
        const sheet = giftSpendSheet(moment.refusal, community);
        if (!sheet) return null;
        const gift = (moment.refusal as { gift?: unknown } | null)?.gift ?? null;
        return <GiftSpendDialog sheet={sheet} onClose={close} onPost={() => showGiftMoment({ kind: 'ideas', gift })} />;
    }
    if (moment.kind === 'ideas') {
        const sheet = giftIdeasSheet({ stars, beans, guide, gift: moment.gift });
        return (
            <GiftIdeasDialog sheet={sheet} onClose={close}
                onPick={(row) => { close(); onComposer(ideaDraft(row)); }}
                onOther={() => { close(); onNavigate('map-post-offer'); }}
                onAsk={(giver) => { close(); if (giver.pubkey) onNavigate('messages', giver.pubkey); }} />
        );
    }
    const card = giftCard({ gift: null, opened: moment.opened, community, me, beans: true });
    if (card?.kind !== 'thanks') return null;
    const thanked = () => { close(); noteGiftThanked(new Date().toISOString()); };
    return (
        <GiftThanksDialog card={card} onDone={thanked}
            onSeeOffer={() => { thanked(); if (moment.postId) onNavigate('marketplace', moment.postId); }} />
    );
}
