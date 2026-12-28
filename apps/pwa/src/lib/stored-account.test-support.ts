/**
 * For tests only: the account as this browser's store keeps it, its 12 words with it. The app's own reader never hands the words
 * out (identity.ts withoutWords); a test that checks what was kept reads them as a screen does, at a tap (getMnemonic).
 */
import { getMnemonic, loadIdentity, type BeanPoolIdentity } from './identity';

export async function storedAccount(): Promise<BeanPoolIdentity | null> {
    const account = await loadIdentity();
    if (!account) return null;
    const { hasWords: _flag, ...kept } = account;
    const mnemonic = await getMnemonic(account);
    return mnemonic ? { ...kept, mnemonic } : kept;
}
