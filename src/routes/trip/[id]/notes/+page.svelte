<script lang="ts">
  /**
   * Allgemeine Notizen der Reise (Packliste, ZTL-Regeln, Notfallnummern …), nicht an einen Ort gebunden.
   * Antippen zeigt die Notiz, Punkte lassen sich dort gleich abhaken; „Bearbeiten“ öffnet das Popup mit
   * Entwurf („Speichern“ schickt nur Geändertes, „Abbrechen“ verwirft). Angepinnte stehen oben und
   * erscheinen auch in der Tagesübersicht. Löschen bietet kurz „Rückgängig“ an.
   */
  import { onMount, tick, untrack } from "svelte";
  import type { PageData } from "./$types.js";
  import type { NoteItem, TripNote } from "$lib/types.js";
  import EditSheet from "$lib/components/EditSheet.svelte";
  import NoteView from "$lib/components/NoteView.svelte";
  import { isReadonly } from "$lib/offline.svelte.js";
  import { autogrow } from "$lib/autogrow.js";
  import { changedFields } from "$lib/draft.js";
  import { reveal, highlight } from "$lib/reveal.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";
  import { sortNotes, itemsProgress, preview, newItemId, resetItems, restoreNoteBody, MAX_ITEMS } from "$lib/notes.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  // Eigener Stand für schnelle Antworten; kommt die Seite neu vom Server, gilt der Server
  let notes = $state<TripNote[]>(untrack(() => data.notes));
  $effect(() => {
    notes = data.notes;
  });
  const sorted = $derived(sortNotes(notes));
  const readonly = $derived(isReadonly() || !data.notesOn);
  let error = $state<string | null>(null);

  let openId = $state<number | null>(null);
  const show = (id: number) => tick().then(() => reveal(`note-${id}`));
  function toggle(id: number) {
    openId = openId === id ? null : id;
    if (openId) show(id);
  }
  // aus der Tagesübersicht: …/notes#note-<id> klappt die Notiz auf
  onMount(() => {
    const m = /^#note-(\d+)$/.exec(location.hash);
    if (m) { openId = Number(m[1]); show(openId); }
  });

  const saved = (n: TripNote) => {
    error = null;
    const i = notes.findIndex((x) => x.id === n.id);
    notes = i < 0 ? [...notes, n] : notes.map((x) => (x.id === n.id ? n : x));
  };

  async function call(method: string, path: string, body?: unknown): Promise<Response | null> {
    try {
      const res = await fetch(`/api/trips/${trip.id}/notes${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) fail((await res.json().catch(() => null))?.message ?? "Die Notiz konnte nicht gespeichert werden.");
      return res.ok ? res : null;
    } catch {
      fail("Die Notiz konnte nicht gespeichert werden: keine Verbindung.");
      return null;
    }
  }

  // ── Popup zum Anlegen und Bearbeiten ──────────────────────
  type Draft = { title: string; body: string; items: NoteItem[]; pinned: boolean };
  /** null = neue Notiz */
  let sheet = $state<{ id: number | null } | null>(null);
  let start = $state.raw<Draft | null>(null);
  let draft = $state<Draft | null>(null);
  /** Text im Feld „Neuer Punkt“, noch nicht hinzugefügt */
  let newItem = $state("");
  let sheetError = $state<string | null>(null);
  let savingSheet = $state(false);
  const changes = $derived(draft && start ? changedFields(start, draft) : {});
  const dirty = $derived(Object.keys(changes).length > 0 || !!newItem.trim());

  function fail(text: string) {
    error = text;
    if (sheet) sheetError = text;
  }

  function openSheet(n: TripNote | null) {
    sheetError = null;
    newItem = "";
    const d: Draft = n
      ? { title: n.title, body: n.body, items: $state.snapshot(n.items) as NoteItem[], pinned: n.pinned }
      : { title: "", body: "", items: [], pinned: false };
    start = structuredClone(d);
    draft = d;
    sheet = { id: n?.id ?? null };
  }
  function closeSheet() {
    const id = sheet?.id;
    sheet = null;
    draft = start = null;
    sheetError = null;
    if (id) tick().then(() => highlight(`note-${id}`));
  }

  function addItem() {
    const text = newItem.trim();
    if (!text || !draft || draft.items.length >= MAX_ITEMS) return;
    draft.items = [...draft.items, { id: newItemId(), text, done: false }];
    newItem = "";
  }
  const editItem = (id: string, fields: Partial<NoteItem>) => {
    if (draft) draft.items = draft.items.map((i) => (i.id === id ? { ...i, ...fields } : i));
  };
  const removeItem = (id: string) => {
    if (draft) draft.items = draft.items.filter((i) => i.id !== id);
  };
  function moveItem(id: string, by: -1 | 1) {
    if (!draft) return;
    const i = draft.items.findIndex((x) => x.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= draft.items.length) return;
    const items = [...draft.items];
    [items[i], items[j]] = [items[j], items[i]];
    draft.items = items;
  }

  async function saveSheet() {
    if (savingSheet || !draft || !sheet) return;
    addItem(); // getippter, aber noch nicht hinzugefügter Punkt kommt mit
    if (!draft.title.trim()) { sheetError = "Bitte einen Titel eingeben."; return; }
    savingSheet = true;
    try {
      if (sheet.id === null) {
        const res = await call("POST", "", draft);
        if (!res) return;
        const n = (await res.json()) as TripNote;
        saved(n);
        openId = n.id;
        sheet = { id: n.id };
      } else if (Object.keys(changes).length) {
        const res = await call("PATCH", `/${sheet.id}`, changes);
        if (!res) return;
        saved((await res.json()) as TripNote);
      }
      closeSheet();
    } finally {
      savingSheet = false;
    }
  }

  async function setPinned(n: TripNote, pinned: boolean) {
    const res = await call("PATCH", `/${n.id}`, { pinned });
    if (res) { saved((await res.json()) as TripNote); show(n.id); }
  }

  async function remove(id: number) {
    const live = notes.find((x) => x.id === id);
    if (!live) return;
    const n = $state.snapshot(live) as TripNote;
    const res = await call("DELETE", `/${id}`);
    if (!res) return;
    closeSheet();
    notes = notes.filter((x) => x.id !== id);
    offerUndo(`„${n.title}“ gelöscht`, async () => {
      const again = await call("POST", "", restoreNoteBody(n));
      if (again) saved((await again.json()) as TripNote);
    });
  }

  const sub = (n: TripNote) => [itemsProgress(n.items), preview(n.body)].filter(Boolean).join(" · ");
</script>

<svelte:head>
  <title>{trip.name} – Notizen</title>
</svelte:head>

<div class="notes-page">
  <div class="top-bar">
    <a href="/trip/{trip.id}" class="back-link tabbar-dup">← Planung</a>
    <h1>📝 Notizen · {trip.name}</h1>
  </div>
  <p class="summary">Alles, was zur ganzen Reise gehört: Packliste, To-dos, Regeln, Notfallnummern. Notizen zu einem Ort stehen weiter beim Ort.</p>

  {#if !data.notesOn}
    <p class="alert" role="status">Notizen sind auf diesem Server noch nicht eingerichtet. Einmal <code>npm run setup-db</code> ausführen, dann geht es los.</p>
  {/if}
  {#if error && !sheet}<p class="alert" role="alert">⚠️ {error}</p>{/if}

  {#if !readonly}
    <button type="button" class="add-btn" onclick={() => { error = null; openSheet(null); }}>+ Notiz</button>
  {/if}

  <ul class="list">
    {#each sorted as n (n.id)}
      <li id="note-{n.id}" class:open={openId === n.id} class:pinned={n.pinned}>
        <button type="button" class="row" aria-expanded={openId === n.id} onclick={() => toggle(n.id)}>
          <span class="icon" aria-hidden="true">{n.pinned ? "📌" : n.items.length ? "☑️" : "📝"}</span>
          <span class="what">
            <strong>{n.title}</strong>
            {#if sub(n)}<small>{sub(n)}</small>{/if}
          </span>
        </button>
        {#if openId === n.id}
          <div class="view">
            <NoteView tripId={trip.id} note={n} {readonly} progress={false} onSaved={saved} onError={(t) => (error = t)} />
            <div class="actions">
              <button type="button" class="pin-btn" disabled={readonly} aria-pressed={n.pinned}
                onclick={() => setPinned(n, !n.pinned)}>{n.pinned ? "📌 Lösen" : "📌 Anpinnen"}</button>
              {#if n.updated_by_name}<span class="who">zuletzt: {n.updated_by_name}</span>{/if}
              <button type="button" class="edit-btn" disabled={readonly} onclick={() => openSheet(n)}>✏ Bearbeiten</button>
            </div>
          </div>
        {/if}
      </li>
    {:else}
      <li class="empty">Noch keine Notizen. Zum Beispiel „Packliste“, „ZTL-Regeln“ oder „Notfallnummern“ über „+ Notiz“ anlegen.</li>
    {/each}
  </ul>
</div>

{#if sheet && draft}
  <EditSheet
    title={sheet.id === null ? "➕ Neue Notiz" : `✏️ Du bearbeitest: ${start?.title ?? "Notiz"}`}
    {dirty}
    askText={sheet.id === null ? undefined : "Änderungen verwerfen?"}
    onClose={closeSheet}
    footer={sheetFooter}
  >
    {#if sheetError}<p class="sheet-error" role="alert">⚠️ {sheetError}</p>{/if}
    <div class="edit">
      <label>
        Titel
        <!-- svelte-ignore a11y_autofocus -->
        <textarea rows="1" class="title-field" use:autogrow={draft.title} bind:value={draft.title} maxlength="200"
          placeholder="z.B. Packliste" autofocus={sheet.id === null}></textarea>
      </label>
      <label>
        Text
        <textarea rows="4" use:autogrow={draft.body} bind:value={draft.body} maxlength="20000"
          placeholder="z.B. ZTL Florenz Mo–Fr 7:30–20:00, Kennzeichen beim Hotel melden"></textarea>
        <span class="field-hint">Links und Telefonnummern werden zu Knöpfen. Mit [Name](https://…) steht nur der Name da.</span>
      </label>

      <fieldset class="items-edit">
        <legend>Punkte zum Abhaken</legend>
        {#each draft.items as it, i (it.id)}
          <div class="item-row">
            <input type="checkbox" checked={it.done} aria-label="erledigt" onchange={(e) => editItem(it.id, { done: e.currentTarget.checked })} />
            <textarea rows="1" class="item-text title-field" use:autogrow={it.text} value={it.text} maxlength="300" aria-label="Punkt {i + 1}"
              onchange={(e) => e.currentTarget.value.trim() ? editItem(it.id, { text: e.currentTarget.value.trim() }) : removeItem(it.id)}></textarea>
            <button type="button" class="mini" aria-label="nach oben" disabled={i === 0} onclick={() => moveItem(it.id, -1)}>↑</button>
            <button type="button" class="mini" aria-label="nach unten" disabled={i === draft.items.length - 1} onclick={() => moveItem(it.id, 1)}>↓</button>
            <button type="button" class="mini del" aria-label="Punkt löschen" onclick={() => removeItem(it.id)}>✕</button>
          </div>
        {/each}
        <div class="item-row new">
          <input class="item-text" bind:value={newItem} maxlength="300" placeholder="Neuer Punkt, z.B. Warnwesten" enterkeyhint="enter"
            onkeydown={(e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); addItem(); } }} />
          <button type="button" class="add-item" disabled={!newItem.trim()} onclick={addItem}>+ Punkt</button>
        </div>
        {#if draft.items.some((i) => i.done)}
          <button type="button" class="link" onclick={() => draft && (draft.items = resetItems(draft.items))}>Alle Haken entfernen</button>
        {/if}
      </fieldset>

      <label class="pin">
        <input type="checkbox" bind:checked={draft.pinned} />
        <span>📌 Anpinnen: steht oben und erscheint in der Tagesübersicht</span>
      </label>

      {#if sheet.id !== null}
        {@const id = sheet.id}
        <div class="actions">
          <button type="button" class="delete" disabled={readonly} onclick={() => remove(id)}>🗑 Löschen</button>
        </div>
      {/if}
    </div>
  </EditSheet>
{/if}

{#snippet sheetFooter(close: () => void, typing: boolean)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  {#if sheet?.id === null}
    <button type="button" class="foot-btn primary" disabled={!draft?.title.trim() || savingSheet || readonly} onclick={saveSheet}>Anlegen</button>
  {:else}
    <button type="button" class="foot-btn primary" disabled={(!dirty && !typing) || savingSheet || readonly} onclick={saveSheet}>Speichern</button>
  {/if}
{/snippet}

<style>
  .notes-page {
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
  .sheet-error {
    margin: 0 0 0.6rem;
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
  }
  button,
  input,
  textarea {
    font: inherit;
  }
  .add-btn {
    display: block;
    width: 100%;
    min-height: var(--tap);
    margin: 0 0 0.6rem;
    padding: 0 0.9rem;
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
    scroll-margin-top: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .list > li.open {
    border-color: var(--accent-border);
  }
  .list > li.pinned {
    border-left: 4px solid var(--accent);
  }
  .list > li.empty {
    padding: 1rem;
    text-align: center;
    color: var(--muted);
    border-style: dashed;
    border-color: var(--border-strong);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    min-height: var(--tap);
    padding: 0.3rem 0.5rem;
    background: none;
    border: none;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .row .icon {
    font-size: 1.1rem;
  }
  .what {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .what strong {
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .what small {
    color: var(--muted);
    font-size: 0.78rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .view {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.2rem 0.6rem 0.7rem;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .who {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .pin-btn {
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .edit-btn {
    margin-left: auto;
    min-height: var(--tap);
    padding: 0 1rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
    cursor: pointer;
  }
  .delete {
    margin-left: auto;
    min-height: var(--tap);
    padding: 0 0.8rem;
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    cursor: pointer;
  }
  .edit {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .edit > label:not(.pin) {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .edit textarea,
  .item-text {
    font-weight: 400;
    font-size: 16px;
    color: var(--text);
    padding: 0.4rem 0.55rem;
    min-height: var(--tap);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-sizing: border-box;
    width: 100%;
  }
  .edit textarea {
    resize: vertical;
  }
  .field-hint {
    font-weight: 400;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .items-edit {
    margin: 0;
    padding: 0;
    border: none;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  .items-edit legend {
    padding: 0 0 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .item-row {
    display: flex;
    align-items: flex-start;
    gap: 0.3rem;
  }
  .item-row input[type="checkbox"],
  .pin input {
    width: 1.3rem;
    height: 1.3rem;
    flex: none;
    margin: 0 0.2rem;
    align-self: center;
    accent-color: var(--accent);
  }
  .item-row .item-text {
    flex: 1;
    min-width: 0;
  }
  textarea.item-text {
    resize: none;
    overflow: hidden;
  }
  .item-row.new {
    padding-left: 1.7rem;
  }
  .mini {
    flex: none;
    width: 2rem;
    min-height: var(--tap);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-2);
    cursor: pointer;
  }
  .mini:disabled {
    opacity: 0.35;
  }
  .mini.del {
    color: var(--danger);
  }
  .add-item {
    flex: none;
    min-height: var(--tap);
    padding: 0 0.8rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--text);
    font-weight: 600;
    cursor: pointer;
  }
  .add-item:disabled {
    opacity: 0.5;
  }
  .link {
    align-self: flex-start;
    background: none;
    border: none;
    color: var(--link);
    text-decoration: underline;
    cursor: pointer;
    padding: 0.2rem;
    min-height: 32px;
  }
  .pin {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: var(--tap);
    font-size: 0.88rem;
    cursor: pointer;
  }
  .foot-btn {
    flex: 1;
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: var(--radius-sm);
    font-weight: 700;
    cursor: pointer;
  }
  .foot-btn.primary {
    border: none;
    background: var(--accent);
    color: var(--on-accent);
  }
  .foot-btn.cancel {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .foot-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
