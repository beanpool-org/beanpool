import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a form's refusal stays on the screen. */
export const PASSING_MESSAGE_MS = 3000;

/**
 * A message that shows for three seconds and goes: what a form says when it can't be sent yet. `show('')` takes it down at
 * once. A second message gets its own full three seconds (the first one's timer no longer takes it down early), and no
 * timer outlives the screen.
 */
export function usePassingMessage(): [message: string, show: (message: string) => void] {
    const [message, setMessage] = useState('');
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const show = useCallback((next: string) => {
        clearTimeout(timer.current);
        setMessage(next);
        if (next) timer.current = setTimeout(() => setMessage(''), PASSING_MESSAGE_MS);
    }, []);
    useEffect(() => () => clearTimeout(timer.current), []);
    return [message, show];
}
