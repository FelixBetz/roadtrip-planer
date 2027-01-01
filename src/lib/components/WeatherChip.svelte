<script lang="ts">
  /** Vorhersage eines Reisetags als kleines Kästchen, z.B. „☀️ 24° / 14° · 💧 40 %“ */
  import { fmtWeather, weatherTitle, type DayWeather } from "$lib/weather.js";

  let { weather, place, big = false }: { weather: DayWeather; place: string; big?: boolean } = $props();
</script>

<span class="weather" class:big title={weatherTitle(weather, place)} aria-label={weatherTitle(weather, place)}>{fmtWeather(weather)}</span>

<style>
  .weather {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    color: var(--text);
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .big {
    font-size: 1rem;
    padding: 0.2rem 0.6rem;
  }
</style>
