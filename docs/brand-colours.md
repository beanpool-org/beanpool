# Brand colours

**Change a colour in `packages/beanpool-core/src/brand-colours.ts`, never in a screen.** That file is the one place
the phone, the web app and the manager take their brand and status colours from. Change a value there and every app
follows; a screen names a role (`colors.brand.fill`, `var(--bp-cta-fill)`), never a hex.

The phone's old "Light Color Scheme" choice (Classic / Earth / Slate) is gone (#1904). Looks come back as sets, below
(design `DESIGN-themes-fable.md`, with Marty and Damo's decisions of 12 Nov 2026).

## Sets: Light, Classic and Dark

A **set** is one complete column of colours. There are three, on both apps:

| set in code | members see | what it is | scheme |
|---|---|---|---|
| `light` | Light | BeanPool Classic in light, as it has always been | light |
| `dark` | Classic | BeanPool Classic in dark: olive pages, the green doodle. **The default on both apps** (`DEFAULT_BRAND_SET`) | dark |
| `night` | Dark | charcoal and bright blue (`#4cc2ff`), always dark | dark |

**Three looks: Classic, Light and Dark. Each one is measured on both apps before a change merges. No fourth look without
Marty's word** (Marty, 27 Dec 2026, on `DESIGN-looks-colour-roles-2612-fable.md`). "Same as phone" is a choice, not a look: it
picks Light or Classic. What measures them:

| app | Light | Classic | Dark | check |
|---|---|---|---|---|
| phone | gated | gated | gated | `native_dark_contrast` |
| web | from slice S1 | gated | from slice S1 | `pwa_dark_classes` |
| the library itself | gated | gated | gated | `brand-colours.test.ts` |

So `dark` in code is Classic's dark column, exactly as before; the look a member calls **Dark** is `night`.
`brandColours('light')`, `brandColours('dark')`, `brandCssVariableMap('light')`, `brandCssVariableMap('dark')` and
`INK_GROUNDS` are what they were before sets: the test holds every value, and Dark's and the grounds, to snapshots of main
(6513fb9e and 3ba2ee0c), but for the roles it lists as added since and one colour that moved, `ink.info` in Light.
Dusk and Ember were dropped (12 Nov). The picker
(slice T3, Settings → Appearance on both apps) lists Same as phone (Light when the phone is light, Classic when it is dark),
Classic, Light and Dark, and both apps open in Classic. One core function, `resolveLook` (`look.ts`), turns the stored
choice (`system`, `dark` = Classic, `light`, `night` = Dark) into a set; a value it does not know is Classic.

**What a set may change.** Only 19 roles carry a Dark value of their own: the sage accent family (`accent.*`,
`sage.fill`, `sage.hover`, `chip.accent.*`, `ink.accent`), the grey chip, tile and card band (`chip.quiet.*`,
`tile.general.*`, `card.sage.*`, which take Dark's own grey, never the blue), and your own chat bubble (`bubble.*`: its time and
read ticks, 27 Dec 2026, made 17 into 19). Every other role, green, red, gold, orange, violet and the rest, is the same in
every set; the test fails on a 20th. The grounds and the greys (below) may differ too, in hue only.
The names `sage` and `nature` stay: in Dark they name the accent family and the grey ramp by their Classic colour.

**The rule that makes a set cheap to check: it changes hue, never lightness.** Each of Dark's greys, grounds, tints and
borders is within 2 % of Classic dark's contrast against itself (the largest is 0.83 %, `chip.accent.tint`), and
one-sided: the dark half (ramp 600 to 950, every page, card, tint, border and the bubble) is never lighter than
Classic's, the light half (ramp 50 to 500, the grey words, a field's edge, the doodle's line) never darker. A pair of words and
ground that passes 4.5 is always a light colour on a dark one, so every pair that reads in Classic dark reads as well or
better in Dark, on every screen, without opening it. The blue accent is the one free colour and is judged directly:
its words, its ink on every ground of Dark, its fill as a dot or bar at 3:1. A test also keeps every set's accent at
least 30 degrees of hue from danger, warning, Need and success (an ember `#ff8a5c` fails it: why Ember is out).

## The rule (option C, Marty 14 Oct 2026)

1. **Calls to action and commit buttons** (terracotta, emerald, red, orange): white words on a fill one step
   deeper than before. Hover (web) and pressed (phone) go darker, never lighter.
2. **Gold** (Vouch, Approve, rating): charcoal words on amber-500, amber-400 on hover. Never white words on gold.
3. **Small badges and chips** (the verified tick, Offer/Need, counts): dark ink on a pale tint in light, pale ink on a
   deep tint in dark.

Buttons keep the same deep fill in both themes; only inks and chips change with the theme.

**The accent is sage green.** Who decided what:

- Marty, 14 Oct 2026: the accent is sage, the web's nature-600, `#647664`, as the fill under white words in light.
- Built by #1904, then kept by Marty on 14 Oct 2026 after he saw it: in dark the accent is a light sage (nature-300,
  `#c0ccc0`) as both words and fill, with charcoal words on the fill, as gold has; pressing lightens it.
- #1904's own calls, which Marty has not been asked about: as words in light the accent is a half step deeper, `#5b6b5b`
  (between nature-600 and 700), because `#647664` reaches only 4.23:1 on the phone's sunken rows and 4.43 on the web's
  page; and the accent's border is `chip.accent.border` (nature-200 in light, nature-800 in dark).

- Director, 16 Oct 2026 (PR #1997, the web app opens dark): a sage **button with words** is `sage`, the accent's light
  values in both themes, so it is a deep button in dark as every other button is (the accent's light sage drew a light
  block on the dark page). The accent's light sage in dark stays for the send button, unread and count badges,
  progress and selected toggles.

On the phone, words and icons on `accent.fill` use `text.onAccent`, never `text.inverse` or white
(`accent-fill-words.test.ts` fails on any other).

## The bar

Every pair is at least **4.5:1** (WCAG 2.x AA for normal text), in every set. Members read at 320 dp with text at
130 %, in the sun, where a button label is still "small" text; 3.0 is allowed only for a role listed in
`LARGE_TEXT_ROLES` (none today). One role is not words: the edge of a text field, `edge.field`, is held to **3:1** (`EDGE_BAR`;
WCAG 2.x 1.4.11, the edge of a control that nothing else marks).
`packages/beanpool-core/src/__tests__/brand-colours.test.ts` computes every pair and
fails below the bar: words on each fill and its hover, each chip's ink on its tint, and each ink on every page and
card of both apps (`INK_GROUNDS`; the test reads the web's three grounds per theme from `apps/pwa/src/index.css`, so
a new or changed web ground is judged too). In dark the web's `--bg-secondary` (`#384038`) is the hardest ground.
The web's hover row (`web.hover`) is harder still, a mid grey in the dark looks, so it is not in `INK_GROUNDS`: only the inks
in `HOVER_ROW_INKS` (`danger`, `warning`, `event`, `learn`, `info`, `poll`), the trust levels and the web's own words are judged
there. `ink.brand`, `ink.success`, `ink.accent` and `ink.terra` do not read on it in every look.

That test judges the library's own pairs. A screen can still set them wrong: the Save Profile button was `text.heading`
under `text.inverse`, the same `#ffffff` in dark, for two weeks. Two checks read the screens: `pwa_dark_classes` draws the
web app's class strings in dark, and `native_dark_contrast` (`apps/native/utils/button-contrast.ts`, run by
`scripts/test-all.sh`) reads the phone's `app/`, `components/` and `tools/`, pairs each piece of words with the background its own
screen sets behind it, and fails below the bar in light or dark, naming `file:line` and both colours. A fill under words
is `brand.fill` / `accent.fill` / `feedback.*.solid` with `text.onBrand` / `onAccent` / `onDanger` / `onGold`, never a
`text.*` token under `text.inverse`. A reviewed exception goes in `apps/native/utils/button-contrast-exceptions.ts` with a
reason and the two lines the report prints beside the colours (it excuses that pair, not the same colours elsewhere in the
file); one that excuses nothing fails. The report also says how much it could not read (a style table built in another file,
or handed to a child as a prop adds no colours), and the check fails when that number grows.

## The roles

Fill roles have `fill`, `hover` (pressed on the phone) and `on` (the words). The test checks that every row below
matches the file, in all three columns. A Dark value that equals Classic's is the role keeping Classic dark's colour.

| role | Light (`light`) | Classic (`dark`) | Dark (`night`) |
|---|---|---|---|
| `cta.fill` | `#b85236` | `#b85236` | `#b85236` |
| `cta.hover` | `#a3472e` | `#a3472e` | `#a3472e` |
| `cta.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `commit.fill` | `#047857` | `#047857` | `#047857` |
| `commit.hover` | `#065f46` | `#065f46` | `#065f46` |
| `commit.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `event.fill` | `#6d28d9` | `#6d28d9` | `#6d28d9` |
| `event.hover` | `#5b21b6` | `#5b21b6` | `#5b21b6` |
| `event.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `poll.fill` | `#86198f` | `#86198f` | `#86198f` |
| `poll.hover` | `#701a75` | `#701a75` | `#701a75` |
| `poll.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `action.fill` | `#c2410c` | `#c2410c` | `#c2410c` |
| `action.hover` | `#9a3412` | `#9a3412` | `#9a3412` |
| `action.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `danger.fill` | `#b91c1c` | `#b91c1c` | `#b91c1c` |
| `danger.hover` | `#991b1b` | `#991b1b` | `#991b1b` |
| `danger.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `info.fill` | `#2563eb` | `#2563eb` | `#2563eb` |
| `info.hover` | `#1d4ed8` | `#1d4ed8` | `#1d4ed8` |
| `info.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `neutral.fill` | `#555555` | `#555555` | `#555555` |
| `neutral.hover` | `#333333` | `#333333` | `#333333` |
| `neutral.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `gold.fill` | `#f59e0b` | `#f59e0b` | `#f59e0b` |
| `gold.hover` | `#fbbf24` | `#fbbf24` | `#fbbf24` |
| `gold.on` | `#1d231d` | `#1d231d` | `#1d231d` |
| `accent.fill` | `#647664` | `#c0ccc0` | `#4cc2ff` |
| `accent.hover` | `#526052` | `#dce3dc` | `#8ad8ff` |
| `accent.on` | `#ffffff` | `#1d231d` | `#0e1620` |
| `sage.fill` | `#647664` | `#647664` | `#0f73c6` |
| `sage.hover` | `#526052` | `#526052` | `#0c5ea2` |
| `sage.on` | `#ffffff` | `#ffffff` | `#ffffff` |
| `chip.ok.tint` | `#d1fae5` | `#022c22` | `#022c22` |
| `chip.ok.ink` | `#065f46` | `#6ee7b7` | `#6ee7b7` |
| `chip.need.tint` | `#ffedd5` | `#7c2d12` | `#7c2d12` |
| `chip.need.ink` | `#9a3412` | `#fdba74` | `#fdba74` |
| `chip.warn.tint` | `#fef3c7` | `#451a03` | `#451a03` |
| `chip.warn.ink` | `#92400e` | `#fcd34d` | `#fcd34d` |
| `chip.danger.tint` | `#fee2e2` | `#450a0a` | `#450a0a` |
| `chip.danger.ink` | `#b91c1c` | `#fca5a5` | `#fca5a5` |
| `chip.accent.tint` | `#eef1ee` | `#384038` | `#174061` |
| `chip.accent.ink` | `#5b6b5b` | `#c0ccc0` | `#4cc2ff` |
| `chip.accent.border` | `#dce3dc` | `#434e43` | `#1f4e73` |
| `chip.poll.tint` | `#fae8ff` | `#4a044e` | `#4a044e` |
| `chip.poll.ink` | `#86198f` | `#f0abfc` | `#f0abfc` |
| `chip.quiet.tint` | `#eef1ee` | `#434e43` | `#474b55` |
| `chip.quiet.ink` | `#526052` | `#c0ccc0` | `#c5c9d1` |
| `chip.info.tint` | `#dbeafe` | `#172554` | `#172554` |
| `chip.info.ink` | `#1e40af` | `#93c5fd` | `#93c5fd` |
| `chip.learn.tint` | `#ccfbf1` | `#042f2e` | `#042f2e` |
| `chip.learn.ink` | `#115e59` | `#5eead4` | `#5eead4` |
| `tier.resident.tint` | `#fffbeb` | `#451a03` | `#451a03` |
| `tier.resident.ink` | `#92400e` | `#fbbf24` | `#fbbf24` |
| `tier.resident.border` | `#fde68a` | `#78350f` | `#78350f` |
| `tier.steward.tint` | `#fef3c7` | `#451a03` | `#451a03` |
| `tier.steward.ink` | `#92400e` | `#fcd34d` | `#fcd34d` |
| `tier.steward.border` | `#fcd34d` | `#92400e` | `#92400e` |
| `tier.elder.tint` | `#fde68a` | `#78350f` | `#78350f` |
| `tier.elder.ink` | `#92400e` | `#fde68a` | `#fde68a` |
| `tier.elder.border` | `#f59e0b` | `#d97706` | `#d97706` |
| `deal.held.tint` | `#d1fae5` | `#022c22` | `#022c22` |
| `deal.held.ink` | `#065f46` | `#6ee7b7` | `#6ee7b7` |
| `deal.held.border` | `#10b981` | `#34d399` | `#34d399` |
| `deal.released.tint` | `#a7f3d0` | `#064e3b` | `#064e3b` |
| `deal.released.ink` | `#065f46` | `#6ee7b7` | `#6ee7b7` |
| `deal.released.border` | `#059669` | `#10b981` | `#10b981` |
| `deal.cancelled.tint` | `#fee2e2` | `#450a0a` | `#450a0a` |
| `deal.cancelled.ink` | `#991b1b` | `#fca5a5` | `#fca5a5` |
| `deal.cancelled.border` | `#ef4444` | `#f87171` | `#f87171` |
| `tile.food.tint` | `#ffedd5` | `#431407` | `#431407` |
| `tile.food.ink` | `#9a3412` | `#fdba74` | `#fdba74` |
| `tile.services.tint` | `#dbeafe` | `#172554` | `#172554` |
| `tile.services.ink` | `#1e40af` | `#93c5fd` | `#93c5fd` |
| `tile.labour.tint` | `#fef3c7` | `#451a03` | `#451a03` |
| `tile.labour.ink` | `#92400e` | `#fcd34d` | `#fcd34d` |
| `tile.tools.tint` | `#e7e5e4` | `#292524` | `#292524` |
| `tile.tools.ink` | `#292524` | `#d6d3d1` | `#d6d3d1` |
| `tile.goods.tint` | `#ebe6df` | `#5b5046` | `#5b5046` |
| `tile.goods.ink` | `#5b5046` | `#ebe6df` | `#ebe6df` |
| `tile.garden.tint` | `#ecfccb` | `#1a2e05` | `#1a2e05` |
| `tile.garden.ink` | `#3f6212` | `#bef264` | `#bef264` |
| `tile.housing.tint` | `#fcedea` | `#3c180e` | `#3c180e` |
| `tile.housing.ink` | `#863b28` | `#f0bcab` | `#f0bcab` |
| `tile.transport.tint` | `#cffafe` | `#083344` | `#083344` |
| `tile.transport.ink` | `#155e75` | `#67e8f9` | `#67e8f9` |
| `tile.education.tint` | `#e0e7ff` | `#1e1b4b` | `#1e1b4b` |
| `tile.education.ink` | `#3730a3` | `#a5b4fc` | `#a5b4fc` |
| `tile.arts.tint` | `#fce7f3` | `#500724` | `#500724` |
| `tile.arts.ink` | `#9d174d` | `#f9a8d4` | `#f9a8d4` |
| `tile.health.tint` | `#ccfbf1` | `#042f2e` | `#042f2e` |
| `tile.health.ink` | `#115e59` | `#5eead4` | `#5eead4` |
| `tile.care.tint` | `#ffe4e6` | `#4c0519` | `#4c0519` |
| `tile.care.ink` | `#9f1239` | `#fda4af` | `#fda4af` |
| `tile.animals.tint` | `#d1fae5` | `#022c22` | `#022c22` |
| `tile.animals.ink` | `#065f46` | `#6ee7b7` | `#6ee7b7` |
| `tile.tech.tint` | `#e0f2fe` | `#082f49` | `#082f49` |
| `tile.tech.ink` | `#075985` | `#7dd3fc` | `#7dd3fc` |
| `tile.energy.tint` | `#fef9c3` | `#422006` | `#422006` |
| `tile.energy.ink` | `#854d0e` | `#fde047` | `#fde047` |
| `tile.mindset.tint` | `#fae8ff` | `#4a044e` | `#4a044e` |
| `tile.mindset.ink` | `#86198f` | `#f0abfc` | `#f0abfc` |
| `tile.general.tint` | `#eef1ee` | `#384038` | `#3a3e46` |
| `tile.general.ink` | `#434e43` | `#c0ccc0` | `#c5c9d1` |
| `tile.event.tint` | `#ede9fe` | `#2e1065` | `#2e1065` |
| `tile.event.ink` | `#5b21b6` | `#c4b5fd` | `#c4b5fd` |
| `tile.pulse.tint` | `#fef3c7` | `#451a03` | `#451a03` |
| `tile.pulse.ink` | `#92400e` | `#fcd34d` | `#fcd34d` |
| `card.sage.tint` | `#eef1ee` | `#384038` | `#3a3e46` |
| `card.sage.ink` | `#5b6b5b` | `#c0ccc0` | `#c5c9d1` |
| `card.sky.tint` | `#e0f2fe` | `#082f49` | `#082f49` |
| `card.sky.ink` | `#075985` | `#7dd3fc` | `#7dd3fc` |
| `card.blue.tint` | `#dbeafe` | `#172554` | `#172554` |
| `card.blue.ink` | `#1e40af` | `#93c5fd` | `#93c5fd` |
| `card.indigo.tint` | `#e0e7ff` | `#1e1b4b` | `#1e1b4b` |
| `card.indigo.ink` | `#3730a3` | `#a5b4fc` | `#a5b4fc` |
| `card.violet.tint` | `#ede9fe` | `#2e1065` | `#2e1065` |
| `card.violet.ink` | `#5b21b6` | `#c4b5fd` | `#c4b5fd` |
| `card.plum.tint` | `#fae8ff` | `#4a044e` | `#4a044e` |
| `card.plum.ink` | `#86198f` | `#f0abfc` | `#f0abfc` |
| `card.pink.tint` | `#fce7f3` | `#500724` | `#500724` |
| `card.pink.ink` | `#9d174d` | `#f9a8d4` | `#f9a8d4` |
| `card.rose.tint` | `#ffe4e6` | `#4c0519` | `#4c0519` |
| `card.rose.ink` | `#9f1239` | `#fda4af` | `#fda4af` |
| `card.clay.tint` | `#fcedea` | `#3c180e` | `#3c180e` |
| `card.clay.ink` | `#863b28` | `#f0bcab` | `#f0bcab` |
| `card.orange.tint` | `#ffedd5` | `#431407` | `#431407` |
| `card.orange.ink` | `#9a3412` | `#fdba74` | `#fdba74` |
| `card.yellow.tint` | `#fef9c3` | `#422006` | `#422006` |
| `card.yellow.ink` | `#854d0e` | `#fde047` | `#fde047` |
| `card.lime.tint` | `#ecfccb` | `#1a2e05` | `#1a2e05` |
| `card.lime.ink` | `#3f6212` | `#bef264` | `#bef264` |
| `card.green.tint` | `#d1fae5` | `#022c22` | `#022c22` |
| `card.green.ink` | `#065f46` | `#6ee7b7` | `#6ee7b7` |
| `card.teal.tint` | `#ccfbf1` | `#042f2e` | `#042f2e` |
| `card.teal.ink` | `#115e59` | `#5eead4` | `#5eead4` |
| `card.sand.tint` | `#ebe6df` | `#5b5046` | `#5b5046` |
| `card.sand.ink` | `#5b5046` | `#ebe6df` | `#ebe6df` |
| `card.amber.tint` | `#fef3c7` | `#451a03` | `#451a03` |
| `card.amber.ink` | `#92400e` | `#fcd34d` | `#fcd34d` |
| `ink.brand` | `#047857` | `#34d399` | `#34d399` |
| `ink.success` | `#047857` | `#34d399` | `#34d399` |
| `ink.danger` | `#b91c1c` | `#fca5a5` | `#fca5a5` |
| `ink.warning` | `#92400e` | `#fbbf24` | `#fbbf24` |
| `ink.accent` | `#5b6b5b` | `#c0ccc0` | `#4cc2ff` |
| `ink.terra` | `#a3472e` | `#e5967f` | `#e5967f` |
| `ink.event` | `#5b21b6` | `#c4b5fd` | `#c4b5fd` |
| `ink.learn` | `#115e59` | `#5eead4` | `#5eead4` |
| `ink.info` | `#1d4ed8` | `#93c5fd` | `#93c5fd` |
| `ink.poll` | `#86198f` | `#f0abfc` | `#f0abfc` |
| `map.ring` | `#92400e` | `#d4a24e` | `#d4a24e` |
| `bubble.tint` | `#d8f2e1` | `#1e2923` | `#0f283c` |
| `bubble.ink` | `#1e291e` | `#e6f4ea` | `#e8f4ff` |
| `bubble.meta` | `#526052` | `#9eaf9e` | `#c5c9d1` |
| `bubble.read` | `#1d4ed8` | `#93c5fd` | `#4cc2ff` |

What each is for, and its ratios (the same in both themes for fills; lowest page or card for inks):

| role | used for | light | dark |
|---|---|---|---|
| `cta` | Start a community, + ADD POST, Save | 4.89 / hover 6.00 | same |
| `commit` | Accept, Send Beans, Message, Join; the phone's `brand.fill` | 5.48 / 7.68 | same |
| `event` | an event's answer: the chosen Going / Interested, Edit event, Let in ✓ (white words; `ink.event` is the same violet as words) | 7.10 / hover 8.98 | same |
| `poll` | a poll's button and chosen answer (white words; `ink.poll` is the same plum as words). The poll cards draw violet until slice S7 | 8.24 / hover 10.03 | same |
| `action` | the phone's floating + button, the Need toggle | 5.18 / 7.31 | same |
| `danger` | Submit report, Remove, Delete, alert badges | 6.47 / 8.31 | same |
| `info` | the web's onboarding blue: Next, Join, Open, Install, Save my area | 5.17 / hover 6.70 | same |
| `neutral` | grey: a web button while it sends; the install banner's How? while open (hover) | 7.46 / hover 12.63 | same |
| `gold` | Vouch, Approve, rating (charcoal words) | 7.46 / 9.60 | same |
| `accent` | chat's send and unread badge, progress, selected toggles | 4.86 / hover 6.66 | 9.65 / 12.26 (charcoal words) |
| `sage` | the sage accent as a button with words (web: + Create Group, + Propose, + Propose Decision, Submit Decision) | 4.86 / hover 6.66 | same |
| `chip.ok` / `need` / `warn` / `danger` | verified tick and Offer (`ok`), Need, counts | 6.78 / 6.38 / 6.37 / 5.30 | 9.94 / 5.56 / 10.39 / 8.51 |
| `chip.accent` | a selected sage chip, the accent's pale ground | 4.99 | 6.45 |
| `chip.poll` | the Market's POLL chip: the `card.plum` pair, so a poll and an event (`tile.event`, violet) are two hues (card style box, Marty 4 Nov 2026) | 7.08 | 8.41 |
| `chip.quiet` | the grey chip that carries no news: RECURRING, a category, a group's lock, "Closes in {n}d", Closed (amber keeps meaning money or caution) | 5.85 | 5.25 |
| `chip.info` | the blue 👤 YOU chip: the `tile.services` pair | 7.15 | 8.15 |
| `chip.learn` | Learn and Local knowledge: the topic chip, "LOCAL KNOWLEDGE", the 📖 tile: the `card.teal` pair (DESIGN-local-knowledge-fable.md §3.1) | 6.73 | 9.78 |
| `tier.resident` / `steward` / `elder` | trust levels: one gold that deepens (Marty, 27 Dec 2026: the phone's gold on both apps). Ink on its tint; as plain words it reads on every page, card and hover row too (5.71 or more in light, 5.22 in dark). `border` is decoration. **Newcomer has no role of its own: it is `chip.quiet`** | 6.84 / 6.37 / 5.69 | 8.97 / 10.39 / 7.28 |
| `deal.held` / `released` / `cancelled` | a trade's lines in a DM (held in trust, released, cancelled): the web lays the tint at 40 % over the chat (`DEAL_TINT_ALPHA`, drawn from the plain rgba variable `--bp-deal-<name>-wash`: no color-mix, which old Android WebViews drop), the phone at 70 %; light is the web as it was | 6.88 / 6.55 / 7.25 | 8.23 / 6.85 / 7.10 |
| `tile.<cat>` | category tiles: listings, events, Pulse; sticker outline and word in ink on tint | 6.31 – 12.08 | 6.31 – 11.19 |
| `card.<hue>` | card caption bands: caption words, "Tune" and "…" in ink on tint | 5.0 – 8.1 | 6.3 – 11.2 |
| `ink.brand` | the brand green as words and icons | 4.77 | 5.58 |
| `ink.success` | success messages, ticks | 4.77 | 5.58 |
| `ink.danger` | errors, destructive links | 5.63 | 5.65 |
| `ink.warning` | gold as words: Action Required, tips, nudges | 6.17 | 6.42 |
| `ink.accent` | the sage accent as words and icons | 4.94 | 6.45 |
| `ink.terra` | terracotta as words: the manager's links, labels, hovered titles | 5.22 | 4.60 |
| `ink.event` | the event violet as words and outlines: when, the answer's outline and words, "You're hosting" (the `tile.event` inks) | 7.82 | 5.81 |
| `ink.learn` | Learn's teal as words and icons: "See all ›", "In Learn: …" (the `chip.learn` ink) | 6.60 | 7.25 |
| `ink.info` | the link blue as words, outlines, rings, progress, on both apps; light was `#2563eb` until 27 Dec 2026, 4.498 on the phone's sunken row and 4.16 on a hover row | 5.83, hover row 5.40 | 5.95, hover row 4.83 |
| `ink.poll` | the poll plum as words and outlines (the `chip.poll` ink) | 7.17, hover row 6.64 | 6.09, hover row 4.95 |
| `map.ring` | a community's area on a map, a thin dashed line and never words: judged at 3:1 on the map's own grounds (`MAP_GROUNDS`), and read with the map's theme, not the app's (`areaRingColour`); the web and the manager only have OSM's light map, so they draw the light one in both themes | 4.18 | 3.65 |
| `bubble` | your own chat bubble on the phone, words on its ground. Phone only (`PHONE_ONLY_ROLES`): no CSS variable or Tailwind name; the web's own bubble is the `sage` button until chat slice CH1 gives it this one | 12.73 | 13.24 |
| `bubble.meta` | on that bubble: the time, "edited", the clock and the sent tick (`DESIGN-chat-whatsapp-2612-fable.md` §6); no screen draws it before CH1 | 5.61 | 6.50 (Dark 9.11) |
| `bubble.read` | on that bubble: the read ticks, blue in every look; no screen draws it before CH1 | 5.65 | 8.34 (Dark 7.54) |

### Dark (`night`): the lowest pair of each themed role, and the ones that keep Classic's colour

Computed by the library's own formula; "lowest" is across every ground of the set, both apps. Classic dark beside it.

| pair | bar | Classic (`dark`) | Dark (`night`) |
|---|---|---|---|
| `accent.on` on `accent.fill` | 4.5 | 9.65 | 9.07 |
| white on `sage.fill` | 4.5 | 4.86 | 4.90 |
| `sage.fill` against the web page | 3.0 | 3.29 | 3.28 |
| `ink.accent`, lowest ground (the web's sunken row) | 4.5 | 6.45 | 5.35 |
| `accent.fill` as a dot or badge, lowest ground | 3.0 | 6.45 | 5.35 |
| `chip.accent` ink on tint | 4.5 | 6.45 | 5.39 |
| `chip.quiet` ink on tint | 4.5 | 5.25 | 5.26 |
| `tile.general`, `card.sage` ink on tint | 4.5 | 6.45 | 6.46 |
| `bubble` ink on tint (phone) | 4.5 | 13.24 | 13.55 |
| the web's muted words (ramp 400) on page / card / sunken | 4.5 | 6.93 / 5.72 / 4.64 | 6.98 / 5.74 / 4.66 |
| `ink.brand` / `ink.danger` / `ink.warning` / `ink.terra` / `ink.event`, lowest | 4.5 | 5.58 / 5.65 / 6.42 / 4.60 / 5.81 | 5.58 / 5.65 / 6.43 / 4.60 / 5.81 |
| the phone card off the doodle's ground / off the page | 1.15 / 1.25 | 1.17 / 1.31 | 1.16 / 1.31 |
| the web card off the page; the sunken row off the card | none | 1.21 / 1.23 | 1.21 / 1.23 |

## The greys

The words a page is mostly made of, and the edge of a text field: `BRAND_GREYS`, one set's with `brandGreys(set)`. They may
differ in Dark by hue, as the grounds may, so they are not among the roles above. The two apps keep their own word greys
(the phone's neutral, the web's sage). The phone reads them (`constants/colors.ts`: `text.*`, `border.field`, since slice
S5); the web's `index.css` does from slice S1, and gets no CSS variable or Tailwind name before that. The test checks every row.

| grey | Light (`light`) | Classic (`dark`) | Dark (`night`) |
|---|---|---|---|
| `text.phone.heading` | `#1c1d1a` | `#ffffff` | `#ffffff` |
| `text.phone.body` | `#2d2f2a` | `#f3f4f6` | `#f3f4f6` |
| `text.phone.secondary` | `#55574f` | `#9ca3af` | `#9ca3af` |
| `text.phone.muted` | `#686a63` | `#898f99` | `#898f99` |
| `text.web.primary` | `#1d231d` | `#f6f4f0` | `#f6f4f0` |
| `text.web.secondary` | `#384038` | `#dce3dc` | `#e0e2e6` |
| `text.web.muted` | `#5b6b5b` | `#9eaf9e` | `#a5abb8` |
| `edge.field` | `#748874` | `#809380` | `#878ea0` |

| grey | used for | bar | Light | Classic | Dark |
|---|---|---|---|---|---|
| `text.phone.*` | the phone's `text.heading`, `body`, `secondary` and `muted`, unchanged; the lowest is `muted` | 4.5 | 4.77 | 4.63 | 4.65 |
| `text.web.primary`, `secondary` | headings and body; the lowest is on a hover row | 4.5 | 12.91, 8.64 | 7.93, 6.67 | 7.95, 6.73 |
| `text.web.muted` | captions, hints, times. Light is a half step deeper than the `--text-muted` it replaces (`#647664`, 4.43 on the page). On a hover row in the dark looks quiet words are `chip.quiet`'s ink, not this (3.77) | 4.5 | 4.57 | 4.64 | 4.66 |
| `edge.field` | the edge of a text field, or of any control whose edge is all that marks it, on both apps (the web's `--border-input` is 1.66 on Light's card). Never on a hover row in the dark looks (2.66) | 3.0 | 3.07 | 3.27 | 3.27 |

## The grounds

The pages, cards and rows words sit on, per set, in `BRAND_GROUNDS` (`brandGrounds(set)`). Classic's are the values the
apps declare today (the phone's `constants/colors.ts` and `app/ThemeContext.tsx`, the web's `index.css` and
`tailwind.config.js`); slices T1 (web) and T2 (phone) point the apps at these. `INK_GROUNDS` and `WEB_INK_GROUNDS` are
derived from them (`brandInkGrounds(set)`, `brandWebInkGrounds(set)`), and the manager's three dark grounds stay in
`MANAGER_GROUNDS` (Classic dark only: the manager has no picker). The test checks that every row below matches the file.

| ground | Light (`light`) | Classic (`dark`) | Dark (`night`) |
|---|---|---|---|
| `doodle.ground` | `#f1f1e4` | `#141a1a` | `#17191c` |
| `doodle.line` | `#c1c4b3` | `#303a37` | `#343841` |
| `phone.page` | `#faf9f6` | `#0a0a0a` | `#0a0a0a` |
| `phone.card` | `#ffffff` | `#222822` | `#24262c` |
| `phone.sunken` | `#f1efea` | `#262626` | `#262626` |
| `web.page` | `#f6f4f0` | `#1d231d` | `#202126` |
| `web.card` | `#ffffff` | `#2a322a` | `#2d3036` |
| `web.sunken` | `#fbfaf8` | `#384038` | `#3a3e46` |
| `web.hover` | `#ebe6df` | `#434e43` | `#474b55` |
| `web.banner` | `#fbfaf8` | `#1d231d` | `#202126` |
| `web.ramp.50` | `#f6f7f6` | `#f6f7f6` | `#f6f7f8` |
| `web.ramp.100` | `#eef1ee` | `#eef1ee` | `#f0f1f3` |
| `web.ramp.200` | `#dce3dc` | `#dce3dc` | `#e0e2e6` |
| `web.ramp.300` | `#c0ccc0` | `#c0ccc0` | `#c5c9d1` |
| `web.ramp.400` | `#9eaf9e` | `#9eaf9e` | `#a5abb8` |
| `web.ramp.500` | `#809380` | `#809380` | `#878ea0` |
| `web.ramp.600` | `#647664` | `#647664` | `#6b7180` |
| `web.ramp.700` | `#526052` | `#526052` | `#575c69` |
| `web.ramp.800` | `#434e43` | `#434e43` | `#474b55` |
| `web.ramp.900` | `#384038` | `#384038` | `#3a3e46` |
| `web.ramp.950` | `#1d231d` | `#1d231d` | `#202126` |

- **The doodle** is the wallpaper both apps draw behind their pages, one baked tile per scheme. `doodle.ground` is the
  tile's own ground (the phone's surface.chrome, the web's `--pattern-bg`). `doodle.line` is the line as a member sees it:
  the median, by lightness, of the @2x tile's pixels that stand 1.3:1 or more off the ground. Measured on main 6513fb9e,
  12 Nov 2026: light `#c1c4b3` at **1.56:1**, Classic dark `#303a37` at **1.50:1** (the "lift" of #998; the 1x tile
  measures 1.45 and 1.42).
- **Dark's doodle is charcoal, not olive** (Marty and Damo, 12 Nov; slice T5 baked it). Its ground `#17191c` and line
  `#343841` take the hue of Dark's greys (216 and 222 degrees) at Classic dark's lightness: the ground 0.01 % darker, the
  line 0.11 % lighter, so the line stands **1.50:1** off its ground as Classic's does, and the phone card lifts **1.16**
  off it (Classic 1.17; the bar is 1.15). `node scripts/bake-dark-doodle.mjs` makes the tiles (repeatable: the same bytes
  every run) by moving each pixel of Classic dark's tile onto the line between Dark's ground and line at the same distance,
  so each pixel keeps its lightness. Measured on the baked files: the @2x tile's line stands **1.502:1** off its ground
  (Classic dark's tile 1.498), the 1x tile's **1.427:1** (Classic 1.419). A lossy tile cannot show every grey: no input
  decodes to exactly `#17191c` (checked), and the nearest, `#17181c`, is one level off in green (a contrast of under
  1.01:1). `scripts/dark-doodle.test.mjs` holds each tile's most common colour to within that one level of the library's
  ground. The files: the phone's `pattern-night.webp` and `pattern-night@2x.webp`, the web's `pattern-night.webp` and
  `pattern-night-2x.webp`, each no bigger than Classic dark's (163,606 and 428,476 bytes against 166,654 and 444,336).
  The phone picks a tile by colour set (`PatternBackground`); the web's `:root.dark-theme[data-bp-theme="night"]` swaps
  `--pattern-image`, so a browser in Classic or Light never fetches them.
- **`web.hover`** is a row under the pointer, or a pill: `--bg-hover`'s values, which `index.css` still declares itself until
  slice S1 points it here. It is not one of `INK_GROUNDS`; see "The bar".
- **`web.banner`** is the ground of the leafy header banner (`--header-bg`) and the browser bar's colour that runs on
  from it. Classic dark's is the olive charcoal `#1d231d`; Dark's is its own charcoal page `#202126` (0.26 % darker).
  The banner picture itself (`neon-vines-banner`) has a near-black ground of its own, `#01080e`, under a black scrim.
  **Dark's banner picture is charcoal too** (`vines-banner-night.jpg`, 31,981 bytes, Classic's 45,838): the same vines,
  each pixel's brightness kept between the gaps and the brightest glow, drawn in Dark's greys. The header draws the
  banner under a 50 % black wash, so the file's gaps are twice `web.banner` and the header shows `web.banner` itself (the
  bottom bar's wash is 30 %); the brightest line is Dark's grey step 700 as the header shows it. The web draws it through
  `--banner-image`, which Dark swaps. The phone's header (`GlobalHeader.tsx`, no longer protected: Marty took it off the
  list on 15 Oct) takes its banner from `utils/header-banner.ts` by colour set, as `PatternBackground` takes its tile:
  Classic and Light keep `neon-vines-banner.jpg`, Dark draws `vines-banner-night.jpg` (the web's file, byte for byte),
  under the same 50 % black wash.
- **The picker's dots**: `brandSwatch(set, 'phone' | 'web')` gives the page (the doodle's ground), that app's card and
  the accent, read from here so a swatch cannot drift from the real colours.

## Not covered (they keep their own hex)

The logo (an image), the phone's `GlobalHeader.tsx`, `Map.web.tsx` and `UnifiedMapPin.tsx`, the map style, pins and
markers in `map.tsx`, and the web map's pin colours in `MapPage.tsx`. Do not point them at these roles. (Marty pointed
five colour lines of `map.tsx` at the roles on 14 Oct: the Reach chooser and category chip take `brand.fill` and
`action.fab`, the required `*` and a missing field's border `feedback.danger.fg`. The same day he pointed one line of
`GlobalHeader.tsx` at gold: the Settings icon, while Settings is open, is `feedback.warning.solid`, the library's
`gold.fill`, 9.78:1 on the header's black scrim in both themes.)

## How each app uses it

Each function takes a set: `brandColours(set)`, `brandGrounds(set)`, `brandGreys(set)`, `brandCssVariableMap(set)`. Both apps
ask for all three; the manager is dark only and draws Classic's.

- **Phone** (`apps/native`): `constants/colors.ts` imports `brandColours('light')` and `brandColours('dark')` from
  `@beanpool/core` and builds its tokens from them. A fill under words uses `brand.fill` / `text.onBrand`,
  `accent.fill` / `text.onAccent` (charcoal in dark), `feedback.danger.solid`, `action.fab`; words and icons use `brand.primary`,
  `accent.primary`, `feedback.*.fg` (`feedback.warning.fg` is `ink.warning`). The Offer and Need chips
  (`market.offer`, `market.need`) are `chip.ok` and `chip.need`; the POLL chip (`market.poll`) is `chip.poll`, and the quiet and
  YOU chips (`chip.quiet`, `chip.info`, each `{ fg, bg }`) are the roles of the same names. One token can no longer serve as both, because no single dark value reads as
  words on the page and under white words.
- **Manager** (`apps/manager`, dark only): `tailwind.config.js` imports `brandTailwindColours()` into its colours and puts
  `brandCssVariableMap('light')` / `('dark')` under `:root` / `:root.dark` with `addBase` (the same blocks
  `brandCssVariables()` writes), so no stylesheet is generated or committed. Buttons with words use a fill role
  (`bg-bp-danger-fill hover:bg-bp-danger-hover text-bp-danger-on`); badges, chips and the tinted buttons that look like
  them use a chip role (`bg-bp-chip-warn-tint text-bp-chip-warn-ink`; terracotta chips are `chip.need`). Terracotta words and icons are `text-bp-ink-terra`;
  status dots, meters, rings and deep tints keep the two shades the config defines (`terra-500`, `terra-600`), never
  another: Tailwind drops an undefined shade without a warning. `src/brand-roles-sources.test.ts` fails on a raw terracotta, emerald, red,
  rose, amber, orange, green or yellow shade on a control, and on a fill whose words are not its own `on`.
- **Web app** (next): generate a stylesheet from the same file and use the variables.

  ```js
  import { brandCssVariables, brandTailwindColours } from '@beanpool/core/brand-colours';
  // a build step writes this to src/brand-colours.css, imported first:
  brandCssVariables();                                        // :root { --bp-cta-fill: … }  :root.dark { … }
  // tailwind.config.js → theme.extend.colors:
  ...brandTailwindColours();                                  // bg-bp-cta-fill text-bp-cta-on hover:bg-bp-cta-hover
  ```

  The web app sets `dark` and `dark-theme` on `<html>`, the manager `dark`, so the default `:root.dark` serves both.
