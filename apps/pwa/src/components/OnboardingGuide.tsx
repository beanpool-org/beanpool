import { t } from '@beanpool/core';
import { BoldWords } from './BoldWords';

/**
 * The "how BeanPool works" guide cards. Shared so first-run onboarding and the
 * re-runnable profile setup show identical content — edit the explanation here.
 *
 * In the member's language, with the welcome page's own sentences (pages/WelcomePage.tsx, words S2), so one translation
 * serves both. The emoji stay hidden from screen readers, outside the words; a bold part sits inside its sentence
 * (BoldWords), or is a whole sentence of its own.
 */
export function OnboardingGuide() {
    return (
        <div className="text-left space-y-4">
            {/* Card 1: Energy Exchange */}
            <div className="p-4 rounded-xl border border-nature-200 dark:border-nature-800 bg-nature-50/50 dark:bg-nature-950/50">
                <h4 className="font-bold text-sm mb-1 text-nature-950 dark:text-oat-50">
                    <span aria-hidden="true">⚡ </span>{t('Energy Exchange Marketplace')}
                </h4>
                <p className="text-xs text-nature-600 dark:text-nature-400 leading-relaxed">
                    {t('BeanPool runs on cooperation, not accumulation. The goal is to keep energy flowing.')}
                </p>
                <div className="mt-3 p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 text-xs leading-normal">
                    <span aria-hidden="true">🟢 </span><strong>{t('The best place to be is zero (0 Beans).')}</strong> <>{t('This means you have given as much value to your community as you have received from it.')}</>
                </div>
                <div className="mt-3 p-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 text-xs leading-normal">
                    {/* The one credit rule (DESIGN-credit-unlock-offer-fable.md §2.1, D1): only credit someone gave you waits for a first Offer. */}
                    <span aria-hidden="true">🫘 </span><strong>{t('Share one thing you could offer.')}</strong> <>{t('When someone gives you credit, your first Offer opens it. Beans you hold are always yours to spend.')}</>
                </div>
            </div>

            {/* Card 2: The Ledger Rules */}
            <div className="p-4 rounded-xl border border-nature-200 dark:border-nature-800 bg-nature-50/50 dark:bg-nature-950/50 space-y-4">
                <h4 className="font-bold text-sm text-nature-950 dark:text-oat-50">
                    <span aria-hidden="true">🪙 </span>{t('The Mutual Credit Ledger')}
                </h4>

                <div className="flex gap-3 items-start">
                    <span className="text-lg leading-none" aria-hidden="true">🤝</span>
                    <div>
                        <h5 className="font-bold text-xs text-nature-900 dark:text-nature-300">{t('Trust-Backed Credit')}</h5>
                        <p className="text-[11px] text-nature-500 dark:text-nature-400 leading-relaxed">
                            {t('Everyone starts with a 0 Bean limit. Complete your first real marketplace trade and your community credit line opens — then it deepens steadily with the value you trade and the people you trade with, up to -2000 Beans. No interest, no bank fees.')}
                        </p>
                    </div>
                </div>

                <div className="flex gap-3 items-start border-t border-nature-100 dark:border-nature-900 pt-3">
                    <span className="text-lg leading-none" aria-hidden="true">🌾</span>
                    <div>
                        <h5 className="font-bold text-xs text-nature-900 dark:text-nature-300">{t('Community Commons Pool')}</h5>
                        <p className="text-[11px] text-nature-500 dark:text-nature-400 leading-relaxed">
                            {t('Positive balances above 200 Beans contribute 1.0% to 2.5% monthly across progressive brackets (the first 200 is fee-free). This prevents hoarding and circulates surplus to fund the Community Commons.')}
                        </p>
                    </div>
                </div>

                <div className="flex gap-3 items-start border-t border-nature-100 dark:border-nature-900 pt-3">
                    <span className="text-lg leading-none" aria-hidden="true">⏱️</span>
                    <div>
                        <h5 className="font-bold text-xs text-nature-900 dark:text-nature-300">{t('Reference Rate')}</h5>
                        <p className="text-[11px] text-nature-500 dark:text-nature-400 leading-relaxed">
                            {t('40 Beans represents roughly 1 hour of community service or time, helping you easily value what you offer or need.')}
                        </p>
                    </div>
                </div>
            </div>

            {/* Card 3: Safe Handshake Held in Trust */}
            <div className="p-4 rounded-xl border border-nature-200 dark:border-nature-800 bg-nature-50/50 dark:bg-nature-950/50">
                <h4 className="font-bold text-sm mb-1 text-nature-950 dark:text-oat-50">
                    <span aria-hidden="true">🔒 </span>{t('Held in Trust')}
                </h4>
                <p className="text-xs text-nature-600 dark:text-nature-400 leading-relaxed">
                    {t('To ensure fairness, when you accept an offer or request a job, your credits are safely held in a temporary Trust Wallet. They are only released to the provider once you confirm delivery.')}
                </p>
            </div>

            {/* Card 4: Where to Start */}
            <div className="p-4 rounded-xl border border-nature-200 dark:border-nature-800 bg-nature-50/50 dark:bg-nature-950/50 space-y-2">
                <h4 className="font-bold text-sm text-nature-950 dark:text-oat-50">
                    <span aria-hidden="true">🚀 </span>{t('Where to Start?')}
                </h4>
                <p className="text-xs text-nature-600 dark:text-nature-400 leading-relaxed">
                    <span aria-hidden="true">📍 </span><BoldWords text={t('Explore the **Map** to find offers (green) and needs (orange) near you.')} />
                </p>
                <p className="text-xs text-nature-600 dark:text-nature-400 leading-relaxed">
                    <span aria-hidden="true">💬 </span><BoldWords text={t('Tap **Message** on any post to chat securely (E2E encrypted) with neighbors.')} />
                </p>
                <p className="text-xs text-nature-600 dark:text-nature-400 leading-relaxed">
                    <span aria-hidden="true">➕ </span><BoldWords text={t('Click **Post** to list what you need or what you can offer to the community.')} />
                </p>
                <p className="text-xs text-nature-600 dark:text-nature-400 leading-relaxed">
                    <span aria-hidden="true">💳 </span><BoldWords text={t('Use the **Ledger** tab to send credits to neighbors instantly.')} />
                </p>
            </div>
        </div>
    );
}

export default OnboardingGuide;
