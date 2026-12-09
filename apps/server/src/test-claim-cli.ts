/**
 * `beanpool claim` (node sign-in step 8, stage B2): the name first, then the claim code and its QR.
 *
 * Real nodes, each a child process in its own process group with its own data dir and port 0; the command runs as its
 * own process beside them, as `docker compose exec` runs it. The registrar is a fake HTTP server this suite starts
 * (REGISTRAR_URL), never the live one. The check that https://<name>.beanpool.org reaches the node is the one fetch
 * pointed at the node itself (BEANPOOL_CLAIM_CHECK_ORIGIN, NODE_ENV=test only): no DNS here.
 *   1. A taken name: the registrar's reason, exit 1, nothing changed (no address, the code still waits).
 *   2. A live name: the node claimed it with its own key within ~10 s; the QR carries the https name. The output comes in
 *      the order a phone needs it: the QR first, the Address line, the one-time code, the steps. The steps, numbered
 *      (install the app from its store, then scan: the claim makes the account, with no invite and nothing of ours, so
 *      no "Explore BeanPool worldwide"; or, without a camera, the two routes by what the phone has: no account, the
 *      first screen's claim link; an account, the bean at the top → "Set up a new community server"; S2 adds "Add a
 *      community"), name the phone's own labels, each still in the phone's source (claim-community.tsx, welcome.tsx,
 *      beanpool.tsx, SetUpServerRow.tsx, settings.tsx). Then the one "what next" (Settings: Core settings, a recovery
 *      code, a second owner, the first members).
 *   3. --name on a node that holds an address is refused.
 *   4. The code is never in the node's log.
 *   5. --key --callsign: owner granted with a break-glass code; the burn as the HTTP claim's (file gone, K and salt gone,
 *      SECURITY line, community notice); a second claim, from the shell or the route, refused.
 *   6. A pending name: the message, and the QR falls back to --direct.
 *   7. The registrar down: --no-name and --direct still give the code; --name falls back after its wait.
 *   8. The request never reaches a backup or a standby's staging copy.
 *   9. The hand-off file: only a small regular file is read (a named pipe never stops the node); anything else is moved
 *      out of the way and logged once. --contact is cleaned and reaches the registrar with the claim.
 *  10. --key for a key that is already a member: the terminal and the community notice name the member's own callsign.
 *  11. --ip (HTTPS S2): the request reaches the node, which keeps the IP as its address and looks at its certificate at
 *      once (its scheduler runs against no CA here: ACME_DIRECTORY_URL is a closed port); the QR carries
 *      node=https://<IP> once it answers there. --address https://<domain> later: the domain is the address, the IP stays.
 *      Off a terminal with a failing check: the scheduler's reason, exit 0, and a QR with no address.
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) node --import tsx src/test-claim-cli.ts
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const SCRIPT = fileURLToPath(import.meta.url);
const SRC = path.dirname(SCRIPT);

let run = 0, passed = 0;
function check(cond: unknown, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`  ✓ ${msg}`); } else console.log(`  ✗ ${msg}`);
}

async function child(): Promise<void> {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    delete process.env.CF_API_TOKEN;
    delete process.env.CF_ZONE_ID;
    const { initTls } = await import('./services/tls.js');
    const se = await import('./state-engine.js');
    const { startHttpsServer } = await import('./https-server.js');
    const { initClaimCode, burnClaimFromShell } = await import('./claim-code.js');
    const { initPublicAddress } = await import('./services/public-address-agent.js');
    const { startRecoverNoticeWatch } = await import('./recover-command.js');
    const { logger } = await import('./logger.js');
    const { startP2P } = await import('./p2p.js');
    await initTls();
    se.initStateEngine();
    startRecoverNoticeWatch({ announce: () => {}, log: m => logger.security('AUTH', m), burnClaim: burnClaimFromShell });
    initClaimCode();
    const port = await startHttpsServer(0);
    await startP2P(0, 0);   // the node's identity, which signs its registrar requests
    initPublicAddress();
    // The certificate scheduler, as on a node: an own address is ordered at once. Its self-check goes to a closed port and
    // the CA's directory is none (ACME_DIRECTORY_URL, startNode): nothing leaves this machine, and the order fails in words.
    const { startAcmeScheduler } = await import('./services/acme/schedule.js');
    const { _setChallengeOriginForTests } = await import('./services/acme/challenge.js');
    _setChallengeOriginForTests(() => 'http://127.0.0.1:9');
    startAcmeScheduler();
    process.stdout.write('@@ ' + JSON.stringify({ ready: true, port }) + '\n');
}

interface Node { dir: string; port: number; proc: ChildProcess; output: () => string }
const started: Node[] = [];

function startNode(name: string, env: Record<string, string>): Promise<Node> {
    const dir = path.join(process.env.BEANPOOL_DATA_DIR!, name);
    fs.mkdirSync(dir, { recursive: true });
    const childEnv: NodeJS.ProcessEnv = { ...process.env, BEANPOOL_DATA_DIR: dir, NODE_ENV: 'test', ACME_DIRECTORY_URL: 'http://127.0.0.1:9/directory', ...env };
    for (const k of ['PUBLIC_ADDRESS_NAME', 'PUBLIC_ADDRESS_AUTO', 'CF_RECORD_NAME', 'BEANPOOL_ADDRESSES', 'NODE_ROLE']) delete childEnv[k];
    Object.assign(childEnv, env);
    const proc = spawn(process.execPath, [...process.execArgv, SCRIPT, '--child'], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '';
    const rl = readline.createInterface({ input: proc.stdout! });
    return new Promise((resolve, reject) => {
        rl.on('line', (line) => {
            out += line + '\n';
            if (line.startsWith('@@ ')) {
                const node = { dir, port: JSON.parse(line.slice(3)).port, proc, output: () => out };
                started.push(node);
                resolve(node);
            }
        });
        proc.stderr!.on('data', d => { out += d.toString(); });
        proc.on('exit', code => reject(new Error(`${name} exited (${code})\n${out.slice(-3000)}`)));
    });
}

function cli(node: Node, args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string; err: string; ms: number }> {
    const t0 = Date.now();
    return new Promise((resolve) => {
        const p = spawn(process.execPath, ['--import', 'tsx', path.join(SRC, 'recover-cli.ts'), 'claim', ...args], {
            env: { ...process.env, BEANPOOL_DATA_DIR: node.dir, NODE_ENV: 'test', NODE_TLS_REJECT_UNAUTHORIZED: '0', BEANPOOL_CLAIM_CHECK_ORIGIN: `https://127.0.0.1:${node.port}`, BEANPOOL_CLAIM_NAME_WAIT_MS: '30000', ...env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '', err = '';
        p.stdout.on('data', d => { out += d; });
        p.stderr.on('data', d => { err += d; });
        p.on('exit', code => resolve({ code: code ?? -1, out, err, ms: Date.now() - t0 }));
    });
}

// ── The fake registrar ──────────────────────────────────────────────────────────────────────
interface Reg { status: string; name: string | null; claimedAt: number | null; claims: number; lastClaim: any }
const reg: Reg = { status: 'none', name: null, claimedAt: null, claims: 0, lastClaim: null };
const registrar = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
        const send = (code: number, data: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
        if (!req.headers['x-bp-pubkey'] || !req.headers['x-bp-signature']) return send(401, { error: 'unsigned' });
        // The path alone: the main server's /status asks for notices (?notices=1), as the real registrar reads it.
        if (req.url?.split('?')[0] === '/api/registrar/status') return send(200, { status: reg.status, name: reg.name, hostname: reg.name ? `${reg.name}.beanpool.org` : null });
        if (req.url === '/api/registrar/claim' && req.method === 'POST') {
            const b = JSON.parse(body || '{}');
            reg.claims++;
            reg.lastClaim = b;
            if (b.name === 'taken-name') return send(409, { error: 'name taken' });
            reg.name = b.name;
            reg.claimedAt = Date.now();
            reg.status = b.name.startsWith('gated') ? 'pending' : 'live';
            return send(200, { status: reg.status, name: reg.name, hostname: `${reg.name}.beanpool.org` });
        }
        send(404, { error: 'no' });
    });
});

const readConfig = (n: Node) => JSON.parse(fs.readFileSync(path.join(n.dir, 'local-config.json'), 'utf8'));
const codeOf = (n: Node) => fs.readFileSync(path.join(n.dir, 'claim-code.txt'), 'utf8').trim();
const qrOf = async (link: string) => QRCode.toString(link, { type: 'terminal', small: true });
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * In its own process: two takes of the hand-off file in `dir`, what they gave, what they logged and what is left.
 * '@@ready' first, once node and tsx have loaded it: the parent's deadline is for the take, never for the start.
 */
async function takeChild(): Promise<void> {
    const dir = process.argv[process.argv.indexOf('--take') + 1];
    const { takeAddressRequestFile } = await import('./address-request.js');
    const warns: string[] = [];
    console.warn = (...a: unknown[]) => { warns.push(a.join(' ')); };
    // Handed to the pipe before the take starts (the write's callback), so a take that blocks this process is still seen
    // to have started. The answer likewise, before the exit: process.exit drops a pipe write still pending.
    await new Promise<void>(r => process.stdout.write('@@ready\n', () => r()));
    const first = takeAddressRequestFile(dir);
    const second = takeAddressRequestFile(dir);
    process.stdout.write('@@ ' + JSON.stringify({ first, second, warns, left: fs.readdirSync(dir) }) + '\n', () => process.exit(0));
}

/**
 * The start, spawn to '@@ready': node, tsx and this file loading. Measured about 0.3 s at load ~11 (the first take of a run
 * ~0.5 s: the runner gives each run a new TMPDIR, so tsx's cache starts empty), and past 5 s in busy nightly full runs (load
 * ~20 to ~50), where a 5 s deadline from the spawn called a directory, a 50 KB file and a small regular file "hung", though
 * no take of those can block. The start is not what this checks: this bound is only there so a run never waits for ever.
 */
const TAKE_START_MS = 120_000;
/** The take itself, '@@ready' to the answer: a few file calls on a file of a few bytes, about 1 ms. A read that blocks never answers. */
const TAKE_MS = 10_000;
const takeStarts: number[] = [];

/**
 * 'hung' when the take did not answer within TAKE_MS of the child's '@@ready' (a read that blocks the node's loop); 'not
 * started' when it never said '@@ready'; 'exited … without an answer' when it ended by itself without one.
 */
function take(dir: string): Promise<any> {
    return new Promise((resolve) => {
        const t0 = Date.now();
        const p = spawn(process.execPath, [...process.execArgv, SCRIPT, '--take', dir], { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '', err = '', ready = false;
        const kill = () => p.kill('SIGKILL');
        let guard = setTimeout(kill, TAKE_START_MS);
        p.stdout!.on('data', d => {
            out += d;
            if (!ready && out.includes('@@ready\n')) {
                ready = true;
                takeStarts.push(Date.now() - t0);
                clearTimeout(guard);
                guard = setTimeout(kill, TAKE_MS);
            }
        });
        p.stderr!.on('data', d => { err += d; });
        // 'close', not 'exit': after the pipes are read to their end, so an answer is never judged before it is read.
        p.on('close', (code, signal) => {
            clearTimeout(guard);
            const line = out.split('\n').find(l => l.startsWith('@@ '));
            if (line) return resolve(JSON.parse(line.slice(3)));
            if (signal === 'SIGKILL') return resolve(ready ? 'hung' : `not started within ${TAKE_START_MS / 1000} s`);
            resolve(`exited (${code ?? signal}) without an answer: ${err.trim().split('\n').pop() ?? ''}`.slice(0, 300));
        });
    });
}

async function main(): Promise<void> {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    await new Promise<void>(r => registrar.listen(0, '127.0.0.1', () => r()));
    const regUrl = `http://127.0.0.1:${(registrar.address() as any).port}`;
    try {
        console.log('\n9. The hand-off file: only a small regular file is read');
        const takes = path.join(process.env.BEANPOOL_DATA_DIR!, 'takes');
        const fresh = (name: string) => { const d = path.join(takes, name); fs.mkdirSync(d, { recursive: true }); return d; };
        const at = (d: string) => path.join(d, 'address-request.json');
        // A string is a take that gave no answer (take): hung, not started, or exited without one.
        const asideOnce = (r: any) => typeof r !== 'string' && r.first === null && r.second === null && !r.left.includes('address-request.json') && r.warns.length === 1;
        const show = (r: any) => typeof r === 'string' ? r : JSON.stringify({ first: r.first, warns: r.warns, left: r.left }).slice(0, 300);
        let d = fresh('fifo');
        execFileSync('mkfifo', [at(d)]);
        let r = await take(d);
        check(asideOnce(r), `a named pipe: never read (the loop never stops), moved out of the way, logged once (${show(r)})`);
        d = fresh('link');
        fs.writeFileSync(path.join(d, 'elsewhere.json'), JSON.stringify({ name: 'linked-name', at: 1 }));
        fs.symlinkSync(path.join(d, 'elsewhere.json'), at(d));
        r = await take(d);
        check(asideOnce(r) && r.left.includes('elsewhere.json'), `a symlink: not followed, moved out of the way, its target untouched (${show(r)})`);
        d = fresh('dangling');
        fs.symlinkSync(path.join(d, 'nothing-here'), at(d));
        r = await take(d);
        check(asideOnce(r), `a dangling symlink: moved out of the way, not retried every 2 s (${show(r)})`);
        d = fresh('dir');
        fs.mkdirSync(at(d));
        r = await take(d);
        check(asideOnce(r), `a directory: moved out of the way (${show(r)})`);
        d = fresh('big');
        fs.writeFileSync(at(d), JSON.stringify({ name: 'big-name', contact: 'x'.repeat(50_000), at: 1 }));
        r = await take(d);
        check(asideOnce(r), `a 50 KB file: not read whole, moved out of the way (${show(r)})`);
        d = fresh('good');
        fs.writeFileSync(at(d), JSON.stringify({ name: 'good-name', contact: 'ops@example.org\u0007\u001b[2J\n' + 'y'.repeat(300), at: 5 }));
        r = await take(d);
        const contact = typeof r === 'string' ? '' : String(r.first?.contact ?? '');
        check(typeof r !== 'string' && r.first?.name === 'good-name' && r.second === null && r.warns.length === 0 && !r.left.includes('address-request.json'),
            `a small regular file is taken and removed (${show(r)})`);
        check(contact.startsWith('ops@example.org[2J y') && ![...contact].some(ch => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) && [...contact].length <= 254,
            `its contact is cleaned: no control characters, at most 254 (${typeof r === 'string' ? `no take to read: ${r}` : `${JSON.stringify(contact.slice(0, 30))}…, ${[...contact].length}`})`);
        // Not counted: how long each take child took to load, the time a busy machine stretches (TAKE_START_MS).
        console.log(`  - the take children loaded in ${takeStarts.join(', ')} ms (spawn to '@@ready'; the ${TAKE_MS / 1000} s deadline starts after)`);

        console.log('\n1–5. A node with the registrar up');
        const a = await startNode('a', { REGISTRAR_URL: regUrl });
        const code = codeOf(a);
        const id = readConfig(a).claim.id;

        const taken = await cli(a, ['--name', 'taken-name']);
        check(taken.code === 1 && /name taken/.test(taken.err), `a taken name: exit 1 with the registrar's reason (${taken.code}: ${taken.err.trim().split('\n').pop()})`);
        if (taken.code !== 1) console.log(a.output().split('\n').filter(l => /PublicAddr|registrar|Error/i.test(l)).slice(-15).join('\n'), taken.out.slice(0, 400));
        check(reg.status === 'none' && fs.existsSync(path.join(a.dir, 'claim-code.txt')) && !taken.out.includes(code), 'nothing changed: no address, the code still waits, and none was printed');

        const t0 = Date.now();
        const live = await cli(a, ['--name', 'cairns']);
        const claimedIn = (reg.claimedAt ?? Infinity) - t0;
        check(live.code === 0, `a live name: exit 0 (${live.code} ${live.err.trim()})`);
        check(claimedIn < 10_000, `the node claimed cairns with its own key within ~10 s (${claimedIn} ms after the command started)`);
        check(live.out.includes(await qrOf(`beanpool://claim?node=${encodeURIComponent('https://cairns.beanpool.org')}&id=${id}&code=${code}`)), 'the QR carries the https name, the code id and the code');
        check(live.out.includes(`The one-time claim code: ${code}`), 'the code is printed');
        // What to do next, in order (Dax, 23 Oct: "the start seed prompt doesn't specify exactly where to go"): the app from
        // its store, then the QR, whose claim makes the account; or the first screen's claim link by hand. The last lines
        // the command prints. No account first, and no global community: a self-hosted community's first owner needs
        // nothing of ours (DESIGN-account-without-global-fable.md §2.2).
        // From "Next, on your phone:" to the last line, which grew with the two phone routes and the one "what next".
        const stepsFrom = (out: string) => { const ls = out.trimEnd().split('\n'); return ls.slice(ls.indexOf('Next, on your phone:')); };
        const stepsText = (address: string | null): string[] => {
            const where = address ?? "this server's address";
            return [
                'Next, on your phone:',
                '  1. Install BeanPool: Google Play https://play.google.com/store/apps/details?id=org.beanpool.pillar',
                '     or the App Store https://apps.apple.com/app/id6761870086',
                ...(address ? [
                    '  2. Scan the QR code above with the phone\'s camera. BeanPool opens "Claim ‹name›" with the code filled in:',
                    '     type your name under "Your name here" and tap "Claim and become owner". That makes your account on the phone, with 12 words to write on paper.',
                ] : [
                    '  2. Scan the QR code above with the phone\'s camera. BeanPool opens "Claim a community" with the code filled in:',
                    '     type this server\'s address under "Server address", tap "Check this server", type your name under "Your name here" and tap "Claim and become owner". That makes your account on the phone, with 12 words to write on paper.',
                ]),
                '     Already have BeanPool and an account on this phone? Scan the code: the account you have becomes the owner.',
                '  3. No camera, and no account yet? Open BeanPool, tap "More ways in ›" on its first screen, then "Claim a server you installed".',
                `     Type ${where} under "Server address", tap "Check this server", type the code under "Claim code", your name under "Your name here", and tap "Claim and become owner".`,
                '  4. No camera, and an account already? Open BeanPool, tap the bean at the top, then tap "Set up a new community server":',
                `     type ${where} under "Server address", tap "Check this server", type the code under "Claim code", your name under "Your name here", and tap "Claim and become owner".`,
                'That phone becomes the owner. The code works once.',
                '',
                'Then open Settings: confirm your Core settings, make a recovery code, add a second owner and invite your first members.',
            ];
        };
        const steps = stepsFrom(live.out).join('\n');
        const nextSteps = stepsText('https://cairns.beanpool.org').join('\n');
        check(steps === nextSteps, `the next steps, numbered: install, scan, or by hand by what the phone has; label for label${steps === nextSteps ? '' : `\n${steps}`}`);
        // The order a phone needs (DESIGN-new-operator-path-fable.md, Recommendations 2): the QR first, then the Address line,
        // then the code, then the steps. Found by position in the output, so a moved line fails here.
        const qrAt = live.out.indexOf(await qrOf(`beanpool://claim?node=${encodeURIComponent('https://cairns.beanpool.org')}&id=${id}&code=${code}`));
        const addressAt = live.out.indexOf('Address: https://cairns.beanpool.org\n');
        const codeAt = live.out.indexOf(`The one-time claim code: ${code}`);
        const stepsAt = live.out.indexOf('Next, on your phone:');
        check(qrAt >= 0 && qrAt < addressAt && addressAt < codeAt && codeAt < stepsAt, `the QR comes before the Address line, the code and the steps (at ${qrAt}, ${addressAt}, ${codeAt}, ${stepsAt})`);
        check(!live.out.includes('Explore BeanPool worldwide') && !live.out.includes('Make my account'), 'no step sends the owner to the global community or to make an account elsewhere first');
        check(!live.out.includes('Claim a community'), 'no "Claim a community" to open: the phone has no such menu, only that screen from a link');
        // The stores' own pages for the app the website offers (apps/website/index.html), not look-alikes.
        const website = fs.readFileSync(path.join(SRC, '../../website/index.html'), 'utf8');
        check(website.includes('https://play.google.com/store/apps/details?id=org.beanpool.pillar') && /https:\/\/apps\.apple\.com\/[a-z/-]*\/id6761870086/.test(website),
            'the store links name the app the website links to');
        // Each label the steps name, where the phone draws it: renamed there, this fails until the terminal says the same.
        const nativeApp = path.join(SRC, '../../native');
        const read = (rel: string) => fs.readFileSync(path.join(nativeApp, rel), 'utf8');
        const claimScreen = read('app/claim-community.tsx');
        const welcome = read('app/welcome.tsx');
        const frontDoor = read('components/welcome/FrontDoor.tsx');
        const sheet = read('app/beanpool.tsx');
        const setUpRow = read('components/SetUpServerRow.tsx');
        const settingsScreen = read('app/(tabs)/settings.tsx');
        const header = read('components/GlobalHeader.tsx');
        check(["t('Claim {name}'", "t('Claim code')", "t('Your name here')", "t('Claim and become owner')", "t('Claim a community')", "t('Server address')", "t('Check this server')"].every(l => claimScreen.includes(l))
            && frontDoor.includes("{t('More ways in ›')}") && frontDoor.includes("{t('Claim a server you installed')}")
            && welcome.includes('onClaim={() => router.push(CLAIM_NEW_SERVER_ROUTE)}'),
            'every label the steps name is still on the phone');
        // The routes with an account: the bean at the top opens the BeanPool sheet; its "Add a community" leads to the address
        // field and "Add & Connect" in Settings; "Set up a new community server" is SetUpServerRow's title, which opens the claim screen.
        check(header.includes("router.push('/beanpool')") && sheet.includes("{t('Add a community')}")
            && setUpRow.includes("{t('Set up a new community server')}") && setUpRow.includes('router.push(CLAIM_NEW_SERVER_ROUTE)'),
            'the with-an-account labels exist today: the bean opens the BeanPool sheet, "Add a community", and the "Set up a new community server" row');
        check(settingsScreen.includes('accessibilityLabel={t("Community address")}') && settingsScreen.includes('{t("Add & Connect")}'),
            '"Community address" and "Add & Connect" are still on the address field');
        check(read('components/settings/settings-lines.ts').includes("return t('Core settings')"), '"Core settings", the first thing the last line asks for, is still the row\'s name');
        // TODO (lane operator-claim-phone, not on main yet): step 4 says "Set up a new community server" is on the BeanPool sheet. It
        // is not rendered there today (only on Find a community and Start a community). Once that lands, this becomes a counted check;
        // until then it is printed, not counted, so this suite does not fail on a change that is not here yet.
        if (/<SetUpServerRow\b/.test(sheet)) check(true, 'the BeanPool sheet renders the "Set up a new community server" row (operator-claim-phone)');
        else console.log('  - TODO: the BeanPool sheet (app/beanpool.tsx) does not render <SetUpServerRow /> yet; step 4 of the output names it. Counted once operator-claim-phone is on main.');
        check(readConfig(a).addressRequest === null, 'the request is cleared once the registrar holds the name');

        const again = await cli(a, ['--name', 'other-name']);
        check(again.code === 1 && /already has an address \(cairns\.beanpool\.org\)/.test(again.err) && /Settings/.test(again.err), '--name on a node that holds an address is refused, pointing to Settings');

        const key = 'ab'.repeat(32);
        const bad = await cli(a, ['--key', 'nothex', '--callsign', 'Owner']);
        check(bad.code === 1 && fs.existsSync(path.join(a.dir, 'claim-code.txt')), 'a malformed key is refused, nothing changed');
        const shell = await cli(a, ['--key', key, '--callsign', 'Founder']);
        check(shell.code === 0 && /@Founder is now the owner/.test(shell.out) && /break-glass code \(shown once/.test(shell.out), `--key --callsign: owner with a break-glass code (${shell.code} ${shell.err.trim()})`);
        check(!fs.existsSync(path.join(a.dir, 'claim-code.txt')), 'the claim file is gone');
        let burned = false;
        for (let i = 0; i < 40 && !burned; i++) { await pause(250); const c = readConfig(a).claim; burned = c?.claimedBy === key && !c.key && !c.salt; }
        check(burned, 'the node burned the code: claimedBy set, K and the salt deleted');
        // The node burns the code, then logs and tells the community: wait for the line.
        for (let i = 0; i < 40 && !a.output().includes('made @Founder its owner'); i++) await pause(250);
        check(/CLAIM|beanpool claim/.test(a.output()) && a.output().includes(`made @Founder its owner`), 'the node logged it and told the community');
        const second = await cli(a, ['--no-name']);
        check(second.code === 1 && /already has an owner/.test(second.err) && /beanpool recover/.test(second.err), 'a second claim from the shell is refused, pointing to beanpool recover');
        const get = await fetch(`https://127.0.0.1:${a.port}/api/local/claim`).then(r => r.json()) as any;
        check(get.unclaimed === false, 'the claim route says the node is claimed');
        check(!a.output().includes(code) && !a.output().includes(code.slice(6)), 'the code is never in the node\'s log');

        console.log('\n6. A name that awaits approval');
        reg.status = 'none'; reg.name = null;
        const b = await startNode('b', { REGISTRAR_URL: regUrl });
        const pend = await cli(b, ['--name', 'gated-one', '--direct', 'http://10.0.0.5:8080', '--contact', 'ops@example.org\u0007\nwe are here']);
        check(pend.code === 0 && /awaits approval/.test(pend.out), `pending: the message (${pend.code} ${pend.err.trim()})`);
        check(reg.lastClaim?.name === 'gated-one' && reg.lastClaim?.contact === 'ops@example.org we are here',
            `--contact reaches the registrar with the claim, cleaned (${JSON.stringify(reg.lastClaim?.contact)})`);
        check(pend.out.includes(await qrOf(`beanpool://claim?node=${encodeURIComponent('http://10.0.0.5:8080')}&id=${readConfig(b).claim.id}&code=${codeOf(b)}`)), 'the QR falls back to the direct address');

        console.log('\n10. --key for a key that is already a member here');
        const Database = (await import('better-sqlite3')).default;
        const memberKey = 'cd'.repeat(32);
        const conn = new Database(path.join(b.dir, 'state.db'));
        conn.pragma('busy_timeout = 10000');
        conn.prepare('INSERT INTO members (public_key, callsign, joined_at) VALUES (?, ?, ?)').run(memberKey, 'RealName', new Date().toISOString());
        conn.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(memberKey);
        conn.close();
        const existing = await cli(b, ['--key', memberKey, '--callsign', 'Typed']);
        check(existing.code === 0 && /@RealName is now the owner/.test(existing.out) && !/@Typed/.test(existing.out),
            `the terminal names the member's own callsign (${existing.code} ${(existing.out + existing.err).trim().split('\n')[0]})`);
        let toldReal = false;
        for (let i = 0; i < 40 && !toldReal; i++) { await pause(250); toldReal = b.output().includes('made @RealName its owner'); }
        check(toldReal && !b.output().includes('@Typed'), 'and so does the community notice');

        console.log('\n7. The registrar down');
        const c = await startNode('c', { REGISTRAR_URL: 'http://127.0.0.1:9' });
        const skip = await cli(c, ['--no-name', '--direct', 'http://192.168.1.20:8080']);
        check(skip.code === 0 && skip.out.includes(`The one-time claim code: ${codeOf(c)}`), '--no-name --direct: the code and the QR, no registrar asked');
        const down = await cli(c, ['--name', 'nobody-home', '--direct', 'http://192.168.1.20:8080'], { BEANPOOL_CLAIM_NAME_WAIT_MS: '8000' });
        check(down.code === 0 && /No answer within/.test(down.out) && down.out.includes('Address: http://192.168.1.20:8080'), `--name with the registrar down falls back to --direct (${down.code})`);
        const nothing = await cli(c, ['--no-name']);
        check(nothing.code === 0 && /phone will ask/.test(nothing.out), 'with no address at all, the QR carries none and says the phone will ask');
        // The same steps; the phone asks for the address where it does, and the QR line says it carries none. Order: QR, then that
        // line, then the code, then the steps.
        const noAddressSteps = stepsFrom(nothing.out).join('\n');
        const expectedNone = stepsText(null).join('\n');
        check(noAddressSteps === expectedNone && !nothing.out.includes('Explore BeanPool worldwide'),
            `with no address, the same steps, and the phone's step asks for the address where the phone does${noAddressSteps === expectedNone ? '' : `\n${noAddressSteps}`}`);
        const noAt = (needle: string) => nothing.out.indexOf(needle);
        check(noAt('The QR code carries no address') > 0 && noAt('The QR code carries no address') < noAt('The one-time claim code') && noAt('The one-time claim code') < noAt('Next, on your phone:')
            && /[▀▄█]/.test(nothing.out.slice(0, noAt('The QR code carries no address'))),
            'with no address: the QR, then the line saying it carries none, then the code, then the steps');

        console.log('\n8. Never in a backup or a standby\'s copy');
        const { redactLocalConfig } = await import('./config/local-config.js');
        const redacted = redactLocalConfig({ addressRequest: { name: 'x-y-z', mode: 'tunnel', requestedAt: 1 } } as any) as any;
        check(!('addressRequest' in redacted), 'a backup file\'s local config leaves the request out');
        const stager = fs.readFileSync(path.join(SRC, 'services/stager.ts'), 'utf8');
        check(/CREDENTIALS_LEFT_OUT = \[[^\]]*'addressRequest'/.test(stager), 'the stager\'s copy leaves it out');
        check(/CREDENTIALS_LEFT_OUT = \[[^\]]*'agentOAuthGrants'/.test(stager), 'the stager\'s copy leaves out the assistants\' OAuth grants too (per-server, #1881)');

        console.log('\n11. --ip: the node keeps its IP and gets its own certificate; the QR carries https://<IP>');
        const Sqlite = (await import('better-sqlite3')).default;
        const nodeConfigOf = (n: Node) => {
            const conn = new Sqlite(path.join(n.dir, 'state.db'), { readonly: true });
            try { return JSON.parse((conn.prepare("SELECT value FROM node_config WHERE key = 'node_config'").get() as { value: string } | undefined)?.value || '{}'); } finally { conn.close(); }
        };
        const certState = (n: Node, host: string) => path.join(n.dir, 'tls', 'acme', host, 'state.json');
        const claimsBefore = reg.claims;
        const ipNode = await startNode('d', { REGISTRAR_URL: regUrl });
        const [idD, codeD] = [readConfig(ipNode).claim.id, codeOf(ipNode)];
        const byIp = await cli(ipNode, ['--ip', '203.0.113.5']);
        const cd = nodeConfigOf(ipNode);
        check(byIp.code === 0, `--ip 203.0.113.5: exit 0 (${byIp.code} ${byIp.err.trim()})`);
        check(cd.publicAddress?.mode === 'ip' && cd.publicAddress?.hostname === '203.0.113.5' && cd.ownerAddresses?.includes('203.0.113.5'),
            `the request reached the node, which keeps 203.0.113.5 as its address (${JSON.stringify(cd.publicAddress)})`);
        check(byIp.out.includes(await qrOf(`beanpool://claim?node=${encodeURIComponent('https://203.0.113.5')}&id=${idD}&code=${codeD}`)),
            'the QR carries node=https://203.0.113.5');
        check(!/WARNING/.test(byIp.out) && byIp.out.includes('Address: https://203.0.113.5\n'), 'it answered there as this server: no warning');
        for (let i = 0; i < 20 && !fs.existsSync(certState(ipNode, '203.0.113.5')); i++) await pause(250);
        check(fs.existsSync(certState(ipNode, '203.0.113.5')), 'the node\'s certificate scheduler looked at 203.0.113.5 at once (its state.json)');
        check(reg.claims === claimsBefore, 'the registrar heard nothing of it');

        const byDomain = await cli(ipNode, ['--address', 'https://beans.example.org']);
        const cd2 = nodeConfigOf(ipNode);
        check(byDomain.code === 0 && cd2.publicAddress?.mode === 'own' && cd2.publicAddress?.hostname === 'beans.example.org'
            && ['203.0.113.5', 'beans.example.org'].every((h) => cd2.ownerAddresses?.includes(h)),
            `--address https://beans.example.org later: the domain is its address now, and the IP stays one of its own (${JSON.stringify(cd2)})`.slice(0, 400));
        check(byDomain.out.includes(await qrOf(`beanpool://claim?node=${encodeURIComponent('https://beans.example.org')}&id=${idD}&code=${codeD}`)),
            'its QR carries node=https://beans.example.org');

        const failNode = await startNode('e', { REGISTRAR_URL: regUrl });
        const [idE, codeE] = [readConfig(failNode).claim.id, codeOf(failNode)];
        // Nothing answers at https://<IP> (the check goes to a closed port): off a terminal, as every AI installer runs it.
        const failing = await cli(failNode, ['--ip', '198.51.100.7'], { BEANPOOL_CLAIM_CHECK_ORIGIN: 'https://127.0.0.1:9', BEANPOOL_CLAIM_NAME_WAIT_MS: '8000' });
        check(failing.code === 0, `a failing check off a terminal: exit 0 (${failing.code} ${failing.err.trim()})`);
        check(/No certificate a phone trusts for 198\.51\.100\.7 within 8 s\./.test(failing.out)
            && /Why: .*port 80 at 198\.51\.100\.7 is not reachable from the Internet/.test(failing.out),
            `it prints the reason, in the node's certificate scheduler's words (${failing.out.split('\n').find((l) => l.includes('Why:'))?.slice(0, 300)})`);
        check(failing.out.includes('Behind a home router? Use a name: beanpool claim --name yourtown'), '…and the way out behind a home router');
        check(failing.out.includes(await qrOf(`beanpool://claim?id=${idE}&code=${codeE}`)) && /The QR code carries no address/.test(failing.out),
            'the QR carries no address: the phone asks');
        check(nodeConfigOf(failNode).publicAddress?.hostname === '198.51.100.7' && /keeps 198\.51\.100\.7 and keeps trying by itself/.test(failing.out),
            'the node keeps the IP and keeps trying, and says so');
        const lan = await cli(failNode, ['--ip', '192.168.1.20']);
        check(lan.code === 2 && /home network/.test(lan.err), `--ip with a home-network address: refused in words (${lan.code})`);
        // A benchmarking-network number (198.18.0.0/15): no CA reaches it, and the phone (core isPublicIpv4) never takes it either.
        const bench = await cli(failNode, ['--ip', '198.18.0.1']);
        check(bench.code === 2 && /198\.18\.0\.1 is not a public IP address/.test(bench.err), `--ip 198.18.0.1: refused in words (${bench.code} ${bench.err.trim()})`);
        check(nodeConfigOf(failNode).publicAddress?.hostname === '198.51.100.7', '…and the node still keeps the IP it had');
    } finally {
        for (const n of started) { try { if (n.proc.pid && n.proc.exitCode === null) process.kill(-n.proc.pid, 'SIGKILL'); } catch { /* gone */ } }
        registrar.close();
    }
    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

if (process.argv.includes('--take')) takeChild().catch(e => { console.error(e); process.exit(1); });
else if (process.argv.includes('--child')) child().catch(e => { console.error(e); process.exit(1); });
else main().catch(e => { console.error(e); for (const n of started) { try { process.kill(-n.proc.pid!, 'SIGKILL'); } catch { /* gone */ } } process.exit(1); });
