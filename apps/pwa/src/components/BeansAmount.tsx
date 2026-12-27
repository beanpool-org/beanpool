/**
 * An amount on a card, a row or a tile: a number and the word, always (money words §2.2). The word is core's, so it has its
 * plural form, its unit ("Beans an hour") and its place in each language's order, and it is drawn small beside the number. No
 * picture stands for the unit. The phone's is components/CurrencyDisplay.
 */
import { amountParts, beansAmount, beansPriceWords, isHundredths, isPriceUnit, t } from '@beanpool/core';

interface Props {
    /** Whole hundredths of a Bean. Anything else is drawn as `unknown`, beside the word. */
    amount_c: number | null | undefined;
    /** The direction of Beans moving: "+" or the true minus "−". A zero never wears one. */
    sign?: '+' | '−' | '';
    /** A listing's price unit: the words then say the rate, "Beans an hour". */
    per?: string | null;
    /** Core's words for this figure where they are a phrase of their own ("300 Beans each"), drawn with the word small too. */
    words?: string;
    /** The figure where there is none to write: "?" on a listing without a price, "—" where nothing has been read. */
    unknown?: string;
    className?: string;
    testId?: string;
}

/** Small beside a large figure, never under 11px, and never larger than the figure's own text. */
const WORD = '[font-size:min(1em,max(11px,0.6em))] font-semibold';

export function BeansAmount({ amount_c, sign = '', per, words: given, unknown = '—', className, testId }: Props) {
    if (!isHundredths(amount_c)) {
        return <span className={className} data-testid={testId}>{unknown} <span className={WORD} data-amount-word>{t('Beans')}</span></span>;
    }
    const words = given ?? (amount_c !== 0 && isPriceUnit(per) && per !== 'fixed' ? beansPriceWords({ price_c: amount_c, per }) : beansAmount(amount_c));
    const { before, figure, after } = amountParts(amount_c, words);
    return (
        <span className={className} data-testid={testId}>
            {before && <span className={WORD} data-amount-word>{before}</span>}
            {amount_c !== 0 && sign}{figure}
            {after && <span className={WORD} data-amount-word>{after}</span>}
        </span>
    );
}
