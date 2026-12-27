/** Where a day pill goes in a thread on the web: above the first line drawn of each day (core chatDayLabel's words). */
import { chatDayLabel } from '@beanpool/core';

/** The label to draw above a line, by its id. `lines` in the order drawn; a line with no readable time starts no day. */
export function chatDayStarts(
    lines: ReadonlyArray<{ id: string; at: string | number }>,
    now: Date = new Date(),
): Map<string, string> {
    const starts = new Map<string, string>();
    let day = '';
    for (const line of lines) {
        const at = new Date(line.at);
        if (isNaN(at.getTime())) continue;
        if (at.toDateString() === day) continue;
        day = at.toDateString();
        starts.set(line.id, chatDayLabel(at, now));
    }
    return starts;
}
