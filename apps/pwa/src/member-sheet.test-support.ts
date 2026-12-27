/** For each door's test (profile, chat, listing, event, enterprise): Child safety, picked on the sheet that door opens. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { pickedChildSafety } from '@beanpool/core';
import { expect, type Mock } from 'vitest';

/**
 * Picks Child safety on the open sheet (ticking "Also report" first on the Block sheet), sends it, and holds that the node
 * is sent a report its own rule (@beanpool/core pickedChildSafety, which apps/server services/alerts.ts reads) tells the
 * owners of at once, that it goes before any block, and that nothing goes until the member taps the button.
 */
export async function childSafetyGoesAtOnce(kind: 'report' | 'block', them: string, reportAbuse: Mock, blockUser: Mock) {
    const sheet = screen.getByTestId(`member-sheet-${kind}`);
    if (kind === 'block') fireEvent.click(within(sheet).getByTestId('also-report'));
    fireEvent.click(within(sheet).getByRole('button', { name: /^Child safety$/ }));
    fireEvent.change(within(sheet).getByRole('textbox'), { target: { value: 'he messages my daughter' } });
    expect(reportAbuse).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByTestId('member-sheet-go'));
    await waitFor(() => expect(screen.getByTestId('member-sheet-done')).toBeTruthy());
    expect(reportAbuse).toHaveBeenCalledTimes(1);
    const [, target, reason] = reportAbuse.mock.calls[0];
    expect(target).toBe(them);
    expect(pickedChildSafety(reason)).toBe(true);
    expect(blockUser.mock.calls).toEqual(kind === 'block' ? [[them]] : []);
    if (kind === 'block') expect(reportAbuse.mock.invocationCallOrder[0]).toBeLessThan(blockUser.mock.invocationCallOrder[0]);
}
