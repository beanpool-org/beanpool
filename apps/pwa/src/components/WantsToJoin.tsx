import { useCallback, useEffect, useState } from 'react';
import { PEEK_WORDS, t, tn, word } from '@beanpool/core';
import { answerJoinRequest, getJoinRequests, getMyVouching, type JoinRequest, type MyVouching } from '../lib/api';
import { MemberAvatar } from './MemberAvatar';
import { VouchPresetChoice } from './VouchPresetChoice';
import { KnockForumPosts } from './KnockForumPosts';

/**
 * The words of this section (the phone's components/WantsToJoin.tsx, word for word: one catalog entry serves both apps).
 */
export const WANTS_TO_JOIN_WORDS = {
    help: word('People asking to join this community. Invite makes an invite that only their key can use, and their app finds it by itself. Not now tells them nothing more than "no answer yet".'),
    unreachable: word("Couldn't reach your community. Check your connection and try again."),
    // Said only when People was opened from the notice "someone asked to join" and nobody is waiting any more.
    nobody: word('Nobody is waiting to join right now.'),
    answeredAlready: word('Another owner or admin may have answered already.'),
} as const;

/** How many whole days ago a request was made (0 today), or null for a date that can't be read. */
export function joinRequestAge(r: Pick<JoinRequest, 'createdAt'>, now: number = Date.now()): number | null {
    const at = Date.parse(r.createdAt);
    return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 86_400_000)) : null;
}

/** Under each request: when, and where they came from, two facts side by side (the phone's requestMeta). */
function requestMeta(r: JoinRequest): string {
    const days = joinRequestAge(r);
    // The count is 2 or more here (today and yesterday have their own words), so it reads "days".
    const when = days === null ? '' : days === 0 ? t('Asked today') : days === 1 ? t('Asked yesterday') : tn(days, 'Asked {n} day ago', 'Asked {n} days ago');
    const from = r.fromNode ? t('from {node}', { node: r.fromNode }) : '';
    return [when, from].filter(Boolean).join(' · ');
}

/**
 * People → Invites → "Wants to join (n)" on the web (front doors S2, design §5.8): people asking to join this community,
 * for any member who may invite to answer, as the phone's knocks screen. Hidden where the community takes no requests or
 * the member can't answer them (the node's 404 / 403). `onCount` tells People how many wait, for its Invites tab.
 *
 * `fromNotice`: Invites was opened from the line "N people asked to join". A notice must never land on nothing, so if
 * nobody is waiting by now (another owner or admin answered, or the person withdrew) two plain lines say so in the
 * section's place (the phone's twin says the same). Opened any other way, an empty list is no section at all, as before;
 * and a member who has just answered the last one themselves sees the section go, not a line about "another owner".
 */
export function WantsToJoin({ onCount, canSee = true, fromNotice = false }: { onCount?: (n: number) => void; canSee?: boolean; fromNotice?: boolean }) {
    const [requests, setRequests] = useState<JoinRequest[] | null>(null);
    const [myVouching, setMyVouching] = useState<MyVouching | null>(null);
    const [vouchPresets, setVouchPresets] = useState<Record<string, number | null>>({});
    const [total, setTotal] = useState(0);
    const [hidden, setHidden] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [done, setDone] = useState<string | null>(null);
    // A refusal is said above the list, not under its row: the list read after it no longer has that row (answered,
    // lapsed, joined, key replaced, gone), or no section at all (admins only), and the words must outlive it.
    const [refusal, setRefusal] = useState<{ id: string; callsign: string; message: string } | null>(null);
    // This member has answered here already: an empty list is then their own doing, not "another owner or admin".
    const [answeredHere, setAnsweredHere] = useState(false);

    const load = useCallback(async () => {
        if (!canSee) return;
        try {
            setMyVouching(await getMyVouching());
        } catch {
            setMyVouching(null);
        }
        const r = await getJoinRequests();
        if (r.ok) {
            setRequests(r.knocks);
            setTotal(r.total);
            setHidden(false);
            setError(null);
            onCount?.(r.total);
        } else if (r.kind === 'hidden') {
            setHidden(true);
            setTotal(0);
            onCount?.(0);
        } else {
            setError(r.message ?? t(WANTS_TO_JOIN_WORDS.unreachable));
        }
    }, [onCount, canSee]);

    useEffect(() => { void load(); }, [load]);

    const answer = async (req: JoinRequest, verb: 'approve' | 'decline') => {
        setBusy(req.id);
        const chosenVouch = verb === 'approve' && myVouching?.voucher ? vouchPresets[req.id] : null;
        const r = await answerJoinRequest(req.id, verb, chosenVouch ?? undefined);
        setBusy(null);
        setAnsweredHere(true);
        if (r.ok) {
            const left = (requests ?? []).filter(k => k.id !== req.id).length;
            setRequests(list => (list ?? []).filter(k => k.id !== req.id));
            setTotal(prev => { const n = Math.max(0, prev - 1); onCount?.(n); return n; });
            setRefusal(null);
            setDone(verb === 'approve' ? t('You invited {name}. Their app will find the invite by itself.', { name: req.callsign }) : null);
            if (verb === 'approve' && chosenVouch) void getMyVouching().then(setMyVouching).catch(() => {});
            // More are waiting than this page shows (it holds the first 20): read it again, so the next ones come up and
            // the count is the node's.
            if (Math.max(0, total - 1) > left) void load();
            return;
        }
        // Another member got there first, or it lapsed: the community's words, then the list as it is now.
        setDone(null);
        setRefusal({ id: req.id, callsign: req.callsign, message: r.message ?? t(WANTS_TO_JOIN_WORDS.unreachable) });
        void load();
    };

    if (!canSee) return null;
    const nobodyWaiting = hidden || (requests !== null && requests.length === 0 && !error && !done);
    if (!refusal && nobodyWaiting) {
        if (!fromNotice || answeredHere) return null;
        return (
            <section className="p-4 sm:p-6 border-b border-nature-200 dark:border-nature-800" data-testid="wants-to-join-empty">
                <p role="status" className="m-0 text-base font-bold leading-snug text-nature-950 dark:text-white break-words" data-testid="wants-to-join-nobody">{t(WANTS_TO_JOIN_WORDS.nobody)}</p>
                <p className="m-0 mt-1 text-sm leading-snug text-nature-700 dark:text-nature-200 break-words" data-testid="wants-to-join-answered-already">{t(WANTS_TO_JOIN_WORDS.answeredAlready)}</p>
            </section>
        );
    }

    return (
        <section className="p-4 sm:p-6 border-b border-nature-200 dark:border-nature-800" data-testid="wants-to-join" aria-labelledby={requests !== null ? "wants-to-join-title" : undefined}>
            {requests !== null && (
                <>
                    <h2 id="wants-to-join-title" className="m-0 mb-1 text-xl font-extrabold text-nature-950 dark:text-white break-words">
                        {tn(total, '🚪 Wants to join ({n})', '🚪 Wants to join ({n})')}
                    </h2>
                    <p className="m-0 mb-3 text-sm leading-snug text-nature-700 dark:text-nature-200 break-words">{t(WANTS_TO_JOIN_WORDS.help)}</p>
                </>
            )}
            {!!error && <p role="status" className="m-0 mb-3 text-sm text-bp-ink-warning break-words" data-testid="wants-to-join-error">{error}</p>}
            {!!done && <p role="status" className="m-0 mb-3 text-sm text-nature-800 dark:text-nature-100 break-words" data-testid="wants-to-join-done">{done}</p>}
            {!!refusal && (
                <p role="status" className="m-0 mb-3 text-sm text-nature-800 dark:text-nature-100 break-words" data-testid={`wants-to-join-note-${refusal.id}`}>
                    <span dir="auto" className="font-extrabold">{refusal.callsign}</span>{' · '}<span dir="auto">{refusal.message}</span>
                </p>
            )}
            {hidden ? null : requests === null && !error ? (
                <p className="m-0 my-3 text-sm text-nature-600 dark:text-nature-300">{t('Loading…')}</p>
            ) : requests?.map(req => {
                const meta = requestMeta(req);
                return (
                    <div key={req.id} className="mb-3 p-3.5 rounded-2xl border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-900" data-testid={`wants-to-join-${req.id}`}>
                        <div className="flex items-center gap-3 min-w-0">
                            <MemberAvatar avatarUrl={req.avatar} pubkey={req.pubkey} callsign={req.callsign} size={44} alt="" />
                            <div className="flex-1 min-w-0">
                                <p dir="auto" className="m-0 text-base font-extrabold text-nature-950 dark:text-white truncate">{req.callsign}</p>
                                {meta && <p className="m-0 mt-0.5 text-xs text-nature-600 dark:text-nature-300 break-words">{meta}</p>}
                            </div>
                        </div>
                        <p dir="auto" className="m-0 mt-2.5 text-sm leading-relaxed text-nature-800 dark:text-nature-100 break-words whitespace-pre-wrap">{req.message}</p>
                        {req.via && (
                            // Where it came from (shared-listing door A3): the listing shared outside and the member who shared it.
                            <p dir="auto" className="m-0 mt-2 text-sm leading-snug text-nature-700 dark:text-nature-200 break-words" data-testid={`wants-to-join-via-${req.id}`}>
                                {t(PEEK_WORDS.askedAfter, { title: req.via.title, sharer: req.via.sharer })}
                            </p>
                        )}
                        {/* Their posts on the worldwide forum (forums F11): a tap reads each and checks who wrote it. */}
                        {req.forum && <KnockForumPosts forum={req.forum} knockId={req.id} />}
                        {myVouching?.voucher && (
                            <div className="mt-3">
                                <VouchPresetChoice
                                    value={vouchPresets[req.id] ?? null}
                                    onChange={(val) => setVouchPresets(prev => ({ ...prev, [req.id]: val }))}
                                    budgetLeft={myVouching.budget?.left ?? 0}
                                    budgetTotal={myVouching.budget?.level ?? 0}
                                    noLimit={myVouching.noLimit === true}
                                />
                            </div>
                        )}
                        <div className="flex flex-wrap gap-2 mt-3">
                            <button
                                type="button"
                                onClick={() => void answer(req, 'approve')}
                                disabled={!!busy}
                                aria-label={busy === req.id ? t('Inviting {name}...', { name: req.callsign }) : t('Invite {name}', { name: req.callsign })}
                                aria-busy={busy === req.id}
                                className="min-h-[44px] px-[18px] rounded-xl border-none bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-[15px] font-extrabold cursor-pointer disabled:cursor-default disabled:opacity-60"
                            >
                                {t('Invite', undefined, 'button: let them in')}
                            </button>
                            <button
                                type="button"
                                onClick={() => void answer(req, 'decline')}
                                disabled={!!busy}
                                aria-label={busy === req.id ? t('Declining {name}...', { name: req.callsign }) : t('Not now, {name}', { name: req.callsign })}
                                aria-busy={busy === req.id}
                                className="min-h-[44px] px-[18px] rounded-xl border border-nature-300 dark:border-nature-600 bg-white dark:bg-nature-900 text-nature-800 dark:text-nature-100 text-[15px] font-bold cursor-pointer disabled:cursor-default disabled:opacity-60"
                            >
                                {t('Not now')}
                            </button>
                        </div>
                    </div>
                );
            })}
        </section>
    );
}
