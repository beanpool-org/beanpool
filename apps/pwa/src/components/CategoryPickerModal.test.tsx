import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import React from 'react';
import { MARKET_CATEGORIES } from '@beanpool/core';
import { backToEnglish, showIn, xx } from '../words-xx.test-support';
import { CategoryPickerModal } from './CategoryPickerModal';
import { FIT_MIN_SCALE } from '../lib/fit-words';

describe('CategoryPickerModal Component', () => {
    it('is a panel in the page, not a sheet over it, and Escape closes it (SM1, 27 Dec 2026)', () => {
        const handleClose = vi.fn();
        render(<CategoryPickerModal visible={true} selected="food" onSelect={vi.fn()} onClose={handleClose} />);

        expect(screen.queryByRole('dialog')).toBeNull();
        const panel = screen.getByRole('group', { name: 'Category' });
        expect(panel.className).not.toMatch(/\bfixed\b/);
        // It stops above the bottom bar and scrolls inside.
        expect(panel.className).toMatch(/\boverflow-y-auto\b/);
        expect(panel.style.maxHeight).toContain('var(--bottom-nav-offset');
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(handleClose).toHaveBeenCalledTimes(1);
    });

    it('renders category buttons with correct aria-pressed states and hidden emojis', () => {
        const handleClose = vi.fn();
        const handleSelect = vi.fn();

        const { container } = render(
            <CategoryPickerModal
                visible={true}
                selected="food"
                onSelect={handleSelect}
                onClose={handleClose}
            />
        );

        const foodBtn = screen.getByRole('button', { name: /Food/i });
        const servicesBtn = screen.getByRole('button', { name: /Services/i });

        expect(foodBtn).toHaveAttribute('aria-pressed', 'true');
        expect(servicesBtn).toHaveAttribute('aria-pressed', 'false');

        const hiddenEmojis = container.querySelectorAll('span[aria-hidden="true"]');
        expect(hiddenEmojis.length).toBeGreaterThan(0);
    });

    it('triggers onSelect and onClose when a category button is clicked', () => {
        const handleClose = vi.fn();
        const handleSelect = vi.fn();

        render(
            <CategoryPickerModal
                visible={true}
                selected="all"
                onSelect={handleSelect}
                onClose={handleClose}
            />
        );

        const toolsBtn = screen.getByRole('button', { name: /Tools/i });
        fireEvent.click(toolsBtn);

        expect(handleSelect).toHaveBeenCalledWith('tools');
        expect(handleClose).toHaveBeenCalledTimes(1);
    });
});

describe('CategoryPickerModal reads the one category list', () => {
    afterEach(async () => { cleanup(); await backToEnglish(); });

    it('shows All and all 17 categories, Mindset among them', () => {
        render(<CategoryPickerModal visible selected="all" onSelect={() => {}} onClose={() => {}} />);
        expect(screen.getByRole('button', { name: /Mindset/ })).toBeInTheDocument();
        expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(MARKET_CATEGORIES.length);
    });

    it('names each tile in the member\'s language', async () => {
        await showIn('xx');
        render(<CategoryPickerModal visible selected="all" onSelect={() => {}} onClose={() => {}} />);
        expect(screen.queryByText('Food')).toBeNull();
        expect(screen.getByText(xx('Food'))).toBeInTheDocument();
    });

    it('fits the names again when the language changes while the tiles are open, with no resize', async () => {
        // jsdom has no layout: a name is as wide as its letters times its scale, in a tile with room for ten.
        const scaleOf = (el: HTMLElement) => Number(el.style.getPropertyValue('--fit-scale') || 1);
        const width = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return (this.textContent ?? '').length * scaleOf(this); });
        const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(10);
        try {
            const view = render(<CategoryPickerModal visible selected="all" onSelect={() => {}} onClose={() => {}} />);
            const label = () => view.container.querySelector<HTMLElement>('[data-category="education"] [data-tile-label]')!;
            expect(scaleOf(label())).toBe(1);
            await showIn('xx');
            view.rerender(<CategoryPickerModal visible selected="all" onSelect={() => {}} onClose={() => {}} />);
            expect(label().textContent!.length).toBeGreaterThan(10);
            expect(scaleOf(label())).toBeLessThan(1);
            expect(scaleOf(label())).toBeGreaterThanOrEqual(FIT_MIN_SCALE);
        } finally { width.mockRestore(); room.mockRestore(); }
    });
});
