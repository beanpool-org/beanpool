import React, { useEffect, useState } from 'react';
import { Text, View, StyleSheet, StyleProp, TextStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { beansPriceWords, isPriceUnit, t, tn } from '@beanpool/core';
import { getSavedNodes } from '../utils/nodes';

export function useCurrencyString() {
    const [cType, setCType] = useState<'text' | 'image'>('image');
    const [cVal, setCVal] = useState<string>('bean');

    useEffect(() => {
        let mounted = true;
        (async () => {
            const activeUrl = await AsyncStorage.getItem('beanpool_anchor_url');
            if (activeUrl) {
                const nodes = await getSavedNodes();
                const active = nodes.find(n => n.url === activeUrl);
                if (active && mounted) {
                    if (active.currencyType) setCType(active.currencyType);
                    if (active.currencyValue) setCVal(active.currencyValue);
                }
            }
        })();
        return () => { mounted = false; };
    }, []);

    if (cType === 'image') {
        if (cVal === 'bean') return 'Beans';
        return cVal;
    }
    return cVal || 'Beans';
}

interface Props {
    /** The figure as it is written ("15", "+120", "—"). */
    amount?: number | string;
    /** The same figure in whole hundredths: it picks the word's plural form ("1 Bean", "21 боб"). */
    amount_c?: number | null;
    /** A listing's price unit: the words then say the rate, "Beans an hour" (core beansPriceWords), never "/hr". */
    per?: string | null;
    /** The word in small type beside the figure: for a small card or tile (money words §2.2, rule 5). */
    small?: boolean;
    style?: StyleProp<TextStyle>;
    hideAmount?: boolean;
    asView?: boolean;
}

/** The smallest the word is drawn beside a large figure, in dp. */
const WORD_MIN_DP = 11;

/**
 * An amount: a number and the word, always (money words §2.2). No picture stands for the unit. The word is core's, so it has
 * its plural form and its place in each language's order.
 */
export function CurrencyDisplay({ amount, amount_c, per, small = false, style, hideAmount = false, asView = false }: Props) {
    const [cType, setCType] = useState<'text' | 'image'>('image');
    const [cVal, setCVal] = useState<string>('bean');

    useEffect(() => {
        let mounted = true;
        (async () => {
            const activeUrl = await AsyncStorage.getItem('beanpool_anchor_url');
            if (activeUrl) {
                const nodes = await getSavedNodes();
                const active = nodes.find(n => n.url === activeUrl);
                if (active && mounted) {
                    if (active.currencyType) setCType(active.currencyType);
                    if (active.currencyValue) setCVal(active.currencyValue);
                }
            }
        })();
        return () => { mounted = false; };
    }, []);

    const figure = !hideAmount && amount !== undefined ? amount.toString() : '';
    // Without the hundredths only a bare "1" is known to be one.
    const count = typeof amount_c === 'number' && Number.isFinite(amount_c)
        ? Math.abs(amount_c) / 100
        : /^[+−-]?1$/.test(figure) ? 1 : 2;

    let words: string;
    if (cType === 'text' && cVal && cVal !== 'Beans') words = figure ? `${figure}\u00A0${cVal}` : cVal;
    else if (!figure) words = t('Beans');
    else if (per && per !== 'fixed' && isPriceUnit(per) && amount_c) words = beansPriceWords({ price_c: amount_c, per });
    else words = tn(count, '{n} Bean', '{n} Beans', { n: figure });

    const at = figure ? words.indexOf(figure) : -1;
    let content: React.ReactNode = words;
    if (small && at >= 0) {
        // (Render tests stand react-native in without flatten.)
        const base = StyleSheet.flatten?.(style)?.fontSize ?? 14;
        const word = { fontSize: Math.max(WORD_MIN_DP, Math.round(base * 0.6)), fontWeight: '600' as const };
        const before = words.slice(0, at);
        const after = words.slice(at + figure.length);
        content = (
            <>
                {!!before && <Text style={word} testID="amount-word">{before}</Text>}
                {figure}
                {!!after && <Text style={word} testID="amount-word">{after}</Text>}
            </>
        );
    }

    if (asView) {
        return (
            <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
                <Text style={[style, { flexShrink: 1 }]}>{content}</Text>
            </View>
        );
    }
    return <Text style={style}>{content}</Text>;
}
