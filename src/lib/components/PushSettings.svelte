<script lang="ts">
  // Benachrichtigungen auf diesem Gerät (Konto-Seite). Die Schalter gelten für dieses Gerät;
  // jedes Gerät meldet man einzeln an. Logik in $lib/pushClient.ts.
  import { currentStatus, deviceInfo, disablePush, enablePush, pushApi, type PushStatus } from "$lib/pushClient.js";

  let { publicKey }: { publicKey: string } = $props();

  let supported = $state(true);
  let iosBrowser = $state(false);
  let permission = $state<NotificationPermission>("default");
  let sub = $state<PushSubscription | null>(null);
  let on = $state(false);
  let morning = $state(true);
  let evening = $state(true);
  let reminder = $state(true);
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let info = $state<string | null>(null);

  /** Eine Aktion mit Sperre und Fehlermeldung */
  async function run<T>(f: () => Promise<T>): Promise<T | undefined> {
    error = null;
    busy = true;
    try {
      return await f();
    } catch (e) {
      error = (e as Error).message;
      return undefined;
    } finally {
      busy = false;
    }
  }

  function apply(r: PushStatus) {
    on = r.subscribed;
    if (r.subscribed) { morning = !!r.morning_summary; evening = !!r.evening_open; reminder = r.booking_reminder !== false; }
  }

  $effect(() => {
    const d = deviceInfo();
    iosBrowser = d.ios && !d.standalone;
    supported = d.supported;
    permission = d.permission;
    if (!supported) { loaded = true; return; }
    run(currentStatus).then((r) => { if (r) { sub = r.sub; apply(r.status); } }).finally(() => (loaded = true));
  });

  async function enable() {
    info = null;
    const r = await run(() => enablePush(publicKey, { morning_summary: morning, evening_open: evening, booking_reminder: reminder }));
    permission = Notification.permission;
    if (r) { sub = r.sub; apply(r.status); }
  }

  async function disable() {
    if (!sub) return;
    const s = sub;
    const r = await run(() => disablePush(s));
    if (r) { apply(r); sub = null; }
  }

  async function savePrefs() {
    if (!sub) return;
    const endpoint = sub.endpoint;
    const r = await run(() => pushApi({ action: "prefs", endpoint, morning_summary: morning, evening_open: evening, booking_reminder: reminder }));
    if (r) apply(r);
  }

  async function test() {
    if (!sub) return;
    info = null;
    const endpoint = sub.endpoint;
    if (await run(() => pushApi({ action: "test", endpoint }))) info = "Gesendet. Die Nachricht sollte gleich erscheinen.";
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
      <label class="check"><input type="checkbox" bind:checked={reminder} onchange={savePrefs} disabled={busy} /> Vor Buchungen erinnern (2 Stunden vorher)</label>
      <div class="row">
        <button type="button" onclick={test} disabled={busy}>Testnachricht senden</button>
        <button type="button" class="secondary" onclick={disable} disabled={busy}>Ausschalten</button>
      </div>
    {:else if permission === "denied"}
      <p>Benachrichtigungen sind für diese App blockiert. Erlauben lässt sich das in den Einstellungen des Browsers bzw. des Handys.</p>
    {:else}
      <label class="check"><input type="checkbox" bind:checked={morning} /> Morgens: Tagesüberblick</label>
      <label class="check"><input type="checkbox" bind:checked={evening} /> Abends: Was für morgen noch offen ist</label>
      <label class="check"><input type="checkbox" bind:checked={reminder} /> Vor Buchungen erinnern (2 Stunden vorher)</label>
      <button type="button" onclick={enable} disabled={busy}>Benachrichtigungen einschalten</button>
    {/if}
    <p class="hint">
      Morgens gegen 7 Uhr: Strecke, Fahrzeit, Unterkunft und Buchungen des Tages. Abends gegen 18 Uhr: was für morgen
      noch fehlt (Unterkunft, ZTL-Kennzeichen, Buchungen, Tickets); ist nichts offen, kommt nichts. Vor gebuchten
      Terminen mit Uhrzeit eine Erinnerung 2 Stunden vorher.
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
