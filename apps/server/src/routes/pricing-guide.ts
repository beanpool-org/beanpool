/**
 * Pricing Guide Routes (#206).
 */

import Router from '@koa/router';
import type { RouteDeps } from './types.js';
import { PRICING_CATEGORIES, word } from '@beanpool/core';
import { photoValueRefusal, routePhotoValueRefusal, photoRefusalText, AVATAR_FORMAT_ERROR } from '../engine/avatar.js';
import {
    getPricingGuideItems,
    getPricingGuideItem,
    savePricingGuideItem,
    deletePricingGuideItem,
    pinPricingGuideItem,
    submitPricingReport,
    getPricingReports,
    updatePricingReportStatus,
    getPricingConfig,
    updatePricingConfig,
    seedPricingGuideIfEmpty,
} from '../db/pricing-guide-db.js';
import { runPricingAggregationCycle } from '../pricing-aggregator.js';
import { clientLimiterKey } from '../client-ip.js';
import { writeAddressHash } from '../engine/open-join.js';
import { postPhotoUrl } from '@beanpool/engine';
import { db } from '../db/db.js';
import { passesReadGate } from '../state-engine.js';
import { photoKeysRequired } from '../engine/photo-keys.js';

/** A thumbnail that is one of this node's listing photos, as the aggregator writes one (pricing-aggregator.ts). */
const LISTING_PHOTO = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/\s]*)?\/api\/marketplace\/posts\/([^/?#\s]+)\/photos\/(\d+)(?:\?\S*)?$/i;

/**
 * An item as this reader may have it. The aggregator takes a matching listing's photo as an item's thumbnail, and this
 * list is public, while a listing's photo is only for those who may read the listing (engine/photo-keys.ts). So it stays
 * only for a listing on the board for everyone who reads the board (not a group's or one person's, not hidden by
 * reports, not taken off: `active` not 1, whose photo the photo route serves to its author and the moderators only),
 * and only for a reader who may read the board here: anyone where the listings are a public read, a member of
 * a local community (with its key). Anyone else gets the item without it.
 */
function withReadersThumbnail<T extends { thumbnailUrl?: string }>(item: T, readerMayReadListings: boolean): T {
    const m = typeof item.thumbnailUrl === 'string' ? item.thumbnailUrl.trim().match(LISTING_PHOTO) : null;
    if (!m) return item;
    const postId = m[1];
    const orderNum = Number(m[2]);
    const row = db.prepare(`
        SELECT pp.updated_at, p.audience_scope, p.hidden_by_reports_at, COALESCE(p.active, 0) = 1 AS live
        FROM post_photos pp JOIN posts p ON p.id = pp.post_id
        WHERE pp.post_id = ? AND pp.order_num = ?
    `).get(postId, orderNum) as { updated_at: string | null; audience_scope: string | null; hidden_by_reports_at: string | null; live: number } | undefined;
    const onBoard = !!row && (row.audience_scope === null || row.audience_scope === 'public') && !row.hidden_by_reports_at && !!row.live;
    if (!onBoard || !readerMayReadListings) return { ...item, thumbnailUrl: undefined };
    return { ...item, thumbnailUrl: postPhotoUrl(postId, orderNum, row!.updated_at, row!.audience_scope) };
}

export function createPricingGuideRoutes(deps: RouteDeps): Router {
    const router = new Router();

    /**
     * GET /api/pricing-guide
     * Public list of items, category taxonomy, and node pricing config.
     */
    router.get('/api/pricing-guide', async (ctx) => {
        if (!deps.rateLimit(ctx, 'pricing-guide')) return;

        // `?q=a&q=b` arrives as an array: one string or none, never a value .trim() throws on.
        const category = typeof ctx.query.category === 'string' ? ctx.query.category : undefined;
        const search = typeof ctx.query.q === 'string' ? ctx.query.q : undefined;

        // A listing photo as a thumbnail only for a reader who may read that listing (withReadersThumbnail).
        const readerMayReadListings = !photoKeysRequired() || passesReadGate(ctx.state?.actor as string | undefined);
        const items = getPricingGuideItems(category, search).map(item => withReadersThumbnail(item, readerMayReadListings));
        const config = getPricingConfig();

        // Keyed photo URLs for a member: never kept by a shared cache for another reader.
        if (photoKeysRequired()) ctx.set('Cache-Control', 'private, no-store');
        ctx.body = {
            items,
            config,
            categories: PRICING_CATEGORIES,
        };
    });

    router.post('/api/pricing-guide/report', async (ctx) => {
        if (!deps.rateLimit(ctx, 'pricing-guide')) return;

        const body = (ctx.request as any).body || {};
        const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
        const reportType = body.reportType;
        const rawComment = typeof body.comment === 'string' ? body.comment.trim() : '';
        const comment = rawComment ? rawComment.slice(0, 500) : undefined;
        // Reports may be anonymous. When signed, the reporter is the verified signer; a body
        // `reporterPubkey` is never trusted (the signature middleware refuses one that differs).
        const reporterPubkey = (ctx.state as any)?.actor as string | undefined;

        if (!itemId || !reportType || !['too_high', 'too_low', 'other'].includes(reportType)) {
            ctx.status = 400;
            ctx.body = { error: word('Invalid report parameters. itemId and valid reportType required.') };
            return;
        }

        const existingItem = getPricingGuideItem(itemId);
        if (!existingItem) {
            ctx.status = 404;
            ctx.body = { error: word('Pricing guide item not found') };
            return;
        }

        // A day's reports are capped: a member's by their key, the rest by address and for the node
        // (db/pricing-guide-db.ts PRICE_REPORT_RULES, #1295 review 4126894855).
        const report = submitPricingReport(itemId, reportType, comment, reporterPubkey, () => writeAddressHash(clientLimiterKey(ctx)));
        if ('refused' in report) {
            ctx.status = 429;
            ctx.body = report.refused === 'busy'
                ? { error: word('This community is taking no more price reports from people who are not signed in today. Please try again tomorrow.'), code: 'busy' }
                : report.refused === 'member_rate_limited'
                    ? { error: word('You have sent a lot of price reports today. Please try again tomorrow.'), code: 'rate_limited' }
                    : { error: word('Too many price reports from this network today. Please try again tomorrow, or sign in first.'), code: 'rate_limited' };
            return;
        }
        ctx.body = { success: true, reportId: report.id };
    });

    /**
     * GET /api/pricing-guide/reports
     * Moderator / Admin queue of submitted price reports.
     */
    router.get('/api/pricing-guide/reports', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const status = (ctx.query.status as string) || 'pending';
        const reports = getPricingReports(status);
        ctx.body = { reports };
    });

    /**
     * POST /api/pricing-guide/reports/:id/status
     * Admin review action (accept or dismiss report).
     */
    router.post('/api/pricing-guide/reports/:id/status', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const id = ctx.params.id;
        const { status } = (ctx.request as any).body || {};

        if (!['accepted', 'dismissed'].includes(status)) {
            ctx.status = 400;
            ctx.body = { error: word('Invalid status (must be accepted or dismissed)') };
            return;
        }

        const ok = updatePricingReportStatus(id, status);
        if (!ok) {
            // Forge reliability fix: return 404 Not Found when price report does not exist
            ctx.status = 404;
            ctx.body = { error: word('Price report not found') };
            return;
        }
        ctx.body = { success: ok };
    });

    /**
     * POST /api/pricing-guide/admin/item
     * Admin create or update catalog item.
     */
    router.post('/api/pricing-guide/admin/item', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const body = (ctx.request as any).body || {};
        const { id, category, emoji, name, description, priceBeans, unit, isPinned, seasonalityHint, thumbnailUrl } = body;

        if (!category || !emoji || !name || typeof priceBeans !== 'number') {
            ctx.status = 400;
            ctx.body = { error: word('Missing required item fields (category, emoji, name, priceBeans)') };
            return;
        }
        // G9a-3: every member reads the thumbnail as stored, so a picture must be one the strip knows (#2082: own only).
        const thumbnailRefusal = routePhotoValueRefusal(thumbnailUrl);
        if (thumbnailRefusal) { ctx.status = 400; ctx.body = { error: photoRefusalText(thumbnailRefusal, AVATAR_FORMAT_ERROR) }; return; }

        const saved = savePricingGuideItem({
            id,
            category,
            emoji,
            name,
            description: description || '',
            priceBeans: Math.max(0, Math.round(priceBeans)),
            unit,
            isPinned: Boolean(isPinned),
            seasonalityHint,
            thumbnailUrl,
        });

        ctx.body = { success: true, item: saved };
    });

    /**
     * DELETE /api/pricing-guide/admin/item/:id
     * Admin delete item from catalog.
     */
    router.delete('/api/pricing-guide/admin/item/:id', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const id = ctx.params.id;
        const ok = deletePricingGuideItem(id);
        if (!ok) {
            // Forge reliability fix: return 404 Not Found status when catalog item does not exist
            ctx.status = 404;
            ctx.body = { error: word('Item not found') };
            return;
        }
        ctx.body = { success: ok };
    });

    /**
     * POST /api/pricing-guide/admin/pin
     * Admin lock/pin an item price to prevent auto-adjustment.
     */
    router.post('/api/pricing-guide/admin/pin', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const { id, isPinned } = (ctx.request as any).body || {};
        if (!id || typeof isPinned !== 'boolean') {
            ctx.status = 400;
            ctx.body = { error: word('Missing id or boolean isPinned') };
            return;
        }

        const ok = pinPricingGuideItem(id, isPinned);
        if (!ok) {
            // Forge reliability fix: return 404 Not Found when catalog item to pin does not exist
            ctx.status = 404;
            ctx.body = { error: word('Item not found') };
            return;
        }
        ctx.body = { success: ok };
    });

    /**
     * POST /api/pricing-guide/admin/config
     * Admin update node pricing multiplier, data source, seasonality toggle.
     */
    router.post('/api/pricing-guide/admin/config', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const body = (ctx.request as any).body || {};
        const config = updatePricingConfig(body);
        ctx.body = { success: true, config };
    });

    /**
     * POST /api/pricing-guide/admin/reset
     * Admin restore catalog to default shipped catalog.
     */
    router.post('/api/pricing-guide/admin/reset', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        seedPricingGuideIfEmpty(true);
        ctx.body = { success: true, message: 'Catalog reset to defaults' };
    });

    /**
     * POST /api/pricing-guide/admin/aggregate
     * Manually trigger auto-pricing aggregation cycle.
     */
    router.post('/api/pricing-guide/admin/aggregate', async (ctx) => {
        if (!(await deps.checkAdminAuth(ctx as any))) return;

        const result = runPricingAggregationCycle();
        ctx.body = { success: true, ...result };
    });

    return router;
}
