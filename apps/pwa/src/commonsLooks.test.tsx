/**
 * The web's Commons follows the member's look (looks and colour roles, slice S2; Marty, 27 Dec 2026). Its screens were
 * drawn dark in every look, so in Light white cards sat beside dark slabs and pale words.
 *
 * A class that paints a dark ground, pale words or a dark edge is allowed only behind `dark:`. The class check
 * (e2e/dark-class-check.mjs) holds the words to AA; it can't see a bar with no words on it, so those are worked here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { brandColours, brandGrounds, contrastRatio } from '@beanpool/core/brand-colours';
import { DecideSection } from './components/DecideSection';
import { EnterpriseCard } from './components/EnterpriseCard';
import { CommonsInfoModal } from './components/CommonsInfoModal';

vi.mock('./lib/api', () => ({ castDecisionVote: vi.fn(), replyToRemovalCase: vi.fn(), reportRemovalCase: vi.fn() }));

const SCREENS = [
    'pages/ProjectsPage.tsx', 'components/DecideSection.tsx', 'components/ProposeDecisionModal.tsx',
    'components/JuryPanel.tsx', 'components/EnterpriseCard.tsx', 'components/CommonsInfoModal.tsx',
];
const read = (file: string) => fs.readFileSync(path.join(__dirname, file), 'utf8');

/** Dark in every look unless `dark:` leads it: a slab or field ground, white or pale words, a dark edge. */
const DARK_ONLY = /^(?:(?:hover|focus|group-hover|file|hover:file|sm):)*(?:bg-nature-(?:700|800|900|950)(?:\/\d+)?|text-white|text-nature-(?:200|300|400|500)|border-nature-(?:700|800)(?:\/\d+)?)$/;

describe('the Commons screens name no dark-only colour', () => {
    it.each(SCREENS)('%s', (file) => {
        const found = read(file).split('\n').flatMap((line, i) => line.split(/[\s'"`{}]+/)
            .filter((token) => DARK_ONLY.test(token)).map((token) => `${i + 1}: ${token}`));
        expect(found).toEqual([]);
    });

    it('the rule can fail: it sees each shape, and lets the dark looks say it', () => {
        for (const cls of ['bg-nature-900', 'bg-nature-800/40', 'text-white', 'hover:text-white', 'text-nature-400', 'border-nature-800', 'file:bg-nature-800']) {
            expect(DARK_ONLY.test(cls), cls).toBe(true);
            expect(DARK_ONLY.test(`dark:${cls}`), `dark:${cls}`).toBe(false);
        }
    });

    it('no small words are faded: a quiet line is a quieter ink, which the class check can measure', () => {
        const faded = (line: string) => /\btext-(?:\[\d+px\]|xs|sm)(?=[\s"'`])/.test(line) && /(?:^|[\s"'`])opacity-\d/.test(line);
        expect(faded('className="text-[10px] font-normal opacity-80"')).toBe(true);
        expect(faded('className="text-xs disabled:opacity-50"')).toBe(false);
        expect(SCREENS.flatMap((file) => read(file).split('\n').flatMap((line, i) => (faded(line) ? [`${file}:${i + 1}`] : [])))).toEqual([]);
    });

    it("the info sheet types no word colour of its own: every one is a class that follows the look", () => {
        // The tier table's own `color` is the dark looks' bright one, read only through `dark:` (--rate).
        const drawn = read('components/CommonsInfoModal.tsx').replace(/const BRACKETS = \[[\s\S]*?\n\];/, '');
        expect(drawn).not.toMatch(/\bcolor: (?:'#|b\.color|activeTab)/);
    });

    it('"+ Start something" is the call to action, not the sage that read as switched off', () => {
        const page = read('pages/ProjectsPage.tsx');
        const button = page.slice(page.indexOf('ref={startButtonRef}'), page.indexOf("{t('Start something')}"));
        expect(button).toContain('bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on');
    });
});

/** The colour a bar's class draws in Light: the grey ramp or a library role. Anything else is not one of the Commons'. */
function lightColour(el: Element): string {
    const token = el.className.split(/\s+/).find((c) => /^bg-(?:nature-\d+|bp-[\w-]+)$/.test(c));
    if (!token) throw new Error(`no Light ground in "${el.className}"`);
    const ramp = /^bg-nature-(\d+)$/.exec(token);
    if (ramp) return brandGrounds('light').web.ramp[ramp[1] as '200'];
    const c = brandColours('light') as any;
    const [a, b, d] = token.slice('bg-bp-'.length).split('-');
    const role = d ? c[a][b][d] : c[a][b];
    if (typeof role !== 'string') throw new Error(`${token} is not a role`);
    return role;
}

/** A mark with no words needs 3:1 on what it sits on. */
function expectBarReads(fill: Element) {
    expect(contrastRatio(lightColour(fill), lightColour(fill.parentElement!)), `${fill.className} on ${fill.parentElement!.className}`).toBeGreaterThanOrEqual(3);
}

describe('in Light, a bar shows on its track', () => {
    const tally = (quorumMet: boolean, passed: boolean) => ({
        status: 'open', totalVoters: 4, electorate: 20, quorumRatio: 0.3, quorumRequired: 6, quorumMet,
        yesWeight: 3, noWeight: 1, totalWeight: 4, supportRatio: 0.75, thresholdRequired: 0.6, passed,
    });
    const decision = (id: string, met: boolean): any => ({
        id, authorPubkey: 'x', title: id, description: 'd', touches: 'member', effect: 'freeze_credit', subject: 's', params: null,
        franchise: '1m1v', status: 'open', closesAt: '2099-01-01T00:00:00.000Z', opensAt: '2026-09-18T00:00:00.000Z', myVote: null, tally: tally(met, met),
    });

    it('turnout and support, both before and after they are reached', () => {
        render(<DecideSection decisions={[decision('a', false), decision('b', true)]} identity={null} commonsBalance={0}
            onRefresh={async () => {}} onOpenPropose={() => {}} canPropose hasOpenDecision={false} activeView="open" onChangeView={() => {}} />);
        const bars = screen.getAllByRole('progressbar');
        expect(bars).toHaveLength(4);
        for (const bar of bars) expectBarReads(bar.firstElementChild!);
    });

    it("a project's funding", () => {
        for (const currentAmount_c of [2000, 50000]) {
            const { container, unmount } = render(<EnterpriseCard treasury={{ publicKey: 'p', name: 'Shed', balance_c: 0, lifecycle: 'bounded', goalAmount_c: 50000, currentAmount_c } as any} />);
            expectBarReads(container.querySelector('[style*="width"]')!);
            unmount();
        }
    });

    it('the circulation fee tiers', () => {
        render(<CommonsInfoModal isOpen onClose={() => {}} />);
        fireEvent.click(screen.getByRole('tab', { name: /Circulation Fees/ }));
        const bars = document.querySelectorAll('[style*="width"]');
        expect(bars).toHaveLength(5);
        for (const bar of bars) expectBarReads(bar);
    });
});
