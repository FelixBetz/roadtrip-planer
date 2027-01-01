<script lang="ts">
  /**
   * Vorhersage als kleines Kästchen: Tageswerte („☀️ 24° / 14° · 💧 40 %“) oder eine Stunde („🕚 11 Uhr ⛅ 9°“).
   * Mit onclick ein Knopf, der die Stundenansicht des Tags auf- und zuklappt.
   */
  import { fmtHour, fmtWeather, hourTitle, weatherTitle, type DayWeather, type HourWeather } from "$lib/weather.js";

  let { weather = null, hour = null, place, big = false, onclick, open = false }: {
    weather?: DayWeather | null;
    hour?: HourWeather | null;
    place: string;
    big?: boolean;
    onclick?: () => void;
    open?: boolean;
  } = $props();

  const text = $derived(hour ? `${hour.hour} Uhr ${fmtHour(hour)}` : weather ? fmtWeather(weather) : "");
  const title = $derived(hour ? hourTitle(hour, place) : weather ? weatherTitle(weather, place) : "");
</script>

{#if text}
  {#if onclick}
    <button type="button" class="weather" class:big class:open {onclick} aria-expanded={open} {title}
      aria-label="{title}. {open ? 'Uhrzeiten ausblenden' : 'Wetter nach Uhrzeit zeigen'}">{text}<span class="caret" aria-hidden="true">{open ? "▴" : "▾"}</span></button>
  {:else}
    <span class="weather" class:big {title} aria-label={title}>{text}</span>
  {/if}
{/if}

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
    font: inherit;
    font-size: 0.85rem;
    white-space: nowrap;
  }
  button.weather {
    cursor: pointer;
    min-height: 32px;
  }
  button.weather:hover,
  button.weather.open {
    border-color: var(--accent);
  }
  .caret {
    font-size: 0.7rem;
    color: var(--muted);
  }
  .big {
    font-size: 1rem;
    padding: 0.2rem 0.6rem;
  }
  @media print {
    .caret {
      display: none;
    }
  }
</style>
