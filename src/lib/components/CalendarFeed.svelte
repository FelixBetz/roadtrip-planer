<script lang="ts">
  // Kalender-Abo im Menü „Exportieren“: ein geheimer Link je Person und Reise, jederzeit wieder kopierbar.
  // Abos von vor dem 2026-12-30 haben keinen gespeicherten Link (nur den Hash): die laufen weiter,
  // zum Kopieren braucht es einmal einen neuen.
  import { ask } from "$lib/confirm.svelte.js";
  import BetaBadge from "./BetaBadge.svelte";
  let { tripId }: { tripId: number } = $props();

  interface Feed { with_refs: boolean; created_at: string; last_fetch: string | null; url: string | null; google: string | null }
  let active = $state<Feed | null>(null);
  let loaded = $state(false);
  let withRefs = $state(false);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let copied = $state(false);

  const when = (s: string) =>
    new Date(s).toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

  async function call(method: "GET" | "POST" | "DELETE", body?: unknown) {
    error = null;
    busy = true;
    try {
      const res = await fetch(`/api/trips/${tripId}/calendar-feed`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? res.statusText);
      return await res.json();
    } catch (e) {
      error = navigator.onLine ? (e as Error).message : "Ohne Netz geht das nicht.";
      return undefined;
    } finally {
      busy = false;
    }
  }

  $effect(() => {
    call("GET").then((r) => {
      if (r !== undefined) { active = r; withRefs = r?.with_refs ?? false; }
      loaded = true;
    });
  });

  async function create() {
    if (active && !(await ask({ title: "Neuen Abo-Link erzeugen?", text: "Der bisherige Link liefert dann nichts mehr. Im Kalender musst du das Abo mit dem neuen Link neu hinzufügen.", ok: "Neu erzeugen", danger: true }))) return;
    const r = await call("POST", { with_refs: withRefs });
    if (r) { active = r; withRefs = r.with_refs; copied = false; }
  }

  async function revoke() {
    if (!(await ask({ title: "Kalender-Abo abschalten?", text: "Der Link liefert danach nichts mehr. Den Kalender selbst entfernst du in Google Kalender (oder deiner Kalender-App).", ok: "Abschalten", danger: true }))) return;
    if ((await call("DELETE")) !== undefined) active = null;
  }

  async function copy() {
    if (!active?.url) return;
    try {
      await navigator.clipboard.writeText(active.url);
      copied = true;
    } catch {
      error = "Kopieren ging nicht. Link im Feld markieren und kopieren.";
    }
  }
</script>

<div class="feed">
  <h4>📅 Kalender abonnieren <BetaBadge title="Beta: neu und noch wenig erprobt. Wann Google Änderungen abholt, bestimmt Google." /></h4>
  {#if active}
    <p>
      Abo aktiv{active.with_refs ? ", mit Buchungsnummern" : ""}. Zuletzt abgerufen:
      {active.last_fetch ? when(active.last_fetch) : "noch nie"}.
    </p>
    {#if active.url && active.google}
      <a class="google" href={active.google} target="_blank" rel="noopener noreferrer">In Google Kalender abonnieren</a>
      <input class="link" readonly value={active.url} aria-label="Abo-Link" onfocus={(e) => e.currentTarget.select()} />
      <button type="button" onclick={copy}>{copied ? "Kopiert" : "Link kopieren"}</button>
      <p class="hint">
        Am besten am PC öffnen: Google Kalender kann Abos nur im Browser hinzufügen, danach erscheint der
        Kalender von selbst in der App am Handy. Für Apple-Kalender, Outlook usw. den Link kopieren.
      </p>
    {:else}
      <p class="hint">
        Dieses Abo läuft weiter, sein Link lässt sich aber nicht mehr anzeigen. Zum Kopieren einmal einen neuen
        erzeugen und das Abo im Kalender damit neu hinzufügen.
      </p>
    {/if}
    <details class="more">
      <summary>Neuer Link oder abschalten</summary>
      <label class="check"><input type="checkbox" bind:checked={withRefs} /> Buchungsnummern und Buchungslinks mitschicken</label>
      <div class="row">
        <button type="button" onclick={create} disabled={busy}>Neuen Link erzeugen</button>
        <button type="button" class="link-btn" onclick={revoke} disabled={busy}>Abschalten</button>
      </div>
    </details>
  {:else if loaded}
    <label class="check"><input type="checkbox" bind:checked={withRefs} /> Buchungsnummern und Buchungslinks mitschicken</label>
    <button type="button" onclick={create} disabled={busy}>Abo-Link erzeugen</button>
  {/if}
  <p class="hint">
    Änderungen an der Reise kommen von selbst in deinen Kalender. Google holt sie nur alle paar Stunden ab,
    manchmal erst nach einem Tag. Wer den Link kennt, sieht die Termine ohne Anmeldung.
  </p>
  {#if error}<p class="err">{error}</p>{/if}
</div>

<style>
  .feed { border-top: 1px solid var(--border); margin-top: 0.25rem; padding: 0.6rem 0.6rem 0.25rem; display: flex; flex-direction: column; gap: 0.5rem; }
  h4 { margin: 0; font-size: 0.95rem; }
  p { margin: 0; font-size: 0.88rem; }
  .row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .check { display: flex; gap: 0.5rem; align-items: center; min-height: 44px; font-size: 0.88rem; cursor: pointer; }
  .check input { width: 1.2rem; height: 1.2rem; }
  .link { width: 100%; min-height: 44px; padding: 0.5rem; border: 1px solid var(--border-strong); border-radius: var(--radius); font-size: 0.85rem; background: var(--bg); color: var(--text); box-sizing: border-box; }
  button, .google { min-height: 44px; padding: 0.5rem 0.9rem; border-radius: var(--radius); border: 1px solid var(--border-strong); background: var(--accent); color: var(--on-accent); font-weight: 600; cursor: pointer; }
  .google { display: flex; align-items: center; justify-content: center; text-decoration: none; }
  .link-btn { background: none; color: var(--danger); border-color: transparent; font-weight: 500; }
  .hint { color: var(--muted); font-size: 0.8rem; }
  .more summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; font-size: 0.88rem; color: var(--link); }
  .more[open] { display: flex; flex-direction: column; gap: 0.5rem; }
  .err { color: var(--danger); }
</style>
