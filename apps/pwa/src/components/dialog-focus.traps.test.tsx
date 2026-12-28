/**
 * One rule for every focus trap in the web app (dialog-focus.ts tabStops): a control that isn't drawn at this width is never
 * the first or the last. Found on the chat's ⋮ menu (review of #3552): from 768 px its ✕ is `md:hidden`, and Shift+Tab left
 * the open menu for the message box behind it.
 *
 * One table: each component with a trap x 320 and 1280 px, with a `md:hidden` button put at each end of it. At 320 px they are
 * drawn and are the two ends; at 1280 px the ends are the component's own first and last control. The second test reads the
 * source, so a new trap can't bring a rule of its own.
 */
import fs from 'node:fs';
import path from 'node:path';
import { useRef, type ReactElement } from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_PICTURE } from '@beanpool/core';
import { hiddenAtWidth } from '../hidden-at-width.test-support';
import { ChatPhotoViewer } from './ChatPhotoViewer';
import { DeleteRunDialog } from './DeleteRunDialog';
import { useDialogFocus } from './dialog-focus';
import { ImageLightbox } from './ImageLightbox';
import { MyDealsModal } from './MyDealsModal';
import { PictureCropDialog } from './PictureCropDialog';
import { StartSomethingDialog } from './StartSomethingDialog';
import { SystemAlerts } from './SystemAlerts';
import { ShopPauseDialog } from './shop/ShopDialogs';

vi.mock('../lib/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/api')>()),
    getUnseenNotices: vi.fn(async () => [{ id: 'n1', title: 'A notice', body: 'Read it', severity: 'info', data: { kind: 'post_removed' }, createdAt: '2026-10-01T00:00:00.000Z', seenAt: null }]),
    getConversations: vi.fn(async () => ({ conversations: [] })),
}));
vi.mock('../lib/delete-run', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/delete-run')>()),
    useDeleteRun: () => ({ identity: { publicKey: 'a1'.repeat(32) }, plan: { kind: 'one' }, outcome: { kind: 'not-done', why: { kind: 'no-answer' } } }),
}));

function Box(): ReactElement {
    const box = useRef<HTMLDivElement>(null);
    useDialogFocus(box, () => {});
    return <div ref={box} role="dialog" aria-modal="true"><h2 tabIndex={-1}>Settings</h2><input aria-label="Words" /><button type="button">Save</button></div>;
}

const none = () => {};
/** Each file with a trap, and that component open. `dialog-focus.ts` stands for every dialog that uses its hook. */
const TRAPS: Record<string, () => ReactElement> = {
    'components/dialog-focus.ts': () => <Box />,
    'components/ChatPhotoViewer.tsx': () => <ChatPhotoViewer uri="data:image/png;base64,AA==" onClose={none} />,
    'components/DeleteRunDialog.tsx': () => <DeleteRunDialog />,
    'components/ImageLightbox.tsx': () => <ImageLightbox isOpen photos={['/a.jpg', '/b.jpg']} onClose={none} />,
    'components/MyDealsModal.tsx': () => <MyDealsModal visible identity={{ publicKey: 'a1'.repeat(32) }} onClose={none} posts={[]} transactions={[]} />,
    'components/PictureCropDialog.tsx': () => <PictureCropDialog picture={{ src: 'data:image/png;base64,AA==', width: 800, height: 600, image: new Image() }} shape={AVATAR_PICTURE} onCancel={none} onDone={none} onFailed={none} />,
    'components/StartSomethingDialog.tsx': () => <StartSomethingDialog isOpen onClose={none} onPick={none} />,
    'components/SystemAlerts.tsx': () => <SystemAlerts memberPubkey={'a1'.repeat(32)} isGuest={false} />,
    'components/shop/ShopDialogs.tsx': () => <ShopPauseDialog open busy={false} refusal={null} onPause={none} onClose={none} />,
};
/** Menus, not traps: Tab puts them away, and focus goes on from the button that opened them. */
const TAB_LEAVES = ['components/HomeCard.tsx', 'components/ShareMenu.tsx'];

let back: () => void = none;
afterEach(() => { cleanup(); back(); back = none; });

describe('every focus trap goes round the controls that are drawn', () => {
    it.each(Object.keys(TRAPS).flatMap((file) => [320, 1280].map((width) => [file, width] as const)))('%s at %i px', async (file, width) => {
        back = hiddenAtWidth(width);
        render(TRAPS[file]());
        const box = await waitFor(() => {
            const open = document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
            expect(open).not.toBeNull();
            // Your deals keeps the keys in the panel inside its dialog; every other one in the dialog itself.
            return file.endsWith('MyDealsModal.tsx') ? open!.firstElementChild as HTMLElement : open!;
        });
        // Whatever takes the focus as it opens has it by now.
        await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
        const own = [...box.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')].filter((el) => !el.matches(':disabled') && el.tabIndex >= 0);
        expect(own.length).toBeGreaterThan(0);
        const phoneOnly = (name: string) => Object.assign(document.createElement('button'), { className: 'md:hidden', textContent: name });
        const top = phoneOnly('top'), bottom = phoneOnly('bottom');
        box.prepend(top);
        box.append(bottom);

        const [first, last] = width < 768 ? [top, bottom] : [own[0], own[own.length - 1]];
        act(() => last.focus());
        // fireEvent answers false when the trap took the key. Left to the browser, it leaves the dialog from either end: with one
        // button drawn, that is the only sign of it here.
        expect(fireEvent.keyDown(document.activeElement!, { key: 'Tab' }), 'Tab on the last is the trap\'s').toBe(false);
        expect(first, 'Tab on the last goes round to the first').toHaveFocus();
        expect(fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true }), 'Shift+Tab on the first is the trap\'s').toBe(false);
        expect(last, 'Shift+Tab on the first goes round to the last').toHaveFocus();
    });

    it('a new one is in the table above, and asks tabStops', () => {
        const src = path.resolve(__dirname, '..');
        const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) return files(full);
            return /\.tsx?$/.test(e.name) && !/\.test(-support)?\./.test(e.name) ? [full] : [];
        });
        const hearTab = files(src).filter((f) => /['"]Tab['"]/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(src, f).split(path.sep).join('/'));
        expect(hearTab.sort()).toEqual([...Object.keys(TRAPS), ...TAB_LEAVES].sort());
        for (const file of Object.keys(TRAPS)) expect(fs.readFileSync(path.join(src, file), 'utf8'), file).toMatch(/\btabStops\((box|box\.current|mine|dialog|container)\)/);
    });
});
