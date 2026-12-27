/**
 * "Key code" in a direct message's ⋮ menu on the web, read only (DESIGN-dm-key-signal-model §5, slice S3). The phone's DM menu
 * has it too (slice S1), where a member can mark the person as verified.
 *
 * The web keeps no record of anyone's key, so this shows the code of the key the community lists for the other person
 * (lib/dm-lock dmListedPeer: the key every line leaves this browser sealed to) and says plainly that the browser doesn't
 * remember it. It never shows "verified" as a state and writes nothing: no key, no code, no mark, anywhere.
 */
import type { ReactNode } from 'react';
import { t } from '@beanpool/core';
import { KeyCodeBox } from './KeyCode';
import { keyCodeOf, keyCodeSpoken } from '../lib/key-code';

/**
 * `peerName`: as the chat shows it, or null when it isn't known (the sentences' unknown-name twins). `peerKey`: the one key
 * the chat's listing names for the other person, or null when it names none or several.
 */
export function DmKeyCodeView({ peerName, peerKey }: { peerName: string | null; peerKey: string | null }): ReactNode {
    const name = peerName?.trim() || null;
    const code = keyCodeOf(peerKey);
    if (!code) {
        return (
            <p data-testid="dm-key-code-none" className="m-0 pt-1 text-sm text-nature-700 dark:text-nature-200 leading-relaxed">
                {t('There is no key code to show for this chat yet.')}
            </p>
        );
    }
    return (
        <div data-testid="dm-key-code" className="flex flex-col pt-1">
            <h3 className="m-0 text-sm font-bold text-nature-950 dark:text-white break-words">
                {name ? t("{name}'s key code", { name }) : t("This chat's key code")}
            </h3>
            <KeyCodeBox
                code={code}
                label={t('Key code: {code}', { code: keyCodeSpoken(code) })}
                testId="dm-key-code-digits"
            />
            <p className="m-0 mt-3 text-sm text-nature-700 dark:text-nature-200 leading-relaxed">
                {name
                    ? t("This browser doesn't remember key codes. The phone app can mark {name} as verified and ask you if the code changes.", { name })
                    : t("This browser doesn't remember key codes. The phone app can mark this person as verified and ask you if the code changes.")}
            </p>
        </div>
    );
}
