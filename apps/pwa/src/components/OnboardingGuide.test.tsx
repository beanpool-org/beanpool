import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { OnboardingGuide } from './OnboardingGuide';

describe('OnboardingGuide Accessibility', () => {
    it('renders all section titles correctly', () => {
        render(<OnboardingGuide />);
        expect(screen.getByRole('heading', { name: /Energy Exchange Marketplace/i })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /The Mutual Credit Ledger/i })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /Held in Trust/i })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /Where to Start\?/i })).toBeInTheDocument();
    });

    it('says the one credit rule (DESIGN-credit-unlock-offer-fable.md D1): only credit someone gave you waits for a first Offer', () => {
        const { container } = render(<OnboardingGuide />);
        expect(container).toHaveTextContent('Share one thing you could offer. When someone gives you credit, your first Offer opens it. Beans you hold are always yours to spend.');
        // The old block went everywhere: nothing says a member must list an Offer before a Need or a take-up.
        expect(container).not.toHaveTextContent(/Contributions First|before you can post Needs/);
    });

    it('hides decorative emojis from assistive technology', () => {
        const { container } = render(<OnboardingGuide />);

        const hiddenEmojis = container.querySelectorAll('[aria-hidden="true"]');
        const emojiTexts = Array.from(hiddenEmojis).map((el) => el.textContent?.trim());

        expect(emojiTexts).toContain('⚡');
        expect(emojiTexts).toContain('🟢');
        expect(emojiTexts).toContain('🫘');
        expect(emojiTexts).toContain('🪙');
        expect(emojiTexts).toContain('🤝');
        expect(emojiTexts).toContain('🌾');
        expect(emojiTexts).toContain('⏱️');
        expect(emojiTexts).toContain('🔒');
        expect(emojiTexts).toContain('🚀');
        expect(emojiTexts).toContain('📍');
        expect(emojiTexts).toContain('💬');
        expect(emojiTexts).toContain('➕');
        expect(emojiTexts).toContain('💳');
    });
});
