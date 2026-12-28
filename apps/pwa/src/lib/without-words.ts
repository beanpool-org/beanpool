import type { BeanPoolIdentity } from './identity';

/**
 * The account without its 12 words, and whether the store has them: how lib/identity.ts's readers hand it out, and how App keeps one
 * that was just made or brought back. The words then come from the store only at the tap that asks for them (getMnemonic there),
 * so no page holds them before.
 */
export function withoutWords(account: BeanPoolIdentity): BeanPoolIdentity {
    const { mnemonic, ...rest } = account;
    return mnemonic?.length ? { ...rest, hasWords: true } : rest;
}
