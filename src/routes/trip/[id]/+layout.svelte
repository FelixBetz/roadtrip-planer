<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import TripNav from "$lib/components/TripNav.svelte";
  import { isRunning, localIso, tripRange } from "$lib/today.js";
  import type { BookingFile, Stop, Trip } from "$lib/types.js";
  import { keepTickets } from "$lib/offline.svelte.js";
  import TicketViewer from "$lib/components/TicketViewer.svelte";
  import { viewer } from "$lib/ticketViewer.svelte.js";

  let { children } = $props();

  // „Heute“ in der Leiste nur, solange die Reise läuft (Datum des Geräts, daher erst im Browser)
  let today = $state("");
  onMount(() => (today = localIso(new Date())));
  const running = $derived.by(() => {
    const d = page.data as { trip?: Trip; stops?: Stop[] };
    return !!today && !!d.trip && !!d.stops && isRunning(tripRange(d.stops, d.trip.start_date), today);
  });

  // Tickets der Reise für den Flugmodus ablegen (nur neue werden geladen)
  const ticketIds = $derived(((page.data as { tickets?: BookingFile[] }).tickets ?? []).map((t) => t.id).join(","));
  $effect(() => {
    const id = Number(page.params.id);
    const ids = ticketIds ? ticketIds.split(",").map(Number) : [];
    if ((page.data as { ticketsOn?: boolean }).ticketsOn) keepTickets(id, ids);
  });
</script>

{@render children()}

<TripNav tripId={Number(page.params.id)} pathname={page.url.pathname} {running} />

<!-- Ticket-Ansicht: offen, solange ihr Eintrag im Verlauf aktiv ist („Zurück“ schließt sie) -->
{#if page.state.ticketView && viewer.files.length}
  <TicketViewer tripId={viewer.tripId} files={viewer.files} bind:index={viewer.index} title={viewer.title} onClose={() => history.back()} />
{/if}
