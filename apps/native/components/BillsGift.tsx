/**
 * Your deals → Bills with credit someone gave the payer (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.7, the
 * follow-up the FO3 review named; the web's components/Bills.tsx does the same over lib/gift-moment.ts). The screens that
 * host Bills (the Market, a listing) draw this in place of components/Bills.tsx BillsTab, which stays free of the gift's
 * sheets so its own checks (e2e/bills-320.mjs) draw it alone.
 *
 * - **The bill's line names the giver** while the gift waits ("Your 100 Beans from Marty are waiting…", core billPaySheet
 *   `who`): from Home's `me.gift` as the phone keeps it (utils/home-store.ts readStoredHome), with the community's own name.
 *   No copy kept: the line the node's balance answer gives stays true ("Post an Offer to open your credit line…").
 * - **A Pay the node refuses** with `bill_gift_waiting` (its gift beside it) draws core's giftSpendSheet, never a red line.
 * - **"Post my Offer"** (from that sheet or the bill's own button) opens the ideas. A row closes Your deals first, as every
 *   way out of Bills does (`leave`), then opens the Offer form filled in, which comes back here after Post (`back`). "Not
 *   sure? Ask {name} ›" closes it too, once the chat with the giver is made, so the chat opens on top (as Bills' Message).
 */
import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { giftSpendSheet, type GiftSpendSheet } from '@beanpool/core';
import { useTheme } from '../app/ThemeContext';
import { BillsTab } from './Bills';
import { chatWithGiver, GiftSpendSheetView, useCommunityHere, useGiftIdeas } from './GiftSheets';
import { anchorUrl } from '../utils/node-post';
import { readStoredHome } from '../utils/home-store';
import { beansOn } from '../utils/node-profile';
import { useNodeProfile } from '../utils/use-node-profile';

export function BillsGiftTab({ me, openBillId, onBillOpened, leave }: { me: string; openBillId?: string | null; onBillOpened?: () => void; leave: () => void }) {
    const { colors } = useTheme();
    const community = useCommunityHere();
    const beans = beansOn(useNodeProfile()?.features);
    // Home's me.gift as the phone keeps it: who gave the credit that waits (null until read, or with none kept).
    const [homeGift, setHomeGift] = useState<unknown>(null);
    useEffect(() => {
        let live = true;
        void (async () => {
            const url = await anchorUrl();
            const stored = url ? await readStoredHome(me, url) : null;
            if (live) setHomeGift(stored?.answer.me?.gift ?? null);
        })().catch(() => undefined);
        return () => { live = false; };
    }, [me]);
    const [sheet, setSheet] = useState<GiftSpendSheet | null>(null);
    // The gift the refusal carried (newer than Home's copy), for the ideas' "Not sure? Ask {name} ›".
    const [refusedGift, setRefusedGift] = useState<unknown>(null);
    const ideas = useGiftIdeas({
        gift: refusedGift ?? homeGift, beans, colors, me,
        pick: (row) => { leave(); void import('../tools/doors').then((doors) => doors.openStarterOffer(row.opening, { back: true })).catch(() => undefined); },
        other: () => { leave(); router.push({ pathname: '/new-listing', params: { newPost: 'offer', after: 'back' } }); },
        ask: (key) => { void chatWithGiver(me, key, leave).catch(() => undefined); },
    });
    return (
        <>
            <BillsTab me={me} openBillId={openBillId} onBillOpened={onBillOpened} leave={leave} gift={{
                giftWho: { gift: homeGift, community },
                onGiftRefused: (e) => {
                    const drawn = giftSpendSheet(e, community);
                    if (!drawn) return false;
                    setRefusedGift((e as { gift?: unknown } | null)?.gift ?? null);
                    setSheet(drawn);
                    return true;
                },
                onPostMine: ideas.open,
            }} />
            <GiftSpendSheetView sheet={sheet} colors={colors} onClose={() => setSheet(null)} onPost={() => { setSheet(null); ideas.open(); }} />
            {ideas.sheet}
        </>
    );
}
