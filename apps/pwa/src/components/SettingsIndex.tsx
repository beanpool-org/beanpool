/**
 * The two parts of Settings' frame (pages/SettingsPage.tsx): a row of the index, and the page a row opens. A row is the
 * section's own heading over one line naming what is in it, which ends in "…" where it does not fit; the page starts at that
 * heading and ends in the same Back as every other page in Settings.
 */
import type { ReactNode } from 'react';
import { t } from '@beanpool/core';
import type { SettingsSection } from '../lib/settings-sections';

export function SettingsIndexRow({ section, icon, title, inside, onOpen }: {
    section: SettingsSection; icon: string; title: string;
    /** The section's first rows, by their own names, already in the member's language. */
    inside: readonly string[];
    onOpen: (section: SettingsSection) => void;
}) {
    return (
        <button
            type="button"
            data-testid={`settings-index-${section}`}
            onClick={() => onOpen(section)}
            className="w-full min-h-[52px] px-[12px] py-[6px] flex items-center gap-[10px] text-left bg-transparent border-none cursor-pointer text-nature-900 dark:text-white hover:bg-nature-50 dark:hover:bg-nature-800 transition-colors"
        >
            <span className="text-xl" aria-hidden="true">{icon}</span>
            <span className="flex-1 min-w-0">
                <span className="block text-sm leading-tight font-bold break-words">{title}</span>
                <span className="block truncate text-xs font-normal text-nature-600 dark:text-nature-300">{inside.join(' · ')}</span>
            </span>
            <span aria-hidden="true" className="text-nature-400 dark:text-nature-300">›</span>
        </button>
    );
}

export function SettingsSectionPage({ section, title, onBack, children }: {
    section: SettingsSection;
    /** Absent where what is inside has this heading of its own. */
    title?: string;
    onBack: () => void; children: ReactNode;
}) {
    return (
        <div data-testid={`settings-section-${section}`}>
            {title && <h3 className="m-0 mb-2 px-1 text-lg font-bold text-nature-950 dark:text-white [overflow-wrap:anywhere]">{title}</h3>}
            {children}
            <button
                type="button"
                onClick={onBack}
                className="mt-4 w-full min-h-[44px] py-3 rounded-xl font-semibold bg-oat-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 border-none cursor-pointer hover:bg-oat-200 dark:hover:bg-nature-700 dark:hover:text-white transition-colors text-sm"
            >
                {t('← Back to Settings')}
            </button>
        </div>
    );
}
