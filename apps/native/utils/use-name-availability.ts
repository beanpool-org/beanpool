/**
 * Whether the community says the profile name being typed is free (sweep B20, P28): Settings' Edit Profile asks it as the
 * member types, as the profile wizard does, and as the web's Edit profile and wizard do (apps/pwa/src/lib/
 * use-name-availability.ts). Asked once the field rests, only for a name that differs from the one held and that the
 * node would not refuse anyway (core memberNameToCheck), and signed by the member's key, so their own name reads as theirs
 * (utils/callsign-suggest.ts checkCallsignAvailable). The screen draws the answer with core memberNameLine, which never
 * holds back a save while a check is out or could not answer.
 */
import { useEffect, useState } from 'react';
import { memberNameToCheck, type NameAvailability } from '@beanpool/core';
import { checkCallsignAvailable } from './callsign-suggest';
import type { BeanPoolIdentity } from './identity';

/** How long the name field rests before its name is asked about, as the profile wizard waits. */
export const NAME_CHECK_DEBOUNCE_MS = 400;

export function useNameAvailability(
    typed: string,
    held: string | null | undefined,
    signer: BeanPoolIdentity | null | undefined,
    asking = true,
): NameAvailability | null {
    const name = asking ? memberNameToCheck(typed, held) : null;
    const [answer, setAnswer] = useState<{ name: string; availability: NameAvailability } | null>(null);
    useEffect(() => {
        if (!name) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            void checkCallsignAvailable(name, undefined, { signer: signer ?? undefined }).then((status) => {
                // 'too_short' is said before anything is asked (core memberNameLine): from the node it is no answer.
                const availability: NameAvailability = status === 'available' || status === 'taken' ? status : 'unknown';
                if (!cancelled) setAnswer({ name, availability });
            });
        }, NAME_CHECK_DEBOUNCE_MS);
        return () => { cancelled = true; clearTimeout(timer); };
        // The key, not the object: a parent that draws a new identity object with the same key asks nothing again.
    }, [name, signer?.publicKey]);
    if (!name) return null;
    // An answer about another name (the one typed before) is no answer about this one.
    return answer?.name === name ? answer.availability : 'checking';
}
