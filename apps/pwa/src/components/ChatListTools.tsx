/**
 * The top of the web chat list (slice CH2, DESIGN-chat-whatsapp-2612-fable.md §4), the phone's app/(tabs)/chats.tsx in the
 * same words: the Messages · Groups · People panes (People is a pane of Chat, never a tab of its own), then one row of tools for Messages (search, Filter and sort, Contacts, New
 * message), never wrapping, each target 44 px, with the phone's Filter and sort sheet under it.
 */
import { type CSSProperties, type ReactNode } from 'react';
import { CHAT_LIST_PANES, chatListFiltersOn, NO_CHAT_LIST_FILTERS, t, word, type ChatListFilters, type ChatListPane, type ChatListSort, type WordKey } from '@beanpool/core';
import { contactsHoverLine } from './ContactsInfo';

/** A pane of the Chat tab: a chat list's two, and People. */
export type ChatTabPane = ChatListPane | 'people';

/** The phone's Talk switch (app/(tabs)/chats.tsx TALK_PANES), in the same words. */
const PANES: ReadonlyArray<{ id: ChatTabPane; label: WordKey }> = [...CHAT_LIST_PANES, { id: 'people', label: word('People', 'talk pane') }];

export function ChatListPanes({ pane, onPane, groupsUnread, people = false }: {
    pane: ChatTabPane; onPane: (pane: ChatTabPane) => void; groupsUnread: number;
    /** People is one of the panes (the Chat tab's own; a page drawn without it has the two chat lists alone). */
    people?: boolean;
}) {
    return (
        <div data-testid="conversation-filter-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', padding: '3px', marginBottom: '0.5rem', background: 'var(--bg-hover)', borderRadius: '12px' }}>
            {PANES.filter((entry) => people || entry.id !== 'people').map((entry) => {
                const id = entry.id;
                const active = pane === id;
                const name = t(entry.label);
                const count = id === 'groups' ? groupsUnread : 0;
                return (
                    <button
                        key={id}
                        type="button"
                        onClick={() => onPane(id)}
                        aria-pressed={active}
                        aria-label={count > 0 ? t('{label}, {count} unread', { label: name, count }) : undefined}
                        style={{
                            // A name is never broken mid-word: a pane is at least as wide as its longest word, and where the panes
                            // can't sit side by side (320px at 1.3x in a long language) the row wraps, as PeoplePage's panes do.
                            // Three panes take a step smaller type and less padding, so they stay on one row in most languages.
                            flex: '1 1 min-content', maxWidth: '100%', minHeight: '44px', padding: people ? '0.25rem' : '0.25rem 0.5rem', border: 'none', borderRadius: '9px',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', wordBreak: 'keep-all', overflowWrap: 'break-word',
                            background: active ? 'var(--bg-card)' : 'transparent', color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                            boxShadow: active ? '0 1px 3px rgba(0, 0, 0, 0.12)' : 'none', font: 'inherit', fontSize: people ? '0.875rem' : undefined, fontWeight: active ? 800 : 600, cursor: 'pointer',
                        }}
                    >
                        {name}
                        {count > 0 && (
                            <span aria-hidden="true" data-testid={`conversation-filter-count-${id}`} style={{
                                background: 'var(--bp-accent-fill)', color: 'var(--bp-accent-on)', fontSize: '0.7rem', fontWeight: 800, lineHeight: 1,
                                minWidth: '18px', height: '18px', borderRadius: '9px', padding: '0 5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            }}>{count > 99 ? '99+' : count}</span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

const icon = (path: string): ReactNode => (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
        <path d={path} />
    </svg>
);
const FILTER_ICON = 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4';
const CONTACTS_ICON = 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M17.5 14a6.5 6.5 0 0 1 4 6';
const IMPORT_ICON = 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3.5 20a6.5 6.5 0 0 1 13 0M19 7v6M16 10h6';
const PENCIL_ICON = 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4';

const toolButton: CSSProperties = {
    position: 'relative', flexShrink: 0, minWidth: '44px', height: '44px', borderRadius: '12px', border: 'none', background: 'var(--bg-hover)',
    color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0 11px',
    font: 'inherit', fontSize: '0.85rem', fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer',
};

export interface ChatListToolsProps {
    query: string;
    onQuery: (query: string) => void;
    filters: ChatListFilters;
    onFilters: (filters: ChatListFilters) => void;
    sheetOpen: boolean;
    onSheet: (open: boolean) => void;
    /** Off on a community with Beans off: the two Beans sorts are not offered. */
    showsBeans: boolean;
    hasContacts: boolean;
    onContacts: () => void;
    onNewMessage: () => void;
}

export function ChatListTools({ query, onQuery, filters, onFilters, sheetOpen, onSheet, showsBeans, hasContacts, onContacts, onNewMessage }: ChatListToolsProps) {
    const on = chatListFiltersOn(filters);
    const contactsName = hasContacts ? t('Contacts') : t('Import contacts');
    const chip = (label: string, active: boolean, pick: () => void) => (
        <button type="button" key={label} aria-pressed={active} onClick={pick} style={{
            minHeight: '44px', padding: '0.4rem 0.75rem', borderRadius: '16px', font: 'inherit', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer',
            border: `1px solid ${active ? 'var(--text-primary)' : 'var(--border-primary)'}`,
            background: active ? 'var(--text-primary)' : 'var(--bg-card)', color: active ? 'var(--bg-primary)' : 'var(--text-secondary)',
        }}>{label}</button>
    );
    const group = (label: string, chips: ReactNode) => (
        <div role="group" aria-label={label}>
            <p style={{ margin: '0.5rem 0 0.35rem', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{label}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>{chips}</div>
        </div>
    );
    const sort = (value: ChatListSort, label: string) => chip(label, filters.sort === value, () => onFilters({ ...filters, sort: value }));
    return (
        <div style={{ marginBottom: '0.5rem' }} onKeyDown={(e) => { if (e.key === 'Escape' && sheetOpen) onSheet(false); }}>
            <div data-testid="chat-list-tools" style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: '6px' }}>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', height: '44px', borderRadius: '12px', background: 'var(--bg-hover)' }}>
                    <input
                        type="text"
                        enterKeyHint="search"
                        value={query}
                        onChange={(e) => onQuery(e.target.value)}
                        placeholder={t('Search')}
                        aria-label={t('Search chats, posts, partners')}
                        style={{ flex: 1, minWidth: 0, width: '100%', height: '100%', padding: '0 0.75rem', border: 'none', background: 'none', color: 'var(--text-primary)', font: 'inherit', fontSize: '0.95rem' }}
                    />
                    {query !== '' && (
                        <button type="button" onClick={() => onQuery('')} aria-label={t('Clear search')} style={{ flexShrink: 0, width: '44px', height: '44px', padding: 0, border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>✕</button>
                    )}
                </div>
                <button type="button" data-testid="chat-filter-button" onClick={() => onSheet(!sheetOpen)} aria-label={t('Filter and sort')} aria-expanded={sheetOpen}
                    style={{ ...toolButton, ...(sheetOpen || on > 0 ? { background: 'var(--bp-accent-fill)', color: 'var(--bp-accent-on)' } : {}) }}>
                    {icon(FILTER_ICON)}
                    {on > 0 && (
                        <span aria-hidden="true" data-testid="chat-filter-count" style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '18px', height: '18px', borderRadius: '9px', background: 'var(--text-primary)', color: 'var(--bg-primary)', fontSize: '0.65rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{on}</span>
                    )}
                </button>
                <button type="button" data-testid="contacts-button" onClick={onContacts} aria-label={contactsName} title={contactsHoverLine()} {...{ 'aria-description': contactsHoverLine() }} style={toolButton}>
                    {icon(hasContacts ? CONTACTS_ICON : IMPORT_ICON)}
                    <span className="hidden lg:inline">{contactsName}</span>
                </button>
                <button type="button" data-testid="new-message-button" onClick={onNewMessage} aria-label={t('New message')} title={t('New message')}
                    style={{ ...toolButton, background: 'var(--bp-chip-accent-tint)', color: 'var(--bp-chip-accent-ink)' }}>
                    {icon(PENCIL_ICON)}
                    <span className="hidden lg:inline">{t('New message')}</span>
                </button>
            </div>
            {sheetOpen && (
                <div data-testid="chat-filter-sheet" style={{ marginTop: '0.5rem', padding: '0.5rem 0.875rem 0.875rem', borderRadius: '12px', background: 'var(--bg-card)', border: '1px solid var(--border-primary)' }}>
                    {group(t('Sort by'), [
                        sort('recent', t('⇅ Recent')),
                        sort('unread', t('✉ Unread')),
                        ...(showsBeans ? [sort('credits_desc', t('Beans: High')), sort('credits_asc', t('Beans: Low'))] : []),
                    ])}
                    {group(t('Read Status'), [
                        chip(t('✓ All'), !filters.unreadOnly, () => onFilters({ ...filters, unreadOnly: false })),
                        chip(t('✉ Unread Only'), filters.unreadOnly, () => onFilters({ ...filters, unreadOnly: true })),
                    ])}
                    {group(t('People'), [
                        chip(t('✓ All'), !filters.friendsOnly, () => onFilters({ ...filters, friendsOnly: false })),
                        chip(t('👫 Friends Only'), filters.friendsOnly, () => onFilters({ ...filters, friendsOnly: true })),
                    ])}
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.5rem', marginTop: '0.75rem' }}>
                        <button type="button" onClick={() => { onFilters({ ...NO_CHAT_LIST_FILTERS }); onQuery(''); }} style={{ minHeight: '44px', padding: '0 0.25rem', border: 'none', background: 'none', color: 'var(--bp-ink-danger)', font: 'inherit', fontWeight: 700, cursor: 'pointer' }}>
                            {t('Reset Defaults')}
                        </button>
                        <button type="button" onClick={() => onSheet(false)} style={{ minHeight: '44px', padding: '0 0.75rem', borderRadius: '8px', border: '1px solid var(--border-primary)', background: 'var(--bg-hover)', color: 'var(--text-secondary)', font: 'inherit', fontWeight: 700, cursor: 'pointer' }}>
                            {t('✕ Close')}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
