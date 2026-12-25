// counted-beans.test.mjs — a counted Beans figure reads "1 Bean", not "1 Beans", in every language (follow-up to the #3453
// review: seven t() lines on main wrote a counted Beans figure with no singular, e.g. the phone's names list voucher budget).
// Run by words.test.mjs (test-all.sh's "words" check).
//
// The class: a t() or word() whose English writes a figure straight before "Beans" ("{amount} Beans", "{n} Beans a month").
// One sentence for every number, so English says "1 Beans", and a catalog entry is one string, so Russian, Arabic and the
// rest cannot have their forms either. plural-forms.test.mjs holds tn()/wordn() to a singular; it cannot see a t().
//
// One table, every caller and its key, in the packages with catalogs (phone, web, core, server and its engine; the
// operator's manager has no catalog and stays English):
//   MOVED: callers moved to tn() with a true singular, held to that pair, and the pair held in full in every catalog of
//          the caller's package, so no language loses a translation it had;
//   NEXT:  the rest, on main before this slice. A new caller here goes red (write it with tn() and its singular), and one
//          moved off the list goes red until its row is taken out, so the list only shrinks.
// Why NEXT is long: a catalog entry is one string, and words:check refuses a plural entry without every form its language
// needs, so moving a t() whose pair is new would drop its translation in the 18 languages with more than one form until a
// words round drafts them (beans-never-a-symbol.test.ts holds every catalog to the fee line, for one). A lane never invents
// a translation, so each NEXT row moves with its forms drafted in the same change. MOVED reuses pairs already drafted.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, extractRepo, loadCoreChecks } from './words.mjs';

/** A figure straight before "Beans": the count the sentence names. */
const COUNTED_BEANS = /\{[A-Za-z_]+\}\**\s+Beans\b/;

/** A one-form words call (t or word) that writes a counted Beans figure. */
export function countedBeansOneForm(call) {
    return (call.fn === 't' || call.fn === 'word') && typeof call.text === 'string' && COUNTED_BEANS.test(call.text);
}

/** [file, singular, plural]: moved to tn() with a true singular. */
const MOVED = [
    // The voucher budget on the names list's "Make a voucher" and on Invite's names boxes: {amount} Bean|{amount} Beans is
    // drafted in all 24 phone catalogs (components/repayment-lines.ts writes it).
    ['apps/native/app/names-list.tsx', '{amount} Bean', '{amount} Beans'],
    ['apps/native/components/InviteNamesBoxes.tsx', '{amount} Bean', '{amount} Beans'],
];

/** [file, key]: one-form counted Beans on main before this slice, for the next words slice. Only shrinks. */
const NEXT = [
    ["apps/native/app/(tabs)/ledger.tsx", "Nothing goes to the Commons while you hold {free} Beans or less."],
    ["apps/native/app/names-list.tsx", "Made @{callsign} a voucher with a budget of {amount} Beans."],
    ["apps/native/app/names-list.tsx", "They get a budget of {amount} Beans to vouch for the people they invite, up to 100 each. Every owner and admin can see this in the known floor’s log."],
    ["apps/native/app/new-listing.tsx", "1.5% fee: Fulfiller receives {amount} Beans."],
    ["apps/native/app/new-listing.tsx", "1.5% fee: You will receive {amount} Beans."],
    ["apps/native/app/post/[id].tsx", "✅ You took this up on {date} · {n} Beans held in trust"],
    ["apps/native/app/post/[id].tsx", "1.5% fee: Helper receives {amount} Beans."],
    ["apps/native/app/post/[id].tsx", "1.5% fee: You will receive {amount} Beans."],
    ["apps/native/app/public-profile.tsx", "Raised vouch for @{name} to {total} Beans."],
    ["apps/native/app/public-profile.tsx", "Vouched {amount} Beans for @{name}."],
    ["apps/native/app/public-profile.tsx", "You already vouched {prior} Beans for @{name}. You can raise it up to {max} Beans."],
    ["apps/native/components/GiveCreditSheet.tsx", "Adds the known floor: {amount} Beans"],
    ["apps/native/components/GiveCreditSheet.tsx", "Raised the known floor for @{name} to {amount} Beans."],
    ["apps/native/components/GiveCreditSheet.tsx", "Raised vouch for @{name} to {total} Beans."],
    ["apps/native/components/GiveCreditSheet.tsx", "Vouched {amount} Beans for @{name}."],
    ["apps/native/components/InviteNamesBoxes.tsx", "They get a budget of {amount} Beans to vouch for the people they invite, up to 100 each, from the day they join."],
    ["apps/native/components/showcase/sample-screens.ts", "{amount} Beans from the pool: {what}."],
    ["apps/native/components/VoucherCard.tsx", "Budget set to {level} Beans."],
    ["apps/native/tools/things/thing.tsx", "Your community's price guide says about {beans} Beans a day for something like this. Free is fine too."],
    ["apps/native/tools/things/thing.tsx", "Your community's price guide says about {beans} Beans a week for something like this. Free is fine too."],
    ["apps/pwa/src/components/ShowcasePreviews.tsx", "{amount} Beans from the pool: {what}."],
    ["apps/pwa/src/components/VoucherCardModal.tsx", "{amount} Beans · {source}"],
    ["apps/pwa/src/components/VoucherCardModal.tsx", "{amount} Beans (raised) · {source}"],
    ["apps/pwa/src/lib/credit-sight.ts", "Adds the known floor: {floor} Beans ›"],
    ["apps/pwa/src/lib/credit-sight.ts", "Raised the known floor for @{name} to {amount} Beans."],
    ["apps/pwa/src/lib/credit-sight.ts", "Raised vouch for @{name} to {total} Beans."],
    ["apps/pwa/src/lib/credit-sight.ts", "Vouched {amount} Beans for @{name}."],
    ["apps/pwa/src/pages/LedgerPage.tsx", "Nothing goes to the Commons while you hold {free} Beans or less."],
    ["apps/pwa/src/pages/MapPage.tsx", "1.5% fee: Fulfiller receives {amount} Beans."],
    ["apps/pwa/src/pages/MapPage.tsx", "1.5% fee: You will receive {amount} Beans."],
    ["apps/pwa/src/pages/MarketplacePage.tsx", "✅ You took this up on {date} · {n} Beans held in trust"],
    ["apps/pwa/src/pages/MarketplacePage.tsx", "1.5% fee: Helper receives {amount} Beans."],
    ["apps/pwa/src/pages/MarketplacePage.tsx", "1.5% fee: You will receive {amount} Beans."],
    ["apps/pwa/src/pages/PublicProfilePage.tsx", "Raised vouch for @{name} to {total} Beans."],
    ["apps/pwa/src/pages/PublicProfilePage.tsx", "Vouched {amount} Beans for @{name}."],
    ["apps/pwa/src/pages/PublicProfilePage.tsx", "You already vouched {prior} Beans for @{name}. You can raise it up to {max} Beans."],
    ["apps/pwa/src/tools/things/thing.tsx", "Your community's price guide says about {beans} Beans a day for something like this. Free is fine too."],
    ["apps/pwa/src/tools/things/thing.tsx", "Your community's price guide says about {beans} Beans a week for something like this. Free is fine too."],
    ["apps/server/src/config/community-shape-write.ts", "Your community's owners changed how it works: a member can give another up to {max} Beans of the credit line someone gave them, at once."],
    ["apps/server/src/config/community-shape-write.ts", "Your community's owners changed how it works: confirmed members can owe up to {floor} Beans now (the known floor)."],
    ["apps/server/src/config/community-shape-write.ts", "Your community's owners changed how it works: confirmed members' known floor is now {floor} Beans."],
    ["apps/server/src/config/community-shape-write.ts", "Your community's owners changed how it works: the budget for each voucher is now {budget} Beans."],
    ["apps/server/src/decisions-engine.ts", "Paying a keeper is a wage, and a wage comes only out of what the enterprise has earned above its costs (its earned surplus): {surplus} Beans now."],
    ["apps/server/src/decisions-engine.ts", "This grant is bigger than the Commons could pay: it holds {held} Beans and took in {inflow} Beans over the last {days} days, so the most you can ask for now is {most} Beans."],
    ["apps/server/src/decisions-engine.ts", "This grant is bigger than the Commons could pay: it owes {held} Beans and took in {inflow} Beans over the last {days} days, so the most you can ask for now is {most} Beans."],
    ["apps/server/src/engine/credit-gift.ts", "Part of the credit line someone gave you started as @{name}’s vouch and can’t go to them, so you can give them {most} Beans at most."],
    ["apps/server/src/engine/credit-gift.ts", "This gift would take @{name}’s credit line past the most this community allows ({cap} Beans), so it can’t be given."],
    ["apps/server/src/engine/credit-gift.ts", "You can give up to {max} Beans of your credit line at once here."],
    ["apps/server/src/engine/credit-gift.ts", "You hold {room} Beans of credit line someone gave you, so you can’t give {amount}."],
    ["apps/server/src/engine/credit-gift.ts", "You’re using part of your credit line, so you can give {free} Beans of it at most now."],
    ["apps/server/src/engine/credit-give.ts", "@{name}’s known floor is {now} Beans already. Pick a higher figure to raise it to."],
    ["apps/server/src/engine/credit-give.ts", "A known floor can be at most this community’s cap, {cap} Beans."],
    ["apps/server/src/engine/credit-notices.ts", "@{name} lowered your known floor to {amount} Beans."],
    ["apps/server/src/engine/credit-notices.ts", "@{name} raised your known floor to {amount} Beans."],
    ["apps/server/src/engine/credit-notices.ts", "@{name} set your known floor back to this community’s, {amount} Beans."],
    ["apps/server/src/engine/credit-notices.ts", "@{name} set your known floor to {amount} Beans."],
    ["apps/server/src/engine/credit-notices.ts", "You can now spend up to {amount} Beans."],
    ["apps/server/src/engine/credit-unlock-tell.ts", "{name} and {other} gave you {n} Beans of credit"],
    ["apps/server/src/engine/credit-unlock-tell.ts", "{name} gave you {n} Beans of credit"],
    ["apps/server/src/engine/credit-unlock.ts", "Your {n} Beans from {name} and {other} are waiting. Share one thing you could offer, and they're yours to use."],
    ["apps/server/src/engine/credit-unlock.ts", "Your {n} Beans from {name} are waiting. Share one thing you could offer, and they're yours to use."],
    ["apps/server/src/engine/names-debts.ts", "Only {left} Beans are left on that debt. Pay {left} Beans to settle it."],
    ["apps/server/src/engine/names-list.ts", "The person on this entry left owing the Commons {amount} Beans, and that debt is still open. Settle it first: they pay it back, work it off, or the community forgives it."],
    ["apps/server/src/engine/vouchers.ts", "@{name} has {held} Beans held on invites not used yet, so their budget can’t go below that."],
    ["apps/server/src/engine/vouchers.ts", "@{name} has {total} Beans of vouches already, and one person’s vouches come to {max} at most."],
    ["apps/server/src/engine/vouchers.ts", "A voucher has at most {max} Beans in hand, left and held together."],
    ["apps/server/src/engine/vouchers.ts", "The person on this entry left owing the Commons {amount} Beans, and that debt is still open. Settle it first: they pay it back, work it off, or the community forgives it."],
    ["apps/server/src/engine/vouchers.ts", "They have {left} of {level} Beans left."],
    ["apps/server/src/engine/vouchers.ts", "You have {left} Beans of budget left, so you can’t vouch {amount}. Pick a smaller vouch, or ask an owner for more."],
    ["apps/server/src/engine/vouchers.ts", "You’re a voucher now: you have a budget of {level} Beans to vouch for people, up to {max} each."],
    ["apps/server/src/engine/vouchers.ts", "You’ve vouched {total} Beans for @{name} already. Pick a higher total to raise it to."],
    ["apps/server/src/engine/vouchers.ts", "Your vouching budget was lowered to {level} Beans. You have {left} of it left to vouch with."],
    ["apps/server/src/engine/vouchers.ts", "Your vouching budget was raised to {level} Beans. You have {left} of it left to vouch with."],
    ["apps/server/src/state-engine.ts", "{name}'s credit line opens while it has an Offer up. Post one for {name}, and {n} Beans of it are ready to use."],
    ["apps/server/src/state-engine.ts", "Cannot delete enterprise account with non-zero balance ({balance} Beans). Sweep or refund funds first."],
    ["apps/server/src/state-engine.ts", "Credit you earned by trading is open while you have an Offer up. Post one, and {n} Beans of it are yours to use."],
    ["apps/server/src/state-engine.ts", "You hold {held} Beans: you can pay the Commons only what you hold."],
    ["packages/beanpool-core/src/bills.ts", "{n} Beans"],
    ["packages/beanpool-core/src/bills.ts", "{name} · {whatFor} · {n} Beans · expired, not paid"],
    ["packages/beanpool-core/src/bills.ts", "{name} · {whatFor} · {n} Beans · paid {date} · {net} Beans received"],
    ["packages/beanpool-core/src/bills.ts", "{name} · {whatFor} · {n} Beans · sent {date} · not paid"],
    ["packages/beanpool-core/src/bills.ts", "{name} · {whatFor} · {n} Beans · withdrawn"],
    ["packages/beanpool-core/src/bills.ts", "{name} paid your bill: {whatFor} · {n} Beans ({net} after the community's 1.5%)."],
    ["packages/beanpool-core/src/bills.ts", "{name} sent you a bill: {whatFor} · {n} Beans. You choose whether to pay."],
    ["packages/beanpool-core/src/bills.ts", "bill {n} Beans"],
    ["packages/beanpool-core/src/bills.ts", "Bill from {name}, who you haven't dealt with: {whatFor} · {n} Beans"],
    ["packages/beanpool-core/src/bills.ts", "Bill from {name}: {whatFor} · {n} Beans"],
    ["packages/beanpool-core/src/bills.ts", "Paid: {n} Beans to {name}."],
    ["packages/beanpool-core/src/bills.ts", "Pay {n} Beans"],
    ["packages/beanpool-core/src/bills.ts", "Pay {name} {n} Beans?"],
    ["packages/beanpool-core/src/bills.ts", "This takes you to {below} Beans below zero. Your line goes to {line}."],
    ["packages/beanpool-core/src/bills.ts", "With an invite · {whatFor} · {n} Beans · waiting for them to join"],
    ["packages/beanpool-core/src/bills.ts", "You have {held} Beans. After this: {after}."],
    ["packages/beanpool-core/src/bills.ts", "You need {n} Beans to pay this. Earn Beans by selling or helping: post an Offer. The bill waits until {date}."],
    ["packages/beanpool-core/src/bills.ts", "You receive {net} of {n} Beans: 1.5% goes to the community."],
    ["packages/beanpool-core/src/community-shape-card.ts", "**Confirmed members** can owe up to {amount} Beans (the known floor)"],
    ["packages/beanpool-core/src/credit-sheet.ts", "More people can vouch for you: up to {count}, {all} Beans in all ({owner} when an owner is one of them). They can only vouch while you are at zero or above."],
    ["packages/beanpool-core/src/credit-sheet.ts", "Nothing traded in the market yet. Your first {hundred} Beans traded add about {next}."],
    ["packages/beanpool-core/src/credit-sheet.ts", "So far: {traded} Beans traded in the market, {earned} earned. Your next {hundred} Beans traded add about {next}."],
    ["packages/beanpool-core/src/credit-sheet.ts", "Trade with one person counts up to {cap} Beans. So trading with more people builds it faster."],
    ["packages/beanpool-core/src/credit-sight.ts", "Balance minus {owed} Beans, {over} more than their credit line"],
    ["packages/beanpool-core/src/credit-sight.ts", "Balance minus {owed} Beans, using {owed} of {line}"],
    ["packages/beanpool-core/src/credit-sight.ts", "Balance plus {amount} Beans"],
    ["packages/beanpool-core/src/credit-standing.ts", "{amount} Beans"],
    ["packages/beanpool-core/src/credit-standing.ts", "Hold more than {free} Beans and a small monthly fee starts on the part above."],
    ["packages/beanpool-core/src/credit-standing.ts", "You can spend {spend}: your {held} Beans, then {open} of your {line} credit line."],
    ["packages/beanpool-core/src/credit-standing.ts", "You can spend {spend}: your {held} Beans, then your {line} credit line."],
    ["packages/beanpool-core/src/credit-standing.ts", "You can spend the {held} Beans you hold."],
    ["packages/beanpool-core/src/credit-standing.ts", "You can spend the {held} Beans you hold. You can’t spend below zero yet."],
    ["packages/beanpool-core/src/credit-standing.ts", "You hold {amount} Beans"],
    ["packages/beanpool-core/src/credit-standing.ts", "You owe {amount} Beans"],
    ["packages/beanpool-core/src/deal-step.ts", "{name} · {n} Beans held · since {date}"],
    ["packages/beanpool-core/src/deal-step.ts", "You're helping with this · {n} Beans held for you"],
    ["packages/beanpool-core/src/enterprise-take-up.ts", "{stall} pays {seller} {n} Beans for {count} of “{title}”. {seller} gets {net} Beans; {fee} Beans go to the Commons. BeanPool moves Beans only. Any cash is between you and the buyer."],
    ["packages/beanpool-core/src/gift-words.ts", "{name} and {other} gave you {n} Beans of credit"],
    ["packages/beanpool-core/src/gift-words.ts", "{name} gave you {n} Beans of credit"],
    ["packages/beanpool-core/src/gift-words.ts", "Your {n} Beans from {name} and {other} are waiting"],
    ["packages/beanpool-core/src/gift-words.ts", "Your {n} Beans from {name} and {other} are waiting. Share one thing you could offer, and they're yours to use."],
    ["packages/beanpool-core/src/gift-words.ts", "Your {n} Beans from {name} and {other} are yours to use."],
    ["packages/beanpool-core/src/gift-words.ts", "Your {n} Beans from {name} are waiting"],
    ["packages/beanpool-core/src/gift-words.ts", "Your {n} Beans from {name} are waiting. Share one thing you could offer, and they're yours to use."],
    ["packages/beanpool-core/src/gift-words.ts", "Your {n} Beans from {name} are yours to use."],
    ["packages/beanpool-core/src/gift-words.ts", "Your offer was taken down, so your {n} Beans are waiting again. Share one thing you could offer, and they're yours to use."],
    ["packages/beanpool-core/src/pay-now.ts", "This pays {seller} straight away: they get {net} Beans and {fee} Beans go to the Commons, so use it only with the goods in hand."],
    ["packages/beanpool-core/src/standing-deal.ts", "{beans} Beans for {title} came in from {name} · month {n}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{beans} Beans for {title} came in from {name} · week {n}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{n} Beans (half)"],
    ["packages/beanpool-core/src/standing-deal.ts", "{n} Beans go to {name} now for the first month ({from} – {to}), then {n} at the start of each month, until one of you stops it."],
    ["packages/beanpool-core/src/standing-deal.ts", "{n} Beans go to {name} now for the first week ({from} – {to}), then {n} at the start of each week, until one of you stops it."],
    ["packages/beanpool-core/src/standing-deal.ts", "{n} Beans instead of {price}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} asks to pay {n} Beans, not {now}, for the month from {date} of {title}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} asks to pay {n} Beans, not {now}, for the week from {date} of {title}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} has to say yes. Until then nothing changes: the full {n} Beans go on {date} if you have them."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} has to say yes. Until then nothing changes: we keep trying for the full {n} Beans until {date}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} lowered the month from {date} of {title} to {n} Beans. It counts as paid in full here."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} lowered the week from {date} of {title} to {n} Beans. It counts as paid in full here."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} pays this instead of {now} Beans for the month from {date}, and that month counts as paid in full here. You can lower it again, not raise it back. The month after is {n} Beans again."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} pays this instead of {now} Beans for the week from {date}, and that week counts as paid in full here. You can lower it again, not raise it back. The week after is {n} Beans again."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} said no: the month from {date} of {title} stays {n} Beans."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} said no: the week from {date} of {title} stays {n} Beans."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} said yes: the month from {date} of {title} is {n} Beans, not {now}. It counts as paid in full here."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} said yes: the week from {date} of {title} is {n} Beans, not {now}. It counts as paid in full here."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} stopped {title}. This month's {n} Beans aren't taken; nothing is owed through the app. Talk to {name} about it."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} stopped {title}. This month's {n} Beans weren't paid; nothing is owed through the app for the days since {date}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} stopped {title}. This week's {n} Beans aren't taken; nothing is owed through the app. Talk to {name} about it."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name} stopped {title}. This week's {n} Beans weren't paid; nothing is owed through the app for the days since {date}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {beans} Beans for {title}: due today · we try until {date} · you can stop it now"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this month of {title} came in."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this month of {title} couldn't be paid today. We'll keep trying until {date}. You can stop it now."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this month of {title} couldn't be paid when due. We keep trying until {date}, then it ends."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this month of {title} have gone to {payee}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this week of {title} came in."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this week of {title} couldn't be paid today. We'll keep trying until {date}. You can stop it now."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this week of {title} couldn't be paid when due. We keep trying until {date}, then it ends."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {n} Beans for this week of {title} have gone to {payee}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {title} ends on {date} unless this month's {n} Beans arrive by then."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s {title} ends on {date} unless this week's {n} Beans arrive by then."],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a month · paid for this month on {paid} · next month is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a month · paid for this month on {paid} · next on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a month · paid for this month on {paid}: {m} by agreement · next {n} on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a month · paid for this month on {paid}: {m} by agreement · next month is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a week · paid for this week on {paid} · next on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a week · paid for this week on {paid} · next week is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a week · paid for this week on {paid}: {m} by agreement · next {n} on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{name}'s standing deal · {n} Beans a week · paid for this week on {paid}: {m} by agreement · next week is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{title} · {n} Beans a month · from {name}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{title} · {n} Beans a week · from {name}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{title} · the month from {date} · {n} Beans"],
    ["packages/beanpool-core/src/standing-deal.ts", "{title} · the week from {date} · {n} Beans"],
    ["packages/beanpool-core/src/standing-deal.ts", "{title} ends on {date} unless {n} Beans reach {name} by then."],
    ["packages/beanpool-core/src/standing-deal.ts", "{title}: {beans} Beans due today · until {date}"],
    ["packages/beanpool-core/src/standing-deal.ts", "{title}: {n} Beans go to {name} on {date} and you're {short} short. Earn or receive Beans by then, or stop the standing deal."],
    ["packages/beanpool-core/src/standing-deal.ts", "{title}: this month's {n} Beans couldn't be paid to {name} today. Earn or receive Beans by {date}, or it ends. {name} has been told."],
    ["packages/beanpool-core/src/standing-deal.ts", "{title}: this month's {n} Beans have gone to {name}."],
    ["packages/beanpool-core/src/standing-deal.ts", "{title}: this week's {n} Beans couldn't be paid to {name} today. Earn or receive Beans by {date}, or it ends. {name} has been told."],
    ["packages/beanpool-core/src/standing-deal.ts", "{title}: this week's {n} Beans have gone to {name}."],
    ["packages/beanpool-core/src/standing-deal.ts", "⚠️ {name} asks to pay {n} Beans for the month from {date}"],
    ["packages/beanpool-core/src/standing-deal.ts", "⚠️ {name} asks to pay {n} Beans for the week from {date}"],
    ["packages/beanpool-core/src/standing-deal.ts", "⚠️ This month's {n} Beans couldn't be paid · {n} needed by {date} or it ends"],
    ["packages/beanpool-core/src/standing-deal.ts", "⚠️ This week's {n} Beans couldn't be paid · {n} needed by {date} or it ends"],
    ["packages/beanpool-core/src/standing-deal.ts", "🔁 Standing deal since {date} · {n} Beans a month"],
    ["packages/beanpool-core/src/standing-deal.ts", "🔁 Standing deal since {date} · {n} Beans a week"],
    ["packages/beanpool-core/src/standing-deal.ts", "Agree and pay {n} Beans"],
    ["packages/beanpool-core/src/standing-deal.ts", "If you say yes, that month counts as paid in full here: nothing more is owed through the app for it. The month after is {n} Beans again."],
    ["packages/beanpool-core/src/standing-deal.ts", "If you say yes, that week counts as paid in full here: nothing more is owed through the app for it. The week after is {n} Beans again."],
    ["packages/beanpool-core/src/standing-deal.ts", "It ends now. This month's {n} Beans aren't paid and won't be; nothing is owed through the app for the days since {date}. Talk to {name} about it."],
    ["packages/beanpool-core/src/standing-deal.ts", "It ends now. This month's {n} Beans won't come; nothing is owed through the app for the days since {date}."],
    ["packages/beanpool-core/src/standing-deal.ts", "It ends now. This week's {n} Beans aren't paid and won't be; nothing is owed through the app for the days since {date}. Talk to {name} about it."],
    ["packages/beanpool-core/src/standing-deal.ts", "It ends now. This week's {n} Beans won't come; nothing is owed through the app for the days since {date}."],
    ["packages/beanpool-core/src/standing-deal.ts", "Lower to {n} Beans"],
    ["packages/beanpool-core/src/standing-deal.ts", "Standing deal · {title} · month {n} · {m} of {price} Beans by agreement"],
    ["packages/beanpool-core/src/standing-deal.ts", "Standing deal · {title} · week {n} · {m} of {price} Beans by agreement"],
    ["packages/beanpool-core/src/standing-deal.ts", "This month is 0 Beans by agreement · next month is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "This month's {m} went to {name} on {paid} (by agreement, not {n}) · next month is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "This month's {n} went to {name} on {paid} · next month is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "This week is 0 Beans by agreement · next week is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "This week's {m} went to {name} on {paid} (by agreement, not {n}) · next week is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "This week's {n} went to {name} on {paid} · next week is {due} Beans by agreement, on {next}"],
    ["packages/beanpool-core/src/standing-deal.ts", "Yes, {n} Beans"],
    ["packages/beanpool-core/src/standing-deal.ts", "You asked to pay {n} Beans for the month from {date} · waiting for {name}"],
    ["packages/beanpool-core/src/standing-deal.ts", "You asked to pay {n} Beans for the week from {date} · waiting for {name}"],
    ["packages/beanpool-core/src/standing-deal.ts", "You need {n} Beans of room; you have {room}"],
    ["packages/beanpool-core/src/vouch-presets.ts", "{amount} Beans"],
    ["packages/beanpool-core/src/vouchers-block.ts", "{who} is a voucher now, with a budget of {amount} Beans."],
    ["packages/beanpool-core/src/vouchers-block.ts", "Budget: {amount} Beans"],
    ["packages/beanpool-core/src/wallet-truth.ts", "✓ Sent {amount} Beans"],
    ["packages/beanpool-core/src/wallet-truth.ts", "✓ Sent {amount} Beans to {name}"],
];

/** Every one-form counted-Beans call in the packages with catalogs, as [file, key] (the line moves; the file and key don't). */
function oneFormCallers(packages) {
    const found = new Map();
    for (const pkg of packages) {
        if (!pkg.words) continue;
        for (const call of pkg.calls) {
            if (!countedBeansOneForm(call)) continue;
            const file = call.at.replace(/:\d+$/, '');
            found.set(`${file}\u0000${call.text}`, [file, call.text]);
        }
    }
    return found;
}

test('the rule, case by case: which one-form sentences write a counted Beans figure', () => {
    const cases = [
        ['{amount} Beans', true],
        ['They get a budget of {amount} Beans to vouch', true],
        ['🔁 Standing deal since {date} · {n} Beans a month', true],
        ['**Confirmed members** can owe up to {amount} Beans (the known floor)', true],
        ['Release Beans ({n})', false],
        ['Earn Beans by selling or helping', false],
        ['{amount} Bean', false],
        ['Pay the Commons from the Beans you hold', false],
    ];
    for (const [text, counted] of cases) {
        assert.equal(countedBeansOneForm({ fn: 't', text }), counted, text);
        assert.equal(countedBeansOneForm({ fn: 'word', text }), counted, `word ${text}`);
    }
    assert.equal(countedBeansOneForm({ fn: 'tn', text: '{amount} Beans', other: '{amount} Beans' }), false, 'tn is plural-forms.test.mjs\'s');
});

const extracted = extractRepo();

test('each caller this slice moved writes its counted Beans with tn() and a true singular, in its own file', () => {
    const byFile = new Map();
    for (const pkg of extracted) for (const call of pkg.calls) {
        if (call.fn !== 'tn') continue;
        const file = call.at.replace(/:\d+$/, '');
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file).push(call);
    }
    const missing = MOVED.filter(([file, one, other]) => !(byFile.get(file) ?? []).some((c) => c.text === one && c.other === other));
    assert.deepEqual(missing, [], 'a moved caller no longer writes its tn() pair');
    for (const [, one, other] of MOVED) assert.notEqual(one, other, `${other}: the singular is its own sentence`);
});

test('each moved pair is held in full in every catalog of its package: no language loses the translation it had', async () => {
    const { PLURAL_RULES } = await loadCoreChecks();
    const lacking = [];
    for (const [file, one, other] of MOVED) {
        const pkg = extracted.find((p) => p.words && p.dirs.some((d) => file.startsWith(`${d}/`)));
        assert.ok(pkg, `${file}: a package with a catalog`);
        const dir = path.join(ROOT, pkg.words);
        for (const name of fs.readdirSync(dir).filter((f) => /^[A-Za-z-]+\.json$/.test(f))) {
            const lang = name.replace(/\.json$/, '');
            const entry = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))[`${one}|${other}`];
            const needs = PLURAL_RULES[lang]?.forms ?? ['other'];
            const missing = needs.filter((form) => typeof entry?.[form] !== 'string' || entry[form].length === 0);
            if (missing.length) lacking.push(`${pkg.words}/${name}: ${one}|${other} lacks ${missing.join(', ')}`);
        }
    }
    assert.deepEqual(lacking, []);
});

test('no caller writes a counted Beans figure with one form for every number, beyond the list for the next slice', () => {
    const found = oneFormCallers(extracted);
    const listed = new Map(NEXT.map(([file, key]) => [`${file}\u0000${key}`, [file, key]]));
    const added = [...found.keys()].filter((k) => !listed.has(k)).map((k) => found.get(k).join(': '));
    const gone = [...listed.keys()].filter((k) => !found.has(k)).map((k) => listed.get(k).join(': '));
    assert.deepEqual(added, [], `write each with tn() and its singular (tn(c / 100, '{amount} Bean', '{amount} Beans', { amount })):\n${added.join('\n')}`);
    assert.deepEqual(gone, [], `moved, renamed or removed: take its row out of NEXT:\n${gone.join('\n')}`);
    for (const [file] of MOVED) {
        const stillOneForm = [...found.values()].filter(([f, key]) => f === file && MOVED.some(([mf, , other]) => mf === f && other === key));
        assert.deepEqual(stillOneForm, [], `${file}: a moved sentence is written with t() again`);
    }
});
