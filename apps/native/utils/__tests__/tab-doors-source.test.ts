/**
 * No screen outside the main tabs, and no part drawn on one, pushes, navigates or replaces to a main tab: it goes back to the tabs
 * already there, by utils/open-tab.ts. A push puts a second set of tabs on top, and on an iPhone the whole app inside the pop-up
 * the screen was in (tabs-over-a-sheet.test.ts measures each call).
 *
 * Read from the source: every file under app/ outside `(tabs)`, and every file those import, however far. In each, every
 * `push`, `navigate`, `replace` and `dismissTo`, `<Redirect>` and `<Link>`, with where it goes: a path written there, or in a constant,
 * a choice of two, or a function of ours that names a route, looked up in the app's own route table, so `/pulse` is a tab as
 * `/(tabs)/pulse` is. Where a place can't be read the call is in NOT_READ below, with why it is no tab's.
 *
 * One bare way is allowed: `replace` where there is nothing to go back to (`if (router.canGoBack()) … else router.replace(…)`).
 * The screen is then the only one, and the tabs take its place.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { isMainTab } from '../root-stack';
import { createRealNavigator } from './real-navigator';
import { APP, ROOT } from './route-resolve';

const { stateFor } = createRealNavigator([]);
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

/** Whether a path opens in the main tabs, as the app's router reads it. */
function opensATab(href: string): boolean {
    let routes = stateFor(href)?.routes;
    while (routes?.length === 1 && routes[0].name !== '(tabs)' && routes[0].state) routes = routes[0].state.routes;
    return routes?.some((r: { name: string }) => r.name === '(tabs)') ?? false;
}

// ---- The files: every screen outside the tabs, and what they import. ----

const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : /\.tsx?$/.test(e.name) ? [full] : [];
});
const inTheTabs = (file: string) => file.startsWith(path.join(APP, '(tabs)') + path.sep);
const parsed = new Map<string, ts.SourceFile>();
const parse = (file: string, text = fs.readFileSync(file, 'utf8')) => {
    if (!parsed.has(file)) parsed.set(file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
    return parsed.get(file)!;
};
const ownFile = (from: string, spec: string) => (spec.startsWith('.')
    ? ['.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => path.resolve(path.dirname(from), spec) + end).find((f) => fs.existsSync(f)) : undefined);

function outsideTheTabs(): string[] {
    const found = new Set(walk(APP).filter((f) => !inTheTabs(f)));
    for (const file of found) {
        for (const { fileName } of ts.preProcessFile(fs.readFileSync(file, 'utf8'), true, true).importedFiles) {
            const next = ownFile(file, fileName);
            if (next && !inTheTabs(next)) found.add(next);
        }
    }
    return [...found].sort();
}

// ---- Where a call goes. ----

const bare = (n: ts.Expression): ts.Expression => {
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n) || ts.isAwaitExpression(n)) return bare(n.expression);
    return ts.isCallExpression(n) && n.expression.getText() === 'Object.freeze' ? bare(n.arguments[0]) : n;
};
const UNREAD = null;

/** What a name is in this file: what it was set to, the function it is, or (from an import) what it is there. */
function meaningOf(name: string, sf: ts.SourceFile): Array<ts.Expression | ts.FunctionLikeDeclaration> {
    const found: Array<ts.Expression | ts.FunctionLikeDeclaration> = [];
    const visit = (n: ts.Node) => {
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) found.push(n.initializer);
        if (ts.isFunctionDeclaration(n) && n.name?.text === name) found.push(n);
        if (ts.isImportSpecifier(n) && n.name.text === name) {
            const from = ownFile(sf.fileName, ((n.parent.parent.parent as ts.ImportDeclaration).moduleSpecifier as ts.StringLiteral).text);
            if (from) found.push(...meaningOf((n.propertyName ?? n.name).text, parse(from)));
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
}

/** Every path an expression can be; `null` among them where one can't be read. `undefined` and `null` in the code open nothing. */
function places(given: ts.Node, depth = 0): Array<string | null> {
    if (depth > 12) return [UNREAD];
    const next = (n: ts.Node) => places(n, depth + 1);
    const functionOf = (f: ts.FunctionLikeDeclaration): Array<string | null> => {
        if (!f.body) return [];
        if (!ts.isBlock(f.body)) return next(f.body);
        const out: Array<string | null> = [];
        const visit = (n: ts.Node) => {
            if (ts.isReturnStatement(n) && n.expression) out.push(...next(n.expression));
            if (!ts.isFunctionLike(n)) ts.forEachChild(n, visit);
        };
        ts.forEachChild(f.body, visit);
        return out;
    };
    if (ts.isFunctionLike(given)) return functionOf(given as ts.FunctionLikeDeclaration);
    const n = bare(given as ts.Expression);
    const sf = n.getSourceFile();
    if (ts.isStringLiteralLike(n)) return [n.text];
    if (ts.isTemplateExpression(n)) {
        // `/post/${id}`, or a route's own constant and what follows it, `${ROUTE}?node=…`.
        const starts = n.head.text ? [n.head.text + 'x'] : next(n.templateSpans[0].expression);
        const rest = n.templateSpans.map((s, i) => (i ? 'x' : '') + s.literal.text).join('');
        return starts.map((head) => (head?.startsWith('/') ? head + rest : UNREAD));
    }
    if (n.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(n) && n.text === 'undefined')) return [];
    if (ts.isConditionalExpression(n)) return [...next(n.whenTrue), ...next(n.whenFalse)];
    if (ts.isBinaryExpression(n)) {
        if (n.operatorToken.kind === ts.SyntaxKind.PlusToken) { const [head] = next(n.left); return [head?.startsWith('/') ? `${head}x` : UNREAD]; }
        return [...(n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? [] : next(n.left)), ...next(n.right)];
    }
    if (ts.isObjectLiteralExpression(n)) {
        const pathname = n.properties.find((p) => p.name?.getText(sf) === 'pathname');
        return pathname && ts.isPropertyAssignment(pathname) ? next(pathname.initializer) : [UNREAD];
    }
    const known = (found: Array<ts.Expression | ts.FunctionLikeDeclaration>) => (found.length ? found.flatMap(next) : [UNREAD]);
    if (ts.isIdentifier(n)) return known(meaningOf(n.text, sf));
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const made = meaningOf(n.expression.text, sf).map((m) => (ts.isFunctionLike(m) ? m : bare(m))).filter((m) => ts.isFunctionLike(m));
        return known(made as ts.FunctionLikeDeclaration[]);
    }
    // One of a table's: `ROUTES.start`, or any of them, `ROUTES[which]`.
    if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && ts.isIdentifier(n.expression)) {
        const tables = meaningOf(n.expression.text, sf).map((m) => (ts.isFunctionLike(m) ? m : bare(m))).filter(ts.isObjectLiteralExpression);
        const wanted = ts.isPropertyAccessExpression(n) ? n.name.text : null;
        return known(tables.flatMap((t) => t.properties).filter((p) => ts.isPropertyAssignment(p) && (!wanted || p.name.getText().replace(/['"]/g, '') === wanted)).map((p) => (p as ts.PropertyAssignment).initializer));
    }
    return [UNREAD];
}

// ---- The calls. ----

const MOVES = new Set(['push', 'navigate', 'replace', 'dismissTo']);
const ROUTER = /(router|navigation|navigator|navRef|navigationRef)(\.current)?\??$/i;
interface Door { file: string; line: number; call: string; to: string; opens: Array<string | null>; alone: boolean }

/** In the branch where there is nothing to go back to: the else of `if (router.canGoBack())`, its `?:`, `if (!…canGoBack())`, or after `if (…canGoBack()) return …`. */
function nothingToGoBackTo(call: ts.Node): boolean {
    const asks = (e: ts.Expression) => /^[\w.?]*canGoBack\(\)$/.test(e.getText());
    const leaves = (s: ts.Statement): boolean => ts.isReturnStatement(s) || (ts.isBlock(s) && s.statements.some(ts.isReturnStatement));
    for (let n = call; n.parent && !ts.isFunctionLike(n); n = n.parent) {
        const up = n.parent;
        if (ts.isIfStatement(up) && up.elseStatement === n && asks(up.expression)) return true;
        if (ts.isIfStatement(up) && up.thenStatement === n && ts.isPrefixUnaryExpression(up.expression) && asks(up.expression.operand)) return true;
        if (ts.isConditionalExpression(up) && up.whenFalse === n && asks(up.condition)) return true;
        if (ts.isBlock(up) && up.statements.slice(0, up.statements.indexOf(n as ts.Statement)).some((s) => ts.isIfStatement(s) && asks(s.expression) && leaves(s.thenStatement))) return true;
    }
    return false;
}

function doorsIn(sf: ts.SourceFile): Door[] {
    const out: Door[] = [];
    const add = (n: ts.Node, call: string, to: ts.Expression) => out.push({
        file: rel(sf.fileName), line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, call, to: to.getText(sf).replace(/\s+/g, ' '), opens: places(to), alone: call === 'replace' && nothingToGoBackTo(n),
    });
    const offTheRouter = new Set<string>();
    const visit = (n: ts.Node) => {
        if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer && /router/i.test(n.initializer.getText(sf))) {
            for (const e of n.name.elements) if (MOVES.has((e.propertyName ?? e.name).getText(sf))) offTheRouter.add(e.name.getText(sf));
        }
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && MOVES.has(n.expression.name.text) && n.arguments[0]) {
            const by = n.expression.expression.getText(sf);
            // A router by whatever name a file gives it; and anything else pushed or replaced that is a path into the app.
            if (ROUTER.test(by)) add(n, n.expression.name.text, n.arguments[0]);
            else if (ts.isStringLiteralLike(n.arguments[0]) && isMainTab(n.arguments[0].text)) add(n, n.expression.name.text, n.arguments[0]);
        }
        // Taken off the router first: `const { push } = useRouter()`.
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && offTheRouter.has(n.expression.text) && n.arguments[0]) add(n, n.expression.text, n.arguments[0]);
        // Handed on by name, to be called with who knows what: `onOpen={router.push}`.
        if (ts.isPropertyAccessExpression(n) && MOVES.has(n.name.text) && ROUTER.test(n.expression.getText(sf)) && !(ts.isCallExpression(n.parent) && n.parent.expression === n)) add(n, n.name.text, n);
        if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && /^(Redirect|Link)$/.test(n.tagName.getText(sf))) {
            const href = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'href') as ts.JsxAttribute | undefined;
            const to = href?.initializer && (ts.isJsxExpression(href.initializer) ? href.initializer.expression : href.initializer as unknown as ts.Expression);
            if (to) add(n, `<${n.tagName.getText(sf)}>`, to);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

const toATab = (d: Door) => d.opens.some((p) => p !== null && opensATab(p));
const said = (d: Door) => `${d.file}:${d.line} ${d.call} ${d.to}`;

const FILES = outsideTheTabs();
const DOORS = FILES.filter((f) => rel(f) !== 'utils/open-tab.ts').flatMap((f) => doorsIn(parse(f)));

/** Calls whose place is known only as the app runs, each read by hand: `file` + what the call is given, and why no tab is among them. */
const NOT_READ: Record<string, string> = {
    'app/new-listing.tsx href': 'components/GiftSheets.tsx chatWithGiver: a chat, its type says `/chat/…`; pushed to keep the form under it',
    'app/pair-device.tsx join.href as any': 'utils/pair-device-target.ts refusalJoin: the global community\'s door, its type says no other',
    'app/profile-setup.tsx params.redirect as any': 'the line before asks isMainTab, and starts the tabs where it is one',
    'components/forum/ForumVisitorPane.tsx to as never': 'utils/forum-public.ts openVisitorDoor: the global community\'s door, or the first look\'s',
};

describe('the ways to a main tab from outside the tabs', () => {
    it('the read finds the screens, their parts and their calls (the check is not passing on nothing)', () => {
        const files = FILES.map(rel);
        for (const f of ['app/public-profile.tsx', 'app/_layout.tsx', 'app/+native-intent.ts', 'components/MyDealsSheet.tsx', 'components/forum/ForumLinks.tsx', 'services/push-notifications.ts', 'utils/leave-screen.ts']) expect(files).toContain(f);
        expect(DOORS.length).toBeGreaterThan(150);
    });

    it('none pushes, navigates or replaces to one: each goes back to the tabs already there (openTab, openPlace or startTabs)', () => {
        expect(DOORS.filter((d) => toATab(d) && !d.alone).map(said)).toEqual([]);
    });

    it('a call whose place can\'t be read is one somebody has read', () => {
        const unread = DOORS.filter((d) => d.opens.includes(UNREAD) && !d.alone);
        expect(unread.filter((d) => !(`${d.file} ${d.to}` in NOT_READ)).map(said)).toEqual([]);
        // One that is gone, or that the read now follows, leaves the list.
        expect(Object.keys(NOT_READ).filter((k) => !unread.some((d) => `${d.file} ${d.to}` === k))).toEqual([]);
    });
});

describe('the read itself', () => {
    let n = 0;
    const doors = (code: string) => doorsIn(parse(path.join(APP, `sample-${n++}.tsx`), code)).filter((d) => toATab(d) && !d.alone);
    it.each([
        "router.push('/(tabs)/settings')",
        "router.navigate({ pathname: '/(tabs)/settings', params: { section: 'profile' } })",
        "router.replace('/(tabs)')",
        "router.dismissTo('/(tabs)/market')",
        "router.push('/pulse')",
        "router.push(`/(tabs)/settings?section=${section}` as any)",
        "router.push(kind === 'event' ? '/post/x' : '/(tabs)/people')",
        "const LIST = '/(tabs)/chats' as const; router.push(LIST)",
        "const EXITS = Object.freeze({ home: '/(tabs)', list: '/learn' }); router.push(EXITS[from])",
        "const where = (k: string) => { if (k) return '/learn'; return { pathname: '/(tabs)/ledger' }; }; router.push(where(k))",
        "import { CLOSED_ACCOUNT_DELETE } from '../utils/mismatch-plan'; router.push(CLOSED_ACCOUNT_DELETE)",
        "import { MEMBER_FORUM_LIST as LIST } from '../utils/forum-link'; useRouter(); navigation.navigate(LIST)",
        "const { push } = useRouter(); push('/(tabs)')",
        "const { push: go } = useRouter(); go('/(tabs)/map')",
        "const Off = () => <Redirect href=\"/(tabs)\" />",
        "const Off = () => <Link href={{ pathname: '/market' }}>Market</Link>",
        // A push over the only screen still leaves it under the tabs, and a replace is no way out where there is one to go back to.
        "if (router.canGoBack()) router.back(); else router.push('/(tabs)')",
        "if (router.canGoBack()) router.replace('/(tabs)')",
        "router.replace('/(tabs)'); if (router.canGoBack()) router.back()",
    ])('catches %s', (code) => { expect(doors(code)).toHaveLength(1); });

    it.each([
        "openTab('/(tabs)/settings')",
        "router.push(`/post/${id}`)",
        "router.replace('/')",
        "if (router.canGoBack()) router.back(); else router.replace('/(tabs)')",
        "if (!router.canGoBack()) { router.replace('/(tabs)/chats'); return; }",
        "const back = () => { if (router.canGoBack()) { router.back(); return; } router.replace('/(tabs)'); }",
        "'a.b'.replace('.', '')",
    ])('lets through %s', (code) => { expect(doors(code)).toEqual([]); });

    it('a router\'s function handed on by name is a call whose place can\'t be read', () => {
        const [door] = doorsIn(parse(path.join(APP, 'sample-by-name.tsx'), 'const Row = () => <Links onOpen={router.push} />'));
        expect(door).toMatchObject({ call: 'push', to: 'router.push', opens: [UNREAD] });
    });

    it('isMainTab, which openPlace and the links ask, says what the route table says, for every screen in the app', () => {
        const screens = walk(APP).map(rel).filter((f) => !/(_layout|\+[\w-]+|Context)\.tsx?$/.test(f)).map((f) => f.slice('app'.length).replace(/\.tsx?$/, '').replace(/\/index$/, '') || '/');
        expect(screens.length).toBeGreaterThan(50);
        const paths = screens.flatMap((p) => (p.startsWith('/(tabs)/') ? [p, p.slice('/(tabs)'.length)] : [p])).map((p) => p.replace(/\[[^\]]+\]/g, 'x'));
        expect(paths.filter((p) => isMainTab(p) !== opensATab(p))).toEqual([]);
        expect(paths.filter((p) => isMainTab(`${p}?a=1`) !== isMainTab(p) || isMainTab({ pathname: p }) !== isMainTab(p))).toEqual([]);
    });
});
