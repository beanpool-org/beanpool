/**
 * The Friends view's line for an add this phone made off-grid that the community refused for good (utils/db.ts
 * resendUnsentFriendAdds, utils/friends-mirror.ts FRIEND_ADD_FINAL_CODES): who, and why, in one sentence. Said once:
 * the line stays until the member taps OK (components/FriendAddsRefusedLines.tsx).
 */
import { t } from '@beanpool/core';
import type { FriendAddFinalCode } from '../utils/friends-mirror';

/** The line for one refused add. `name`: the name this phone knew them by, or null when it held none. */
export function refusedFriendAddLine(code: FriendAddFinalCode, name: string | null): string {
    if (code === 'blocked') {
        return name
            ? t('{name} wasn’t added as your friend: you have blocked them.', { name })
            : t('Someone you added while offline wasn’t added as your friend: you have blocked them.');
    }
    return name
        ? t('{name} wasn’t added as your friend: they aren’t a member of this community.', { name })
        : t('Someone you added while offline wasn’t added as your friend: they aren’t a member of this community.');
}
