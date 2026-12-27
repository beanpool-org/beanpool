---
slug: members-and-invites
title: Members and invites
summary: How people join, who may invite (any member, or only admins), the invites you can make, where people stop in the join flow, and what each button on a member does, from Freeze to Offboard.
related: roles, reports-and-takedowns, decisions-and-emergencies, disputes, first-time-setup
---

## How people join

On a local community, nobody joins without an invite. An invite code looks like INV-XXXX-XXXX. It works once and expires **30 days** after it is made. One nobody used is then deleted, and leaves the member's Pending list. The name an invite is made out to is only a label: the person picks their own name when they join.

Any member can make invites from their app, unless you choose that only admins do (see Who may invite, below), and most people will join that way. Each new member is recorded under the person who invited them, which is what the invite tree in Settings shows.

Joining with a code is signed by the new member's own key, from the app or the web app they join in. So someone holding a code can only join as themselves: they can't use it to add a key that belongs to somebody else.

**On the global community it is the other way round: nobody joins with an invite.** Invites are switched off there. No member, admin or owner can make one, in the app or in Settings, and a code or a paper ticket made before is refused too. Everyone joins through the open door, with 12 secret words or a sign-in, and one sign-in account is one member (see Open door, below). Without that, one sign-in could make invites for hundreds of accounts that no sign-in stands behind. The app's **Invites** shows **Bring someone here** instead, with the community's link to share. Someone there who asks to join a local community is let in by that community, with its own invite.

**The key vault at the global community's door.** An app built with BeanPool's key vault can tie its sign-in at the door to a ticket from the vault, so that one sign-in both joins and keeps the member's sign-in copy at the vault. The door checks the ticket itself, with the vault's public keys, which go in the server's .env as BEANPOOL_VAULT_TICKET_KEYS: the same value the app is built with, newest key first, two at most. The server never contacts the vault and keeps nothing of the ticket. Give a standby the same line in its own .env: it is not copied. Without the line, or with one that isn't one or two keys of 64 characters (0–9 and a–f), the door takes no tickets. The log says so when the server starts, the door tells every app that asks, and an app then joins with the door's own sign-in check, as before. **On any other server, leave it empty:** your door, if it is open, needs nothing of BeanPool's.

**Your own open door, in the app.** A server you run with the global profile and its door open, at your own address, is joined in the BeanPool app through the same door screen as the global community's, under your community's name, with your address shown under it. Someone whose phone already holds a BeanPool account, and reaches your community without being a member, is told **You're not a member here yet** and offered **Join ‹your community› with this account**, with the ways in your door has (12 secret words, a sign-in). They join with the key already on their phone, and the app asks your server alone, never beanpool.org. To send people straight to it, the link **beanpool://join-open-door?node=https://your.address** (your own address after node=: a name, or an IP address) opens that screen: the app asks your server whether the door is open before it shows a way in, and sends nothing signed until the person taps. On a phone with an account, they join with it. On a phone with no account yet, the same screen says **Join ‹your community› with a new BeanPool account on this phone**, and joining there makes the account, at your community: 12 secret words or a sign-in, then their photo and their 12 words to write down. Nothing is saved on the phone until they tap Join.

## Your community's card

Someone who opens your community's address in a browser, and has no account there, sees its card: what a stranger may read about your community, and the ways in. The website's map links it as **See** and your community's name. Each line on it follows a setting you already have:

- **The name**: your **Community name** (Settings → Node Identity). With none of your own, the card shows your address instead.
- **How many members**: only while **Share member count** is on (Appliance & Data → Node Identity → Being found).
- **The town or area**: only while **Share location & radius** is on (Appliance & Data → Node Identity → Being found), and only what you type in **Town or area (optional)** under the service radius in Node Identity, with the radius. A town, never a street: the pin itself is never on the card.
- **Takes requests to join**, while requests to join are on (Invites & QR → Taking new members), any member may invite, and your community has a public address; otherwise **Takes new members by invite**.
- **Ask to join**: on an Android phone, it opens your card in the BeanPool app, where the person sends their request. Elsewhere, it opens the global community with your community first, but only while your community is listed in the directory (Listed on, named, and told at least once), because that is the list the global community shows. Otherwise the card says **Ask to join from the BeanPool app.**
- **Look around the global community**: the global community your server names.

**I have an invite** opens the invite form, and **Already a member** the ways back into an account. A browser that already holds an account here goes straight to the web app.

Nothing else is on the card: no member's name or face, no listing, no balance. Your members' listings stay theirs, as before.

**On your own server**, the global community is BeanPool's unless you name another with GLOBAL_COMMUNITY_URL in the server's .env. Set it to off and the card links nothing of the global community: no Look around the global community, and Ask to join opens the BeanPool app on an Android phone (or the app's store page when it isn't installed); anywhere else the card says **Ask to join from the BeanPool app.** Your server never contacts the global community either way: these are links a visitor may follow.

## What the open door keeps

For each member who joined through the open door, your server keeps a small record beside their account:

- **How they came in**: 12 words, Google, Apple or Facebook. It sets which new-account limits they have (see A member's page, below), and adding a sign-in later changes it (below). The Onboarding Funnel counts joins by the way people first came in, which never changes.
- **For a sign-in, a scrambled reference to that sign-in account**: never its email, its name or the provider's id for it. It is made with a key kept in a file beside the database, data/open-join.key, never in the database. It is what makes one sign-in account one member, and what turns a removed member's sign-in away. **For 12 words there is nothing like it**: the person is only their key and the name they chose.
- **When they joined.** Their new-account limits are counted from it.
- **A scrambled reference to the internet connection they joined from**, for a day, never the address. It sets how much setting up a join from that connection asks, and the ceilings (see Rate limits). For a member you remove within a day of their joining it is kept for 7 days from the join (below), and never longer for someone who deleted their own account. A standby never copies it.
- **A random label shared by everyone who joined from one connection within a day of the first of them**: not the address, and not worked out from it. It makes their reports count as one, and shows you who joined together (see Reports and takedowns). It is cleared when a member who is not suspended or removed deletes their own account.

The setting up itself is not kept. The server checks it, and remembers only that it was used, until it runs out 10 minutes after it was handed out. The key it is checked with lives in memory: a restart, or a standby taking over, makes any setting up still in progress start again, which the apps do by themselves.

A standby copies these records (all but the connection's reference), and so does the take-over bundle, so a server that takes over still knows who joined which way. A 12-words join needs no door key: a server without data/open-join.key turns sign-ins away and still takes 12-words joins.

**Adding a sign-in later.** A member who joined with 12 words can add a sign-in from any phone or browser where they are in their account, not only the one they joined on: the app and the web page ask the server how the account joined, and offer it while the account has only its 12 words. They can't while they are suspended or once their account is closed. Their record then reads as that sign-in's, with the same join time, and they move to the usual new-account limits at once. The server refuses a sign-in account that is already another member's here, or that belonged to a member you removed, and nothing changes. Adding one needs data/open-join.key, as a sign-in join does.

## Who may invite

Open **Core settings**, the last item in the left menu. Under **Who can join**, pick one of two doors for who can bring people into the community (make an invite, or answer someone who asks to join). Once the core settings are locked, press **Unlock to change** first; it asks for your proof. Pausing new members is separate and needs no unlocking: it is under **People & Safety → Invites & QR**, in **Taking new members**.

- **Invite: any member invites**: Every local community starts this way. Any member can make an invite in the app or the web app, and answer a request to join.
- **Known: only admins invite**: Only owners and admins can make invites and answer requests to join. A member's **Invites** shows **Bring someone here** instead of the invite maker (the invite tree and the codes they made earlier stay), says that only the admins invite people here and to ask one, and offers the community's link where it takes requests to join. Members don't see the requests, and the server refuses a member who tries anyway. Owners and admins can also keep a names list of who the members are, in the app on their own phones: see "Running a known community".
- **Paused** (a switch under Invites & QR, not a door): Stops all new joins. No member or admin can generate an invite, existing unused invites are refused, and requests to join are turned off while paused. Members see that joining is paused on their card and in the guide.

Before you switch to Known, give at least one person the owner or admin role (People & Safety). Until someone holds it, nobody can answer a request to join, or make an invite in the app. You can still save it.

**Requests to join and the public directory.** When someone finds your community in the global directory and asks to join, your server tells its owners and admins with a push notification ("Someone asked to join your community.") and a line on Home under Needs you ("2 people asked to join"). Tapping either opens People → Invites in the app, where the request is listed with **Invite** and **Not now**. The manager's Home counts them under Action Required too; they are answered in the app, not here. In an Invite community (any member invites), members who opted into "Requests to join" in Notification Preferences are notified too; in a Known one, only owners and admins are.

If a request waits **3 days** without an answer in an Invite community (any member invites), the Needs you line is shown to all members so someone can welcome them.

If a request waits **7 days** with no answer, the server sends an operator alert (knock.waiting: "A request to join has waited 7 days.") to your configured webhook or ntfy address and an owner alert push.

If a burst of requests reaches the ceiling (30 made in any 24 hours, or 50 open from the last 3 days), the server turns new requests away and sends an operator alert (knock.busy: "requests to join ceiling reached"). Applicants are told "This community isn't taking new requests right now" meanwhile, and it clears by itself as older requests lapse or are answered. Because any web page's visitors can now send a request to join directly to your community (open CORS on the server's request-to-join address), this ceiling answers the risk of a flood from the web. The alert is told at most once per UTC day, kept in memory, so restarting the server can send it again on the same day.

**While no new members are being taken** (the community is paused), **Who can join** in Core settings shows its door with "paused now" beside it. To take new members again, switch off **Pause new members** under **People & Safety → Invites & QR**; it needs no unlocking, and the community keeps its door. Picking the other door under **Who can join** takes new members again too, through that door; once the core settings are locked, press **Unlock to change** first. Either way the page says what that changes, and every member is told. Until the page has loaded, there is nothing to save: if it can't load, tap **Retry**.

**A member asks an admin to invite someone.** In a Known community, a member's **Invites** has a small **Ask an admin to invite someone** button. They give a first name and one line on how they know the person, nothing else. It comes to owners and admins as a line under Needs you ("1 member asked you to invite someone"), with no push, and is answered in People → Invites, not here: **Send invite** makes an ordinary invite in your name, with the Vouch for them choice from your budget (None, 25, 50, 75 or 100), and the code goes to the member to pass on. **No** can carry a short reason, and the member sees it. Moderators don't read or answer these, and the AI assistant can't read them. A member can have 3 waiting and make 3 a day; the day's count is kept in memory, so a restart forgets it. An ask is deleted when it is answered, taken back or 30 days old, and when its member leaves. Switch to Invite (any member invites) and Needs you stops counting the asks still waiting: their members can invite now, and the asks lapse in their 30 days.

**While the server is in a private preview**, only owners and admins invite, whatever is chosen here. The **Who can join** row says so, in the server's words, with what would end it, and cannot be opened until the preview is off.

Only an owner can change it, signed in with their own key. An admin sees the setting, and that it is an owner's to change. Each change is logged with who made it, the owners get an alert, and every member is told in a notice from the community.

When you switch to Known:

- **Invite codes already made**, by anyone, still work until they expire, 30 days after they were made. The server made them under the old rule, and knows when.
- **A paper ticket** (a long code starting BP-) **that a member made** on their phone no longer lets anyone in, whatever date it carries: the server first sees a ticket when someone joins with it, so it can't tell when it was really made. The join screen tells the person to ask an admin for a fresh invite. A ticket an owner or admin made still works. Switch back to Invite and a member's unused ticket works again.
- **Requests to join already waiting** stay waiting, for an admin to answer.

Switching back to Invite works straight away too: every member can invite again.

A standby server keeps the setting from the main server, and so does a standby that takes over. A backup carries it.

A community with Beans can't open its door to anyone with a sign-in: strangers would hold credit from their first day, so the server refuses it. On the global community, which has no Beans, the door is open and nobody invites; Settings shows **Open** there, with nothing to choose.

## Adding a name and a budget when you invite

Owners and admins can record who someone is at the moment they invite them. In the app, open **People → Invites** in a community that keeps a names list. Under **Vouch for them** there are two boxes. Members see the invite form as before, without them. The names list itself is in "Running a known community".

- **Add them to the names list.** Type their real name, and a short note if it helps. The name is sealed on your phone, as every entry is, and the invite is made out to that entry. If a name like it is on the list already, the app says so and asks whether to invite that entry instead. Any owner or admin whose phone holds the list's key can tick it.
- **Make them a voucher.** It needs the first box ticked. Only an owner or an admin on the credit committee can tick it; any other admin sees it greyed, with the reason. Pick a budget from 100 to 2,000 Beans in steps of 100. It starts at the community's default, 1,000 Beans to start. The server refuses it where Beans are switched off.

**A vouch can ride along.** The **Vouch for them** choice (None, 25, 50, 75 or 100) stays when you tick the names box. It is held from your own vouching budget when the code is made, lands when they join, and comes back if the code lapses unused (after 30 days). It adds to the known floor, not replaces it: a 100 vouch and a 1,000 known floor make 1,100 Beans of credit, and all sources together never pass the community's cap (2,000 to start). For a confirmed member the two open together: while they keep an offer listed they can use all of it; with none, they can't go below zero on it.

**Nothing lands until they join with that code.** Making the invite adds the name to the list, not yet confirmed, and promises the budget. No voucher exists yet. The voucher's budget comes from the community, not from yours (a vouch that rides along does come from yours). When they join with the code, in that one step they are confirmed against the entry (the known floor) and made a voucher with the budget you picked, and a notice tells them so. Where two admins confirm each member, the confirmation, and the voucher with it, wait for the second admin. After that:

- **The code lapses unused (after 30 days):** nothing else happens. The name stays on the list, not confirmed, and a vouch you attached comes back.
- **You are off the credit committee by then (when they join, or when the second admin confirms), or Beans are switched off:** they are confirmed, not made a voucher. The entry's line on the names list says why.
- **You are no longer an admin:** they join, but are neither confirmed nor made a voucher, and the entry says so.

**A forwarded code lands on whoever uses it.** The invite is for one person, but the server can't tell who is holding the code: whoever joins with it is confirmed against that entry and made the voucher. Give it to the person yourself, as with any named invite. If it ends up in the wrong hands, the voucher's card has the controls: **Set budget to** lowers their unspent budget, and **Stop vouching** ends it (see "Running a known community"). **Revoke** on the entry takes the confirmation away.

**With no signal, and on the web.** With no signal the app makes an offline ticket as before: the name box works, and the voucher box is greyed, with a line saying it needs a connection and that you can make them a voucher from the list once they have joined. A ticket the phone signs must not carry a budget the server then trusts. In the web app both boxes are switched off, because the names list's keys live on the admins' phones. Tap either one and a line appears beside it saying that adding someone to the names list, and making them a voucher, is done in the BeanPool app on your phone; in a phone's browser an **Open in the BeanPool app** link sits beside the line. The web app's **Vouch for them** choice works as it always has.

**What is seen.** Your server learns which entry the invite is for and the budget, never the name. The link and the card the person sees before they join show neither the name, the entry nor a budget. The person can't read their entry afterwards: they learn they are known from their Ledger, and that they are a voucher from the notice.

## Where members' copies go

When a member links Google, Apple or Facebook as a way back into their account, the app locks a copy of their key (and their 12 words, when the phone has them) to that sign-in, so signing in brings the account back on a new phone. Your community decides where those copies go. Open **Core settings** in Settings: **Where members' copies go** is there. Only an owner can change it, and once the core settings are locked, with **Unlock to change**. The first-time setup shows it too, before the founding invites.

- **BeanPool's key vault.** Every community starts here. BeanPool's key vault, a separate server that BeanPool looks after and can open, will keep members' sign-in copies (the members' guide says who can open a copy). It is not running yet, and no app build uses it: until it is, members' copies are kept on your server, as under **This server**, and this page will say so when it is live. Nothing on your server will need the vault: once it is live, a member's phone deposits there with its own key, and your server never calls it. The web app has no key vault client, so a copy a web-app member's join made stays on your server. Once it is live, where a member turns on **Your community's admins** (see Bring back), your server will keep half of a locked copy and the vault the other half, and neither can open it alone; until then your server keeps the whole copy.
- **This server.** Your server keeps members' copies, locked with its recovery seal (data/recovery-seal.key). The people who run it can open them. If this server is lost, those copies are lost; members' 12 words still work. The copies are in your backups and in a standby's copy (see Backups and replicas). A sign-in a member links from this community's screens keeps its copy here, and the app doesn't ask the vault for it. Once the vault is live, the app will still ask it, from the member's phone and with their own key, whether it holds a copy of their account, when the app or Settings opens: that is how it can offer to move one here. It contacts the vault again when a member moves or removes that copy. Your server never calls the vault.
- **Nowhere.** This community keeps no copies and does not use BeanPool's key vault. The app offers no sign-in to link from this community's screens, and your server refuses to keep a new copy ("This community keeps no copies of members' accounts, so nothing was kept here."). Members' 12 words are their way back here, and an admin can re-key one to a new key (see Re-Key).

What changing it does, and doesn't:

- **Only new copies follow it.** A copy a member already has is theirs: one key is a member of many communities, and a copy made through another community also opens this one. Copies your server already keeps stay until each member removes theirs, under **Where your account can be brought back from** (**Settings**, **Your way back in** in the app; **Settings** in the web app). Their status, removal and the way back from them work under every choice.
- **Every member is told**, in a notice from the community. At its next open, the app shows a card saying what it means for them: under This server, once the key vault is live, it offers to move a copy from the vault to your server; under Nowhere it shows where their copies are.
- Each change is logged with who made it, and the owners get an alert.
- **A phone app from before this setting ignores it**: a build with the key vault still puts copies there, whatever the community. Your server can't stop that, because the phone talks to the vault directly. A phone on the current app follows the rule.
- **On a community with an open door**, the door takes a key vault ticket only under BeanPool's key vault. Under This server, a copy the joiner's app sends with the join is kept here; under Nowhere none is kept, and the join stands without one.

A standby keeps the setting from the main server, and so does a standby that takes over. A backup carries it.

## Invites from Settings

Open **People & Safety**, then **Invites & QR**. Choose how many (1 to 100) and a starting trust badge, and print the QR cards or copy the links. A starting badge gives that badge's trust, so a deeper credit line, and nothing more: badges gate nothing. It is no standing to propose a Decision; only a completed trade is.

- Any owner or admin can make them, signed in with their own key (from the app's Manage button, or on a computer signed in with the phone), whoever may invite. A moderator cannot.
- If the server refuses, Settings shows its reason and no code. Every code you see was issued by the server. On the global community it always refuses: "This community doesn’t use invites".
- Made with your own key, the invite comes from you: in the invite tree whoever joins with it is under you, and their profile says **Invited by** and your name, with **owner** or **admin** beside it. An invite made with the old admin password, before a server had none, has no one person behind it: it comes from the community's founding account (on an older server the member called Admin, on a new one the built-in BeanPool account), and the profile of whoever joined with it says **Invited with an owner’s invite card**. Invites made before this version stay where they were made: one an admin made with their key on an older server sits under the founding account and names it. The server also records which owner or admin made each one, in its security log.
- A member can turn off **Show who invited me to other members** in their Settings. Other members then don't see who invited them, on their profile or in the invite tree; owners, admins and the person who invited them still do. On anyone's profile, owners and admins also see **Brought in** and a number, the people that member invited.

![The Invites and QR screen in Settings](images/people-invites.webp)

## Where people stop: the Onboarding Funnel

Open **People & Safety**, then **Onboarding Funnel**. It sits next to Invites & QR because it is what happens after an invite: it follows the people who joined over the last 7, 30 or 90 days, and shows how far those same people have got since.

![The Onboarding Funnel screen in Settings](images/people-funnel.webp)

**Counts only.** Nobody is named and nobody can be picked out of any of this. Your server keeps no per-person record of it, so there is none to show — and that is a deliberate choice, not a missing feature.

The screen has four parts, and they answer four different questions. Read each on its own.

**The people who joined.** One group of people, followed. **Joined** is everyone who joined in the window you picked, and is 100%. **Has a photo** and **Has posted** are how many of those same people have a profile photo now, and have ever listed something here. Because they are counted from the same people, these can never pass 100%. Somebody who joined before the window is not in the group, even if they posted inside it — the question is how the people who arrived are getting on, not how much happened this month.

**Steps inside the app.** Seeing the protection screen, choosing how to be protected, finishing the guide. These happen on a member's own phone, so their app tells your server about them. Your server does not record who reported what, so it **cannot tie these to the people above** — do not read them as a percentage of anything. Each is counted once per person, from the date the screen names. Older figures, from before apps counted this way, are left out and the screen says how many: back then an app counted every time a screen was drawn, so one person could be counted several times over, and there is no way to go back and work out which.

**Codes.** How many invite codes were entered, and why any were rejected. These are **attempts, not people**: one person trying a code three times is three attempts, which is why nothing above is worked out as a share of them. Already-a-member re-entries are named separately — that is somebody arriving twice, neither a rejection nor a signup. A run of **expired** codes usually means printed cards sat around too long: invites last 30 days.

**Open door.** The open door lets someone join without an invite code: with 12 secret words alone, or by signing in with an account they already have, such as Google or Apple. It is open on the global community, with both ways in; on a local one it is normally shut, and the screen says which yours is. Before a join the person's phone does a moment of setting up, worked out on the phone itself; on a network where many people are joining at once it takes a little longer, instead of anyone being turned away. **Tried to join this way** counts attempts, like the codes. **Joined this way** counts people, by the way they came in (words, Google, Apple, Facebook), and every one of them is also in **Joined** at the top. Underneath is why anyone was turned away. The usual ones are **that sign-in already joined here** (one sign-in account is one member) and, only at rates no ordinary network reaches, **too many new accounts from one network** (500 an hour or 2,000 a day by 12 words from one address, with the sign-in way still open to them; 1,000 an hour or 5,000 a day by sign-in). A setting-up that didn't work out or took over ten minutes is counted too; the app starts it again by itself. On the global community you may also see a **key vault ticket** turned away, as expired, not signed by a key this server lists, and so on. A run of those usually means this server's clock is wrong, or its BEANPOOL_VAULT_TICKET_KEYS is not the vault's: the log says which. With the door shut, these stay at 0.

Owners and admins can open it, signed in either way. A moderator cannot, and does not see the tab.

## A member's page

Open **People & Safety**, then **Members**, and open a person.

![The Members directory in Settings](images/people-directory.webp)

![A member detail card in Settings](images/modal-member-detail.webp)

Owners and admins can:

- **Suspend**: stops them using the community now. You write a reason of at least 10 characters, which members can see. Where the community votes, a 7-day vote opens on removing them, decided by everyone who can vote or, in a large community, by a jury of members drawn at random: if the vote does not pass, the suspension lifts when it closes, and if it passes, they are removed after 7 days' grace. Where fewer than 3 members could vote at all, an owner may decide it. The vote names you as who suspended them, the member is told at once and can reply on it, and if it ends without removing them you can't suspend them again for 90 days. In its first 30 days only an owner can, with a new reason; after that another admin can. A third suspension within 90 days is refused to everyone, the owners are told of every suspension, and an admin with five suspensions still being voted on needs an owner for a sixth. No vote removes an owner or an admin: for one of them, the suspension lifts when the vote closes, whatever it decides. On the global community there is no vote: the suspension lasts 7 days and lifts by itself, or sooner if you lift it. See Decisions and emergencies.
- **Lift suspension**: ends a suspension early and closes its vote.
- **Freeze** and **Unfreeze**: takes their credit line to zero, and stops them voting or proposing. It happens at once, with no confirmation. Their Ledger tells them the admins froze their credit line: they can't spend into debit while it lasts, but can still sell, receive and spend what they hold above zero (a member in debit is also told how far down they are), and to ask an admin. Their level doesn't change, on their profile and their listings alike: it counts what they have done, not their credit line.
- **Grant Operator**: lets them act for enterprises they are a keeper of.
- **Re-Key**: for someone who lost their phone and their 12 words. You get a code starting RK-, valid for **24 hours**, with a QR. Their old key stops working the moment you make the code, and they are suspended until you bind their new phone. Their balance, role and keeper places move to the new key. See Re-Key below.
- **Offboard**: the careful way out. It refuses while they have beans held in a deal or open requests. Money they are owed goes to the commons or to a member you choose (choosing a member needs a sign-in from the app). A debt is written off against the commons. Then they are removed. Where the community votes, it is there only while a removal waits out its 7 days' grace, one the community voted for or, where too few could vote, one an owner decided: it settles their beans and completes that removal now. The server refuses it, and its preview, for anyone else.
- **Prune Account**: removes them at once. Their balance goes to the commons, and the commons pays any debt. Their posts come down, and their role and Pulse items go. It does not check for deals in progress, so prefer Offboard. Their record stays in the database, and so do the words, photos and places of their posts. Only where community votes are switched off (the global community, or one whose owner switched them off). Where the community votes, removing a member is its vote: the button is not there, and the server refuses it to owners too. Suspend them instead: that opens the vote. Someone whose key is held for a re-key code is already suspended, with no vote open: cancel the code on Re-Key first (if it has run out, make a new code and cancel that), and use Lift suspension if they are still suspended or no code holds their key. After that, suspending them opens the vote. An owner or an admin is the exception: no vote removes one, so an owner takes the role away first, and after that they are a member like any other. The only owner can't be suspended and their role can't be taken away until another owner is added.
- **Prune Branch** (owners only): removes them and everyone they invited, and everyone those people invited. You type their name to confirm. Until a branch can be put to one vote, it is the one removal an owner can still make with no vote where the community votes, and only for a branch: someone whose invitees are all gone already is one member, and the server refuses it as it refuses Prune Account.

Only an owner can suspend an owner, or remove an owner or an admin. Where the community votes, an owner too removes one only as part of a branch (Prune Branch): Prune Account and Offboard refuse an owner or an admin there. Nobody can remove the last owner.

**Removing someone from a community with an open door is a speed bump, not a wall.** What it does:

- Their key is shut out for good: every request it signs is refused, and no door takes it back.
- The sign-in account they joined with, if any, can't join again, and can't be added to another account later.
- If they joined within a day, the scrambled reference to their connection is kept for 7 days from their join, and every 12-words join from that connection meanwhile asks for at least level 4 of setting up, where 5 is the most (see Rate limits). Their neighbours on that connection are asked for the same. A sign-in join from there is not slowed.

What it does not do:

- It doesn't stop the person coming back. Anyone can make a new account in about a minute with new 12 words, and someone removed with their Google account can come back that way too. There is no way to stop that without knowing who people are, which is what the 12-words door exists to avoid.
- For someone removed more than a day after joining, nothing about their connection is kept: the server had already cleared it.
- A standby that takes over has no connection references, so it remembers no removed connection.

So what protects the community is how little a new account can do. Someone who joined with 12 words has new-account limits for their first 7 days and until 3 of their posts have stayed up: 2 posts, 4 photos and 3 new people to message a day (someone who joined with a sign-in: 3, 5 and 10, for their first 3 days). One report from an established member hides their post until a moderator looks. Removing them again is one action, and a report shows who joined with them (see Reports and takedowns). Adding a sign-in puts them on the usual new-account limits.

A member who deletes their own account is not removed, and nothing about their connection is kept longer. If they were not suspended or removed at the time, the sign-in they joined with is freed and can join again; a suspended or removed member's stays turned away.

## Re-Key

Use Re-Key when someone has lost their phone and their 12 words, and you have checked in person that they are who they say. Someone who still has their 12 words doesn't need it: they restore them on the new phone.

Opening Re-Key changes nothing. It shows the checklist, or the code that is already waiting. Only **Make a re-key code** does something: from that moment their old key stops working, they are signed out everywhere, and they are suspended until you bind their new phone. The code starts RK- and lasts **24 hours**; the window shows how long it has left. If their old phone still has the app, it gets a notice that an admin started moving their account to a new phone, so a member who didn't ask for it can tell an owner. Whoever holds the old phone gets that notice, a thief included, and cancelling the code gives the old key back: before you cancel a code because of a call like that, check it is the member, in person.

With them in front of you:

- They open BeanPool on their new phone, tap **I've used BeanPool before** on its first screen, then **An admin gave me a re-key code**, and scan the QR on your screen (or type the code and your community's name or address). In a browser, the QR's link opens the same screen.
- Their phone shows a two-digit number, and under it the address of the community it asked: check that is yours. On your screen, a card says **A phone asked at** the time and the start of its key. Your screen never shows the number.
- **Type the number on their phone**, then press **Bind their phone**. The server binds the phone showing that number: their account moves to it at once, and their phone says so.

A code only ever binds the phone whose number you type. Someone who photographed the code or the QR gets a card too, with a number only their phone shows: press **Not theirs** on it, and that phone gets nothing. A number no waiting phone shows binds nothing and counts as a wrong try; **three wrong numbers stop the code**, and you make a new one with the member there. After three phones are turned away, or once five have asked, the code takes no more: make a new one. If you bound the wrong phone, make a new code (type NEW CODE) for the member: the phone you bound by mistake stops working for good.

If someone keeps trying codes that start like the one on your screen, the window says so. After ten wrong tries in an hour, phones asking with any code that starts that way are turned away until the hour is up: cancel the code and make a new one, which starts differently.

The member doesn't need their old 12 words. If their new phone had no account, it shows the 12 words of their new key, and they should write those down; a phone that already had an account keeps its own 12 words. If they had linked a sign-in for recovery (Google, Apple or Facebook), it protected the old key, so it is removed: their phone asks them to link it again.

**Paste a key instead**, folded under the code, binds a key you paste. Use it only when their new phone can't reach your community from where they are.

You can't make a code for your own account: it would sign you out, with nobody left to confirm your new phone. For an owner or an admin, another owner makes it (an admin can't re-key an owner or another admin). To move to a new phone while you still have the old one, restore your 12 words on it (Settings shows them).

If they already moved to a new key, the window opens on **Already moved to** that key and the date. A new code would stop the phone they use now, so you type NEW CODE first. Do that only if the new phone is lost too.

**Cancel this code** undoes a code nobody has used: their key works again and they can sign in again, and they are back to what they were before the code (active, or still suspended if they were suspended already). A suspension made before or while the code waited, from their page or on a report, stays after a cancel; **Lift suspension** on their page lifts it if that's no longer right, and lifted, it stays lifted. A report dealt with without suspending them changes nothing. Whoever may make the code may cancel it; for an owner or an admin, that is an owner. A code that was used or has run out can't be cancelled. A code made before this server kept the earlier status puts them back to active, unless a report may have suspended them (one dealt with before this server noted which reports did): then they stay suspended, the window says so, and **Lift suspension** lifts it. Completing the code doesn't lift a suspension either: their new key stays suspended until it is lifted.

## Bring back

**Bring back**, beside **Re-Key** on a member's page, gives a member their **same key** on a new phone, from the copy they keep with this community. They turned it on themselves (**Your community's admins**, in **Settings**, **Your way back in**), which this server allows unless it is open to anyone or keeps no copies (**Nowhere**, under Where members' copies go). The member's page says **Can be brought back by this community: yes** or **no**.

What this server keeps depends on Where members' copies go when they turned it on:

- **BeanPool's key vault:** this server keeps half of what opens a locked copy, and the vault keeps the copy and the other half. Neither can open it alone. The member's phone must be the phone app in a build with the vault: the web app can't do this yet. After you type the number, it takes a **day**, or less if another phone of theirs says it's them, so their other phones can stop it. A yes on the member's page says what this server holds: it can't see the vault, which never hears from this server. If the vault no longer has its half, the new phone says so.
- **This server:** this server keeps the whole copy and what opens it, and the bring-back is at once.

- Use it, like Re-Key, only for someone you have checked in person. Nothing is moved and nobody is suspended: their Beans, name, chats and every community stay on the key they had, and their other phones keep working. Re-Key gives a NEW key, for someone whose way back is gone.
- Tick that you have checked them in person, then **Make a bring-back code**. The code starts BB- and lasts **24 hours**. Their phones are told at once that an admin is bringing their account back.
- They scan or type it on the new phone (**My community can bring me back**). Their phone shows two digits: type them and press **Bring them back**. The server seals what it keeps to that phone alone. A whole copy opens as their account there and then, and their phones are told again. A half comes with this community's word for the key vault, signed with this server's node key: the phone takes that to the vault, and the vault tells their phones. Your server hears nothing more of it, so the window says what it sent, not that they are back. If this server's node key changes, the vault no longer knows this community, and members turn it on again.
- The same brakes as Re-Key: the window lists each phone that has asked on the code, and **Not theirs** turns one away; it warns you when codes like it are being guessed at. A number no waiting phone shows is a wrong try, three stop the code, and a pasted key never completes a bring-back.
- Only an owner can bring back an owner or an admin. You can't bring back your own account. While a re-key code holds their key, cancel it first.
- This server keeps a record of each bring-back: whose account, which admin, when, and the start of the new phone's key. Never the code and never the copy.
- Whatever this server keeps is under its recovery seal. A whole copy is kept with the key that opens it, so whoever runs this server can open it. A half opens nothing alone: but this server's word is what the vault acts on, so whoever runs it could ask for the vault's half as an admin does, and what stands in their way is the day, with the member's phones told. A server without its recovery-seal key keeps none. A server that has lost that key, or has another one (restored from a backup that didn't carry it), can't open the copies it holds: **Make a bring-back code** and **Bring them back** say so and use nothing up, and Re-Key gives the member a new key instead. A standby holds them locked; a take-over brings them back with the seal key. A re-key to a new key removes the member's copy (it holds the old key), and so does deleting the account.

## Things to know

- A member can delete their own account in the app. That erases more than Prune Account: their profile, and the words, photos and places of all their posts, done or not, except their polls. A poll stays, closed, with its question and votes. The deals made on their posts still show, as "Deleted post".
- A Re-Key code that runs out unused leaves the person suspended in a way neither the Lift button nor Cancel this code undoes. Make a new Re-Key code, then cancel it if they don't need it: they are back to what they were before the first code.
- The "Trust Rating" shown on a member's page is not calculated yet. It is a placeholder. Do not act on it.
- While suspended, a member brings nobody in: they can't make an invite or answer a request to join, and an invite or a paper ticket they made admits nobody until the suspension ends. An invite they made before works again after it, within its 30 days.
- While suspended, a member sees what someone who has not joined sees: no one's contact details, not who voted in a Poll, not the activity feed, not how far away people are. They still get their own messages and deals. All of it comes back when the suspension lifts.
- While suspended, their listings are off the Market and the map for everyone else, and come back as they were when the suspension lifts. They can still answer in their chats with one person (not in a group's, an event's or an enterprise's chat), finish or cancel a deal they already have, and take their own listings down. They can't start a conversation, a deal or a post.
- Someone a member messages or sends beans to who has not joined is a visitor. They get those messages and beans, and see only what someone who has not joined sees. In those conversations they can reply, edit or delete what they wrote, and react. They keep the beans, and can pass them on once they join. They can take down a listing of their own, from before visitors were stopped from posting. They can't do anything else: they can't post, trade, join a group, go to an event, report, vote, invite anyone or answer a request to join. If they join with an invite from their own app, they become a member and keep their messages and beans.
