/**
 * RadiusPickerPage — Full-screen map for choosing location + radius
 *
 * Facebook-style: tap to set center, slider for radius, circle overlay.
 * No intermediate screen — straight to the map.
 */

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIconUrl from 'leaflet/dist/images/marker-icon.png';
import markerIcon2xUrl from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadowUrl from 'leaflet/dist/images/marker-shadow.png';
import { areaRingColour, t } from '@beanpool/core';
import { type RadiusSettings } from '../lib/geo';

interface Props {
    initial?: RadiusSettings | null;
    defaultRadius?: number;
    nodeCenter?: { lat: number; lng: number } | [number, number] | null;
    onApply: (settings: RadiusSettings) => void;
    onCancel: () => void;
    onReset: () => void;
}

const RADIUS_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 25, 50];
const NEUTRAL_CENTER: [number, number] = [20, 0];
const NEUTRAL_ZOOM = 2;
const DEFAULT_ZOOM = 11;

/**
 * Leaflet's own pin, with its three pictures bundled. Left to find them itself it reads the folder out of the stylesheet, which
 * in a built app has renamed them, and asks for /marker-icon-2x.png and /marker-shadow.png: 404, and the pin a member drags is
 * a broken picture. The sizes and anchors are Leaflet's defaults, so it looks and drags as it did.
 */
const centrePin = () => L.icon({
    iconUrl: markerIconUrl,
    iconRetinaUrl: markerIcon2xUrl,
    shadowUrl: markerShadowUrl,
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    shadowSize: [41, 41],
});

function resolveCenter(
    initial?: RadiusSettings | null,
    nodeCenter?: { lat: number; lng: number } | [number, number] | null
): [number, number] | null {
    if (initial && typeof initial.lat === 'number' && typeof initial.lng === 'number' && Number.isFinite(initial.lat) && Number.isFinite(initial.lng)) {
        return [initial.lat, initial.lng];
    }
    if (nodeCenter) {
        if (Array.isArray(nodeCenter)) {
            if (typeof nodeCenter[0] === 'number' && typeof nodeCenter[1] === 'number' && Number.isFinite(nodeCenter[0]) && Number.isFinite(nodeCenter[1])) {
                return [nodeCenter[0], nodeCenter[1]];
            }
            return null;
        }
        if (typeof nodeCenter.lat === 'number' && typeof nodeCenter.lng === 'number' && Number.isFinite(nodeCenter.lat) && Number.isFinite(nodeCenter.lng)) {
            return [nodeCenter.lat, nodeCenter.lng];
        }
    }
    return null;
}

export function RadiusPickerPage({ initial, defaultRadius = 20, nodeCenter, onApply, onCancel, onReset }: Props) {
    const mapContainer = useRef<HTMLDivElement>(null);
    const mapRef = useRef<L.Map | null>(null);
    const circleRef = useRef<L.Circle | null>(null);
    const markerRef = useRef<L.Marker | null>(null);

    const resolvedCenter = resolveCenter(initial, nodeCenter);
    const initialCenter = resolvedCenter ?? NEUTRAL_CENTER;
    const hasInitialPlace = resolvedCenter !== null;

    const [center, setCenter] = useState<[number, number]>(initialCenter);
    const [picked, setPicked] = useState<boolean>(hasInitialPlace);
    const [radiusKm, setRadiusKm] = useState(initial?.radiusKm ?? defaultRadius);
    const [radiusIdx, setRadiusIdx] = useState(() => {
        const km = initial?.radiusKm ?? defaultRadius;
        const idx = RADIUS_STEPS.findIndex(s => s >= km);
        return idx >= 0 ? idx : RADIUS_STEPS.length - 1;
    });

    // Init map
    useEffect(() => {
        if (!mapContainer.current || mapRef.current) return;

        const initialZoom = hasInitialPlace ? DEFAULT_ZOOM : NEUTRAL_ZOOM;
        const map = L.map(mapContainer.current, {
            center: center,
            zoom: initialZoom,
            zoomControl: false,
            attributionControl: false,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 18,
        }).addTo(map);

        // Circle overlay
        const circle = L.circle(center, {
            radius: radiusKm * 1000,
            // The library's ring for an area on a map: these tiles are light in every look.
            color: areaRingColour(false),
            fillColor: areaRingColour(false),
            fillOpacity: 0.12,
            weight: 2,
            dashArray: '6, 6',
        }).addTo(map);

        // Center marker
        const marker = L.marker(center, {
            icon: centrePin(),
            draggable: true
        }).addTo(map);

        marker.on('dragend', () => {
            const { lat, lng } = marker.getLatLng();
            setCenter([lat, lng]);
            setPicked(true);
            circle.setLatLng([lat, lng]);
        });

        // Tap to move center
        map.on('click', (e: L.LeafletMouseEvent) => {
            const { lat, lng } = e.latlng;
            setCenter([lat, lng]);
            setPicked(true);
            circle.setLatLng([lat, lng]);
            marker.setLatLng([lat, lng]);
            if (map.getZoom() <= NEUTRAL_ZOOM) {
                map.setView([lat, lng], DEFAULT_ZOOM);
            }
        });

        mapRef.current = map;
        circleRef.current = circle;
        markerRef.current = marker;

        return () => {
            map.remove();
            mapRef.current = null;
        };
    }, []);

    // Handle Escape key to cancel
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onCancel();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onCancel]);

    // Update circle when radius changes
    useEffect(() => {
        const km = RADIUS_STEPS[radiusIdx];
        setRadiusKm(km);
        if (circleRef.current && mapRef.current) {
            circleRef.current.setRadius(km * 1000);
            if (picked) {
                mapRef.current.fitBounds(circleRef.current.getBounds(), { padding: [20, 20] });
            }
        }
    }, [radiusIdx, picked]);

    // Re-centre on a late nodeCenter unless already picked
    useEffect(() => {
        if (picked) return;
        const centerFromProps = resolveCenter(initial, nodeCenter);
        if (centerFromProps) {
            setCenter(centerFromProps);
            setPicked(true);
            if (mapRef.current && circleRef.current && markerRef.current) {
                circleRef.current.setLatLng(centerFromProps);
                markerRef.current.setLatLng(centerFromProps);
                mapRef.current.setView(centerFromProps, DEFAULT_ZOOM);
                mapRef.current.fitBounds(circleRef.current.getBounds(), { padding: [20, 20] });
            }
        }
    }, [nodeCenter, initial, picked]);

    const handleGpsLocate = () => {
        navigator.geolocation?.getCurrentPosition(
            (pos) => {
                const userLat = pos.coords.latitude;
                const userLng = pos.coords.longitude;
                setCenter([userLat, userLng]);
                setPicked(true);
                if (mapRef.current && circleRef.current && markerRef.current) {
                    const currentZoom = mapRef.current.getZoom();
                    const targetZoom = currentZoom <= NEUTRAL_ZOOM ? DEFAULT_ZOOM : currentZoom;
                    mapRef.current.setView([userLat, userLng], targetZoom);
                    circleRef.current.setLatLng([userLat, userLng]);
                    markerRef.current.setLatLng([userLat, userLng]);
                }
            },
            (err) => {
                alert(t('Could not access location services: {error}', { error: err.message }));
            },
            { timeout: 5000, enableHighAccuracy: true }
        );
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="radius-picker-title"
            style={{
                position: 'fixed', inset: 0, zIndex: 9999,
                display: 'flex', flexDirection: 'column',
                background: 'var(--bg-primary)',
            }}
        >
            {/* Header */}
            <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem',
                padding: '0.75rem 1rem',
                background: 'var(--bg-secondary)',
                borderBottom: '1px solid var(--border-secondary)',
                zIndex: 10,
            }}>
                <button
                    type="button"
                    onClick={onCancel}
                    aria-label={t('Cancel location selection')}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md"
                    style={{
                        background: 'none', border: 'none', color: 'var(--text-muted)',
                        fontSize: '0.9rem', cursor: 'pointer', fontFamily: 'inherit',
                    }}
                >
                    {t('Cancel')}
                </button>
                <h3 id="radius-picker-title" style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
                    {t('📍 Set Location & Radius')}
                </h3>
                <button
                    type="button"
                    onClick={onReset}
                    aria-label={t('Reset location settings')}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md"
                    style={{
                        background: 'none', border: 'none', color: 'var(--bp-ink-danger)',
                        fontSize: '0.85rem', cursor: 'pointer', fontFamily: 'inherit',
                    }}
                >
                    {t('Reset')}
                </button>
            </div>

            {/* Map Container */}
            <div style={{ flex: 1, position: 'relative' }}>
                <div ref={mapContainer} style={{ width: '100%', height: '100%' }} />
                
                {/* Floating GPS Button & explanation */}
                <div
                    style={{
                        position: 'absolute',
                        right: '1rem',
                        bottom: '1rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        zIndex: 1000,
                    }}
                >
                    <button
                        type="button"
                        onClick={handleGpsLocate}
                        aria-label={t('Use my location to centre the circle')}
                        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        style={{
                            background: 'var(--bg-secondary)',
                            color: 'var(--text-muted)',
                            fontSize: '0.75rem',
                            minHeight: '2.75rem',
                            minWidth: '44px',
                            padding: '0.35rem 0.75rem',
                            borderRadius: '9999px',
                            border: '1px solid var(--border-secondary)',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            fontFamily: 'inherit',
                        }}
                    >
                        {t('Use my location to centre the circle')}
                    </button>
                    <button
                        type="button"
                        onClick={handleGpsLocate}
                        aria-label={t('Center map on my location')}
                        title={t('Center on my location')}
                        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        style={{
                            width: '2.75rem',
                            height: '2.75rem',
                            borderRadius: '50%',
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-secondary)',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            color: 'var(--text-primary)',
                            transition: 'transform 0.15s ease, background-color 0.15s ease, color 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.transform = 'scale(1.08)';
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.transform = 'scale(1)';
                        }}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <circle cx="12" cy="12" r="3" />
                            <line x1="12" y1="1" x2="12" y2="4" />
                            <line x1="12" y1="20" x2="12" y2="23" />
                            <line x1="1" y1="12" x2="4" y2="12" />
                            <line x1="20" y1="12" x2="23" y2="12" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* Bottom controls */}
            <div style={{
                background: 'var(--bg-secondary)',
                borderTop: '1px solid var(--border-secondary)',
                padding: '1rem 1.25rem',
                paddingBottom: '2rem', // safe area
            }}>
                {/* Radius label */}
                <div style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    marginBottom: '0.5rem',
                }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('Search radius')}</span>
                    <span style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--bp-ink-warning)' }}>
                        {radiusKm < 1 ? t('{n}m', { n: Math.round(radiusKm * 1000) }) : t('{distance} km', { distance: radiusKm })}
                    </span>
                </div>

                {/* Slider */}
                <input
                    type="range"
                    aria-label={t('Search radius')}
                    min={0}
                    max={RADIUS_STEPS.length - 1}
                    value={radiusIdx}
                    onChange={(e) => setRadiusIdx(Number(e.target.value))}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-sm"
                    style={{
                        width: '100%',
                        accentColor: 'var(--bp-ink-warning)',
                        marginBottom: '0.75rem',
                    }}
                />

                {/* Step labels */}
                <div style={{
                    display: 'flex', justifyContent: 'space-between',
                    fontSize: '0.65rem', color: 'var(--text-muted)',
                    marginBottom: '1rem',
                    paddingLeft: '0.2rem', paddingRight: '0.2rem',
                }}>
                    <span>{t('{n}m', { n: 100 })}</span>
                    <span>{t('{n}km', { n: 1 })}</span>
                    <span>{t('{n}km', { n: 10 })}</span>
                    <span>{t('{n}km', { n: 50 })}</span>
                </div>

                {/* Tap hint */}
                <p style={{
                    textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)',
                    marginBottom: '0.75rem',
                }}>
                    {picked
                        ? t('Tap the map or drag the pin to move the center point')
                        : t('Tap the map or use your location to choose a centre')}
                </p>

                {/* Apply button */}
                <button
                    type="button"
                    disabled={!picked}
                    onClick={() => {
                        if (!picked) return;
                        onApply({
                            lat: center[0],
                            lng: center[1],
                            radiusKm,
                            label: radiusKm < 1 ? `${Math.round(radiusKm * 1000)}m radius` : `${radiusKm}km radius`,
                        });
                    }}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                    style={{
                        width: '100%', padding: '0.85rem', borderRadius: '12px',
                        background: picked ? 'var(--bp-gold-fill)' : 'var(--border-secondary)',
                        border: 'none', color: picked ? 'var(--bp-gold-on)' : 'var(--text-muted)', fontSize: '1rem',
                        fontWeight: 700, cursor: picked ? 'pointer' : 'not-allowed', fontFamily: 'inherit',
                        boxShadow: picked ? '0 4px 16px rgba(245, 158, 11, 0.3)' : 'none',
                        opacity: picked ? 1 : 0.6,
                    }}
                >
                    {t('Apply — {distance} radius', { distance: radiusKm < 1 ? t('{n}m', { n: Math.round(radiusKm * 1000) }) : t('{n}km', { n: radiusKm }) })}
                </button>
                {initial && (
                    <button
                        type="button"
                        onClick={onReset}
                        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        style={{
                            width: '100%', padding: '0.85rem', borderRadius: '12px',
                            background: 'transparent',
                            border: '1px solid var(--bp-ink-danger)', color: 'var(--bp-ink-danger)', fontSize: '1rem',
                            fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                            marginTop: '0.75rem',
                        }}
                    >
                        {t('Clear Filter')}
                    </button>
                )}
            </div>
        </div>
    );
}
