<script lang="ts">
  /**
   * Buchung aus einer Bestätigungsmail: .eml wählen oder hineinziehen, oder den Text einfügen.
   * Die Mail wird nur auf dem Gerät gelesen; gespeichert wird erst, wenn das vorausgefüllte
   * Formular geprüft und „Speichern“ getippt ist. Tickets gehen danach über den normalen Upload.
   */
  import { onDestroy } from "svelte";
  import type { Booking, BookingFile, BookingKind, Stop } from "$lib/types.js";
  import { BOOKING_KINDS, BOOKING_KIND_ICON, BOOKING_KIND_LABEL, tripDays } from "$lib/bookings.js";
  import { MAX_FILES_PER_BOOKING } from "$lib/tickets.js";
  import { url as normalizeUrl } from "$lib/lodging.js";
  import { uploadTicket } from "$lib/ticketUpload.js";
  import type { BookingDraft, ParsedMail } from "$lib/mailImport.js";
  import type { TicketCandidate } from "$lib/mailTickets.js";

  interface Props {
    tripId: number;
    stops: Stop[];
    startDate: string;
    onSaved: (b: Booking) => void;
    onTicketAdded: (f: BookingFile) => void;
    onError: (text: string) => void;
    onClose: () => void;
  }
  let { tripId, stops, startDate, onSaved, onTicketAdded, onError, onClose }: Props = $props();

  const days = $derived(tripDays(stops, startDate));
  const MAX_EML_BYTES = 15 * 1024 * 1024;

  let busy = $state<string | null>(null);
  let problem = $state<string | null>(null);
  let pasted = $state("");
  let dragging = $state(false);

  // Formular, sobald eine Mail gelesen ist
  let draft = $state<BookingDraft | null>(null);
  let day = $state(0);
  let place = $state(0);
  let kind = $state<BookingKind>("other");
  let title = $state("");
  let startTime = $state("");
  let endTime = $state("");
  let people = $state("");
  let price = $state("");
  let ref = $state("");
  let link = $state("");
  let address = $state("");
  let notes = $state("");
  let tickets = $state<(TicketCandidate & { take: boolean; preview: string })[]>([]);
  const dayInfo = $derived(days.find((d) => d.dayNumber === day));
  const chosen = $derived(tickets.filter((t) => t.take).length);

  const euros = (c: number) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
  const cents = (v: string) => Math.round((Number(v.replace(",", ".")) || 0) * 100);
  const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

  function freePreviews() {
    tickets.forEach((t) => t.preview && URL.revokeObjectURL(t.preview));
  }
  onDestroy(freePreviews);

  async function use(mail: ParsedMail) {
    const { extractBooking } = await import("$lib/mailImport.js");
    const d = extractBooking(mail, days.map((x) => x.date).filter((x): x is string => !!x));
    draft = d;
    title = d.title;
    kind = d.kind;
    day = days.find((x) => x.date === d.date)?.dayNumber ?? 0;
    place = 0;
    startTime = d.start_time;
    endTime = "";
    people = d.people ? String(d.people) : "";
    price = euros(d.price_cents);
    ref = d.booking_ref;
    link = d.url;
    address = d.address;
    notes = d.notes;
    freePreviews();
    tickets = [];
    if (mail.files.length) {
      busy = "Tickets in der Mail suchen …";
      const { ticketCandidates } = await import("$lib/mailTickets.js");
      const found = await ticketCandidates(mail.files, d.booking_ref);
      tickets = found.map((t, i) => ({ ...t, take: i < MAX_FILES_PER_BOOKING, preview: t.mime.startsWith("image/") ? URL.createObjectURL(t.blob) : "" }));
    }
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    problem = null;
    if (file.size > MAX_EML_BYTES) {
      problem = "Die Mail ist größer als 15 MB.";
      return;
    }
    busy = "Mail wird gelesen …";
    try {
      const { parseMail } = await import("$lib/mailImport.js");
      await use(await parseMail(new Uint8Array(await file.arrayBuffer())));
    } catch (e) {
      problem = e instanceof Error && /15 MB/.test(e.message) ? e.message : "Die Datei ließ sich nicht als Mail lesen. Am besten die Mail als .eml speichern oder den Text einfügen.";
    } finally {
      busy = null;
    }
  }

  async function readPasted() {
    if (!pasted.trim()) return;
    problem = null;
    busy = "Text wird gelesen …";
    try {
      const { parseText } = await import("$lib/mailImport.js");
      await use(parseText(pasted));
    } finally {
      busy = null;
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    readFile(e.dataTransfer?.files?.[0]);
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    const p = dayInfo?.places[place] ?? dayInfo?.places[0];
    if (!title.trim() || !p || busy) return;
    busy = "Buchung wird gespeichert …";
    problem = null;
    let b: Booking;
    try {
      const res = await fetch(`/api/trips/${tripId}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(), stop_id: p.stop_id, day_offset: p.day_offset, kind, status: "booked",
          start_time: startTime, end_time: endTime, people: Number(people) || 0, price_cents: cents(price),
          booking_ref: ref, url: normalizeUrl(link), address, notes,
        }),
      });
      if (!res.ok) {
        problem = (await res.json().catch(() => null))?.message ?? "Die Buchung wurde nicht gespeichert.";
        busy = null;
        return;
      }
      b = (await res.json()) as Booking;
    } catch {
      problem = "Die Buchung wurde nicht gespeichert: keine Verbindung.";
      busy = null;
      return;
    }
    onSaved(b);
    const take = tickets.filter((t) => t.take).slice(0, MAX_FILES_PER_BOOKING);
    let n = 0;
    const failed: string[] = [];
    for (const t of take) {
      busy = `Ticket ${n + 1} von ${take.length} wird hochgeladen …`;
      try {
        onTicketAdded(await uploadTicket(tripId, b.id, t.blob, t.name, t.mime, n));
        n++;
      } catch (err) {
        failed.push(`${t.name}: ${err instanceof Error ? err.message : "nicht hochgeladen"}`);
      }
    }
    busy = null;
    if (failed.length) onError(`„${b.title}“ ist gespeichert, aber nicht alle Tickets: ${failed.join(" · ")}`);
    onClose();
  }
</script>

<section class="import" aria-label="Buchung aus Mail importieren">
  <div class="head">
    <h2>✉ Aus Mail importieren</h2>
    <button type="button" class="close" aria-label="Import schließen" onclick={onClose}>✕</button>
  </div>

  {#if !draft}
    <p class="privacy">Die Mail wird nur auf deinem Gerät gelesen. Gespeichert wird erst, was du im nächsten Schritt prüfst.</p>
    <label
      class="drop"
      class:dragging
      ondragover={(e) => { e.preventDefault(); dragging = true; }}
      ondragleave={() => (dragging = false)}
      ondrop={onDrop}
    >
      <input type="file" accept=".eml,message/rfc822" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; readFile(f); }} />
      <strong>📨 .eml-Datei wählen</strong>
      <small>oder hierher ziehen. In Gmail: Mail öffnen, ⋮ → „Nachricht herunterladen“.</small>
    </label>
    <div class="or">oder</div>
    <label class="paste">
      Mailtext einfügen
      <textarea rows="5" bind:value={pasted} placeholder="Ganze Bestätigungsmail hier einfügen …"></textarea>
    </label>
    <button type="button" class="primary" disabled={!pasted.trim() || !!busy} onclick={readPasted}>Text übernehmen</button>
  {:else}
    <form class="review" onsubmit={save}>
      <p class="privacy">Bitte prüfen. Leere Felder waren in der Mail nicht eindeutig.</p>
      <label>
        Name
        <input bind:value={title} maxlength="200" required />
      </label>
      <label>
        Tag
        <select bind:value={day} onchange={() => (place = 0)} required>
          {#if !day}<option value={0} disabled>Tag wählen …</option>{/if}
          {#each days as d (d.dayNumber)}<option value={d.dayNumber}>{d.label}</option>{/each}
        </select>
      </label>
      {#if draft.dateHint}<p class="hint warn">⚠️ {draft.dateHint}</p>{/if}
      {#if dayInfo && dayInfo.places.length > 1}
        <label>
          Ort an diesem Tag
          <select bind:value={place}>
            {#each dayInfo.places as p, i}<option value={i}>📍 {p.name} ({p.role})</option>{/each}
          </select>
        </label>
      {/if}
      <label>
        Art
        <select bind:value={kind}>
          {#each BOOKING_KINDS as k}<option value={k}>{BOOKING_KIND_ICON[k]} {BOOKING_KIND_LABEL[k]}</option>{/each}
        </select>
      </label>
      <div class="field-row">
        <label>Von <input type="time" bind:value={startTime} /></label>
        <label>Bis <input type="time" bind:value={endTime} /></label>
      </div>
      {#if draft.times.length > 1}<p class="hint">Uhrzeiten in der Mail: {draft.times.join(", ")}</p>{/if}
      <div class="field-row">
        <label>Personen <input type="number" min="0" max="99" inputmode="numeric" bind:value={people} /></label>
        <label>Preis gesamt (€) <input type="text" inputmode="decimal" bind:value={price} /></label>
      </div>
      <label>Buchungsnummer <input bind:value={ref} maxlength="100" /></label>
      <label>Link <input type="url" placeholder="https://…" bind:value={link} /></label>
      <label>Eigene Adresse (nur für Navi und Karte) <input bind:value={address} maxlength="500" /></label>
      <label>Notiz <textarea rows="3" bind:value={notes}></textarea></label>

      <fieldset class="tickets">
        <legend>Tickets aus der Mail</legend>
        {#if tickets.length}
          <ul>
            {#each tickets as t, i (i)}
              <li>
                <label class="pick">
                  <input type="checkbox" bind:checked={t.take} disabled={!t.take && chosen >= MAX_FILES_PER_BOOKING} />
                  {#if t.preview}<img src={t.preview} alt="Code {i + 1}" />{:else}<span class="pdf" aria-hidden="true">📄</span>{/if}
                  <span class="meta"><strong>{t.name}</strong><small>{t.origin} · {kb(t.blob.size)}</small></span>
                </label>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="hint">Keine Tickets gefunden (kein PDF-Anhang, kein Bild mit QR- oder Barcode).</p>
        {/if}
      </fieldset>

      <div class="actions">
        <button type="submit" class="primary" disabled={!title.trim() || !dayInfo || !!busy}>
          Speichern{chosen ? ` mit ${chosen} ${chosen === 1 ? "Ticket" : "Tickets"}` : ""}
        </button>
        <button type="button" class="secondary" disabled={!!busy} onclick={() => { freePreviews(); tickets = []; draft = null; }}>Andere Mail</button>
      </div>
    </form>
  {/if}

  {#if busy}<p class="busy" role="status">{busy}</p>{/if}
  {#if problem}<p class="problem" role="alert">⚠️ {problem}</p>{/if}
</section>

<style>
  .import {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-bottom: 0.6rem;
    padding: 0.6rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: 1rem;
  }
  button,
  input,
  select,
  textarea {
    font: inherit;
  }
  .close {
    width: var(--tap);
    height: var(--tap);
    border: none;
    background: none;
    color: var(--text-2);
    font-size: 1.1rem;
    cursor: pointer;
  }
  .privacy,
  .hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .hint.warn {
    color: var(--warn);
  }
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 1rem 0.6rem;
    border: 2px dashed var(--border-strong);
    border-radius: var(--radius-sm);
    text-align: center;
    cursor: pointer;
  }
  .drop.dragging {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .drop input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .drop small {
    color: var(--muted);
    font-size: 0.78rem;
  }
  .or {
    text-align: center;
    color: var(--muted);
    font-size: 0.8rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .review {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .review input:not([type="checkbox"]),
  .review select,
  .review textarea,
  .paste textarea {
    width: 100%;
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
  textarea {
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
  .tickets {
    margin: 0;
    padding: 0.4rem 0.5rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .tickets legend {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
    padding: 0 0.3rem;
  }
  .tickets ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .pick {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
    color: var(--text);
    min-height: var(--tap);
  }
  .pick input {
    width: 1.2rem;
    height: 1.2rem;
    flex: none;
  }
  .pick img,
  .pdf {
    width: 56px;
    height: 56px;
    flex: none;
    object-fit: contain;
    background: #fff;
    border: 1px solid var(--border);
    border-radius: 4px;
    display: grid;
    place-items: center;
    font-size: 1.6rem;
  }
  .meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .meta strong {
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .meta small {
    color: var(--muted);
    font-size: 0.75rem;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .primary,
  .secondary {
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: var(--radius-sm);
    font-weight: 600;
    cursor: pointer;
  }
  .primary {
    border: none;
    background: var(--accent);
    color: var(--on-accent);
  }
  .primary:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .secondary {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .busy {
    margin: 0;
    font-size: 0.82rem;
    color: var(--text-2);
  }
  .problem {
    margin: 0;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    font-size: 0.85rem;
  }
</style>
