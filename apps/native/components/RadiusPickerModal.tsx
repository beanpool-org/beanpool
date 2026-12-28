import React, { useState, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, Modal, SafeAreaView, Alert, Linking, Platform } from 'react-native';
import MapView, { Marker, Circle, PROVIDER_DEFAULT } from 'react-native-maps';
import Slider from '@react-native-community/slider';
import * as Location from 'expo-location';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette } from '../constants/colors';
import { useTheme, useStyles, type ThemeContextType } from '../app/ThemeContext';
import { HAS_MAPS_KEY } from '../utils/maps';
import { pageSheetTopInset } from '../utils/modal-safe-area';
import { useLookBarModal } from '../utils/use-look-bar-modal';
import { radiusWords } from '../utils/market-filters';
import { darkMapStyle, mapSchemeKey } from '../utils/map-scheme';
import { t, tn } from '@beanpool/core';
import { readDevicePosition } from '../utils/device-position';

const HEADER_PAD_TOP = 18;

// Default to Mullumbimby for the demo/mock
const DEFAULT_LAT = -28.5523;
const DEFAULT_LNG = 153.4991;

const RADIUS_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 25, 50];

// Android shrinks a label only while it takes more lines than numberOfLines. One word wider than its button is broken by
// character instead, and if that still fits in 2 lines it is never shrunk: German "Zurücksetzen" was drawn "Zurücksetze" /
// "n". A one-word label gets 1 line, so the shrink starts; a label with a space keeps 2 (Malayalam's Reset needs them).
const labelLines = (label: string) => (label.includes(' ') ? 2 : 1);

interface RadiusPickerModalProps {
    visible: boolean;
    initialRadius: number | null;
    initialLat?: number;
    initialLng?: number;
    onApply: (radius: number, lat: number, lng: number) => void;
    onCancel: () => void;
    onReset: () => void;
}

export function RadiusPickerModal({ visible, initialRadius, initialLat, initialLng, onApply, onCancel, onReset }: RadiusPickerModalProps) {
    const { colors, theme } = useTheme();
    const modalVisible = useLookBarModal(visible, theme === 'dark');
    const styles = useStyles(makeStyles);
    const defaultRadius = 20;
    // Android draws this pageSheet full-screen under the status bar; see utils/modal-safe-area.
    const topInset = pageSheetTopInset(Platform.OS, useSafeAreaInsets().top);
    const insets = useSafeAreaInsets();
    const mapRef = useRef<MapView | null>(null);

    const getInitialIndex = (rad: number | null) => {
        const target = rad || defaultRadius;
        const idx = RADIUS_STEPS.findIndex(s => s >= target);
        return idx >= 0 ? idx : RADIUS_STEPS.length - 1;
    };

    const [sliderIdx, setSliderIdx] = useState<number>(() => getInitialIndex(initialRadius));
    const radius = RADIUS_STEPS[sliderIdx];

    const [center, setCenter] = useState({ 
        latitude: initialLat || DEFAULT_LAT, 
        longitude: initialLng || DEFAULT_LNG 
    });

    React.useEffect(() => {
        if (visible) {
            setSliderIdx(getInitialIndex(initialRadius));
            setCenter({
                latitude: initialLat || DEFAULT_LAT,
                longitude: initialLng || DEFAULT_LNG
            });
        }
    }, [visible, initialRadius, initialLat, initialLng]);

    const region = {
        latitude: center.latitude,
        longitude: center.longitude,
        latitudeDelta: (radius / 111) * 2.5, // Rough zoom estimation based on radius
        longitudeDelta: (radius / 111) * 2.5,
    };

    const handleLocateUser = async () => {
        try {
            const { status: initStatus, canAskAgain } = await Location.getForegroundPermissionsAsync();
            let status = initStatus;
            if (status !== 'granted') {
                if (canAskAgain) {
                    const res = await Location.requestForegroundPermissionsAsync();
                    status = res.status;
                } else {
                    Alert.alert(
                        t('Permission Denied'),
                        t('Location permission was denied. Please enable it in settings to center the map.'),
                        [
                            { text: t('Cancel'), style: "cancel" },
                            { text: t('Open Settings'), onPress: () => Linking.openSettings() }
                        ]
                    );
                    return;
                }
            }
            if (status !== 'granted') return;
            
            // Also on a phone without Google Play services (utils/device-position.ts); none found is the same error.
            const here = await readDevicePosition(Location);
            if (!here) throw new Error('no position');
            const lat = here.latitude;
            const lng = here.longitude;
            
            setCenter({ latitude: lat, longitude: lng });
            
            mapRef.current?.animateToRegion({
                latitude: lat,
                longitude: lng,
                latitudeDelta: (radius / 111) * 2.5,
                longitudeDelta: (radius / 111) * 2.5,
            }, 1000);
        } catch (err) {
            console.log("Failed to fetch user location", err);
            Alert.alert(t('Error'), t('Could not fetch your current location. Make sure GPS is enabled.'));
        }
    };

    return (
        <Modal visible={modalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onCancel}>
            <View style={styles.container}>
                <View style={[styles.header, { paddingTop: HEADER_PAD_TOP + topInset }]}>
                    <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel={t('Cancel location picker')} style={styles.headerBtn}>
                        <Text style={styles.cancelText} numberOfLines={labelLines(t('Cancel'))} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Cancel')}</Text>
                    </Pressable>
                    <Pressable onPress={onReset} accessibilityRole="button" accessibilityLabel={t('Reset location and radius')} style={styles.headerBtn}>
                        <Text style={styles.resetText} numberOfLines={labelLines(t('Reset'))} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Reset')}</Text>
                    </Pressable>
                    <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{t('📍 Location & Radius')}</Text>
                </View>

                <View style={styles.mapContainer}>
                    {HAS_MAPS_KEY ? (
                        <MapView
                            key={mapSchemeKey(Platform.OS, theme === 'dark')}
                            ref={mapRef}
                            style={styles.map}
                            initialRegion={region}
                            region={region}
                            provider={PROVIDER_DEFAULT}
                            customMapStyle={theme === 'dark' ? darkMapStyle : mapStyle}
                            userInterfaceStyle={theme}
                            onPress={(e) => setCenter(e.nativeEvent.coordinate)}
                        >
                            <Marker 
                                coordinate={center} 
                                draggable 
                                onDragEnd={(e) => setCenter(e.nativeEvent.coordinate)} 
                            />
                            <Circle 
                                center={center}
                                radius={radius * 1000} // meters
                                strokeWidth={2}
                                strokeColor={palette.amber400}
                                lineDashPattern={[5, 5]}
                                fillColor="rgba(251, 191, 36, 0.15)"
                            />
                        </MapView>
                    ) : (
                        <View style={[styles.map, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface.subtle, padding: 24 }]}>
                            <MaterialCommunityIcons name="map-marker-off" size={48} color={colors.text.muted} />
                            <Text style={{ marginTop: 12, color: colors.text.body, fontWeight: '700', textAlign: 'center' }}>{t('Google Maps is not configured')}</Text>
                            <Text style={{ marginTop: 4, color: colors.text.secondary, fontSize: 12, textAlign: 'center' }}>{t('API key is missing in build config.')}</Text>
                        </View>
                    )}

                    {/* Floating GPS Button */}
                    <Pressable
                        style={styles.gpsBtn}
                        accessibilityRole="button"
                        accessibilityLabel={t('Center on my location')}
                        onPress={handleLocateUser}
                    >
                        <MaterialCommunityIcons name="crosshairs-gps" size={22} color={theme === 'dark' ? colors.text.body : palette.gray700} />
                    </Pressable>
                </View>

                {/* Clear of Android's three-button bar and the home indicator: the Modal is drawn under both. */}
                <View style={[styles.bottomPanel, { paddingBottom: Math.max(40, insets.bottom + 16) }]} testID="radius-bottom-panel">
                    <View style={styles.radiusHeaderRow}>
                        <Text style={styles.radiusLabel}>{t('Search radius')}</Text>
                        <Text style={styles.radiusValue}>{radiusWords(radius)}</Text>
                    </View>
                    
                    <Slider
                        style={styles.slider}
                        minimumValue={0}
                        maximumValue={RADIUS_STEPS.length - 1}
                        step={1}
                        value={sliderIdx}
                        onValueChange={(val) => setSliderIdx(Math.round(val))}
                        // The handle and the filled part are one ink, the warning's; the rest is a field's edge. Each is
                        // 3:1 or more on the card in every look, and the two halves differ enough to show where it is set
                        // (dark-mode-sources.test.ts measures all three looks).
                        minimumTrackTintColor={colors.feedback.warning.fg}
                        maximumTrackTintColor={colors.border.field}
                        thumbTintColor={colors.feedback.warning.fg}
                        accessibilityLabel={t('Search radius')}
                        accessibilityHint={t('Adjusts search distance radius')}
                    />
                    
                    <View style={styles.sliderLabels}>
                        <Text style={styles.sliderLabel}>{radiusWords(0.1)}</Text>
                        <Text style={styles.sliderLabel}>{radiusWords(1)}</Text>
                        <Text style={styles.sliderLabel}>{radiusWords(10)}</Text>
                        <Text style={styles.sliderLabel}>{radiusWords(50)}</Text>
                    </View>

                    <Text style={styles.hintText}>{t('Tap the map or drag the pin to move the center point')}</Text>

                    <Pressable
                        style={styles.applyBtn}
                        accessibilityRole="button"
                        accessibilityLabel={radius < 1
                            ? tn(Math.round(radius * 1000), 'Apply {n} metre radius', 'Apply {n} metre radius')
                            : tn(radius, 'Apply {n} kilometre radius', 'Apply {n} kilometre radius')}
                        accessibilityHint={t('Applies the selected location and search radius')}
                        onPress={() => onApply(radius, center.latitude, center.longitude)}
                    >
                        <Text style={styles.applyBtnText}>{t('Apply — {distance} radius', { distance: radiusWords(radius) })}</Text>
                    </Pressable>
                </View>
            </View>
        </Modal>
    );
}

// Themed: Market's distance picker was a light sheet over the dark app. Light keeps its grays.
const makeStyles = ({ colors, theme }: ThemeContextType) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.surface.app,
    },
    // At 320 wide and 1.3x text, Cancel and Reset alone fill the row in German, French, Malayalam and Urdu, so the title
    // has a line of its own under them (flexWrap + the title's flexBasis), in every language.
    header: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: colors.surface.card,
        paddingHorizontal: 16,
        paddingTop: HEADER_PAD_TOP,
        paddingBottom: 14,
        gap: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border.default,
    },
    // At most half the row less the gap, so Reset never wraps onto a line of its own; a longer word shrinks or wraps.
    headerBtn: {
        padding: 8,
        minHeight: 48,
        minWidth: 48,
        maxWidth: '48%',
        justifyContent: 'center',
        flexShrink: 0,
    },
    cancelText: {
        color: colors.text.secondary,
        fontSize: 16,
        fontWeight: '600',
    },
    resetText: {
        color: colors.feedback.danger.fg,
        fontSize: 16,
        fontWeight: '600',
    },
    // At 320 wide and 1.3x text the title pushed Reset off the right edge; it now takes the whole second line.
    title: {
        flex: 1,
        flexBasis: '100%',
        textAlign: 'center',
        color: colors.text.heading,
        fontSize: 15,
        fontWeight: '800',
    },
    mapContainer: {
        flex: 1,
    },
    map: {
        width: '100%',
        height: '100%',
    },
    bottomPanel: {
        backgroundColor: colors.surface.card,
        padding: 24,
        paddingBottom: 40,
        borderTopWidth: 1,
        borderTopColor: colors.border.default,
    },
    radiusHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    radiusLabel: {
        color: theme === 'dark' ? colors.text.secondary : palette.gray600,
        fontSize: 16,
        fontWeight: '600',
    },
    radiusValue: {
        color: colors.feedback.warning.fg,
        fontSize: 20,
        fontWeight: '900',
    },
    slider: {
        width: '100%',
        height: 40,
    },
    sliderLabels: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingHorizontal: 4,
        marginBottom: 20,
    },
    sliderLabel: {
        color: colors.text.muted,
        fontSize: 12,
        fontWeight: '700',
    },
    hintText: {
        color: colors.text.muted,
        fontSize: 13,
        textAlign: 'center',
        marginBottom: 20,
        fontWeight: '500',
    },
    applyBtn: {
        backgroundColor: colors.action.fab,
        paddingVertical: 15,
        borderRadius: 14,
        alignItems: 'center',
        shadowColor: palette.orange600,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 8,
        elevation: 3,
    },
    applyBtnText: {
        color: colors.text.inverse,
        fontSize: 16,
        fontWeight: '900',
    },
    gpsBtn: {
        position: 'absolute',
        bottom: 16,
        right: 16,
        backgroundColor: colors.surface.card,
        width: 44,
        height: 44,
        borderRadius: 22,
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
        elevation: 4,
        borderWidth: 1,
        borderColor: colors.border.default,
    },
});

const mapStyle = [
  {
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#f5f5f5"
      }
    ]
  },
  {
    "elementType": "labels.icon",
    "stylers": [
      {
        "visibility": "off"
      }
    ]
  },
  {
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#616161"
      }
    ]
  },
  {
    "elementType": "labels.text.stroke",
    "stylers": [
      {
        "color": "#f5f5f5"
      }
    ]
  },
  {
    "featureType": "administrative.land_parcel",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#bdbdbd"
      }
    ]
  },
  {
    "featureType": "poi",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#eeeeee"
      }
    ]
  },
  {
    "featureType": "poi",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#757575"
      }
    ]
  },
  {
    "featureType": "poi.park",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#e5e5e5"
      }
    ]
  },
  {
    "featureType": "poi.park",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#9e9e9e"
      }
    ]
  },
  {
    "featureType": "road",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#ffffff"
      }
    ]
  },
  {
    "featureType": "road.arterial",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#757575"
      }
    ]
  },
  {
    "featureType": "road.highway",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#dadada"
      }
    ]
  },
  {
    "featureType": "road.highway",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#616161"
      }
    ]
  },
  {
    "featureType": "road.local",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#9e9e9e"
      }
    ]
  },
  {
    "featureType": "transit.line",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#e5e5e5"
      }
    ]
  },
  {
    "featureType": "transit.station",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#eeeeee"
      }
    ]
  },
  {
    "featureType": "water",
    "elementType": "geometry",
    "stylers": [
      {
        "color": "#c9c9c9"
      }
    ]
  },
  {
    "featureType": "water",
    "elementType": "labels.text.fill",
    "stylers": [
      {
        "color": "#9e9e9e"
      }
    ]
  }
];
