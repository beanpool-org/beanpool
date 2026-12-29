// beanpool.org/global (apps/website/global.html): the website's link to the global community, slice Web1 of the
// global-entry design (scratch/global-node/DESIGN-global-entry-fable.md, decision 3, Marty 17 Oct 2026). This fails when:
//   - a link, stylesheet or picture on the page is not https and ours (beanpool.org, global.beanpool.org, the app's own
//     Google Play and App Store listings) or one of the site's own files, or the page loads a script from anywhere;
//   - the Google Play link's referrer does not read global=1 once decoded (what the app gets from Google's Install
//     Referrer on its first start), or carries an invite or a server;
//   - the line "or open the global community in your browser" is missing, hidden, or goes anywhere but global.beanpool.org;
//   - while global is a private preview, the page's words send a new member to the app's "Explore BeanPool worldwide"
//     button, which the app shows only once global's door is open (apps/native/utils/global-door-offer.ts), or the
//     OPEN-GLOBAL marker that brings the line back on the open day is gone;
//   - the page's script, run for each kind of visitor, does not do what the design says: Android, the app by its link
//     https://beanpool.org/global with Google Play (and the referrer) when the app can't take it; an iPhone, the App
//     Store; a computer, global.beanpool.org; and nothing without a tap on a copy of the site anywhere else, or on the
//     way back to the page;
//   - beanpool.org's apple-app-site-association stops claiming /global for the app, or loses a path it claimed before.
//
//   node --test scripts/website-global-link.test.mjs
//
// WEBSITE_ROOT points it at another copy of apps/website (an archive of origin/main, for a fail-first run).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.resolve(process.env.WEBSITE_ROOT ?? path.join(ROOT, 'apps/website'));
const HTML = fs.readFileSync(path.join(SITE, 'global.html'), 'utf8');

const PLAY_ID = 'org.beanpool.pillar';
const APP_STORE_ID = 'id6761870086';
const GLOBAL = 'https://global.beanpool.org';
const BROWSER_LINE = 'or open the global community in your browser';

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** The page without its comments, so a URL named in a comment is not taken for a link. */
const MARKUP = HTML.replace(/<!--[\s\S]*?-->/g, '');

/** Every element that carries an id: its href, whether it is hidden, its classes and its words. */
function elementsById() {
    const els = new Map();
    for (const m of MARKUP.matchAll(/<(\w+)\b([^>]*)>/g)) {
        const attrs = m[2];
        const id = attrs.match(/\bid="([^"]+)"/)?.[1];
        if (!id) continue;
        const bare = attrs.replace(/"[^"]*"/g, '""');
        const end = MARKUP.indexOf(`</${m[1]}>`, m.index);
        const classes = new Set((attrs.match(/\bclass="([^"]*)"/)?.[1] ?? '').split(/\s+/).filter(Boolean));
        els.set(id, {
            href: attrs.match(/\bhref="([^"]*)"/) ? decode(attrs.match(/\bhref="([^"]*)"/)[1]) : undefined,
            hidden: /(?:^|\s)hidden(?=\s|$|\/)/.test(bare),
            classes,
            classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
            text: decode(MARKUP.slice(m.index + m[0].length, end).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(),
            getAttribute: (name) => { const v = attrs.match(new RegExp('\\b' + name + '="([^"]*)"')); return v ? decode(v[1]) : null; },
        });
    }
    return els;
}

/** A store listing of this app, or one of our own addresses, over https. */
function oursAndHttps(raw) {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (u.hostname === 'beanpool.org' || u.hostname === 'global.beanpool.org') return true;
    if (u.hostname === 'play.google.com') return u.pathname === '/store/apps/details' && u.searchParams.get('id') === PLAY_ID;
    if (u.hostname === 'apps.apple.com') return new RegExp(`^/(?:[a-z]{2}/)?app/(?:[^/]+/)?${APP_STORE_ID}$`).test(u.pathname);
    return false;
}

/** The page's own script run as a browser would for one visitor; returns the page afterwards and where it went. */
function visit({ ua, host = 'beanpool.org', arrival = 'navigate', touch = false, script = SCRIPT }) {
    const els = elementsById();
    const went = [];
    const document = { getElementById: (id) => els.get(id) ?? null };
    if (touch) document.ontouchend = null;
    const location = {
        hostname: host,
        set href(v) { went.push(['href', v]); },
        replace(v) { went.push(['replace', v]); },
    };
    const performance = { getEntriesByType: (t) => (t === 'navigation' ? [{ type: arrival }] : []) };
    vm.runInNewContext(script, { document, location, performance, navigator: { userAgent: ua } });
    return { els, went };
}

const SCRIPTS = [...MARKUP.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const SCRIPT = SCRIPTS[0]?.[2] ?? '';

const UA = {
    android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
    androidWebView: 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.0;]',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
};

const PLAY = elementsById().get('play')?.href;
const APP_STORE = elementsById().get('app-store')?.href;

/** Chrome's intent link → its parts: the address it asks the app to open, the package, and the fallback. */
function intentParts(link) {
    const m = link.match(/^intent:\/\/([^#]+)#Intent;(.*);end$/);
    assert.ok(m, `${link} is an intent link`);
    const fields = Object.fromEntries(m[2].split(';').map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; }));
    return { url: `${fields.scheme}://${m[1]}`, pkg: fields.package, fallback: decodeURIComponent(fields['S.browser_fallback_url'] ?? '') };
}

test('every link, stylesheet and picture on the page is https and ours, or one of the site\'s own files', () => {
    const refs = [...MARKUP.matchAll(/\b(href|src|action|srcset|poster)="([^"]*)"/g)].map((m) => decode(m[2]));
    assert.ok(refs.length >= 8, `${refs.length} references`);
    const wrong = [];
    for (const ref of refs) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) {
            if (!oursAndHttps(ref.startsWith('//') ? `https:${ref}` : ref)) wrong.push(ref);
        } else {
            const file = ref.split(/[?#]/)[0];
            if (!file || file.startsWith('/') || !fs.existsSync(path.join(SITE, file))) wrong.push(ref);
        }
    }
    assert.deepEqual(wrong, []);
    assert.doesNotMatch(MARKUP, /url\(/, 'the page\'s own style draws nothing from an address');
});

test('the page runs one script, its own, written in the page; no script comes from anywhere', () => {
    assert.equal(SCRIPTS.length, 1);
    assert.doesNotMatch(SCRIPTS[0][1], /\bsrc=/);
    assert.doesNotMatch(SCRIPT, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|document\.cookie|localStorage|sessionStorage|new Image\b/,
        'the script asks nothing of any server and keeps nothing about the visitor');
});

test('the Google Play link carries referrer=global%3D1, which reads global=1 and nothing else', () => {
    assert.ok(PLAY, 'the Google Play link');
    assert.match(PLAY, /&referrer=global%3D1(?:&|$)/);
    const u = new URL(PLAY);
    assert.equal(u.searchParams.get('id'), PLAY_ID);
    const referrer = u.searchParams.get('referrer');
    assert.equal(referrer, 'global=1');
    // What the app reads on its first start (apps/native/app/welcome.tsx): no invite, no server, so it can start no join.
    assert.doesNotMatch(referrer, /(?:^|&)(?:invite|server)=/);
    assert.equal(new URLSearchParams(referrer).get('global'), '1');
    assert.equal(elementsById().get('open-app').href, PLAY, 'the app door\'s own link, shown only by the script, is the same store link');
});

test('with no script: both stores and the browser line, all plain links; the app door stays hidden', () => {
    const els = elementsById();
    assert.equal(els.get('door-app').hidden, true);
    assert.equal(els.get('door-play').hidden, false);
    assert.equal(els.get('door-ios').hidden, false);
    assert.equal(els.get('app-store').href, `https://apps.apple.com/app/${APP_STORE_ID}`);
    const browser = els.get('browser');
    assert.equal(browser.text, BROWSER_LINE);
    assert.equal(browser.href, GLOBAL);
    assert.equal(browser.hidden, false);
    // The line is outside every door, so hiding a door never hides it.
    const at = MARKUP.indexOf('id="browser"');
    assert.ok(at > MARKUP.lastIndexOf('class="hero-doors"') && at > MARKUP.indexOf('id="door-ios"'));
    assert.doesNotMatch(MARKUP.slice(MARKUP.lastIndexOf('<p', at), at), /hidden/);
});

test('now global is open, the page tells newcomers how to find it on the first screen', () => {
    // The welcome screen's "Explore BeanPool worldwide" is there now that global.beanpool.org's door is open.
    // The open-day flip (grep OPEN-GLOBAL) brought the line back and removed the marker comment.
    const words = decode(MARKUP.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' '));
    assert.match(words, /Explore BeanPool worldwide/i);
    assert.doesNotMatch(HTML, /<!-- OPEN-GLOBAL/);
});

// Front doors S14 (29 Oct 2026): the App Store has 1.2.83, which has the global door (it needs 1.2.56), so the flag is
// true and the smart banner is back. S0 had taken both out "until S14 flips both".
test('now IOS_OPEN_DOOR_LIVE is true, carries the apple-itunes-app smart banner meta for Safari with the global link app-argument', () => {
    const meta = MARKUP.match(/<meta\s+name="apple-itunes-app"\s+content="([^"]*)"/i);
    assert.ok(meta, 'apple-itunes-app meta tag');
    assert.match(meta[1], /\bapp-id=6761870086\b/);
    assert.match(meta[1], /\bapp-argument=https:\/\/beanpool\.org\/global\b/);
});

test('defines IOS_OPEN_DOOR_LIVE = true constant in script', () => {
    assert.match(SCRIPT, /\bvar\s+IOS_OPEN_DOOR_LIVE\s*=\s*true\b/);
});

test('every language copy of /global sets IOS_OPEN_DOOR_LIVE = true and carries the same smart banner meta as English', () => {
    const langs = fs.readdirSync(SITE, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(SITE, d.name, 'global.html'))).map((d) => d.name);
    assert.ok(langs.length >= 24, 'all 24 language copies: ' + langs.length);
    const englishMeta = MARKUP.match(/<meta\s+name="apple-itunes-app"[^>]*>/i)[0];
    for (const lang of langs) {
        const page = fs.readFileSync(path.join(SITE, lang, 'global.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        assert.match(page, /\bvar\s+IOS_OPEN_DOOR_LIVE\s*=\s*true\b/, lang + ': the flag is true');
        assert.equal(page.match(/<meta\s+name="apple-itunes-app"[^>]*>/i)?.[0], englishMeta, lang + ': the smart banner meta');
    }
});

// The script holds no words (each language's wording sits in data-ios-text and data-ios-note), so every language runs
// English's script exactly. On 29 Oct 2026 de and fr had lost the '' in `navigator.userAgent || ''` and de and sw the
// backslash in /; wv\)/: a syntax error, so on those pages the script never ran and /global did nothing for anyone.
test('every language copy of /global runs English\'s script, byte for byte, and it parses', () => {
    const langs = fs.readdirSync(SITE, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(SITE, d.name, 'global.html'))).map((d) => d.name);
    assert.ok(langs.length >= 24, 'all 24 language copies: ' + langs.length);
    new vm.Script(SCRIPT);
    for (const lang of langs) {
        const page = fs.readFileSync(path.join(SITE, lang, 'global.html'), 'utf8');
        const scripts = [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
        assert.equal(scripts.length, 1, lang + ': one script');
        assert.doesNotThrow(() => new vm.Script(scripts[0][2]), lang + ': the script parses');
        assert.equal(scripts[0][2], SCRIPT, lang + ': the same script as English');
    }
});

test('every language copy of /global, as an iPhone, opens the App Store door: first, and once on arrival at beanpool.org', () => {
    const langs = fs.readdirSync(SITE, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(SITE, d.name, 'global.html'))).map((d) => d.name);
    for (const lang of ['en', ...langs]) {
        const page = (lang === 'en' ? HTML : fs.readFileSync(path.join(SITE, lang, 'global.html'), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
        const els = new Map();
        for (const m of page.matchAll(/<(\w+)\b([^>]*)>/g)) {
            const id = m[2].match(/\bid="([^"]+)"/)?.[1];
            if (!id) continue;
            const classes = new Set((m[2].match(/\bclass="([^"]*)"/)?.[1] ?? '').split(/\s+/).filter(Boolean));
            els.set(id, {
                href: m[2].match(/\bhref="([^"]*)"/)?.[1].replace(/&amp;/g, '&'),
                hidden: /(?:^|\s)hidden(?=\s|$|\/)/.test(m[2].replace(/"[^"]*"/g, '""')),
                classes,
                classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
                getAttribute: (name) => m[2].match(new RegExp('\\b' + name + '="([^"]*)"'))?.[1] ?? null,
            });
        }
        const went = [];
        vm.runInNewContext(SCRIPT, {
            document: { getElementById: (id) => els.get(id) ?? null },
            location: { hostname: 'beanpool.org', set href(v) { went.push(v); }, replace(v) { went.push(v); } },
            performance: { getEntriesByType: () => [{ type: 'navigate' }] },
            navigator: { userAgent: UA.iphone },
        });
        const store = els.get('app-store');
        assert.deepEqual(went, [store.href], lang + ': goes to the App Store on arrival');
        assert.ok(store.href.endsWith(APP_STORE_ID), lang + ': this app\'s listing');
        assert.ok(store.classes.has('btn-primary') && !store.classes.has('btn-ghost'), lang + ': the App Store button is first');
        assert.equal(els.get('door-play').hidden, true, lang + ': no Google Play door');
        assert.equal(els.get('door-app').hidden, true, lang + ': no Android app door');
        assert.equal(els.get('door-ios').hidden, false, lang + ': the App Store door');
        assert.ok(!els.get('global-door-main').classes.has('ios-open-pending'), lang + ': not the pending layout');
    }
});

test('Android: the app by its link, beanpool.org/global, else Google Play with the referrer; once, on arrival at beanpool.org', () => {
    const { els, went } = visit({ ua: UA.android });
    const link = els.get('open-app').href;
    const parts = intentParts(link);
    assert.equal(parts.url, 'https://beanpool.org/global');
    assert.ok(oursAndHttps(parts.url));
    assert.equal(parts.pkg, PLAY_ID);
    assert.equal(parts.fallback, PLAY);
    assert.equal(new URL(parts.fallback).searchParams.get('referrer'), 'global=1');
    assert.deepEqual(went, [['href', link]]);
    assert.equal(els.get('door-app').hidden, false);
    assert.equal(els.get('door-ios').hidden, true);
    assert.equal(els.get('door-play').hidden, false, 'Google Play stays, for a browser that does not know intent links');
    assert.ok(els.get('play').classList.contains('btn-ghost') && !els.get('play').classList.contains('btn-primary'), 'the app door is first');
    assert.equal(els.get('browser').hidden, false);

    for (const arrival of ['back_forward', 'reload']) {
        const back = visit({ ua: UA.android, arrival });
        assert.deepEqual(back.went, [], `${arrival}: the doors, not the store again`);
        assert.equal(back.els.get('open-app').href, link);
    }
    assert.deepEqual(visit({ ua: UA.android, host: '127.0.0.1' }).went, [], 'a copy of the site elsewhere waits for a tap');
});

test('Android inside an app\'s web view: Google Play, never an intent link it may not know', () => {
    const { els, went } = visit({ ua: UA.androidWebView });
    assert.deepEqual(went, [['href', PLAY]]);
    assert.equal(els.get('door-app').hidden, true);
    assert.equal(els.get('door-ios').hidden, true);
    assert.ok(els.get('play').classList.contains('btn-primary'));
});

test('iPhone and iPad, door live: the App Store (the app\'s door) is first and primary, and opens once, on arrival at beanpool.org', () => {
    for (const who of [{ ua: UA.iphone }, { ua: UA.mac, touch: true }]) {
        const { els, went } = visit(who);
        assert.deepEqual(went, [['href', APP_STORE]], who.ua + ' goes to the App Store on arrival');
        assert.equal(els.get('door-play').hidden, true);
        assert.equal(els.get('door-app').hidden, true, 'the intent-link door is Android\'s');
        assert.equal(els.get('door-ios').hidden, false);
        assert.ok(els.get('app-store').classList.contains('btn-primary') && !els.get('app-store').classList.contains('btn-ghost'), 'the App Store is first');
        assert.equal(els.get('app-store').href, APP_STORE);
        // The pending-update layout is not applied: the browser line is the quiet line under the doors, in its own words.
        assert.equal(els.get('browser').hidden, false);
        assert.equal(els.get('browser').href, GLOBAL);
        assert.equal(els.get('browser').textContent, undefined, 'the browser line is left as written');
        assert.ok(!els.get('browser').classes.has('btn-primary'));
        assert.equal(els.get('ios-note').textContent, undefined, 'the iPhone note is left as written (For iPhone and iPad.)');
        assert.equal(els.get('global-first-screen').hidden, false, 'the line about Explore BeanPool worldwide stays');
        assert.ok(!els.get('global-door-main').classes.has('ios-open-pending'));
        for (const arrival of ['back_forward', 'reload']) {
            assert.deepEqual(visit({ ...who, arrival }).went, [], `${arrival}: the doors, not the store again`);
        }
        assert.deepEqual(visit({ ...who, host: '127.0.0.1' }).went, [], 'a copy of the site elsewhere waits for a tap');
    }
});

// The flag stays as the way back: set false, the page puts the browser line first with the iPhone note and sends no one
// to the store. Kept so that branch (and each language's own wording for it, below) is not dead, untested code.
test('iPhone and iPad, flag set back to false: browser line first and no redirect to store', () => {
    const closed = SCRIPT.replace(/\bvar\s+IOS_OPEN_DOOR_LIVE\s*=\s*true\b/, 'var IOS_OPEN_DOOR_LIVE = false');
    assert.notEqual(closed, SCRIPT);
    for (const who of [{ ua: UA.iphone }, { ua: UA.mac, touch: true }]) {
        const { els, went } = visit({ ...who, script: closed });
        assert.deepEqual(went, [], who.ua + ' must not redirect to App Store while iOS door is not live');
        assert.equal(els.get('door-play').hidden, true);
        assert.equal(els.get('door-ios').hidden, false);
        assert.ok(!els.get('app-store').classList.contains('btn-primary'), 'App Store is ghost, not primary');
        assert.equal(els.get('browser').hidden, false);
        assert.deepEqual(visit({ ...who, arrival: 'back_forward', script: closed }).went, []);
        assert.equal(els.get('browser').textContent, 'Open the global community in your browser', 'the browser line reads as its own button');
        assert.match(els.get('ios-note').textContent, /iPhone app can join the global community from its next update/);
    }
});

// Each language's page carries its own iPhone wording (no English sentence, no word stripped off by a pattern: the
// old "or" stripper turned German "oder öffne" into "der öffne").
test('every language copy of /global has its own iPhone button text and note, read from the page, never stripped', () => {
    const langs = fs.readdirSync(SITE, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(SITE, d.name, 'global.html'))).map((d) => d.name);
    assert.ok(langs.length >= 24, 'all 24 language copies: ' + langs.length);
    const englishNote = MARKUP.match(/data-ios-note="([^"]*)"/)[1];
    for (const lang of langs) {
        const page = fs.readFileSync(path.join(SITE, lang, 'global.html'), 'utf8');
        const text = page.match(/<a id="browser" data-ios-text="([^"]+)"[^>]*>([^<]*)</);
        const note = page.match(/<p id="ios-note" data-ios-note="([^"]+)"/);
        assert.ok(text && note, lang + ': both attributes on the page');
        assert.notEqual(note[1], englishNote, lang + ': the iPhone note is in its own language');
        assert.ok(text[2].trim().length > text[1].length, lang + ': the button text is the line without its leading "or" word');
        assert.ok(text[2].includes(text[1].slice(1)), lang + ': the button text is the same words as the line (' + text[1] + ')');
        assert.doesNotMatch(page, /textContent\.replace\(/, lang + ': no pattern rewrites the words');
        assert.match(page, /getAttribute\('data-ios-text'\)/, lang);
    }
});

// The "or in your browser" line under door 1 sits just above door 2's button: as a bare inline link it is an ~18 px
// target, an easy mis-tap on a phone. .door-browser makes it 48 px, on the home page and on the 404 page that repeats
// the three doors, in English and every language (PR #2513 review: 404.html had been left without it).
test('the browser line under door 1 is a 48 px tap target on every home and 404 page, in every language', () => {
    const css = fs.readFileSync(path.join(SITE, 'style.css'), 'utf8');
    assert.match(css, /\.hero-door \.door-browser a \{[^}]*min-height: 48px/, 'style.css gives .door-browser links 48 px');
    const dirs = ['', ...fs.readdirSync(SITE, { withFileTypes: true })
        .filter((d) => d.isDirectory() && ['index.html', '404.html'].every((f) => fs.existsSync(path.join(SITE, d.name, f))))
        .map((d) => d.name)];
    assert.ok(dirs.length >= 25, 'English and all 24 language copies: ' + dirs.length);
    for (const dir of dirs) {
        for (const file of ['index.html', '404.html']) {
            const page = fs.readFileSync(path.join(SITE, dir, file), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
            const doors = page.slice(page.indexOf('class="hero-doors"'));
            const lines = [...doors.matchAll(/<p([^>]*)><a href="https:\/\/global\.beanpool\.org[^"]*">/g)];
            assert.equal(lines.length >= 1, true, (dir || 'en') + '/' + file + ': the browser line under door 1');
            const first = lines[0];
            assert.ok(first.index < doors.indexOf('</div>'), (dir || 'en') + '/' + file + ': the browser line is inside door 1');
            assert.match(first[1], /class="door-browser"/, (dir || 'en') + '/' + file + ': the browser line carries .door-browser');
        }
    }
});

test('a computer goes straight to global.beanpool.org, with this page out of the history', () => {
    for (const ua of [UA.mac, UA.windows]) {
        const { els, went } = visit({ ua });
        assert.deepEqual(went, [['replace', GLOBAL]], ua);
        assert.equal(els.get('door-play').hidden, false);
        assert.equal(els.get('door-ios').hidden, false);
        assert.deepEqual(visit({ ua, host: '127.0.0.1' }).went, [], 'the site\'s checks on this machine judge the page itself');
    }
});

test('every address the script can send anyone to is https and ours', () => {
    for (const ua of Object.values(UA)) {
        for (const [, to] of visit({ ua }).went) assert.ok(to.startsWith('intent://') ? oursAndHttps(intentParts(to).url) && oursAndHttps(intentParts(to).fallback) : oursAndHttps(to), to);
    }
});

test('beanpool.org claims /global for the app on iPhones, and keeps the paths it claimed before', () => {
    const aasa = JSON.parse(fs.readFileSync(path.join(SITE, '.well-known/apple-app-site-association'), 'utf8'));
    const ours = aasa.applinks.details.find((d) => d.appIDs.includes('485XM2R33S.org.beanpool.pillar'));
    assert.ok(ours, 'the app\'s entry');
    const paths = ours.components.map((c) => c['/']);
    assert.ok(paths.includes('/global'), `/global in ${JSON.stringify(paths)}`);
    assert.ok(ours.components.some((c) => c['/'] === '/' && c['?']?.invite === '*'), 'invite links');
    assert.ok(paths.includes('/app*'), 'the old app paths');
    assert.ok(!paths.some((p) => p === '*' || p === '/*'), 'no path takes every page of the website into the app');
});

/**
 * Evaluates Door 1 on the home page or 404.html:
 * extracts the yellow button and browser line, executes the page's inline script
 * for Door 1 under the given visitor condition, and returns the resulting state.
 */
function visitDoor1({ pageFile = 'index.html', lang = 'en', ua, touch = false, noScript = false }) {
    const filePath = lang === 'en' ? path.join(SITE, pageFile) : path.join(SITE, lang, pageFile);
    const html = fs.readFileSync(filePath, 'utf8');
    const clean = html.replace(/<!--[\s\S]*?-->/g, '');
    const doorsIdx = clean.indexOf('class="hero-doors"');
    assert.ok(doorsIdx !== -1, `${pageFile} (${lang}): has .hero-doors`);
    const door1Idx = clean.indexOf('class="hero-door"', doorsIdx);
    assert.ok(door1Idx !== -1, `${pageFile} (${lang}): has .hero-door`);
    const door1End = clean.indexOf('</div>', door1Idx);
    const door1Markup = clean.slice(door1Idx, door1End);

    // Initial button href
    const btnMatch = door1Markup.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/);
    assert.ok(btnMatch, `${pageFile} (${lang}): has button in door 1`);
    const initialHref = btnMatch[1].match(/\bhref="([^"]*)"/)?.[1];

    // Initial browser line
    const browserMatch = door1Markup.match(/<p\b([^>]*\bclass="[^"]*door-browser[^"]*"[^>]*)>([\s\S]*?)<\/p>/);
    assert.ok(browserMatch, `${pageFile} (${lang}): has browser line in door 1`);
    const initialHidden = /(?:^|\s)hidden(?=\s|$|\/)/.test(browserMatch[1].replace(/"[^"]*"/g, '""'));

    if (noScript) {
        return { href: initialHref, hidden: initialHidden };
    }

    // Find the inline script for door 1 / global-direct
    const scripts = [...clean.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    const doorScript = scripts.find((s) => s[2].includes('.hero-door') || (s[2].includes('global.beanpool.org') && s[2].includes('btn')));
    if (!doorScript) {
        return { href: initialHref, hidden: initialHidden };
    }

    const btnEl = {
        href: initialHref,
        getAttribute: (name) => (name === 'href' ? btnEl.href : null),
        setAttribute: (name, val) => { if (name === 'href') btnEl.href = val; },
    };
    const browserEl = {
        hidden: initialHidden,
        getAttribute: (name) => (name === 'hidden' ? (browserEl.hidden ? '' : null) : null),
        setAttribute: (name, val) => { if (name === 'hidden') browserEl.hidden = true; },
    };

    const docLang = clean.match(/<html\b[^>]*\blang="([^"]*)"/i)?.[1] || lang;
    const document = {
        documentElement: { lang: docLang },
        querySelector: (sel) => {
            if (sel.includes('btn-primary') || (sel.includes('.hero-door') && sel.includes('a'))) return btnEl;
            if (sel.includes('door-browser')) return browserEl;
            return null;
        },
        querySelectorAll: (sel) => {
            const res = document.querySelector(sel);
            return res ? [res] : [];
        },
    };
    if (touch) document.ontouchend = null;

    vm.runInNewContext(doorScript[2], {
        document,
        navigator: { userAgent: ua },
        location: { hostname: 'beanpool.org' },
        window: {},
    });

    return { href: btnEl.href, hidden: browserEl.hidden };
}

const CHECK_LANGS = ['en', 'de', 'es'];

test('on a computer (desktop UA), Try it now goes straight to global.beanpool.org with the page lang and the browser line is hidden', () => {
    for (const lang of CHECK_LANGS) {
        for (const ua of [UA.mac, UA.windows]) {
            // Home page
            const home = visitDoor1({ pageFile: 'index.html', lang, ua });
            assert.equal(home.href, lang === 'en' ? 'https://global.beanpool.org' : `https://global.beanpool.org/?lang=${lang}`, `${lang}/index.html on ${ua}: button goes straight to global community`);
            assert.equal(home.hidden, true, `${lang}/index.html on ${ua}: browser line is hidden`);

            // 404 page
            const notFound = visitDoor1({ pageFile: '404.html', lang, ua });
            assert.equal(notFound.href, lang === 'en' ? 'https://global.beanpool.org' : `https://global.beanpool.org/?lang=${lang}`, `${lang}/404.html on ${ua}: button goes straight to global community`);
            assert.equal(notFound.hidden, true, `${lang}/404.html on ${ua}: browser line is hidden`);
        }
    }
});

test('on phone user agents (Android and iPhone), Try it now stays "global" and the browser line is shown', () => {
    for (const lang of CHECK_LANGS) {
        for (const visitor of [{ ua: UA.android }, { ua: UA.iphone }, { ua: UA.mac, touch: true }]) {
            // Home page
            const home = visitDoor1({ pageFile: 'index.html', lang, ua: visitor.ua, touch: visitor.touch });
            assert.equal(home.href, 'global', `${lang}/index.html on ${visitor.ua}: button keeps /global for phone`);
            assert.equal(home.hidden, false, `${lang}/index.html on ${visitor.ua}: browser line is shown`);

            // 404 page
            const notFound = visitDoor1({ pageFile: '404.html', lang, ua: visitor.ua, touch: visitor.touch });
            assert.equal(notFound.href, lang === 'en' ? '/global' : `/${lang}/global`, `${lang}/404.html on ${visitor.ua}: button keeps /global for phone`);
            assert.equal(notFound.hidden, false, `${lang}/404.html on ${visitor.ua}: browser line is shown`);
        }
    }
});

test('with no script, Try it now is "global" and the browser line is shown', () => {
    for (const lang of CHECK_LANGS) {
        const home = visitDoor1({ pageFile: 'index.html', lang, noScript: true });
        assert.equal(home.href, 'global', `${lang}/index.html with no script: button is global`);
        assert.equal(home.hidden, false, `${lang}/index.html with no script: browser line is shown`);

        const notFound = visitDoor1({ pageFile: '404.html', lang, noScript: true });
        assert.equal(notFound.href, lang === 'en' ? '/global' : `/${lang}/global`, `${lang}/404.html with no script: button is global`);
        assert.equal(notFound.hidden, false, `${lang}/404.html with no script: browser line is shown`);
    }
});

test('home and 404 pages use the same device detection logic as global.html', () => {
    assert.match(SCRIPT, /var\s+isIOS\s*=\s*\/iphone\|ipad\|ipod\/i\.test\(ua\)\s*\|\|\s*\(\/Macintosh\/\.test\(ua\)\s*&&\s*'ontouchend'\s+in\s+document\);/);
    assert.match(SCRIPT, /var\s+isAndroid\s*=\s*!isIOS\s*&&\s*\/android\/i\.test\(ua\);/);

    for (const file of ['index.html', '404.html']) {
        const page = fs.readFileSync(path.join(SITE, file), 'utf8');
        assert.match(page, /var\s+isIOS\s*=\s*\/iphone\|ipad\|ipod\/i\.test\(ua\)\s*\|\|\s*\(\/Macintosh\/\.test\(ua\)\s*&&\s*'ontouchend'\s+in\s+document\);/, `${file} has identical isIOS check`);
        assert.match(page, /var\s+isAndroid\s*=\s*!isIOS\s*&&\s*\/android\/i\.test\(ua\);/, `${file} has identical isAndroid check`);
    }
});
