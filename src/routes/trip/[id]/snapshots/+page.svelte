<script lang="ts">
  /**
   * Zwischenstände der Planung: den jetzigen Stand (Einstellungen der Reise und alle Orte mit Unterkunft und
   * Parken) sichern und später dorthin zurückkehren. Kosten, Buchungen und Notizen bleiben dabei, wie sie sind.
   * Vor dem Wiederherstellen sagt die Seite, welche Orte (mit Buchungen und Dateien) wegfallen, und sichert
   * den jetzigen Stand automatisch, sodass sich auch das Wiederherstellen zurücknehmen lässt.
   */
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import type { PageData } from "./$types.js";
  import { isReadonly } from "$lib/offline.svelte.js";
  import { ask } from "$lib/confirm.svelte.js";
  import { dbTime, defaultSnapshotName, restoreImpact, snapshotSummary, type Snapshot } from "$lib/snapshots.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  let snapshots = $state<Snapshot[]>(untrack(() => data.snapshots));
  $effect(() => {
    snapshots = data.snapshots;
  });
  const readonly = $derived(isReadonly() || !data.snapshotsOn);
  let name = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  let done = $state<string | null>(null);

  async function call(method: string, path: string, body?: unknown): Promise<Response | null> {
    busy = true;
    error = done = null;
    try {
      const res = await fetch(`/api/trips/${trip.id}/snapshots${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok && res.status !== 409) error = (await res.json().catch(() => null))?.message ?? "Das hat nicht geklappt.";
      return res.ok || res.status === 409 ? res : null;
    } catch {
      error = "Keine Verbindung.";
      return null;
    } finally {
      busy = false;
    }
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    const res = await call("POST", "", { name, fallback: defaultSnapshotName(new Date()) });
    if (!res) return;
    snapshots = (await res.json()).snapshots;
    done = `Gesichert: „${snapshots[0]?.name ?? name}“.`;
    name = "";
  }

  async function restore(s: Snapshot) {
    const impact = restoreImpact(s.data, data.stops, data.bookings, data.tickets);
    const lost = [
      impact.bookings ? `${impact.bookings} Buchung${impact.bookings > 1 ? "en" : ""}` : "",
      impact.files ? `${impact.files} Datei${impact.files > 1 ? "en" : ""}` : "",
    ].filter(Boolean).join(" und ");
    const text = [
      `Die Planung wird auf „${s.name}“ zurückgesetzt: ${snapshotSummary(s.data)}.`,
      impact.removed.length ? `Wegfallen: ${impact.removed.join(", ")}${lost ? `, mit ${lost}` : ""}.` : "",
      impact.returning ? `Zurück kommen ${impact.returning} gelöschte${impact.returning > 1 ? "" : "r"} Ort${impact.returning > 1 ? "e" : ""}.` : "",
      "Kosten, Buchungen und Notizen bleiben sonst, wie sie sind. Der jetzige Stand wird vorher automatisch gesichert.",
    ].filter(Boolean).join(" ");
    if (!(await ask({ title: "Zwischenstand wiederherstellen?", text, ok: "Wiederherstellen", danger: impact.bookings + impact.files > 0 }))) return;
    const res = await call("POST", `/${s.id}`, { baseVersion: data.trip.stops_version, before: `Vor „${s.name}“ (${defaultSnapshotName(new Date()).slice(6)})` });
    if (!res) return;
    if (res.status === 409) {
      error = "Jemand hat die Orte gerade geändert. Die Seite ist jetzt auf dem neuen Stand; bitte noch einmal wiederherstellen.";
      await goto(location.pathname, { invalidateAll: true, noScroll: true });
      return;
    }
    await goto(`/trip/${trip.id}`, { invalidateAll: true });
  }

  async function remove(s: Snapshot) {
    if (!(await ask({ title: "Zwischenstand löschen?", text: `„${s.name}“ wird gelöscht. Die Planung selbst ändert sich nicht.`, ok: "Löschen", danger: true }))) return;
    const res = await call("DELETE", `/${s.id}`);
    if (res) snapshots = (await res.json()).snapshots;
  }

  function when(iso: string): string {
    const d = dbTime(iso);
    return d ? defaultSnapshotName(d).slice(6) : iso.slice(0, 16);
  }
</script>

<svelte:head>
  <title>Zwischenstände · {trip.name} – Roadtrip-Planer</title>
</svelte:head>

<div class="snap-page">
  <div class="top-bar">
    <a href="/trip/{trip.id}" class="back-link">← Planung</a>
    <h1>🕓 Zwischenstände · {trip.name}</h1>
  </div>
  <p class="summary">
    Sichert die Planung: Startdatum, Routen-Optionen und alle Orte mit Ruhetagen, Notizen, Unterkunft und Parken.
    Kosten, Buchungen und die Notizen-Seite gehören nicht dazu und bleiben beim Wiederherstellen, wie sie sind.
  </p>

  {#if !data.snapshotsOn}
    <p class="alert" role="status">Zwischenstände sind auf diesem Server noch nicht eingerichtet. Einmal <code>npm run setup-db</code> ausführen, dann geht es los.</p>
  {/if}
  {#if error}<p class="alert" role="alert">⚠️ {error}</p>{/if}
  {#if done}<p class="ok" role="status">✓ {done}</p>{/if}

  <form class="save" onsubmit={save}>
    <input bind:value={name} placeholder="Name, z.B. „Vor dem Umbau über die Toskana“" aria-label="Name des Zwischenstands" maxlength="80" disabled={readonly} />
    <button type="submit" class="save-btn" disabled={readonly || busy}>💾 Jetzt sichern</button>
  </form>

  <ul class="list">
    {#each snapshots as s (s.id)}
      <li class:auto={s.auto}>
        <div class="what">
          <strong>{s.name}</strong>
          <small>{when(s.created_at)}{s.created_by_name ? ` · ${s.created_by_name}` : ""}{s.auto ? " · automatisch" : ""}</small>
          <small>{snapshotSummary(s.data)}</small>
        </div>
        <div class="actions">
          <button type="button" class="restore" disabled={readonly || busy} onclick={() => restore(s)}>↩ Wiederherstellen</button>
          <button type="button" class="delete" disabled={readonly || busy} onclick={() => remove(s)} aria-label="„{s.name}“ löschen">🗑</button>
        </div>
      </li>
    {:else}
      <li class="empty">Noch keine Zwischenstände. Vor einem größeren Umbau der Route einfach „Jetzt sichern“ tippen.</li>
    {/each}
  </ul>
</div>

<style>
  .snap-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 0.75rem 0.75rem 2rem;
    font-size: 0.92rem;
  }
  .top-bar {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    margin-bottom: 0.4rem;
  }
  .top-bar h1 {
    flex: 1;
    margin: 0;
    font-size: 1.15rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .back-link {
    color: var(--link);
    text-decoration: none;
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .summary {
    margin: 0 0 0.6rem;
    color: var(--text-2);
    font-size: 0.85rem;
  }
  .alert,
  .ok {
    margin: 0 0 0.6rem;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
  }
  .ok {
    background: var(--accent-soft);
    color: var(--heading);
  }
  button,
  input {
    font: inherit;
  }
  .save {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0 0 0.8rem;
  }
  .save input {
    flex: 1 1 14rem;
    min-height: var(--tap);
    padding: 0 0.6rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: inherit;
  }
  .save-btn {
    flex: 0 0 auto;
    min-height: var(--tap);
    padding: 0 1rem;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    cursor: pointer;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .list > li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .list > li.auto {
    border-style: dashed;
  }
  .list > li.empty {
    padding: 1rem;
    justify-content: center;
    text-align: center;
    color: var(--muted);
    border-style: dashed;
    border-color: var(--border-strong);
  }
  .what {
    flex: 1 1 14rem;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .what small {
    color: var(--muted);
  }
  .actions {
    display: flex;
    gap: 0.4rem;
    margin-left: auto;
  }
  .restore {
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--heading);
    font-weight: 600;
    cursor: pointer;
  }
  .delete {
    min-height: var(--tap);
    padding: 0 0.8rem;
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
