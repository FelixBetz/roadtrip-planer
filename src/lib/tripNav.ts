/** Leiste unten am Handy: Seiten einer Reise und wann sie der Tastatur Platz macht. */

export interface NavItem {
    label: string;
    icon: string;
    href: string;
    active: boolean;
}

export function tripNavItems(tripId: number, pathname: string, running: boolean): NavItem[] {
    const base = `/trip/${tripId}`;
    const items = [
        ...(running ? [{ label: 'Heute', icon: '📍', href: `${base}/today` }] : []),
        { label: 'Planung', icon: '🗺️', href: base },
        { label: 'Tage', icon: '📅', href: `${base}/summary` },
        { label: 'Buchungen', icon: '🎫', href: `${base}/bookings` },
        { label: 'Notizen', icon: '📝', href: `${base}/notes` },
        { label: 'Kosten', icon: '💶', href: `${base}/costs` },
    ];
    const path = pathname.replace(/\/$/, '');
    return items.map((i) => ({ ...i, active: path === i.href }));
}

/** Sichtbarer Bereich deutlich kleiner als das Fenster: die Bildschirmtastatur ist offen */
export const keyboardLikelyOpen = (windowHeight: number, visibleHeight: number) => windowHeight - visibleHeight > 150;

const NO_KEYBOARD = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'date', 'time', 'hidden']);

/** Öffnet das Antippen dieses Elements die Bildschirmtastatur? */
export function opensKeyboard(el: { tagName: string; type?: string; isContentEditable?: boolean } | null): boolean {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
    return el.tagName === 'INPUT' && !NO_KEYBOARD.has(el.type ?? '');
}
