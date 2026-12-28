/**
 * Settings → Your way back in, the sign-in's block (G11-c, and recovery seal S3's line under a connected sign-in),
 * rendered on its own so signin-recovery-check.mjs can measure it at 320px with 1.3x text: the real SignInRecoveryLine
 * inside the Settings page's own column and card (SettingsPage.tsx: p-4, max-w-3xl, the screen's white card), connected with one sign-in,
 * with the longest list of names, and not connected. No node: the line takes the node's answer as a prop. With the
 * words, the longest the sentence gets (a browser without them drops its last sentence); and without them, connected
 * and not, as a browser restored from a sign-in copy that carried none reads it. And connected at global.beanpool.org,
 * with the two lines on putting the same account on a phone (W1, lib/global-entry.ts phoneLaterLines).
 */
import { createRoot } from 'react-dom/client';
import { SignInRecoveryLine } from '../src/components/SignInRecoveryLine';
import { phoneLaterLines } from '../src/lib/global-entry';
import '../src/index.css';

createRoot(document.getElementById('root')!).render(
    <div className="flex justify-center p-4 min-h-screen page-surface">
        <div className="max-w-3xl w-full mt-2">
            <div className="space-y-6 bg-white dark:bg-nature-900 rounded-2xl p-4 border border-nature-200 dark:border-nature-800">
                <div data-testid="case-one"><SignInRecoveryLine enrolled={['google']} hasWords /></div>
                <div data-testid="case-many"><SignInRecoveryLine enrolled={['google', 'apple', 'facebook']} hasWords /></div>
                <div data-testid="case-none"><SignInRecoveryLine enrolled={[]} hasWords /></div>
                <div data-testid="case-one-nowords"><SignInRecoveryLine enrolled={['google']} hasWords={false} /></div>
                <div data-testid="case-none-nowords"><SignInRecoveryLine enrolled={[]} hasWords={false} /></div>
                <div data-testid="case-phone">
                    <SignInRecoveryLine enrolled={['google']} hasWords
                        phoneLater={phoneLaterLines({ where: 'settings', appsGlobal: true, host: 'global.beanpool.org', signIns: 'Google' })} />
                </div>
            </div>
        </div>
    </div>,
);
