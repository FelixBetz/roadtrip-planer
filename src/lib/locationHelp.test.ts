import { test } from "node:test";
import assert from "node:assert/strict";
import { detectLocationPlatform, locationHelp } from "./locationHelp.js";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

test("Gerät für die Standort-Anleitung erkennen", () => {
  assert.equal(detectLocationPlatform(IPHONE), "ios-safari");
  assert.equal(detectLocationPlatform(IPHONE_CHROME), "ios-chrome");
  assert.equal(detectLocationPlatform(IPAD, { touchMac: true }), "ios-safari");
  assert.equal(detectLocationPlatform(IPAD), "desktop");
  assert.equal(detectLocationPlatform(ANDROID), "android");
  assert.equal(detectLocationPlatform(ANDROID, { standalone: true }), "android-app");
  assert.equal(detectLocationPlatform(WINDOWS), "desktop");
});

test("jede Anleitung endet mit „Nochmal versuchen“", () => {
  for (const p of ["ios-safari", "ios-chrome", "android", "android-app", "desktop"] as const) {
    const h = locationHelp(p);
    assert.equal(h.platform, p);
    assert.ok(h.steps.length >= 2);
    assert.match(h.steps.at(-1)!, /Nochmal versuchen/);
  }
});
