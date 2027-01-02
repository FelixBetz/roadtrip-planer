import { test } from "node:test";
import assert from "node:assert/strict";
import { deltaDeg, gpsCourse, headingFromOrientation, normDeg, smoothHeading } from "./heading.js";

test("Winkel normalisieren und kürzeste Drehung", () => {
  assert.equal(normDeg(-10), 350);
  assert.equal(normDeg(720), 0);
  assert.equal(deltaDeg(350, 10), 20);
  assert.equal(deltaDeg(10, 350), -20);
  assert.equal(deltaDeg(0, 180), -180);
});

test("Kompassrichtung aus dem Lagesensor", () => {
  // Android (deviceorientationabsolute): alpha gegen den Uhrzeigersinn
  assert.equal(headingFromOrientation({ alpha: 0, absolute: true }), 0);
  assert.equal(headingFromOrientation({ alpha: 90, absolute: true }), 270);
  assert.equal(headingFromOrientation({ alpha: 270, absolute: true }), 90);
  // Ohne Bezug zu Norden nicht verwertbar
  assert.equal(headingFromOrientation({ alpha: 90, absolute: false }), null);
  assert.equal(headingFromOrientation({ alpha: null, absolute: true }), null);
  // iPhone: webkitCompassHeading hat Vorrang
  assert.equal(headingFromOrientation({ alpha: 10, absolute: false, webkitCompassHeading: 45 }), 45);
  assert.equal(headingFromOrientation({ alpha: 10, absolute: false, webkitCompassHeading: -1 }), null);
  // Quer gehalten (Oberkante des Bildschirms ist die rechte Geräteseite)
  assert.equal(headingFromOrientation({ alpha: 0, absolute: true }, 90), 90);
  assert.equal(headingFromOrientation({ alpha: 0, absolute: true, webkitCompassHeading: 300 }, 90), 30);
});

test("GPS-Fahrtrichtung erst ab Schrittgeschwindigkeit", () => {
  assert.equal(gpsCourse(123, 10), 123);
  assert.equal(gpsCourse(123, 1), null);
  assert.equal(gpsCourse(123, null), null);
  assert.equal(gpsCourse(NaN, 10), null);
  assert.equal(gpsCourse(null, 10), null);
});

test("Kompass glätten über die Nordgrenze hinweg", () => {
  assert.equal(smoothHeading(null, 370), 10);
  assert.equal(smoothHeading(350, 10, 0.5), 0);
  assert.equal(smoothHeading(10, 350, 0.5), 0);
  assert.equal(smoothHeading(90, 100, 1), 100);
});
