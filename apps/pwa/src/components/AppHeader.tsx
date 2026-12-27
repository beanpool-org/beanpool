/**
 * App.tsx's mobile header row and its side bar's status rows, in their own file so e2e/header-alerts-harness.tsx draws the
 * very rows the app does, and can change the tab and the needs on one mounted header as the app does (PR #2478's deciding
 * review measured a copy of App's row, and a copy drifts).
 */
import type { ReactNode } from 'react';
import { t } from '@beanpool/core';
import { SyncStatus } from './SyncStatus';
import { HeaderControls, HeaderTitle, HEADER_LOGO_OFFSET_PX, SidebarControls, useDotOnlyChip } from './HeaderControls';
import { NeedsYouIcons } from './NeedsYouIcons';
import { useWideScreen } from '../lib/useWideScreen';

/**
 * The header's row: the sync chip, the tab's name with the bell beside it (HeaderTitle and its `end`), and the pill. On the
 * map (`title` null) the community's logo is drawn over the middle, and the bell stops short of it. One NeedsYouIcons for
 * every tab, so a change of tab never takes down what measures their room. On a narrow screen the bell is always there and
 * the name gives way: the chip goes to its dot, then the name is cut; the map's logo moves aside, then shows the bean
 * alone. The app's version is not here (it is in Settings, and the side bar).
 *
 * One set of controls per width (Marty, 9 Nov 2026: "I don't think we need the duplication"): from 768 px the side bar has
 * the "?", Invite, Settings, the bell and the sync chip, and the row draws neither the pill nor the bell's slot (md:hidden
 * on the slot); below it there is no side bar and the pill is the set, as on the phone. The row itself still shows beside
 * the side bar for the tab's name (its own `md:hidden` loses to its inline display), so the pill is left out there, not
 * hidden by a rule that can lose; its chip keeps its place unseen, so there is one "Online" on the screen.
 */
export function MobileHeader({
    activeTab, showSettings, title, isGuest, identityPubkey, communityStatus, onTitleClick,
    settingsSeen, setShowSettings, onOpenProfile, onNavigate, hidden = false,
}: {
    /** A chat is the whole screen: the row is not drawn, and stays mounted so its bell and chip keep what they hold. */
    hidden?: boolean;
    activeTab: string;
    /** Settings is drawn over the tab (the map's row is then an ordinary one, with Settings' tab's name). */
    showSettings: boolean;
    /** The tab's name; null on the map, which shows the community's logo. */
    title: string | null;
    isGuest: boolean | null;
    identityPubkey?: string;
    /** What opens under the title, or under the logo on the map (the community's status). */
    communityStatus: ReactNode;
    onTitleClick: () => void;
    /** Whether the pill's Settings shows as open. */
    settingsSeen: boolean;
    setShowSettings: (v: boolean) => void;
    onOpenProfile: (pubkey: string) => void;
    onNavigate: (tab: string, ctxId?: string, txId?: string) => void;
}) {
    // The side bar's controls are the set from 768 px; the pill is drawn only where there is no side bar.
    const sideBarShows = useWideScreen();
    // The sync chip as its dot alone where the title wouldn't fit beside the chip's words and the bell, and the map's logo's
    // room. The bell is a member's, and the side bar's where that shows.
    const [headerRef, chipDotOnly, logo] = useDotOnlyChip(title, { bell: !!identityPubkey && !sideBarShows, wide: sideBarShows });
    const overMap = activeTab === 'map' && !showSettings;
    return (
        <header ref={headerRef} className="relative shadow-md md:hidden" style={{
            display: hidden ? 'none' : 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0.3rem 0.75rem',
            borderBottom: overMap ? 'none' : '1px solid #111',
            position: overMap ? 'absolute' : 'sticky',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 100,
            backgroundImage: 'var(--banner-image)',
            backgroundSize: '150% auto',
            backgroundPosition: 'center',
        }}>
            <div className="absolute inset-0 bg-black/10 dark:bg-black/50 pointer-events-none" />

            <div className="relative z-10 shrink-0" style={{ marginTop: '12px', visibility: sideBarShows ? 'hidden' : undefined }}>
                <SyncStatus isMember={!isGuest} stacked dotOnly={chipDotOnly} />
            </div>

            {/* The tab's own name, as the lobby's, in the room between the chip and the pill (never under either), and the
                bell beside it. */}
            <HeaderTitle
                title={title}
                onClick={onTitleClick}
                end={<NeedsYouIcons identityPubkey={identityPubkey} onNavigate={onNavigate} activeTab={activeTab} besideLogo={title === null} logoShift={logo.shift} />}
            >
                {communityStatus}
            </HeaderTitle>
            {title === null && (
                <div data-testid="header-logo" className="absolute left-1/2 -translate-x-1/2 flex justify-center items-center z-10 pointer-events-none">
                    <div
                        className="relative flex items-center gap-1.5 pointer-events-auto cursor-pointer"
                        style={{ transform: `translateX(${HEADER_LOGO_OFFSET_PX + logo.shift}px) translateY(-2px)` }}
                        onClick={onTitleClick}
                    >
                        <img src="/bean.png" alt={t('BeanPool Icon')} style={{ width: '40px', height: '40px', objectFit: 'contain' }} className="drop-shadow-sm" />
                        <span
                            data-logo-word
                            className="font-extrabold text-[1.6rem] tracking-tight text-rainbow drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
                            style={logo.wordHidden ? { position: 'absolute', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none' } : undefined}
                        >{t('BeanPool')}</span>
                    </div>
                    {communityStatus}
                </div>
            )}

            {!sideBarShows && (
                <HeaderControls
                    showSettings={settingsSeen}
                    setShowSettings={setShowSettings}
                    identityPubkey={identityPubkey}
                    onOpenProfile={onOpenProfile}
                    onNavigate={onNavigate}
                    isMember={!isGuest}
                />
            )}
        </header>
    );
}

/**
 * The side bar's status (768 px and up): the needs-you icons on a row of their own, then the connection status on a line
 * of its own so its time text is never cut, then the "?", Invite friends and Settings under it. The chip comes first: the
 * node's sentence (a private preview, a closed account) opens below the chip, and with the buttons above it the note
 * covered them (#2909 review, measured with elementFromPoint at 1280 px).
 */
export function SidebarStatus({ isGuest, identityPubkey, activeTab, onNavigate, settingsSeen, setShowSettings }: {
    isGuest: boolean | null;
    identityPubkey?: string;
    activeTab: string;
    onNavigate: (tab: string, ctxId?: string, txId?: string) => void;
    settingsSeen: boolean;
    setShowSettings: (v: boolean) => void;
}) {
    return (
        <>
            <NeedsYouIcons identityPubkey={identityPubkey} onNavigate={onNavigate} activeTab={activeTab} variant="sidebar" />
            <div className="flex flex-wrap items-center justify-end gap-y-1.5 px-2 py-1">
                <div className="w-full flex items-center pb-0.5">
                    <SyncStatus isMember={!isGuest} />
                </div>
                <SidebarControls
                    showSettings={settingsSeen}
                    setShowSettings={setShowSettings}
                    onNavigate={onNavigate}
                    isMember={!isGuest}
                />
            </div>
        </>
    );
}
