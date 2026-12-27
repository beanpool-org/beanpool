/**
 * No screen of the web app shows a member's private key (slice AS1: Settings' "Raw Private Key" row is gone). The rules,
 * and what they can't see, are in private-key-screens.test-support.ts. The phone's twin is
 * apps/native/utils/__tests__/private-key-never-shown.test.ts.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { keyShownIn, keyShownInApp } from './private-key-screens.test-support';

/**
 * The functions a web screen may hand the private key to → what comes back. None gives the key back. Before you add one,
 * read it: a function whose answer holds the key (or the key in another form) must not be here.
 */
const TAKES_THE_KEY: Record<string, string> = {
    signedFetchWithKey: "the community's answer to a request signed with it (lib/api.ts)",
    senderForKey: 'a function that sends the area, signed with it (lib/member-area.ts)',
    signReEnrollAsk: 'a signature and the host it is for (lib/api.ts)',
    buildOfflineInviteCode: 'an invite code signed with it (lib/api.ts)',
    sealPairingPayloadToPhone: "the account sealed to the phone's key (core pairing-crypto.ts); the key here is the pairing's own, used once",
    decryptPairingPayload: "the account a phone sent, its key under its own name, so checked in its turn (core pairing-crypto.ts); the key here is the pairing's own",
};

describe('no web screen shows a private key', () => {
    const web = keyShownInApp(path.join(import.meta.dirname, '..'), TAKES_THE_KEY);

    it('reads every screen', () => {
        expect(web.screens).toEqual(expect.arrayContaining(['App.tsx', 'pages/SettingsPage.tsx', 'pages/WelcomePage.tsx', 'components/BringToPhone.tsx']));
        expect(web.screens.length).toBeGreaterThan(200);
    });

    it('a screen only asks whether the key is there, keeps it under its own name, or hands it to a function named above', () => {
        expect(web.found).toEqual([]);
    });

    it('every function named above is still handed the key by a screen', () => {
        expect(web.unused).toEqual([]);
    });
});

/** One line of a screen, with the check's answer. `sign` is the only function the screen may hand the key to. */
const check = (code: string, file = 'Screen.tsx') => keyShownIn(file, code, (callee) => callee === 'sign').map((f) => f.replace(/^.* is /, ''));

describe('the check itself', () => {
    it.each([
        // The row as it was.
        ['drawn', '<div>{identity.privateKey}</div>'],
        ['drawn', '<div>{shown && <b>{identity?.privateKey}</b>}</div>'],
        ['drawn', '<div>{shown && identity!.privateKey}</div>'],
        ['drawn', "<div>{identity.privateKey || '…'}</div>"],
        ['drawn', "<div>{shown ? identity.privateKey : ''}</div>"],
        ['drawn', "<div>{identity['privateKey']}</div>"],
        ['drawn', '<>{privateKeyHex}</>'],
        // Part of it, or in another form.
        ['drawn', '<div>{identity.privateKey.slice(0, 8)}…</div>'],
        ['drawn', '<div>{identity.privateKey[0]}</div>'],
        ['drawn', '<div>{`Key: ${identity.privateKey}`}</div>'],
        ['drawn', "<div>{'Key: ' + identity.privateKey}</div>"],
        ['drawn', '<div>{getPrivateKey()}</div>'],
        ['handed to a callback', "<div>{identity.privateKey.split('').map((c) => <i>{c}</i>)}</div>"],
        ['handed to a callback', 'readPrivateKey().then((k) => setShown(k));'],
        ['handed to bytesToHex()', '<div>{bytesToHex(identity.privateKey)}</div>'],
        ['handed to String()', '<div>{String(identity.privateKey)}</div>'],
        // Through something else first.
        ['given to value=', '<input readOnly value={identity.privateKey} />'],
        ['given to text=', '<KeyRow text={identity.privateKey} />'],
        ['kept as shown', 'const shown = identity.privateKey;'],
        ['kept as shown', 'const { privateKey: shown } = identity;'],
        ['kept as shown.current', 'shown.current = identity.privateKey;'],
        ['kept as value', "const rows = [{ label: 'Key', value: identity.privateKey }];"],
        ['put in a list', "const rows = ['Key', identity.privateKey];"],
        ['handed to setShown()', 'setShown(identity.privateKey);'],
        ['handed to useState()', 'const [shown] = useState(identity.privateKey);'],
        ['kept as k', 'function Row({ privateKey: k }: Props) { return <b>{k}</b>; }'],
        ['kept as __html', '<div dangerouslySetInnerHTML={{ __html: identity.privateKey }} />'],
        ['kept as el.textContent', 'el.textContent = identity.privateKey;'],
        ['named as text', "<div>{Reflect.get(identity, 'privateKey')}</div>"],
        ['named as text', "const field = 'privateKey';"],
        ['returned', 'const read = () => identity.privateKey;'],
        ['returned', 'function read() { return identity.privateKey; }'],
        // Words, dialogs, the clipboard, the share sheet, the console.
        ['handed to t()', "<div>{t('Key: {privateKey}', { privateKey: identity.privateKey })}</div>"],
        ['handed to t()', "<div>{t('Key: {k}', { k: identity.privateKey })}</div>"],
        ['handed to t() whole', "<div>{t('Key: {privateKey}', identity)}</div>"],
        ['handed to Alert.alert()', "Alert.alert('Key', identity.privateKey);"],
        ['handed to window.alert()', 'window.alert(identity.privateKey);'],
        ['handed to navigator.clipboard.writeText()', 'navigator.clipboard?.writeText(identity.privateKey);'],
        ['handed to Clipboard.setStringAsync()', 'Clipboard.setStringAsync(identity.privateKey);'],
        ['handed to Share.share()', 'Share.share({ message: identity.privateKey });'],
        ['handed to console.log()', "console.log('key', identity.privateKey);"],
        // The whole account as text.
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify(identity, null, 2)}</pre>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify({ ...identity })}</pre>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify(account)}</pre>'],
        ['handed to JSON.stringify()', '<pre>{JSON.stringify({ privateKey: identity.privateKey })}</pre>'],
        // …wrapped in another object or array (review of #3491).
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify({ identity })}</pre>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify([identity])}</pre>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify([...accounts, { me: { ...props.identity! } }])}</pre>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify({ me: shown ? identity : null })}</pre>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify(shown && { identity })}</pre>'],
        ['handed to String() whole', '<b>{String(identity[k])}</b>'],
        ['handed to JSON.stringify() whole', '<pre>{JSON.stringify({ value: props.identity[field] })}</pre>'],
        ['handed to Object.values() whole', '<div>{Object.values({ identity }).length}</div>'],
        ['handed to t() whole', "<div>{t('Key: {k}', { k: identity[k] })}</div>"],
        ['handed to console.log() whole', "console.log('me', { identity });"],
        ['handed to Object.entries() whole', '<div>{Object.entries(props.identity).length}</div>'],
    ])('refuses: %s: %s', (how, code) => {
        const said = check(code);
        expect(said.length).toBeGreaterThan(0);
        expect(new Set(said)).toEqual(new Set([how]));
    });

    it.each([
        'if (!identity?.privateKey) return;',
        '<div>{identity.privateKey && <Row />}</div>',
        "<div>{identity.privateKey ? t('Yes') : t('No')}</div>",
        'const same = a.privateKey === b.privateKey;',
        'const n = identity.privateKey.length;',
        'useEffect(() => {}, [identity?.publicKey, identity?.privateKey]);',
        'const { publicKey, privateKey } = identity;',
        'const me = { publicKey: identity.publicKey, privateKey: identity.privateKey };',
        'join({ publicKey, privateKey });',
        'session.current = { sessionId: s.id, privateKeyHex: s.privateKeyHex };',
        '<Photo myPrivHex={ctx.myEdPrivHex} />',
        '<Card identity={identity} />',
        "const code = await sign(identity.publicKey, identity.privateKey);",
        '<Join send={sign(identity.privateKey)} />',
        'const [showPrivateKey, setShowPrivateKey] = useState(false);',
        "<div>{showPrivateKey ? t('Hide') : t('Show')}</div>",
        'function Card({ identity }: { identity: { publicKey: string; privateKey: string } }) { return <b>{identity.publicKey}</b>; }',
        '<div>{identity.publicKey}</div>',
        "type Public = Omit<Identity, 'privateKey'>;",
        "<h4>{t('Recover Identity')}</h4>",
        '<h4>{t(WORDS.badAccount)}</h4>',
        "<div>{mnemonic.join(' ')}</div>",
        '<pre>{JSON.stringify({ name: identity.callsign, key: identity.publicKey })}</pre>',
        "<div>{t('Hi {name}', { name: identity['callsign'] })}</div>",
        '<b>{String(identity === account)}</b>',
    ])('allows: %s', (code) => {
        expect(check(code)).toEqual([]);
    });

    it('a .ts file may hold, return and store the key, but not hand it to something a person sees', () => {
        for (const code of ['const seed = identity.privateKey;', 'const read = () => identity.privateKey;', 'save(JSON.stringify(identity));', 'other(identity.privateKey);']) {
            expect(check(code, 'lib.ts')).toEqual([]);
        }
        expect(check('navigator.clipboard.writeText(identity.privateKey);', 'lib.ts')).toEqual(['handed to navigator.clipboard.writeText()']);
        expect(check("Alert.alert('Key', identity.privateKey);", 'lib.ts')).toEqual(['handed to Alert.alert()']);
        expect(check('Share.share({ message: identity.privateKey });', 'lib.ts')).toEqual(['handed to Share.share()']);
        expect(check("alert(t('Key: {privateKey}', identity));", 'lib.ts')).toEqual(['handed to t() whole']);
        expect(check('Share.share({ message: identity[k] });', 'lib.ts')).toEqual(['handed to Share.share() whole']);
        expect(check('navigator.clipboard.writeText([identity]);', 'lib.ts')).toEqual(['handed to navigator.clipboard.writeText() whole']);
    });
});
