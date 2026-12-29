<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import TripNav from "$lib/components/TripNav.svelte";
  import { isRunning, localIso, tripRange } from "$lib/today.js";
  import type { Stop, Trip } from "$lib/types.js";

  let { children } = $props();

  // „Heute“ in der Leiste nur, solange die Reise läuft (Datum des Geräts, daher erst im Browser)
  let today = $state("");
  onMount(() => (today = localIso(new Date())));
  const running = $derived.by(() => {
    const d = page.data as { trip?: Trip; stops?: Stop[] };
    return !!today && !!d.trip && !!d.stops && isRunning(tripRange(d.stops, d.trip.start_date), today);
  });
</script>

{@render children()}

<TripNav tripId={Number(page.params.id)} pathname={page.url.pathname} {running} />
