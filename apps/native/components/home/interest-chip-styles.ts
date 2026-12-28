import { StyleSheet } from 'react-native';
import type { AppColors } from '../../constants/colors';
import { HOME_TARGET_DP } from './HomeParts';

/**
 * The What are you into? chips (HomeCardBodies.tsx InterestsBody), in a file of their own so the layout check at 320dp and
 * 1.3x reads them without loading the screen, and the contrast check reads their colours (utils/button-contrast.ts
 * FOLLOWED_MODULES).
 */
export function interestChipStyles(colors: AppColors) {
    return StyleSheet.create({
        chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2, marginBottom: 8 },
        chip: {
            minHeight: HOME_TARGET_DP, flexShrink: 0, maxWidth: '100%', paddingHorizontal: 12, borderRadius: 24, borderWidth: 1,
            borderColor: colors.border.strong, backgroundColor: colors.surface.card, alignItems: 'center', justifyContent: 'center',
        },
        chipOn: { backgroundColor: colors.accent.fill, borderColor: colors.accent.primary },
        chipText: { fontSize: 14, fontWeight: '700', color: colors.text.body },
        chipTextOn: { color: colors.text.onAccent },
        chipMore: { flexDirection: 'row', columnGap: 4, borderStyle: 'dashed' },
        pressed: { backgroundColor: colors.surface.subtle },
        // On a small screen or with big text: tiles, three across, the picture over the word, so eight chips and More are
        // three rows.
        tiles: { gap: 6 },
        tile: { width: '31%', paddingHorizontal: 2, paddingVertical: 2, borderRadius: 12 },
        tileText: { fontSize: 12, textAlign: 'center', alignSelf: 'stretch' },
    });
}
