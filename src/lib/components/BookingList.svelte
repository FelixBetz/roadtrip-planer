<script lang="ts">
  /**
   * Alle Buchungen einer Reise (Seite „Buchungen“): anlegen mit Name und Reisetag, der Ort kommt aus
   * dem Tag (am Fahrtag umstellbar). Nach Tagen gruppiert; antippen zeigt den Stand (Lese-Ansicht),
   * erst „Bearbeiten“ öffnet das Formular. Neue Buchungen und fehlende Unterkünfte öffnen gleich das Formular.
   * Am Ankunftstag steht jeweils die Unterkunft des Etappenziels (gespeichert am Ort, siehe LodgingForm).
   * Jedes Feld speichert beim Verlassen; Löschen bietet kurz „Rückgängig“ an.
   */
  import type { Booking, BookingFile, BookingKind, BookingStatus, GeocodeResult, Stop } from "$lib/types.js";
  import TicketFiles from "./TicketFiles.svelte";
  import LodgingForm from "./LodgingForm.svelte";
  import FactList from "./FactList.svelte";
  import { bookingFacts, lodgingFacts } from "$lib/bookingFacts.js";
  import { fmtDayDate, isToday } from "$lib/plan.js";
  import { lodgingNavUrl } from "$lib/gmaps.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { openTickets } from "$lib/ticketViewer.svelte.js";
  import { bookingHash } from "$lib/push.js";
  import { onMount, tick } from "svelte";
  import { reveal, highlight } from "$lib/reveal.js";
  import EditSheet from "./EditSheet.svelte";
  import MailImport from "./MailImport.svelte";
  import { changedFields, hasChanges } from "$lib/draft.js";
  import { autogrow } from "$lib/autogrow.js";
  import { lodgingEntries, type LodgingEntry } from "$lib/lodgingEntries.js";
  import { ticketRestores, filesOf } from "$lib/tickets.js";
  import { restoreTickets } from "$lib/ticketRestore.js";
  import {
    BOOKING_KINDS, BOOKING_KIND_LABEL, BOOKING_KIND_ICON, BOOKING_STATUSES, BOOKING_STATUS_LABEL,
    groupByDay, restoreBody, shiftedBookings, shortDate, tripDays, bookingDay, type TripDay,
  } from "$lib/bookings.js";
  import { navUrl } from "$lib/gmaps.js";
  import { url as normalizeUrl } from "$lib/lodging.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";

  interface Props {
    tripId: number;
    stops: Stop[];
    startDate: string;
    /** Buchungen der Reise (oder gefiltert, z.B. nur eines Orts) */
    bookings: Booking[];
    readonly?: boolean;
    /** Tickets der Reise (oder nur dieser Buchungen) */
    tickets?: BookingFile[];
    /** gibt es einen Ticket-Speicher (BLOB_READ_WRITE_TOKEN)? */
    ticketsOn?: boolean;
    onTicketAdded?: (f: BookingFile) => void;
    onTicketRemoved?: (id: number) => void;
    /** gespeicherte Buchung (neu oder geändert) */
    onSaved: (b: Booking) => void;
    onRemoved: (id: number) => void;
    onError: (text: string) => void;
    /** nur die Unterkunft dieses Orts zeigen (Filter ?stop=); null = alle */
    onlyStop?: number | null;
    /** Unterkunft gespeichert: neuer Stand des Orts */
    onStopSaved?: (s: Stop) => void;
    /** Bestätigungen für Unterkünfte möglich (Datenbank mit setup-db) */
    lodgingFilesOn?: boolean;
    /** Formular zum Anlegen offen (Knopf „+ Buchung“ auf der Seite) */
    adding?: boolean;
  }
  let {
    tripId, stops, startDate, bookings, readonly = false, tickets = [], ticketsOn = false,
    onTicketAdded = () => {}, onTicketRemoved = () => {}, onSaved, onRemoved, onError,
    onlyStop = null, onStopSaved = () => {}, lodgingFilesOn = false, adding = $bindable(false),
  }: Props = $props();
  const ticketsOf = (id: number) => filesOf(tickets, { bookingId: id });
  const lodgingFiles = (stopId: number) => filesOf(tickets, { stopId });

  const days = $derived(tripDays(stops, startDate));
  const lodging = $derived(lodgingEntries(stops).filter((l) => onlyStop === null || l.stop.id === onlyStop));
  const groups = $derived(groupByDay(bookings, stops, startDate, lodging));
  /**
   * Popup zum Anlegen und Bearbeiten (EditSheet): ein einziges, das den Inhalt wechselt, damit „Zurück“
   * und der Verlauf stimmen (z.B. nach „Anlegen“ gleich weiter mit „Buchung bearbeiten“).
   */
  type Sheet =
    | { kind: "add"; step: "choose" | "manual" | "mail" }
    | { kind: "booking"; id: number }
    | { kind: "lodging"; stopId: number };
  let sheet = $state<Sheet | null>(null);
  /** Fehler, solange das Popup offen ist (die Meldung der Seite läge dahinter) */
  let sheetError = $state<string | null>(null);
  function fail(text: string) {
    onError(text);
    if (sheet) sheetError = text;
  }
  /**
   * Bearbeiten arbeitet auf einem Entwurf (Kopie beim Öffnen); „Speichern“ schickt nur die geänderten Felder,
   * „Abbrechen“ verwirft sie. Tickets: Löschen gilt sofort (mit „Rückgängig“), neue werden beim Verwerfen wieder entfernt.
   */
  let bStart: Booking | null = null;
  let bDraft = $state<Booking | null>(null);
  let sStart: Stop | null = null;
  let sDraft = $state<Stop | null>(null);
  /** in diesem Popup neu hochgeladene Tickets */
  let newTickets = $state<number[]>([]);
  const sheetChanges = $derived(
    bDraft && bStart ? changedFields(bStart, bDraft) : sDraft && sStart ? changedFields(sStart, sDraft) : {},
  );
  const sheetDirty = $derived(Object.keys(sheetChanges).length > 0 || newTickets.length > 0);

  function openSheet(s: Sheet, obj?: Booking | Stop) {
    sheetError = null;
    newTickets = [];
    bStart = bDraft = sStart = sDraft = null;
    if (s.kind === "booking") {
      const b = (obj as Booking | undefined) ?? bookings.find((x) => x.id === s.id);
      if (b) { bStart = $state.snapshot(b) as Booking; bDraft = { ...bStart }; }
    } else if (s.kind === "lodging") {
      const st = (obj as Stop | undefined) ?? lodging.find((l) => l.stop.id === s.stopId)?.stop;
      if (st) { sStart = $state.snapshot(st) as Stop; sDraft = { ...sStart }; }
    }
    sheet = s;
  }
  /** Feld im Entwurf ändern (im Popup) */
  function edit(b: Booking, fields: Partial<Booking>) {
    if (bDraft && bDraft.id === b.id) bDraft = { ...bDraft, ...fields };
    else patch(b, fields);
  }
  const editStop = (fields: Partial<Stop>) => { if (sDraft) sDraft = { ...sDraft, ...fields }; };
  const sheetTicketAdded = (f: BookingFile) => { newTickets = [...newTickets, f.id]; onTicketAdded(f); };

  let savingSheet = $state(false);
  /** letzte Feldänderung im Popup: Adressfelder übernehmen getippten Text erst kurz danach (PICK_GRACE_MS) */
  let lastChange = 0;
  async function saveSheet() {
    if (savingSheet) return;
    savingSheet = true;
    try {
      const wait = PICK_GRACE_MS + 100 - (Date.now() - lastChange);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (bDraft && Object.keys(sheetChanges).length) {
        const live = bookings.find((x) => x.id === bDraft!.id);
        if (!live || !(await patch(live, sheetChanges))) return;
      } else if (sDraft && Object.keys(sheetChanges).length) {
        if (!(await saveStop(sDraft.id, sheetChanges as Partial<Stop>))) return;
      }
      newTickets = [];
      closeSheet();
    } finally {
      savingSheet = false;
    }
  }
  async function saveStop(id: number, fields: Partial<Stop>): Promise<boolean> {
    try {
      const res = await fetch(`/api/trips/${tripId}/stops/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (res.ok) { onStopSaved((await res.json()) as Stop); return true; }
      fail(res.status === 404 ? "Dieser Ort wurde inzwischen von jemand anderem gelöscht. Bitte die Seite neu laden." : "Die Unterkunft konnte nicht gespeichert werden.");
    } catch {
      fail("Die Unterkunft konnte nicht gespeichert werden: keine Verbindung.");
    }
    return false;
  }
  /** Abbrechen, ✕, Esc, „Zurück“: Entwurf verwerfen, neue Tickets wieder entfernen */
  async function discardSheet() {
    const added = newTickets;
    newTickets = [];
    closeSheet();
    for (const id of added) {
      try {
        const res = await fetch(ticketUrl(tripId, id), { method: "DELETE" });
        if (res.ok || res.status === 404) onTicketRemoved(id);
      } catch { /* bleibt eingetragen */ }
    }
  }

  /** Popup zu; danach zum Eintrag scrollen und ihn kurz hervorheben */
  function closeSheet() {
    const s = sheet;
    sheet = null;
    sheetError = null;
    bStart = bDraft = sStart = sDraft = null;
    const id = s?.kind === "booking" ? `booking-${s.id}` : s?.kind === "lodging" ? `lodging-${s.stopId}` : lastAdded;
    lastAdded = null;
    if (id) tick().then(() => highlight(id));
  }
  /** aus der Mail angelegt: nach dem Schließen dorthin */
  let lastAdded: string | null = null;
  // „+ Buchung“ auf der Seite: Popup mit der Auswahl „von Hand“ oder „aus Mail“
  $effect(() => {
    if (!adding) return;
    adding = false;
    newTitle = "";
    openSheet({ kind: "add", step: "choose" });
  });
  const editId = $derived(sheet?.kind === "booking" ? sheet.id : null);
  const editLodging = $derived(sheet?.kind === "lodging" ? sheet.stopId : null);
  const sheetBooking = $derived(editId === null ? undefined : bookings.find((b) => b.id === editId));
  const sheetLodging = $derived(editLodging === null ? undefined : lodging.find((l) => l.stop.id === editLodging));

  /** aufgeklappte Unterkunft (Orts-ID) */
  let openLodging = $state<number | null>(null);
  function toggleLodging(l: LodgingEntry) {
    const opening = openLodging !== l.stop.id;
    openLodging = opening ? l.stop.id : null;
    if (!opening) return;
    show(`lodging-${l.stop.id}`);
    // fehlt die Unterkunft noch, gleich zum Eintragen
    if (!l.filled && !readonly) openSheet({ kind: "lodging", stopId: l.stop.id });
  }
  /** nach dem Aufklappen zum Eintrag scrollen */
  const show = (id: string) => tick().then(() => reveal(id));
  const lodgingSub = (l: LodgingEntry) =>
    [`${l.nights} ${l.nights === 1 ? "Nacht" : "Nächte"}`, l.stop.lodging_checkin && `Check-in ab ${l.stop.lodging_checkin}`]
      .filter(Boolean).join(" · ");
  // aus der Planung: …/bookings?stop=<id>#lodging-<id> klappt die Unterkunft auf
  // aus einer Erinnerung: #booking-<id> klappt die Buchung auf, #ticket-<id> zeigt dazu ihr Ticket
  onMount(() => {
    const h = bookingHash(location.hash);
    const b = h && bookings.find((x) => x.id === h.id);
    if (!h || !b) return;
    openId = b.id;
    show(`booking-${b.id}`);
    if (h.ticket) openTickets(tripId, ticketsOf(b.id), 0, b.title);
  });
  onMount(() => {
    const m = /^#lodging-(\d+)$/.exec(location.hash);
    if (!m) return;
    openLodging = Number(m[1]);
    show(`lodging-${m[1]}`);
    if (!readonly && lodging.some((l) => l.stop.id === openLodging && !l.filled)) openSheet({ kind: "lodging", stopId: openLodging });
  });
  const dayOf = (b: Booking): TripDay | null => days.find((d) => d.dayNumber === bookingDay(stops, b)) ?? null;
  const placeKey = (p: { stop_id: number; day_offset: number }) => `${p.stop_id}:${p.day_offset}`;
  const shifted = $derived(new Map(shiftedBookings(bookings, stops, startDate).map((x) => [x.booking.id, x])));
  const stopOf = (b: Booking) => stops.find((s) => s.id === b.stop_id);

  let newTitle = $state("");
  let newDay = $state(1);
  let newPlace = $state(0);
  const newDayInfo = $derived(days.find((d) => d.dayNumber === newDay) ?? days[0]);
  let saving = $state(false);
  let openId = $state<number | null>(null);
  function toggleBooking(id: number) {
    openId = openId === id ? null : id;
    if (openId) show(`booking-${id}`);
  }
  /** Kopf eines Reisetags: Datum groß, „Tag 3 · Florenz“ klein */
  const dayDate = (d: TripDay) => (d.date ? new Date(d.date + "T00:00:00") : null);

  async function call(method: string, path: string, body?: unknown): Promise<Response | null> {
    try {
      const res = await fetch(`/api/trips/${tripId}/bookings${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) fail((await res.json().catch(() => null))?.message ?? "Buchung konnte nicht gespeichert werden.");
      return res.ok ? res : null;
    } catch {
      fail("Buchung konnte nicht gespeichert werden: keine Verbindung.");
      return null;
    }
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || saving) return;
    saving = true;
    const p = newDayInfo?.places[newPlace] ?? newDayInfo?.places[0];
    if (!p) {
      saving = false;
      return;
    }
    const res = await call("POST", "", { title, stop_id: p.stop_id, day_offset: p.day_offset });
    saving = false;
    if (!res) return;
    const b = (await res.json()) as Booking;
    onSaved(b);
    newTitle = "";
    openId = b.id;
    // gleich weiter im selben Popup: alle Angaben der neuen Buchung
    openSheet({ kind: "booking", id: b.id }, b);
  }

  async function patch(b: Booking, fields: Record<string, unknown>): Promise<boolean> {
    const res = await call("PATCH", `/${b.id}`, fields);
    if (res) onSaved((await res.json()) as Booking);
    return !!res;
  }

  async function remove(draftOrSaved: Booking) {
    // aus dem Popup kommt der Entwurf: Rückgängig stellt den gespeicherten Stand her, nicht ungespeicherte Eingaben
    const live = bookings.find((x) => x.id === draftOrSaved.id);
    const b = live ? ($state.snapshot(live) as Booking) : draftOrSaved;
    const files = ticketRestores(tickets, b.id);
    const res = await call("DELETE", `/${b.id}`);
    if (!res) return;
    if (editId === b.id) closeSheet();
    onRemoved(b.id);
    offerUndo(`„${b.title}“ gelöscht`, async () => {
      const again = await call("POST", "", restoreBody(b));
      if (!again) return;
      const nb = (await again.json()) as Booking;
      onSaved(nb);
      // Tickets kommen mit, solange der Aufräumlauf sie nicht gelöscht hat
      const { added, lost } = await restoreTickets(tripId, nb.id, files);
      added.forEach(onTicketAdded);
      if (lost) fail(`${lost} Ticket(s) von „${b.title}“ konnten nicht wiederhergestellt werden.`);
    });
  }

  const euros = (cents: number) => (cents ? (cents / 100).toFixed(2).replace(".", ",") : "");
  const cents = (v: string) => Math.round((Number(v.replace(",", ".")) || 0) * 100);

  // ── eigene Adresse: Vorschläge wie bei der Unterkunft (nur für Navi und Karte) ──
  let addrFor = $state<number | null>(null);
  let addrResults = $state<GeocodeResult[]>([]);
  let addrTimer: ReturnType<typeof setTimeout> | undefined;
  /** Am Handy geht der Fokus vor dem Klick auf einen Vorschlag verloren: Speichern des Texts wartet kurz */
  const PICK_GRACE_MS = 600;
  let pickSeq = 0;

  function onAddrInput(b: Booking, text: string) {
    clearTimeout(addrTimer);
    const q = text.trim();
    if (q.length < 3) {
      addrResults = [];
      return;
    }
    addrTimer = setTimeout(async () => {
      try {
        const at = stopOf(b);
        const near = at ? `&lat=${at.lat}&lon=${at.lon}` : "";
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}${near}`);
        addrResults = res.ok ? await res.json() : [];
        addrFor = b.id;
      } catch {
        addrResults = [];
      }
    }, 300);
  }

  function onAddrChange(b: Booking, text: string) {
    const seq = pickSeq;
    setTimeout(() => {
      if (seq === pickSeq && text !== b.address) edit(b, { address: text, lat: null, lon: null });
    }, PICK_GRACE_MS);
  }

  function onAddrBlur() {
    const seq = pickSeq;
    setTimeout(() => { if (seq === pickSeq) addrFor = null; }, PICK_GRACE_MS);
  }

  function pickAddress(b: Booking, r: GeocodeResult) {
    pickSeq++;
    addrFor = null;
    addrResults = [];
    const input = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    if (input) input.value = r.label;
    input?.blur();
    edit(b, { address: r.label, lat: r.lat, lon: r.lon });
  }
</script>

{#snippet fileButtons(files: BookingFile[], title: string, label: string)}
  {#if files.length}
    <div class="files">
      {#each files as f, i (f.id)}
        <a class="file-btn" href={ticketUrl(tripId, f.id)} title={f.filename}
          onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); openTickets(tripId, files, i, title); }}>
          {label}{#if files.length > 1} {i + 1}{/if}
        </a>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet bookingForm(b: Booking)}
  {@const bd = dayOf(b)}
  <div class="edit">
    <label>
      Name
      <textarea rows="1" class="title-field" use:autogrow={b.title} value={b.title} maxlength="200"
        onchange={(e) => e.currentTarget.value.trim() && edit(b, { title: e.currentTarget.value })}></textarea>
    </label>
    <div class="statuses" role="group" aria-label="Status">
      {#each BOOKING_STATUSES as st}
        <button type="button" class="st s-{st}" class:on={b.status === st} aria-pressed={b.status === st}
          disabled={readonly} onclick={() => b.status !== st && edit(b, { status: st as BookingStatus })}>{BOOKING_STATUS_LABEL[st]}</button>
      {/each}
    </div>
    <label>
      Tag
      <select value={bd?.dayNumber ?? 0} onchange={(e) => {
        const d = days.find((x) => x.dayNumber === Number(e.currentTarget.value));
        if (d) edit(b, { stop_id: d.places[0].stop_id, day_offset: d.places[0].day_offset });
      }}>
        {#each days as d (d.dayNumber)}<option value={d.dayNumber}>{d.label}</option>{/each}
        {#if !bd}<option value={0}>Tag nicht mehr im Plan</option>{/if}
      </select>
    </label>
    {#if bd && bd.places.length > 1}
      <label>
        Ort an diesem Tag
        <select value={placeKey(b)} onchange={(e) => {
          const p = bd.places.find((x) => placeKey(x) === e.currentTarget.value);
          if (p) edit(b, { stop_id: p.stop_id, day_offset: p.day_offset });
        }}>
          {#each bd.places as p}<option value={placeKey(p)}>{p.name} ({p.role})</option>{/each}
        </select>
      </label>
    {/if}
    <div class="field-row">
      <label>
        Art
        <select value={b.kind} onchange={(e) => edit(b, { kind: e.currentTarget.value as BookingKind })}>
          {#each BOOKING_KINDS as k}<option value={k}>{BOOKING_KIND_ICON[k]} {BOOKING_KIND_LABEL[k]}</option>{/each}
        </select>
      </label>
    </div>
    <div class="field-row">
      <label>
        Von
        <input type="time" value={b.start_time} onchange={(e) => edit(b, { start_time: e.currentTarget.value })} />
      </label>
      <label>
        Bis
        <input type="time" value={b.end_time} onchange={(e) => edit(b, { end_time: e.currentTarget.value })} />
      </label>
    </div>
    <div class="field-row">
      <label>
        Personen
        <input type="number" min="0" max="99" inputmode="numeric" value={b.people || ""}
          onchange={(e) => edit(b, { people: Number(e.currentTarget.value) || 0 })} />
      </label>
      <label>
        Preis gesamt (€)
        <input type="text" inputmode="decimal" value={euros(b.price_cents)}
          onchange={(e) => edit(b, { price_cents: cents(e.currentTarget.value) })} />
      </label>
    </div>
    <label>
      Buchungsnummer
      <input value={b.booking_ref} onchange={(e) => edit(b, { booking_ref: e.currentTarget.value })} />
    </label>
    <label>
      Link
      <input type="url" placeholder="https://…" value={b.url}
        onchange={(e) => edit(b, { url: normalizeUrl(e.currentTarget.value) })} />
    </label>
    <div class="addr-box">
      <label>
        Eigene Adresse (nur für Navi und Karte)
        <input
          placeholder="z.B. Uffizien, Florenz – Vorschlag antippen"
          value={b.address}
          autocomplete="off"
          oninput={(e) => onAddrInput(b, e.currentTarget.value)}
          onchange={(e) => onAddrChange(b, e.currentTarget.value)}
          onblur={onAddrBlur}
        />
      </label>
      {#if addrFor === b.id && addrResults.length}
        <ul class="results">
          {#each addrResults as r}
            <li><button type="button" onpointerdown={(e) => e.preventDefault()} onmousedown={(e) => e.preventDefault()} onclick={() => pickAddress(b, r)}>{r.label}</button></li>
          {/each}
        </ul>
      {/if}
    </div>
    <label>
      Notiz
      <textarea rows="3" value={b.notes} onchange={(e) => edit(b, { notes: e.currentTarget.value })}></textarea>
    </label>
    {#if ticketsOn}
      <TicketFiles {tripId} target={{ bookingId: b.id }} title={b.title} tickets={ticketsOf(b.id)} {readonly} onAdded={sheetTicketAdded} onRemoved={onTicketRemoved} />
      <p class="hint">Neue Tickets bleiben nur mit „Speichern“; Löschen gilt sofort (mit „Rückgängig“).</p>
    {:else}
      <p class="no-tickets">Tickets hochladen ist auf diesem Server nicht eingerichtet.</p>
    {/if}
    <div class="actions">
      {#if navUrl(b.address, b.lat, b.lon)}
        <a class="nav-btn" href={navUrl(b.address, b.lat, b.lon)} target="_blank" rel="noopener">🚘 Navigieren</a>
      {/if}
      {#if b.url}<a class="ext" href={b.url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
      <button type="button" class="delete" disabled={readonly} onclick={() => remove(b)}>🗑 Löschen</button>
    </div>
  </div>
{/snippet}

<section class="bookings">

  {#each groups as g (g.day?.dayNumber ?? "none")}
    <h3 class="day-head" class:gone={!g.day}>
      {#if g.day}
        {@const d = dayDate(g.day)}
        <span class="day-date">{d ? fmtDayDate(d) : `Tag ${g.day.dayNumber}`}</span>
        {#if isToday(d)}<span class="today-tag">Heute</span>{/if}
        <span class="day-no">{d ? `Tag ${g.day.dayNumber} · ` : ""}{g.day.where}</span>
      {:else}
        ⚠️ Tag nicht mehr im Plan
      {/if}
    </h3>
    <ul class="list">
      {#if g.lodging}
        {@const l = g.lodging}
        <li id="lodging-{l.stop.id}" class="lodging" class:open={openLodging === l.stop.id} class:pending={!l.filled}>
          <button type="button" class="row" aria-expanded={openLodging === l.stop.id}
            onclick={() => toggleLodging(l)}>
            <span class="icon" aria-hidden="true">🛏️</span>
            <span class="what">
              <strong>{l.filled ? l.stop.lodging_name || l.stop.lodging_address : "Unterkunft fehlt"}</strong>
              <small>📍 {l.stop.name} · {lodgingSub(l)}</small>
            </span>
            {#if lodgingFiles(l.stop.id).length}<span class="tix" title="Bestätigungen">📎 {lodgingFiles(l.stop.id).length}</span>{/if}
            {#if l.stop.lodging_ztl && !l.stop.lodging_ztl_reported}<span class="tix" title="ZTL: Kennzeichen noch nicht gemeldet">🚫 ZTL</span>{/if}
            <span class="status {l.filled ? 'lodging-on' : 's-to_book'}">{l.filled ? "Unterkunft" : "eintragen"}</span>
          </button>
          {#if openLodging === l.stop.id}
            <div class="view">
              {#if !l.filled}<p class="hint">Noch keine Unterkunft eingetragen.</p>{/if}
              <FactList facts={lodgingFacts(l.stop)} />
              {@render fileButtons(lodgingFiles(l.stop.id), l.stop.lodging_name || `Unterkunft ${l.stop.name}`, "📄 Bestätigung")}
              <div class="actions">
                {#if lodgingNavUrl(l.stop)}<a class="nav-btn" href={lodgingNavUrl(l.stop)} target="_blank" rel="noopener">🚘 Navigieren</a>{/if}
                {#if l.stop.lodging_url}<a class="ext" href={l.stop.lodging_url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
                <button type="button" class="edit-btn" disabled={readonly} onclick={() => openSheet({ kind: "lodging", stopId: l.stop.id })}>✏ Bearbeiten</button>
              </div>
            </div>
          {/if}
        </li>
      {/if}
      {#each g.bookings as b (b.id)}
        {@const sh = shifted.get(b.id)}
        {@const bd = dayOf(b)}
        <li id="booking-{b.id}" class:open={openId === b.id} class:pending={b.status !== "booked"}>
          <button type="button" class="row" aria-expanded={openId === b.id} onclick={() => toggleBooking(b.id)}>
            <span class="icon" aria-hidden="true">{BOOKING_KIND_ICON[b.kind]}</span>
            <span class="what">
              <strong>{b.title}</strong>
              <small>
                📍 {stopOf(b)?.name ?? "?"}{#if b.start_time}{" · "}{b.start_time}{#if b.end_time}–{b.end_time}{/if}{/if}
              </small>
            </span>
            {#if ticketsOf(b.id).length}<span class="tix" title="Tickets">📎 {ticketsOf(b.id).length}</span>{/if}
            <span class="status s-{b.status}">{BOOKING_STATUS_LABEL[b.status]}</span>
          </button>
          {#if sh}
            <p class="shift">
              ⚠️ Am {shortDate(sh.planned)} gebucht, {sh.actual ? `laut Plan am ${shortDate(sh.actual)}` : "den Tag gibt es laut Plan nicht mehr"}
              {#if sh.actual}
                <button type="button" class="link" disabled={readonly} onclick={() => patch(b, { planned_date: sh.actual })}>Datum übernehmen</button>
              {/if}
            </p>
          {/if}

          {#if openId === b.id}
            <div class="view">
              <FactList facts={bookingFacts(b, bd?.label ?? "", stopOf(b)?.name ?? "")} />
              {@render fileButtons(ticketsOf(b.id), b.title, "🎟 Ticket öffnen")}
              <div class="actions">
                {#if navUrl(b.address, b.lat, b.lon)}
                  <a class="nav-btn" href={navUrl(b.address, b.lat, b.lon)} target="_blank" rel="noopener">🚘 Navigieren</a>
                {/if}
                {#if b.url}<a class="ext" href={b.url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
                <button type="button" class="edit-btn" disabled={readonly} onclick={() => openSheet({ kind: "booking", id: b.id })}>✏ Bearbeiten</button>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    {#if !adding}<p class="empty">Noch keine Buchungen. Museen, Führungen, Fähren oder Restaurants über „+ Buchung“ anlegen.</p>{/if}
  {/each}
</section>

{#if sheet}
  <EditSheet
    title={sheet.kind === "booking" ? `✏️ Du bearbeitest: ${sheetBooking?.title ?? "Buchung"}`
      : sheet.kind === "lodging" ? `✏️ Du bearbeitest: ${sheetLodging?.stop.lodging_name || `Unterkunft in ${sheetLodging?.stop.name ?? ""}`}`
      : sheet.step === "mail" ? "✉ Neue Buchung aus Mail" : "➕ Neue Buchung"}
    dirty={sheet.kind === "add" ? sheet.step === "manual" && !!newTitle.trim() : sheetDirty}
    askText={sheet.kind === "add" ? undefined : "Änderungen verwerfen?"}
    onClose={sheet.kind === "add" ? closeSheet : discardSheet}
    footer={sheet.kind === "add" ? (sheet.step === "manual" ? addFooter : undefined) : editFooter}
  >
    {#if sheetError}<p class="sheet-error" role="alert">⚠️ {sheetError}</p>{/if}
    <div class="sheet-content" onchangecapture={() => (lastChange = Date.now())}>
    {#if sheet.kind === "booking" && bDraft}
      {@render bookingForm(bDraft)}
    {:else if sheet.kind === "lodging" && sDraft}
      <div class="edit">
        <LodgingForm {tripId} stop={sDraft} {readonly} onSaved={onStopSaved} onError={fail} onEdit={editStop}
          tickets={lodgingFiles(sDraft.id)} {ticketsOn} {lodgingFilesOn} onTicketAdded={sheetTicketAdded} {onTicketRemoved} />
        {#if ticketsOn && lodgingFilesOn}<p class="hint">Neue Tickets bleiben nur mit „Speichern“; Löschen gilt sofort (mit „Rückgängig“).</p>{/if}
      </div>
    {:else if sheet.kind === "add" && sheet.step === "choose"}
      <div class="choices">
        <button type="button" class="choice" onclick={() => sheet?.kind === "add" && (sheet.step = "manual")}>
          <span class="choice-title">✏️ Von Hand eintragen</span>
          <span class="choice-sub">Name und Tag, alles Weitere danach</span>
        </button>
        <button type="button" class="choice" onclick={() => sheet?.kind === "add" && (sheet.step = "mail")}>
          <span class="choice-title">✉️ Aus Mail importieren</span>
          <span class="choice-sub">.eml-Datei wählen oder Text einfügen</span>
        </button>
      </div>
    {:else if sheet.kind === "add" && sheet.step === "manual"}
      <form id="new-booking" class="add" onsubmit={create}>
        <label>
          Name
          <!-- svelte-ignore a11y_autofocus -->
          <textarea rows="1" class="title-field" bind:value={newTitle} use:autogrow={newTitle} placeholder="z.B. Uffizien" maxlength="200" autofocus></textarea>
        </label>
        {#if days.length}
          <label>
            Tag
            <select bind:value={newDay} onchange={() => (newPlace = 0)}>
              {#each days as d (d.dayNumber)}<option value={d.dayNumber}>{d.label}</option>{/each}
            </select>
          </label>
          {#if newDayInfo && newDayInfo.places.length > 1}
            <label>
              Ort an diesem Tag
              <select bind:value={newPlace}>
                {#each newDayInfo.places as p, i}<option value={i}>📍 {p.name} ({p.role})</option>{/each}
              </select>
            </label>
          {/if}
        {:else}
          <p class="hint">Erst Start und Ziel der Reise anlegen, dann gibt es Reisetage.</p>
        {/if}
      </form>
    {:else if sheet.kind === "add" && sheet.step === "mail"}
      <MailImport {tripId} {stops} {startDate}
        onSaved={(b) => { lastAdded = `booking-${b.id}`; openId = b.id; onSaved(b); }}
        {onTicketAdded} onError={fail} onClose={closeSheet} />
    {/if}
    </div>
  </EditSheet>
{/if}

{#snippet editFooter(close: () => void, typing: boolean)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  <button type="button" class="foot-btn primary" disabled={(!sheetDirty && !typing) || savingSheet || readonly} onclick={saveSheet}>Speichern</button>
{/snippet}

{#snippet addFooter(close: () => void)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  <button type="submit" form="new-booking" class="foot-btn primary" disabled={!newTitle.trim() || saving || readonly || !days.length}>Anlegen</button>
{/snippet}
<style>
  .bookings {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .day-head {
    margin: 0.8rem 0 0;
    font-size: 0.85rem;
    color: var(--text-2);
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.1rem 0.6rem;
  }
  .day-head.gone {
    color: var(--warn);
  }
  .day-date {
    font-size: 1.1rem;
    font-weight: 800;
    color: var(--heading);
  }
  .day-no {
    font-size: 0.85rem;
    font-weight: 400;
    color: var(--muted);
  }
  .today-tag {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--link);
    background: var(--accent-soft);
    border-radius: 999px;
    padding: 0.05rem 0.5rem;
  }
  .view {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.2rem 0.6rem 0.7rem;
  }
  .files {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .file-btn {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--text);
    font-weight: 600;
    text-decoration: none;
  }
  .edit-btn {
    margin-left: auto;
    min-height: var(--tap);
    padding: 0 1rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
    cursor: pointer;
  }
  .edit-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .done {
    min-height: var(--tap);
    border: none;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
    cursor: pointer;
  }
  .hint {
    margin: 0;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .list > li.pending {
    border-left: 4px solid var(--warn-border);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .list > li {
    scroll-margin-top: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .list > li.open {
    border-color: var(--accent-border);
  }
  button,
  input,
  select,
  textarea {
    font: inherit;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    min-height: var(--tap);
    padding: 0.3rem 0.5rem;
    background: none;
    border: none;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .row .icon {
    font-size: 1.1rem;
  }
  .what {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .what strong {
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .what small {
    color: var(--muted);
    font-size: 0.78rem;
  }
  .tix {
    font-size: 0.75rem;
    color: var(--muted);
    white-space: nowrap;
  }
  .no-tickets {
    margin: 0;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .status {
    font-size: 0.72rem;
    font-weight: 700;
    border-radius: 999px;
    padding: 0.1rem 0.5rem;
    white-space: nowrap;
  }
  .lodging-on {
    background: var(--accent-soft);
    color: var(--text-2);
  }
  .s-idea {
    background: var(--violet-soft);
    color: var(--violet);
  }
  .s-to_book {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .s-booked {
    background: var(--success-bg);
    color: var(--on-accent);
  }
  .shift {
    margin: 0 0.5rem 0.4rem;
    font-size: 0.8rem;
    color: var(--warn);
  }
  .link {
    background: none;
    border: none;
    color: var(--link);
    text-decoration: underline;
    cursor: pointer;
    padding: 0.2rem;
    min-height: 32px;
  }
  .edit {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.2rem 0.5rem 0.6rem;
  }
  .edit label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .edit input,
  .edit select,
  .edit textarea,
  .add select,
  .add textarea {
    font-weight: 400;
    font-size: 0.88rem;
    color: var(--text);
    padding: 0.4rem 0.55rem;
    min-height: 40px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-sizing: border-box;
  }
  .edit textarea {
    resize: vertical;
  }
  .field-row {
    display: flex;
    gap: 0.5rem;
  }
  .field-row > label {
    flex: 1;
    min-width: 0;
  }
  .statuses {
    display: flex;
    gap: 0.3rem;
  }
  .st {
    flex: 1;
    min-height: var(--tap);
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
    font-size: 0.85rem;
    cursor: pointer;
  }
  .st.on {
    font-weight: 700;
    border-color: transparent;
  }
  .st.on.s-idea {
    background: var(--violet-soft);
    color: var(--violet);
    border-color: var(--violet);
  }
  .st.on.s-to_book {
    background: var(--warn-soft);
    color: var(--warn);
    border-color: var(--warn-border);
  }
  .st.on.s-booked {
    background: var(--success-bg);
    color: var(--on-accent);
  }
  .addr-box {
    position: relative;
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
    color: var(--text);
    padding: 0.55rem 0.6rem;
    border-radius: var(--radius-sm);
    font-size: 0.88rem;
    cursor: pointer;
  }
  .results button:hover {
    background: var(--accent-soft);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .nav-btn {
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--success-bg);
    border-radius: 999px;
    padding: 0.5rem 0.9rem;
    text-decoration: none;
  }
  .ext {
    font-size: 0.85rem;
    color: var(--link);
  }
  .delete {
    margin-left: auto;
    min-height: var(--tap);
    padding: 0 0.8rem;
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    cursor: pointer;
  }
  /* Popup: neue Buchung von Hand */
  .add {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .add label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .add select,
  .add textarea {
    width: 100%;
    min-height: var(--tap);
    font-size: 16px;
  }
  .foot-btn {
    flex: 1;
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: var(--radius-sm);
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
  /* Popup: Auswahl „von Hand“ oder „aus Mail“ */
  .choices {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .choice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0.15rem;
    width: 100%;
    min-height: 4rem;
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .choice-title {
    font-size: 1.05rem;
    font-weight: 700;
  }
  .choice-sub {
    font-size: 0.82rem;
    color: var(--text-2);
  }
  .sheet-error {
    margin: 0 0 0.6rem;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
  }
  .empty {
    margin: 0.5rem 0;
    padding: 1rem;
    text-align: center;
    color: var(--muted);
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-sm);
  }

</style>
