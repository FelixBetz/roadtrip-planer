<script lang="ts">
  // Leiste oben: „Als App installieren“ (Dialog des Browsers) bzw. Anleitung für Safari auf iPhone/iPad.
  // Wann sie kommt, entscheidet installOffer in $lib/install.ts.
  import { install, installLater, promptInstall } from "$lib/install.svelte.js";
</script>

{#if install.offer === "prompt"}
  <div class="install-ask" role="status">
    <span>📲 Roadtrip-Planer als App installieren? Startet schneller, funktioniert offline und kann Benachrichtigungen schicken.</span>
    <span class="buttons">
      <button type="button" class="primary" onclick={promptInstall}>Installieren</button>
      <button type="button" onclick={installLater}>Später</button>
    </span>
  </div>
{:else if install.offer === "ios"}
  <div class="install-ask" role="status">
    <span>
      📲 Als App installieren: unten auf <strong>Teilen</strong>
      <svg class="share" viewBox="0 0 24 24" aria-label="Teilen-Symbol"><path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
      tippen, dann <strong>„Zum Home-Bildschirm“</strong>. Startet schneller, funktioniert offline und kann Benachrichtigungen schicken.
    </span>
    <span class="buttons">
      <button type="button" onclick={installLater}>Später</button>
    </span>
  </div>
{/if}

<style>
  .install-ask {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.4rem 0.8rem;
    padding: 0.55rem 0.8rem;
    font: 0.88rem/1.4 var(--font);
    text-align: center;
    background: var(--accent-soft);
    color: var(--heading);
    border-bottom: 1px solid var(--accent-border);
  }
  .buttons { display: inline-flex; gap: 0.5rem; }
  button {
    font: inherit;
    font-weight: 600;
    min-height: 44px;
    padding: 0 1rem;
    border-radius: 999px;
    border: 1px solid currentColor;
    background: var(--surface);
    color: inherit;
    cursor: pointer;
  }
  button.primary { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  .share { width: 1.1em; height: 1.1em; vertical-align: -0.15em; }
  @media print { .install-ask { display: none; } }
</style>
