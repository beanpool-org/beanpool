// install/docker-compose.yml (the one file a host's deploy button opens) and install/setup.sh (the rented-server script).
// The compose file is a short copy of the repository's docker-compose.yml, so the two can drift; this fails when they do, or
// when the copy needs something a fresh server does not have. The real run, on a machine with no Docker, is
// .github/workflows/install.yml. Reads files only; no network.
//
//   node --test scripts/install-files.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
/** The lines that mean something: no comments, no blanks. */
const code = (text) => text.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd()).filter((l) => l.trim());
const main = code(read('docker-compose.yml'));
const hosted = code(read('install/docker-compose.yml'));
const trimmed = (lines) => lines.map((l) => l.trim());
/** The `- item` lines under `key:`. */
const list = (lines, key) => {
    const at = lines.findIndex((l) => l.trim() === `${key}:`);
    const out = [];
    for (let i = at + 1; at >= 0 && i < lines.length && /^\s*- /.test(lines[i]); i += 1) out.push(lines[i].trim().slice(2).replace(/^"|"$/g, ''));
    return out;
};

test('the one-file compose runs what docker-compose.yml runs', () => {
    for (const start of ['image:', '- NODE_OPTIONS=', '- BEANPOOL_DATA_DIR=', '- ./data:/data', '- "beanpool-node:127.0.0.1"', 'restart:', 'stop_grace_period:', 'driver:', 'max-size:', 'max-file:']) {
        const want = trimmed(main).filter((l) => l.startsWith(start));
        assert.equal(want.length, 1, `docker-compose.yml has one "${start}"`);
        assert.deepEqual(trimmed(hosted).filter((l) => l.startsWith(start)), want, `install/docker-compose.yml has the same "${start}"`);
    }
    for (const port of list(hosted, 'ports')) assert.ok(list(main, 'ports').includes(port), `docker-compose.yml publishes ${port} too`);
});

test('the one-file compose needs nothing but itself and Docker', () => {
    const text = hosted.join('\n');
    for (const bad of ['build:', 'external:', 'networks:', 'docker.sock', 'privileged:', 'network_mode:', 'cap_add:', 'pid:']) assert.ok(!text.includes(bad), `no ${bad}`);
    assert.deepEqual(list(hosted, 'ports'), ['80:8080', '443:8443'], 'the two ports phones and the certificate need, and no other');
    assert.deepEqual(list(hosted, 'volumes'), ['./data:/data'], 'one folder, the one the manual says to back up');
    assert.match(text, /env_file:\n\s+- path: \.env\n\s+required: false/, 'the manual\'s .env settings reach the server, and having none is fine');
    assert.ok(trimmed(hosted).includes('- BEANPOOL_PORTS_ON_LOOPBACK='), 'a .env can never say these open ports are on loopback');
    assert.ok(trimmed(hosted).includes('container_name: beanpool-node'), 'the name the claim line uses');
});

test('setup.sh: whole before it runs, root only, and the files it names are here', () => {
    const file = path.join(ROOT, 'install/setup.sh');
    const text = read('install/setup.sh');
    execFileSync('bash', ['-n', file]);
    const lines = code(text);
    assert.equal(lines.at(-1), 'main "$@"', 'the last line starts it, so a download cut short runs nothing');
    const url = text.match(/BEANPOOL_COMPOSE_URL:-https:\/\/raw\.githubusercontent\.com\/beanpool-org\/beanpool\/main\/([^}]+)\}/);
    assert.ok(url && fs.existsSync(path.join(ROOT, url[1])), 'the compose file it fetches is in this tree');
    assert.ok(!/\bbeanpool claim --key|claim-code\.txt["']?\s*\)|cat [^\n]*claim-code/.test(text), 'it never shows or uses the claim code');
    if (process.getuid?.() !== 0) {
        const r = spawnSync('bash', [file], { encoding: 'utf8' });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /run this as root .* Nothing was changed\./);
    }
});

// beanpool.org/start's "Deploy on Hostinger" button (Marty, 10 Dec 2026: "put it live and I'll test it out"). Hostinger fetches
// the compose file from the address in the link, so it must be this repository's main branch and this file: a branch that is
// deleted, or a path that moves, breaks the button with nothing on our side failing. The command the page gives after it must
// name the container this file makes. Every language carries the same link (website-start.test.mjs holds the blocks equal).
test('the Hostinger button on /start opens this compose file from main, and its claim names this container', () => {
    const page = read('apps/website/start.html');
    const links = [...page.matchAll(/href="(https:\/\/www\.hostinger\.com\/[^"]*)"/g)].map((m) => m[1]);
    assert.equal(links.length, 1, 'one Hostinger link');
    assert.equal(links[0], 'https://www.hostinger.com/docker-hosting?compose_url=https://raw.githubusercontent.com/beanpool-org/beanpool/main/install/docker-compose.yml');
    assert.ok(fs.existsSync(path.join(ROOT, 'install/docker-compose.yml')));
    assert.match(read('install/docker-compose.yml'), /container_name: beanpool-node\n/);
    assert.ok(page.includes('<code>docker exec -it beanpool-node beanpool claim --ip 203.0.113.7</code>'), 'the claim the page gives');
});
