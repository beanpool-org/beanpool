/**
 * Tests only: finds a screen that could show a member's private key (slice AS1 of the account safety design: Settings'
 * "Raw Private Key" row went, because no BeanPool screen takes that key back and one click read it out to a scammer).
 * Both apps' sources go through it: private-key-never-shown.test.ts here, and the phone's test of the same name.
 *
 * It does not look for the ways to draw a key: there are too many (a renamed variable, state, a row in a list, an alert,
 * the clipboard). It refuses every use of the key in a screen (a .tsx file) except these, which can't show it:
 *   - asking about it: `if (!identity?.privateKey)`, `a.privateKey && <Row/>`, `===`, `.length`, a hook's dependency list;
 *   - keeping it under a private key's name: `{ privateKey: id.privateKey }`, `privateKey={…}`, `const { privateKey } = id`.
 *     Whatever reads that name is checked in its turn;
 *   - handing it to a function the app's own list names, each with what comes back (a signature, a sealed copy).
 * A .ts file holds the key for many good reasons, so there it refuses only handing it straight to something a person sees:
 * an alert, the share sheet, the clipboard, t(), the console.
 *
 * A whole account handed to one of those, or turned into text, is refused too, however it is wrapped: `{ identity }`,
 * `[identity]`, `{ me: { ...identity } }`, `identity[k]`.
 *
 * What it cannot see: a .ts helper that gives the key back under another name, a whole account turned into text under a
 * name other than identity or account, and a listed function that starts returning the key. The lists are short so that
 * a review reads them.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** What a private key is called in either app: privateKey, privateKeyHex, privKey, myEdPrivHex, seedHex, secretKey… */
const KEY = /(?:priv(?:ate)?_?(?:key|hex|seed|bytes)|secret_?(?:key|seed)|seed_?(?:hex|bytes))(?:_?(?:hex|bytes|pkcs8|b64|base64|text|str|string))?$/i;
/** …but a name that asks or sets isn't the key: showPrivateKey, hasPrivateKey, setPrivateKey. */
const ASKS = /^(?:show|hide|has|is|can|no|with|toggle|set|on|need)(?=[A-Z])/;
export const isKeyName = (name: string) => KEY.test(name) && !ASKS.test(name);

/** Calls whose argument a person sees, or that turn a whole object into text. */
const SEEN = /^(?:(?:window|globalThis)\.)?(?:t|tn|alert|confirm|prompt|shareAsync|(?:Alert|Share|Sharing|Clipboard|console)\.\w+|navigator\.(?:share|clipboard\.\w+)|document\.write\w*)$/;
const TO_TEXT = /^(?:String|JSON\.stringify|Object\.(?:values|entries))$/;
const COMPARES = new Set([
    ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword, ts.SyntaxKind.InstanceOfKeyword,
]);

const plain = (n: ts.Node) => n.getText().replace(/\?\./g, '.').replace(/!(?=\.|$)/g, '').replace(/\s+/g, ' ');
const nameOf = (n: ts.Node | undefined): string => {
    if (!n) return '';
    if (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) return n.text;
    return ts.isPropertyAccessExpression(n) ? n.name.text : '';
};
const isWrapper = (n: ts.Node) => ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)
    || ts.isSatisfiesExpression(n) || ts.isAwaitExpression(n) || ts.isSpreadElement(n);
const isFunction = (n: ts.Node) => ts.isArrowFunction(n) || ts.isFunctionExpression(n);

/** Is this name read as a value here (not a declaration, a type, or the name of a property)? */
function isRead(id: ts.Identifier): boolean {
    const p = id.parent;
    if (ts.isShorthandPropertyAssignment(p)) return true;
    if (ts.isPropertyAccessExpression(p)) return p.expression === id;
    if (ts.isJsxAttribute(p) || ts.isTypeNode(p) || ts.isTypeElement(p) || ts.isQualifiedName(p) || ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return false;
    const named = p as ts.Node & { name?: ts.Node; propertyName?: ts.Node };
    return named.name !== id && named.propertyName !== id;
}

/** An account's own name: identity, account, props.identity, myAccount. */
const ACCOUNT = /(?:identity|account)$/i;
/**
 * Whether this value is a whole account, or an object or array with one in it at any depth: identity, { identity }, [identity],
 * { me: identity }, { ...identity }, a ? identity : null, identity[k] (any field of it, the key among them). One field read by
 * its name (identity.publicKey) is not: a private key's own name is followed by itself.
 */
function holdsAccount(n: ts.Node): boolean {
    if (isWrapper(n)) return holdsAccount((n as ts.ParenthesizedExpression).expression);
    if (ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) return ACCOUNT.test(nameOf(n));
    if (ts.isElementAccessExpression(n)) return ACCOUNT.test(nameOf(n.argumentExpression)) || (!ts.isStringLiteralLike(n.argumentExpression) && holdsAccount(n.expression));
    if (ts.isConditionalExpression(n)) return holdsAccount(n.whenTrue) || holdsAccount(n.whenFalse);
    if (ts.isBinaryExpression(n)) return !COMPARES.has(n.operatorToken.kind) && (holdsAccount(n.left) || holdsAccount(n.right));
    if (ts.isArrayLiteralExpression(n)) return n.elements.some(holdsAccount);
    if (ts.isObjectLiteralExpression(n)) {
        return n.properties.some((p) => (ts.isShorthandPropertyAssignment(p) ? ACCOUNT.test(p.name.text)
            : ts.isPropertyAssignment(p) ? holdsAccount(p.initializer) : ts.isSpreadAssignment(p) && holdsAccount(p.expression)));
    }
    return false;
}

type Refusal = { how: string; seen: boolean };
const refuse = (how: string, seen = false): Refusal => ({ how, seen });

/**
 * Follows the key from where it is read to where it ends up: null when that can't show it, or how it could. `held`: what
 * travels on is an object that keeps the key under its own name, not the key's characters.
 */
function whereItGoes(read: ts.Node, takes: (callee: string) => boolean, held = false): Refusal | null {
    let n = read;
    for (;;) {
        const p = n.parent;
        if (isWrapper(p)) { n = p; continue; }
        if (ts.isPrefixUnaryExpression(p) || ts.isTypeOfExpression(p) || ts.isIfStatement(p) || ts.isExpressionStatement(p)) return null;
        if (ts.isConditionalExpression(p)) { if (p.condition === n) return null; n = p; continue; }
        if (ts.isTemplateSpan(p)) { n = p.parent; continue; }
        if (ts.isBinaryExpression(p)) {
            const op = p.operatorToken.kind;
            if (COMPARES.has(op) || (op === ts.SyntaxKind.AmpersandAmpersandToken && p.left === n)) return null;
            if (op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment) {
                return p.left === n || held || isKeyName(nameOf(p.left)) ? null : refuse(`kept as ${plain(p.left)}`);
            }
            n = p; continue;
        }
        if (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) {
            if (held || p.expression !== n || (ts.isPropertyAccessExpression(p) && p.name.text === 'length')) return null;
            n = p; continue;
        }
        if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
            if (p.expression === n) {
                if (p.arguments?.some(isFunction)) return refuse('handed to a callback');
                n = p; continue;
            }
            const callee = plain(p.expression);
            if (SEEN.test(callee)) return refuse(`handed to ${callee}()`, true);
            if (TO_TEXT.test(callee)) return refuse(`handed to ${callee}()`);
            if (held || takes(callee) || (/^set[A-Z]/.test(callee) && isKeyName(callee.slice(3)))) return null;
            return refuse(`handed to ${callee}()`);
        }
        if (ts.isShorthandPropertyAssignment(p) || ts.isSpreadAssignment(p)) { held = true; n = p.parent; continue; }
        if (ts.isPropertyAssignment(p)) {
            if (!held && !isKeyName(nameOf(p.name))) {
                const on = whereItGoes(p.parent, takes, true); // Share.share({ message: key })
                return on?.seen ? on : refuse(`kept as ${plain(p.name)}`);
            }
            held = true; n = p.parent; continue;
        }
        if (ts.isArrayLiteralExpression(p)) {
            const hook = p.parent;
            if (ts.isCallExpression(hook) && hook.arguments[0] !== p && /^(?:React\.)?use[A-Z]/.test(plain(hook.expression))) return null;
            if (held) { n = p; continue; }
            return refuse('put in a list');
        }
        if (ts.isVariableDeclaration(p)) return held || isKeyName(nameOf(p.name)) ? null : refuse(`kept as ${plain(p.name)}`);
        if (ts.isJsxExpression(p)) {
            if (!ts.isJsxAttribute(p.parent)) return refuse('drawn');
            return held || isKeyName(p.parent.name.getText()) ? null : refuse(`given to ${p.parent.name.getText()}=`);
        }
        if (held) return null;
        return refuse(ts.isReturnStatement(p) || ts.isArrowFunction(p) ? 'returned' : `used in a way this check can't follow (${ts.SyntaxKind[p.kind]})`);
    }
}

/** Every place in one source that could show a private key, as `<file>: <code> is <how>`. */
export function keyShownIn(file: string, source: string, takes: (callee: string) => boolean): string[] {
    const screen = file.endsWith('.tsx');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, screen ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found: string[] = [];
    const say = (code: ts.Node, r: Refusal | null) => { if (r && (screen || r.seen)) found.push(`${file}: ${plain(code)} is ${r.how}`); };
    const visit = (n: ts.Node) => {
        if (ts.isPropertyAccessExpression(n) && isKeyName(n.name.text)) say(n, whereItGoes(n, takes));
        else if (ts.isElementAccessExpression(n) && isKeyName(nameOf(n.argumentExpression))) say(n, whereItGoes(n, takes));
        else if (ts.isIdentifier(n) && isKeyName(n.text) && isRead(n)) say(n, whereItGoes(n, takes));
        // Reflect.get(identity, 'privateKey'), or identity[field] with the name kept in a variable
        else if (ts.isStringLiteralLike(n) && isKeyName(n.text) && !ts.isElementAccessExpression(n.parent) && !ts.isLiteralTypeNode(n.parent)) say(n, refuse('named as text'));
        // const { privateKey: shown } = identity
        else if (ts.isBindingElement(n) && isKeyName(nameOf(n.propertyName)) && !isKeyName(nameOf(n.name))) say(n, refuse(`kept as ${plain(n.name)}`));
        // JSON.stringify(identity), t('…', account), Object.values({ ...identity }): the key goes with the rest of the account.
        else if (ts.isCallExpression(n) && (SEEN.test(plain(n.expression)) || TO_TEXT.test(plain(n.expression)))) {
            // t()'s first argument is its sentence (t(WORDS.badAccount)).
            for (const arg of n.arguments.slice(/^tn?$/.test(plain(n.expression)) ? 1 : 0)) {
                if (holdsAccount(arg)) say(arg, refuse(`handed to ${plain(n.expression)}() whole`, SEEN.test(plain(n.expression))));
            }
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
}

const NOT_THE_APP = new Set(['node_modules', '__tests__', 'e2e', 'dist', 'build', 'android', 'ios', 'words', 'assets']);
function appSources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (e.name.startsWith('.') || NOT_THE_APP.has(e.name)) return [];
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return appSources(full);
        return /\.tsx?$/.test(e.name) && !/\.(?:test|d)\.tsx?$|\.test-support\.tsx?$/.test(e.name) ? [full] : [];
    });
}

/**
 * An app's whole source, read. `takes`: the functions its screens may hand the key to, each with what comes back.
 * `unused`: names in that list no screen hands the key to any more, so the list can't rot.
 */
export function keyShownInApp(root: string, takes: Record<string, string>): { screens: string[]; found: string[]; unused: string[] } {
    const files = appSources(root).map((f) => path.relative(root, f));
    const used = new Set<string>();
    const found = files.flatMap((f) => keyShownIn(f, fs.readFileSync(path.join(root, f), 'utf8'), (callee) => {
        if (!Object.hasOwn(takes, callee)) return false;
        if (f.endsWith('.tsx')) used.add(callee);
        return true;
    }));
    return { screens: files.filter((f) => f.endsWith('.tsx')), found, unused: Object.keys(takes).filter((name) => !used.has(name)) };
}
