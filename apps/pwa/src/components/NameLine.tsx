/**
 * The line under a profile name box (core memberNameLine; sweep B20): what the node would refuse in the name, said as an
 * alert, or whether the community says it is free, said quietly. Nothing is drawn when there is nothing to say. Edit
 * profile and the profile wizard both draw it, as the phone's Settings and wizard draw theirs.
 */
import type { MemberNameLine } from '@beanpool/core';

const INK: Record<MemberNameLine['tone'], string> = {
    refused: 'text-bp-ink-danger',
    ok: 'text-bp-ink-success',
    quiet: 'text-nature-600 dark:text-nature-300',
};

export function NameLine({ id, line }: { id: string; line: MemberNameLine | null }) {
    if (!line) return null;
    return (
        <p id={id} data-testid="name-line" role={line.tone === 'refused' ? 'alert' : 'status'} className={`m-0 mt-2 text-sm font-semibold break-words ${INK[line.tone]}`}>
            {line.text}
        </p>
    );
}
