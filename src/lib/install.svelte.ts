/**
 * Zustand für „Als App installieren“ (Leiste InstallAsk, Eintrag auf der Konto-Seite). Das Ereignis
 * beforeinstallprompt kann vor dem Start der App kommen; app.html merkt es sich in window.__installPrompt.
 */
import { INSTALL_LATER_KEY, installOffer, isIosSafari, type InstallOffer } from './install.js';
import { parseLaterAt } from './push.js';

interface InstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type Win = Window & { __installPrompt?: InstallPromptEvent | null };

export const install = $state({
    /** Leiste zeigen: Installationsdialog oder Anleitung für Safari */
    offer: null as InstallOffer,
    /** was überhaupt geht, unabhängig von „Später“ (für die Konto-Seite) */
    possible: null as InstallOffer,
});

let deferred: InstallPromptEvent | null = null;

const standalone = () =>
    matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

function refresh() {
    const s = {
        standalone: standalone(), canPrompt: !!deferred,
        iosSafari: isIosSafari(navigator.userAgent, navigator.maxTouchPoints), now: Date.now(),
    };
    install.offer = installOffer({ ...s, laterAt: parseLaterAt(localStorage.getItem(INSTALL_LATER_KEY)) });
    install.possible = installOffer({ ...s, laterAt: null });
}

/** Einmal beim Start (Layout): Ereignisse des Browsers verfolgen */
export function watchInstall() {
    deferred = (window as Win).__installPrompt ?? null;
    const onPrompt = (e: Event) => {
        e.preventDefault();
        deferred = e as InstallPromptEvent;
        refresh();
    };
    const onInstalled = () => {
        deferred = null;
        (window as Win).__installPrompt = null;
        install.offer = install.possible = null;
    };
    addEventListener('beforeinstallprompt', onPrompt);
    addEventListener('appinstalled', onInstalled);
    refresh();
    return () => {
        removeEventListener('beforeinstallprompt', onPrompt);
        removeEventListener('appinstalled', onInstalled);
    };
}

/** Installationsdialog des Browsers; geht nur einmal je Ereignis */
export async function promptInstall(): Promise<void> {
    if (!deferred) return;
    const e = deferred;
    deferred = null;
    (window as Win).__installPrompt = null;
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === 'dismissed') installLater();
    else install.offer = install.possible = null;
}

export function installLater() {
    localStorage.setItem(INSTALL_LATER_KEY, String(Date.now()));
    install.offer = null;
}
