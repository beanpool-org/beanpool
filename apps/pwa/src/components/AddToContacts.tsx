/**
 * "＋ Add to my contacts" on a member's profile (scratch/fable-design/DESIGN-private-contacts-fable.md §3.7, slice C4): a
 * row in the profile's ⋯ menu (MemberMoreMenu.tsx) that opens a small sheet. The member names the person (only they see
 * the name), is told the other isn't told and how this differs from Friends, and the contact is linked to the member's key as met at
 * this community. A typed name already in the list asks whether it is the same person. Nothing is sent: the change is
 * kept by lib/contacts-store.ts and saved, locked, after its wait.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CONTACTS_LIMITS, cleanContactName, formatCount, newContactId, putContact, t, type Contact, type ContactLink } from '@beanpool/core';
import type { BeanPoolIdentity } from '../lib/identity';
import { nodeAddress } from '../lib/api';
import { changeContacts, openContacts, useContacts } from '../lib/contacts-store';
import { useDialogFocus } from './dialog-focus';

/** This member's own contacts, once open here (asked only while `on`), and the one linked to `key`; null while they can't be read or changed. */
function useContactFor(identity: BeanPoolIdentity, key: string, on = true): { contacts: Contact[]; held: Contact | undefined } | null {
    const snap = useContacts();
    useEffect(() => { if (on) void openContacts(identity); }, [identity, on]);
    const list = snap.key === identity.publicKey.toLowerCase() ? snap.list : null;
    if (!list || snap.newer) return null;
    return { contacts: list.contacts, held: list.contacts.find((c) => c.links.some((l) => l.key === key)) };
}

/** Whether the ⋯ menu offers "＋ Add to my contacts" for them: the list is open here and holds nobody with their key. */
export function useCanAddToContacts(identity: BeanPoolIdentity, pubkey: string, on: boolean): boolean {
    const here = useContactFor(identity, pubkey.toLowerCase(), on);
    return on && !!here && !here.held;
}

/**
 * The line that says they are a contact, else the sheet that adds them while `open`. `focusBack`: where keyboard focus goes
 * when the sheet closes, since the menu's row that opened it has gone by then: the page's ⋯ button, as MemberSheet's does.
 */
export function AddToContacts({ identity, pubkey, callsign, open, onClose, focusBack }: {
    identity: BeanPoolIdentity; pubkey: string; callsign: string; open: boolean; onClose: () => void; focusBack?: () => HTMLElement | null | undefined;
}): ReactNode {
    const key = pubkey.toLowerCase();
    const here = useContactFor(identity, key);
    if (!here) return null;
    const { contacts, held } = here;
    if (held) return <p data-testid="in-your-contacts" className="mt-3 text-xs text-nature-600 dark:text-nature-300 m-0">{t('In your contacts as {name}', { name: held.name })}</p>;
    return open ? <AddSheet identity={identity} pubkey={key} callsign={callsign} contacts={contacts} onClose={onClose} focusBack={focusBack} /> : null;
}

function AddSheet({ identity, pubkey, callsign, contacts, onClose, focusBack }: {
    identity: BeanPoolIdentity; pubkey: string; callsign: string; contacts: Contact[]; onClose: () => void; focusBack?: () => HTMLElement | null | undefined;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useDialogFocus(ref, onClose, { fallback: focusBack });
    const [name, setName] = useState(callsign);
    const [same, setSame] = useState<Contact | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const link: ContactLink = { key: pubkey, community: nodeAddress(), callsign, how: 'profile', at: new Date().toISOString() };
    const save = async (onto: Contact | null) => {
        if (!onto && contacts.length >= CONTACTS_LIMITS.contacts) { setProblem(t('You can keep up to {max} contacts.', { max: formatCount(CONTACTS_LIMITS.contacts) })); return; }
        setBusy(true);
        try {
            await changeContacts(identity, (l) => putContact(l, onto
                ? { ...onto, links: [...onto.links, link] }
                : { id: newContactId(), name: cleanContactName(name) || callsign, phones: [], emails: [], note: '', links: [link], invite: null }));
            onClose();
        } catch {
            setProblem(t("Couldn't save your contacts in this browser. Try again."));
        } finally {
            setBusy(false);
        }
    };
    const add = () => {
        const typed = cleanContactName(name).toLowerCase();
        const match = typed ? contacts.find((c) => c.name.toLowerCase() === typed && c.links.length < CONTACTS_LIMITS.links) : undefined;
        if (match) setSame(match);
        else void save(null);
    };
    const button = 'min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold cursor-pointer border-none';
    return (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
            <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="add-contact-title" data-testid="add-to-contacts-sheet" onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-2xl p-5 bg-white dark:bg-nature-900 text-nature-900 dark:text-white border border-nature-200 dark:border-nature-700 text-left">
                <h2 id="add-contact-title" tabIndex={-1} className="text-base font-bold m-0 mb-3 break-words outline-none">{t('Add @{callsign} to your contacts', { callsign })}</h2>
                {same ? (
                    <>
                        <p className="text-sm m-0 mb-4">{t('{name} is already in your list. Add @{callsign} to that person?', { name: same.name, callsign })}</p>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={busy} onClick={() => void save(same)} className={`${button} bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on`}>{t('Yes, same person')}</button>
                            <button type="button" disabled={busy} onClick={() => void save(null)} className={`${button} bg-nature-100 dark:bg-nature-800 text-nature-800 dark:text-nature-100`}>{t('No, a new contact')}</button>
                        </div>
                    </>
                ) : (
                    <form onSubmit={(e) => { e.preventDefault(); add(); }}>
                        <label htmlFor="add-contact-name" className="block text-sm font-semibold mb-1">{t('Name (only you see it)')}</label>
                        <input id="add-contact-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={CONTACTS_LIMITS.nameChars} autoComplete="off"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-nature-300 dark:border-nature-700 bg-white dark:bg-nature-950 text-nature-900 dark:text-white mb-3" />
                        <p className="text-xs text-nature-600 dark:text-nature-300 m-0 mb-4">{t("@{callsign} isn't told. This is different from Friends: a friend can see you added them.", { callsign })}</p>
                        <div className="flex flex-wrap gap-2">
                            <button type="submit" disabled={busy} className={`${button} bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on`}>{t('Add')}</button>
                            <button type="button" onClick={onClose} className={`${button} bg-nature-100 dark:bg-nature-800 text-nature-800 dark:text-nature-100`}>{t('Cancel')}</button>
                        </div>
                    </form>
                )}
                {problem && <p role="alert" className="text-xs text-red-700 dark:text-red-300 mt-3 mb-0">{problem}</p>}
            </div>
        </div>
    );
}
