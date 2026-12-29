/**
 * Hell/Dunkel: „auto“ folgt der Systemeinstellung, „light“/„dark“ legen es fest.
 * Die Wahl liegt im localStorage; src/app.html setzt die Klasse schon vor dem ersten Bild,
 * damit nichts aufblitzt (gleicher Schlüssel und gleiche Regel wie hier).
 */
export type Theme = 'auto' | 'light' | 'dark';

export const THEME_KEY = 'roadtrip.theme';

/** Farbe der Browser- und Statusleiste (meta theme-color) */
export const THEME_COLOR = { light: '#1e3a8a', dark: '#0f141b' } as const;

export const parseTheme = (v: string | null): Theme => (v === 'light' || v === 'dark' ? v : 'auto');

export const isDark = (t: Theme, systemDark: boolean) => (t === 'auto' ? systemDark : t === 'dark');

export const nextTheme = (t: Theme): Theme => (t === 'auto' ? 'light' : t === 'light' ? 'dark' : 'auto');

export const themeLabel = (t: Theme) =>
    t === 'auto' ? '🌓 Automatisch' : t === 'light' ? '☀️ Hell' : '🌙 Dunkel';

/** Wahl lesen, Klasse am <html> und Leistenfarbe setzen (nur im Browser) */
export function applyTheme(t: Theme = parseTheme(localStorage.getItem(THEME_KEY))): Theme {
    const dark = isDark(t, matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? THEME_COLOR.dark : THEME_COLOR.light);
    return t;
}

export function saveTheme(t: Theme) {
    try {
        if (t === 'auto') localStorage.removeItem(THEME_KEY);
        else localStorage.setItem(THEME_KEY, t);
    } catch { /* privater Modus: gilt dann nur bis zum Neuladen */ }
    applyTheme(t);
}
