/**
 * The words of the pill between two days of a chat, the same on both apps (DESIGN-chat-whatsapp-2612-fable.md §5.1,
 * slice CH3): "Today", "Yesterday", then core's "Fri 27 Nov", in the member's language. A day of another year says which
 * ("Fri 27 Nov 2025"), or last November reads as this one.
 */
import { formatDate, t } from './words.js';

export function chatDayLabel(d: Date, now: Date = new Date()): string {
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    if (d.toDateString() === now.toDateString()) return t('Today');
    if (d.toDateString() === yesterday.toDateString()) return t('Yesterday');
    return formatDate(d, d.getFullYear() === now.getFullYear() ? 'weekday-day-month' : 'weekday-day-month-year');
}
