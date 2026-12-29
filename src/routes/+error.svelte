<script lang="ts">
  // Fehlerseite mit Weg zurück: in der installierten App gibt es keine Zurück-Taste des Browsers
  import { page } from "$app/state";
</script>

<svelte:head>
  <title>Fehler – Roadtrip-Planer</title>
</svelte:head>

<main class="error-page">
  <h1>{page.status === 404 ? "Seite nicht gefunden" : "Da ist etwas schiefgelaufen"}</h1>
  {#if page.error?.message && page.status !== 404}<p>{page.error.message}</p>{/if}
  <div class="actions">
    <a href="/">Zu meinen Reisen</a>
    <button type="button" onclick={() => history.back()}>Zurück</button>
  </div>
</main>

<style>
  .error-page {
    max-width: 26rem;
    margin: 18vh auto 0;
    padding: 1.5rem;
    text-align: center;
    font-family: system-ui, -apple-system, sans-serif;
  }
  h1 {
    color: var(--heading);
    font-size: 1.4rem;
  }
  p {
    color: var(--text-2);
  }
  .actions {
    display: flex;
    gap: 0.6rem;
    justify-content: center;
    flex-wrap: wrap;
    margin-top: 1.5rem;
  }
  a,
  button {
    font: inherit;
    font-weight: 600;
    min-height: 44px;
    padding: 0 1.1rem;
    border-radius: var(--radius);
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    cursor: pointer;
  }
  a {
    background: var(--brand);
    color: var(--on-accent);
  }
  button {
    background: var(--surface);
    color: var(--heading);
    border: 1px solid var(--accent-border);
  }
</style>
