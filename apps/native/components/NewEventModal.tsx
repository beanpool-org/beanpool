/**
 * NewEventModal — create an event from the Market's "Create New Post" sheet (docs/events-on-the-map.md §3
 * "Create form", slice 3). Opened the way NewPollModal is, so the protected map screen is not involved.
 *
 * One column, in the design's order: title; Starts / Ends (optional, 2 hours after start if blank); place
 * name; an address search (the settings app's, shared through @beanpool/core) and the pin with Approximate and
 * the public-pin warning; description; photo; the note for people who are
 * going; audience (this community or a group); and "Post as", shown only to a keeper or convenor.
 *
 * Event times (scratch/global-node/DESIGN-event-times-fable.md §3, slice 3): "At a place / Online" heads the place section;
 * online hides the place, address and pin and asks for a link to join. Under Starts and Ends, one muted line names the zone
 * the clocks are in when it is not this phone's (in person: the pin's, from the node; online: always, the phone's own or a
 * picked one), with Change opening a searchable list the node serves. The phone makes ONE Intl call (its own zone) and no
 * zone arithmetic: the node turns the clock + zone into the instant, and says after saving if a clock fell in a DST change.
 *
 * Reach is always local in v1 (§2.4), so there is no linked-communities option. Keyboard avoidance comes from
 * react-native-keyboard-controller's root provider; this Modal must not add its own.
 *
 * With `editOf` it is the host's Edit Event screen (events round 2, decision 29): every field filled from the
 * event, dates and photo included; Save sends only what changed. Audience and host are fixed once posted.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Modal,
    TextInput,
    Pressable,
    ScrollView,
    ActivityIndicator,
    Platform,
    Linking,
    Keyboard,
} from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useKeepCaretVisible } from './useKeepCaretVisible';
import { useScreenKeyboardOffset } from './useScreenKeyboardOffset';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { useTheme, useStyles, type ThemeContextType } from '../app/ThemeContext';
import { useIdentity } from '../app/IdentityContext';
import { ShowOnGlobalTick, showEventOnGlobal } from './ShowOnGlobalRow';
import { createPost, fetchEventZone, fetchEventZones, getBalance, getTreasuries, isRouteMissing, updateEvent } from '../utils/db';
import { useNodeProfile } from '../utils/use-node-profile';
import { askForPostPhoto } from '../utils/post-photo';
import { HAS_MAPS_KEY } from '../utils/maps';
import { darkMapStyle, mapSchemeKey } from '../utils/map-scheme';
import { pageSheetTopInset } from '../utils/modal-safe-area';
import {
    buildEventDraft, buildEventEditPatch, eventErrorField, type EventField, approximatePin, freshEventPin, defaultEventEnd, formatPickerValue,
    EVENT_PIN_WARNING, EVENT_PIN_HINT, EVENT_PLACE_NAME_MAX, EVENT_PRIVATE_NOTE_MAX, EVENT_TITLE_MAX,
    EVENT_TIME_WORDS, EVENT_LINK_MAX, deviceTimeZone, eventTimeAdjustedText, eventZoneLine, filterZones, sameZone, zonePickerEntry,
    hostLetsInLabel, hostLetsInHint, hostLetsInOffWarning, hostLetsInDefault, privateNoteHelper,
    type EventCopy, type EventEditValues, type EventZone, type EventZoneSource,
} from '../utils/events';
import { EVENT_ACCENT } from './EventCard';
import { TagPicker } from './TagPicker';
import { AddressSearch } from './AddressSearch';
import { placeNameAfterPick } from '../utils/address-search';
import { useWhoSeesIt, WhoSeesItRow, type GroupDoor } from './WhoSeesIt';
import { AUDIENCE_WORDS, audienceOfGroup, deviceLocalClock, EVERYONE, formatDate, hostFits, looksLikeStreetAddress, PLACE_WORDS, t, tn, zoneLabelFor, type AddressResult, repeatRefusalText, type RepeatChoiceKey } from '@beanpool/core';
import { EventRepeatFields } from './EventRepeatFields';
import { onlineEventsOn } from '../utils/node-profile';
import { readsOwn } from '../utils/reads-own';
import { eventLineWords } from './event-lines';
import { readDevicePosition } from '../utils/device-position';

/** Marked in utils/events.ts, translated here where they are shown. */
const LINES = { pinWarning: EVENT_PIN_WARNING, pinHint: EVENT_PIN_HINT };

// Mullumbimby, as the radius picker uses, until the member's own location is known.
const DEFAULT_REGION = { latitude: -28.5523, longitude: 153.4991, latitudeDelta: 0.02, longitudeDelta: 0.02 };

type Field = 'start' | 'end';

/** The zone the Starts and Ends clocks are in, and where it came from; `moved` after the pin moved it ("Times are now…"). */
type FormZone = { tz: string | null; offsetMinutes: number | null; source: EventZoneSource | null; moved: boolean };
const NO_ZONE: FormZone = { tz: null, offsetMinutes: null, source: null, moved: false };
/** Rows the zone list shows at once; typing narrows the rest (445 zones on a node with event times). */
const ZONE_ROWS = 40;

const HEADER_PAD_TOP = 10;
type HostOption = { key: string; label: string; authorPubkey: string; groupId: string | null };

interface NewEventModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    /**
     * "Copy to a new date" (§3, slice 5): open the form filled from an event that already ran, with Starts and
     * Ends blank. This is the whole of repeats in v1 — no rules, no materialiser (§5).
     */
    prefill?: EventCopy | null;
    /**
     * A pin the member had already dropped on the map before opening this form, carried in as the event's
     * place. Not the same thing as `prefill`, which titles the sheet "Copy Event" — this is a plain new
     * event that starts with its location known.
     */
    initialPin?: { lat: number; lng: number } | null;
    /**
     * Edit an existing event: its id, the form as it stands on the node, and who can see it (for one read-only
     * line). The same object must be passed for the whole opening — it is applied once, like `prefill`.
     */
    editOf?: { id: string; values: EventEditValues; audienceLabel: string } | null;
    /** The group whose own page opened it: the event starts for that group. */
    group?: GroupDoor | null;
    /** After a save, with the event as the node now has it. */
    onSaved?: (post: any) => void;
    /** The Modal has actually been shown (utils/screen-presented.ts: a refused one never fires it). */
    onShow?: () => void;
}

export function NewEventModal({ visible, onClose, onSuccess, prefill, initialPin, editOf, group = null, onSaved, onShow }: NewEventModalProps) {
    const { colors, theme } = useTheme();
    const styles = useStyles(makeStyles);
    const { identity } = useIdentity();
    // Android draws this pageSheet full-screen under the status bar; see utils/modal-safe-area.
    const topInset = pageSheetTopInset(Platform.OS, useSafeAreaInsets().top);

    const [title, setTitle] = useState('');
    const [start, setStart] = useState<Date | null>(null);
    const [end, setEnd] = useState<Date | null>(null);
    // How it repeats, a choice computed from the first date, and its last date ('' = until cancelled; DESIGN-event-times §8).
    const [repeat, setRepeat] = useState<RepeatChoiceKey>('never');
    const [repeatUntil, setRepeatUntil] = useState('');
    const [placeName, setPlaceName] = useState('');
    const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
    const [approximate, setApproximate] = useState(false);
    const mapRef = useRef<MapView | null>(null);
    const { scrollRef, scrollProps: keepCaretVisible, reveal } = useKeepCaretVisible();
    // A page sheet starts below the window's top, so the keyboard view needs that much offset to lift the form clear of
    // the keyboard (and the caret-follow above needs that lift: it keeps the field inside the visible part of the form).
    const screenKeyboard = useScreenKeyboardOffset();
    // Where the address box sits in the scroll content, for bringing it (and the map under it) into view.
    const addressY = useRef(0);
    // Where each field starts in the form's scroll, and the boxes to type in, for the button to take the member there.
    const fieldTop = useRef<Partial<Record<EventField | 'audience', number>>>({});
    const inputs = useRef<Partial<Record<EventField, TextInput | null>>>({});
    const placed = (field: EventField | 'audience') => (e: { nativeEvent: { layout: { y: number } } }) => { fieldTop.current[field] = e.nativeEvent.layout.y; };
    const boxRef = (field: EventField) => (input: TextInput | null) => { inputs.current[field] = input; };
    // The spot a new pin was placed at, kept while the pin shows Approximate, so the host can still choose it.
    const exactPin = useRef<{ lat: number; lng: number } | null>(null);
    const centreMap = (latitude: number, longitude: number) => {
        mapRef.current?.animateToRegion({ ...DEFAULT_REGION, latitude, longitude }, 400);
    };
    const [description, setDescription] = useState('');
    const [tags, setTags] = useState<string[]>([]);
    const [freeTags, setFreeTags] = useState<string[]>([]);
    const [photo, setPhoto] = useState<string | null>(null);
    /** The form emptied or refilled, counted: a photo picked before it, still being prepared, was for the event it held then. */
    const photoTurn = useRef(0);
    const [note, setNote] = useState('');
    // "Only people I let in see the note and chat" (DESIGN-global-member-privacy-fable.md §2.2): ticked where anyone can
    // join in a minute. Null until the host touches it, so a profile that arrives late still sets the default.
    const nodeProfile = useNodeProfile();
    const openMembership = hostLetsInDefault(nodeProfile?.features);
    const [hostLetsInChoice, setHostLetsIn] = useState<boolean | null>(null);
    const hostLetsIn = hostLetsInChoice ?? openMembership;
    // The event goes to exactly who the row shows (components/WhoSeesIt.tsx); an edit sends no audience and shows no row.
    const who = useWhoSeesIt(visible && !editOf, identity?.publicKey, group);
    const audienceGroupId = who.audience.scope === 'group' ? who.audience.groupId : null;
    // Post as: 'me', `ent:<enterprise pubkey>` for a keeper, or `group:<id>` for a convenor (core hostFits, the web's too).
    const [hostKey, setHostKey] = useState('me');
    const [isCopy, setIsCopy] = useState(false);
    // "Also show this on the global community": off, every time (DESIGN-list-on-global-fable.md §2).
    const [alsoOnGlobal, setAlsoOnGlobal] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    // Event times. The device's zone is read once per opening, the one Intl call (§7 item 7).
    const deviceTz = useMemo(() => (visible ? deviceTimeZone() : null), [visible]);
    const [online, setOnline] = useState(false);
    const [link, setLink] = useState('');
    const [zone, setZone] = useState<FormZone>(NO_ZONE);
    const [zonePicker, setZonePicker] = useState<{ open: boolean; query: string; error: string | null }>({ open: false, query: '', error: null });
    const [zoneList, setZoneList] = useState<EventZone[] | null>(null);
    // Each pin lookup takes a ticket; an answer for an older pin (or after a pick) is dropped.
    const zoneTicket = useRef(0);
    // The pin's zone as the node last answered it, and the lookup still on its way (Create waits for it).
    const pinZone = useRef<string | null>(null);
    const pendingZone = useRef<Promise<EventZone | null> | null>(null);
    // "Online" only where the node carries an online event (features.onlineEvents; absent = off: a node before event times
    // refuses one, and the worldwide one would hold it in its host's set alone, #1946 review finding 1). An event that is
    // already online keeps the choice, so its host can move it back to a place. (nodeProfile: read above, for the let-in default.)
    const onlineOffered = onlineEventsOn(nodeProfile?.features) || online || !!prefill?.online || !!editOf?.values.online;
    const deviceZone = (): FormZone => (deviceTz
        ? { tz: deviceTz, offsetMinutes: -new Date().getTimezoneOffset(), source: 'device', moved: false }
        : NO_ZONE);
    // The pin's zone, from the node. A node before event times (or no signal) answers nothing: the line stays away and
    // the node reads the clock at the pin itself.
    const lookupPinZone = (lat: number, lng: number) => {
        const ticket = ++zoneTicket.current;
        const asked = fetchEventZone(lat, lng);
        pendingZone.current = asked;
        asked.then(z => {
            if (ticket !== zoneTicket.current) return;
            const samePinZone = !!z && sameZone(pinZone.current, z.tz);
            pinZone.current = z?.tz ?? null;
            setZone(prev => {
                // A zone the host picked stays while the pin stays in the same zone (a nudge), as the node keeps it.
                if (prev.source === 'picked' && samePinZone) return prev;
                return z
                    ? { tz: z.tz, offsetMinutes: Number.isFinite(z.offsetMinutes) ? z.offsetMinutes : null, source: 'pin', moved: !!prev.tz && !sameZone(prev.tz, z.tz) }
                    : NO_ZONE;
            });
        });
    };

    // Android shows the OS dialog twice (date, then time); iOS shows one inline datetime spinner.
    const [picker, setPicker] = useState<{ field: Field; mode: 'date' | 'time'; draft: Date } | null>(null);

    const [enterprises, setEnterprises] = useState<{ publicKey: string; name: string }[]>([]);

    useEffect(() => {
        if (!visible || !identity?.publicKey) return;
        let cancelled = false;
        // The enterprises the member keeps, to post as: never asked where enterprises are in preview (utils/reads-own.ts;
        // the global node, where there are none).
        const key = identity.publicKey;
        readsOwn('enterprises', key)
            // The names only: an enterprise whose name couldn't be read is still offered, as "Enterprise".
            .then(reads => (reads ? Promise.all([getBalance(key), getTreasuries().catch(() => null)]) : null))
            .then((both) => {
                if (cancelled || !both) return;
                const [bal, treasuries] = both;
                const keeperOf: string[] = Array.isArray((bal as any)?.keeperOf) ? (bal as any).keeperOf : [];
                // ⚡ Bolt: O(1) Map lookup for enterprise treasuries by publicKey instead of O(T) .find() scans
                const treasuriesMap = new Map((treasuries || []).map(t => [t.publicKey, t.name]));
                setEnterprises(keeperOf.map(pk => ({
                    publicKey: pk,
                    name: treasuriesMap.get(pk) || t('Enterprise'),
                })));
            })
            .catch(() => {});
        // Centre the pin map on the member only if they have already allowed location; never prompt here.
        // A carried-in pin wins: it is a place the member has just chosen, and recentring on their own
        // position would quietly drag the map off it.
        if (!initialPin) {
            Location.getForegroundPermissionsAsync()
                .then(async ({ status }) => {
                    if (status !== 'granted') return;
                    const last = await Location.getLastKnownPositionAsync();
                    if (!cancelled && last) centreMap(last.coords.latitude, last.coords.longitude);
                })
                .catch(() => {});
        }
        return () => { cancelled = true; };
    }, [visible, identity?.publicKey]);

    const hostOptions: HostOption[] = [
        { key: 'me', label: t('Me', undefined, 'post as'), authorPubkey: identity?.publicKey || '', groupId: null },
        ...enterprises.map(e => ({ key: `ent:${e.publicKey}`, label: e.name, authorPubkey: e.publicKey, groupId: null })),
        // The enterprise picked, or named by a copy, when the list of theirs doesn't have it (not answered, or no longer theirs):
        // still named, for the event goes out from it. The node refuses one they don't keep.
        ...(hostKey.startsWith('ent:') && !enterprises.some(e => hostKey === `ent:${e.publicKey}`)
            ? [{ key: hostKey, label: t('Enterprise'), authorPubkey: hostKey.slice('ent:'.length), groupId: null }] : []),
        ...who.groups.filter(g => g.convenor).map(g => ({ key: `group:${g.id}`, label: g.name, authorPubkey: identity?.publicKey || '', groupId: g.id })),
    ];
    // The host the form stands by: the one picked, while it can host for the audience the row shows; else Me, never another host.
    // It says who posts the event. Who sees it is the row's alone (`audienceGroupId`), whatever became of the host.
    const host = hostOptions.find(h => h.key === hostKey && hostFits(h.key, who.audience)) ?? hostOptions[0];
    // An enterprise hosts for the whole community: the node refuses an enterprise event aimed at a group,
    // and it used to do so with a message about signatures (#1054). So the pair cannot be chosen here.
    const enterpriseHosts = host.key.startsWith('ent:');
    // The member's own new event for the whole community, on a local community: what "Also show this on the global community" is for.
    const ownForEveryone = !editOf && who.audience.scope === 'public' && host.key === 'me' && nodeProfile?.profile === 'local';

    const reset = () => {
        setTitle(''); setStart(null); setEnd(null); setPlaceName(''); setPin(null); setApproximate(false); exactPin.current = null;
        setDescription(''); setTags([]); setFreeTags([]); setPhoto(null); photoTurn.current += 1; setNote(''); who.fresh(); setHostKey('me'); setPicker(null);
        setOnline(false); setLink(''); setZone(NO_ZONE); setZonePicker({ open: false, query: '', error: null });
        zoneTicket.current++;
        setIsCopy(false); setHostLetsIn(null);
        setRepeat('never'); setRepeatUntil('');
        setAlsoOnGlobal(false);
    };

    // Fill the form from the copied event, once per opening: a host who then edits a field must not have it
    // written over by a re-render. Everything carries over EXCEPT the two dates — picking the new date is the
    // one thing this screen is open for — and the photo, which the node serves as a URL that create cannot take.
    const appliedPrefill = useRef<EventCopy | null>(null);
    useEffect(() => {
        if (!visible) { appliedPrefill.current = null; return; }
        if (!prefill || appliedPrefill.current === prefill) return;
        appliedPrefill.current = prefill;
        setIsCopy(true);
        setTitle(prefill.title);
        setDescription(prefill.description);
        setTags([]);
        setFreeTags([]);
        setPlaceName(prefill.placeName);
        setNote(prefill.privateNote);
        setStart(null); setEnd(null); setPicker(null); setPhoto(null); photoTurn.current += 1;
        // A copy is a one-off until its host says otherwise.
        setRepeat('never'); setRepeatUntil('');
        setApproximate(false); exactPin.current = null;
        who.put(prefill.groupId ? audienceOfGroup(prefill.groupId) : EVERYONE);
        setHostKey(prefill.enterprisePubkey ? `ent:${prefill.enterprisePubkey}` : prefill.groupId ? `group:${prefill.groupId}` : 'me');
        setOnline(prefill.online);
        setLink(prefill.link);
        setZone(prefill.online ? deviceZone() : NO_ZONE);
        if (!prefill.online && prefill.lat != null && prefill.lng != null) {
            setPin({ lat: prefill.lat, lng: prefill.lng });
            centreMap(prefill.lat, prefill.lng);
            lookupPinZone(prefill.lat, prefill.lng);
        } else {
            setPin(null);
        }
    }, [visible, prefill, identity?.publicKey]);

    // Edit: fill every field from the event, once per opening, so typing is never written over by a re-render.
    const appliedEdit = useRef<NewEventModalProps['editOf']>(null);
    useEffect(() => {
        if (!visible) { appliedEdit.current = null; return; }
        if (!editOf || appliedEdit.current === editOf) return;
        appliedEdit.current = editOf;
        const v = editOf.values;
        setIsCopy(false);
        setTitle(v.title);
        setDescription(v.description);
        const editTags = (v as any)?.tags;
        setTags(Array.isArray(editTags) ? editTags : (typeof editTags === 'string' ? editTags.split(' ').filter(Boolean) : []));
        setFreeTags(v.freeTags ?? []);
        setStart(v.start);
        setEnd(v.end);
        setRepeat(v.repeat ?? 'never');
        setRepeatUntil(v.repeatUntil ?? '');
        setPlaceName(v.placeName);
        setNote(v.privateNote);
        setHostLetsIn(v.hostLetsIn);
        setPhoto(v.photo);
        setPicker(null);
        setOnline(v.online === true);
        setLink(v.link ?? '');
        // The event's own zone, as the node holds it; where it came from is not known now, so no "(where the pin is)".
        setZone({ tz: v.tz ?? null, offsetMinutes: v.tzOffsetMinutes ?? null, source: v.online && sameZone(v.tz, deviceTz) ? 'device' : null, moved: false });
        setApproximate(false); exactPin.current = null;
        if (v.lat != null && v.lng != null) {
            setPin({ lat: v.lat, lng: v.lng });
            centreMap(v.lat, v.lng);
        } else {
            setPin(null);
        }
    }, [visible, editOf]);

    // A pin the member dropped on the map before tapping + carries in as the place, once per opening so a
    // later move of the pin is not written over by a re-render. A copy brings its own pin, so it wins.
    const appliedInitialPin = useRef(false);
    useEffect(() => {
        if (!visible) { appliedInitialPin.current = false; return; }
        if (prefill || editOf || appliedInitialPin.current || !initialPin) return;
        appliedInitialPin.current = true;
        // A new pin, as a tap in the form is: Approximate from the start where anyone can join (freshEventPin).
        placePin(initialPin.lat, initialPin.lng);
        centreMap(initialPin.lat, initialPin.lng);
    }, [visible, prefill, initialPin]);

    const openPicker = (field: Field) => {
        Keyboard.dismiss();
        const base = field === 'start'
            ? (start ?? nextWholeHour())
            : (end ?? (start ? defaultEventEnd(start) : defaultEventEnd(nextWholeHour())));
        setPicker({ field, mode: 'date', draft: base });
    };

    const commit = (field: Field, value: Date) => {
        if (field === 'start') setStart(value); else setEnd(value);
    };

    const onPickerChange = (event: DateTimePickerEvent, selected?: Date) => {
        if (!picker) return;
        if (Platform.OS === 'ios') {
            if (selected) setPicker({ ...picker, draft: selected });
            return;
        }
        if (event.type !== 'set' || !selected) { setPicker(null); return; }
        if (picker.mode === 'date') {
            const d = new Date(picker.draft);
            d.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
            setPicker({ field: picker.field, mode: 'time', draft: d });
        } else {
            const d = new Date(picker.draft);
            d.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
            setPicker(null);
            commit(picker.field, d);
        }
    };

    // Where anyone can join, a new pin starts Approximate (freshEventPin); "Use the exact spot" takes it back.
    const placePin = (lat: number, lng: number) => {
        const fresh = freshEventPin(lat, lng, openMembership);
        exactPin.current = fresh.exact;
        setPin(fresh.pin);
        setApproximate(fresh.approximate);
        // Moving the pin re-asks its zone; the clocks the host typed stay, and the line says "Times are now Accra time".
        // Asked at the pin as it shows: an Approximate one never sends the exact spot to the node (#1965).
        lookupPinZone(fresh.pin.lat, fresh.pin.lng);
    };

    const chooseExactPin = () => {
        if (!exactPin.current) return;
        setPin(exactPin.current);
        setApproximate(false);
        lookupPinZone(exactPin.current.lat, exactPin.current.lng);
    };

    const chooseOnline = (next: boolean) => {
        if (next === online || (next && !onlineOffered)) return;
        Keyboard.dismiss();
        setOnline(next);
        zoneTicket.current++;
        setZonePicker(p => ({ ...p, open: false }));
        if (next) setZone(deviceZone());
        else if (pin) { setZone(NO_ZONE); lookupPinZone(pin.lat, pin.lng); }
        else setZone(NO_ZONE);
    };

    const openZonePicker = () => {
        Keyboard.dismiss();
        setZonePicker({ open: true, query: '', error: null });
        if (zoneList) return;
        fetchEventZones()
            .then(zones => setZoneList(zones))
            .catch(e => setZonePicker(p => ({
                ...p,
                error: isRouteMissing(e)
                    ? t("This community's node does not offer time zones yet.")
                    : t('The list of time zones could not be loaded. Try again when you have signal.'),
            })));
    };

    const pickZone = (z: EventZone) => {
        zoneTicket.current++;
        setZone({ tz: z.tz, offsetMinutes: z.offsetMinutes, source: 'picked', moved: false });
        setZonePicker({ open: false, query: '', error: null });
    };

    // The zone's offset for the form's past check; the phone's own zone uses the Date itself, which knows its DST.
    const zoneOffset = zone.source === 'device' ? null : zone.offsetMinutes;
    // The pickers' floor is this phone's now, which is only right when the clocks are this phone's zone's.
    const clocksAreDevice = !zone.tz || sameZone(zone.tz, deviceTz);
    const zoneLine = eventZoneLine({ online, tz: zone.tz, source: zone.source, deviceTz, offsetMinutes: zone.offsetMinutes, moved: zone.moved });

    const placePinAtMyLocation = async () => {
        try {
            const permission = await Location.getForegroundPermissionsAsync();
            let status = permission.status;
            const canAskAgain = permission.canAskAgain;
            if (status !== 'granted' && canAskAgain) {
                status = (await Location.requestForegroundPermissionsAsync()).status;
            } else if (status !== 'granted') {
                Alert.alert(t('Location is off'), t('Allow location in settings, or tap the map to place the pin.'), [
                    { text: t('Cancel'), style: 'cancel' },
                    { text: t('Open Settings'), onPress: () => Linking.openSettings() },
                ]);
                return;
            }
            if (status !== 'granted') return;
            // Also on a phone without Google Play services (utils/device-position.ts); none found is the same "unavailable".
            const here = await readDevicePosition(Location);
            if (!here) throw new Error('no position');
            placePin(here.latitude, here.longitude);
            centreMap(here.latitude, here.longitude);
        } catch {
            Alert.alert(t('Location unavailable'), t('Tap the map to place the pin instead.'));
        }
    };

    // An address picked from the search is placed exactly as a tap on the map would be, so Approximate still
    // applies the same way; an empty Place name takes the result's short name. Then the map scrolls into view.
    const pickAddress = (result: AddressResult) => {
        placePin(result.lat, result.lng);
        centreMap(result.lat, result.lng);
        setPlaceName(prev => placeNameAfterPick(prev, result, EVENT_PLACE_NAME_MAX));
        // Scroll to the address box, not the map: the map's offset is stale while the match list collapses, and
        // the box's is not. With the list gone the map sits right under it, in view even at 320dp and 1.3x.
        setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, addressY.current - 8), animated: true }), 50);
    };

    const makeApproximate = () => {
        if (!pin) return;
        if (!approximate) exactPin.current = pin;
        setPin(approximatePin(pin.lat, pin.lng));
        setApproximate(true);
    };

    const pickPhoto = () => {
        Keyboard.dismiss();
        try {
            const turn = photoTurn.current;
            askForPostPhoto((photo) => { if (turn === photoTurn.current) setPhoto(photo); });
        } catch (e: any) {
            Alert.alert(t('Photo not added'), e?.message || t('Could not open your photos.'));
        }
    };

    const editValues = (): EventEditValues => ({
        title, description, tags, freeTags, start, end, placeName, lat: pin?.lat ?? null, lng: pin?.lng ?? null, privateNote: note, photo,
        online, link, tz: zone.tz, tzOffsetMinutes: zoneOffset,
        hostLetsIn, repeat, repeatUntil,
    });
    const editCheck = editOf ? buildEventEditPatch(editOf.values, editValues()) : null;

    /** To the first thing wanting, with its words; a box to type in gets the keyboard once they are read. */
    const goToField = (field: EventField | 'audience' | null, title: string, words: string) => {
        if (field) scrollRef.current?.scrollTo({ y: Math.max(0, (fieldTop.current[field] ?? 0) - 8), animated: true });
        // The button itself says Add a photo, so it opens the photos, as the Offer and Need form's does.
        if (field === 'photo') { void pickPhoto(); return; }
        const input = field && field !== 'audience' ? inputs.current[field] : null;
        if (input) Alert.alert(title, words, [{ text: t('OK'), onPress: () => input.focus() }]);
        else Alert.alert(title, words);
    };

    const handleSave = async () => {
        Keyboard.dismiss();
        if (!editOf || !editCheck) return;
        if (!editCheck.ok) {
            goToField(eventErrorField(editCheck), t('Almost there'), editCheck.error);
            return;
        }
        if (photoMissing) {
            goToField('photo', t('Almost there'), t('Add a photo first'));
            return;
        }
        if (Object.keys(editCheck.patch).length === 0) {
            onClose();
            return;
        }
        setSubmitting(true);
        try {
            const out: { eventTimeAdjusted?: any } = {};
            const saved = await updateEvent(editOf.id, editCheck.patch, out);
            const dst = eventTimeAdjustedText(out.eventTimeAdjusted, zone.tz);
            // The node's word on UPDATED: a new zone with the same offset (Lagos → Kinshasa) moves no instant, so it marks
            // nothing and tells nobody (#1946 review, finding 6).
            const told = editCheck.notifies && saved?.eventState !== 'scheduled';
            const done = told ? t('It now shows UPDATED, and everyone going has been told.') : t('Your changes are saved.');
            reset();
            Alert.alert(t('Event saved'), [done, ...dst].join('\n\n'));
            onSaved?.(saved);
            onClose();
        } catch (err: any) {
            // A repeating event's refusals are the node's own sentences, in the member's language (DESIGN-event-times §8);
            // so are the phone's own (utils/db.ts updateEvent and _signedRequest: components/event-lines.ts).
            Alert.alert(t('Event not saved'), eventLineWords(repeatRefusalText(err?.message)) || t('The node did not accept the change.'));
        } finally {
            setSubmitting(false);
        }
    };

    const handleCreate = async () => {
        Keyboard.dismiss();
        if (!identity?.publicKey) {
            Alert.alert(t('Error'), t('No member identity found. Please set up your profile.'));
            return;
        }
        let tz = zone.tz;
        let tzOffsetMinutes = zoneOffset;
        if (!online && pin && !tz && pendingZone.current) {
            // The pin's zone is still on its way (or never came): wait for it rather than save a clock the host has not
            // seen labelled. A zone that is not this phone's is shown first; Create again saves (#1946 review, finding 5).
            setSubmitting(true);
            const z = await pendingZone.current.catch(() => null);
            setSubmitting(false);
            if (z && !sameZone(z.tz, deviceTz)) {
                Alert.alert(t('Check the times'), t('The times are {zone}, where the pin is. Check them, then tap Create again.', { zone: zoneLabelFor(z.tz, z.offsetMinutes) }));
                return;
            }
            if (z) { tz = z.tz; tzOffsetMinutes = null; }
        }
        const built = buildEventDraft({
            title, description, start, end, placeName,
            lat: pin?.lat ?? null, lng: pin?.lng ?? null,
            privateNote: note, audienceGroupId, authorPubkey: host.authorPubkey || identity.publicKey,
            online, link, tz, tzOffsetMinutes,
            hostLetsIn, repeat, repeatUntil,
        });
        if (!built.ok) {
            goToField(eventErrorField(built), t('Almost there'), built.error);
            return;
        }
        if (!photo) {
            goToField('photo', t('Almost there'), t('Add a photo first'));
            return;
        }
        if (who.held) {
            goToField('audience', t('Who can see this?'), t(AUDIENCE_WORDS.held));
            return;
        }
        setSubmitting(true);
        try {
            const answer = await createPost({
                id: Crypto.randomUUID(),
                ...built.draft,
                photos: photo ? JSON.stringify([photo]) : null,
                created_at: new Date().toISOString(),
                ...(tags.length > 0 ? { tags } : {}),
                ...(freeTags.length > 0 ? { freeTags } : {}),
            });
            const dst = eventTimeAdjustedText(answer?.eventTimeAdjusted, tz);
            const done = t('Your event is in the Market feed.');
            if (alsoOnGlobal && ownForEveryone && answer?.post) void showEventOnGlobal(answer.post, identity).catch(() => {});
            reset();
            Alert.alert(t('Event created'), [done, ...dst].join('\n\n'));
            onSuccess?.();
            onClose();
        } catch (err: any) {
            // Refused for a group they are no longer in, or one that closed: the list says so, and the row asks.
            if (who.audience.scope === 'group') who.reload();
            // The node's repeat refusals and the phone's own (utils/db.ts createPost), as on Save above.
            Alert.alert(t('Event not created'), eventLineWords(repeatRefusalText(err?.message)) || t('The node did not accept the event.'));
        } finally {
            setSubmitting(false);
        }
    };

    const dateRow = (field: Field, label: string, value: Date | null, placeholder: string) => (
        <View style={styles.field} onLayout={placed(field)}>
            <Text style={styles.label}>{label}</Text>
            <View style={styles.dateRow}>
                <Pressable
                    style={[styles.input, styles.dateBtn]}
                    onPress={() => openPicker(field)}
                    accessibilityRole="button"
                    accessibilityLabel={value ? t('{label}: {value}. Change', { label, value: formatPickerValue(value) }) : t('{label}: {placeholder}', { label, placeholder })}
                >
                    <Text style={[styles.dateText, !value && { color: colors.text.muted }]} numberOfLines={1}>
                        {value ? formatPickerValue(value) : placeholder}
                    </Text>
                </Pressable>
                {field === 'end' && value && (
                    <Pressable
                        onPress={() => setEnd(null)}
                        style={styles.clearBtn}
                        accessibilityRole="button"
                        accessibilityLabel={t('Clear end time')}
                    >
                        <Text style={styles.clearText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Clear')}</Text>
                    </Pressable>
                )}
            </View>
            {picker?.field === field && (
                <View>
                    <DateTimePicker
                        key={`${picker.field}-${picker.mode}`}
                        value={picker.draft}
                        mode={Platform.OS === 'ios' ? 'datetime' : picker.mode}
                        display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                        minimumDate={field === 'end' && start ? start : clocksAreDevice ? new Date() : undefined}
                        onChange={onPickerChange}
                    />
                    {Platform.OS === 'ios' && (
                        <Pressable
                            style={styles.doneBtn}
                            onPress={() => { commit(picker.field, picker.draft); setPicker(null); }}
                            accessibilityRole="button"
                            accessibilityLabel={t('Done')}
                        >
                            <Text style={styles.doneText}>{t('Done')}</Text>
                        </Pressable>
                    )}
                </View>
            )}
        </View>
    );

    const chip = (key: string, label: string, selected: boolean, onPress: () => void) => (
        <Pressable
            key={key}
            onPress={onPress}
            style={[styles.chip, selected && styles.chipSelected]}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
        >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]} numberOfLines={1}>{label}</Text>
        </Pressable>
    );

    const photoMissing = editOf ? (Boolean(editOf.values.photo) && !photo) : !photo;
    // What the button finds wanting first, by the same check the press makes. It is greyed then, and still pressed: the press
    // goes there. It is off only while sending.
    const check = editOf ? editCheck : buildEventDraft({
        title, description, start, end, placeName, lat: pin?.lat ?? null, lng: pin?.lng ?? null, privateNote: note,
        audienceGroupId, authorPubkey: host.authorPubkey || identity?.publicKey || '', online, link,
        tz: zone.tz, tzOffsetMinutes: zoneOffset, hostLetsIn, repeat, repeatUntil,
    });
    const wantsPhoto = photoMissing && check?.ok !== false;
    const greyed = submitting || photoMissing || check?.ok === false;

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onShow={onShow}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={screenKeyboard.keyboardVerticalOffset} onLayout={screenKeyboard.onScreenLayout}>
                <View style={styles.container}>
                    <View style={[styles.header, { paddingTop: HEADER_PAD_TOP + topInset }]}>
                        <Pressable onPress={onClose} hitSlop={12} style={styles.headerBtn} accessibilityRole="button" accessibilityLabel={t('Cancel')}>
                            <Text style={styles.cancelText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Cancel')}</Text>
                        </Pressable>
                        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{editOf ? t('Edit Event') : isCopy ? t('Copy Event') : t('New Event')}</Text>
                        <Pressable
                            onPress={editOf ? handleSave : handleCreate}
                            disabled={submitting}
                            style={[styles.postBtn, greyed && { opacity: 0.5 }]}
                            accessibilityRole="button"
                            accessibilityLabel={editOf ? (submitting ? t('Saving event') : t('Save changes')) : (submitting ? t('Creating event') : t('Create event'))}
                            accessibilityHint={editOf ? t('Saves changes to this event') : isCopy ? t('Creates a copy of this event') : t('Publishes your new event to the Market feed')}
                            accessibilityState={{ disabled: submitting, busy: submitting }}
                        >
                            {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.postText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{wantsPhoto ? t('📷 Add a photo') : editOf ? t('Save') : t('Create')}</Text>}
                        </Pressable>
                    </View>

                    <ScrollView ref={scrollRef} {...keepCaretVisible} style={styles.body} contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
                        <View style={styles.field} onLayout={placed('title')}>
                            <Text style={styles.label}>{t('TITLE *')}</Text>
                            <TextInput
                                ref={boxRef('title')}
                                style={styles.input}
                                placeholder={t('e.g. Working bee at the hall')}
                                placeholderTextColor={colors.text.muted}
                                value={title}
                                onChangeText={setTitle}
                                maxLength={EVENT_TITLE_MAX}
                                accessibilityLabel={t('Event title')}
                            />
                        </View>

                        {isCopy && (
                            <Text style={styles.copyNote}>
                                {t('Copied from your last one. Pick the new date and time. The photo is not copied — add one again if you want.')}
                            </Text>
                        )}
                        {dateRow('start', t('STARTS *'), start, t('Pick a date and time'))}
                        {dateRow('end', t('ENDS (OPTIONAL)'), end, start ? t('2 hours after start ({time})', { time: formatDate(defaultEventEnd(start), 'time') }) : t('2 hours after start if blank'))}
                        {zoneLine && (
                            <View style={styles.zoneLine} accessibilityLiveRegion="polite">
                                <Text style={styles.zoneText}>
                                    {'prompt' in zoneLine ? zoneLine.prompt : (
                                        <>{zoneLine.before}<Text style={styles.zoneStrong}>{zoneLine.zone}</Text>{zoneLine.after}</>
                                    )}
                                </Text>
                                <Pressable
                                    onPress={zonePicker.open ? () => setZonePicker(p => ({ ...p, open: false })) : openZonePicker}
                                    style={styles.zoneChange}
                                    accessibilityRole="button"
                                    accessibilityState={{ expanded: zonePicker.open }}
                                    accessibilityLabel={'prompt' in zoneLine ? t('Pick a time zone') : t('Change the time zone, now {zone}', { zone: zoneLine.zone })}
                                >
                                    <Text style={styles.zoneChangeText} numberOfLines={1}>{zonePicker.open ? t('Close') : 'prompt' in zoneLine ? t('Pick') : t('Change')}</Text>
                                </Pressable>
                            </View>
                        )}
                        {zonePicker.open && (
                            <View style={styles.zonePanel}>
                                <TextInput
                                    style={styles.input}
                                    placeholder={t('Search a city or zone')}
                                    placeholderTextColor={colors.text.muted}
                                    value={zonePicker.query}
                                    onChangeText={q => setZonePicker(p => ({ ...p, query: q }))}
                                    autoCorrect={false}
                                    autoCapitalize="none"
                                    accessibilityLabel={t('Search time zones')}
                                />
                                {zonePicker.error ? (
                                    <Text style={styles.helper}>{zonePicker.error}</Text>
                                ) : !zoneList ? (
                                    <ActivityIndicator style={{ marginTop: 10 }} color={EVENT_ACCENT} />
                                ) : (() => {
                                    const found = filterZones(zoneList, zonePicker.query);
                                    return (<>
                                        {found.slice(0, ZONE_ROWS).map(z => {
                                            const selected = sameZone(z.tz, zone.tz);
                                            return (
                                                <Pressable
                                                    key={z.tz}
                                                    onPress={() => pickZone(z)}
                                                    style={styles.zoneRow}
                                                    accessibilityRole="button"
                                                    accessibilityState={{ selected }}
                                                    accessibilityLabel={zonePickerEntry(z)}
                                                >
                                                    <Text style={[styles.zoneRowText, selected && styles.zoneRowSelected]} numberOfLines={1}>
                                                        {zonePickerEntry(z)}{selected ? ' ✓' : ''}
                                                    </Text>
                                                </Pressable>
                                            );
                                        })}
                                        {found.length === 0 && <Text style={styles.helper}>{t('No time zone matches that.')}</Text>}
                                        {found.length > ZONE_ROWS && <Text style={styles.helper}>{tn(found.length - ZONE_ROWS, '{n} more. Type a city to narrow the list.', '{n} more. Type a city to narrow the list.')}</Text>}
                                    </>);
                                })()}
                            </View>
                        )}

                        <View onLayout={placed('repeat')}>
                            <EventRepeatFields start={start} end={end} repeat={repeat} until={repeatUntil} onRepeatChange={setRepeat} onUntilChange={setRepeatUntil}
                                kept={editOf?.values.start ? { firstDate: deviceLocalClock(editOf.values.start).slice(0, 10), rule: editOf.values.repeatRule ?? null } : null} />
                        </View>

                        {onlineOffered && (
                            <View style={styles.field}>
                                <Text style={styles.label}>{t('WHERE')}</Text>
                                <View style={styles.chipWrap}>
                                    {chip('place', t('At a place'), !online, () => chooseOnline(false))}
                                    {chip('online', t('Online'), online, () => chooseOnline(true))}
                                </View>
                            </View>
                        )}

                        {online ? (
                            <View style={styles.field} onLayout={placed('link')}>
                                <Text style={styles.label}>{t('LINK TO JOIN')}</Text>
                                <TextInput
                                    ref={boxRef('link')}
                                    style={styles.input}
                                    placeholder={t('https://')}
                                    placeholderTextColor={colors.text.muted}
                                    value={link}
                                    onChangeText={setLink}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    keyboardType="url"
                                    maxLength={EVENT_LINK_MAX}
                                    accessibilityLabel={t('Link to join')}
                                />
                                <Text style={styles.helper}>{hostLetsIn ? t(EVENT_TIME_WORDS.linkHintLetIn) : t(EVENT_TIME_WORDS.linkHint)}</Text>
                            </View>
                        ) : (<>
                        <View style={styles.field} onLayout={placed('placeName')}>
                            <Text style={styles.label}>{t('PLACE NAME *')}</Text>
                            <TextInput
                                ref={boxRef('placeName')}
                                style={styles.input}
                                placeholder={t('e.g. The old bowls club')}
                                placeholderTextColor={colors.text.muted}
                                value={placeName}
                                onChangeText={setPlaceName}
                                maxLength={EVENT_PLACE_NAME_MAX}
                                accessibilityLabel={t('Place name')}
                            />
                            {/* Where anyone can join, the place name is the one place everyone who can see the event reads
                                (DESIGN-global-member-privacy-fable.md §4); a typed street address gets a gentle nudge. */}
                            {openMembership && (
                                <Text style={styles.helper} testID="event-place-helper">
                                    {looksLikeStreetAddress(placeName) ? t(PLACE_WORDS.addressNudge) : t(PLACE_WORDS.nameHelper)}
                                </Text>
                            )}
                        </View>

                        <View style={styles.field} onLayout={(e) => { addressY.current = e.nativeEvent.layout.y; }}>
                            <Text style={styles.label}>{t('FIND AN ADDRESS')}</Text>
                            <AddressSearch
                                accent={EVENT_ACCENT}
                                onPick={pickAddress}
                                onResultsShown={() => scrollRef.current?.scrollTo({ y: Math.max(0, addressY.current - 8), animated: true })}
                            />
                        </View>

                        <View style={styles.field} onLayout={placed('pin')}>
                            <Text style={styles.label}>{t('PIN ON THE MAP *')}</Text>
                            <View style={styles.mapBox}>
                                {HAS_MAPS_KEY ? (
                                    <MapView
                                        key={mapSchemeKey(Platform.OS, theme === 'dark')}
                                        style={StyleSheet.absoluteFill}
                                        provider={PROVIDER_DEFAULT}
                                        userInterfaceStyle={theme}
                                        customMapStyle={theme === 'dark' ? darkMapStyle : undefined}
                                        ref={mapRef}
                                        initialRegion={DEFAULT_REGION}
                                        onMapReady={() => { if (pin) centreMap(pin.lat, pin.lng); }}
                                        onPress={(e) => placePin(e.nativeEvent.coordinate.latitude, e.nativeEvent.coordinate.longitude)}
                                        toolbarEnabled={false}
                                    >
                                        {pin && (
                                            <Marker
                                                coordinate={{ latitude: pin.lat, longitude: pin.lng }}
                                                pinColor={EVENT_ACCENT}
                                                draggable
                                                onDragEnd={(e) => placePin(e.nativeEvent.coordinate.latitude, e.nativeEvent.coordinate.longitude)}
                                            />
                                        )}
                                    </MapView>
                                ) : (
                                    <View style={[StyleSheet.absoluteFill, styles.mapFallback]}>
                                        <Text style={styles.helper}>{t('The map is not available in this build. Use your location.')}</Text>
                                    </View>
                                )}
                            </View>
                            <Text style={styles.helper} numberOfLines={2}>
                                {/* The coordinates as a map writes them (a dot, every language): a place's code, not a number to read. */}
                                {pin
                                    ? (approximate
                                        ? t('Approximate pin · {lat}, {lng}', { lat: pin.lat.toFixed(3), lng: pin.lng.toFixed(3) })
                                        : t('Exact pin · {lat}, {lng}', { lat: pin.lat.toFixed(5), lng: pin.lng.toFixed(5) }))
                                    : t('Tap the map to place the pin.')}
                            </Text>
                            <View style={styles.pinActions}>
                                <Pressable onPress={placePinAtMyLocation} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel={t('Use my location for the pin')}>
                                    <Text style={styles.secondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('📍 Use my location')}</Text>
                                </Pressable>
                            </View>
                            <View style={styles.warningBox}>
                                <Text style={styles.warningTitle}>{t(LINES.pinWarning)}</Text>
                                <Text style={styles.warningBody}>{t(LINES.pinHint)}</Text>
                                <Pressable
                                    onPress={makeApproximate}
                                    disabled={!pin || approximate}
                                    style={[styles.secondaryBtn, styles.approxBtn, (!pin || approximate) && styles.secondaryBtnDisabled]}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('Approximate the pin to about 100 metres')}
                                    accessibilityState={{ disabled: !pin || approximate, selected: approximate }}
                                >
                                    <Text style={[styles.secondaryText, (!pin || approximate) && styles.secondaryTextDisabled]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{approximate ? t('Approximate ✓') : t('Approximate (~100 m)')}</Text>
                                </Pressable>
                                {approximate && exactPin.current && (
                                    <Pressable
                                        onPress={chooseExactPin}
                                        style={[styles.secondaryBtn, styles.approxBtn]}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Use the exact spot')}
                                        testID="event-pin-exact"
                                    >
                                        <Text style={styles.secondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Use the exact spot')}</Text>
                                    </Pressable>
                                )}
                            </View>
                        </View>
                        </>)}

                        <View style={styles.field} onLayout={placed('description')}>
                            <Text style={styles.label}>{t('DESCRIPTION')}</Text>
                            <TextInput
                                ref={boxRef('description')}
                                style={[styles.input, styles.textArea]}
                                placeholder={t('What is happening, and who is it for?')}
                                placeholderTextColor={colors.text.muted}
                                value={description}
                                onChangeText={setDescription}
                                multiline
                                accessibilityLabel={t('Description')}
                            />
                        </View>

                        <View style={styles.field}>
                            <TagPicker
                                value={tags}
                                onChange={setTags}
                                freeTags={freeTags}
                                onFreeTagsChange={setFreeTags}
                                category="general"
                                title={title}
                                description={description}
                            />
                        </View>

                        <View style={styles.field} onLayout={placed('photo')}>
                            <Text style={styles.label}>{editOf && !editOf.values.photo ? t('PHOTO (OPTIONAL)') : t('PHOTO *')}</Text>
                            <View style={styles.photoRow}>
                                {photo ? (
                                    <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" accessibilityLabel={t('Event photo')} />
                                ) : null}
                                <Pressable onPress={photo ? () => setPhoto(null) : pickPhoto} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel={photo ? t('Remove photo') : t('Add a photo')}>
                                    <Text style={styles.secondaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{photo ? t('Remove photo') : t('📷 Add a photo')}</Text>
                                </Pressable>
                            </View>
                        </View>

                        <View style={styles.field} onLayout={placed('note')}>
                            <Text style={styles.label}>{t('NOTE FOR PEOPLE WHO ARE GOING')}</Text>
                            <TextInput
                                ref={boxRef('note')}
                                style={[styles.input, styles.textArea]}
                                placeholder={t('Gate code, parking, what to bring')}
                                placeholderTextColor={colors.text.muted}
                                value={note}
                                onChangeText={setNote}
                                multiline
                                maxLength={EVENT_PRIVATE_NOTE_MAX}
                                accessibilityLabel={t('Note for people who are going')}
                            />
                            <Text style={styles.helper} testID="event-note-helper">{privateNoteHelper(hostLetsIn, openMembership)}</Text>
                            <Pressable
                                onPress={() => setHostLetsIn(!hostLetsIn)}
                                style={styles.tickRow}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: hostLetsIn }}
                                accessibilityLabel={hostLetsInLabel()}
                                testID="event-host-lets-in"
                            >
                                <Text style={styles.tickBox}>{hostLetsIn ? '☑' : '☐'}</Text>
                                <View style={styles.tickTextCol}>
                                    <Text style={styles.tickTitle}>{hostLetsInLabel()}</Text>
                                    <Text style={styles.helper}>{hostLetsInHint()}</Text>
                                </View>
                            </Pressable>
                            {/* Unticked on this edit: the chat so far opens too, said before saving (the #1953 review's N1). */}
                            {editOf && hostLetsInOffWarning(editOf.values.hostLetsIn, hostLetsIn) && (
                                <Text style={styles.letInOffWarning} accessibilityLiveRegion="polite" testID="event-host-lets-in-off">
                                    {hostLetsInOffWarning(editOf.values.hostLetsIn, hostLetsIn)}
                                </Text>
                            )}
                        </View>

                        {editOf && editCheck?.ok && editCheck.notifies && (
                            <View style={styles.warningBox} accessibilityLiveRegion="polite">
                                <Text style={styles.warningTitle}>{t('You changed the time or place.')}</Text>
                                <Text style={styles.warningBody}>{t('The event will show UPDATED and everyone going will be told.')}</Text>
                            </View>
                        )}

                        <ShowOnGlobalTick enabled={ownForEveryone && !online} online={ownForEveryone && online} checked={alsoOnGlobal} onChange={setAlsoOnGlobal} />

                        {editOf ? (
                            <View style={styles.field}>
                                <Text style={styles.label}>{t('WHO CAN SEE IT')}</Text>
                                <Text style={styles.helper}>{t('{audience} Who can see it and who hosts it stay as they are.', { audience: editOf.audienceLabel })}</Text>
                            </View>
                        ) : (<>
                        {hostOptions.length > 1 && (
                            <View style={styles.field}>
                                <Text style={styles.label}>{t('POST AS')}</Text>
                                <View style={styles.chipWrap}>
                                    {hostOptions.map(h => chip(h.key, h.label, h.key === host.key, () => {
                                        setHostKey(h.key);
                                        // A group hosts for itself, an enterprise for the whole community.
                                        if (h.groupId) who.choose(audienceOfGroup(h.groupId));
                                        else if (h.key.startsWith('ent:')) who.choose(EVERYONE);
                                    }))}
                                </View>
                            </View>
                        )}

                        <View onLayout={placed('audience')}>
                            <WhoSeesItRow
                                reveal={reveal}
                                // A host who can't host for the new audience is let go, so it never comes back with a later one.
                                who={{ ...who, choose: (next) => { who.choose(next); setHostKey(h => (hostFits(h, next) ? h : 'me')); } }}
                                everyoneOnly={enterpriseHosts ? t('{name} hosts for the whole community, so this event is not group-only.', { name: host.label }) : undefined}
                            />
                        </View>
                        </>)}
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

function nextWholeHour(): Date {
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d;
}

const makeStyles = ({ colors, theme }: ThemeContextType) => {
    // The violet on its own is too dark to read as text on the dark card (about 2.8:1); buttons filled with it keep it.
    const accentText = colors.event.ink;
    return StyleSheet.create({
        // surface.app, not surface.page: page goes transparent when the doodle pattern is on, and nothing draws the
        // pattern inside a Modal, so the bare white window showed through and the light header text vanished in dark.
        container: { flex: 1, backgroundColor: colors.surface.app },
        header: {
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
            paddingHorizontal: 12, paddingTop: HEADER_PAD_TOP, paddingBottom: 10, borderBottomWidth: 1,
            borderBottomColor: colors.border.default, gap: 8,
        },
        headerBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 6, flexShrink: 0 },
        headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: colors.text.body },
        cancelText: { fontSize: 15, color: colors.text.secondary },
        postBtn: {
            backgroundColor: EVENT_ACCENT, paddingHorizontal: 16, minHeight: 40, borderRadius: 20,
            justifyContent: 'center', alignItems: 'center', flexShrink: 0,
        },
        postText: { fontSize: 14, fontWeight: '800', color: '#fff' },
        body: { flex: 1, paddingHorizontal: 16, paddingTop: 14 },
        field: { marginBottom: 16 },
        label: { fontSize: 11, fontWeight: '800', color: colors.text.secondary, letterSpacing: 0.5, marginBottom: 6 },
        input: {
            backgroundColor: colors.surface.card, borderWidth: 1,
            borderColor: colors.border.field, borderRadius: 12,
            paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: colors.text.body, minHeight: 48,
        },
        textArea: { minHeight: 80, textAlignVertical: 'top' },
        dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        dateBtn: { flex: 1, justifyContent: 'center' },
        dateText: { fontSize: 15, color: colors.text.heading },
        clearBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
        clearText: { fontSize: 13, fontWeight: '700', color: colors.feedback.danger.fg },
        doneBtn: { alignSelf: 'flex-end', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
        doneText: { fontSize: 15, fontWeight: '800', color: accentText },
        mapBox: {
            height: 180, borderRadius: 12, overflow: 'hidden', borderWidth: 1,
            borderColor: colors.border.strong, backgroundColor: colors.surface.subtle,
        },
        mapFallback: { justifyContent: 'center', alignItems: 'center', padding: 16 },
        helper: { fontSize: 12, color: colors.text.secondary, marginTop: 6, lineHeight: 16 },
        tickRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 10, minHeight: 44, paddingVertical: 4 },
        tickBox: { fontSize: 22, color: colors.text.body, marginRight: 8, lineHeight: 26 },
        tickTextCol: { flex: 1, minWidth: 0 },
        tickTitle: { fontSize: 14, fontWeight: '700', color: colors.text.body, lineHeight: 19 },
        letInOffWarning: { fontSize: 13, fontWeight: '600', color: colors.text.body, lineHeight: 18, marginTop: 6 },
        copyNote: {
            fontSize: 13, color: colors.text.secondary, lineHeight: 18, marginBottom: 12,
            padding: 10, borderRadius: 10, backgroundColor: colors.surface.subtle,
        },
        pinActions: { flexDirection: 'row', marginTop: 8 },
        secondaryBtn: {
            minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1,
            borderColor: colors.border.field, backgroundColor: colors.surface.card,
            justifyContent: 'center', alignItems: 'center', flexShrink: 1,
        },
        secondaryText: { fontSize: 14, fontWeight: '700', color: colors.text.body },
        // Dark: a faded card over the warning box's brown read as dark text on brown, so the button stays solid and
        // only its label dims. Light keeps the fade it always had.
        secondaryBtnDisabled: theme === 'dark'
            ? { backgroundColor: colors.surface.subtle, borderColor: colors.border.strong }
            : { opacity: 0.45 },
        secondaryTextDisabled: theme === 'dark' ? { color: colors.text.secondary } : {},
        warningBox: {
            marginTop: 10, padding: 12, borderRadius: 12, borderWidth: 1,
            backgroundColor: colors.feedback.warning.bg, borderColor: colors.feedback.warning.border,
        },
        warningTitle: { fontSize: 13, fontWeight: '800', color: colors.feedback.warning.fg },
        warningBody: { fontSize: 12, color: colors.text.body, marginTop: 4, lineHeight: 17 },
        approxBtn: { alignSelf: 'flex-start', marginTop: 10 },
        photoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
        photo: { width: 64, height: 64, borderRadius: 10, backgroundColor: colors.surface.subtle },
        chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
        chip: {
            minHeight: 44, maxWidth: '100%', paddingHorizontal: 14, borderRadius: 22, borderWidth: 1,
            borderColor: colors.border.field, backgroundColor: colors.surface.card,
            justifyContent: 'center',
        },
        chipSelected: { borderColor: EVENT_ACCENT, backgroundColor: colors.tile.event.tint },
        chipText: { fontSize: 14, fontWeight: '600', color: colors.text.secondary },
        chipTextSelected: { fontWeight: '800', color: accentText },
        zoneLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, marginTop: -8, marginBottom: 12 },
        zoneText: { flexShrink: 1, fontSize: 13, color: colors.text.secondary, lineHeight: 18 },
        zoneStrong: { fontWeight: '800', color: colors.text.body },
        zoneChange: { minHeight: 48, minWidth: 48, justifyContent: 'center', flexShrink: 0 },
        zoneChangeText: { fontSize: 14, fontWeight: '700', color: colors.text.link },
        zonePanel: {
            marginTop: -4, marginBottom: 16, padding: 10, borderRadius: 12, borderWidth: 1,
            borderColor: colors.border.default, backgroundColor: colors.surface.subtle,
        },
        zoneRow: { minHeight: 44, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: colors.border.default },
        zoneRowText: { fontSize: 15, color: colors.text.body },
        zoneRowSelected: { fontWeight: '800', color: accentText },
    });
};
