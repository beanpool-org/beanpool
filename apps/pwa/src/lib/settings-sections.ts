/**
 * Settings' sections (pages/SettingsPage.tsx, design DESIGN-market-small-screens-2612-fable.md §6): the index has one row for
 * each, and each opens as its own page with the rows it has always held. In the order the index lists them.
 */
export type SettingsSection = 'style' | 'account' | 'app' | 'signs' | 'beanpool' | 'legal' | 'system' | 'leaving';

export const SETTINGS_SECTIONS: readonly SettingsSection[] = ['style', 'account', 'app', 'signs', 'beanpool', 'legal', 'system', 'leaving'];
