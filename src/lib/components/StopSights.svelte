<script lang="ts">
  /**
   * Sehenswürdigkeiten eines Orts: abhaken, hinzufügen über die Adresssuche (Treffer in der Nähe zuerst)
   * oder, wenn onPickOnMap da ist, durch Tippen auf die Karte. Die Route ändern sie nicht.
   * Änderungen gehen sofort an den Server; die Liste hält der Aufrufer (onSaved, onRemoved).
   */
  import type { BookingFile, GeocodeResult, Sight, Stop } from "$lib/types.js";
  import EditSheet from "./EditSheet.svelte";
  import SightFiles from "./SightFiles.svelte";
  import { filesOf } from "$lib/tickets.js";
  import { linkParts } from "$lib/notes.js";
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
    /** Datenbank kann Notiz und Bilder (setup-db); filesOn: dazu der private Speicher */
    extrasOn?: boolean;
    filesOn?: boolean;
    /** alle Dateien der Reise (gefiltert wird hier) */
    files?: BookingFile[];
    onFileAdded?: (f: BookingFile) => void;
    onFileRemoved?: (id: number) => void;
    /** Sehenswürdigkeit, deren Fenster offen ist (von außen setzbar, z.B. aus dem Popup auf der Karte) */
    openId?: number | null;
    /** Fenster über „Fertig“ oder „Zurück“ geschlossen */
    onDetailClosed?: () => void;
  }
  let {
    tripId, stop, sights, readonly = false, big = false, onSaved, onRemoved, onPickOnMap, onShow,
    extrasOn = false, filesOn = false, files = [], onFileAdded, onFileRemoved,
    openId = $bindable(null), onDetailClosed,
  }: Props = $props();

  /** Sehenswürdigkeit im Popup (Name, Notiz, Bilder) */
  const open = $derived(openId === null ? undefined : sights.find((x) => x.id === openId && x.stop_id === stop.id));
  const imagesOf = (id: number) => filesOf(files, { sightId: id });
  /** Fenster erst nur zum Ansehen; ✏️ schaltet Name, Notiz und Bilder zum Bearbeiten frei */
  let editing = $state(false);
  $effect(() => { void openId; editing = false; });
  async function saveField(s: Sight, field: "title" | "notes", value: string) {
    const v = field === "title" ? value.trim() : value;
    if (field === "title" && !v) return;
    if (v === s[field]) return;
    const res = await call("PATCH", `/${s.id}`, { [field]: v });
    if (res) onSaved((await res.json()) as Sight);
  }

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
        {@const n = imagesOf(s.id).length}
        <li class:done={s.done}>
          <input class="box" type="checkbox" checked={s.done} disabled={readonly} aria-label="„{s.title}“ angeschaut" onchange={() => toggle(s)} />
          <button type="button" class="open" title="Notiz und Bilder" onclick={() => (openId = s.id)}>
            <span class="name">{s.title}</span>
            <small><span class="dist">{distanceFrom(origin.at, s)}</span>{#if s.notes}{" · 📝"}{/if}{#if n}{" · 🖼️ "}{n}{/if}{#if s.address && s.address !== s.title}{" · "}{s.address}{/if}</small>
          </button>
          {#if onShow}
            <button type="button" class="icon" title="Auf der Karte zeigen" aria-label="„{s.title}“ auf der Karte zeigen" onclick={() => onShow(s)}>🗺️</button>
          {/if}
          {#if nav}
            <a class="icon" href={nav} target="_blank" rel="noopener" title="Google Maps: Route dorthin" aria-label="Zu „{s.title}“ navigieren">🚘</a>
          {/if}
          {#if !readonly}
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

{#if open}
  {@const s = open}
  <EditSheet title="👀 {s.title}" closeLabel="✓ Fertig" onClose={() => { openId = null; onDetailClosed?.(); }}>
    <div class="detail">
      <div class="detail-top">
        <label class="check-big">
          <input type="checkbox" checked={s.done} disabled={readonly} onchange={() => toggle(s)} />
          {s.done ? "Angeschaut" : "Noch nicht angeschaut"}
        </label>
        {#if !readonly}
          <button type="button" class="edit-toggle" class:on={editing} aria-pressed={editing}
            title={editing ? "Bearbeiten beenden" : "Name, Notiz und Bilder bearbeiten"}
            onclick={() => { if (editing && document.activeElement instanceof HTMLElement) document.activeElement.blur(); editing = !editing; }}>
            {editing ? "🔒 Bearbeiten beenden" : "✏️ Bearbeiten"}
          </button>
        {/if}
      </div>
      <p class="meta">📏 {distanceFrom(origin.at, s)} Luftlinie ab {origin.label}{#if s.address && s.address !== s.title}<br />{s.address}{/if}</p>
      {#if editing}
        <label class="field">
          Name
          <input value={s.title} onchange={(e) => saveField(s, "title", e.currentTarget.value)} />
        </label>
      {/if}
      {#if extrasOn}
        {#if editing}
          <label class="field">
            Notiz
            <textarea rows="5" placeholder="Öffnungszeiten, Eintritt, was man nicht verpassen sollte…"
              value={s.notes} onchange={(e) => saveField(s, "notes", e.currentTarget.value)}></textarea>
          </label>
        {:else if s.notes}
          <p class="notes-view">{#each linkParts(s.notes) as p}{#if p.href}<a href={p.href} target={p.kind === "web" ? "_blank" : undefined} rel="noopener">{p.kind === "tel" ? "📞 " : ""}{p.label}</a>{:else}{p.text}{/if}{/each}</p>
        {/if}
        {#if filesOn && (editing || imagesOf(s.id).length)}
          <SightFiles {tripId} sightId={s.id} title={s.title} files={imagesOf(s.id)} readonly={readonly || !editing}
            onAdded={(f) => onFileAdded?.(f)} onRemoved={(id) => onFileRemoved?.(id)} />
        {:else if editing && !filesOn}
          <p class="meta">Bilder gehen erst, wenn der private Speicher eingerichtet ist.</p>
        {/if}
        {#if !editing && !s.notes && !imagesOf(s.id).length && !readonly}
          <p class="meta">Noch keine Notiz und keine Bilder. Tipp auf ✏️ Bearbeiten, um etwas hinzuzufügen.</p>
        {/if}
      {/if}
      {#if error}<p class="error" role="alert">⚠️ {error}</p>{/if}
      <div class="detail-actions">
        {#if onShow}<button type="button" class="pick" onclick={() => { openId = null; onShow(s); }}>🗺️ Auf der Karte</button>{/if}
        {#if navUrl(s.address, s.lat, s.lon)}<a class="pick" href={navUrl(s.address, s.lat, s.lon)} target="_blank" rel="noopener">🚘 Navigieren</a>{/if}
      </div>
    </div>
  </EditSheet>
{/if}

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
  .box {
    flex: none;
    width: 1.2rem;
    height: 1.2rem;
    margin: 0 0.3rem 0 0.1rem;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .big .box {
    width: 1.5rem;
    height: 1.5rem;
  }
  .open {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-height: 40px;
    padding: 0.2rem 0.2rem;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .big .open {
    min-height: var(--tap, 44px);
  }
  .detail {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
  }
  .detail-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .edit-toggle {
    min-height: var(--tap, 44px);
    padding: 0 0.9rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .edit-toggle.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .notes-view {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .check-big {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: var(--tap, 44px);
    font-weight: 600;
    cursor: pointer;
  }
  .check-big input {
    width: 1.5rem;
    height: 1.5rem;
    accent-color: var(--accent);
  }
  .meta {
    margin: 0;
    color: var(--text-2);
    font-size: 0.85rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .field input,
  .field textarea {
    min-height: 40px;
    padding: 0.4rem 0.5rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-weight: 400;
  }
  .detail-actions {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .detail-actions a.pick {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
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
