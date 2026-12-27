# BeanPool Translation Style Rules & Glossary

These style rules apply to all BeanPool translation drafting rounds (app words in `packages/beanpool-core`, `apps/native`, `apps/pwa`, guide titles/summaries in `packages/beanpool-guide/content/<lang>/manifest.json`, and full guide pages in `packages/beanpool-guide/content/<lang>/<section>/<slug>.md`).

---

## 1. General Voice and Tone

- **Warm, plain, short**: sentences a stranger understands on a small phone screen.
- **Do not invent or complicate**: stay direct and concise.
- **Gender-neutral**: write sentences that do not require gender agreement (e.g. Russian "X теперь в группе", not "присоединился/лась"). Avoid "he/she" pronouns.
- **"BeanPool" is the mark**: NEVER translate "BeanPool".
- **"Beans" is the community currency**: translate the bean metaphor into your language (ru бобы, fr haricots, pt feijões, es frijoles, etc.). Always match the app's existing translation from `_meta.glossary` or catalog entries.

---

## 2. Regional Language Decisions

- **Spanish (`es`)**: Neutral Latin American.
- **Portuguese (`pt`)**: Brazil-leaning with neutral forms.
- **French (`fr`)**: International French.
- **Simplified Chinese (`zh-Hans`)**: Standard Simplified.
- **Traditional Chinese (`zh-Hant`)**: Taiwan usage.
- **Tagalog/Filipino (`fil`)**: Natural Filipino / Tagalog.

---

## 3. Recurring Glossary

**The glossary is `scripts/words/GLOSSARY.csv`** (one row per term: what it means, whether it is `untranslatable` or `forbidden`, and the
rendering in each language that has one). `node scripts/words/words.mjs check` holds every translation to it: a sentence that has a
glossary term carries the language's rendering (or an allowed variant), every number in the English is in the translation, and
"BeanPool" and typed words like CONFIRM stay as written. A rendering the glossary does not have yet is not yours to invent in one
sentence: use one plain word and use it every time (and say in your report which word, so the glossary can take it). The list below
is the short form.

Reuse existing translations character-for-character across all files:
- **Beans**: The unit of trade.
- **Offer**: A post offering help, goods, or skills.
- **Need**: A post asking for help or goods.
- **Commons**: The shared pool and community resources.
- **Decision**: A proposal or poll decided by the community.
- **Keeper**: A custodian/guardian of shared community roles.
- **Pulse**: The live community activity stream.
- **community**: A local or global group of members.
- **node**: A server hosting a community.
- **12 words**: The member's recovery phrase / key.
- **Home**: The main home screen / feed.

Before translating, check your language's existing catalog `_meta.glossary` in:
- `packages/beanpool-core/words/<lang>.json`
- `apps/native/words/<lang>.json`
- `apps/pwa/words/<lang>.json`

---

## 4. Technical and Syntax Rules

1. **Placeholders must match exactly**:
   - Every `{name}`, `{count}`, `{amount}`, `{n}`, `{due}`, etc. must appear character-for-character.
   - Never drop a placeholder. Never add a placeholder that is not in the English source.
   - Placeholders may be reordered if the target grammar requires it, but none may be omitted.

2. **Formatting & Symbols**:
   - Preserve all emoji and special characters: ★ ↻ › → · etc.
   - Keep markdown markers `**bold**` exactly as in English.
   - For guide titles/summaries: no markdown links, no HTML, no `{placeholders}` or braces.

3. **Plurals (`tn()` keys)**:
   - Plural keys have the form `one|other` in English.
   - Translate into the exact plural categories required by your language (e.g. ru needs `one`, `few`, `many`, `other`; es/fr/pt need `one`, `other`). Check other plural entries in the same catalog file.

4. **Numbers, Limits & Amounts**:
   - Numbers, days, limits, and rules must stay EXACT (e.g. "30 days", "500 Beans", "2 must act together"). Write every number in the
     English as a digit in your translation ("30 días", not "treinta días"; your language's own digits are fine): `words check` fails a
     translation that lacks one.
   - Levels and tiers are merit badges: they NEVER lock or unlock features. Never translate a level sentence as if it gates or restricts an action.

5. **Security & Safety Sentences**:
   - Sentences about keys, 12 words, recovery, sign-in, backups, admin visibility, re-key, and deleting account MUST be translated in FULL.
   - Never shorten, summarise, or omit a clause, condition, or warning (e.g. "never", "only", "irreversible").

6. **Literal Typed Words**:
   - Words that the member must type literally into an input stay in English (e.g. **CONFIRM**). The application validates the exact English word.
   - "BeanPool" is never translated, transliterated or left out of a sentence that has it (`words check` fails the sentence).

7. **Layout & Direction**:
   - Translate the words left and right, but never swap them: the app draws left-to-right in every language, so 'top left' stays the top LEFT in Arabic, Persian and Urdu too.

8. **Recovery Phrase (12 Words)**:
   - The 12 recovery words STAY English words. Never translate example words or word lists. State in your language that the words are English words.

9. **App Component and Button References**:
   - A sentence quoting a button, tab, row, or screen name (e.g. "tap Show my 12 words", "Settings → Recovery", "Market", "Chat", "Pulse") must use THAT exact button or row translation from the app's catalogs. Search all four catalogs (`packages/beanpool-core/words/<lang>.json`, `apps/native/words/<lang>.json`, `apps/pwa/words/<lang>.json`, `apps/server/words/<lang>.json`). If no translation exists yet, retain the English name.

10. **Narrow Screen Constraints**:
    - Mobile buttons, tabs, chips, and pills at 320 dp and 1.3× text scale must not exceed ~1.35× the English character width.
    - Avoid single compound words longer than ~14 letters (e.g. in German split compounds: "Code zur Schlüsseländerung", not "Schlüsseländerungscode").

11. **Catalog File Format**:
    - Standard 2-space indented JSON.
    - UTF-8 encoding.
    - Do not escape non-ASCII Unicode characters (write `á`, `ñ`, `д`, `中` directly, not `\uXXXX`).

---

## 5. Money words (English and every language)

Marty, 27 Dec 2026 (DESIGN-money-words-2612-fable.md §2.2). `money-words.test.mjs` holds the English to it; core's
`money-words.ts` has the sentences.

1. In a sentence, button, label or notice an amount is a number and the word: "15 Beans", "1 Bean", "14.78 Beans", "1,500 Beans".
2. A balance carries its sign: "+120 Beans", "−50 Beans", "0 Beans". Zero never has a sign. The minus is the true minus.
3. A row of Beans moving: "+10 Beans" in, "−10 Beans" out.
4. When a word says the direction there is no sign: "120 in", "Ollie gets 14.78 Beans", "You pay 15 Beans".
5. On a small card or tile the word follows the number in small type.
6. A bare number only inside a card whose title or first line already says Beans; never on a Market card or in a notice.
7. A rate: "20 Beans an hour". Never "/hr" or "B/h".
8. A price of nothing: "Free". Never "0 Beans".
9. A field: the label says "Price in Beans" or "Amount in Beans"; the empty field shows "0".
10. A fee's rate is never typed into a sentence: "{rate}" comes from the number the node uses.
11. The bean picture is decoration: never the unit on its own, and a screen reader skips it.
12. Never in any sentence: B, Ʀ, the bean emoji, "credits".

---

## 6. Plain words on member screens (English)

A member screen is any screen a member can reach without an owner, admin or moderator role
(DESIGN-account-safety-words-2612-fable.md §3, decided 27 Dec 2026).

1. **A title says what happened.** Never "Error", "Success", "Warning" or "Failed" alone. The line under it says what to
   do next ("Not shared", "Photo not added").
2. **One spelling.** Australian: neighbours, cancelled, recognised, centre.
3. **Sentence case in the English.** No ALL CAPITALS sentences. Small section headings are sentence case too, set small
   and bold. Capitals make Russian and Greek about a fifth wider, mean nothing in scripts without capitals, and the
   machine drafts copy the shouting.

Words members should not have to read (node, callsign, public key, purge, ticket and the rest) are listed in
`plain-words.mjs`, each with what to write instead. `words:lint` fails on a new one.
