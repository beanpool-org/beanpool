// words.test.mjs — the words tooling (scripts/words/words.mjs): extraction, words:check and the words:lint ratchet.
// node --test scripts/words/words.test.mjs (test-all.sh runs it as the "words" check). In memory, but for one temporary
// folder of catalogs under the OS temp dir, removed after.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
    BASELINE, OPERATOR_FILES, PACKAGES, ROOT, baselineAt, baselineBase, catalogLangs, checkRepo, compareToBaseline, countStrings, extractFromSource, extractRepo,
    flatRefusals, lintCounts, memberRoutesIn, refusalCounts, sourceFiles, unexplainedRises, updatedBaseline,
} from './words.mjs';
import './draft.test.mjs';
import './glossary.test.mjs';
import './constants.test.mjs';
import './pseudo.test.mjs';
import './plural-forms.test.mjs';
import './counted-beans.test.mjs';
import './doubled-beans.test.mjs';
import './money-words.test.mjs';
import './plain-words.test.mjs';
import './b18-extraction.test.mjs';
import './button-words.test.mjs';
import './core-copies.test.mjs';
import './kind-words.test.mjs';
import './no-letter-b.test.mjs';

const pkgOf = (file, text, extra = {}) => {
    const { calls, found, problems } = extractFromSource(file, text);
    return { name: 'fixture', dirs: [], words: 'fixture/words', lint: true, files: 1, calls, found, problems, ...extra };
};
const EMPTY = { 'fixture/words': { ru: {}, fr: {}, pt: {}, es: {} } };


test('a sentence fragment fails words:check: a space at an end, a "+" join', async () => {
    const src = `import { t } from '@beanpool/core';\nexport const line = (n: number) => t('You have ') + n + t(' messages');\n`;
    const { problems } = await checkRepo({ extracted: [pkgOf('fixture/a.ts', src)], catalogs: EMPTY });
    assert.equal(problems.length, 2);
    assert.match(problems[0], /^fixture\/a\.ts:2: .*fragment/);
    assert.match(problems[1], /^fixture\/a\.ts:2: .*fragment/);
});

test('a whole sentence with placeholders passes; a word that is not a literal fails (so no recovery word can pass through t())', async () => {
    const ok = `import { t, tn } from '@beanpool/core';\nexport const a = (n: number, name: string) => [t('{name} has {n} beans', { name, n }), tn(n, '{n} bean', '{n} beans')];\n`;
    assert.deepEqual((await checkRepo({ extracted: [pkgOf('fixture/ok.ts', ok)], catalogs: EMPTY })).problems, []);
    const bad = `import { t } from '@beanpool/core';\nexport const say = (words: string[]) => words.map((word) => t(word));\n`;
    const { problems } = await checkRepo({ extracted: [pkgOf('fixture/bad.ts', bad)], catalogs: EMPTY });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /takes a string literal/);
});

test('only t/tn imported from core or a words module count; an alias is followed; a local t is not mistaken for it', () => {
    const local = `const t = (s: string) => s;\nexport const x = t('Not the words layer ');\n`;
    assert.equal(extractFromSource('fixture/local.ts', local).calls.length, 0);
    const alias = `import { t as tr } from '../words.js';\nexport const x = tr('Save');\n`;
    assert.deepEqual(extractFromSource('fixture/alias.ts', alias).calls.map((c) => c.text), ['Save']);
});

test('catalogs: placeholder parity, plural forms and stale keys are refused; an untranslated key is not', async () => {
    const src = `import { t, tn } from '@beanpool/core';\nexport const a = (n: number, name: string) => [t('{name} joined', { name }), tn(n, '{n} bean', '{n} beans')];\n`;
    const catalogs = { 'fixture/words': {
        ru: { '{n} bean|{n} beans': { one: '{n} боб', other: '{n} боба' } },
        fr: { '{name} joined': 'a rejoint' },
        pt: { 'Gone sentence': 'Frase' },
        es: { '{name} joined': '' },
    } };
    const { problems } = await checkRepo({ extracted: [pkgOf('fixture/c.ts', src)], catalogs });
    // In LANGS order (pt, fr, ru).
    assert.deepEqual(problems.map((p) => p.replace(/^fixture\/words\//, '')), [
        'pt.json: "Gone sentence": no source uses this key any more (the English changed or the sentence was removed)',
        'fr.json: "{name} joined": placeholders differ from the English: dropped {name}',
        'ru.json: "{n} bean|{n} beans": ru needs the "few" form (one, few, many, other)',
        'ru.json: "{n} bean|{n} beans": ru needs the "many" form (one, few, many, other)',
    ]);
});

test('what a member reads outside t() is found: JSX text, text props, alerts, sentences; text inside t() is not', () => {
    const src = [
        "import { t } from '@beanpool/core';",
        "import { Alert } from 'react-native';",
        'export function A() {',
        "    Alert.alert('Could not save', 'Try again in a minute.');",
        "    console.log('Debug line with words');",
        "    const msg = 'Your offer is live now';",
        '    return (<View testID="Save button" className="Foo bar">',
        "        <Text>Hello there</Text><Text>{t('Translated already')}</Text>",
        '        <TextInput placeholder="Type a message" />',
        "        <Text>{'Literal child'}</Text>",
        '    </View>);',
        '}',
    ].join('\n');
    const { calls, found } = extractFromSource('fixture/A.tsx', src);
    assert.deepEqual(calls.map((c) => c.text), ['Translated already']);
    assert.deepEqual(found.map((f) => `${f.kind}:${f.text}`).sort(), [
        'alert:Could not save', 'alert:Try again in a minute.', 'jsx:Hello there', 'jsx:Literal child', 'jsx:Type a message',
        'sentence:Your offer is live now',
    ]);
    assert.deepEqual(lintCounts([pkgOf('fixture/A.tsx', src)]), { fixture: 5 });
});

test('the ratchet fails a rise, reports a fall, and counts a new directory from zero', () => {
    const { rises, falls } = compareToBaseline({ a: 3, b: 1, c: 2 }, { a: 2, b: 4 });
    assert.deepEqual(rises, [{ dir: 'a', was: 2, is: 3 }, { dir: 'c', was: 0, is: 2 }]);
    assert.deepEqual(falls, [{ dir: 'b', was: 4, is: 1 }]);
});

test('the repository passes words:check and is at or under the words:lint baseline', async () => {
    const extracted = extractRepo(ROOT);
    const { problems, catalogCount } = await checkRepo({ extracted });
    assert.deepEqual(problems, []);
    // Every catalog file on disk is read: the phone, the web app, core and the server carry all 24 languages but English
    // (S1 + S2: 24 + 24 + 24; the server's since its refusals for a pin, which go out in the member's language, and
    // MCP-MODERATION S1's takedown notices: 24).
    const onDisk = ['apps/native/words', 'apps/pwa/words', 'packages/beanpool-core/words', 'apps/server/words']
        .flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /^[A-Za-z-]+\.json$/.test(f))).length;
    assert.equal(catalogCount, onDisk);
    assert.equal(onDisk, 96);
    const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, BASELINE), 'utf8')).counts;
    assert.deepEqual(compareToBaseline(lintCounts(extracted), baseline).rises, []);
    // Every package is scanned (an empty row would mean a moved folder silently dropped out of the count).
    for (const row of countStrings(extracted)) assert.ok(row.files > 0 && row.total > 0, `${row.package} scanned nothing`);
});

const problemsOf = async (file, src) => (await checkRepo({ extracted: [pkgOf(file, src)], catalogs: EMPTY })).problems;

test('fragments the "+" rule missed: a template literal, a joined array, JSX siblings (N6)', async () => {
    const head = "import { t } from '@beanpool/core';\n";
    const tpl = await problemsOf('fixture/tpl.ts', `${head}export const a = (n: number) => \`\${t('You have')} \${n} \${t('messages')}\`;\n`);
    assert.equal(tpl.length, 2);
    assert.match(tpl[0], /fixture\/tpl\.ts:2: .*fragment/);
    const joined = await problemsOf('fixture/join.ts', `${head}export const a = (n: number) => [t('You have'), n, t('messages')].join(' ');\n`);
    assert.equal(joined.length, 2);
    assert.match(joined[0], /fragment/);
    const jsx = await problemsOf('fixture/J.tsx', `${head}export const J = ({ n }: { n: number }) => <Text>{t('You have')} {n} {t('messages')}</Text>;\n`);
    assert.equal(jsx.length, 2);
    assert.match(jsx[0], /fragment/);
    const words = await problemsOf('fixture/W.tsx', `${head}export const W = () => <Text>{t('You have')} new messages</Text>;\n`);
    assert.equal(words.length, 1);
    // Whole sentences are fine: alone in a template, beside elements, in a ternary, one per array element that is not joined.
    const ok = [
        `${head}export const a = () => \`\${t('Saved')}\`;`,
        `${head}export const B = ({ c }: { c: boolean }) => <View>{t('Saved')}<Icon />{c && <Badge />}{c ? <A /> : null}{items.map((i) => <Row key={i} />)}</View>;`,
        `${head}export const C = ({ c }: { c: boolean }) => <Text>{c ? t('Saving') : t('Save')}</Text>;`,
        `${head}export const d = () => [t('Save'), t('Cancel')];`,
        `${head}export const e = (n: number) => t('You have {n} messages', { n });`,
    ].join('\n');
    assert.deepEqual(await problemsOf('fixture/ok.tsx', ok), []);
});

test('word() marks a sentence in a table; t(table.key) is accepted (tsc checks it); a bare variable is not (N5)', async () => {
    const src = [
        "import { t, word } from '@beanpool/core';",
        "const KINDS = { paid: { body: word('{name} paid you') }, post: { label: word('Post', 'button: publish') } } as const;",
        "export const say = (kind: 'paid', name: string) => t(KINDS[kind].body, { name });",
        'export const label = () => t(KINDS.post.label);',
        'export const bad = (w: string) => t(w);',
    ].join('\n');
    const { calls } = extractFromSource('fixture/k.ts', src);
    assert.deepEqual(calls.map((c) => [c.fn, c.text, c.context ?? null, !!c.keyed, !!c.moduleLevel]), [
        ['word', '{name} paid you', null, false, true], ['word', 'Post', 'button: publish', false, true],
        ['t', null, null, true, false], ['t', null, null, true, false], ['t', null, null, false, false],
    ]);
    const problems = await problemsOf('fixture/k.ts', src);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^fixture\/k\.ts:5: .*not a variable/);
    // The word() keys are what a catalog is checked against.
    const { problems: stale } = await checkRepo({
        extracted: [pkgOf('fixture/k.ts', src.split('\n').slice(0, 4).join('\n'))],
        catalogs: { 'fixture/words': { ...EMPTY['fixture/words'], fr: { '{name} paid you': '{name} vous a payé', 'Post\u0004button: publish': 'Publier' } } },
    });
    assert.deepEqual(stale, []);
});

test('wordn() marks a sentence with a count in a table: one plural entry; tn(n, pair.one, pair.other) is accepted, a bare variable is not', async () => {
    const src = [
        "import { tn, wordn } from '@beanpool/core';",
        "const LINE = { key: wordn('{n} thing · {out} out', '{n} things · {out} out'), n: 1 };",
        'export const say = (out: number) => tn(LINE.n, LINE.key.one, LINE.key.other, { out });',
        'export const half = (w: string) => tn(2, LINE.key.one, w);',
        "export const bad = wordn('{n} thing', ' things');",
    ].join('\n');
    const { calls } = extractFromSource('fixture/n.ts', src);
    assert.deepEqual(calls.map((c) => [c.fn, c.text, c.other ?? null, !!c.keyed, !!c.moduleLevel]), [
        ['wordn', '{n} thing · {out} out', '{n} things · {out} out', false, true],
        ['tn', null, null, true, false], ['tn', null, null, false, false],
        ['wordn', '{n} thing', ' things', false, true],
    ]);
    const problems = await problemsOf('fixture/n.ts', src);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /^fixture\/n\.ts:4: .*not a variable/);
    assert.match(problems[1], /^fixture\/n\.ts:5: .*starts or ends with a space/);
    // The pair is ONE plural entry, checked for the forms its language needs: a Russian entry without `many` is refused.
    const ok = src.split('\n').slice(0, 3).join('\n');
    const key = '{n} thing · {out} out|{n} things · {out} out';
    const ru = (forms) => ({ 'fixture/words': { ...EMPTY['fixture/words'], ru: { [key]: forms } } });
    const full = { one: '{n} вещь · {out} у других', few: '{n} вещи · {out} у других', many: '{n} вещей · {out} у других', other: '{n} вещи · {out} у других' };
    assert.deepEqual((await checkRepo({ extracted: [pkgOf('fixture/n.ts', ok)], catalogs: ru(full) })).problems, []);
    const { problems: short } = await checkRepo({ extracted: [pkgOf('fixture/n.ts', ok)], catalogs: ru({ ...full, many: undefined }) });
    assert.equal(short.length, 1);
    assert.match(short[0], /^fixture\/words\/ru\.json: .*many/);
});

test('t()/tn() at module level is refused: it would freeze the language the app started in (N5)', async () => {
    const src = "import { t, tn } from '@beanpool/core';\nexport const LABEL = t('Save changes');\nexport const N = tn(2, '{n} bean', '{n} beans');\nexport class X { label = t('Fine per instance'); static S = t('Not fine'); }\n";
    const problems = await problemsOf('fixture/m.ts', src);
    assert.deepEqual(problems.map((p) => p.split(': ')[0]), ['fixture/m.ts:2', 'fixture/m.ts:3', 'fixture/m.ts:4']);
    assert.match(problems[0], /module level/);
    assert.equal(problems.filter((p) => /Fine per instance/.test(p)).length, 0);
});

test('t is seen through a namespace import, a re-export, a hook and wordsFor; re-exporting it outside a words module is refused (N7)', async () => {
    const cases = {
        'fixture/ns.ts': "import * as core from '@beanpool/core';\nexport const a = (w: string) => core.t(w);\n",
        'fixture/re.ts': "import { t } from '../utils/i18n';\nexport const a = (w: string) => t(w);\n",
        'fixture/Hook.tsx': "import { useWords } from '../words/provider';\nexport function H({ w }: { w: string }) { const { t } = useWords(); return <Text>{t(w)}</Text>; }\n",
        'fixture/hook2.ts': "export function h(w: string) { const words = useWords(); return words.tn(2, w, w); }\n",
        'fixture/server.ts': "import { wordsFor } from '@beanpool/core';\nexport const a = (lang: 'fr', w: string) => wordsFor(lang).t(w);\nexport const b = (lang: 'fr', w: string) => { const x = wordsFor(lang); return x.t(w); };\n",
    };
    for (const [file, src] of Object.entries(cases)) {
        const problems = await problemsOf(file, src);
        assert.ok(problems.length >= 1 && problems.every((p) => /not a variable/.test(p)), `${file}: ${JSON.stringify(problems)}`);
    }
    const reexport = await problemsOf('fixture/i18n.ts', "export { t, tn as plural } from '@beanpool/core';\n");
    assert.equal(reexport.length, 2);
    assert.match(reexport[0], /re-exports t\(\): only a module named "words"/);
    assert.deepEqual(await problemsOf('fixture/words.ts', "export { t, tn } from '@beanpool/core';\n"), []);
    // A local function that happens to be called t is still not the words layer.
    assert.equal(extractFromSource('fixture/local.ts', "const t = (s: string) => s;\nexport const x = (w: string) => t(w);\n").calls.length, 0);
});

test('the baseline cannot rise without --raise "<reason>", which is recorded; a fall needs nothing (N8)', () => {
    const doc = { counts: { a: 3, b: 2 } };
    assert.deepEqual(updatedBaseline(doc, { a: 2, b: 2 }).doc.counts, { a: 2, b: 2 });
    assert.deepEqual(updatedBaseline(doc, { a: 4, b: 2 }).error, ['a: 3 → 4']);
    assert.deepEqual(updatedBaseline(doc, { a: 4, b: 2 }, { raise: '  ' }).error, ['a: 3 → 4']);
    const raised = updatedBaseline(doc, { a: 4, b: 2 }, { raise: 'merged #1931: one alert', date: '2026-10-15' }).doc;
    assert.deepEqual(raised.raises, [{ date: '2026-10-15', reason: 'merged #1931: one alert', dirs: { a: [3, 4] } }]);
    // Compared with main's file: an unexplained rise is caught, an explained one is not, a fall never is.
    assert.deepEqual(unexplainedRises(doc, { counts: { a: 4, b: 1 } }), [{ dir: 'a', was: 3, is: 4 }]);
    assert.deepEqual(unexplainedRises(doc, raised), []);
    assert.deepEqual(unexplainedRises(doc, { counts: { a: 1 } }), []);
    assert.deepEqual(unexplainedRises(null, { counts: { a: 99 } }), []);
});

test('the committed baseline has no rise over main\'s that lacks a recorded reason (when main has the file; in CI too)', (t) => {
    const base = baselineBase();
    assert.ok(!base.broken, base.why);
    const main = base.ref ? baselineAt(base.ref) : null;
    if (!main) {
        const why = base.ref ? `main has no words baseline yet (${base.why}: ${base.ref.slice(0, 8)})` : base.why;
        // A skipped test is still a pass to node --test: this line is what test-all.sh reports the check as skipped by.
        console.log(`⚪ SKIP: the words baseline not compared: ${why}`);
        t.skip(why);
        return;
    }
    const doc = JSON.parse(fs.readFileSync(path.join(ROOT, BASELINE), 'utf8'));
    assert.deepEqual(unexplainedRises(main, doc), []);
});

test('the base is main in each checkout the comparison runs in, CI\'s pull-request merge commit included, so a rise there fails (N-c)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-base-'));
    const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=words', '-c', 'user.email=words@example.invalid', '-c', 'commit.gpgsign=false',
        '-c', 'init.defaultBranch=main', '-c', 'advice.detachedHead=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const counts = (cwd) => JSON.parse(fs.readFileSync(path.join(cwd, BASELINE), 'utf8'));
    try {
        const src = path.join(dir, 'src');
        const commit = (message, doc, branch) => {
            if (branch) git(src, 'checkout', '-q', branch);
            const file = doc ? BASELINE : 'other.txt';
            fs.mkdirSync(path.join(src, path.dirname(file)), { recursive: true });
            fs.writeFileSync(path.join(src, file), doc ? JSON.stringify(doc) : message);
            git(src, 'add', file);
            git(src, 'commit', '-q', '-m', message);
            return git(src, 'rev-parse', 'HEAD');
        };
        fs.mkdirSync(src);
        git(src, 'init', '-q');
        const forked = commit('main', { counts: { a: 1, b: 5 } });
        git(src, 'checkout', '-q', '-b', 'pr');
        commit('the pull request raises a, no reason', { counts: { a: 2, b: 5 } });
        const mainTip = commit('main moves on', null, 'main');
        // GitHub's refs/pull/N/merge: main's tip first, the pull request second.
        git(src, 'checkout', '-q', '-b', 'pull-merge');
        git(src, 'merge', '-q', '--no-ff', '-m', 'Merge pr into main', 'pr');
        assert.deepEqual(counts(src).counts, { a: 2, b: 5 });

        // CI on a pull request: actions/checkout of the merge ref, fetch-depth 2, no origin/main.
        const ci = path.join(dir, 'ci');
        git(dir, 'clone', '-q', '--depth', '2', '--branch', 'pull-merge', '--single-branch', `file://${src}`, ci);
        assert.equal(gitOk(ci, 'rev-parse', '--verify', '--quiet', 'origin/main'), false);
        const pr = baselineBase({ cwd: ci, env: { GITHUB_EVENT_NAME: 'pull_request' } });
        assert.equal(pr.ref, mainTip, pr.why);
        assert.deepEqual(unexplainedRises(baselineAt(pr.ref, ci), counts(ci)), [{ dir: 'a', was: 1, is: 2 }]);
        // The same commit outside a pull request: its first parent need not be main, so no comparison (and it says why).
        assert.equal(baselineBase({ cwd: ci, env: {} }).ref, null);

        // On a developer's branch with origin/main: where the branch left main.
        const dev = path.join(dir, 'dev');
        git(dir, 'clone', '-q', `file://${src}`, dev);
        git(dev, 'checkout', '-q', 'pr');
        const local = baselineBase({ cwd: dev, env: {} });
        assert.equal(local.ref, forked, local.why);
        assert.deepEqual(unexplainedRises(baselineAt(local.ref, dev), counts(dev)), [{ dir: 'a', was: 1, is: 2 }]);

        // A push to main (CI checks out main, two deep; origin/main is HEAD): main before the push.
        const squash = commit('squashed onto main, raises b with no reason', { counts: { a: 1, b: 6 } }, 'main');
        const push = path.join(dir, 'push');
        git(dir, 'clone', '-q', '--depth', '2', '--branch', 'main', '--single-branch', `file://${src}`, push);
        assert.equal(git(push, 'rev-parse', 'origin/main'), squash);
        const onMain = baselineBase({ cwd: push, env: { GITHUB_EVENT_NAME: 'push' } });
        assert.equal(onMain.ref, mainTip, onMain.why);
        assert.deepEqual(unexplainedRises(baselineAt(onMain.ref, push), counts(push)), [{ dir: 'b', was: 5, is: 6 }]);

        // One commit deep: the comparison cannot run, and says to fetch two deep rather than skip in silence.
        const one = path.join(dir, 'one');
        git(dir, 'clone', '-q', '--depth', '1', '--branch', 'pull-merge', '--single-branch', `file://${src}`, one);
        assert.equal(baselineBase({ cwd: one, env: { GITHUB_EVENT_NAME: 'pull_request' } }).broken, true);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

function gitOk(cwd, ...args) {
    try {
        execFileSync('git', args, { cwd, stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

test('catalogs follow core\'s LANGS: 24 tags may have one, a missing one is untranslated, a stray file is refused', async () => {
    const langs = await catalogLangs();
    assert.equal(langs.length, 24);
    assert.ok(langs.includes('zh-Hant') && langs.includes('fil') && !langs.includes('en'));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'));
    try {
        fs.mkdirSync(path.join(root, 'fixture/words'), { recursive: true });
        for (const [name, body] of [['zh-Hant.json', { _meta: {}, Save: '儲存' }], ['zh.json', {}], ['en.json', {}], ['en.sources.json', {}]]) {
            fs.writeFileSync(path.join(root, 'fixture/words', name), JSON.stringify(body));
        }
        const { problems, catalogCount } = await checkRepo({ root, extracted: [pkgOf('fixture/a.ts', "import { t } from '@beanpool/core';\nexport const a = () => t('Save');\n")] });
        assert.equal(catalogCount, 1);
        assert.deepEqual(problems.map((p) => p.split(':')[0]), ['fixture/words/en.json', 'fixture/words/zh.json']);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('words.mjs CLI draft command runs without unsettled top-level await deadlock', () => {
    const stdout = execFileSync(process.execPath, [path.join(ROOT, 'scripts/words/words.mjs'), 'draft', '--report', '--langs', 'es'], {
        encoding: 'utf8',
    });
    assert.ok(stdout.includes('es:'));
    assert.ok(stdout.includes('words:draft:'));
});

// ── The refusals rule (B19, sweep 23 Dec 2026; README §1c) ─────────────────────────────────────────────────────────
// Invariant: an English sentence a member route can answer with as `error` is a words key (word('…'), or English's own
// tr('…{n}…', { n }) with values), so the way out (apps/server/src/member-words.ts) can say it in the member's language.
// The operator's routes (/api/local/…, /api/admin/…) stay English. Each row: a source line, and whether the rule counts it.
const REFUSAL_CASES = [
    ["ctx.body = { error: 'This poll is closed' };", ['This poll is closed']],
    ['ctx.body = { error: "You cannot suspend yourself" };', ['You cannot suspend yourself']],
    ["return { ok: false, error: `Member is already ${status}` };", ['Member is already {x}']],
    ["ctx.body = { error: ok ? 'Post not found' : 'Post is not active' };", ['Post not found', 'Post is not active']],
    ["ctx.body = { error: e.message || 'Could not save this post' };", ['Could not save this post']],
    ["ctx.body = { error: e.message ?? ('Could not save this post' as string) };", ['Could not save this post']],
    ["ctx.body = { 'error': 'Quoted key refusal here' };", ['Quoted key refusal here']],
    ["ctx.body = { error: word('This poll is closed') };", []],
    ["ctx.body = { error: tr('A post can have at most {n} photos', { n }) };", []],
    ["ctx.body = { error: 'not_found' };", []], // a code, not a sentence
    ['ctx.body = { error: `HTTP ${status}` };', []], // a value is no lowercase letter: no sentence
    ["ctx.body = { message: 'Saved your post' };", []], // only `error`
    ["ctx.body = { error: 'Not found' + suffix };", []], // joined: not a plain value (words:check refuses a fragment in word())
    ["router.post('/api/local/admin/thing', async (ctx) => { ctx.body = { error: 'Only an owner can do this' }; });", []],
    ["router.get('/api/admin/thing', (ctx) => { ctx.body = { error: 'Only an owner can do this' }; });", []],
    ["router.post('/api/groups/:id/join', async (ctx) => { ctx.body = { error: 'Only a member can do this' }; });", ['Only a member can do this']],
];
const refusalFixture = (body) => `import { word, wordsFor } from '@beanpool/core';\nconst { t: tr } = wordsFor('en');\nexport function f(ctx, ok, e, status, n, suffix, router) {\n${body}\n}\n`;

test('the refusals rule: a bare error sentence in a member route is counted; a words key, a code, a value or the operator\'s route is not (B19)', () => {
    for (const [line, expected] of REFUSAL_CASES) {
        const { refusals, problems } = extractFromSource('apps/server/src/routes/fixture.ts', refusalFixture(line));
        assert.deepEqual(problems, [], line);
        assert.deepEqual(refusals.map((r) => r.text), expected, line);
    }
    // Per file and sentence: the same sentence twice is 2; the lint compares sentence by sentence, so marking one refusal
    // makes no room for a new bare one beside it.
    const pkg = (src, file = 'apps/server/src/routes/fixture.ts') => ({ refusals: extractFromSource(file, src).refusals });
    const was = refusalCounts([pkg(refusalFixture("ctx.body = { error: 'Post not found' }; ctx.body = { error: 'Post not found' };"))]);
    assert.deepEqual(was, { 'apps/server/src/routes/fixture.ts': { 'Post not found': 2 } });
    const swapped = refusalCounts([pkg(refusalFixture("ctx.body = { error: word('Post not found') }; ctx.body = { error: 'Group not found' };"))]);
    assert.deepEqual(compareToBaseline(flatRefusals(swapped), flatRefusals(was)).rises,
        [{ dir: 'apps/server/src/routes/fixture.ts § Group not found', was: 0, is: 1 }]);
    // The operator's files (OPERATOR_FILES) are skipped as a whole, by path.
    assert.ok(OPERATOR_FILES.some((o) => o.file.test('apps/server/src/agent/tools.ts')));
    assert.ok(!OPERATOR_FILES.some((o) => o.file.test('apps/server/src/routes/community.ts')));
});

test('the refusals section: recorded the first time, then a rise needs --raise, recorded with section "refusals"; main\'s comparison sees it (B19)', () => {
    const one = { 'a.ts': { 'Post not found': 1 } };
    const two = { 'a.ts': { 'Post not found': 1, 'Group not found': 1 } };
    // The first time: nothing to rise from.
    assert.deepEqual(updatedBaseline({ counts: {} }, {}, { refusals: two }).doc.refusals, two);
    // After that a rise is refused without a reason, and recorded with one.
    assert.deepEqual(updatedBaseline({ counts: {}, refusals: one }, {}, { refusals: two }).error, ['(refusals) a.ts § Group not found: 0 → 1']);
    const raised = updatedBaseline({ counts: {}, refusals: one }, {}, { refusals: two, raise: 'an app matches on it', date: '2026-12-23' }).doc;
    assert.deepEqual(raised.raises, [{ date: '2026-12-23', reason: 'an app matches on it', section: 'refusals', dirs: { 'a.ts § Group not found': [0, 1] } }]);
    assert.deepEqual(unexplainedRises({ counts: {}, refusals: one }, { counts: {}, refusals: two }),
        [{ dir: 'a.ts § Group not found', was: 0, is: 1, section: 'refusals' }]);
    assert.deepEqual(unexplainedRises({ counts: {}, refusals: one }, raised), []);
    // A fall needs nothing.
    assert.deepEqual(updatedBaseline({ counts: {}, refusals: two }, {}, { refusals: one }).doc.refusals, one);
});

test('the repository is at or under the refusals baseline, and every member route\'s marked refusal is a word() key (B19)', () => {
    const extracted = extractRepo(ROOT, PACKAGES.filter((p) => p.refusals));
    const recorded = JSON.parse(fs.readFileSync(path.join(ROOT, BASELINE), 'utf8')).refusals;
    assert.ok(recorded, 'lint-baseline.json has a refusals section');
    assert.deepEqual(compareToBaseline(flatRefusals(refusalCounts(extracted)), flatRefusals(recorded)).rises, []);
    // The sweep marked the refusals T7 named (RESULT-audit-words.md, Appendix D's server sample): none is bare now.
    const bare = new Set(extracted.flatMap((p) => p.refusals.map((r) => r.text)));
    for (const s of ['Invalid cryptographic signature', 'Unsupported avatar MIME type', 'The Commons has already covered this escrow once',
        'You can only spend your own Beans', 'You cannot suspend yourself', 'Already waiting on this code in another tab.', 'Nothing waits for you by that id.']) {
        assert.ok(!bare.has(s), `"${s}" is a words key`);
    }
});

// The deciding review of #3445: OPERATOR_FILES listed routes/owner-unlock.ts and routes/owner-words-check.ts whole, but each
// also serves an /api/node/owner/… route the owner's phone signs, so the rule could not see 7 of a member's refusals.
// Invariant: a file listed as the operator's registers no route outside the operator's paths. Each row: a source line, and
// the routes a member's app could call in it.
const ROUTE_CASES = [
    ["router.post('/api/local/admin/thing', async (ctx) => {});", []],
    ["router.get('/api/admin/thing', (ctx) => {});", []],
    ["router.get(`/api/local/${part}`, handler);", []],
    ["router.post('/api/groups/:id/join', async (ctx) => {});", ['/api/groups/:id/join']],
    ["router.post(OWNER_LOCK_OPEN_CHECK_PATH, async (ctx) => {});", ['OWNER_LOCK_OPEN_CHECK_PATH']],
    ["router.get(PATHS.WORDS_CHECK, requireOwner, async (ctx) => {});", ['PATHS.WORDS_CHECK']],
    ["router.get(`${LINK_PATH}/:token`, handler);", ['`${LINK_PATH}/:token`']],
    ["ctx.get('X-Language');", []], // a header, no route
    ["db.prepare('SELECT 1 FROM t WHERE a = ?').get(actor, pubkey);", []], // a statement, no router
    ["const v = cache.get(key, fallback);", []], // a lower-case first argument is no path
];

test("a file OPERATOR_FILES lists registers no route a member's app calls (the deciding review of #3445)", () => {
    for (const [line, expected] of ROUTE_CASES) {
        assert.deepEqual(memberRoutesIn('apps/server/src/routes/fixture.ts', `export function f(router, ctx, db, cache, handler, requireOwner, part, key, fallback, actor, pubkey) {\n${line}\n}\n`), expected, line);
    }
    const files = PACKAGES.filter((p) => p.refusals).flatMap((p) => sourceFiles(ROOT, p.dirs));
    // The MCP server's own routes (MCP, its OAuth pages, its photo links) are an assistant's, not a member app's: its entry says so.
    const listed = files.filter((f) => OPERATOR_FILES.some((o) => o.file.test(f)) && !f.startsWith('apps/server/src/agent/'));
    assert.ok(listed.length > 10, `the listed files are read (${listed.length})`);
    for (const f of listed) assert.deepEqual(memberRoutesIn(f, fs.readFileSync(path.join(ROOT, f), 'utf8')), [], `${f} serves only the operator's paths`);
    // The two the review found serve a member route, and the rule reads them.
    for (const f of ['apps/server/src/routes/owner-unlock.ts', 'apps/server/src/routes/owner-words-check.ts']) {
        assert.ok(memberRoutesIn(f, fs.readFileSync(path.join(ROOT, f), 'utf8')).length > 0, `${f} serves an /api/node/owner/ route`);
        assert.ok(!OPERATOR_FILES.some((o) => o.file.test(f)), `${f} is not listed as the operator's`);
    }
});
