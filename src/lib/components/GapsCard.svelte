<script lang="ts">
  /**
   * „Was fehlt noch?“: Lücken der Planung; Tipp springt zum Ort (bei der Unterkunft auf die Buchungsseite),
   * ✕ blendet einen Punkt auf diesem Gerät aus.
   */
  import { onMount } from "svelte";
  import { findGaps } from "$lib/gaps.js";
  import type { TripPlan } from "$lib/plan.js";
  import type { Booking, Stop } from "$lib/types.js";
  import { bookingGaps } from "$lib/bookings.js";
  import { isLodgingGap, lodgingHref } from "$lib/lodgingEntries.js";

  interface Props {
    tripId: number;
    stops: Stop[];
    plan: TripPlan;
    /** offene und verschobene Buchungen kommen dazu */
    bookings?: Booking[];
    startDate?: string;
    onJump: (stopId: number) => void;
  }
  let { tripId, stops, plan, bookings = [], startDate = "", onJump }: Props = $props();

  const key = $derived(`roadtrip.gaps.${tripId}`);
  let hidden = $state<Set<string>>(new Set());

  onMount(() => {
    try { hidden = new Set(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { /* egal */ }
  });

  function save(next: Set<string>) {
    hidden = next;
    try { localStorage.setItem(key, JSON.stringify([...next])); } catch { /* egal */ }
  }

  const all = $derived(stops.length > 1 ? [...findGaps(stops, plan), ...bookingGaps(bookings, stops, startDate)] : []);
  const shown = $derived(all.filter((g) => !hidden.has(g.key)));
  const hiddenCount = $derived(all.length - shown.length);
  const ICON = { "no-lodging": "🛏️", "no-coords": "📍", "no-price": "💶", "ztl-plate": "🚫", "long-day": "⏱️", booking: "🎫", "booking-shifted": "📅" } as const;
</script>

{#if all.length}
  <details class="gaps" open={shown.length > 0 && shown.length <= 5}>
    <summary>
      {#if shown.length}⚠️ Was fehlt noch? <span class="count">{shown.length}</span>{:else}✅ Nichts mehr offen{/if}
    </summary>
    <ul>
      {#each shown as g (g.key)}
        <li>
          {#if isLodgingGap(g.kind)}
            <a class="jump" href={lodgingHref(tripId, g.stopId)}><span aria-hidden="true">{ICON[g.kind]}</span> {g.text}</a>
          {:else}
            <button type="button" class="jump" onclick={() => onJump(g.stopId)}><span aria-hidden="true">{ICON[g.kind]}</span> {g.text}</button>
          {/if}
          <button type="button" class="hide" onclick={() => save(new Set([...hidden, g.key]))} aria-label="„{g.text}“ ausblenden" title="Ausblenden">✕</button>
        </li>
      {/each}
    </ul>
    {#if hiddenCount}
      <button type="button" class="link" onclick={() => save(new Set())}>{hiddenCount} ausgeblendet · wieder zeigen</button>
    {/if}
  </details>
{/if}

<style>
  .gaps {
    background: var(--warn-soft);
    border: 1px solid var(--warn-border);
    border-radius: var(--radius);
    margin: 0 0 0.6rem;
    padding: 0 0.4rem;
  }
  summary {
    cursor: pointer;
    font-weight: 700;
    color: var(--warn);
    min-height: var(--tap);
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0 0.3rem;
  }
  .count {
    background: var(--warn);
    color: var(--surface);
    border-radius: 999px;
    font-size: 0.75rem;
    padding: 0 0.45rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: flex;
    align-items: stretch;
    border-top: 1px solid var(--warn-border);
  }
  button {
    font: inherit;
    background: none;
    border: none;
    color: var(--text);
    cursor: pointer;
    min-height: var(--tap);
  }
  a.jump {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    min-height: var(--tap);
    color: var(--text);
    text-decoration: none;
  }
  .jump {
    flex: 1;
    text-align: left;
    padding: 0.3rem;
    font-size: 0.9rem;
  }
  .jump:hover {
    text-decoration: underline;
  }
  .hide {
    min-width: var(--tap);
    color: var(--muted);
  }
  .link {
    color: var(--link);
    font-size: 0.85rem;
    padding: 0 0.3rem;
  }
</style>
