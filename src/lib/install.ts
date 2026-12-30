/**
 * „Als App installieren“: wann die App es anbietet. Chrome, Edge und Android haben einen eigenen
 * Installationsdialog (beforeinstallprompt); Safari auf iPhone und iPad nicht, dort zeigt die App
 * eine kurze Anleitung („Zum Home-Bildschirm“).
 */

/** Nach „Später“ frühestens nach so vielen Tagen wieder anbieten */
export const INSTALL_ASK_AGAIN_DAYS = 5;
/** localStorage: Zeitpunkt (ms) des letzten „Später“ */
export const INSTALL_LATER_KEY = 'install-ask-later';

export type InstallOffer = 'prompt' | 'ios' | null;

export interface InstallState {
    /** läuft schon als installierte App */
    standalone: boolean;
    /** der Browser hat beforeinstallprompt geschickt */
    canPrompt: boolean;
    iosSafari: boolean;
    laterAt: number | null;
    now: number;
}

export function installOffer(s: InstallState): InstallOffer {
    if (s.standalone) return null;
    if (s.laterAt !== null && s.now - s.laterAt < INSTALL_ASK_AGAIN_DAYS * 24 * 3600_000) return null;
    if (s.canPrompt) return 'prompt';
    return s.iosSafari ? 'ios' : null;
}

/**
 * Safari auf iPhone/iPad (nur dort geht „Zum Home-Bildschirm“ sicher); nicht Chrome, Firefox, Edge
 * oder In-App-Browser (Instagram, Facebook, Google-App …), die kein „Safari/“ im Namen tragen.
 * Ein iPad meldet sich wie ein Mac, hat aber einen Touchscreen.
 */
export function isIosSafari(ua: string, maxTouchPoints: number): boolean {
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
    return ios && /Version\/[\d.]+.*Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|FBAN|FBAV|Instagram|Line\//.test(ua);
}
