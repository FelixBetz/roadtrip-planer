// Blickrichtung fürs Handy: Kompass (Lagesensor) und GPS-Fahrtrichtung zu einer Richtung in Grad
// (0 = Norden, im Uhrzeigersinn) zusammenführen, bezogen auf die Oberkante des Bildschirms.

/** Winkel auf 0 bis unter 360 Grad bringen */
export function normDeg(d: number): number {
  return ((d % 360) + 360) % 360;
}

/** Kürzeste Drehung von a nach b, −180 bis unter 180 Grad */
export function deltaDeg(a: number, b: number): number {
  return normDeg(b - a + 180) - 180;
}

export interface OrientationReading {
  alpha: number | null;
  absolute: boolean;
  /** Nur Safari auf iPhone/iPad: Kompassrichtung der Geräteoberkante */
  webkitCompassHeading?: number | null;
}

/** Kompassrichtung der Bildschirm-Oberkante aus einem Lagesensor-Ereignis, oder null, wenn es
 *  keinen Bezug zu Norden hat (z.B. relatives „deviceorientation“ auf Android) */
export function headingFromOrientation(r: OrientationReading, screenAngle = 0): number | null {
  let h: number | null = null;
  if (typeof r.webkitCompassHeading === "number" && Number.isFinite(r.webkitCompassHeading) && r.webkitCompassHeading >= 0) {
    h = r.webkitCompassHeading;
  } else if (r.absolute && typeof r.alpha === "number" && Number.isFinite(r.alpha)) {
    // alpha dreht gegen den Uhrzeigersinn, Kompass im Uhrzeigersinn
    h = 360 - r.alpha;
  }
  if (h === null) return null;
  // Quer gehaltenes Handy: Bildschirm-Oberkante ist eine Geräteseite
  return normDeg(h + (Number.isFinite(screenAngle) ? screenAngle : 0));
}

/** Ab dieser Geschwindigkeit (m/s, ≈ 9 km/h) gilt die GPS-Fahrtrichtung statt des Kompasses:
 *  im Auto lenkt das Blech die Kompassnadel ab, die Fahrtrichtung stimmt dagegen. */
export const GPS_COURSE_MIN_SPEED = 2.5;

/** GPS-Fahrtrichtung, wenn man schnell genug unterwegs ist, sonst null */
export function gpsCourse(heading: number | null | undefined, speed: number | null | undefined): number | null {
  if (typeof heading !== "number" || !Number.isFinite(heading)) return null;
  if (typeof speed !== "number" || !(speed >= GPS_COURSE_MIN_SPEED)) return null;
  return normDeg(heading);
}

/** Zittern der Kompassnadel glätten: neuer Wert zieht den alten ein Stück in seine Richtung */
export function smoothHeading(prev: number | null, next: number, factor = 0.25): number {
  if (prev === null) return normDeg(next);
  return normDeg(prev + deltaDeg(prev, next) * factor);
}
