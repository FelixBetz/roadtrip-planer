<script lang="ts">
  /** Knopf „Exportieren“: Kalender (.ics) und Route fürs Navi (.gpx) herunterladen. */
  let { tripId, hasStartDate }: { tripId: number; hasStartDate: boolean } = $props();
</script>

<details class="export">
  <summary>⤓ Exportieren</summary>
  <div class="menu">
    {#if hasStartDate}
      <a href="/trip/{tripId}/export/calendar.ics" download data-sveltekit-reload>📅 Kalender (.ics)</a>
      <p class="hint">Fahrtage, Erkundungstage, Check-in und Check-out. Datei öffnen und mit deiner Kalender-App importieren.</p>
    {:else}
      <p class="hint">📅 Für den Kalender braucht die Reise ein Startdatum (in der Planung eintragen).</p>
    {/if}
    <a href="/trip/{tripId}/export/route.gpx" download data-sveltekit-reload>🧭 Route fürs Navi (.gpx)</a>
    <p class="hint">Strecke je Fahrtag und alle Ziele, z.B. für OsmAnd, Garmin oder Kurviger.</p>
  </div>
</details>

<style>
  .export {
    position: relative;
  }
  summary {
    list-style: none;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    border-radius: var(--radius);
    padding: 0.35rem 0.75rem;
    cursor: pointer;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  .menu {
    position: absolute;
    right: 0;
    top: calc(100% + 0.35rem);
    z-index: 20;
    width: min(20rem, 90vw);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    padding: 0.5rem;
    box-shadow: var(--shadow-lg);
    display: flex;
    flex-direction: column;
  }
  .menu a {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: 0 0.6rem;
    border-radius: var(--radius);
    color: var(--link);
    text-decoration: none;
    font-weight: 600;
  }
  .menu a:hover,
  .menu a:focus-visible {
    background: var(--accent-soft);
  }
  .hint {
    margin: 0 0.6rem 0.5rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  /* Am Handy über die ganze Breite, direkt unter dem Knopf (top: auto = an seiner Stelle im Fluss) */
  @media screen and (max-width: 760px) {
    .menu {
      position: fixed;
      top: auto;
      left: 0.75rem;
      right: 0.75rem;
      width: auto;
      margin-top: 0.35rem;
    }
  }
  @media (pointer: coarse) {
    summary {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
  }
  @media print {
    .export {
      display: none;
    }
  }
</style>
