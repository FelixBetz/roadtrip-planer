<script lang="ts">
  /**
   * Buchungen eines Tags (Tagesübersicht, „Heute“, Druck): nach Uhrzeit, mit Status, Buchungsnummer,
   * Link, Navi zur eigenen Adresse und der Warnung, wenn sich der Tag seit dem Buchen verschoben hat.
   */
  import type { Booking, BookingFile, Stop } from "$lib/types.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { openTickets } from "$lib/ticketViewer.svelte.js";
  import { BOOKING_KIND_ICON, BOOKING_STATUS_LABEL, shiftedBookings, shortDate } from "$lib/bookings.js";
  import { navUrl } from "$lib/gmaps.js";
  import { fmtEuro } from "$lib/tolls.js";
  import { isReadonly } from "$lib/offline.svelte.js";

  interface Props {
    tripId: number;
    /** schon nach Uhrzeit sortiert (bookingsByDay) */
    bookings: Booking[];
    stops: Stop[];
    startDate: string;
    /** Tickets der Reise: je Buchung ein Knopf „Ticket öffnen“ (geht auch offline, wenn vorab geladen) */
    tickets?: BookingFile[];
    /** großer Navi-Knopf wie in „Heute“ */
    big?: boolean;
    /** beim Drucken ausblenden (Auswahl im Druckdialog) */
    hideContact?: boolean;
    hidePrices?: boolean;
    hideNotes?: boolean;
    /** nach „Datum übernehmen“: Stand neu laden */
    onChanged?: () => void;
  }
  let { tripId, bookings, stops, startDate, tickets = [], big = false, hideContact = false, hidePrices = false, hideNotes = false, onChanged }: Props = $props();

  const shifted = $derived(new Map(shiftedBookings(bookings, stops, startDate).map((x) => [x.booking.id, x])));
  const ticketsOf = (id: number) => tickets.filter((f) => f.booking_id === id);
  const placeOf = (b: Booking) => stops.find((s) => s.id === b.stop_id)?.name ?? "";
  let error = $state<string | null>(null);

  async function takeDate(b: Booking, date: string) {
    error = null;
    try {
      const res = await fetch(`/api/trips/${tripId}/bookings/${b.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planned_date: date }),
      });
      if (!res.ok) throw new Error();
      onChanged?.();
    } catch {
      error = "Datum konnte nicht übernommen werden.";
    }
  }
</script>

{#if bookings.length}
  <ul class="day-bookings" class:no-contact={hideContact} class:no-prices={hidePrices} class:no-notes={hideNotes}>
    {#each bookings as b (b.id)}
      {@const sh = shifted.get(b.id)}
      {@const nav = navUrl(b.address, b.lat, b.lon)}
      <li class="s-{b.status}">
        <div class="head">
          <span class="time">{b.start_time || "–"}{#if b.end_time}<small>–{b.end_time}</small>{/if}</span>
          <span class="name">{BOOKING_KIND_ICON[b.kind]} {b.title}{#if placeOf(b)}<small class="place">{" · "}{placeOf(b)}</small>{/if}</span>
          <span class="status">{BOOKING_STATUS_LABEL[b.status]}</span>
        </div>
        <div class="meta">
          {#if b.booking_ref}<span class="contact">Buchung <span class="mono">{b.booking_ref}</span></span>{/if}
          {#if b.people}<span>{b.people} {b.people === 1 ? "Person" : "Personen"}</span>{/if}
          {#if b.price_cents}<span class="price">💶 {fmtEuro(b.price_cents / 100, true)}</span>{/if}
          {#if b.address}<span class="addr">{b.address}</span>{/if}
        </div>
        {#if b.notes}<p class="notes">{b.notes}</p>{/if}
        {#if nav || b.url || ticketsOf(b.id).length}
          <div class="links no-print">
            {#each ticketsOf(b.id) as f, i (f.id)}
              <a class="ticket-btn" class:big href={ticketUrl(tripId, f.id)} title={f.filename}
                onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); openTickets(tripId, ticketsOf(b.id), i, b.title); }}>
                🎟 Ticket öffnen{#if ticketsOf(b.id).length > 1} {i + 1}{/if}
              </a>
            {/each}
            {#if nav}<a class="nav-btn" class:big href={nav} target="_blank" rel="noopener">🚘 Navigieren</a>{/if}
            {#if b.url}<a class="ext" href={b.url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
          </div>
        {/if}
        {#if sh}
          <p class="shift">
            ⚠️ Am {shortDate(sh.planned)} gebucht, laut Plan {sh.actual ? `bist du aber am ${shortDate(sh.actual)} hier` : "gibt es diesen Tag nicht mehr"}.
            {#if sh.actual}
              <button type="button" class="link no-print" disabled={isReadonly()} onclick={() => takeDate(b, sh.actual!)}
                title="Wenn du umgebucht hast: neues Datum merken">Datum übernehmen</button>
            {/if}
          </p>
        {/if}
      </li>
    {/each}
  </ul>
  {#if error}<p class="error">{error}</p>{/if}
{/if}

<style>
  .day-bookings {
    list-style: none;
    margin: 0.4rem 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  li {
    border-left: 3px solid var(--border-strong);
    padding: 0.3rem 0.5rem;
    background: var(--surface);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  }
  li.s-booked {
    border-left-color: var(--success);
  }
  li.s-to_book {
    border-left-color: var(--warn-border);
  }
  li.s-idea {
    border-left-color: var(--violet);
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
  }
  .time {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    min-width: 3.2rem;
  }
  .time small {
    font-weight: 400;
    color: var(--muted);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .place {
    color: var(--muted);
  }
  .status {
    font-size: 0.72rem;
    font-weight: 700;
    white-space: nowrap;
    color: var(--muted);
  }
  .s-booked .status {
    color: var(--success);
  }
  .s-to_book .status {
    color: var(--warn);
  }
  .s-idea .status {
    color: var(--violet);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.8rem;
    font-size: 0.82rem;
    color: var(--text-2);
    padding-left: 3.7rem;
  }
  .mono {
    font-family: ui-monospace, monospace;
    font-weight: 600;
    color: var(--text);
  }
  .notes {
    margin: 0.15rem 0 0 3.7rem;
    font-size: 0.82rem;
    color: var(--muted);
    white-space: pre-line;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    margin: 0.3rem 0 0 3.7rem;
  }
  .nav-btn {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--success-bg);
    border-radius: 999px;
    padding: 0.35rem 0.8rem;
    text-decoration: none;
  }
  .ticket-btn {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--accent);
    border-radius: 999px;
    padding: 0.35rem 0.8rem;
    text-decoration: none;
  }
  .nav-btn.big,
  .ticket-btn.big {
    font-size: 1rem;
    padding: 0.6rem 1.1rem;
  }
  .ext {
    font-size: 0.85rem;
    color: var(--link);
  }
  .shift {
    margin: 0.3rem 0 0;
    font-size: 0.82rem;
    color: var(--warn);
    background: var(--warn-soft);
    border-radius: var(--radius-sm);
    padding: 0.3rem 0.5rem;
  }
  .link {
    font: inherit;
    background: none;
    border: none;
    color: var(--link);
    text-decoration: underline;
    cursor: pointer;
    min-height: 32px;
    padding: 0 0.2rem;
  }
  .error {
    color: var(--danger);
    font-size: 0.85rem;
  }
  @media (max-width: 480px) {
    .meta,
    .notes,
    .links {
      padding-left: 0;
      margin-left: 0;
    }
  }
  @media print {
    li {
      break-inside: avoid;
      background: none;
    }
    .no-contact .contact,
    .no-prices .price,
    .no-notes .notes {
      display: none;
    }
  }
</style>
