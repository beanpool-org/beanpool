/**
 * The How Beans work card holds the keyboard while it is open (review of #3514): Tab goes round its own controls and never
 * reaches the page behind, Escape closes it, and focus goes back to what opened it.
 */
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HowBeansSheet } from './HowBeansSheet';

function Page() {
    const [open, setOpen] = useState(false);
    return (
        <div>
            <button onClick={() => setOpen(true)}>open</button>
            {open && <HowBeansSheet deals onClose={() => setOpen(false)} onGuide={() => {}} />}
            <button>behind</button>
        </div>
    );
}

describe('How Beans work, by keyboard', () => {
    it('opens on its title, keeps Tab inside both ways, closes on Escape and gives focus back', () => {
        render(<Page />);
        const opener = screen.getByRole('button', { name: 'open' });
        opener.focus();
        fireEvent.click(opener);
        expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
        expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
        const gotIt = screen.getByTestId('how-beans-got-it');
        const more = screen.getByTestId('how-beans-more');
        // Shift+Tab straight after opening, then Tab from the last control: round the card, not to the page behind.
        fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
        expect(more).toHaveFocus();
        fireEvent.keyDown(more, { key: 'Tab' });
        expect(gotIt).toHaveFocus();
        fireEvent.keyDown(gotIt, { key: 'Tab', shiftKey: true });
        expect(more).toHaveFocus();
        fireEvent.keyDown(more, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(opener).toHaveFocus();
    });
});
