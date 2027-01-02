<script lang="ts">
  import BetaBadge from "./BetaBadge.svelte";
  import { onMount, onDestroy } from "svelte";
  import type { Booking, Charger, RouteData, Sight, Stop } from "$lib/types.js";
  import { SESSION_COLORS } from "$lib/colors.js";
  import { fmtKm, fmtDuration } from "$lib/plan.js";
  import { routePoint } from "$lib/lodging.js";
  import { lodgingNavUrl, navUrl } from "$lib/gmaps.js";
  import { BOOKING_KIND_ICON } from "$lib/bookings.js";
  import { sightOrigin, distanceFrom } from "$lib/sights.js";
  import { detectLocationPlatform, locationHelp, type LocationHelp } from "$lib/locationHelp.js";
  import { satelliteSource, esriAttribution } from "$lib/satellite.js";
  import { env } from "$env/dynamic/public";
  import { gpsCourse, headingFromOrientation, smoothHeading } from "$lib/heading.js";

  interface Props {
    stops: Stop[];
    route: RouteData | null;
    /** Buchungen mit eigener Adresse bekommen einen eigenen Pin */
    bookings?: Booking[];
    /** Sehenswürdigkeiten je Ort: eigener Pin, abgehakte blass */
    sights?: Sight[];
    /** Gesetzt: der nächste Tipp in die Karte setzt eine Sehenswürdigkeit (Text für den Hinweis oben) */
    sightPick?: string | null;
    onPickSight?: (lat: number, lon: number) => void;
    onCancelPick?: () => void;
    /** Sehenswürdigkeit im Popup abhaken oder wieder öffnen */
    onToggleSight?: (s: Sight) => void;
    /** Notiz und Bilder einer Sehenswürdigkeit öffnen */
    onOpenSight?: (s: Sight) => void;
    /** legColor[i] = Farbindex des Fahrtags für route.legs[i] */
    legColor: number[];
    selectedId: number | null;
    busy: boolean;
    /** Ohne Netz: nur ansehen, nichts verschieben oder einfügen */
    readonly?: boolean;
    /** Route bearbeiten eingeschaltet (gemeinsam mit der Ortsliste), standardmäßig aus */
    editing?: boolean;
    onSelect: (id: number) => void;
    /** Stopp (oder Wegpunkt) auf der Karte verschoben */
    onMoveStop: (index: number, lat: number, lon: number) => void;
    /** Strecke per Drag & Drop über einen neuen Punkt gezogen */
    onInsertVia: (legIndex: number, lat: number, lon: number) => void;
    /** Klick auf die Strecke → neuen Stopp an dieser Stelle einfügen (name: sonst per Ortssuche) */
    onInsertStop: (legIndex: number, lat: number, lon: number, kind: "stage" | "poi", name?: string) => void;
    /** Klick in die Karte (nicht auf die Strecke) → Ort am Ende anhängen */
    onAppendStop: (lat: number, lon: number) => void;
    onRemoveVia: (index: number) => void;
  }

  let {
    stops, route, bookings = [], sights = [], sightPick = null, onPickSight, onCancelPick, onToggleSight, onOpenSight, legColor, selectedId, busy, readonly = false, editing = $bindable(false),
    onSelect, onMoveStop, onInsertVia, onInsertStop, onAppendStop, onRemoveVia,
  }: Props = $props();

  /** Bearbeiten gesperrt: nicht eingeschaltet, während der Berechnung oder ohne Netz */
  const locked = $derived(!editing || busy || readonly);

  let mapEl: HTMLDivElement;
  let map: any = null;
  let L: any = null;
  let layer: any = null;
  let fitted = false;

  // Mautstrecken ein-/ausblenden (Einstellung bleibt im Browser gespeichert)
  const TOLL_PREF = "roadtrip.showTolls";
  let showTolls = $state(true);
  function setShowTolls(v: boolean) {
    showTolls = v;
    try { localStorage.setItem(TOLL_PREF, v ? "1" : "0"); } catch { /* egal */ }
  }

  // Ladestationen entlang der Route (Open Charge Map), Auswahl bleibt im Browser gespeichert
  type ChargerMode = "off" | "fast" | "all";
  const CHARGER_PREF = "roadtrip.chargers";
  const CHARGER_MIN_KW: Record<ChargerMode, number> = { off: 0, fast: 50, all: 0 };
  let chargerMode = $state<ChargerMode>("fast");
  let chargers = $state<Charger[]>([]);
  let chargerStatus = $state<string | null>(null);
  let chargerError = $state(false);
  let chargerLayer: any = null;
  let chargerRequest = 0;
  // Art (Schnelllader/alle) bleibt gemerkt, auch wenn die Checkbox aus ist
  const CHARGER_KIND_PREF = "roadtrip.chargerKind";
  let chargerKind = $state<"fast" | "all">("fast");
  function setChargerMode(v: ChargerMode) {
    chargerMode = v;
    if (v !== "off") chargerKind = v;
    try {
      localStorage.setItem(CHARGER_PREF, v);
      localStorage.setItem(CHARGER_KIND_PREF, chargerKind);
    } catch { /* egal */ }
  }

  // Hintergrund: Straßenkarte (OpenStreetMap) oder Satellit (Esri mit Schlüssel, sonst Sentinel-2, siehe
  // satellite.ts). Auswahl bleibt im Browser gespeichert.
  type BaseLayer = "map" | "satellite";
  const BASE_PREF = "roadtrip.baseLayer";
  let baseLayer = $state<BaseLayer>("map");
  let baseLayers: Record<BaseLayer, any> | null = null;
  function setBaseLayer(v: BaseLayer) {
    baseLayer = v;
    try { localStorage.setItem(BASE_PREF, v); } catch { /* egal */ }
  }

  // Eigener Standort (GPS): blauer Punkt mit Genauigkeitskreis. Bleibt an, bis man ihn ausschaltet;
  // ist die Erlaubnis schon erteilt, startet er beim Öffnen der Karte von selbst.
  const LOCATE_PREF = "roadtrip.showLocation";
  let locating = $state(false);
  let locateError = $state<string | null>(null);
  let watchId: number | null = null;
  let locMarker: any = null;
  let locCircle: any = null;
  let lastPos: [number, number] | null = null;
  let centerOnFix = false;
  /** Anleitung nach „nicht erlaubt“ (offen = Fenster sichtbar) */
  let locateHelp = $state<LocationHelp | null>(null);
  let locateDenied = $state(false);

  function openLocateHelp() {
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    locateHelp = locationHelp(detectLocationPlatform(navigator.userAgent, { standalone, touchMac: navigator.maxTouchPoints > 1 }));
  }

  function retryLocate() {
    locateHelp = null;
    locateDenied = false;
    setLocatePref(true);
    startLocate(true);
  }

  function startLocate(center: boolean) {
    if (!("geolocation" in navigator)) { locateError = "Standort wird von diesem Gerät nicht unterstützt"; return; }
    locateError = null;
    centerOnFix = center;
    if (watchId !== null) return;
    locating = true;
    startOrientation();
    watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, {
      enableHighAccuracy: true,
      maximumAge: 10_000,
      timeout: 30_000,
    });
  }

  function stopLocate() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    locating = false;
    lastPos = null;
    stopOrientation();
    if (headingUp) { headingUp = false; map?.stopHeadingUp(); }
    if (locMarker) map?.removeLayer(locMarker);
    if (locCircle) map?.removeLayer(locCircle);
    locMarker = locCircle = null;
  }

  function onPosition(p: GeolocationPosition) {
    if (!map || !L) return;
    locateError = null;
    locateDenied = false;
    locateHelp = null;
    const ll: [number, number] = [p.coords.latitude, p.coords.longitude];
    lastPos = ll;
    const acc = Math.min(p.coords.accuracy, 5000);
    if (!locMarker) {
      locCircle = L.circle(ll, { radius: acc, color: "#2563eb", weight: 1, opacity: 0.5, fillColor: "#3b82f6", fillOpacity: 0.12, interactive: false }).addTo(map);
      // Der Kegel zeigt die Blickrichtung; er dreht mit der Karte mit (rotateWithView), damit er
      // auch auf gedrehter Karte in die echte Himmelsrichtung zeigt
      locMarker = L.marker(ll, {
        zIndexOffset: 3000,
        interactive: false,
        keyboard: false,
        rotateWithView: true,
        rotation: 0,
        icon: L.divIcon({
          className: "",
          html: `<div class="loc-wrap no-heading"><div class="loc-cone"></div><div class="loc-dot"></div></div>`,
          iconSize: [96, 96],
          iconAnchor: [48, 48],
        }),
      }).addTo(map);
      shownHeading = undefined;
    } else {
      locMarker.setLatLng(ll);
      locCircle.setLatLng(ll).setRadius(acc);
    }
    const course = gpsCourse(p.coords.heading, p.coords.speed);
    if (course !== null) { gpsHeading = course; gpsAt = Date.now(); }
    else if (p.coords.speed !== null && p.coords.speed < 1) gpsHeading = null; // angehalten: wieder Kompass
    scheduleHeading();
    if (centerOnFix) {
      centerOnFix = false;
      map.setView(ll, Math.max(map.getZoom(), 13));
    }
  }

  function onPositionError(e: GeolocationPositionError) {
    if (e.code === e.PERMISSION_DENIED) {
      stopLocate();
      setLocatePref(false);
      locateError = "Standort nicht erlaubt";
      locateDenied = true;
      openLocateHelp();
    } else if (!lastPos) {
      // Kein Fix (Tunnel, GPS aus): weiter versuchen, nur Hinweis zeigen
      locateError = e.code === e.TIMEOUT ? "Warte auf GPS …" : "Standort gerade nicht verfügbar";
    }
  }

  function setLocatePref(v: boolean) {
    try { localStorage.setItem(LOCATE_PREF, v ? "1" : "0"); } catch { /* egal */ }
  }

  /** Knopf: aus → an und hinzoomen; an, aber Standort nicht im Bild → hinzoomen; sonst aus */
  function toggleLocate() {
    if (!locating) { void requestOrientationPermission(); setLocatePref(true); startLocate(true); return; }
    if (lastPos && !map.getBounds().contains(lastPos)) { map.setView(lastPos, Math.max(map.getZoom(), 13)); return; }
    setLocatePref(false);
    stopLocate();
    locateError = null;
  }

  async function autoLocate() {
    let off = false;
    try { off = localStorage.getItem(LOCATE_PREF) === "0"; } catch { /* egal */ }
    try {
      const st = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
      // Ohne Nachfrage nur, wenn schon erlaubt; sonst erst auf Knopfdruck
      if (st?.state === "granted" && !off) startLocate(false);
      // In den Einstellungen freigegeben und zurück in die App: gleich weitermachen
      if (st) st.onchange = () => { if (st.state === "granted" && (locateDenied || locateHelp)) retryLocate(); };
    } catch { /* Permissions-API fehlt (ältere Safari): erst auf Knopfdruck */ }
  }

  // Blickrichtung (Kompass im Handy, beim Fahren die GPS-Fahrtrichtung) und gedrehte Karte.
  // Drehen: zwei Finger drehen, am Rechner rechte Maustaste ziehen oder Umschalt + Mausrad.
  // Kompass-Knopf: gedreht → nach Norden; genordet mit Standort → Karte folgt der Blickrichtung.
  let bearing = $state(0);
  let headingUp = $state(false);
  let heading = $state<number | null>(null);
  let compassHeading: number | null = null;
  let gpsHeading: number | null = null;
  let gpsAt = 0;
  let orientationEvent: string | null = null;
  let headingFrame = 0;
  let shownHeading: number | null | undefined = undefined;
  const GPS_HEADING_MAX_AGE = 8000;

  function screenAngle(): number {
    return screen.orientation?.angle ?? (typeof window.orientation === "number" ? window.orientation : 0);
  }

  function onOrientation(e: Event) {
    const o = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
    const h = headingFromOrientation({ alpha: o.alpha, absolute: o.absolute || e.type === "deviceorientationabsolute", webkitCompassHeading: o.webkitCompassHeading }, screenAngle());
    if (h === null) return;
    compassHeading = smoothHeading(compassHeading, h);
    scheduleHeading();
  }

  function startOrientation() {
    if (orientationEvent || typeof window === "undefined") return;
    // Android/Chrome: eigenes Ereignis mit Bezug zu Norden; Safari: webkitCompassHeading im normalen
    orientationEvent = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
    window.addEventListener(orientationEvent, onOrientation);
  }

  function stopOrientation() {
    if (orientationEvent) window.removeEventListener(orientationEvent, onOrientation);
    orientationEvent = null;
    compassHeading = gpsHeading = null;
    heading = null;
    if (headingFrame) cancelAnimationFrame(headingFrame);
    headingFrame = 0;
  }

  /** iPhone/iPad fragen vor dem ersten Kompasswert nach Erlaubnis, und nur nach einem Tippen */
  async function requestOrientationPermission() {
    const D = (window as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    if (typeof D?.requestPermission !== "function") return;
    try { await D.requestPermission(); } catch { /* abgelehnt: dann eben ohne Blickrichtung */ }
  }

  function scheduleHeading() {
    if (headingFrame) return;
    headingFrame = requestAnimationFrame(applyHeading);
  }

  function applyHeading() {
    headingFrame = 0;
    const gpsFresh = gpsHeading !== null && Date.now() - gpsAt < GPS_HEADING_MAX_AGE;
    const h = gpsFresh ? gpsHeading : compassHeading;
    heading = h;
    if (locMarker) {
      const el: HTMLElement | undefined = locMarker.getElement()?.firstElementChild;
      if (h === null) {
        if (shownHeading !== null) el?.classList.add("no-heading");
      } else {
        if (shownHeading === null || shownHeading === undefined) el?.classList.remove("no-heading");
        if (shownHeading === undefined || shownHeading === null || Math.abs(h - shownHeading) > 0.5) {
          locMarker.options.rotation = h;
          locMarker.update();
        }
      }
      shownHeading = h;
    }
    if (headingUp && h !== null && map) map.setHeading(h);
  }

  /** Karte sanft nach Norden drehen */
  function resetNorth() {
    headingUp = false;
    if (!map) return;
    map.setHeading(0); // weiches Zurückdrehen; danach kommen keine Richtungen mehr nach
  }

  function compassClick() {
    if (!map) return;
    if (headingUp || Math.abs(normBearing(bearing)) > 0.5) { resetNorth(); return; }
    if (!locating) return;
    void requestOrientationPermission();
    headingUp = true;
    if (lastPos) map.setView(lastPos, Math.max(map.getZoom(), 15));
    if (heading !== null) map.setHeading(heading);
  }

  function normBearing(b: number): number {
    return ((b % 360) + 540) % 360 - 180;
  }

  const showCompass = $derived(headingUp || Math.abs(normBearing(bearing)) > 0.5 || (locating && heading !== null));
  const compassLabel = $derived(
    headingUp ? "Karte wieder nach Norden ausrichten"
      : Math.abs(normBearing(bearing)) > 0.5 ? "Karte nach Norden drehen"
      : "Karte nach Blickrichtung ausrichten",
  );

  // Drag-auf-der-Strecke-Zustand
  let pending: { legIndex: number; start: any } | null = null;
  let ghost: any = null;
  let dragging = false;
  let suppressClick = false;

  // Touch: Strecke verlegen über einen großen Griff (Finger-Ziehen auf der Linie selbst geht nicht)
  let coarse = false;
  let reroute = $state<{ legIndex: number } | null>(null);
  let rerouteHandle: any = null;
  let reroutePreview: any = null;
  let rerouteStops: Stop[] | null = null;

  function startReroute(legIndex: number, latlng: any) {
    cancelReroute();
    if (!stops[legIndex] || !stops[legIndex + 1]) return;
    const a = routePoint(stops[legIndex]), b = routePoint(stops[legIndex + 1]);
    reroute = { legIndex };
    rerouteStops = stops;
    reroutePreview = L.polyline([[a.lat, a.lon], latlng, [b.lat, b.lon]], {
      color: "#2563eb", weight: 4, opacity: 0.9, dashArray: "6 8", interactive: false,
    }).addTo(map);
    rerouteHandle = L.marker(latlng, {
      draggable: true,
      zIndexOffset: 2000,
      icon: L.divIcon({ className: "", html: `<div class="reroute-handle">✥</div>`, iconSize: [48, 48], iconAnchor: [24, 24] }),
    }).addTo(map);
    // Marker-Ziehen sperrt das Verschieben der Karte selbst; hier nur die Vorschau nachführen
    rerouteHandle.on("drag", () => reroutePreview.setLatLngs([[a.lat, a.lon], rerouteHandle.getLatLng(), [b.lat, b.lon]]));
    rerouteHandle.on("dragend", () => {
      const p = rerouteHandle.getLatLng();
      cancelReroute();
      onInsertVia(legIndex, p.lat, p.lng);
    });
  }

  function cancelReroute() {
    if (rerouteHandle) map.removeLayer(rerouteHandle);
    if (reroutePreview) map.removeLayer(reroutePreview);
    rerouteHandle = reroutePreview = null;
    reroute = null;
  }

  /** Satellitenbild als Ebenengruppe (bei Esri mit Ortsnamen darüber). Lädt bei Esri keine einzige Kachel
   *  (Schlüssel falsch, abgelaufen oder ohne Recht), nimmt die Karte für diesen Besuch Sentinel-2. */
  function satelliteLayer(key: string | undefined = env.PUBLIC_ARCGIS_API_KEY): any {
    const src = satelliteSource(key);
    const group = L.layerGroup();
    const imagery = L.tileLayer(src.url, { attribution: src.attribution, maxNativeZoom: src.maxNativeZoom, maxZoom: 19 }).addTo(group);
    if (src.labelsUrl) {
      // Statische Kacheln von Esri sind 512 px groß
      L.tileLayer(src.labelsUrl, { tileSize: 512, zoomOffset: -1, maxZoom: 19 }).addTo(group);
    }
    if (src.provider === "esri") {
      let loaded = false, fetched = false;
      imagery.on("tileload", () => { loaded = true; });
      imagery.on("tileerror", () => {
        if (loaded || !baseLayers || baseLayers.satellite !== group) return;
        const on = map?.hasLayer(group);
        if (on) map.removeLayer(group);
        baseLayers.satellite = satelliteLayer("");
        if (on) baseLayers.satellite.addTo(map);
      });
      // Aktuelle Quellenangabe der Daten, einmal beim ersten Einblenden
      group.on("add", async () => {
        if (fetched) return;
        fetched = true;
        const texts = await Promise.all(src.attributionUrls.map((u) =>
          fetch(u).then((r) => (r.ok ? r.json() : null)).then((j) => j?.copyrightText as string | undefined).catch(() => undefined)));
        const next = esriAttribution(texts);
        const control = map?.attributionControl;
        if (!control) return;
        if (map.hasLayer(imagery)) control.removeAttribution(imagery.getAttribution());
        imagery.options.attribution = next;
        if (map.hasLayer(imagery)) control.addAttribution(next);
      });
    }
    return group;
  }

  onMount(async () => {
    try {
      showTolls = localStorage.getItem(TOLL_PREF) !== "0";
      const c = localStorage.getItem(CHARGER_PREF);
      if (c === "off" || c === "fast" || c === "all") chargerMode = c;
      const k = localStorage.getItem(CHARGER_KIND_PREF);
      chargerKind = k === "fast" || k === "all" ? k : chargerMode === "all" ? "all" : "fast";
      if (localStorage.getItem(BASE_PREF) === "satellite") baseLayer = "satellite";
    } catch { /* z.B. privater Modus */ }
    coarse = matchMedia("(pointer: coarse)").matches;
    L = (await import("leaflet")).default;
    await import("@tomickigrzegorz/leaflet-rotate");
    map = L.map(mapEl, {
      doubleClickZoom: false,
      // Drehen: zwei Finger, rechte Maustaste ziehen, Umschalt + Mausrad; Norden-Knopf ist unser eigener
      rotate: true,
      touchRotate: true,
      dragRotate: true,
      shiftKeyRotate: true,
      rotateControl: false,
    }).setView([46.5, 11], 6);
    map.on("rotate", () => { bearing = map.getBearing(); });
    // Selbst gedreht: Karte folgt nicht mehr der Blickrichtung
    map.on("rotatestart", () => { headingUp = false; });
    baseLayers = {
      map: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
        // CORS statt undurchsichtiger Antworten: so kann der Service Worker angesehene Kacheln offline aufheben
        crossOrigin: true,
        maxZoom: 19,
      }),
      satellite: satelliteLayer(),
    };
    baseLayers[baseLayer].addTo(map);
    layer = L.layerGroup().addTo(map);
    chargerLayer = L.layerGroup().addTo(map);

    map.on("mousemove", onMouseMove);
    map.on("mouseup", onMouseUp);
    map.on("click", (e: any) => {
      if (sightPick !== null) { onPickSight?.(e.latlng.lat, e.latlng.lng); return; }
      if (locked) return;
      if (suppressClick) { suppressClick = false; return; }
      if (rerouteHandle) { cancelReroute(); return; } // Tippen neben die Strecke bricht das Verlegen ab
      L.popup()
        .setLatLng(e.latlng)
        .setContent(popupButtons([["append", "＋ Als nächsten Ort anhängen"]]))
        .openOn(map);
      bindPopupButtons((action) => {
        if (action === "append") onAppendStop(e.latlng.lat, e.latlng.lng);
      });
    });

    requestAnimationFrame(() => map?.invalidateSize());
    render();
    autoLocate();
  });

  onDestroy(() => {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    stopOrientation();
    map?.remove();
  });

  // Hintergrund tauschen (die eigenen Ebenen darüber bleiben)
  $effect(() => {
    const want = baseLayer;
    if (!map || !baseLayers) return;
    for (const [k, l] of Object.entries(baseLayers)) {
      if (k === want) {
        // Kacheln liegen immer unter Strecke und Pins (eigene Ebenen von Leaflet)
        if (!map.hasLayer(l)) l.addTo(map);
      }
      else if (map.hasLayer(l)) map.removeLayer(l);
    }
  });

  // Neu zeichnen, sobald sich Daten ändern
  // Bearbeiten ausgeschaltet (auch über die Ortsliste): begonnenes Verlegen abbrechen
  $effect(() => {
    if (!editing && map) { cancelReroute(); map.closePopup(); }
  });

  $effect(() => {
    void stops; void route; void bookings; void sights; void legColor; void selectedId; void locked; void showTolls;
    render();
  });

  // Ladestationen neu laden, wenn sich Route oder Auswahl ändern
  $effect(() => {
    const mode = chargerMode;
    const key = route?.key;
    void key;
    loadChargers(mode);
  });

  // … und neu zeichnen, wenn sie da sind
  $effect(() => {
    void chargers; void locked;
    renderChargers();
  });

  async function loadChargers(mode: ChargerMode) {
    const req = ++chargerRequest;
    chargerError = false;
    if (mode === "off" || !route?.legs.length) {
      chargers = [];
      chargerStatus = null;
      return;
    }
    chargerStatus = "lädt …";
    try {
      const res = await fetch("/api/chargers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points: route.legs.flatMap((l) => l.coords), distanceKm: 2, minKw: CHARGER_MIN_KW[mode] }),
      });
      if (req !== chargerRequest) return; // inzwischen neue Abfrage
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? res.statusText);
      const list = (await res.json()) as Charger[];
      if (req !== chargerRequest) return;
      chargers = list;
      chargerStatus = list.length >= 1000 ? "über 1000, nur die ersten" : `${list.length}`;
    } catch (e) {
      if (req !== chargerRequest) return;
      chargers = [];
      chargerError = true;
      chargerStatus = (e as Error).message;
    }
  }

  /** route.legs-Index, dessen Strecke dem Punkt am nächsten liegt */
  function nearestLeg(lat: number, lon: number): number {
    let best = 0, bestD = Infinity;
    route?.legs.forEach((l, i) => {
      for (const [a, b] of l.coords) {
        const d = (a - lat) ** 2 + (b - lon) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
    });
    return best;
  }

  function chargerColor(c: Charger): string {
    if (c.operational === false) return "#94a3b8";
    if ((c.maxKw ?? 0) >= 150) return "#15803d";
    if ((c.maxKw ?? 0) >= 50) return "#22c55e";
    return "#3b82f6";
  }

  function renderChargers() {
    if (!map || !L || !chargerLayer) return;
    chargerLayer.clearLayers();
    for (const c of chargers) {
      const m = L.circleMarker([c.lat, c.lon], {
        radius: (c.maxKw ?? 0) >= 50 ? 7 : 5,
        color: "#fff",
        weight: 2,
        fillColor: chargerColor(c),
        fillOpacity: 0.95,
        bubblingMouseEvents: false, // Klick soll kein „Ort anhängen“-Popup der Karte öffnen
      }).addTo(chargerLayer);
      m.bindTooltip(`⚡ ${escapeHtml(c.name)}${c.maxKw ? ` · ${c.maxKw} kW` : ""}`);
      m.bindPopup(chargerPopup(c), { maxWidth: 260 });
      m.on("popupopen", () =>
        bindPopupButtons((action) => {
          if (action === "add") onInsertStop(nearestLeg(c.lat, c.lon), c.lat, c.lon, "poi", `⚡ ${c.name}`);
        }),
      );
    }
  }

  function chargerPopup(c: Charger): string {
    const rows = [
      c.maxKw ? `<b>bis ${c.maxKw} kW</b>${c.points ? ` · ${c.points} Ladepunkte` : ""}` : c.points ? `${c.points} Ladepunkte` : "",
      c.connectors.length ? escapeHtml(c.connectors.join(", ")) : "",
      c.operator ? `Betreiber: ${escapeHtml(c.operator)}` : "",
      c.cost ? `Preis: ${escapeHtml(c.cost)}` : "",
      c.operational === false ? `<span class="charger-off">laut Datenbank außer Betrieb</span>` : "",
      c.address ? `<span class="charger-addr">${escapeHtml(c.address)}</span>` : "",
    ].filter(Boolean);
    return `<div class="charger-pop"><strong>⚡ ${escapeHtml(c.name)}</strong>${rows.map((r) => `<div>${r}</div>`).join("")}
      <div class="map-popup">${locked ? "" : `<button type="button" data-action="add">📍 Als Zwischenziel einfügen</button>`}</div>
      <a href="https://www.google.com/maps/search/?api=1&amp;query=${c.lat},${c.lon}" target="_blank" rel="noopener">In Google Maps öffnen ↗</a></div>`;
  }

  export function fitAll() {
    if (!map || !L || !stops.length) return;
    const pts: [number, number][] = route
      ? route.legs.flatMap((l) => l.coords)
      : stops.map((s) => [s.lat, s.lon]);
    if (pts.length === 1) map.setView(pts[0], 10);
    else map.fitBounds(L.latLngBounds(pts), { padding: [30, 30] });
  }

  export function focusStop(id: number) {
    const s = stops.find((x) => x.id === id);
    if (s && map) map.setView([s.lat, s.lon], Math.max(map.getZoom(), 9));
  }

  /** Auf einen Punkt springen, mindestens in Stadtansicht (Sehenswürdigkeit zeigen oder setzen) */
  export function focusPoint(lat: number, lon: number, zoom = 14) {
    if (map) map.setView([lat, lon], Math.max(map.getZoom(), zoom));
  }

  function colorForLeg(i: number) {
    return SESSION_COLORS[(legColor[i] ?? 0) % SESSION_COLORS.length];
  }

  function render() {
    if (!map || !L || !layer) return;
    layer.clearLayers();
    // Anderer Stand der Orte (eigene Änderung oder Abgleich) => Etappen-Index stimmt nicht mehr
    if (rerouteHandle && (locked || stops !== rerouteStops)) cancelReroute();

    const legsOk = route && route.legs.length === stops.length - 1;

    // -- Mautabschnitte: breiter gelber Rand unter der Strecke ---------
    if (legsOk && route!.tolls && showTolls) {
      for (const line of route!.tolls.lines) {
        L.polyline(line, { color: "#facc15", weight: 16, opacity: 0.75, interactive: false }).addTo(layer);
      }
    }

    // -- Strecke -----------------------------------------------------
    for (let i = 0; i < stops.length - 1; i++) {
      const color = colorForLeg(i);
      const coords: [number, number][] = legsOk
        ? route!.legs[i].coords
        : [routePoint(stops[i]), routePoint(stops[i + 1])].map((p) => [p.lat, p.lon] as [number, number]);

      L.polyline(coords, { color: "#1e293b", weight: 8, opacity: 0.35, interactive: false }).addTo(layer);
      L.polyline(coords, {
        color, weight: 5, opacity: 0.95,
        dashArray: legsOk ? undefined : "8 8",
        interactive: false,
      }).addTo(layer);

      if (!legsOk || locked) continue;
      const leg = route!.legs[i];
      // Unsichtbare, breite Linie als Griff für Klick + Drag & Drop
      const hit = L.polyline(coords, { color: "#000", weight: 18, opacity: 0, className: "route-hit" }).addTo(layer);
      hit.bindTooltip(`${fmtKm(leg.distance)} · ${fmtDuration(leg.duration)}<br><small>Ziehen, um die Route zu ändern</small>`, { sticky: true });
      hit.on("mousedown", (e: any) => {
        L.DomEvent.stop(e);
        pending = { legIndex: i, start: e.containerPoint };
        map.dragging.disable();
      });
      // Einfacher Klick auf die Strecke → Stopp an dieser Stelle einfügen.
      // (Popup erst im click-Event öffnen, sonst schließt Leaflets „preclick“ es sofort wieder.)
      hit.on("click", (e: any) => {
        L.DomEvent.stop(e);
        if (suppressClick) { suppressClick = false; return; }
        const latlng = e.latlng;
        L.popup()
          .setLatLng(latlng)
          .setContent(popupButtons([
            ["stage", "🏨 Etappenziel hier einfügen"],
            ["poi", "📍 Zwischenziel hier einfügen"],
            ...(coarse ? [["reroute", "🔀 Strecke verlegen"] as [string, string]] : []),
          ]))
          .openOn(map);
        bindPopupButtons((action) =>
          action === "reroute" ? startReroute(i, latlng) : onInsertStop(i, latlng.lat, latlng.lng, action as "stage" | "poi"),
        );
      });
    }

    // -- Stopps --------------------------------------------------------
    stops.forEach((s, i) => {
      const isFirst = i === 0;
      const isLast = i === stops.length - 1 && stops.length > 1;

      if (s.kind === "via" && !isFirst && !isLast) {
        // Touch: unsichtbare 44px-Tippfläche um den Punkt
        const icon = coarse
          ? L.divIcon({ className: "", html: `<div class="via-hit"><div class="via-dot"></div></div>`, iconSize: [44, 44], iconAnchor: [22, 22] })
          : L.divIcon({ className: "", html: `<div class="via-dot"></div>`, iconSize: [14, 14], iconAnchor: [7, 7] });
        const m = L.marker([s.lat, s.lon], {
          draggable: !locked,
          icon,
          title: coarse ? "Wegpunkt" : "Wegpunkt – ziehen zum Verschieben, Doppelklick zum Entfernen",
        }).addTo(layer);
        m.on("dragend", () => { const p = m.getLatLng(); onMoveStop(i, p.lat, p.lng); });
        m.on("dblclick contextmenu", (e: any) => { L.DomEvent.stop(e); if (!locked) onRemoveVia(i); });
        if (coarse) {
          m.on("click", (e: any) => {
            L.DomEvent.stop(e);
            if (locked) return;
            L.popup({ offset: [0, -12] })
              .setLatLng(m.getLatLng())
              .setContent(popupButtons([["remove", "✕ Wegpunkt entfernen"]]))
              .openOn(map);
            bindPopupButtons(() => onRemoveVia(i));
          });
        }
        return;
      }

      const icon = isFirst ? "🚩" : isLast ? "🏁" : s.kind === "poi" ? "📍" : "🏨";
      const cls = [
        "stop-pin",
        s.kind === "poi" ? "poi" : "stage",
        s.id === selectedId ? "selected" : "",
      ].join(" ");
      const m = L.marker([s.lat, s.lon], {
        draggable: !locked,
        zIndexOffset: s.kind === "poi" ? 500 : 1000,
        icon: L.divIcon({
          className: "",
          html: `<div class="${cls}"><span class="pin-icon">${icon}</span><span class="pin-label">${escapeHtml(s.name || "Ort")}</span></div>`,
          iconSize: null,
          iconAnchor: [14, 14],
        }),
      }).addTo(layer);
      m.on("click", (e: any) => { L.DomEvent.stop(e); onSelect(s.id); });
      m.on("dragend", () => { const p = m.getLatLng(); onMoveStop(i, p.lat, p.lng); });

      // Unterkunft mit Koordinaten: eigener Pin, dort endet bzw. beginnt die Route
      if (s.kind === "stage" && s.lodging_lat !== null && s.lodging_lon !== null) {
        const lm = L.marker([s.lodging_lat, s.lodging_lon], {
          zIndexOffset: 800,
          icon: L.divIcon({ className: "", html: `<div class="lodging-pin">🛏️</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
          title: s.lodging_name || "Unterkunft",
        }).addTo(layer);
        lm.bindPopup(
          `<strong>🛏️ ${escapeHtml(s.lodging_name || "Unterkunft")}</strong>` +
            (s.lodging_address ? `<br>${escapeHtml(s.lodging_address)}` : "") +
            `<br><small>${escapeHtml(s.name)}</small>` +
            `<br><a class="nav-link" href="${escapeHtml(lodgingNavUrl(s)!)}" target="_blank" rel="noopener">🚘 Navigieren</a>`,
          { maxWidth: 240 },
        );
        lm.on("click", (e: any) => L.DomEvent.stop(e));
      }
    });

    // Buchungen mit eigener Adresse (nur Anzeige, ändern nichts an der Route)
    for (const b of bookings) {
      if (b.lat === null || b.lon === null) continue;
      const at = stops.find((s) => s.id === b.stop_id);
      const bm = L.marker([b.lat, b.lon], {
        zIndexOffset: 700,
        icon: L.divIcon({ className: "", html: `<div class="lodging-pin booking-pin">${BOOKING_KIND_ICON[b.kind]}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
        title: b.title,
      }).addTo(layer);
      const nav = navUrl(b.address, b.lat, b.lon);
      bm.bindPopup(
        `<strong>${BOOKING_KIND_ICON[b.kind]} ${escapeHtml(b.title)}</strong>` +
          (b.start_time ? ` · ${escapeHtml(b.start_time)}` : "") +
          (b.address ? `<br>${escapeHtml(b.address)}` : "") +
          (at ? `<br><small>${escapeHtml(at.name)}</small>` : "") +
          (nav ? `<br><a class="nav-link" href="${escapeHtml(nav)}" target="_blank" rel="noopener">🚘 Navigieren</a>` : ""),
        { maxWidth: 240 },
      );
      bm.on("click", (e: any) => L.DomEvent.stop(e));
    }

    // Sehenswürdigkeiten (nur Anzeige und Abhaken, ändern nichts an der Route)
    for (const sg of sights) {
      const at = stops.find((s) => s.id === sg.stop_id);
      const sm = L.marker([sg.lat, sg.lon], {
        zIndexOffset: sg.done ? 300 : 350, // unter den Orten, damit deren Namen lesbar bleiben
        icon: L.divIcon({ className: "", html: `<div class="lodging-pin sight-pin${sg.done ? " done" : ""}">${sg.done ? "✓" : "👀"}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
        title: sg.title,
      }).addTo(layer);
      const nav = navUrl(sg.address, sg.lat, sg.lon);
      sm.bindPopup(
        `<strong>👀 ${escapeHtml(sg.title)}</strong>` +
          (sg.address && sg.address !== sg.title ? `<br>${escapeHtml(sg.address)}` : "") +
          (at ? `<br><small>📏 ${distanceFrom(sightOrigin(at).at, sg)} Luftlinie ab ${escapeHtml(sightOrigin(at).label)}</small>` : "") +
          (nav ? `<br><a class="nav-link" href="${escapeHtml(nav)}" target="_blank" rel="noopener">🚘 Navigieren</a>` : "") +
          popupButtons([
            ...(onOpenSight ? [["open", "📝 Notiz und Bilder"] as [string, string]] : []),
            ...(onToggleSight && !readonly ? [["toggle", sg.done ? "↺ Wieder offen" : "✓ Abhaken"] as [string, string]] : []),
          ]),
        { maxWidth: 240 },
      );
      sm.on("click", (e: any) => L.DomEvent.stop(e));
      sm.on("popupopen", () => bindPopupButtons((a) => { if (a === "toggle") onToggleSight?.(sg); else if (a === "open") onOpenSight?.(sg); }));
    }

    if (!fitted && stops.length) {
      fitted = true;
      fitAll();
    }
  }

  function onMouseMove(e: any) {
    if (!pending) return;
    if (!dragging) {
      if (e.containerPoint.distanceTo(pending.start) < 6) return;
      dragging = true;
      map.closePopup();
      ghost = L.marker(e.latlng, {
        interactive: false,
        icon: L.divIcon({ className: "", html: `<div class="via-dot ghost"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }),
      }).addTo(map);
    }
    ghost?.setLatLng(e.latlng);
  }

  function onMouseUp(e: any) {
    if (!pending) return;
    const { legIndex } = pending;
    const wasDragging = dragging;
    pending = null;
    dragging = false;
    map.dragging.enable();
    if (ghost) { map.removeLayer(ghost); ghost = null; }

    if (wasDragging) {
      // Der Browser schickt nach dem Loslassen noch ein click – das soll kein Popup öffnen
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 300);
      onInsertVia(legIndex, e.latlng.lat, e.latlng.lng);
    }
  }

  function popupButtons(items: [string, string][]): string {
    return `<div class="map-popup">${items
      .map(([a, label]) => `<button type="button" data-action="${a}">${label}</button>`)
      .join("")}</div>`;
  }

  function bindPopupButtons(handler: (action: string) => void) {
    requestAnimationFrame(() => {
      const el = map.getContainer().querySelector(".leaflet-popup .map-popup");
      el?.querySelectorAll("button").forEach((b: HTMLButtonElement) => {
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          map.closePopup();
          handler(b.dataset.action!);
        });
      });
    });
  }

  function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  }
</script>

<div class="map-wrap" class:busy>
  <div bind:this={mapEl} class="map"></div>
  {#if !readonly}
    <button
      type="button"
      class="edit-toggle"
      class:on={editing}
      aria-pressed={editing}
      aria-label={editing ? "Bearbeiten beenden" : "Route bearbeiten"}
      title={editing ? "Bearbeiten beenden: Route auf der Karte wieder sperren" : "Route auf der Karte bearbeiten (Punkte verschieben, Strecke ziehen, Orte einfügen)"}
      onclick={() => (editing = !editing)}
    >{editing ? "✓" : "✏️"}</button>
  {/if}
  <button
    type="button"
    class="locate-toggle"
    class:on={locating}
    class:solo={readonly}
    aria-pressed={locating}
    aria-label={locating ? "Meinen Standort ausblenden" : "Meinen Standort zeigen"}
    title={locating ? "Standort wird angezeigt. Tippen: hinspringen, wenn nicht im Bild, sonst ausblenden" : "Meinen Standort (GPS) auf der Karte zeigen"}
    onclick={toggleLocate}
  ><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4" stroke="currentColor" stroke-width="2"/></svg></button>
  <button
    type="button"
    class="base-toggle"
    class:on={baseLayer === "satellite"}
    class:solo={readonly}
    aria-pressed={baseLayer === "satellite"}
    aria-label={baseLayer === "satellite" ? "Straßenkarte zeigen" : "Satellitenbild zeigen"}
    title={baseLayer === "satellite" ? "Zur Straßenkarte wechseln" : "Zum Satellitenbild wechseln"}
    onclick={() => setBaseLayer(baseLayer === "satellite" ? "map" : "satellite")}
  >{baseLayer === "satellite" ? "🗺️" : "🛰️"}</button>
  {#if showCompass}
    <button
      type="button"
      class="compass-toggle"
      class:on={headingUp}
      class:solo={readonly}
      aria-pressed={headingUp}
      aria-label={compassLabel}
      title={compassLabel}
      onclick={compassClick}
    ><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="transform: rotate({bearing}deg)"><path d="M12 2 16 12H8Z" fill="#dc2626"/><path d="M12 22 8 12h8Z" fill="currentColor" opacity="0.55"/><circle cx="12" cy="12" r="1.6" fill="var(--surface)"/></svg></button>
  {/if}
  {#if locateError}
    <div class="locate-error" class:solo={readonly} class:compass={showCompass} role="status">
      {locateError}
      {#if locateDenied}<button type="button" class="link-btn" onclick={openLocateHelp}>Wie freigeben?</button>{/if}
    </div>
  {/if}
  {#if locateHelp}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="locate-backdrop" onclick={(e) => { if (e.target === e.currentTarget) locateHelp = null; }}>
      <div class="locate-help" role="dialog" aria-modal="true" aria-labelledby="locate-help-title">
        <h3 id="locate-help-title">📍 {locateHelp.title}</h3>
        <p class="muted">Der Standort ist für diese Seite gesperrt. Einen direkten Link in die Einstellungen erlauben Handy und Browser leider nicht, deshalb hier die Schritte:</p>
        <ol>
          {#each locateHelp.steps as step}<li>{step}</li>{/each}
        </ol>
        <div class="locate-help-actions">
          <button type="button" class="secondary" onclick={() => (locateHelp = null)}>Schließen</button>
          <button type="button" class="primary" onclick={retryLocate}>Nochmal versuchen</button>
        </div>
      </div>
    </div>
  {/if}
  {#if sightPick !== null}
    <div class="reroute-bar" role="status">
      <span>📍 Tippe auf die Karte: {sightPick}</span>
      <button type="button" onclick={() => onCancelPick?.()}>Abbrechen</button>
    </div>
  {:else if busy}
    <div class="busy-badge">Route wird berechnet…</div>
  {:else if reroute}
    <div class="reroute-bar">
      <span>Griff ✥ auf die gewünschte Straße ziehen</span>
      <button type="button" onclick={cancelReroute}>Abbrechen</button>
    </div>
  {/if}
  <div class="legends">
    {#if route?.legs.length}
      <label class="legend" title="Ladestationen für E-Autos bis 2 km neben der Route (Daten: Open Charge Map)">
        <input
          type="checkbox"
          aria-label="Ladestationen anzeigen"
          checked={chargerMode !== "off"}
          onchange={(e) => setChargerMode(e.currentTarget.checked ? chargerKind : "off")}
        />
        ⚡
        <select
          value={chargerKind}
          class:off={chargerMode === "off"}
          aria-label="Welche Ladestationen"
          onchange={(e) => setChargerMode(e.currentTarget.value as "fast" | "all")}
        >
          <option value="fast">Schnelllader ab 50 kW</option>
          <option value="all">Alle Ladestationen</option>
        </select>
        {#if chargerStatus}<span class="charger-status" class:error={chargerError} title={chargerStatus}>{chargerStatus}</span>{/if}
      </label>
    {/if}
    {#if route?.tolls?.lines.length}
      <label class="legend" title="Mautstrecken auf der Karte ein-/ausblenden">
        <input type="checkbox" checked={showTolls} onchange={(e) => setShowTolls(e.currentTarget.checked)} />
        <span class="toll-swatch"></span> Mautstrecke · {fmtKm(route.tolls.distance)} <BetaBadge />
      </label>
    {/if}
  </div>
</div>

<style>
  .map-wrap {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .map {
    width: 100%;
    height: 100%;
    min-height: 360px;
    border-radius: var(--radius-lg);
  }
  .edit-toggle {
    position: absolute;
    top: 10px;
    right: 10px;
    z-index: 1001;
    width: 36px;
    height: 36px;
    border: 2px solid var(--brand);
    border-radius: 50%;
    background: var(--surface);
    color: var(--heading);
    font: inherit;
    font-size: 1.05rem;
    font-weight: 700;
    line-height: 1;
    padding: 0;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    cursor: pointer;
  }
  .edit-toggle.on {
    background: var(--brand);
    color: var(--on-accent);
  }
  @media (pointer: coarse) {
    .edit-toggle {
      width: 44px;
      height: 44px;
      font-size: 1.25rem;
    }
  }
  .locate-toggle {
    position: absolute;
    top: 54px; /* unter dem Bearbeiten-Knopf */
    right: 10px;
    z-index: 1001;
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px solid var(--border-strong);
    border-radius: 50%;
    background: var(--surface);
    color: var(--heading);
    padding: 0;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    cursor: pointer;
  }
  .locate-toggle.solo {
    top: 10px;
  }
  .locate-toggle.on {
    color: #2563eb;
    border-color: #2563eb;
  }
  .base-toggle {
    position: absolute;
    top: 98px; /* unter dem Standort-Knopf */
    right: 10px;
    z-index: 1001;
    width: 36px;
    height: 36px;
    border: 2px solid var(--border-strong);
    border-radius: 50%;
    background: var(--surface);
    color: var(--heading);
    font: inherit;
    font-size: 1.05rem;
    line-height: 1;
    padding: 0;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    cursor: pointer;
  }
  .base-toggle.solo {
    top: 54px;
  }
  .base-toggle.on {
    border-color: var(--brand);
  }
  .compass-toggle {
    position: absolute;
    top: 142px; /* unter dem Satelliten-Knopf */
    right: 10px;
    z-index: 1001;
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px solid var(--border-strong);
    border-radius: 50%;
    background: var(--surface);
    color: var(--heading);
    padding: 0;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    cursor: pointer;
  }
  .compass-toggle.solo {
    top: 98px;
  }
  .compass-toggle.on {
    border-color: #2563eb;
    background: #dbeafe;
  }
  .compass-toggle svg {
    transition: transform 0.08s linear;
  }
  .locate-error.compass {
    top: 184px;
  }
  .locate-error.compass.solo {
    top: 140px;
  }
  .locate-error {
    position: absolute;
    top: 140px; /* unter den drei Knöpfen */
    right: 10px;
    z-index: 1000;
    max-width: min(18rem, calc(100% - 70px));
    background: var(--surface);
    color: var(--text);
    font-size: 0.8rem;
    padding: 0.3rem 0.6rem;
    border-radius: var(--radius-sm);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  }
  .locate-error.solo {
    top: 96px;
  }
  .link-btn {
    border: none;
    background: none;
    padding: 0 0 0 0.3rem;
    font: inherit;
    font-weight: 600;
    color: var(--accent);
    text-decoration: underline;
    cursor: pointer;
  }
  .locate-backdrop {
    position: fixed;
    inset: 0;
    z-index: 5000;
    background: rgba(15, 23, 42, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }
  .locate-help {
    background: var(--surface);
    color: var(--text);
    border-radius: var(--radius-lg);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
    padding: 1rem 1.1rem;
    max-width: 28rem;
    max-height: calc(100vh - 2rem);
    overflow: auto;
  }
  .locate-help h3 {
    margin: 0 0 0.4rem;
    color: var(--heading);
    font-size: 1.05rem;
  }
  .locate-help .muted {
    color: var(--muted);
    font-size: 0.85rem;
    margin: 0 0 0.6rem;
  }
  .locate-help ol {
    margin: 0 0 0.9rem;
    padding-left: 1.3rem;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    font-size: 0.92rem;
  }
  .locate-help-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .locate-help-actions button {
    min-height: 44px;
    padding: 0 1rem;
    border-radius: var(--radius);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .locate-help-actions .secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
  }
  .locate-help-actions .primary {
    border: none;
    background: var(--brand);
    color: var(--on-accent);
  }
  @media (pointer: coarse) {
    .locate-toggle {
      top: 62px;
      width: 44px;
      height: 44px;
    }
    .locate-toggle.solo {
      top: 10px;
    }
    .base-toggle {
      top: 114px;
      width: 44px;
      height: 44px;
      font-size: 1.25rem;
    }
    .base-toggle.solo {
      top: 62px;
    }
    .locate-error {
      top: 166px;
    }
    .locate-error.solo {
      top: 114px;
    }
    .compass-toggle {
      top: 166px;
      width: 44px;
      height: 44px;
    }
    .compass-toggle.solo {
      top: 114px;
    }
    .locate-error.compass {
      top: 218px;
    }
    .locate-error.compass.solo {
      top: 166px;
    }
  }
  :global(.loc-wrap) {
    position: relative;
    width: 96px;
    height: 96px;
  }
  :global(.loc-cone) {
    position: absolute;
    left: 50%;
    top: 0;
    width: 72px;
    height: 48px;
    transform: translateX(-50%);
    /* Lichtkegel wie bei Karten-Apps: vom Punkt aus nach oben (Norden), dreht mit der Blickrichtung */
    background: radial-gradient(circle at 50% 100%, rgba(37, 99, 235, 0.75), rgba(37, 99, 235, 0.1) 75%, rgba(37, 99, 235, 0) 95%);
    clip-path: polygon(50% 100%, 0 0, 100% 0);
  }
  :global(.loc-wrap.no-heading .loc-cone) {
    display: none;
  }
  :global(.loc-wrap .loc-dot) {
    position: absolute;
    left: 38px;
    top: 38px;
  }
  :global(.loc-dot) {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #2563eb;
    border: 3px solid #fff;
    box-sizing: border-box;
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.35), 0 1px 4px rgba(0, 0, 0, 0.35);
  }
  .busy-badge {
    position: absolute;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1000;
    background: #1e293b;
    color: var(--on-accent);
    font-size: 0.85rem;
    padding: 0.35rem 0.8rem;
    border-radius: 999px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
  }

  .reroute-bar {
    position: absolute;
    top: 10px;
    left: 56px; /* rechts neben den Zoom-Knöpfen */
    right: 64px; /* links vom Bearbeiten-Knopf */
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    background: var(--brand);
    color: var(--on-accent);
    font-size: 0.85rem;
    padding: 0.3rem 0.35rem 0.3rem 0.8rem;
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  }
  .reroute-bar button {
    flex: none;
    min-height: 40px;
    border: none;
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--heading);
    font: inherit;
    font-weight: 600;
    padding: 0 0.8rem;
  }
  :global(.reroute-handle) {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: rgba(37, 99, 235, 0.9);
    border: 3px solid white;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    color: var(--on-accent);
    font-size: 26px;
    line-height: 42px;
    text-align: center;
    box-sizing: border-box;
  }
  :global(.leaflet-popup-content a.nav-link) {
    display: inline-block;
    margin-top: 0.4rem;
    padding: 0.15rem 0.7rem;
    border-radius: 999px;
    background: var(--success-bg);
    color: var(--on-accent);
    font-weight: 600;
    text-decoration: none;
  }
  @media (pointer: coarse) {
    :global(.leaflet-popup-content a.nav-link) {
      min-height: 44px;
      line-height: 44px;
      padding: 0 1rem;
    }
  }
  :global(.lodging-pin) {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--surface);
    border: 2px solid var(--brand);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
    font-size: 16px;
    line-height: 26px;
    text-align: center;
    box-sizing: border-box;
    cursor: pointer;
  }
  :global(.booking-pin) {
    border-color: var(--violet);
  }
  :global(.sight-pin) {
    border-color: var(--accent);
  }
  :global(.sight-pin.done) {
    opacity: 0.6;
    color: var(--text-2);
    font-weight: 700;
  }
  :global(.via-hit) {
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  :global(.via-hit .via-dot) {
    width: 18px;
    height: 18px;
  }

  .legends {
    position: absolute;
    left: 10px;
    bottom: 22px;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.3rem;
    max-width: calc(100% - 20px);
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    border-radius: var(--radius-sm);
    padding: 0.25rem 0.55rem;
    font-size: 0.8rem;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
    cursor: pointer;
    user-select: none;
  }
  .legend input {
    margin: 0;
  }
  .legend select {
    font: inherit;
    border: none;
    background: none;
    padding: 0;
    cursor: pointer;
  }
  .legend select.off {
    color: var(--muted);
  }
  .charger-status {
    color: var(--muted);
    max-width: 16rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .charger-status.error {
    color: var(--danger);
  }
  :global(.charger-pop) {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.82rem;
  }
  :global(.charger-pop .map-popup) {
    margin: 0.3rem 0 0.1rem;
  }
  :global(.charger-addr) {
    color: var(--muted);
  }
  :global(.charger-off) {
    color: var(--danger);
  }
  .toll-swatch {
    width: 22px;
    height: 10px;
    border-radius: 3px;
    background: linear-gradient(#facc15 0 30%, var(--brand) 30% 70%, #facc15 70%);
  }

  :global(.route-hit) {
    cursor: grab;
  }
  :global(.route-hit:focus) {
    outline: none; /* sonst zeigt der Browser nach dem Antippen einen Rahmen um die ganze Etappe */
  }
  :global(.via-dot) {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--surface);
    border: 3px solid #1e293b;
    box-sizing: border-box;
    cursor: move;
  }
  :global(.via-dot.ghost) {
    width: 16px;
    height: 16px;
    border-color: var(--accent);
    opacity: 0.85;
  }
  :global(.stop-pin) {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    white-space: nowrap;
    background: var(--surface);
    border: 2px solid var(--brand);
    border-radius: 999px;
    padding: 2px 9px 2px 4px;
    font: 600 12px/1.2 system-ui, sans-serif;
    color: var(--text);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
    cursor: pointer;
  }
  :global(.stop-pin.poi) {
    border-color: var(--pink-border);
    font-weight: 500;
  }
  :global(.stop-pin.selected) {
    background: var(--warn-soft);
    border-color: var(--warn-border);
  }
  :global(.stop-pin .pin-icon) {
    font-size: 14px;
  }
  :global(.map-popup) {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  :global(.map-popup button) {
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: 0.35rem 0.6rem;
    font-size: 0.85rem;
    cursor: pointer;
    text-align: left;
  }
  :global(.map-popup button:hover) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  /* Touch: Popup-Knöpfe und Auswahl groß genug zum Tippen, 16px gegen den iOS-Zoom */
  @media (pointer: coarse) {
    :global(.map-popup button) {
      min-height: 44px;
      font-size: 1rem;
    }
    .legend {
      min-height: 36px;
    }
    .legend select {
      font-size: 16px;
    }
    .legend input {
      width: 20px;
      height: 20px;
    }
    .charger-status {
      max-width: 8rem;
    }
  }
</style>
