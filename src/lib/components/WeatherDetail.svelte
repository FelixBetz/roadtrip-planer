<script lang="ts">
  /** Wetter eines Tags nach Uhrzeit, für jeden Ort des Tags (Start, Zwischenziele, Ziel bzw. Ort des Erkundungstags) */
  import { detailHours, hourAt, hourTitle, weatherLabel, type DayForecast, type PlaceRole } from "$lib/weather.js";
  import { fmtClock } from "$lib/plan.js";

  let { forecast }: { forecast: DayForecast } = $props();

  const ICON: Record<PlaceRole, string> = { start: "🚩", poi: "📍", ziel: "🏨", ort: "🏛️" };
  const WHEN: Record<PlaceRole, string> = { start: "Abfahrt", poi: "Ankunft ca.", ziel: "Ankunft ca.", ort: "" };
  const rows = $derived(forecast.places.filter((p) => p.hours.length));
</script>

{#if rows.length}
  <div class="weather-detail">
    {#each rows as p (p.place.stopId + p.place.role)}
      {@const at = hourAt(p.hours, p.place.at)}
      <div class="place">
        <p class="name">
          {ICON[p.place.role]} {p.place.name}
          {#if p.place.at !== null && WHEN[p.place.role]}<span class="muted"> · {WHEN[p.place.role]} {fmtClock(p.place.at)}</span>{/if}
        </p>
        <ol class="hours">
          {#each detailHours(p.hours, p.place.at) as h (h.hour)}
            <li class:here={at?.hour === h.hour} title={hourTitle(h, p.place.name)}>
              <span class="h">{h.hour} Uhr</span>
              <span class="i" aria-hidden="true">{weatherLabel(h.code).icon}</span>
              <span class="t">{h.temp}°</span>
              <span class="r" class:wet={h.rain !== null && h.rain >= 50}>{h.rain !== null ? `💧 ${h.rain} %` : ""}</span>
            </li>
          {/each}
        </ol>
      </div>
    {/each}
    <p class="src">Vorhersage: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>{#if rows.some((p) => p.place.at !== null)}; markiert: wann ihr ungefähr dort seid (ohne Pausen bei Zwischenzielen){/if}</p>
  </div>
{/if}

<style>
  .weather-detail {
    margin: 0.5rem 0 0.2rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius);
    background: var(--surface-2);
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .name {
    margin: 0 0 0.25rem;
    font-weight: 600;
    font-size: 0.9rem;
  }
  .muted {
    color: var(--muted);
    font-weight: 400;
  }
  .hours {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    gap: 0.3rem;
    /* am Handy in einer Zeile zum Wischen statt umgebrochen */
    overflow-x: auto;
    scrollbar-width: thin;
    padding-bottom: 0.15rem;
  }
  .hours li {
    flex: 1 0 3.6rem;
    max-width: 5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.25rem 0.1rem;
    border-radius: var(--radius-sm);
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 0.8rem;
    line-height: 1.3;
  }
  .hours li.here {
    border-color: var(--accent);
    background: var(--accent-soft);
    font-weight: 600;
  }
  .h {
    color: var(--muted);
  }
  .i {
    font-size: 1.15rem;
  }
  .t {
    font-size: 0.95rem;
  }
  .r {
    min-height: 1.05rem;
    color: var(--muted);
    font-size: 0.72rem;
  }
  .r.wet {
    color: var(--link);
    font-weight: 600;
  }
  .src {
    margin: 0;
    font-size: 0.75rem;
    color: var(--muted);
  }
</style>
