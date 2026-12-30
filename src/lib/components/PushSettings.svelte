<script lang="ts">
  // Benachrichtigungen auf diesem Gerät (Konto-Seite): Abo beim Push-Dienst des Browsers, gespeichert über /api/push.
  // Die Schalter gelten für dieses Gerät; jedes Gerät meldet man einzeln an.
  import { vapidKeyBytes } from "$lib/push.js";

  let { publicKey }: { publicKey: string } = $props();

  let supported = $state(true);
  let iosBrowser = $state(false);
  let permission = $state<NotificationPermission>("default");
  let sub = $state<PushSubscription | null>(null);
  let on = $state(false);
  let morning = $state(true);
  let evening = $state(true);
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let info = $state<string | null>(null);

  async function call(body: Record<string, unknown>) {
    error = null;
    busy = true;
    try {
      const res = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? res.statusText);
      return await res.json();
    } catch (e) {
      error = navigator.onLine ? (e as Error).message : "Ohne Netz geht das nicht.";
      return undefined;
    } finally {
      busy = false;
    }
  }

  function apply(r: { subscribed: boolean; morning_summary?: boolean; evening_open?: boolean }) {
    on = r.subscribed;
    if (r.subscribed) { morning = !!r.morning_summary; evening = !!r.evening_open; }
  }

  $effect(() => {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    iosBrowser = ios && !standalone;
    supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!supported) { loaded = true; return; }
    permission = Notification.permission;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then(async (s) => {
        sub = s;
        if (s) { const r = await call({ action: "status", endpoint: s.endpoint }); if (r) apply(r); }
      })
      .finally(() => (loaded = true));
  });

  async function enable() {
    error = null;
    info = null;
    permission = await Notification.requestPermission();
    if (permission !== "granted") return;
    try {
      const reg = await navigator.serviceWorker.ready;
      sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(publicKey) }));
    } catch (e) {
      error = `Anmelden beim Push-Dienst ging nicht: ${(e as Error).message}`;
      return;
    }
    const r = await call({ action: "subscribe", subscription: sub.toJSON(), morning_summary: morning, evening_open: evening });
    if (r) apply(r);
  }

  async function disable() {
    if (!sub) return;
    const r = await call({ action: "unsubscribe", endpoint: sub.endpoint });
    if (!r) return;
    apply(r);
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }

  async function savePrefs() {
    if (!sub) return;
    const r = await call({ action: "prefs", endpoint: sub.endpoint, morning_summary: morning, evening_open: evening });
    if (r) apply(r);
  }

  async function test() {
    if (!sub) return;
    info = null;
    if (await call({ action: "test", endpoint: sub.endpoint })) info = "Gesendet. Die Nachricht sollte gleich erscheinen.";
  }
</script>

<section class="card">
  <h2>Benachrichtigungen auf diesem Gerät</h2>
  {#if !supported}
    <p>Dieser Browser kann keine Benachrichtigungen empfangen.</p>
    {#if iosBrowser}
      <p class="hint">Am iPhone geht das nur in der installierten App: in Safari Teilen → „Zum Home-Bildschirm“, dann die App vom Home-Bildschirm öffnen und hier einschalten.</p>
    {/if}
  {:else if loaded}
    {#if on}
      <p class="ok" role="status">Eingeschaltet. Während einer Reise kommen:</p>
      <label class="check"><input type="checkbox" bind:checked={morning} onchange={savePrefs} disabled={busy} /> Morgens: Tagesüberblick</label>
      <label class="check"><input type="checkbox" bind:checked={evening} onchange={savePrefs} disabled={busy} /> Abends: Was für morgen noch offen ist</label>
      <div class="row">
        <button type="button" onclick={test} disabled={busy}>Testnachricht senden</button>
        <button type="button" class="secondary" onclick={disable} disabled={busy}>Ausschalten</button>
      </div>
    {:else if permission === "denied"}
      <p>Benachrichtigungen sind für diese App blockiert. Erlauben lässt sich das in den Einstellungen des Browsers bzw. des Handys.</p>
    {:else}
      <label class="check"><input type="checkbox" bind:checked={morning} /> Morgens: Tagesüberblick</label>
      <label class="check"><input type="checkbox" bind:checked={evening} /> Abends: Was für morgen noch offen ist</label>
      <button type="button" onclick={enable} disabled={busy}>Benachrichtigungen einschalten</button>
    {/if}
    <p class="hint">
      Morgens gegen 7 Uhr: Strecke, Fahrzeit, Unterkunft und Buchungen des Tages. Abends gegen 18 Uhr: was für morgen
      noch fehlt (Unterkunft, ZTL-Kennzeichen, Buchungen, Tickets); ist nichts offen, kommt nichts.
      {#if iosBrowser}Am iPhone nur in der App vom Home-Bildschirm (Safari: Teilen → „Zum Home-Bildschirm“).{/if}
    </p>
  {/if}
  {#if info}<p class="ok" role="status">{info}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  .card { background: var(--surface); border-radius: var(--radius-lg); box-shadow: var(--shadow); padding: 1.1rem; margin-bottom: 1rem; display: flex; flex-direction: column; gap: 0.6rem; }
  h2 { margin: 0 0 0.15rem; font-size: 1.1rem; color: var(--heading); }
  p { margin: 0; font-size: 0.9rem; }
  .row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .check { display: flex; flex-direction: row; align-items: center; gap: 0.6rem; min-height: 44px; font-size: 0.95rem; cursor: pointer; }
  .check input { width: 22px; height: 22px; flex: none; }
  button { min-height: 44px; padding: 0.65rem 1rem; background: var(--accent); color: var(--on-accent); border: none; border-radius: var(--radius); font-size: 1rem; font-weight: 600; cursor: pointer; align-self: flex-start; }
  button.secondary { background: var(--bg); color: var(--text); border: 1px solid var(--border-strong); font-weight: 500; }
  .hint { color: var(--muted); font-size: 0.85rem; }
  .ok { background: var(--success-bg); color: var(--success); border-radius: var(--radius); padding: 0.6rem 0.8rem; }
  .error { background: var(--danger-soft); color: var(--danger); border-radius: var(--radius); padding: 0.6rem 0.8rem; }
</style>
