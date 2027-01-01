/**
 * Anleitung, wie man die Standort-Freigabe nach einem „nicht erlaubt“ wieder einschaltet.
 * Einen direkten Link in die Einstellungen gibt es nicht: Browser lassen Webseiten weder die
 * Handy-Einstellungen noch die eigenen Einstellungsseiten öffnen. Also Schritte je Gerät.
 */

export type LocationPlatform = "ios-safari" | "ios-chrome" | "android" | "android-app" | "desktop";

export interface LocationHelp {
  platform: LocationPlatform;
  title: string;
  /** Schritte in der Reihenfolge; „→“ trennt die Menüpunkte */
  steps: string[];
}

export function detectLocationPlatform(ua: string, opts: { standalone?: boolean; touchMac?: boolean } = {}): LocationPlatform {
  // iPad meldet sich als „Macintosh“, hat aber Touch
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && !!opts.touchMac);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? "ios-chrome" : "ios-safari";
  if (/Android/.test(ua)) return opts.standalone ? "android-app" : "android";
  return "desktop";
}

export function locationHelp(platform: LocationPlatform): LocationHelp {
  switch (platform) {
    case "ios-safari":
      return {
        platform,
        title: "Standort am iPhone freigeben",
        steps: [
          "Einstellungen → Datenschutz & Sicherheit → Ortungsdienste: einschalten.",
          "Dort weiter unten „Safari-Websites“ → „Beim Verwenden der App“ wählen und „Genauer Standort“ einschalten.",
          "In Safari links in der Adressleiste auf „aA“ tippen → Website-Einstellungen → Standort → „Erlauben“ (oder „Fragen“).",
          "Zurück hierher und „Nochmal versuchen“ tippen.",
        ],
      };
    case "ios-chrome":
      return {
        platform,
        title: "Standort am iPhone freigeben",
        steps: [
          "Einstellungen → Datenschutz & Sicherheit → Ortungsdienste: einschalten.",
          "Dort bei „Chrome“ (bzw. deinem Browser) „Beim Verwenden der App“ wählen und „Genauer Standort“ einschalten.",
          "Zurück hierher und „Nochmal versuchen“ tippen.",
        ],
      };
    case "android-app":
      return {
        platform,
        title: "Standort am Handy freigeben",
        steps: [
          "Oben vom Bildschirmrand nach unten wischen und „Standort“ einschalten.",
          "App-Symbol „Roadtrip“ lange drücken → ⓘ App-Info → Berechtigungen (oder „Website-Einstellungen“) → Standort → „Zulassen“.",
          "Klappt das nicht: Chrome öffnen → ⋮ → Einstellungen → Website-Einstellungen → Standort → diese Seite bei „Blockiert“ antippen → „Zulassen“.",
          "Zurück hierher und „Nochmal versuchen“ tippen.",
        ],
      };
    case "android":
      return {
        platform,
        title: "Standort am Handy freigeben",
        steps: [
          "Oben vom Bildschirmrand nach unten wischen und „Standort“ einschalten.",
          "Links neben der Adresse oben auf das Symbol (Schloss oder Regler) tippen → Berechtigungen → Standort → „Zulassen“. Oder: ⋮ → Einstellungen → Website-Einstellungen → Standort.",
          "Steht Chrome selbst auf „Nicht zulassen“: Einstellungen → Apps → Chrome → Berechtigungen → Standort → „Nur während der Nutzung“.",
          "Zurück hierher und „Nochmal versuchen“ tippen.",
        ],
      };
    default:
      return {
        platform,
        title: "Standort im Browser freigeben",
        steps: [
          "Links neben der Adresse auf das Symbol (Schloss oder Regler) klicken → Standort → „Zulassen“.",
          "Seite neu laden, falls der Browser das verlangt, und „Nochmal versuchen“ klicken.",
        ],
      };
  }
}
