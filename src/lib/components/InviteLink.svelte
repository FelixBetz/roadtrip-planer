<script lang="ts">
  // Einladungslink im Teilen-Dialog (nur für den Besitzer). Gespeichert ist nur der Hash: den Link
  // sieht man nur direkt nach dem Erzeugen; danach nur, dass einer gilt und bis wann.
  import { ask } from "$lib/confirm.svelte.js";
  let { tripId }: { tripId: number } = $props();

  let active = $state<{ expires_at: string } | null>(null);
  let link = $state<string | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let copied = $state(false);

  const date = (s: string) => new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "long" });

  async function call(method: "GET" | "POST" | "DELETE") {
    error = null;
    busy = true;
    try {
      const res = await fetch(`/api/trips/${tripId}/invite`, { method });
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
    call("GET").then((r) => { if (r !== undefined) active = r; });
  });

  async function create() {
    if (active && !(await ask({ title: "Neuen Einladungslink erzeugen?", text: "Der bisherige Link gilt dann nicht mehr.", ok: "Neu erzeugen", danger: true }))) return;
    const r = await call("POST");
    if (r) { link = r.url; active = { expires_at: r.expires_at }; copied = false; }
  }

  async function revoke() {
    if (!(await ask({ title: "Einladungslink zurückziehen?", text: "Wer ihn noch nicht geöffnet hat, kann damit nicht mehr beitreten.", ok: "Zurückziehen", danger: true }))) return;
    if ((await call("DELETE")) !== undefined) { active = null; link = null; }
  }

  async function share() {
    if (!link) return;
    if (navigator.share) {
      try { await navigator.share({ title: "Mitplanen", text: "Plan mit an unserer Reise:", url: link }); } catch { /* abgebrochen */ }
    } else {
      await navigator.clipboard.writeText(link);
      copied = true;
    }
  }
</script>

<div class="invite">
  <h4>Per Link einladen</h4>
  {#if link}
    <input class="link" readonly value={link} aria-label="Einladungslink" onfocus={(e) => e.currentTarget.select()} />
    <div class="row">
      <button type="button" onclick={share}>{copied ? "Kopiert" : "Teilen / Kopieren"}</button>
      <button type="button" class="link-btn" onclick={revoke} disabled={busy}>Zurückziehen</button>
    </div>
  {:else if active}
    <p>Ein Link gilt bis {date(active.expires_at)}.</p>
    <div class="row">
      <button type="button" onclick={create} disabled={busy}>Neuen Link erzeugen</button>
      <button type="button" class="link-btn" onclick={revoke} disabled={busy}>Zurückziehen</button>
    </div>
  {:else}
    <button type="button" onclick={create} disabled={busy}>Einladungslink erzeugen</button>
  {/if}
  <p class="hint">Wer den Link öffnet und sich anmeldet oder registriert, plant mit. Er gilt 7 Tage für beliebig viele Personen.</p>
  {#if error}<p class="err">{error}</p>{/if}
</div>

<style>
  .invite { border-top: 1px solid var(--border); margin-top: 0.75rem; padding-top: 0.75rem; display: flex; flex-direction: column; gap: 0.5rem; }
  h4 { margin: 0; font-size: 0.95rem; }
  p { margin: 0; font-size: 0.88rem; }
  .row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .link { width: 100%; min-height: 44px; padding: 0.5rem; border: 1px solid var(--border-strong); border-radius: var(--radius); font-size: 0.85rem; background: var(--bg); color: var(--text); box-sizing: border-box; }
  button { min-height: 44px; padding: 0.5rem 0.9rem; border-radius: var(--radius); border: 1px solid var(--border-strong); background: var(--accent); color: var(--on-accent); font-weight: 600; cursor: pointer; }
  .link-btn { background: none; color: var(--danger); border-color: transparent; font-weight: 500; }
  .hint { color: var(--muted); font-size: 0.8rem; }
  .err { color: var(--danger); }
</style>
