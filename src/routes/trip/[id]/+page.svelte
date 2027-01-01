<script lang="ts">
  import BetaBadge from "$lib/components/BetaBadge.svelte";
  import Logo from "$lib/components/Logo.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { isReadonly } from "$lib/offline.svelte.js";
  import type { PageData } from "./$types.js";
  import type { GeocodeResult, RouteData, Stop, StopKind, Trip, TripMember } from "$lib/types.js";
  import { buildPlan, fmtKm, fmtDuration, KIND_LABEL, clockMinutes, arrivalMinutes, fmtClock, fmtBreak, type DriveDay } from "$lib/plan.js";
  import { SESSION_COLORS } from "$lib/colors.js";
  import { estimateTolls, tollsForLegs, fmtEuro } from "$lib/tolls.js";
  import { lodgingNavUrl } from "$lib/gmaps.js";
  import { lodgingHref, lodgingLine, lodgingFilesToRestore, lodgingEntries } from "$lib/lodgingEntries.js";
  import { bookingCounts, bookingCountLabel } from "$lib/bookingCounts.js";
  import InviteLink from "$lib/components/InviteLink.svelte";
  import TripMap from "$lib/components/TripMap.svelte";
  import RouteStrip from "$lib/components/RouteStrip.svelte";
  import GapsCard from "$lib/components/GapsCard.svelte";
  import EditSheet from "$lib/components/EditSheet.svelte";
  import { ask } from "$lib/confirm.svelte.js";
  import { stopDeleteAsk } from "$lib/stopDelete.js";
  import { changedFields } from "$lib/draft.js";
  import { highlight } from "$lib/reveal.js";
  import { pointMove } from "$lib/exactPoint.js";
    import { offerUndo } from "$lib/undoToast.svelte.js";
  import { restoreStops } from "$lib/undo.js";
  import { bookingsToRestore } from "$lib/bookings.js";
  import { ticketRestores } from "$lib/tickets.js";
  import { restoreTickets } from "$lib/ticketRestore.js";
  import type { Booking, BookingFile, Sight } from "$lib/types.js";
  import StopSights from "$lib/components/StopSights.svelte";
  import { sightsOf } from "$lib/sights.js";

  let { data }: { data: PageData } = $props();

  // Lokaler, editierbarer Zustand (Startwerte aus dem Server-Load)
  // (bewusst nur der Startwert – danach kommen Änderungen aus den API-Antworten)
  const initial = untrack(() => structuredClone(data));
  const me = initial.me;
  let trip = $state<Trip>(initial.trip);
  let stops = $state<Stop[]>(initial.stops);
  let bookings = $state<Booking[]>(initial.bookings);
  let tickets = $state<BookingFile[]>(initial.tickets);
  let sights = $state<Sight[]>(initial.sights ?? []);
  const sightsOn = initial.sightsOn;
  const sightExtrasOn = initial.sightExtrasOn ?? false;
  const sightFilesOn = sightExtrasOn && initial.ticketsOn;
  let route = $state<RouteData | null>(initial.route);
  let routeError = $state<string | null>(initial.routeError);
  let busy = $state(false);
  let saveError = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let selectedId = $state<number | null>(null);
  /** Ort im Popup „Ort bearbeiten“ */
  let editStopId = $state<number | null>(null);
  const editStop = $derived(editStopId === null ? undefined : stops.find((x) => x.id === editStopId));
  /** Entwurf im Popup: „Speichern“ schickt nur die geänderten Felder, „Abbrechen“ verwirft */
  let stopStart: Stop | null = null;
  let stopDraft = $state<Stop | null>(null);
  const stopChanges = $derived(stopDraft && stopStart ? changedFields(stopStart, stopDraft) : {});
  function openStopSheet(s: Stop) {
    stopStart = $state.snapshot(s) as Stop;
    stopDraft = { ...stopStart };
    resetExact();
    editStopId = s.id;
  }
  /**
   * Genauer Zielpunkt im Popup: Adresse suchen, Treffer merken, erst „Speichern“ verlegt den Punkt
   * (wie Ziehen auf der Karte, mit neuer Route und „Rückgängig“). Name, Aufenthalt und Notizen bleiben.
   */
  let exactQuery = $state("");
  let exactResults = $state<GeocodeResult[]>([]);
  let exactSearching = $state(false);
  let exactPoint = $state<GeocodeResult | null>(null);
  let exactTimer: ReturnType<typeof setTimeout> | undefined;
  let exactSeq = 0;
  function resetExact() {
    clearTimeout(exactTimer);
    exactSeq++;
    exactQuery = "";
    exactResults = [];
    exactSearching = false;
    exactPoint = null;
  }
  function onExactInput() {
    clearTimeout(exactTimer);
    const q = exactQuery.trim();
    const s = stopDraft;
    const seq = ++exactSeq;
    if (q.length < 2 || !s) {
      exactResults = [];
      exactSearching = false;
      return;
    }
    exactTimer = setTimeout(async () => {
      exactSearching = true;
      try {
        // Treffer in der Nähe des bisherigen Punkts zuerst
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&lat=${s.lat}&lon=${s.lon}`);
        const list = res.ok ? ((await res.json()) as GeocodeResult[]) : [];
        if (seq === exactSeq) exactResults = list;
      } catch {
        if (seq === exactSeq) exactResults = [];
      } finally {
        if (seq === exactSeq) exactSearching = false;
      }
    }, 300);
  }
  function pickExact(r: GeocodeResult) {
    exactSeq++;
    exactPoint = r;
    exactQuery = "";
    exactResults = [];
    exactSearching = false;
  }
  const stopDirty = $derived(Object.keys(stopChanges).length > 0 || exactPoint !== null);
  const editStopDraft = (fields: Partial<Stop>) => { if (stopDraft) stopDraft = { ...stopDraft, ...fields }; };
  function closeStopSheet() {
    const id = editStopId;
    editStopId = null;
    stopError = null;
    stopStart = stopDraft = null;
    resetExact();
    if (id !== null) tick().then(() => highlight(`stop-${id}`));
  }
  /** Fehler beim Speichern: steht im Popup, das Popup bleibt mit den Eingaben offen */
  let stopError = $state<string | null>(null);
  let savingStop = $state(false);
  async function saveStopSheet() {
    const s = editStop;
    const changes = stopChanges;
    if (s && Object.keys(changes).length) {
      savingStop = true;
      stopError = null;
      const error = await patchStop(s, changes);
      savingStop = false;
      if (error) {
        stopError = error;
        return;
      }
      // neue Art: mit Unterkunft ändert sich die Route, also den ganzen Stand neu laden
      if ("kind" in changes && s.lodging_lat !== null && !exactPoint) await reloadState();
    }
    const p = exactPoint;
    if (s && p) {
      // wie Ziehen auf der Karte: ganze Liste mit dem neuen Punkt speichern, Route neu, „Rückgängig“
      const index = stops.findIndex((x) => x.id === s.id);
      if (index >= 0) {
        savingStop = true;
        stopError = null;
        const list = currentDrafts();
        list[index] = { ...list[index], lat: p.lat, lon: p.lon };
        const ok = await saveWithUndo(list, s.id === selectedId ? index : null, `Zielpunkt von „${s.name}“ verlegt`);
        savingStop = false;
        // nicht gespeichert (keine Verbindung, oder jemand anderes hat gerade geändert): Popup bleibt offen
        if (!ok) {
          stopError = saveError ?? "Der neue Zielpunkt wurde nicht gespeichert. Versuch es bitte noch einmal.";
          return;
        }
      }
    }
    closeStopSheet();
  }

  /** Reise-Einstellungen im Popup (Handy): ebenfalls als Entwurf */
  type TripOpts = { start_date: string; avoid_highways: boolean; avoid_tolls: boolean };
  let optsStart: TripOpts | null = null;
  let optsDraft = $state<TripOpts | null>(null);
  const optsChanges = $derived(optsDraft && optsStart ? changedFields(optsStart, optsDraft) : {});
  function openOpts() {
    optsStart = { start_date: trip.start_date ?? "", avoid_highways: Boolean(trip.avoid_highways), avoid_tolls: Boolean(trip.avoid_tolls) };
    optsDraft = { ...optsStart };
    optsOpen = true;
  }
  let optsError = $state<string | null>(null);
  function closeOpts() {
    optsOpen = false;
    optsError = null;
    optsStart = optsDraft = null;
  }
  async function saveOpts() {
    if (Object.keys(optsChanges).length) {
      optsError = null;
      const error = await patchTrip(optsChanges);
      if (error) {
        optsError = error;
        return;
      }
    }
    closeOpts();
  }

  let mapRef: TripMap | undefined = $state();

  const plan = $derived(buildPlan(stops, route, trip.start_date));
  /** voraussichtliche Ankunft je Etappenziel (nur Fahrtage mit Abfahrt) */
  const arrivalAt = $derived(new Map(plan.days.flatMap((d) => (d.type === "drive" && d.arrival !== null ? [[d.to.id, d.arrival] as const] : []))));
  const tollCost = $derived(estimateTolls(route?.tolls));
  const tollTitle = $derived(
    tollCost
      ? [
          ...plan.days.flatMap((d) => {
            if (d.type !== "drive") return [];
            const t = tollsForLegs(tollCost, d.legIndices);
            return t ? [`Tag ${d.dayNumber} (${d.from.name} → ${d.to.name}): ca. ${fmtEuro(t.total)}${t.incomplete ? "+" : ""}`] : [];
          }),
          "Grobe Schätzung – Klick zeigt den Rechenweg in der Tagesübersicht.",
        ].join("\n")
      : "Gelb markiert auf der Karte",
  );

  // ── Stand vom Server übernehmen ─────────────────────────────

  interface TripState {
    trip: Trip;
    stops: Stop[];
    route: RouteData | null;
    routeError: string | null;
    /** fehlt in der Antwort auf das Speichern der Ortsliste */
    bookings?: Booking[];
    tickets?: BookingFile[];
    sights?: Sight[];
  }

  /** Zählt eigene Änderungen, damit eine ältere Abgleich-Antwort sie nicht überschreibt */
  let localSeq = 0;

  function applyState(s: TripState) {
    trip = s.trip;
    stops = s.stops;
    // Buchungen gelöschter Orte löscht der Server mit
    const ids = new Set(stops.map((x) => x.id));
    bookings = (s.bookings ?? bookings).filter((b) => ids.has(b.stop_id));
    const bids = new Set(bookings.map((b) => b.id));
    // Tickets der Buchungen und Bestätigungen der Unterkünfte, solange es Buchung bzw. Ort gibt
    const sids = new Set(sights.map((x) => x.id));
    tickets = (s.tickets ?? tickets).filter((f) =>
      f.booking_id !== null ? bids.has(f.booking_id) : f.sight_id != null ? sids.has(f.sight_id) : ids.has(f.stop_id!));
    // Sehenswürdigkeiten gelöschter Orte löscht der Server mit
    sights = (s.sights ?? sights).filter((x) => ids.has(x.stop_id));
    route = s.route;
    routeError = s.routeError;
    if (selectedId !== null && !stops.some((x) => x.id === selectedId)) selectedId = null;
  }

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  function showNotice(text: string, ms = 6000) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), ms);
  }

  const who = (t: Trip) => (t.updated_by && t.updated_by !== me ? (t.updated_by_name ?? "Jemand") : "Jemand");

  // ── Automatischer Abgleich mit anderen Bearbeitern ───────────

  const POLL_MS = 8000;

  /** Während jemand in ein Feld tippt, nichts von außen überschreiben */
  function isEditing(): boolean {
    const el = document.activeElement;
    return !!el && el.matches("input:not([type=search]), textarea, select") && !!el.closest(".page");
  }

  async function refresh() {
    if (busy || document.hidden || isEditing()) return;
    const seq = localSeq;
    try {
      const res = await fetch(`/api/trips/${trip.id}?v=${trip.version}`);
      if (res.status !== 200 || seq !== localSeq || busy || isEditing()) return;
      const s = (await res.json()) as TripState;
      const byOther = s.trip.updated_by !== null && s.trip.updated_by !== me;
      applyState(s);
      if (byOther) showNotice(`🔄 ${who(s.trip)} hat gerade etwas geändert. Du siehst jetzt den aktuellen Stand.`);
    } catch {
      // offline o.ä. – beim nächsten Mal wieder versuchen
    }
  }

  onMount(() => {
    const timer = setInterval(refresh, POLL_MS);
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    // Nach dem Verlassen eines Eingabefelds gleich nachsehen, ob inzwischen etwas passiert ist
    const onFocusOut = () => setTimeout(refresh, 300);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("focusout", onFocusOut);
    };
  });

  // ── Speichern ──────────────────────────────────────────────

  type StopDraft = Omit<Stop, "id" | "trip_id" | "position"> & { id: number | null };

  function draft(s: Partial<Stop> & Pick<Stop, "lat" | "lon">): StopDraft {
    return {
      id: s.id ?? null,
      kind: s.kind ?? "stage",
      name: s.name ?? "",
      lat: s.lat,
      lon: s.lon,
      notes: s.notes ?? "",
      rest_days: s.rest_days ?? 0,
      rest_notes: s.rest_notes ?? "",
      visit_minutes: s.visit_minutes ?? 0,
      lodging_name: s.lodging_name ?? "",
      lodging_address: s.lodging_address ?? "",
      lodging_url: s.lodging_url ?? "",
      lodging_checkin: s.lodging_checkin ?? "",
      lodging_checkout: s.lodging_checkout ?? "",
      lodging_price: s.lodging_price ?? 0,
      lodging_booking_ref: s.lodging_booking_ref ?? "",
      lodging_phone: s.lodging_phone ?? "",
      lodging_lat: s.lodging_lat ?? null,
      lodging_lon: s.lodging_lon ?? null,
      parking_kind: s.parking_kind ?? "",
      parking_price: s.parking_price ?? 0,
      parking_address: s.parking_address ?? "",
      parking_lat: s.parking_lat ?? null,
      parking_lon: s.parking_lon ?? null,
      parking_notes: s.parking_notes ?? "",
      lodging_ztl: s.lodging_ztl ?? false,
      lodging_ztl_reported: s.lodging_ztl_reported ?? false,
    };
  }

  /**
   * Komplette Liste speichern + Route neu berechnen. select = welcher Ort danach ausgewählt ist
   * (Index in der Liste). Hat inzwischen jemand anderes die Orte geändert, lehnt der Server ab
   * und schickt den aktuellen Stand – dann wird nichts überschrieben.
   */
  async function saveStops(list: StopDraft[], selectIndex: number | null = null): Promise<boolean> {
    busy = true;
    saveError = null;
    localSeq++;
    try {
      const res = await fetch(`/api/trips/${trip.id}/stops`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseVersion: trip.stops_version, stops: list }),
      });
      if (res.status === 409) {
        const s = (await res.json()) as TripState;
        applyState(s);
        showNotice(
          `⚠️ ${who(s.trip)} hat die Route gerade geändert. Deine letzte Änderung wurde deshalb nicht gespeichert. ` +
            `Du siehst jetzt den aktuellen Stand, bitte mach sie nochmal.`,
          12000,
        );
        return false;
      }
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? res.statusText);
      const json = (await res.json()) as TripState;
      applyState(json);
      selectedId = selectIndex !== null ? (stops[selectIndex]?.id ?? null) : null;
      return true;
    } catch (e) {
      saveError = `Speichern fehlgeschlagen: ${(e as Error).message}`;
      return false;
    } finally {
      busy = false;
    }
  }

  /** Speichern und kurz „Rückgängig“ anbieten: stellt die Orte von vorher vollständig wieder her */
  async function saveWithUndo(list: StopDraft[], selectIndex: number | null, text: string): Promise<boolean> {
    const before = currentDrafts();
    const bookingsBefore = bookings;
    const ticketsBefore = tickets;
    if (!(await saveStops(list, selectIndex))) return false;
    offerUndo(text, async () => {
      const stillThere = new Set(stops.map((s) => s.id));
      if (!(await saveStops(restoreStops(before, stillThere), null))) return;
      // Buchungen gelöschter Orte an den wiederhergestellten Ort, mit dem Datum beim Buchen
      const lost = bookingsToRestore(before.map((d) => d.id!), stops.map((s) => s.id), bookingsBefore, stillThere);
      // Bestätigungen der Unterkünfte gelöschter Orte an den wiederhergestellten Ort
      for (const { to, list } of lodgingFilesToRestore(before.map((d) => d.id!), stops.map((s) => s.id), ticketsBefore, stillThere)) {
        const { added, lost: gone } = await restoreTickets(trip.id, { stopId: to }, list);
        added.forEach(ticketAdded);
        if (gone) saveError = `${gone} Bestätigung(en) einer Unterkunft konnten nicht wiederhergestellt werden.`;
      }
      for (const { from, body } of lost) {
        try {
          const res = await fetch(`/api/trips/${trip.id}/bookings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          if (!res.ok) {
            saveError = `Buchung „${body.title}“ konnte nicht wiederhergestellt werden.`;
            continue;
          }
          const nb = (await res.json()) as Booking;
          bookingSaved(nb);
          const { added, lost: gone } = await restoreTickets(trip.id, nb.id, ticketRestores(ticketsBefore, from));
          added.forEach(ticketAdded);
          if (gone) saveError = `${gone} Ticket(s) von „${body.title}“ konnten nicht wiederhergestellt werden.`;
        } catch {
          saveError = `Buchung „${body.title}“ konnte nicht wiederhergestellt werden: keine Verbindung.`;
        }
      }
    });  return true;
  }

  // ── Buchungen (bearbeitet auf der Seite „Buchungen“; hier nur Rückgängig beim Löschen eines Orts) ──

  function bookingSaved(b: Booking) {
    localSeq++;
    const i = bookings.findIndex((x) => x.id === b.id);
    bookings = i < 0 ? [...bookings, b] : bookings.map((x) => (x.id === b.id ? b : x));
  }


  function ticketAdded(f: BookingFile) {
    localSeq++;
    tickets = [...tickets.filter((x) => x.id !== f.id), f];
  }


  // Buchungen und Hotel eines Orts (Hotel = eingetragene Unterkunft, wie auf der Buchungsseite)
  const lodging = $derived(lodgingEntries(stops));
  const countsAt = (stopId: number) => bookingCounts(bookings, lodging, stopId);

  const currentDrafts = () => stops.map((s) => draft(s));

  /**
   * Ort ändern. Erst nach erfolgreichem Speichern ändert sich die Seite, damit nichts als gespeichert
   * dasteht, was nicht gespeichert ist. Gibt bei einem Fehler den Text dazu zurück, sonst null.
   */
  async function patchStop(s: Stop, fields: Partial<Stop>): Promise<string | null> {
    localSeq++;
    let res: Response;
    try {
      res = await fetch(`/api/trips/${trip.id}/stops/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
    } catch {
      return "Änderung konnte nicht gespeichert werden: keine Verbindung. Deine Eingaben sind noch da, versuch es gleich noch einmal.";
    }
    if (res.status === 404) {
      showNotice("⚠️ Dieser Ort wurde inzwischen von jemand anderem gelöscht.", 10000);
      trip.version = -1; // erzwingt beim nächsten Abgleich den kompletten Stand
      refresh();
      return null;
    }
    if (!res.ok) return "Änderung konnte nicht gespeichert werden. Deine Eingaben sind noch da, versuch es gleich noch einmal.";
    Object.assign(s, fields);
    return null;
  }

  /** Reise ändern; gibt bei einem Fehler den Text dazu zurück (steht auch oben in der Seite), sonst null */
  async function patchTrip(fields: Partial<Trip> | Record<string, unknown>): Promise<string | null> {
    busy = true;
    saveError = null;
    localSeq++;
    try {
      const res = await fetch(`/api/trips/${trip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (!res.ok) throw new Error(res.statusText);
      applyState(await res.json());
      return null;
    } catch (e) {
      saveError = `Speichern fehlgeschlagen: ${(e as Error).message}`;
      return saveError;
    } finally {
      busy = false;
    }
  }

  // ── Teilen ────────────────────────────────────────────────

  let shareOpen = $state(false);
  let members = $state<TripMember[]>([]);
  let shareName = $state("");
  let shareError = $state<string | null>(null);
  const isOwner = $derived(trip.user_id === me);

  async function membersCall(method: "GET" | "POST" | "DELETE", body?: unknown, query = "") {
    shareError = null;
    const res = await fetch(`/api/trips/${trip.id}/members${query}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      shareError = (await res.json().catch(() => null))?.message ?? res.statusText;
      return false;
    }
    members = await res.json();
    return true;
  }

  function toggleShare() {
    shareOpen = true;
    membersCall("GET");
  }

  async function addMember(e: SubmitEvent) {
    e.preventDefault();
    if (!shareName.trim()) return;
    if (await membersCall("POST", { username: shareName.trim() })) shareName = "";
  }

  async function removeMember(m: TripMember) {
    if (m.user_id === me) {
      if (!(await ask({ title: `Reise „${trip.name}“ verlassen?`, text: `Sie bleibt bei ${trip.owner_name} erhalten.`, ok: "Verlassen", danger: true }))) return;
      if (await membersCall("DELETE", undefined, `?user=${m.user_id}`)) location.href = "/";
      return;
    }
    if (!(await ask({ title: `${m.username} entfernen?`, text: `${m.username} kann die Reise danach nicht mehr sehen.`, ok: "Entfernen", danger: true }))) return;
    await membersCall("DELETE", undefined, `?user=${m.user_id}`);
  }

  // ── Aktionen ───────────────────────────────────────────────

  async function reverseName(lat: number, lon: number, fallback: string): Promise<string> {
    try {
      const res = await fetch(`/api/geocode/reverse?lat=${lat}&lon=${lon}`);
      const r = (await res.json()) as GeocodeResult | null;
      return r?.name || fallback;
    } catch {
      return fallback;
    }
  }

  function appendPlace(p: { name: string; lat: number; lon: number }) {
    const list = currentDrafts();
    list.push(draft({ ...p, kind: "stage" }));
    saveStops(list, list.length - 1);
  }

  async function appendAt(lat: number, lon: number) {
    const name = await reverseName(lat, lon, "Neuer Ort");
    appendPlace({ name, lat, lon });
  }

  function backToStart() {
    const first = stops[0];
    if (!first) return;
    appendPlace({ name: first.name, lat: first.lat, lon: first.lon });
  }

  async function insertStop(legIndex: number, lat: number, lon: number, kind: "stage" | "poi", knownName?: string) {
    const name = knownName ?? (await reverseName(lat, lon, kind === "poi" ? "Zwischenziel" : "Etappenziel"));
    const list = currentDrafts();
    list.splice(legIndex + 1, 0, draft({ name, lat, lon, kind }));
    saveStops(list, legIndex + 1);
  }

  function insertVia(legIndex: number, lat: number, lon: number) {
    const list = currentDrafts();
    list.splice(legIndex + 1, 0, draft({ name: "Wegpunkt", lat, lon, kind: "via" }));
    saveStops(list, null);
  }

  function moveStopTo(index: number, lat: number, lon: number) {
    const list = currentDrafts();
    list[index] = { ...list[index], lat, lon };
    const name = stops[index]?.kind === "via" ? "Wegpunkt" : `„${stops[index]?.name}“`;
    saveWithUndo(list, stops[index]?.id === selectedId ? index : null, `${name} verschoben`);
  }

  async function removeStop(index: number) {
    const s = stops[index];
    const q = stopDeleteAsk(s, countsAt(s.id));
    if (q && !(await ask(q))) return;
    const list = currentDrafts();
    list.splice(index, 1);
    saveWithUndo(list, null, s.kind === "via" ? "Wegpunkt gelöscht" : `„${s.name}“ gelöscht`);
  }

  /** Indizes der sichtbaren Orte (alles außer gezogenen Wegpunkten zwischen Start und Ziel) */
  const visibleIdx = $derived(
    stops.flatMap((s, i) => (s.kind === "via" && i !== 0 && i !== stops.length - 1 ? [] : [i])),
  );

  /**
   * Sichtbaren Ort von Position `from` an Position `to` (beide in visibleIdx) verschieben.
   * Gezogene Wegpunkte auf den Strecken, die sich dadurch ändern, fallen weg – sie würden
   * sonst die neue Route über die alte Straße zwingen.
   */
  function moveVisible(from: number, to: number) {
    if (to === from || to < 0 || to >= visibleIdx.length) return;
    // Jeder sichtbare Ort mit den Wegpunkten der Strecke zum nächsten Ort
    const all = currentDrafts();
    const groups = visibleIdx.map((start, k) => ({
      stop: all[start],
      vias: all.slice(start + 1, visibleIdx[k + 1] ?? all.length),
    }));
    const [moved] = groups.splice(from, 1);
    moved.vias = [];
    if (from > 0) groups[from - 1].vias = []; // Strecke zum verschobenen Ort gibt es nicht mehr
    if (to > 0) groups[to - 1].vias = [];     // Strecke, in die er eingefügt wird, ändert sich
    groups.splice(to, 0, moved);
    const list = groups.flatMap((g) => [g.stop, ...g.vias]);
    saveWithUndo(list, moved.stop.id === selectedId ? list.indexOf(moved.stop) : null, `„${moved.stop.name}“ verschoben`);
  }

  function moveStop(index: number, dir: -1 | 1) {
    const k = visibleIdx.indexOf(index);
    if (k >= 0) moveVisible(k, k + dir);
  }

  // ── Orte per Ziehen umsortieren (Maus und Finger) ──────────
  let drag = $state<{ from: number; to: number; pointerId: number } | null>(null);
  let dragScroller: HTMLElement | null = null;
  let dragY = 0;
  let dragFrame = 0;

  function startDrag(e: PointerEvent, from: number) {
    if (routeLocked || e.button > 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { from, to: from, pointerId: e.pointerId };
    dragScroller = (e.currentTarget as HTMLElement).closest(".sidebar");
    dragY = e.clientY;
    dragFrame = requestAnimationFrame(autoScroll);
  }

  function onDragMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    dragY = e.clientY;
    updateDropTarget();
  }

  /** Zielposition = Anzahl der (anderen) Orte, deren Mitte über dem Finger/Mauszeiger liegt */
  function updateDropTarget() {
    if (!drag) return;
    const items = [...document.querySelectorAll<HTMLElement>("ol.stops > li.stop")];
    let to = 0;
    items.forEach((el, k) => {
      if (k === drag!.from) return;
      const r = el.getBoundingClientRect();
      if (r.top + r.height / 2 < dragY) to++;
    });
    drag.to = to;
  }

  /** Am Rand der Liste mitscrollen, damit man auch weit entfernte Positionen erreicht */
  function autoScroll() {
    if (!drag) return;
    const el = dragScroller;
    if (el) {
      const r = el.getBoundingClientRect();
      const edge = 48;
      if (dragY < r.top + edge) el.scrollTop -= 10;
      else if (dragY > r.bottom - edge) el.scrollTop += 10;
      updateDropTarget();
    }
    dragFrame = requestAnimationFrame(autoScroll);
  }

  function endDrag(e: PointerEvent, cancel = false) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    cancelAnimationFrame(dragFrame);
    const { from, to } = drag;
    drag = null;
    if (!cancel) moveVisible(from, to);
  }

  function removeAllVias() {
    saveWithUndo(currentDrafts().filter((s) => s.kind !== "via"), null, "Gezogene Wegpunkte entfernt");
  }

  // ── Handy: Karte und Routenplanung als zwei eigene Ansichten ───────

  /** Route bearbeiten (Karte und Ortsliste): standardmäßig gesperrt, damit nichts aus Versehen verrutscht */
  let editing = $state(false);
  /** Erklärung zum Bearbeiten, per ⓘ einblendbar */
  let editHelp = $state(false);
  /** Gesperrt für Umsortieren, Löschen und Verschieben: Bearbeiten aus, Berechnung läuft oder ohne Netz */
  const routeLocked = $derived(!editing || busy || isReadonly());

  /** Handy: welche Ansicht gerade zu sehen ist (am PC stehen beide nebeneinander) */
  let mobileView = $state<"route" | "map">("route");
  /** Handy: Startdatum, Autobahn/Maut und Summen aufgeklappt */
  let optsOpen = $state(false);

  /** Handy: zur Karte wechseln und den Ort dort zeigen */
  // ── Sehenswürdigkeiten ───────────────────────────────────

  function sightSaved(x: Sight) {
    localSeq++;
    const i = sights.findIndex((y) => y.id === x.id);
    sights = i < 0 ? [...sights, x] : sights.map((y) => (y.id === x.id ? x : y));
  }
  function sightRemoved(id: number) {
    localSeq++;
    sights = sights.filter((y) => y.id !== id);
  }
  /** Punkt für eine neue Sehenswürdigkeit auf der Karte setzen (Ort und eingegebener Name) */
  let sightPick = $state<{ stopId: number; title: string } | null>(null);
  function startSightPick(stopId: number, title: string) {
    const s = stops.find((x) => x.id === stopId);
    sightPick = { stopId, title };
    mobileView = "map";
    if (s) requestAnimationFrame(() => mapRef?.focusPoint(s.lat, s.lon, 13));
  }
  async function pickSightAt(lat: number, lon: number) {
    const p = sightPick;
    sightPick = null;
    if (!p) return;
    try {
      const res = await fetch(`/api/trips/${trip.id}/sights`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop_id: p.stopId, title: p.title || "Sehenswürdigkeit", address: "", lat, lon }),
      });
      if (!res.ok) {
        let msg = "Speichern fehlgeschlagen.";
        try { msg = (await res.json()).message ?? msg; } catch { /* kein JSON */ }
        showNotice(`⚠️ ${msg}`);
        return;
      }
      sightSaved((await res.json()) as Sight);
      showNotice(p.title ? `👀 „${p.title}“ gesetzt` : "👀 Sehenswürdigkeit gesetzt. Tipp in der Liste auf den Namen, um ihn zu ändern.");
    } catch {
      showNotice("⚠️ Keine Verbindung. Bitte später nochmal versuchen.");
    }
  }
  async function toggleSight(x: Sight) {
    sightSaved({ ...x, done: !x.done });
    try {
      const res = await fetch(`/api/trips/${trip.id}/sights/${x.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: !x.done }),
      });
      if (res.ok) sightSaved((await res.json()) as Sight);
      else sightSaved(x);
    } catch {
      sightSaved(x);
    }
  }
  /** Fenster mit Notiz und Bildern einer Sehenswürdigkeit; vom Pin auf der Karte aus geht es danach zur Karte zurück */
  let openSightId = $state<number | null>(null);
  let backToMap = false;
  function openSight(x: Sight) {
    backToMap = mobileView === "map";
    mobileView = "route";
    if (selectedId !== x.stop_id) selectedId = x.stop_id;
    openSightId = x.id;
  }
  function sightDetailClosed() {
    if (backToMap) mobileView = "map";
    backToMap = false;
  }
  function showSight(x: Sight) {
    backToMap = false;
    mobileView = "map";
    requestAnimationFrame(() => mapRef?.focusPoint(x.lat, x.lon, 15));
  }

  function showOnMap(id: number) {
    mobileView = "map";
    if (selectedId !== id) selectedId = id;
    requestAnimationFrame(() => mapRef?.focusStop(id));
  }

  /** Von „Was fehlt noch?“: Ort auswählen (Karte und Liste springen hin) */
  function jumpTo(id: number) {
    mobileView = "route";
    if (selectedId !== id) select(id);
    else document.getElementById(`stop-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function select(id: number) {
    selectedId = selectedId === id ? null : id;
    if (selectedId) {
      mapRef?.focusStop(id);
      setTimeout(() => document.getElementById(`stop-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 16);
    }
  }

  // ── Ortssuche ─────────────────────────────────────────────

  let query = $state("");
  let results = $state<GeocodeResult[]>([]);
  let searching = $state(false);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  function onSearchInput() {
    clearTimeout(searchTimer);
    const q = query.trim();
    if (q.length < 2) {
      results = [];
      return;
    }
    searchTimer = setTimeout(async () => {
      searching = true;
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
        results = res.ok ? await res.json() : [];
      } finally {
        searching = false;
      }
    }, 300);
  }

  function pickResult(r: GeocodeResult) {
    query = "";
    results = [];
    appendPlace(r);
  }

  /** Stand neu laden, damit die neu berechnete Route kommt */
  async function reloadState() {
    busy = true;
    localSeq++;
    try {
      const res = await fetch(`/api/trips/${trip.id}`);
      if (res.ok) applyState(await res.json());
    } finally {
      busy = false;
    }
  }

  /** Nur Etappenziele werden an der Unterkunft angefahren: mit Koordinaten ändert die Art die Route */
  // ── Anzeige-Helfer ────────────────────────────────────────

  function legBetween(i: number) {
    return route && route.legs.length === stops.length - 1 ? route.legs[i] : null;
  }

  /** Strecke vom Stopp i bis zum nächsten sichtbaren Stopp (Wegpunkte zusammengefasst) */
  function legToNextVisible(i: number): { distance: number; duration: number; color: string } | null {
    if (i >= stops.length - 1) return null;
    let distance = 0, duration = 0;
    let j = i;
    do {
      const l = legBetween(j);
      if (!l) return null;
      distance += l.distance;
      duration += l.duration;
      j++;
    } while (j < stops.length - 1 && stops[j].kind === "via");
    return { distance, duration, color: SESSION_COLORS[(plan.legColor[i] ?? 0) % SESSION_COLORS.length] };
  }

  function dayLabelFor(s: Stop): string {
    const d = plan.days.find((d) => d.type === "drive" && d.to === s);
    return d ? `Ende Tag ${d.dayNumber}` : "";
  }

  const viaCount = $derived(stops.filter((s) => s.kind === "via").length);
  const kindOptions: StopKind[] = ["stage", "poi", "via"];
</script>

<svelte:head>
  <title>{trip.name} – Roadtrip-Planer</title>
</svelte:head>

{#snippet tripOptions(t: { start_date: string | null; avoid_highways: unknown; avoid_tolls: unknown }, set: (f: Record<string, unknown>) => void)}
  <label class="opt">
    Start
    <input
      type="date"
      value={t.start_date}
      onchange={(e) => set({ start_date: e.currentTarget.value })}
    />
  </label>
  <label class="opt check">
    <input
      type="checkbox"
      checked={Boolean(t.avoid_highways)}
      disabled={busy}
      onchange={(e) => set({ avoid_highways: e.currentTarget.checked })}
    />
    Autobahn meiden
  </label>
  <label class="opt check">
    <input
      type="checkbox"
      checked={Boolean(t.avoid_tolls)}
      disabled={busy}
      onchange={(e) => set({ avoid_tolls: e.currentTarget.checked })}
    />
    Maut meiden
  </label>
  <a class="opt snap-link" href="/trip/{trip.id}/snapshots">🕓 Zwischenstände</a>

  <div class="stats">
    {#if route}
      <span><strong>{fmtKm(plan.distance)}</strong></span>
      <span><strong>{fmtDuration(plan.duration)}</strong> Fahrzeit</span>
      {#if route.tolls?.distance || tollCost}
        <span class="toll-stat" title={tollTitle}>
          {#if route.tolls?.distance}<strong>{fmtKm(route.tolls.distance)}</strong>{" "}{/if}Maut{#if tollCost}{" · "}<a href="/trip/{trip.id}/summary#maut">ca. <strong>{fmtEuro(tollCost.total)}</strong>{tollCost.incomplete ? "+" : ""}</a>{/if}<BetaBadge />
        </span>
      {/if}
    {/if}
    <span><strong>{plan.driveDays}</strong> Fahrtage</span>
    {#if plan.restDays}<span><strong>{plan.restDays}</strong> Erkundungstag{plan.restDays > 1 ? "e" : ""}</span>{/if}
  </div>
{/snippet}

<div class="page">
  <header class="top no-print">
    <a href="/" class="back"><span class="back-logo"><Logo size={24} /></span>← Meine Reisen</a>
    <input
      class="trip-name"
      value={trip.name}
      onchange={(e) => patchTrip({ name: e.currentTarget.value })}
      aria-label="Name der Reise"
    />
    <div class="share-wrap">
      <button class="share-btn" onclick={toggleShare} aria-haspopup="dialog">👥 Teilen</button>
    </div>
    <a class="summary-link tabbar-dup" href="/trip/{trip.id}/summary">📅 Tagesübersicht</a>
    <a class="summary-link tabbar-dup" href="/trip/{trip.id}/bookings">🎫 Buchungen</a>
    <a class="summary-link tabbar-dup" href="/trip/{trip.id}/costs">💶 Kosten</a>
    <a class="summary-link tabbar-dup" href="/trip/{trip.id}/notes">📝 Notizen</a>
  </header>

  <!-- Handy: Einstellungen in einer Zeile, damit die Karte Platz hat -->
  <button type="button" class="opts-toggle no-print" aria-haspopup="dialog" onclick={openOpts}>
    <span>{[trip.start_date ? `Start ${trip.start_date.split("-").reverse().join(".")}` : "Kein Startdatum", route ? fmtKm(plan.distance) : "", route ? fmtDuration(plan.duration) : ""].filter(Boolean).join(" · ")}</span>
    <span class="opts-more">⚙️ Einstellungen</span>
  </button>
  <!-- PC: in der Seite; Handy: im Popup „Reise-Einstellungen“ -->
  <section class="options no-print">{@render tripOptions(trip, patchTrip)}</section>

  <!-- Auf Papier: die Orte als Liste statt Karte und Bearbeitung -->
  <section class="print-only print-plan">
    <h1>{trip.name}</h1>
    <p class="print-sub">
      {[
        trip.start_date ? `Start ${trip.start_date.split("-").reverse().join(".")}` : "",
        `${plan.driveDays} Fahrtage`,
        plan.restDays ? `${plan.restDays} Erkundungstag${plan.restDays > 1 ? "e" : ""}` : "",
        route ? `${fmtKm(plan.distance)}, ${fmtDuration(plan.duration)} Fahrzeit` : "",
      ].filter(Boolean).join(" · ")}
    </p>
    <table>
      <thead><tr><th>Ort</th><th>Art</th><th>Tag</th><th>Unterkunft</th><th>Notizen</th><th class="num">bis zum nächsten</th></tr></thead>
      <tbody>
        {#each visibleIdx as i (stops[i].id)}
          {@const s = stops[i]}
          {@const leg = legToNextVisible(i)}
          <tr>
            <td><strong>{s.name}</strong></td>
            <td>{KIND_LABEL[s.kind]}</td>
            <td>{dayLabelFor(s)}{#if s.rest_days}{" · "}+{s.rest_days} Erk.{/if}</td>
            <td>{#if s.lodging_name || s.lodging_address}{s.lodging_name}{#if s.lodging_address}<br />{s.lodging_address}{/if}{/if}</td>
            <td class="notes">{s.notes}{#if s.rest_notes}{s.notes ? " · " : ""}{s.rest_notes}{/if}</td>
            <td class="num">{leg ? `${fmtKm(leg.distance)} · ${fmtDuration(leg.duration)}` : ""}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>

  {#if routeError}
    <p class="alert error">⚠️ {routeError}</p>
  {/if}
  {#if route?.warning}
    <p class="alert warn">ℹ️ {route.warning}</p>
  {/if}
  {#if saveError}
    <p class="alert error">{saveError}</p>
  {/if}
  {#if notice}
    <p class="alert info">{notice}</p>
  {/if}

  <!-- Handy: zwischen Routenplanung und Karte umschalten -->
  <div class="view-switch no-print" role="tablist" aria-label="Ansicht">
    <button type="button" role="tab" aria-selected={mobileView === "route"} class:active={mobileView === "route"} onclick={() => (mobileView = "route")}>
      📋 Route <span class="view-count">{visibleIdx.length} Orte</span>
    </button>
    <button type="button" role="tab" aria-selected={mobileView === "map"} class:active={mobileView === "map"} onclick={() => (mobileView = "map")}>
      🗺️ Karte
    </button>
  </div>

  <div class="main no-print" class:show-map={mobileView === "map"}>
    <!-- ── Stopp-Liste ───────────────────────────── -->
    <aside class="sidebar">
      <GapsCard tripId={trip.id} {stops} {plan} {bookings} startDate={trip.start_date} onJump={jumpTo} />
      <div class="search">
        <input
          type="search"
          placeholder={stops.length === 0 ? "Startort suchen, z.B. Ulm" : "Nächsten Ort hinzufügen…"}
          bind:value={query}
          oninput={onSearchInput}
          disabled={busy}
        />
        {#if results.length || searching}
          <ul class="results">
            {#if searching && !results.length}<li class="muted">Suche…</li>{/if}
            {#each results as r}
              <li><button onclick={() => pickResult(r)}>{r.label}</button></li>
            {/each}
          </ul>
        {/if}
      </div>

      {#if stops.length > 1 && !isReadonly()}
        <div class="edit-bar" class:on={editing}>
          <span class="edit-bar-label">
            {editing ? "Reihenfolge und Orte änderbar" : "🔒 Route gesperrt"}
            <button type="button" class="info-btn" aria-expanded={editHelp} aria-label="Wie bearbeite ich die Route?"
              onclick={() => (editHelp = !editHelp)}>ⓘ</button>
          </span>
          <button type="button" class="edit-toggle-btn" aria-pressed={editing} onclick={() => (editing = !editing)}>
            {editing ? "✓ Fertig" : "✏️ Route bearbeiten"}
          </button>
        </div>
        {#if editHelp}
          <p class="hint">
            Mit „✏️ Route bearbeiten“ (oder dem Stift auf der Karte) lässt sich die Route ändern: Orte mit ⠿ ziehen
            oder mit ↑ ↓ umsortieren. Auf der Karte auf die Strecke tippen, um ein Etappen- oder Zwischenziel
            einzufügen, oder die Strecke ziehen (am Handy: antippen, „Strecke verlegen“), um sie über eine andere
            Straße zu führen. „✓ Fertig“ sperrt wieder.
          </p>
        {/if}
      {/if}

      <ol class="stops">
        {#each stops as s, i (s.id)}
          {@const isFirst = i === 0}
          {@const isLast = i === stops.length - 1 && stops.length > 1}
          {#if s.kind === "via" && !isFirst && !isLast}
            <li class="via-row">
              <span>• Wegpunkt (gezogen)</span>
              {#if !routeLocked}<button class="icon" title="Entfernen" onclick={() => removeStop(i)}>✕</button>{/if}
            </li>
          {:else}
            {@const vk = visibleIdx.indexOf(i)}
            <li
              id="stop-{s.id}"
              class="stop"
              class:poi={s.kind === "poi" && !isFirst && !isLast}
              class:selected={s.id === selectedId}
              class:dragging={drag?.from === vk}
              class:drop-above={drag && drag.to !== drag.from && drag.to === vk - (vk > drag.from ? 1 : 0) && vk <= drag.from}
              class:drop-below={drag && drag.to !== drag.from && drag.to === vk && vk > drag.from}
            >
              <div class="stop-head">
                {#if !routeLocked}
                <span
                  class="drag-handle"
                  class:disabled={visibleIdx.length < 2}
                  title="Ziehen, um die Reihenfolge zu ändern"
                  role="button"
                  tabindex="-1"
                  aria-label="Verschieben"
                  onpointerdown={(e) => visibleIdx.length > 1 && startDrag(e, vk)}
                  onpointermove={onDragMove}
                  onpointerup={(e) => endDrag(e)}
                  onpointercancel={(e) => endDrag(e, true)}
                  >⠿</span
                >
                {/if}
                <button class="stop-title" onclick={() => select(s.id)}>
                  <span class="stop-icon">{isFirst ? "🚩" : isLast ? "🏁" : s.kind === "poi" ? "📍" : "🏨"}</span>
                  <span class="stop-name">{s.name || "Ort"}</span>
                  <span class="stop-sub">
                    {isFirst ? "Start" : isLast ? "Ziel" : KIND_LABEL[s.kind]}
                    {#if s.kind === "stage" && !isFirst}· {dayLabelFor(s)}{/if}
                    {#if s.kind === "stage" && s.rest_days > 0 && !isLast}· +{s.rest_days} Erkundungstag{s.rest_days > 1 ? "e" : ""}{/if}
                    {#if arrivalAt.has(s.id)}· an ca. {fmtClock(arrivalAt.get(s.id)!)}{/if}
                    {#if s.depart_time && !isLast && (isFirst || s.kind === "stage")}· ab {s.depart_time}{#if s.break_minutes}{" "}({fmtBreak(s.break_minutes)} Pause){/if}{/if}
                    {#if s.kind === "poi" && s.visit_minutes > 0}· {fmtBreak(s.visit_minutes)} Besichtigung{/if}
                    {#if s.notes}· 📝{/if}
                    {#if countsAt(s.id).total}· 🎫 {countsAt(s.id).total}{/if}
                    {#if sightsOf(sights, s.id).length}· 👀 {sightsOf(sights, s.id).filter((x) => x.done).length}/{sightsOf(sights, s.id).length}{/if}
                  </span>
                </button>
                {#if !routeLocked}
                <div class="stop-actions">
                  <button class="icon" title="Nach oben" disabled={vk === 0} onclick={() => moveStop(i, -1)}>↑</button>
                  <button class="icon" title="Nach unten" disabled={vk === visibleIdx.length - 1} onclick={() => moveStop(i, 1)}>↓</button>
                  <button class="icon" title="Löschen" onclick={() => removeStop(i)}>✕</button>
                </div>
                {/if}
              </div>

              {#if s.id === selectedId}
                <div class="stop-view">
                  {#if s.notes}<p class="stop-notes">📝 {s.notes}</p>{/if}
                  {#if s.kind === "stage" && s.rest_days > 0 && s.rest_notes}<p class="stop-notes">🧭 {s.rest_notes}</p>{/if}
                  {#if s.kind === "stage" && !isFirst && !isLast}
                    <div class="lodging-line">
                      <a class="lodging-link" class:missing={!lodgingLine(s)} href={lodgingHref(trip.id, s.id)}>
                        🛏️ {lodgingLine(s) || "Unterkunft eintragen"} →
                      </a>
                      {#if s.lodging_ztl && !s.lodging_ztl_reported}
                        <span class="ztl-warn" title="ZTL: Kennzeichen noch nicht ans Hotel gemeldet" aria-label="ZTL: Kennzeichen noch nicht ans Hotel gemeldet">🚫 ZTL</span>
                      {/if}
                      {#if lodgingNavUrl(s)}
                        <a class="nav-btn" href={lodgingNavUrl(s)} target="_blank" rel="noopener"
                          title="Google Maps: Route vom aktuellen Standort zur Unterkunft">🚘 Navigieren</a>
                      {/if}
                    </div>
                  {/if}
                  {#if sightsOn && s.kind !== "via"}
                    <StopSights tripId={trip.id} stop={s} {sights} readonly={isReadonly()}
                      onSaved={sightSaved} onRemoved={sightRemoved} onPickOnMap={(t) => startSightPick(s.id, t)} onShow={showSight}
                      extrasOn={sightExtrasOn} filesOn={sightFilesOn} files={tickets} onFileAdded={ticketAdded}
                      onFileRemoved={(id) => { localSeq++; tickets = tickets.filter((x) => x.id !== id); }}
                      bind:openId={openSightId} onDetailClosed={sightDetailClosed} />
                  {/if}
                  <div class="stop-view-actions">
                    <a class="bookings-link" href="/trip/{trip.id}/bookings{countsAt(s.id).total ? `?stop=${s.id}` : ''}">
                      🎫 {bookingCountLabel(countsAt(s.id)) || "Buchungen"} →
                    </a>
                    <button type="button" class="map-only-btn" onclick={() => showOnMap(s.id)}>🗺️ Auf der Karte</button>
                    <button type="button" class="edit-stop-btn" disabled={isReadonly()} onclick={() => openStopSheet(s)}>✏️ Bearbeiten</button>
                  </div>
                </div>
              {/if}
            </li>
          {/if}

          {#if !(s.kind === "via" && !isFirst && !isLast)}
            {@const leg = legToNextVisible(i)}
            {#if leg}
              <li class="leg" style="--c:{leg.color}">
                <span class="leg-line"></span>
                {fmtKm(leg.distance)} · {fmtDuration(leg.duration)} (Fahrzeit)
              </li>
            {/if}
          {/if}
        {/each}
      </ol>

      <div class="list-actions">
        {#if stops.length >= 2 && (stops[0].lat !== stops[stops.length - 1].lat || stops[0].lon !== stops[stops.length - 1].lon)}
          <button onclick={backToStart} disabled={routeLocked}>↩ Zurück zum Start ({stops[0].name})</button>
        {/if}
        {#if viaCount > 0}
          <button onclick={removeAllVias} disabled={routeLocked}>Gezogene Wegpunkte entfernen ({viaCount})</button>
        {/if}
        {#if stops.length}
          <button onclick={() => mapRef?.fitAll()}>Ganze Strecke zeigen</button>
        {/if}
      </div>
      <!-- Handy: Gesamtstrecke am Ende der Ortsliste -->
      {#if stops.length > 1}
        <section class="sheet-only sheet-strip">
          <h2>Gesamtstrecke</h2>
          <RouteStrip {stops} {route} {plan} {selectedId} onSelect={select} mobileVertical />
        </section>
      {/if}
    </aside>

    <!-- ── Karte ────────────────────────────────── -->
    <div class="map-col">
      <TripMap
        bind:this={mapRef}
        {stops}
        {route}
        {bookings}
        {sights}
        sightPick={sightPick ? (sightPick.title ? `„${sightPick.title}“ bei ${stops.find((x) => x.id === sightPick!.stopId)?.name ?? "Ort"}` : `Sehenswürdigkeit bei ${stops.find((x) => x.id === sightPick!.stopId)?.name ?? "Ort"}`) : null}
        onPickSight={pickSightAt}
        onCancelPick={() => { sightPick = null; mobileView = "route"; }}
        onToggleSight={toggleSight}
        onOpenSight={openSight}
        legColor={plan.legColor}
        readonly={isReadonly()}
        bind:editing
        {selectedId}
        {busy}
        onSelect={select}
        onMoveStop={moveStopTo}
        onInsertVia={insertVia}
        onInsertStop={insertStop}
        onAppendStop={appendAt}
        onRemoveVia={removeStop}
      />
    </div>
  </div>

  <!-- ── Schematische Gesamtstrecke ───────────────── -->
  <section class="card strip-card no-print">
    <h2>Gesamtstrecke</h2>
    <RouteStrip {stops} {route} {plan} {selectedId} onSelect={select} />
  </section>
</div>


{#if shareOpen}
  <EditSheet title="👥 Wer plant mit?" closeLabel="✓ Fertig" onClose={() => (shareOpen = false)}>
    <div class="share-panel">
    <ul class="members">
      {#each members as m (m.user_id)}
        <li>
          <span>{m.username}{m.user_id === me ? " (du)" : ""}</span>
          {#if m.is_owner}
            <span class="role">Besitzer</span>
          {:else if isOwner || m.user_id === me}
            <button class="link" onclick={() => removeMember(m)}>{m.user_id === me ? "Verlassen" : "Entfernen"}</button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if isOwner}
      <form class="share-form" data-enter-submit onsubmit={addMember}>
        <input bind:value={shareName} placeholder="Benutzername" aria-label="Benutzername" autocapitalize="none" autocomplete="off" spellcheck="false" />
        <button type="submit">Hinzufügen</button>
      </form>
      <p class="share-hint">Über den Benutzernamen: die Person muss schon registriert sein. Danach sieht sie die Reise in ihrer Liste und kann mitplanen.</p>
      <InviteLink tripId={trip.id} />
    {/if}
    {#if shareError}<p class="share-error">{shareError}</p>{/if}
    </div>
  </EditSheet>
{/if}

{#if optsOpen && optsDraft}
  <EditSheet title="⚙️ Reise-Einstellungen" dirty={Object.keys(optsChanges).length > 0} askText="Änderungen verwerfen?" onClose={closeOpts} footer={optsFooter}>
    {#if optsError}<p class="sheet-error" role="alert">⚠️ {optsError}</p>{/if}
    <div class="options in-sheet">{@render tripOptions(optsDraft!, (f) => optsDraft && (optsDraft = { ...optsDraft, ...f }))}</div>
  </EditSheet>
{/if}

{#if editStop && stopDraft}
  {@const s = stopDraft}
  {@const ei = stops.findIndex((x) => x.id === editStop.id)}
  {@const isFirst = ei === 0}
  {@const isLast = ei === stops.length - 1 && stops.length > 1}
  <EditSheet title="✏️ Du bearbeitest: {editStop.name || 'Ort'}" dirty={stopDirty} askText="Änderungen verwerfen?" onClose={closeStopSheet} footer={stopFooter}>
    {#if stopError}<p class="sheet-error" role="alert">⚠️ {stopError}</p>{/if}
    <div class="stop-edit">
      <label>
        Name
        <input value={s.name} onchange={(e) => editStopDraft({ name: e.currentTarget.value })} />
      </label>
      {#if s.kind !== "via"}
        <div class="exact-point">
          <label>
            Genauer Zielpunkt (Adresse)
            <input
              type="search"
              placeholder="Straße mit Hausnummer, Parkplatz, Sehenswürdigkeit…"
              autocomplete="off"
              bind:value={exactQuery}
              oninput={onExactInput}
            />
          </label>
          {#if exactResults.length || exactSearching}
            <ul class="results exact-results">
              {#if exactSearching && !exactResults.length}<li class="muted">Suche…</li>{/if}
              {#each exactResults as r}
                <li><button type="button" onpointerdown={(e) => e.preventDefault()} onmousedown={(e) => e.preventDefault()} onclick={() => pickExact(r)}>{r.label}</button></li>
              {/each}
            </ul>
          {:else if exactQuery.trim().length >= 2 && !exactSearching}
            <p class="exact-hint">Nichts gefunden. Versuch es mit Straße und Ort.</p>
          {/if}
          {#if exactPoint}
            {@const move = pointMove(editStop, exactPoint)}
            <p class="exact-picked" class:far={move.far}>
              <span>📍 Neu: <strong>{exactPoint.label}</strong><br /><small>{move.text}{move.far ? ". Ist das der richtige Ort?" : ""}</small></span>
              <button type="button" class="time-clear" aria-label="Neuen Zielpunkt verwerfen" onclick={() => (exactPoint = null)}>✕</button>
            </p>
            <p class="exact-hint">Beim Speichern wird die Route dorthin neu berechnet. Der Name „{s.name}“ bleibt.</p>
          {:else if !exactQuery.trim()}
            <p class="exact-hint">Freiwillig. Sonst liegt der Punkt dort, wo du den Ort gesucht oder hingezogen hast.</p>
          {/if}
        </div>
      {/if}
      {#if !isFirst && !isLast}
        <label>
          Art
          <select value={s.kind} onchange={(e) => editStopDraft({ kind: e.currentTarget.value as StopKind })}>
            {#each kindOptions as k}
              <option value={k}>{KIND_LABEL[k]}{k === "stage" ? " (Übernachtung)" : k === "poi" ? " (Sehenswürdigkeit)" : " (nur Routing)"}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if s.kind === "poi" && !isFirst && !isLast}
        <label>
          Aufenthalt (Minuten)
          <input
            type="number" min="0" step="15" inputmode="numeric"
            value={s.visit_minutes}
            onchange={(e) => editStopDraft({ visit_minutes: Number(e.currentTarget.value) })}
          />
        </label>
      {/if}
      <label>
        Notizen
        <textarea
          rows="4"
          placeholder={s.kind === "poi" ? "Was willst du dir anschauen? Parken, Eintritt…" : "Check-in, Parken, Tipps…"}
          value={s.notes}
          onchange={(e) => editStopDraft({ notes: e.currentTarget.value })}
        ></textarea>
      </label>
      {#if s.kind === "stage" && !isLast}
        <label>
          Erkundungstage hier
          <input
            type="number" min="0" max="30" inputmode="numeric"
            value={s.rest_days}
            onchange={(e) => editStopDraft({ rest_days: Number(e.currentTarget.value) })}
          />
        </label>
        {#if s.rest_days > 0}
          <label>
            Programm an den Erkundungstagen
            <textarea
              rows="3"
              placeholder="z.B. Altstadt anschauen, Ötzi-Museum…"
              value={s.rest_notes}
              onchange={(e) => editStopDraft({ rest_notes: e.currentTarget.value })}
            ></textarea>
          </label>
        {/if}
      {/if}
      {#if "depart_time" in s && (isFirst || (s.kind === "stage" && !isLast))}
        {@const driveDay = plan.days.find((d): d is DriveDay => d.type === "drive" && d.from.id === editStop.id)}
        {@const departAt = clockMinutes(s.depart_time)}
        <div class="day-times">
          <label>
            {s.kind === "stage" && s.rest_days > 0 && !isFirst ? "Abfahrt nach den Erkundungstagen" : "Abfahrt hier"}
            <span class="time-row">
              <input type="time" value={s.depart_time ?? ""} onchange={(e) => editStopDraft({ depart_time: e.currentTarget.value })} />
              {#if s.depart_time}
                <button type="button" class="time-clear" aria-label="Abfahrt entfernen" onclick={() => editStopDraft({ depart_time: "" })}>✕</button>
              {/if}
            </span>
          </label>
          <label>
            <span>Pausen unterwegs (Minuten, ungefähr){#if s.break_minutes}{" "}<span class="break-echo">({fmtBreak(s.break_minutes)} Pause)</span>{/if}</span>
            <input
              type="number" min="0" step="15" inputmode="numeric"
              value={s.break_minutes ?? 0}
              onchange={(e) => editStopDraft({ break_minutes: Number(e.currentTarget.value) })}
            />
          </label>
          {#if departAt !== null && driveDay && route}
            <p class="arrival-hint">
              🏁 Ankunft in {driveDay.to.name} ca. <strong>{fmtClock(arrivalMinutes(departAt, driveDay.duration, driveDay.visitMinutes, Math.max(0, s.break_minutes || 0)))}</strong>
              <br /><small>{fmtDuration(driveDay.duration)} Fahrt{#if driveDay.visitMinutes}{" + "}{fmtDuration(driveDay.visitMinutes * 60)} Aufenthalt{/if}{#if s.break_minutes}{" + "}{fmtBreak(s.break_minutes)} Pause{/if}</small>
            </p>
          {:else}
            <p class="arrival-hint muted-hint">Freiwillig. Mit Abfahrt zeigt die Tagesübersicht die ungefähre Ankunft am Abend.</p>
          {/if}
        </div>
      {/if}
    </div>
  </EditSheet>
{/if}

{#snippet stopFooter(close: () => void, typing: boolean)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  <button type="button" class="foot-btn primary" disabled={(!stopDirty && !typing) || savingStop} onclick={saveStopSheet}>Speichern</button>
{/snippet}
{#snippet optsFooter(close: () => void, typing: boolean)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  <button type="button" class="foot-btn primary" disabled={(!Object.keys(optsChanges).length && !typing) || busy} onclick={saveOpts}>Speichern</button>
{/snippet}

<style>
  :global(*, *::before, *::after) {
    box-sizing: border-box;
  }
  .sheet-error {
    margin: 0 0 0.6rem;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
  }
  :global(body) {
    margin: 0;
    font-family: system-ui, -apple-system, sans-serif;
    background: var(--bg);
    color: var(--text);
  }

  .page {
    max-width: 1500px;
    margin: 0 auto;
    padding: 1rem 1.25rem 2rem;
  }

  .top {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin-bottom: 0.75rem;
  }
  .back,
  .summary-link {
    color: var(--link);
    text-decoration: none;
    font-size: 0.9rem;
    white-space: nowrap;
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  /* Narrow phones: the trip name needs the room */
  @media (max-width: 420px) {
    .back-logo {
      display: none;
    }
  }
  .summary-link {
    margin-left: auto;
    background: var(--accent);
    color: var(--on-accent);
    padding: 0.45rem 0.9rem;
    border-radius: var(--radius);
    font-weight: 600;
  }
  .summary-link:hover {
    background: var(--accent-strong);
  }
  .trip-name {
    flex: 1;
    min-width: 0;
    font-size: 1.4rem;
    font-weight: 800;
    color: var(--heading);
    border: 1px solid transparent;
    background: transparent;
    border-radius: var(--radius);
    padding: 0.2rem 0.4rem;
  }
  .trip-name:hover,
  .trip-name:focus {
    border-color: var(--border-strong);
    background: var(--surface);
    outline: none;
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1.25rem;
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 0.6rem 1rem;
    margin-bottom: 0.75rem;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
    font-size: 0.9rem;
  }
  .options.in-sheet {
    flex-direction: column;
    align-items: stretch;
    gap: 0.8rem;
    padding: 0;
    margin: 0;
    background: none;
    box-shadow: none;
  }
  .options.in-sheet .stats {
    margin-left: 0;
  }
  .opt {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .snap-link {
    color: var(--link);
    text-decoration: none;
    white-space: nowrap;
  }
  .opt input[type="date"] {
    padding: 0.25rem 0.4rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
  }
  .stats {
    margin-left: auto;
    display: flex;
    gap: 1rem;
    color: var(--text-2);
  }
  .stats strong {
    color: var(--text);
  }

  .alert {
    border-radius: var(--radius);
    padding: 0.5rem 0.8rem;
    font-size: 0.9rem;
    margin: 0 0 0.75rem;
  }
  .alert.error {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .alert.warn {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .toll-stat {
    cursor: help;
  }
  .toll-stat a {
    color: inherit;
    text-decoration: underline dotted;
  }
  .alert.info {
    background: var(--accent-soft);
    color: var(--heading);
  }

  .share-wrap {
    position: relative;
    margin-left: auto;
  }
  .share-wrap + .summary-link {
    margin-left: 0;
  }
  .share-btn {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    border-radius: var(--radius);
    padding: 0.45rem 0.8rem;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
    white-space: nowrap;
  }
  /* im Popup „Wer plant mit?“ */
  .share-panel {
    font-size: 0.95rem;
  }
  .members {
    list-style: none;
    margin: 0 0 0.6rem;
    padding: 0;
  }
  .members li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.25rem 0;
    border-bottom: 1px solid var(--border);
  }
  .role {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .link {
    border: none;
    background: none;
    color: var(--danger);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
    padding: 0;
  }
  .share-form {
    display: flex;
    gap: 0.4rem;
  }
  .share-form input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    padding: 0.35rem 0.5rem;
    font: inherit;
  }
  .share-form button {
    border: none;
    background: var(--accent);
    color: var(--on-accent);
    border-radius: var(--radius-sm);
    padding: 0.35rem 0.7rem;
    font: inherit;
    cursor: pointer;
  }
  .share-hint {
    margin: 0.5rem 0 0;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .share-error {
    margin: 0.5rem 0 0;
    color: var(--danger);
    font-size: 0.85rem;
  }

  .main {
    display: grid;
    grid-template-columns: 380px 1fr;
    gap: 0.75rem;
    height: calc(100vh - 300px);
    min-height: 480px;
  }
  @media (max-width: 900px) {
    .main {
      grid-template-columns: 1fr;
      height: auto;
    }
    /* Karte zuerst: sonst liegt sie unter der ganzen Ortsliste */
    .map-col {
      order: -1;
      height: max(55vh, 360px); /* 360px = Mindesthöhe der Karte in TripMap */
    }
  }

  .sidebar {
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 0.75rem;
    overflow-y: auto;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
  }
  .map-col {
    min-height: 0;
  }

  .search {
    position: relative;
  }
  .search input {
    width: 100%;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    font-size: 0.95rem;
  }
  .search input:focus {
    outline: none;
    border-color: var(--accent);
  }
  .results {
    position: absolute;
    z-index: 2000;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    list-style: none;
    margin: 0;
    padding: 0.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
  }
  .results button {
    width: 100%;
    text-align: left;
    border: none;
    background: none;
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius-sm);
    font-size: 0.88rem;
    cursor: pointer;
  }
  .results button:hover {
    background: var(--accent-soft);
  }
  .muted {
    color: var(--faint);
    padding: 0.4rem 0.6rem;
    font-size: 0.85rem;
  }
  .hint {
    font-size: 0.78rem;
    color: var(--muted);
    margin: 0.5rem 0 0.75rem;
  }

  .stops {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .stop {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-2);
  }
  .stop.poi {
    margin-left: 1.25rem;
    border-color: var(--pink-border);
    background: var(--pink-soft);
  }
  .stop.selected {
    border-color: var(--warn-border);
    background: var(--warn-soft);
  }
  .stop-head {
    display: flex;
    align-items: center;
  }
  .edit-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    margin: 0.4rem 0;
    padding: 0.3rem 0.35rem 0.3rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-2);
    font-size: 0.85rem;
    color: var(--muted);
  }
  .edit-bar.on {
    border-color: var(--brand);
    color: var(--heading);
  }
  .edit-bar-label {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    white-space: nowrap;
  }
  .edit-bar .info-btn {
    border: none;
    background: none;
    color: var(--muted);
    font-size: 1.05rem;
    min-width: 36px;
    min-height: 36px;
    padding: 0;
    cursor: pointer;
  }
  .edit-bar .edit-toggle-btn {
    flex: none;
    min-height: 36px;
    border: 2px solid var(--brand);
    border-radius: 999px;
    background: var(--surface);
    color: var(--heading);
    font: inherit;
    font-weight: 600;
    padding: 0 0.8rem;
    cursor: pointer;
  }
  .edit-bar.on .edit-toggle-btn {
    background: var(--brand);
    color: var(--on-accent);
  }
  @media (pointer: coarse) {
    .edit-bar-label {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    white-space: nowrap;
  }
  .edit-bar .info-btn {
    border: none;
    background: none;
    color: var(--muted);
    font-size: 1.05rem;
    min-width: 36px;
    min-height: 36px;
    padding: 0;
    cursor: pointer;
  }
  .edit-bar .edit-toggle-btn {
      min-height: 44px;
      font-size: 1rem;
    }
  }
  .drag-handle {
    align-self: stretch;
    display: flex;
    align-items: center;
    padding: 0 0.15rem 0 0.4rem;
    color: var(--faint);
    font-size: 1.1rem;
    cursor: grab;
    touch-action: none; /* sonst scrollt der Finger die Seite statt zu ziehen */
    user-select: none;
  }
  .drag-handle:hover {
    color: var(--text-2);
  }
  .drag-handle.disabled {
    opacity: 0.35;
    cursor: default;
    pointer-events: none;
  }
  .stop.dragging {
    opacity: 0.5;
    border-style: dashed;
  }
  .stop.dragging .drag-handle {
    cursor: grabbing;
  }
  .stop.drop-above {
    box-shadow: 0 -3px 0 0 var(--accent);
  }
  .stop.drop-below {
    box-shadow: 0 3px 0 0 var(--accent);
  }
  .stop-title {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 0.5rem;
    text-align: left;
    background: none;
    border: none;
    padding: 0.5rem 0.6rem;
    cursor: pointer;
    font: inherit;
  }
  .stop-icon {
    grid-row: span 2;
    font-size: 1.2rem;
    align-self: center;
  }
  /* ganzer Name, darf umbrechen */
  .stop-name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .stop-sub {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .stop-actions {
    display: flex;
    padding-right: 0.3rem;
  }
  .icon {
    border: none;
    background: none;
    color: var(--muted);
    cursor: pointer;
    padding: 0.25rem 0.35rem;
    border-radius: 4px;
    font-size: 0.85rem;
  }
  .icon:hover:not(:disabled) {
    background: var(--border);
    color: var(--text);
  }
  .icon:disabled {
    opacity: 0.35;
    cursor: default;
  }

  /* im Popup (EditSheet), das selbst Abstand hat */
  .exact-point {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .exact-results {
    top: 4.2rem;
    max-height: 16rem;
    overflow-y: auto;
  }
  .exact-hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--faint);
  }
  .exact-picked {
    margin: 0;
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    justify-content: space-between;
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    font-size: 0.88rem;
  }
  .exact-picked.far small {
    color: var(--danger, #b42318);
    font-weight: 600;
  }
  .stop-edit {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .foot-btn {
    flex: 1;
    min-height: var(--tap, 44px);
    padding: 0 1rem;
    border-radius: 8px;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .foot-btn.primary {
    border: none;
    background: var(--accent);
    color: var(--on-accent);
  }
  .foot-btn.cancel {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .foot-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  /* ausgewählter Ort in der Liste: lesen, Bearbeiten öffnet das Popup */
  .stop-view {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0 0.7rem 0.6rem;
  }
  .stop-notes {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-2);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .stop-view-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }
  .edit-stop-btn {
    min-height: var(--tap);
    padding: 0 1rem;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .edit-stop-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .lodging-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
  }
  .lodging-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 0.2rem;
    color: var(--link);
    font-size: 0.88rem;
    font-weight: 600;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .lodging-link.missing {
    color: var(--warn);
  }
  .lodging-line .nav-btn {
    align-self: center;
  }
  .ztl-warn {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--danger);
  }
  .nav-btn {
    align-self: flex-start;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--success-bg);
    border-radius: 999px;
    padding: 0.1rem 0.7rem;
    text-decoration: none;
  }
  .nav-btn:hover {
    background: var(--success-bg);
  }
  @media (pointer: coarse) {
    .nav-btn {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0 1rem;
      font-size: 0.95rem;
    }
  }
  .day-times {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--border);
  }
  .time-row {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .time-row input {
    flex: 1;
  }
  .time-clear {
    min-width: var(--tap, 44px);
    min-height: var(--tap, 44px);
    border: 1px solid var(--border);
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
  }
  .arrival-hint {
    margin: 0;
    font-size: 0.88rem;
    color: var(--text);
  }
  .arrival-hint small {
    color: var(--muted);
  }
  .break-echo {
    font-weight: 400;
    color: var(--muted);
  }
  .muted-hint {
    font-size: 0.78rem;
    color: var(--muted);
  }
  .stop-edit label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .stop-edit input,
  .stop-edit select,
  .stop-edit textarea {
    font: inherit;
    font-weight: 400;
    font-size: 0.88rem;
    color: var(--text);
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .stop-edit textarea {
    resize: vertical;
  }

  .via-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-left: 1.25rem;
    font-size: 0.75rem;
    color: var(--faint);
    padding: 0 0.3rem;
  }

  .leg {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    font-size: 0.75rem;
    color: var(--text-2);
    padding: 0.15rem 0 0.15rem 1.1rem;
    min-height: 28px;
  }
  .leg-line {
    width: 4px;
    align-self: stretch;
    border-radius: 2px;
    background: var(--c);
  }

  .list-actions {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin-top: 0.75rem;
  }
  .list-actions button {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    border-radius: var(--radius);
    padding: 0.45rem 0.7rem;
    font-size: 0.85rem;
    cursor: pointer;
    text-align: left;
  }
  .list-actions button:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .card {
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 0.75rem 1rem;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
  }
  .strip-card {
    margin-top: 0.75rem;
  }
  .strip-card h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--heading);
  }
  /* ── Handy: Kopfzeile in drei Reihen, Statistik umbrechen ── */
  @media (max-width: 700px) {
    .page {
      padding: 0.6rem 0.6rem 1.5rem;
    }
    .top {
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .share-wrap {
      order: 1;
    }
    .trip-name {
      order: 2;
      flex: 1 1 100%;
      font-size: 1.25rem;
    }
    .summary-link,
    .share-wrap + .summary-link {
      order: 3;
      flex: 1;
      margin-left: 0;
      text-align: center;
    }
    .options {
      padding: 0.6rem 0.75rem;
    }
    .stats {
      margin-left: 0;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
    }
    .stats > span {
      white-space: nowrap;
    }
  }

  /* ── Touch: größere Tippflächen, 16px in Eingaben (sonst zoomt iOS) ── */
  @media (pointer: coarse) {
    .trip-name,
    .opt input[type="date"],
    .search input,
    .share-form input,
    .stop-edit input,
    .stop-edit select,
    .stop-edit textarea {
      font-size: 16px;
    }
    .opt input[type="date"],
    .share-form input,
    .share-form button,
    .stop-edit input,
    .stop-edit select {
      min-height: 44px;
    }
    .opt.check input {
      width: 22px;
      height: 22px;
    }
    .opt.check {
      min-height: 44px;
    }
    .back,
    .summary-link,
    .share-btn {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .icon {
      min-width: 40px;
      min-height: 44px;
      font-size: 1rem;
    }
    .drag-handle {
      padding: 0 0.5rem 0 0.6rem;
      font-size: 1.3rem;
    }
    .link {
      font-size: 0.9rem;
      padding: 0.6rem 0.25rem;
    }
    .results button {
      padding: 0.75rem 0.6rem;
      font-size: 1rem;
    }
    .list-actions button {
      min-height: 44px;
      font-size: 0.95rem;
    }
  }
  /* ── Handy: Routenplanung und Karte als zwei Ansichten zum Umschalten ── */
  .view-switch,
  .map-only-btn,
  .sheet-only,
  .opts-toggle {
    display: none;
  }
  @media screen and (max-width: 760px) {
    .page {
      display: flex;
      flex-direction: column;
      /* bis zur Oberkante der Leiste unten (misst TripNav); 100dvh nur, bis gemessen ist */
      height: var(--tabbar-top, calc(100dvh - 56px - env(safe-area-inset-bottom)));
      padding-bottom: 0;
      overflow: hidden;
    }
    .view-switch {
      display: flex;
      gap: 0.25rem;
      margin: 0 0 0.4rem;
      padding: 0.2rem;
      border-radius: var(--radius);
      background: var(--border);
    }
    .view-switch button {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      min-height: var(--tap);
      border: none;
      border-radius: calc(var(--radius) - 2px);
      background: transparent;
      color: var(--text-2);
      font: inherit;
      font-size: 0.95rem;
      font-weight: 600;
      cursor: pointer;
    }
    .view-switch button.active {
      background: var(--surface);
      color: var(--text);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
    }
    .view-count {
      font-size: 0.8rem;
      font-weight: 400;
      color: var(--text-2);
    }
    .map-only-btn {
      display: inline-flex;
      align-items: center;
      min-height: var(--tap);
      padding: 0 0.8rem;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--surface);
      color: var(--text);
      font: inherit;
      font-size: 0.88rem;
      cursor: pointer;
    }
    .main {
      position: relative;
      display: block;
      flex: 1;
      height: auto;
      min-height: 0;
      margin: 0 -0.6rem;
    }
    /* Beide Ansichten füllen den Bereich; die andere ist unsichtbar, behält aber ihre Größe (Karte bleibt richtig gezeichnet) */
    .map-col,
    .sidebar {
      position: absolute;
      inset: 0;
      height: auto;
    }
    .map-col {
      visibility: hidden;
      pointer-events: none;
    }
    .main.show-map .map-col {
      visibility: visible;
      pointer-events: auto;
    }
    .main.show-map .sidebar {
      visibility: hidden;
      pointer-events: none;
    }
    .map-col :global(.map) {
      min-height: 0;
      border-radius: 0;
    }
    .sidebar {
      border-radius: 0;
      overscroll-behavior: contain;
    }
    .sheet-only {
      display: block;
    }
    .strip-card {
      display: none;
    }
    .top {
      flex-wrap: nowrap;
      margin-bottom: 0.3rem;
    }
    .top .trip-name {
      order: 0;
      flex: 1 1 6rem;
      min-width: 0;
      font-size: 1.05rem;
    }
    .top .share-wrap {
      order: 0;
    }
    .opts-toggle {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      min-height: var(--tap);
      margin: 0 0 0.4rem;
      padding: 0 0.75rem;
      border: none;
      border-radius: var(--radius);
      background: var(--surface);
      color: var(--text);
      font: inherit;
      font-size: 0.85rem;
      text-align: left;
      cursor: pointer;
    }
    .opts-more {
      color: var(--link);
      white-space: nowrap;
    }
    .options:not(.in-sheet) {
      display: none;
    }
    .sheet-strip h2 {
      font-size: 0.95rem;
      margin: 0.8rem 0 0.3rem;
    }
  }
  @media print {
    .page {
      height: auto;
      padding: 0;
    }
    .alert {
      display: none;
    }
    .print-plan h1 {
      font-size: 16pt;
      margin: 0;
    }
    .print-sub {
      margin: 0.15rem 0 0.6rem;
    }
    .print-plan table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5pt;
    }
    .print-plan th,
    .print-plan td {
      text-align: left;
      vertical-align: top;
      padding: 0.2rem 0.35rem;
      border-bottom: 1px solid var(--border);
    }
    .print-plan th {
      border-bottom: 1.5px solid #000;
    }
    .print-plan .num {
      text-align: right;
      white-space: nowrap;
    }
    .print-plan td:nth-child(3) {
      white-space: nowrap;
    }
    .print-plan td:nth-child(4) {
      width: 12em;
    }
  }  .bookings-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 0.2rem;
    color: var(--link);
    font-size: 0.88rem;
    font-weight: 600;
    text-decoration: none;
  }
</style>
