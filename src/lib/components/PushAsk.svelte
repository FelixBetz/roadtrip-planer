<script lang="ts">
  // Fragt nach dem Anmelden von sich aus nach Benachrichtigungen (Leiste oben), wenn shouldAsk es sagt.
  // Die Erlaubnis des Browsers kommt erst beim Tipp auf „Einschalten“; beide Arten sind dann an.
  import { LATER_KEY, parseLaterAt, shouldAsk } from "$lib/push.js";
  import { currentStatus, deviceInfo, enablePush } from "$lib/pushClient.js";

  let { publicKey }: { publicKey: string } = $props();

  let show = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let done = $state(false);

  $effect(() => {
    const d = deviceInfo();
    const base = { ...d, laterAt: parseLaterAt(localStorage.getItem(LATER_KEY)), now: Date.now() };
    if (!shouldAsk({ ...base, subscribed: false })) return;
    currentStatus()
      .then(({ status }) => (show = shouldAsk({ ...base, subscribed: status.subscribed })))
      .catch(() => undefined); // ohne Netz: beim nächsten Mal
  });

  async function enable() {
    error = null;
    busy = true;
    try {
      const r = await enablePush(publicKey, { morning_summary: true, evening_open: true, booking_reminder: true });
      if (r) done = true;
      else later(); // Erlaubnis nicht erteilt; blockiert fragt shouldAsk nicht mehr
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }

  function later() {
    localStorage.setItem(LATER_KEY, String(Date.now()));
    show = false;
  }
</script>

{#if show}
  <div class="push-ask" role="status">
    {#if done}
      <span>🔔 Benachrichtigungen sind an. Testen oder abschalten unter <a href="/account">Konto</a>.</span>
      <button type="button" onclick={() => (show = false)}>OK</button>
    {:else}
      <span>🔔 Nichts verpassen: Tagesplan und Erinnerungen aufs Handy.</span>
      <span class="buttons">
        <button type="button" class="primary" onclick={enable} disabled={busy}>Einschalten</button>
        <button type="button" class="close" onclick={later} disabled={busy} aria-label="Später" title="Später">×</button>
      </span>
      {#if error}<span class="err">{error}</span>{/if}
    {/if}
  </div>
{/if}

<style>
  .push-ask {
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
  button.close { padding: 0; width: 44px; font-size: 1.3rem; line-height: 1; }
  button.primary { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  a { color: var(--link); }
  .err { color: var(--danger); width: 100%; }
  @media print { .push-ask { display: none; } }
</style>
