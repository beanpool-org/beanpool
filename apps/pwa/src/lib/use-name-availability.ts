/**
 * Whether the community says the profile name being typed is free (sweep B20, P28: the phone said so as you typed, the
 * web only once a save failed). Asked once the field rests (NAME_CHECK_DEBOUNCE_MS), only for a name that differs from
 * the one held and that the node would not refuse anyway (core memberNameToCheck), and signed by the member's key, so
 * their own name reads as theirs (lib/web-join.ts checkCallsign). The screen draws the answer with core memberNameLine,
 * which never holds back a save while a check is out or could not answer.
 *
 * The second value is for a save the node refused with a 409 (someone took the name after the check said it was free,
 * review of #3460): the "✓ Available" said about that name is forgotten, the name reads as taken (so Next and Save wait),
 * and it is asked about again. Only an answer to a check asked after the refusal can say it is free again; one that
 * cannot answer leaves the node's word standing.
 */
import { useCallback, useEffect, useState } from 'react';
import { memberNameToCheck, type NameAvailability } from '@beanpool/core';
import { checkCallsign, NAME_CHECK_DEBOUNCE_MS } from './web-join';
import type { BeanPoolIdentity } from './identity';

export function useNameAvailability(
    typed: string,
    held: string | null | undefined,
    signer: BeanPoolIdentity | null,
): readonly [NameAvailability | null, (refusedName: string) => void] {
    const name = memberNameToCheck(typed, held);
    const [answer, setAnswer] = useState<{ name: string; availability: NameAvailability } | null>(null);
    // The name the node refused at a save, and how many refusals there have been (each one asks again).
    const [refused, setRefused] = useState<{ name: string; times: number } | null>(null);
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
    }, [name, signer?.publicKey, refused?.times]);
    const takenAtSave = useCallback((refusedName: string) => {
        const n = refusedName.trim();
        setAnswer((a) => (a?.name === n ? null : a));
        setRefused((r) => ({ name: n, times: (r?.times ?? 0) + 1 }));
    }, []);
    if (!name) return [null, takenAtSave];
    // An answer about another name (the one typed before) is no answer about this one.
    const said: NameAvailability = answer?.name === name ? answer.availability : 'checking';
    return [refused?.name === name && (said === 'checking' || said === 'unknown') ? 'taken' : said, takenAtSave];
}
