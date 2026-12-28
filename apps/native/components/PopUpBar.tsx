/**
 * The iPhone's clock over a pop-up (Modal) that fills the screen, wherever it was opened from.
 *
 * An iPhone has one status bar style for the whole app, and React Native keeps every mounted StatusBar in one stack, the newest
 * winning. So a full-screen pop-up shows the bar of whatever opened it: from a sheet, or from the tabs, that is light icons,
 * made for the green header, and in the light look they were white on the pop-up's pale page (review of #3573: Drop a pin, a
 * profile's voucher card).
 *
 * {@link installPopUpBars} gives react-native's Modal export a bar by the drawn theme while such a pop-up shows, as
 * components/AppLock.tsx gives it the lock screen: no pop-up sets it for itself. A see-through pop-up, or a page sheet, leaves
 * the clock over what is behind it, and so leaves the bar alone. One whose content is dark in every theme sets its own light
 * bar (components/LightBarModal.tsx). Android's pop-up copies the bar as it opens, and is left as it was.
 */
import { createElement, useContext, type ComponentType, type ReactNode } from 'react';
import { useTheme } from '../app/ThemeContext';
import { useFullPageBar } from '../utils/use-map-status-bar';
import { PopUpSetsOwnBar } from './LightBarModal';

type PopUpProps = { children?: ReactNode; visible?: boolean; transparent?: boolean; presentationStyle?: string };

/** True for a pop-up an iPhone draws over the whole screen, clock included: React Native's default, unless it is see-through. */
export function fillsTheScreen({ transparent, presentationStyle }: PopUpProps): boolean {
    return !transparent && (presentationStyle ?? 'fullScreen') === 'fullScreen';
}

/** `Modal`, with the bar of the drawn theme while it fills an iPhone's screen. */
export function barAwareModal<M extends ComponentType<any>>(Modal: M): M {
    function BarAwareModal(props: PopUpProps) {
        const { visible = true } = props;
        const ownBar = useContext(PopUpSetsOwnBar);
        const { theme } = useTheme();
        useFullPageBar(visible && !ownBar && fillsTheScreen(props), theme === 'dark');
        return createElement(Modal as ComponentType<PopUpProps>, props);
    }
    // Modal's own statics (its displayName and Context, and the lock covers' mark) come along.
    Object.assign(BarAwareModal, Modal, { barAware: true });
    return BarAwareModal as unknown as M;
}

/** Every pop-up the app opens, through react-native's Modal export. Run once, by app/_layout.tsx, beside installLockCovers. */
export function installPopUpBars(rn: { Modal: ComponentType<any> }): void {
    const Modal = rn.Modal;
    if ((Modal as unknown as { barAware?: boolean }).barAware) return;
    const BarAware = barAwareModal(Modal);
    Object.defineProperty(rn, 'Modal', { configurable: true, enumerable: true, get: () => BarAware });
}
