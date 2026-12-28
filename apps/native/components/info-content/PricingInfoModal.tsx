import React from 'react';
import { View, Text, Image, StyleSheet, Pressable } from 'react-native';
import { InfoModal, InfoModalTab } from '../InfoModal';
import { useStyles, useTheme } from '../../app/ThemeContext';
import { marketFeeRate, t } from '@beanpool/core';
import { richWords } from './rich-words';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    initialTab?: 'guide' | 'tax';
    onOpenFullCatalog?: () => void;
}

export function PricingInfoModal({ isOpen, onClose, initialTab, onOpenFullCatalog }: Props) {
    const { colors } = useTheme();
    const styles = useStyles(({ colors }) => StyleSheet.create({
        tabContent: {
            paddingBottom: 40,
        },
        descriptionText: {
            color: colors.text.secondary,
            fontSize: 15,
            lineHeight: 24,
            marginBottom: 24,
        },
        boldWhiteText: {
            color: colors.text.heading,
            fontWeight: 'bold',
        },
        processContainer: {
            backgroundColor: colors.surface.subtle,
            padding: 16,
            borderRadius: 14,
            borderLeftWidth: 4,
            borderLeftColor: colors.brand.primary,
            marginBottom: 24,
        },
        processLabel: {
            color: colors.text.secondary,
            fontSize: 11,
            fontWeight: 'bold',
            letterSpacing: 1,
            marginBottom: 16,
        },
        priceRow: {
            flexDirection: 'row',
            alignItems: 'center',
            marginBottom: 16,
        },
        priceCol: {
            flexDirection: 'row',
            alignItems: 'center',
            // Wide enough for "40–100" and its bean at large text, so the bean never lies over the price; grows past that.
            minWidth: 96,
            marginRight: 8,
            justifyContent: 'flex-start',
        },
        priceText: {
            color: colors.brand.primary,
            fontWeight: '900',
            fontSize: 15,
            marginRight: 4,
        },
        beanIcon: {
            width: 16,
            height: 16,
            resizeMode: 'contain',
        },
        descCol: {
            flex: 1,
        },
        descText: {
            color: colors.text.body,
            fontSize: 14,
            lineHeight: 20,
        },
        infoBox: {
            flexDirection: 'row',
            backgroundColor: colors.brand.tint,
            padding: 16,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.brand.dark,
            alignItems: 'center',
        },
        infoBoxIcon: {
            fontSize: 24,
            marginRight: 12,
        },
        infoBoxText: {
            flex: 1,
            color: colors.text.body,
            fontSize: 14,
            lineHeight: 20,
        },
    }));

    const tabs: InfoModalTab[] = [
        {
            id: 'guide',
            label: t('💡 Pricing Guide'),
            content: (
                <View style={styles.tabContent}>
                    <Text style={styles.descriptionText}>
                        {t('BeanPool uses a mutual credit system. Since Beans represent real value and time, we recommend following this general pricing guide for your offers and needs.')}
                    </Text>

                    <View style={styles.processContainer}>
                        <Text style={styles.processLabel}>{t('SUGGESTED PRICING BRACKETS')}</Text>

                        <View style={styles.priceRow}>
                            <View style={styles.priceCol}>
                                <Text style={styles.priceText}>0</Text>
                                <Image source={require('../../assets/images/bean.png')} style={styles.beanIcon} />
                            </View>
                            <View style={styles.descCol}>
                                <Text style={styles.descText}>{t('Gifts, freebies, and community contributions.')}</Text>
                            </View>
                        </View>

                        <View style={styles.priceRow}>
                            <View style={styles.priceCol}>
                                <Text style={styles.priceText}>1–10</Text>
                                <Image source={require('../../assets/images/bean.png')} style={styles.beanIcon} />
                            </View>
                            <View style={styles.descCol}>
                                <Text style={styles.descText}>{t('Small favours, home produce, quick tasks, or simple tools.')}</Text>
                            </View>
                        </View>

                        <View style={styles.priceRow}>
                            <View style={styles.priceCol}>
                                <Text style={styles.priceText}>10–40</Text>
                                <Image source={require('../../assets/images/bean.png')} style={styles.beanIcon} />
                            </View>
                            <View style={styles.descCol}>
                                <Text style={styles.descText}>{t('Skilled labour (per hour), substantial goods, or tech repairs.')}</Text>
                            </View>
                        </View>

                        <View style={styles.priceRow}>
                            <View style={styles.priceCol}>
                                <Text style={styles.priceText}>40–100</Text>
                                <Image source={require('../../assets/images/bean.png')} style={styles.beanIcon} />
                            </View>
                            <View style={styles.descCol}>
                                <Text style={styles.descText}>{t('Professional services, large items, or event catering.')}</Text>
                            </View>
                        </View>

                        <View style={styles.priceRow}>
                            <View style={styles.priceCol}>
                                <Text style={styles.priceText}>100+</Text>
                                <Image source={require('../../assets/images/bean.png')} style={styles.beanIcon} />
                            </View>
                            <View style={styles.descCol}>
                                <Text style={styles.descText}>{t('Major projects, housing rentals, vehicles, or commercial contracts.')}</Text>
                            </View>
                        </View>
                    </View>

                    <Pressable
                        style={{
                            backgroundColor: colors.brand.fill,
                            borderRadius: 12,
                            paddingVertical: 14,
                            paddingHorizontal: 16,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginBottom: 20,
                            gap: 8,
                        }}
                        onPress={() => {
                            onClose();
                            if (onOpenFullCatalog) onOpenFullCatalog();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={t('Browse 500+ community price estimates')}
                    >
                        <Text style={{ fontSize: 16 }}>🔍</Text>
                        <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 14, flexShrink: 1, textAlign: 'center' }}>
                            {t('Browse 500+ Community Estimates →')}
                        </Text>
                    </Pressable>

                    <View style={styles.infoBox}>
                        <Text style={styles.infoBoxIcon}>🤝</Text>
                        <Text style={styles.infoBoxText}>
                            {t('These are just guidelines. You are free to negotiate prices with other members based on your own needs and the value of your time!')}
                        </Text>
                    </View>
                </View>
            )
        },
        {
            id: 'tax',
            label: t('🔒 Market fee'),
            content: (
                <View style={styles.tabContent}>
                    <Text style={styles.descriptionText}>
                        {richWords(t('To protect the integrity of the community ledger, BeanPool applies a flat **{rate} market fee** on completed marketplace trades. Direct member-to-member transfers are free.', { rate: marketFeeRate() }), styles.boldWhiteText)}
                        {"\n\n"}
                        {richWords(t('**🌱 100% Community-Owned:** This fee is never taken for private profit. All the Beans collected stay in the Commons to support local project grants and guarantee system solvency.'), { fontWeight: 'bold', color: colors.brand.primary })}
                    </Text>

                    <View style={styles.processContainer}>
                        <Text style={styles.processLabel}>{t('WHY DO WE COLLECT FEES?')}</Text>

                        <View style={{ marginBottom: 12 }}>
                            <Text style={{ color: colors.text.heading, fontWeight: 'bold', fontSize: 14, marginBottom: 4 }}>{t('Solvency & Balance')}</Text>
                            <Text style={{ color: colors.text.body, fontSize: 13, lineHeight: 18 }}>
                                {t('As a zero-sum mutual credit network, deleting inactive accounts requires balancing the ledger. These fees fund the Commons to cover write-offs of unpaid debts.')}
                            </Text>
                        </View>

                        <View style={{ marginBottom: 12 }}>
                            <Text style={{ color: colors.text.heading, fontWeight: 'bold', fontSize: 14, marginBottom: 4 }}>{t('Circulation Fee Gap')}</Text>
                            <Text style={{ color: colors.text.body, fontSize: 13, lineHeight: 18 }}>
                                {t('In active economies, members spend earned Beans quickly (staying in the fee-free green zone under 200 Beans). Holding fees alone are insufficient to cover defaults.')}
                            </Text>
                        </View>

                        <View>
                            <Text style={{ color: colors.text.heading, fontWeight: 'bold', fontSize: 14, marginBottom: 4 }}>{t('Community Projects')}</Text>
                            <Text style={{ color: colors.text.body, fontSize: 13, lineHeight: 18 }}>
                                {t('Any surplus in the Commons beyond maintaining solvency is recycled back into community enterprises and projects through community Decisions.')}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.infoBox}>
                        <Text style={styles.infoBoxIcon}>🛡️</Text>
                        <Text style={styles.infoBoxText}>
                            {richWords(t('The **{rate} market fee** is only applied when Beans held in trust are successfully released. Holding them and cancelled deals (the Beans go back) are completely fee-exempt.', { rate: marketFeeRate() }), styles.boldWhiteText)}
                        </Text>
                    </View>
                </View>
            )
        }
    ];

    return (
        <InfoModal
            isOpen={isOpen}
            onClose={onClose}
            title={t('Pricing & Fees')}
            icon={<Text style={{ fontSize: 24 }}>💡</Text>}
            tabs={tabs}
            defaultTab={initialTab}
        />
    );
}

