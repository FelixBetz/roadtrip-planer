<script lang="ts">
  /**
   * Buchungen eines Orts in der Planung: schnell anlegen (Name und Tag), antippen zum Bearbeiten.
   * Jedes Feld speichert beim Verlassen; Löschen bietet kurz „Rückgängig“ an.
   */
  import type { Booking, BookingFile, BookingKind, BookingStatus, GeocodeResult, Stop } from "$lib/types.js";
  import TicketFiles from "./TicketFiles.svelte";
  import { ticketRestores } from "$lib/tickets.js";
  import { restoreTickets } from "$lib/ticketRestore.js";
  import {
    BOOKING_KINDS, BOOKING_KIND_LABEL, BOOKING_KIND_ICON, BOOKING_STATUSES, BOOKING_STATUS_LABEL,
    dayChoices, restoreBody, shiftedBookings, shortDate,
  } from "$lib/bookings.js";
  import { navUrl } from "$lib/gmaps.js";
  import { url as normalizeUrl } from "$lib/lodging.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";

  interface Props {
    tripId: number;
    stop: Stop;
    stops: Stop[];
    startDate: string;
    /** Buchungen dieses Orts */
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
  }
  let {
    tripId, stop, stops, startDate, bookings, readonly = false, tickets = [], ticketsOn = false,
    onTicketAdded = () => {}, onTicketRemoved = () => {}, onSaved, onRemoved, onError,
  }: Props = $props();
  const ticketsOf = (id: number) => tickets.filter((f) => f.booking_id === id);

  const choices = $derived(dayChoices(stops, startDate, stop.id));
  const dayLabel = (offset: number) => choices.find((c) => c.offset === offset)?.label ?? `Tag nicht mehr im Plan`;
  const sorted = $derived(
    [...bookings].sort((a, b) => a.day_offset - b.day_offset || (a.start_time || "99").localeCompare(b.start_time || "99")),
  );
  const shifted = $derived(new Map(shiftedBookings(bookings, stops, startDate).map((x) => [x.booking.id, x])));

  let newTitle = $state("");
  let newOffset = $state(0);
  let saving = $state(false);
  let openId = $state<number | null>(null);

  async function call(method: string, path: string, body?: unknown): Promise<Response | null> {
    try {
      const res = await fetch(`/api/trips/${tripId}/bookings${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) onError((await res.json().catch(() => null))?.message ?? "Buchung konnte nicht gespeichert werden.");
      return res.ok ? res : null;
    } catch {
      onError("Buchung konnte nicht gespeichert werden: keine Verbindung.");
      return null;
    }
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || saving) return;
    saving = true;
    const res = await call("POST", "", { title, stop_id: stop.id, day_offset: newOffset });
    saving = false;
    if (!res) return;
    const b = (await res.json()) as Booking;
    onSaved(b);
    newTitle = "";
    openId = b.id;
  }

  async function patch(b: Booking, fields: Record<string, unknown>) {
    const res = await call("PATCH", `/${b.id}`, fields);
    if (res) onSaved((await res.json()) as Booking);
  }

  async function remove(b: Booking) {
    const files = ticketRestores(tickets, b.id);
    const res = await call("DELETE", `/${b.id}`);
    if (!res) return;
    onRemoved(b.id);
    offerUndo(`„${b.title}“ gelöscht`, async () => {
      const again = await call("POST", "", restoreBody(b));
      if (!again) return;
      const nb = (await again.json()) as Booking;
      onSaved(nb);
      // Tickets kommen mit, solange der Aufräumlauf sie nicht gelöscht hat
      const { added, lost } = await restoreTickets(tripId, nb.id, files);
      added.forEach(onTicketAdded);
      if (lost) onError(`${lost} Ticket(s) von „${b.title}“ konnten nicht wiederhergestellt werden.`);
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
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&lat=${stop.lat}&lon=${stop.lon}`);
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
      if (seq === pickSeq && text !== b.address) patch(b, { address: text, lat: null, lon: null });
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
    patch(b, { address: r.label, lat: r.lat, lon: r.lon });
  }
</script>

<section class="bookings">
  <h3>🎫 Buchungen</h3>

  {#if sorted.length}
    <ul class="list">
      {#each sorted as b (b.id)}
        {@const sh = shifted.get(b.id)}
        <li class:open={openId === b.id}>
          <button type="button" class="row" aria-expanded={openId === b.id} onclick={() => (openId = openId === b.id ? null : b.id)}>
            <span class="icon" aria-hidden="true">{BOOKING_KIND_ICON[b.kind]}</span>
            <span class="what">
              <strong>{b.title}</strong>
              <small>
                {dayLabel(b.day_offset)}{#if b.start_time}{" · "}{b.start_time}{#if b.end_time}–{b.end_time}{/if}{/if}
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
            <div class="edit">
              <label>
                Name
                <input value={b.title} onchange={(e) => e.currentTarget.value.trim() && patch(b, { title: e.currentTarget.value })} />
              </label>
              <div class="statuses" role="group" aria-label="Status">
                {#each BOOKING_STATUSES as st}
                  <button type="button" class="st s-{st}" class:on={b.status === st} aria-pressed={b.status === st}
                    disabled={readonly} onclick={() => b.status !== st && patch(b, { status: st as BookingStatus })}>{BOOKING_STATUS_LABEL[st]}</button>
                {/each}
              </div>
              <div class="field-row">
                <label>
                  Tag
                  <select value={b.day_offset} onchange={(e) => patch(b, { day_offset: Number(e.currentTarget.value) })}>
                    {#each choices as c}<option value={c.offset}>{c.label}</option>{/each}
                    {#if !choices.some((c) => c.offset === b.day_offset)}<option value={b.day_offset}>Tag nicht mehr im Plan</option>{/if}
                  </select>
                </label>
                <label>
                  Art
                  <select value={b.kind} onchange={(e) => patch(b, { kind: e.currentTarget.value as BookingKind })}>
                    {#each BOOKING_KINDS as k}<option value={k}>{BOOKING_KIND_ICON[k]} {BOOKING_KIND_LABEL[k]}</option>{/each}
                  </select>
                </label>
              </div>
              <div class="field-row">
                <label>
                  Von
                  <input type="time" value={b.start_time} onchange={(e) => patch(b, { start_time: e.currentTarget.value })} />
                </label>
                <label>
                  Bis
                  <input type="time" value={b.end_time} onchange={(e) => patch(b, { end_time: e.currentTarget.value })} />
                </label>
              </div>
              <div class="field-row">
                <label>
                  Personen
                  <input type="number" min="0" max="99" inputmode="numeric" value={b.people || ""}
                    onchange={(e) => patch(b, { people: Number(e.currentTarget.value) || 0 })} />
                </label>
                <label>
                  Preis gesamt (€)
                  <input type="text" inputmode="decimal" value={euros(b.price_cents)}
                    onchange={(e) => patch(b, { price_cents: cents(e.currentTarget.value) })} />
                </label>
              </div>
              <label>
                Buchungsnummer
                <input value={b.booking_ref} onchange={(e) => patch(b, { booking_ref: e.currentTarget.value })} />
              </label>
              <label>
                Link
                <input type="url" placeholder="https://…" value={b.url}
                  onchange={(e) => patch(b, { url: normalizeUrl(e.currentTarget.value) })} />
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
                <textarea rows="3" value={b.notes} onchange={(e) => patch(b, { notes: e.currentTarget.value })}></textarea>
              </label>
              {#if ticketsOn}
                <TicketFiles {tripId} booking={b} tickets={ticketsOf(b.id)} {readonly} onAdded={onTicketAdded} onRemoved={onTicketRemoved} />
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
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <form class="add" onsubmit={create}>
    <input bind:value={newTitle} placeholder="+ Buchung, z.B. Uffizien" aria-label="Name der neuen Buchung" maxlength="200" />
    {#if choices.length > 1}
      <select bind:value={newOffset} aria-label="Tag der neuen Buchung">
        {#each choices as c}<option value={c.offset}>{c.label}</option>{/each}
      </select>
    {/if}
    <button type="submit" disabled={!newTitle.trim() || saving || readonly}>Anlegen</button>
  </form>
</section>

<style>
  .bookings {
    border-top: 1px solid var(--border);
    padding-top: 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  h3 {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-2);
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
  .add input,
  .add select {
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
  .add {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .add input {
    flex: 1 1 10rem;
    min-width: 0;
    min-height: var(--tap);
  }
  .add select {
    flex: 1 1 8rem;
    min-height: var(--tap);
  }
  .add button {
    min-height: var(--tap);
    padding: 0 1rem;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    cursor: pointer;
  }
  .add button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
