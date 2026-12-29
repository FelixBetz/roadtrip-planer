<script lang="ts">
  // Buchungen der Reise: anlegen über den Reisetag, nach Tagen gruppiert bearbeiten, Tickets anhängen.
  import { untrack } from "svelte";
  import { page } from "$app/state";
  import type { PageData } from "./$types.js";
  import type { Booking, BookingFile, Stop } from "$lib/types.js";
  import BookingList from "$lib/components/BookingList.svelte";
  import MailImport from "$lib/components/MailImport.svelte";
  import { isReadonly } from "$lib/offline.svelte.js";
  import { lodgingEntries } from "$lib/lodgingEntries.js";
  import { bookingCounts, bookingCountLabel } from "$lib/bookingCounts.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  // Eigener Stand für schnelle Antworten; kommt die Seite neu vom Server, gilt der Server
  let bookings = $state<Booking[]>(untrack(() => data.bookings));
  let tickets = $state<BookingFile[]>(untrack(() => data.tickets));
  // Orte mit ihren Unterkünften (die werden hier mit bearbeitet)
  let stops = $state<Stop[]>(untrack(() => data.stops));
  $effect(() => {
    bookings = data.bookings;
    tickets = data.tickets;
    stops = data.stops;
  });
  let error = $state<string | null>(null);
  let importing = $state(false);
  let adding = $state(false);
  // "+ Buchung" klappt die Auswahl auf: von Hand oder aus einer Mail
  let choosing = $state(false);

  // ?stop=<id> aus der Planung: nur die Buchungen dieses Orts
  const stopFilter = $derived(Number(page.url.searchParams.get("stop")) || null);
  const filterStop = $derived(stopFilter ? stops.find((s) => s.id === stopFilter) : undefined);
  const shown = $derived(filterStop ? bookings.filter((b) => b.stop_id === filterStop.id) : bookings);
  // Buchungen und Hotels, passend zum Filter
  const counts = $derived(bookingCounts(bookings, lodgingEntries(stops), filterStop?.id ?? null));

  const saved = (b: Booking) => {
    error = null;
    const i = bookings.findIndex((x) => x.id === b.id);
    bookings = i < 0 ? [...bookings, b] : bookings.map((x) => (x.id === b.id ? b : x));
  };
  const removed = (id: number) => {
    bookings = bookings.filter((x) => x.id !== id);
    tickets = tickets.filter((f) => f.booking_id !== id);
  };
</script>

<svelte:head>
  <title>{trip.name} – Buchungen</title>
</svelte:head>

<div class="bookings-page">
  <div class="top-bar">
    <a href="/trip/{trip.id}" class="back-link tabbar-dup">← Planung</a>
    <h1>🎫 Buchungen · {trip.name}</h1>
  </div>

  <p class="summary">
    {bookingCountLabel(counts) || "Noch keine Buchungen"}{#if counts.open}, davon <strong>{counts.open} offen</strong> (Idee oder noch buchen){/if}
  </p>

  {#if filterStop}
    <p class="filter">
      Nur {filterStop.name} · <a href="/trip/{trip.id}/bookings">alle zeigen</a>
    </p>
  {/if}

  {#if error}<p class="alert" role="alert">⚠️ {error}</p>{/if}

  {#if importing}
    <MailImport
      tripId={trip.id}
      stops={data.stops}
      startDate={trip.start_date}
      onSaved={saved}
      onTicketAdded={(f) => (tickets = [...tickets.filter((x) => x.id !== f.id), f])}
      onError={(t) => (error = t)}
      onClose={() => (importing = false)}
    />
  {:else if !isReadonly() && !adding}
    <button type="button" class="add-btn" aria-expanded={choosing} onclick={() => { error = null; choosing = !choosing; }}>
      + Buchung
    </button>
    {#if choosing}
      <div class="choices">
        <button type="button" class="choice" onclick={() => { choosing = false; adding = true; }}>
          <span class="choice-title">✏️ Von Hand eintragen</span>
        </button>
        <button type="button" class="choice" onclick={() => { choosing = false; importing = true; }}>
          <span class="choice-title">✉️ Aus Mail importieren</span>
          <span class="choice-sub">.eml-Datei wählen oder Text einfügen</span>
        </button>
        <button type="button" class="cancel" onclick={() => (choosing = false)}>Abbrechen</button>
      </div>
    {/if}
  {/if}

  <BookingList
    bind:adding
    tripId={trip.id}
    {stops}
    onlyStop={filterStop?.id ?? null}
    onStopSaved={(s) => (stops = stops.map((x) => (x.id === s.id ? s : x)))}
    startDate={trip.start_date}
    bookings={shown}
    readonly={isReadonly()}
    {tickets}
    ticketsOn={data.ticketsOn}
    lodgingFilesOn={data.lodgingFilesOn}
    onTicketAdded={(f) => (tickets = [...tickets.filter((x) => x.id !== f.id), f])}
    onTicketRemoved={(id) => (tickets = tickets.filter((x) => x.id !== id))}
    onSaved={saved}
    onRemoved={removed}
    onError={(t) => (error = t)}
  />
</div>

<style>
  .bookings-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 0.75rem 0.75rem 2rem;
    font-size: 0.92rem;
  }
  .top-bar {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    margin-bottom: 0.4rem;
  }
  .top-bar h1 {
    flex: 1;
    margin: 0;
    font-size: 1.15rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .back-link {
    color: var(--link);
    text-decoration: none;
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .summary,
  .filter {
    margin: 0 0 0.6rem;
    color: var(--text-2);
    font-size: 0.85rem;
  }
  .summary strong {
    color: var(--warn);
  }
  .filter a {
    color: var(--link);
  }
  .add-btn,
  .choice,
  .cancel {
    width: 100%;
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .add-btn {
    display: block;
    margin: 0 0 0.6rem;
    border-color: transparent;
    background: var(--accent);
    color: var(--on-accent);
  }
  .choices {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0 0 0.8rem;
  }
  .choice {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
    gap: 0.15rem;
    min-height: 3.5rem;
    padding: 0.6rem 0.9rem;
    text-align: left;
  }
  .choice-title {
    font-size: 1rem;
  }
  .choice-sub {
    color: var(--text-2);
    font-size: 0.8rem;
    font-weight: 400;
  }
  .cancel {
    border-color: var(--border);
    background: transparent;
    color: var(--text-2);
    font-weight: 400;
  }
  .alert {
    margin: 0 0 0.6rem;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
  }
</style>
