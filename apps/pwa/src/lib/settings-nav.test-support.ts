/** Settings as a member walks it in a test: its index lists the sections, and a section's rows are drawn once it is opened. */
import { fireEvent, screen } from '@testing-library/react';
import type { SettingsSection } from './settings-sections';

export const openSettingsSection = (section: SettingsSection) => { fireEvent.click(screen.getByTestId(`settings-index-${section}`)); };
/** From a page or a section, one step back: the button each of them ends in. */
export const backInSettings = () => { fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' })); };
