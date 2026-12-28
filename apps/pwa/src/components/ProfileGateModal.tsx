import { useEffect } from 'react';
import { t } from '@beanpool/core';

/**
 * "Finish your profile first" prompt — shown when a member tries to list or
 * accept without a name + photo. Routes them into the setup wizard. With no `onSetup`
 * nothing is known to be missing (the profile couldn't be read): the message and Close.
 */
interface Props {
    message: string;
    onSetup?: () => void;
    onClose: () => void;
}

export function ProfileGateModal({ message, onSetup, onClose }: Props) {
    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') {
                onClose();
            }
        }
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    return (
        <div
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-6"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby={onSetup ? 'profile-gate-title' : 'profile-gate-message'}
        >
            <div
                className="bg-white dark:bg-nature-900 rounded-2xl shadow-xl max-w-sm w-full p-6"
                onClick={(e) => e.stopPropagation()}
            >
                {onSetup && <h3 id="profile-gate-title" className="text-lg font-bold text-nature-950 dark:text-white mb-2">{t('Finish your profile first')}</h3>}
                <p id="profile-gate-message" className="text-sm text-nature-600 dark:text-nature-400 mb-5 leading-relaxed">{message}</p>
                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 py-3 rounded-xl border border-nature-200 dark:border-nature-700 text-nature-700 dark:text-nature-200 font-semibold cursor-pointer bg-transparent hover:bg-nature-50 dark:hover:bg-nature-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-nature-500"
                    >
                        {onSetup ? t('Not now') : t('Close')}
                    </button>
                    {onSetup && <button
                        type="button"
                        onClick={onSetup}
                        className="flex-1 py-3 rounded-xl bg-nature-900 dark:bg-white text-white dark:text-nature-900 font-bold cursor-pointer border-none hover:opacity-90 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-nature-500"
                    >
                        {t('Set up profile')}
                    </button>}
                </div>
            </div>
        </div>
    );
}

export default ProfileGateModal;
