<script lang="ts">
  /**
   * Sehenswürdigkeiten eines Orts: abhaken, hinzufügen über die Adresssuche (Treffer in der Nähe zuerst)
   * oder, wenn onPickOnMap da ist, durch Tippen auf die Karte. Die Route ändern sie nicht.
   * Änderungen gehen sofort an den Server; die Liste hält der Aufrufer (onSaved, onRemoved).
   */
  import type { GeocodeResult, Sight, Stop } from "$lib/types.js";
  import { sightsOf, sightsProgress, sightTitle, restoreSightBody, sightOrigin, distanceFrom } from "$lib/sights.js";
  import { navUrl } from "$lib/gmaps.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";

  interface Props {
    tripId: number;
    stop: Stop;
    /** alle Sehenswürdigkeiten der Reise (gefiltert wird hier) */
    sights: Sight[];
    readonly?: boolean;
    /** große Knöpfe für unterwegs („Heute“) */
    big?: boolean;
    onSaved: (s: Sight) => void;
    onRemoved: (id: number) => void;
    /** Punkt auf der Karte setzen; bekommt den eingegebenen Namen (kann leer sein) */
    onPickOnMap?: (title: string) => void;
    /** Ort mit dieser Sehenswürdigkeit auf der Karte zeigen */
    onShow?: (s: Sight) => void;
  }
  let { tripId, stop, sights, readonly = false, big = false, onSaved, onRemoved, onPickOnMap, onShow }: Props = $props();

  const list = $derived(sightsOf(sights, stop.id));
  /** Von hier aus wird die Entfernung gerechnet (Unterkunft, sonst der Ort) */
  const origin = $derived(sightOrigin(stop));
  let error = $state<string | null>(null);
  let adding = $state(false);
  let query = $state("");
  let results = $state<GeocodeResult[]>([]);
  let searching = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  async function call(method: string, path: string, body?: unknown): Promise<Response | null> {
    error = null;
    try {
      const res = await fetch(`/api/trips/${tripId}/sights${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.ok) return res;
      let msg = "Speichern fehlgeschlagen.";
      try { msg = (await res.json()).message ?? msg; } catch { /* kein JSON */ }
      error = msg;
    } catch {
      error = "Keine Verbindung. Bitte später nochmal versuchen.";
    }
    return null;
  }

  async function toggle(s: Sight) {
    // sofort zeigen, bei Fehler zurück
    onSaved({ ...s, done: !s.done });
    const res = await call("PATCH", `/${s.id}`, { done: !s.done });
    if (res) onSaved((await res.json()) as Sight);
    else onSaved(s);
  }

  /** Sehenswürdigkeit, deren Name gerade geändert wird */
  let renaming = $state<number | null>(null);
  async function rename(s: Sight, value: string) {
    renaming = null;
    const title = value.trim();
    if (!title || title === s.title) return;
    const res = await call("PATCH", `/${s.id}`, { title });
    if (res) onSaved((await res.json()) as Sight);
  }

  async function remove(s: Sight) {
    const res = await call("DELETE", `/${s.id}`);
    if (!res) return;
    onRemoved(s.id);
    offerUndo(`„${s.title}“ gelöscht`, async () => {
      const again = await call("POST", "", restoreSightBody(s));
      if (again) onSaved((await again.json()) as Sight);
    });
  }

  function onInput() {
    clearTimeout(timer);
    const q = query.trim();
    const my = ++seq;
    if (q.length < 2) {
      results = [];
      searching = false;
      return;
    }
    timer = setTimeout(async () => {
      searching = true;
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&lat=${stop.lat}&lon=${stop.lon}`);
        const found = res.ok ? ((await res.json()) as GeocodeResult[]) : [];
        if (my === seq) results = found;
      } catch {
        if (my === seq) results = [];
      } finally {
        if (my === seq) searching = false;
      }
    }, 300);
  }

  async function add(r: GeocodeResult) {
    seq++;
    results = [];
    searching = false;
    const res = await call("POST", "", { stop_id: stop.id, title: sightTitle(r), address: r.label, lat: r.lat, lon: r.lon });
    if (!res) return;
    onSaved((await res.json()) as Sight);
    query = "";
  }

  function pickOnMap() {
    const title = query.trim();
    seq++;
    results = [];
    query = "";
    adding = false;
    onPickOnMap?.(title);
  }
</script>

<div class="sights" class:big>
  <div class="head">
    <span class="title">👀 Sehenswürdigkeiten</span>
    {#if list.length}<span class="progress">{sightsProgress(list)}</span>{/if}
  </div>
  {#if list.length || adding}<p class="origin">📏 Luftlinie ab {origin.label}</p>{/if}

  {#if list.length}
    <ul class="list">
      {#each list as s (s.id)}
        {@const nav = navUrl(s.address, s.lat, s.lon)}
        <li class:done={s.done}>
          {#if renaming === s.id}
            <!-- svelte-ignore a11y_autofocus -->
            <input class="rename" value={s.title} aria-label="Name" autofocus
              onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === "Escape") renaming = null; }}
              onblur={(e) => rename(s, e.currentTarget.value)} />
          {:else}
            <label class="check">
              <input type="checkbox" checked={s.done} disabled={readonly} onchange={() => toggle(s)} />
              <span class="text">
                <span class="name">{s.title}</span>
                <small><span class="dist">{distanceFrom(origin.at, s)}</span>{#if s.address && s.address !== s.title}{" · "}{s.address}{/if}</small>
              </span>
            </label>
          {/if}
          {#if onShow}
            <button type="button" class="icon" title="Auf der Karte zeigen" aria-label="„{s.title}“ auf der Karte zeigen" onclick={() => onShow(s)}>🗺️</button>
          {/if}
          {#if nav}
            <a class="icon" href={nav} target="_blank" rel="noopener" title="Google Maps: Route dorthin" aria-label="Zu „{s.title}“ navigieren">🚘</a>
          {/if}
          {#if !readonly}
            <button type="button" class="icon" title="Umbenennen" aria-label="„{s.title}“ umbenennen" onclick={() => (renaming = s.id)}>✏️</button>
            <button type="button" class="icon del" title="Löschen" aria-label="„{s.title}“ löschen" onclick={() => remove(s)}>✕</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if error}<p class="error" role="alert">⚠️ {error}</p>{/if}

  {#if !readonly}
    {#if adding}
      <div class="add">
        <input
          type="search"
          placeholder="Name oder Adresse, z.B. Uffizien"
          autocomplete="off"
          aria-label="Sehenswürdigkeit suchen"
          bind:value={query}
          oninput={onInput}
        />
        {#if results.length || searching}
          <ul class="results">
            {#if searching && !results.length}<li class="muted">Suche…</li>{/if}
            {#each results as r}
              <li><button type="button" onpointerdown={(e) => e.preventDefault()} onclick={() => add(r)}>{r.label} <span class="dist">· {distanceFrom(origin.at, r)}</span></button></li>
            {/each}
          </ul>
        {:else if query.trim().length >= 2}
          <p class="hint">Nichts gefunden.{onPickOnMap ? " Setz den Punkt einfach auf der Karte." : ""}</p>
        {/if}
        <div class="add-actions">
          {#if onPickOnMap}
            <button type="button" class="pick" onclick={pickOnMap}>📍 Auf der Karte setzen{query.trim() ? ` („${query.trim()}“)` : ""}</button>
          {/if}
          <button type="button" class="cancel" onclick={() => { adding = false; query = ""; results = []; }}>Fertig</button>
        </div>
      </div>
    {:else}
      <button type="button" class="add-btn" onclick={() => (adding = true)}>＋ Sehenswürdigkeit</button>
    {/if}
  {/if}
</div>

<style>
  .sights {
    margin: 0.4rem 0;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .title {
    font-weight: 600;
    color: var(--heading);
  }
  .progress,
  small,
  .hint,
  .muted {
    color: var(--text-2);
    font-size: 0.82rem;
  }
  .origin {
    margin: 0.1rem 0 0;
    color: var(--text-2);
    font-size: 0.8rem;
  }
  .dist {
    color: var(--text-2);
    font-weight: 600;
    white-space: nowrap;
  }
  .list {
    list-style: none;
    margin: 0.3rem 0 0;
    padding: 0;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-top: 1px solid var(--border);
  }
  .list li:first-child {
    border-top: none;
  }
  .check {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 40px;
    cursor: pointer;
  }
  .check input {
    flex: none;
    width: 1.2rem;
    height: 1.2rem;
    accent-color: var(--accent);
  }
  .big .check input {
    width: 1.5rem;
    height: 1.5rem;
  }
  .big .check {
    min-height: var(--tap, 44px);
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  li.done .name {
    text-decoration: line-through;
    color: var(--text-2);
  }
  .icon {
    flex: none;
    min-width: 36px;
    min-height: 36px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-2);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .big .icon {
    min-width: var(--tap, 44px);
    min-height: var(--tap, 44px);
  }
  .error {
    margin: 0.3rem 0;
    color: var(--danger);
    font-size: 0.85rem;
  }
  .add {
    margin-top: 0.35rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .rename {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0.3rem 0.5rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .add input {
    width: 100%;
    min-height: 40px;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .results {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    max-height: 14rem;
    overflow-y: auto;
  }
  .results li + li {
    border-top: 1px solid var(--border);
  }
  .results li.muted {
    padding: 0.45rem 0.6rem;
  }
  .results button {
    width: 100%;
    min-height: 40px;
    padding: 0.4rem 0.6rem;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .hint {
    margin: 0;
  }
  .add-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .add-btn,
  .pick,
  .cancel {
    min-height: 40px;
    padding: 0 0.75rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .add-btn {
    margin-top: 0.35rem;
    color: var(--accent);
    font-weight: 600;
  }
  .pick {
    flex: 1;
  }
</style>
