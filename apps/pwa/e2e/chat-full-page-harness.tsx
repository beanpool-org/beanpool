/**
 * The real App, for e2e/chat-full-page-shots.mjs: this browser is given a test's account (a fixed seed, never a member's)
 * and the app is drawn as main.tsx draws it. Nothing here talks to a node: the driver answers /api.
 */
import { createRoot } from 'react-dom/client';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { toEd25519Pkcs8 } from '@beanpool/core';
import { App } from '../src/App';
import { importIdentity } from '../src/lib/identity';
import '../src/index.css';

const SEED = new Uint8Array(32).fill(7);
void importIdentity({
    publicKey: bytesToHex(ed25519.getPublicKey(SEED)),
    privateKey: bytesToHex(toEd25519Pkcs8(SEED)),
    callsign: 'Alice',
    createdAt: '2026-01-01T00:00:00.000Z',
}).then(() => createRoot(document.getElementById('root')!).render(<App />));
