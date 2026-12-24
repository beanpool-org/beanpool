/**
 * Whether the community says the profile name being typed is free (sweep B20, P28: the phone said so as you typed, the
 * web only once a save failed). Asked once the field rests (NAME_CHECK_DEBOUNCE_MS), only for a name that differs from
 * the one held and that the node would not refuse anyway (core memberNameToCheck), and signed by the member's key, so
 * their own name reads as theirs (lib/web-join.ts checkCallsign). The screen draws the answer with core memberNameLine,
 * which never holds back a save while a check is out or could not answer.
 */
import { useEffect, useState } from 'react';
import { memberNameToCheck, type NameAvailability } from '@beanpool/core';
import { checkCallsign, NAME_CHECK_DEBOUNCE_MS } from './web-join';
import type { BeanPoolIdentity } from './identity';

export function useNameAvailability(typed: string, held: string | null | undefined, signer: BeanPoolIdentity | null): NameAvailability | null {
    const name = memberNameToCheck(typed, held);
    const [answer, setAnswer] = useState<{ name: string; availability: NameAvailability } | null>(null);
    useEffect(() => {
        if (!name) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            void checkCallsign(name, signer).then((availability) => {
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
