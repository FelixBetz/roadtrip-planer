/**
 * Benachrichtigungen im Browser: Abo beim Push-Dienst holen und über /api/push speichern.
 * Gemeinsam für die Konto-Seite (PushSettings) und die Frage nach dem Anmelden (PushAsk).
 */
import { vapidKeyBytes } from './push.js';

export interface PushStatus {
    subscribed: boolean;
    morning_summary?: boolean;
    evening_open?: boolean;
    booking_reminder?: boolean;
}

export function deviceInfo() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    return { ios, standalone, supported, permission: supported ? Notification.permission : ('denied' as NotificationPermission) };
}

/** POST /api/push; wirft mit der Meldung des Servers (oder „Ohne Netz …“) */
export async function pushApi(body: Record<string, unknown>): Promise<PushStatus & { ok?: boolean }> {
    let res: Response;
    try {
        res = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
        throw new Error('Ohne Netz geht das nicht.');
    }
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? res.statusText);
    return await res.json();
}

export async function currentSubscription(): Promise<PushSubscription | null> {
    return (await navigator.serviceWorker.ready).pushManager.getSubscription();
}

/** Abo dieses Geräts beim Server, falls es eins gibt */
export async function currentStatus(): Promise<{ sub: PushSubscription | null; status: PushStatus }> {
    const sub = await currentSubscription();
    return { sub, status: sub ? await pushApi({ action: 'status', endpoint: sub.endpoint }) : { subscribed: false } };
}

/**
 * Erlaubnis anfragen (nur aus einem Tipp heraus), beim Push-Dienst anmelden, beim Server speichern.
 * null = Erlaubnis nicht erteilt.
 */
export async function enablePush(publicKey: string, prefs: { morning_summary: boolean; evening_open: boolean; booking_reminder: boolean }) {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;
    const reg = await navigator.serviceWorker.ready;
    let sub: PushSubscription;
    try {
        sub = (await reg.pushManager.getSubscription())
            ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(publicKey) }));
    } catch (e) {
        throw new Error(`Anmelden beim Push-Dienst ging nicht: ${(e as Error).message}`);
    }
    const status = await pushApi({ action: 'subscribe', subscription: sub.toJSON(), ...prefs });
    return { sub, status };
}

export async function disablePush(sub: PushSubscription): Promise<PushStatus> {
    const status = await pushApi({ action: 'unsubscribe', endpoint: sub.endpoint });
    await sub.unsubscribe().catch(() => undefined);
    return status;
}
