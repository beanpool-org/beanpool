/**
 * BeanPool · Native color system
 * ------------------------------------------------------------------
 * Two layers:
 *   1. `palette` — primitive scale. Raw, role-agnostic colors. Add a new
 *      entry ONLY when a genuinely new hue/step is needed; reuse otherwise.
 *   2. `colors`  — semantic tokens. What screens actually reference
 *      (text.body, surface.card, market.offer, trust.steward …). Import
 *      from here; never hardcode hex in a component.
 *
 * One tree per colour set of the library (core's BRAND_SETS: `light` = Light, `dark` = Classic, `night` = what members
 * call Dark), built by two functions, one per scheme: lightTree() for the light set, darkTree() for every dark one. A set
 * changes only what the library gives it (the sage accent family, the card, the own chat bubble), never a local value
 * here, so `night` is `dark` with the library's themed leaves swapped in. lightColors and darkColors are the light and
 * Classic trees, exactly as before (utils/__tests__/colour-sets.test.ts holds them to a snapshot of main).
 * Brand and status roles — the brand green, buttons, danger, gold, the FAB,
 * the accent — and the phone's grounds (page, card, sunken row, the own chat
 * bubble), the four word greys, the edge of a text field, the link blue and
 * the trust levels come from @beanpool/core's brand-colours.ts, the one library
 * the phone, the web app and the manager share (docs/brand-colours.md).
 * CHANGE THOSE THERE, NEVER HERE OR IN A SCREEN.
 *
 * Fill vs ink: one token cannot be both in dark mode (emerald-500 reads on the
 * page but not under white words; emerald-700 the other way round). So a FILL
 * under words uses brand.fill / accent.fill / feedback.*.solid / action.fab
 * with text.onBrand / onAccent / onDanger / onGold; WORDS and icons use
 * brand.primary, accent.primary, feedback.*.fg.
 *
 * Color roles at a glance:
 *   emerald  → brand + OFFER + success      (the "bean"; commit buttons)
 *   orange   → NEED + primary action (FAB)
 *   amber    → TRUST tiers + star rating     (deepens with tier)
 *   sage     → app accent (chat, nav, projects, currency UI); charcoal words on its fill in dark
 *   red      → danger / destructive
 *   gray     → text, surfaces, metadata      (the calm majority)
 */

import { BRAND_SETS, brandColours, brandGreys, brandGrounds, brandScheme, POLL_CHOSEN_ALPHA, rgbaOf, type BrandSet } from '@beanpool/core';

// ── 1. Primitive palette ──────────────────────────────────────────
export const palette = {
    white: '#ffffff',
    black: '#000000',

    // Gray — neutral spine: text, surfaces, borders
    gray50: '#f9fafb',
    gray100: '#f3f4f6',
    gray200: '#e5e7eb',
    gray300: '#d1d5db',
    gray400: '#9ca3af',
    gray500: '#6b7280',
    gray600: '#4b5563',
    gray700: '#374151',
    gray800: '#1f2937',
    gray900: '#111827',
    grayAlt100: '#f2f4f7',
    slate50: '#f8fafc',
    slate100: '#f1f5f9',
    slate200: '#e2e8f0',
    slate300: '#cbd5e1',
    slate400: '#94a3b8',
    slate500: '#64748b',
    slate600: '#475569',
    slate700: '#334155',
    slate800: '#1e293b', // translucent scrims over imagery
    slate900: '#0f172a',
    zinc700: '#3f3f46',
    neutral600: '#333333',
    neutral700: '#404040',
    neutral800: '#262626',
    neutral900: '#1a1a1a',
    neutral950: '#0a0a0a',
    charcoal850: '#222822', // the dark card: a sage-tinted charcoal that lifts off the doodle ground (#141a1a)

    // Emerald — brand / offer / success
    emerald50: '#ecfdf5',
    emerald100: '#d1fae5',
    emerald200: '#a7f3d0',
    emerald300: '#6ee7b7',
    emerald400: '#34d399',
    emerald500: '#10b981',
    emerald600: '#059669',
    emerald700: '#047857',
    emerald800: '#065f46',
    emerald900: '#064e3b',
    emerald950: '#022c22',

    // Amber / gold — trust + warning
    amber50: '#fffbeb',
    amber100: '#fef3c7',
    amber200: '#fde68a',
    amber300: '#fcd34d',
    amber400: '#fbbf24',
    amber500: '#f59e0b',
    amber600: '#d97706',
    amber700: '#b45309',
    amber800: '#92400e',
    amber900: '#78350f',
    amber950: '#451a03',
    yellow50: '#fefce8',
    yellow200: '#fef08a',
    yellow300: '#fde047',
    yellow500: '#eab308',
    yellow700: '#a16207', // the star gold on white

    // Orange — need + action
    orange50: '#fff7ed',
    orange100: '#ffedd5',
    orange200: '#fed7aa',
    orange300: '#fdba74',
    orange500: '#f97316',
    orange600: '#ea580c',
    orange700: '#c2410c',
    orange800: '#9a3412',
    orange900: '#7c2d12',
    orangeAlt500: '#d97757',

    // Green / lime — founding / "live" / new-members (distinct from emerald brand)
    green50: '#f0fdf4',
    greenAlt50: '#e0fae5',
    green100: '#dcfce7',
    green200: '#bbf7d0',
    green500: '#22c55e',
    green600: '#16a34a',
    green700: '#15803d',
    green800: '#166534',
    green950: '#1a2e1a',
    lime500: '#84cc16',

    // Red — danger
    red50: '#fef2f2',
    red100: '#fee2e2',
    red200: '#fecaca',
    red300: '#fca5a5',
    red400: '#f87171',
    red500: '#ef4444',
    red600: '#dc2626',
    red700: '#b91c1c',
    red800: '#991b1b',
    red900: '#7f1d1d',
    red950: '#450a0a',

    // Violet / purple — app accent + For-You / favorites
    violet50: '#f5f3ff',
    violet100: '#ede9fe',
    violet200: '#ddd6fe',
    violet300: '#c4b5fd',
    violet500: '#8b5cf6',
    violet600: '#7c3aed',
    violet700: '#6d28d9',
    purple50: '#faf5ff',
    purple100: '#f3e8ff',
    purple700: '#7e22ce',
    purple800: '#6b21a8',

    // Indigo — category picker + circulation / forecast accents
    indigo50: '#eef2ff',
    indigo100: '#e0e7ff',
    indigo200: '#c7d2fe',
    indigo300: '#a5b4fc',
    indigo400: '#818cf8',
    indigo500: '#6366f1',
    indigo600: '#4f46e5',
    indigo700: '#4338ca',
    indigo800: '#3730a3',
    indigo900: '#312e81',
    indigo950: '#1e1b4b',

    // Blue — informational / links
    blue50: '#eff6ff',
    blue100: '#dbeafe',
    blue200: '#bfdbfe',
    blue400: '#60a5fa',
    blue500: '#3b82f6',
    blue600: '#2563eb',
    blue700: '#1d4ed8',
    blue800: '#1e40af',

    // Teal / cyan / pink — occasional accents
    teal500: '#14b8a6',
    cyan200: '#a5f3fc',
    cyan500: '#06b6d4',
    pink500: '#ec4899',
} as const;

// ── 2. Semantic tokens ────────────────────────────────────────────
/** One trust level's chip from the library's gold (`tier.*`): words, ground, outline. */
function level(chip: { ink: string; tint: string; border: string }) {
    return { fg: chip.ink, bg: chip.tint, border: chip.border };
}

/** The light scheme's tree for `set` (today only `light`). */
function lightTree(set: BrandSet) {
    const brandLight = brandColours(set);
    const ground = brandGrounds(set).phone;
    const greys = brandGreys(set);
    const quiet = brandLight.chip.quiet;
    // brand.onDark only: the brand green as words on a dark ground. ink.brand is the same in every dark set: only the
    // library's 19 themed leaves (the accent family and the own bubble, its two marks included) carry a set value, and its
    // test fails on a 20th.
    const brandDark = brandColours('dark');
    return {
    // Text
    text: {
        // The phone's four word greys, the library's (BRAND_GREYS.text.phone): a warm charcoal for headings and body;
        // secondary and muted both reach 4.5:1 on every phone ground, muted a step quieter.
        heading: greys.text.phone.heading,
        body: greys.text.phone.body,
        secondary: greys.text.phone.secondary,
        muted: greys.text.phone.muted,
        inverse: palette.white,
        link: brandLight.ink.info,   // the one link blue of both apps
        onBrand: brandLight.commit.on,   // words on brand.fill
        onAccent: brandLight.accent.on,  // words on accent.fill
        onDanger: brandLight.danger.on,  // words on feedback.danger.solid
        onGold: brandLight.gold.on,      // charcoal words on feedback.warning.solid (gold), never white
    },

    // Surfaces & borders
    surface: {
        app: ground.page,        // premium warm off-white (Claude-like)
        page: ground.page,       // page background; 'transparent' when the doodle pattern is on
        chrome: ground.page,     // bars and floating control blocks; the pattern's ground when it is on
        card: ground.card,
        subtle: ground.sunken,   // sunken warm off-white/gray
        bar: rgbaOf(ground.card, 0.95), // a bar floating over content (the map's and Pulse's filter chips)
    },
    border: {
        default: '#ebebe6',
        strong: '#dfdfd9',
        field: greys.edge.field, // the edge of a text field, or of a control only its edge marks: 3:1 on card, page and row
    },

    // Brand + accent
    brand: {
        primary: brandLight.ink.brand,      // words and icons in the brand green
        fill: brandLight.commit.fill,       // a brand-green fill under text.onBrand
        dark: brandLight.commit.hover,      // the deeper green as a border or shadow; words use primary, fills brand.fill
        tint: palette.emerald50,
        fillPressed: brandLight.commit.hover, // brand.fill while pressed, still under text.onBrand
        // The brand green as words on a dark ground: a stack screen's title on its charcoal header (text.heading as the
        // header's fill). The dark set's brand ink, 8.81:1 there; brand.primary (emerald-700) was 3.09.
        onDark: brandDark.ink.brand,
    },
    accent: {
        primary: brandLight.ink.accent,     // sage words and icons
        fill: brandLight.accent.fill,       // a sage fill under text.onAccent (white)
        tint: brandLight.chip.accent.tint,  // pale sage ground; accent.primary reads on it
        border: brandLight.chip.accent.border, // a sage chip's outline; no words on it
    },

    // Marketplace listing type — the one loud signal per card (core chip.ok / chip.need / chip.poll)
    market: {
        offer: { fg: brandLight.chip.ok.ink, bg: brandLight.chip.ok.tint },
        need: { fg: brandLight.chip.need.ink, bg: brandLight.chip.need.tint },
        poll: { fg: brandLight.chip.poll.ink, bg: brandLight.chip.poll.tint }, // the POLL chip; EVENT stays tile.event
        author: palette.gray600, // seller name on listing cards
    },

    // The card style box's two other chips (core chip.quiet / chip.info): RECURRING, a category, a group's lock,
    // "Closes in {n}d" and Closed are quiet; 👤 YOU is info. Amber stays money and caution (feedback.warning).
    chip: {
        quiet: { fg: brandLight.chip.quiet.ink, bg: brandLight.chip.quiet.tint },
        info: { fg: brandLight.chip.info.ink, bg: brandLight.chip.info.tint },
        // Learn and Local knowledge (core chip.learn, teal): the topic chip, "LOCAL KNOWLEDGE" on a page, the 📖 tile.
        learn: { fg: brandLight.chip.learn.ink, bg: brandLight.chip.learn.tint },
    },

    // Category tile tints and inks
    tile: brandLight.tile,

    // Card caption band tints and inks
    card: brandLight.card,

    // Trust tiers — the library's one gold (`tier.*`), deepening with the level, the same on both apps. Newcomer has earned
    // no gold yet and draws the quiet grey chip (`chip.quiet`), whose outline is its own ground. Single source of truth for
    // PostAuthorTrust, the Ledger, and the Trust info modal.
    trust: {
        newcomer: { fg: quiet.ink, bg: quiet.tint, border: quiet.tint },
        parent: level(brandLight.tier.resident),
        resident: level(brandLight.tier.resident),
        steward: level(brandLight.tier.steward),
        elder: level(brandLight.tier.elder),
        // A deeper gold that stays gold: 4.92:1 on the card, 4.68 on the page (amber-400 was 1.67). Stars and words, not a fill.
        star: palette.yellow700,
        founding: { fg: palette.green800, bg: 'rgba(34, 197, 94, 0.12)', border: 'rgba(34, 197, 94, 0.35)' }, // fg 6.15 on bg over the page (green700 was 4.33)
    },

    // Status / feedback
    feedback: {
        danger: { fg: brandLight.ink.danger, bg: palette.red50, border: palette.red200, solid: brandLight.danger.fill, disabled: 'rgba(239, 68, 68, 0.4)' },
        warning: { fg: brandLight.ink.warning, bg: palette.amber50, border: palette.amber200, solid: brandLight.gold.fill },
        success: { fg: brandLight.ink.success, bg: palette.emerald50, border: palette.emerald200, solid: brandLight.commit.fill },
        // solid is core's info fill (blue-600) under white words, 5.17:1 (blue-500 was 3.68).
        info: { fg: brandLight.ink.info, bg: palette.blue50, border: palette.blue500, solid: brandLight.info.fill },
    },

    // The event violet, from core's `event` fill role and `ink.event` (docs/brand-colours.md). `ink`: words and outlines (when,
    // Going / Interested, UPDATED, You're hosting), violet-800, 7.8:1 or more on every page and card. `fill` + `on`: the chosen
    // answer, Edit event, Let in ✓ (violet-700 under white, 7.1:1); `pressed`: its pressed fill. components/EventCard.tsx's
    // EVENT_ACCENT stays the raw violet the map pin and the event pages draw until their slices move to these.
    event: { ink: brandLight.ink.event, fill: brandLight.event.fill, pressed: brandLight.event.hover, on: brandLight.event.on },

    // Discrete actions
    action: {
        fab: brandLight.action.fill,
        cta: brandLight.cta.fill,   // terracotta call to action (white words)
        neutral: brandLight.neutral.fill, // a grey fill under white words: the Market's "All" type
        disabled: palette.slate300, // a button that cannot be pressed yet (welcome)
    },

    // Translucent overlays on imagery (price / recurring badges over photos)
    overlay: {
        scrim: 'rgba(30,41,59,0.85)', // slate-800 @ 85%
        scrimEdge: 'rgba(255,255,255,0.15)',
        lightFill: 'rgba(255,255,255,0.2)', // translucent white pill on colored chips
        imageViewerBg: 'rgba(0,0,0,0.92)',
        imageViewerCloseBg: 'rgba(0,0,0,0.5)',
        hero: 'rgba(0, 0, 0, 0.3)',
    },

    // Chat specific tokens
    chat: {
        // The small marks on your own bubble (core's `bubble.meta` and `bubble.read`): the time, the clock and the sent tick;
        // the two read ticks, blue.
        tickUnread: brandLight.bubble.meta,
        messageTimeMe: brandLight.bubble.meta,
        daySeparatorBg: '#ebebe6',
        quoteMeBg: 'rgba(0, 0, 0, 0.05)',
        quoteOtherBg: 'rgba(0, 0, 0, 0.04)',
        quoteTextMe: brandLight.bubble.ink, // a quote's words inside your own bubble: the bubble's words
        messageMeBg: brandLight.bubble.tint, // soft sage/mint green (WhatsApp-like sender bubble)
        messageOtherBg: '#ffffff',     // clean white receiver bubble
        messageTextMe: brandLight.bubble.ink, // dark forest charcoal text
        messageTextOther: '#1f2937',    // dark gray text
        tickRead: brandLight.bubble.read,
    },

    // Onboarding specific cards & buttons
    onboarding: {
        transferBg: 'rgba(37, 99, 235, 0.08)',
        transferBorder: 'rgba(37, 99, 235, 0.4)',
        recoverBg: 'rgba(245, 158, 11, 0.08)',
        recoverBorder: 'rgba(245, 158, 11, 0.4)',
        socialRecoverBg: 'rgba(16, 185, 129, 0.08)',
        socialRecoverBorder: 'rgba(16, 185, 129, 0.4)',
        trinityActiveBg: 'rgba(37, 99, 235, 0.08)',
        highlightBg: 'rgba(34, 197, 94, 0.08)',
        highlightBorder: 'rgba(34, 197, 94, 0.2)',
    },

    // Profile specific colors
    profile: {
        roleProviderBg: 'rgba(16, 185, 129, 0.12)',
        roleReceiverBg: 'rgba(99, 102, 241, 0.12)',
    },

    // Chat system messages colors
    chatSystem: {
        defaultBg: 'rgba(243, 244, 246, 0.8)',
        defaultBorder: 'rgba(229, 231, 235, 1)',
        // A trade's lines: the library's deal tints (the web's too), laid at 0.7.
        fundedBg: rgbaOf(brandLight.deal.held.tint, 0.7),
        releasedBg: rgbaOf(brandLight.deal.released.tint, 0.7),
        cancelledBg: rgbaOf(brandLight.deal.cancelled.tint, 0.7),
    },

    // The outline of an event's violet note (`tile.event.tint` is its ground).
    eventNote: { border: rgbaOf(brandLight.event.fill, 0.2) },

    // A poll's card and form, the poll plum (core `ink.poll`, `poll`, `chip.poll`), so a poll and an event are two colours.
    // `ink`: words and outlines; `tint`: a note's ground and a result bar; `chosenTint`: the bar of your own answer;
    // `border`: a note's outline; `fill` + `on`: Create, Send and the chosen answer's ✓.
    pollCard: {
        ink: brandLight.ink.poll, tint: brandLight.chip.poll.tint, chosenTint: rgbaOf(brandLight.poll.fill, POLL_CHOSEN_ALPHA.light),
        border: brandLight.chip.poll.tint, fill: brandLight.poll.fill, on: brandLight.poll.on,
    },
    } as const;
}

/** The dark scheme's tree for `set`: Classic (`dark`) and Dark (`night`). */
function darkTree(set: BrandSet) {
    const brandDark = brandColours(set);
    const ground = brandGrounds(set).phone;
    const greys = brandGreys(set);
    const quiet = brandDark.chip.quiet;
    return {
    // Text
    text: {
        heading: greys.text.phone.heading,
        body: greys.text.phone.body,
        secondary: greys.text.phone.secondary,
        muted: greys.text.phone.muted,
        inverse: palette.white,
        link: brandDark.ink.info,
        onBrand: brandDark.commit.on,
        onAccent: brandDark.accent.on,
        onDanger: brandDark.danger.on,
        onGold: brandDark.gold.on,
    },

    // Surfaces & borders
    surface: {
        app: ground.page,        // screen background (dark): neutral-950 in every dark set
        page: ground.page,       // page background; 'transparent' when the doodle pattern is on
        chrome: ground.page,     // bars and floating control blocks; the pattern's ground when it is on
        // Card background. #1a1a1a was 1.01:1 on the doodle ground, so cards did not lift off the page; Classic's #222822
        // (palette.charcoal850) is 1.17 there and 1.31 on surface.app, and every text ink still reads 4.5 on it (home look S4,
        // Marty's yes 2 Nov). Each dark set has its own card in the library, as light as Classic's.
        card: ground.card,
        subtle: ground.sunken,   // chips, sunken rows (dark neutral-800 in every dark set)
        bar: rgbaOf(ground.card, 0.95),
    },
    border: {
        default: palette.neutral600, // 1.19:1 on the card (#262626 vanished on the lifted card, 1.01)
        strong: palette.neutral700,
        field: greys.edge.field,
    },

    // Brand + accent
    brand: {
        primary: brandDark.ink.brand,     // emerald-400: reads on every page and card of both apps, never under white words
        fill: brandDark.commit.fill,      // emerald-700: the same deep fill as light
        dark: palette.emerald600,         // a border or shadow; never words or a fill under words
        tint: palette.emerald950,
        fillPressed: brandDark.commit.hover,
        onDark: brandDark.ink.brand,      // the same as primary: the stack header is the card in dark
    },
    accent: {
        primary: brandDark.ink.accent,      // light sage words and icons
        fill: brandDark.accent.fill,        // the same light sage as a fill, under text.onAccent (charcoal)
        tint: brandDark.chip.accent.tint,   // deep sage ground; accent.primary reads on it
        border: brandDark.chip.accent.border,
    },

    // Marketplace listing type
    market: {
        offer: { fg: brandDark.chip.ok.ink, bg: brandDark.chip.ok.tint },
        need: { fg: brandDark.chip.need.ink, bg: brandDark.chip.need.tint }, // 5.56:1 (orange-800 was 4.33)
        poll: { fg: brandDark.chip.poll.ink, bg: brandDark.chip.poll.tint },
        author: palette.gray300,
    },

    // The card style box's quiet and YOU chips (core chip.quiet / chip.info)
    chip: {
        quiet: { fg: brandDark.chip.quiet.ink, bg: brandDark.chip.quiet.tint },
        info: { fg: brandDark.chip.info.ink, bg: brandDark.chip.info.tint },
        learn: { fg: brandDark.chip.learn.ink, bg: brandDark.chip.learn.tint },
    },

    // Category tile tints and inks
    tile: brandDark.tile,

    // Card caption band tints and inks
    card: brandDark.card,

    // Trust tiers
    trust: {
        newcomer: { fg: quiet.ink, bg: quiet.tint, border: quiet.tint },
        resident: level(brandDark.tier.resident),
        steward: level(brandDark.tier.steward),
        elder: level(brandDark.tier.elder),
        star: palette.amber400,
        founding: { fg: palette.green500, bg: 'rgba(34, 197, 94, 0.12)', border: 'rgba(34, 197, 94, 0.35)' },
    },

    // Status / feedback
    feedback: {
        danger: { fg: brandDark.ink.danger, bg: palette.red950, border: palette.red800, solid: brandDark.danger.fill, disabled: 'rgba(239, 68, 68, 0.3)' },
        warning: { fg: brandDark.ink.warning, bg: palette.amber950, border: palette.amber900, solid: brandDark.gold.fill },
        success: { fg: brandDark.ink.success, bg: palette.emerald950, border: palette.emerald800, solid: brandDark.commit.fill },
        info: { fg: brandDark.ink.info, bg: palette.indigo950, border: palette.blue600, solid: brandDark.info.fill },
    },

    // violet-300 as words, 8.16:1 on the lifted card (the fill's violet-600 was 3.05 as words). The fill is the same deep violet-700
    // under white words as in light, as `brand.fill` is one deep green in both sets.
    event: { ink: brandDark.ink.event, fill: brandDark.event.fill, pressed: brandDark.event.hover, on: brandDark.event.on },

    // Discrete actions
    action: {
        fab: brandDark.action.fill,
        cta: brandDark.cta.fill,
        neutral: brandDark.neutral.fill,
        disabled: palette.neutral700,
    },

    // Translucent overlays on imagery
    overlay: {
        scrim: 'rgba(10,10,10,0.85)',
        scrimEdge: 'rgba(255,255,255,0.1)',
        lightFill: 'rgba(255,255,255,0.1)',
        imageViewerBg: 'rgba(0,0,0,0.95)',
        imageViewerCloseBg: 'rgba(0,0,0,0.6)',
        hero: 'rgba(0, 0, 0, 0.5)',
    },

    // Chat specific tokens
    chat: {
        tickUnread: brandDark.bubble.meta,
        messageTimeMe: brandDark.bubble.meta,
        daySeparatorBg: 'rgba(38, 38, 38, 0.85)',
        quoteMeBg: 'rgba(255, 255, 255, 0.06)',
        quoteOtherBg: 'rgba(255, 255, 255, 0.04)',
        quoteTextMe: brandDark.bubble.ink, // a quote's words inside your own bubble: the bubble's words
        messageMeBg: brandDark.bubble.tint, // dark green-gray in Classic
        messageOtherBg: '#262626',    // dark gray
        messageTextMe: brandDark.bubble.ink,
        messageTextOther: '#f3f4f6',
        tickRead: brandDark.bubble.read,
    },

    // Onboarding specific cards & buttons
    onboarding: {
        transferBg: 'rgba(59, 130, 246, 0.08)',
        transferBorder: 'rgba(59, 130, 246, 0.3)',
        recoverBg: 'rgba(245, 158, 11, 0.08)',
        recoverBorder: 'rgba(245, 158, 11, 0.3)',
        socialRecoverBg: 'rgba(16, 185, 129, 0.08)',
        socialRecoverBorder: 'rgba(16, 185, 129, 0.3)',
        trinityActiveBg: 'rgba(59, 130, 246, 0.08)',
        highlightBg: 'rgba(34, 197, 94, 0.08)',
        highlightBorder: 'rgba(34, 197, 94, 0.2)',
    },

    // Profile specific colors
    profile: {
        roleProviderBg: 'rgba(16, 185, 129, 0.08)',
        roleReceiverBg: 'rgba(99, 102, 241, 0.08)',
    },

    // Chat system messages colors
    chatSystem: {
        defaultBg: 'rgba(38, 38, 38, 0.8)',
        defaultBorder: 'rgba(64, 64, 64, 1)',
        fundedBg: rgbaOf(brandDark.deal.held.tint, 0.7),
        releasedBg: rgbaOf(brandDark.deal.released.tint, 0.7),
        cancelledBg: rgbaOf(brandDark.deal.cancelled.tint, 0.7),
    },

    eventNote: { border: brandDark.event.fill },

    pollCard: {
        ink: brandDark.ink.poll, tint: brandDark.chip.poll.tint, chosenTint: rgbaOf(brandDark.poll.fill, POLL_CHOSEN_ALPHA.dark),
        border: brandDark.poll.fill, fill: brandDark.poll.fill, on: brandDark.poll.on,
    },
    } as const;
}

/** Light, as before: what a screen draws in light, and the static set (utils/__tests__/static-colours-ceiling.test.ts lists who imports it). */
export const lightColors = lightTree('light');
/** Classic dark, as before. */
export const darkColors = darkTree('dark');

export const colors = lightColors;
export type AppColors = typeof colors;
export default colors;

/**
 * The phone's tree for each set of the library, built once at start. `light` and `dark` are lightColors and darkColors
 * themselves. The dark trees are typed as the light one, as ThemeContext always drew them (the dark tree has no
 * `trust.parent`; every other key is the same).
 */
export const COLOUR_SETS = Object.fromEntries(BRAND_SETS.map((set) => [set, treeFor(set)])) as { readonly [S in BrandSet]: AppColors };

function treeFor(set: BrandSet): AppColors {
    if (set === 'light') return lightColors;
    if (set === 'dark') return darkColors as unknown as AppColors;
    return (brandScheme(set) === 'dark' ? darkTree(set) : lightTree(set)) as unknown as AppColors;
}

/**
 * The flat colour the doodle tile of `set` is drawn on: the phone's surface.chrome while the pattern is on. From the
 * library (BRAND_GROUNDS.doodle.ground), sampled there from the art itself. Dark's (`night`) is the charcoal tile slice T5
 * bakes; until then no member can pick that set (the picker is T3).
 */
export function doodleGround(set: BrandSet): string {
    return brandGrounds(set).doodle.ground;
}
