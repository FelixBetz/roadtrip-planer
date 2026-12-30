<script lang="ts">
  /**
   * Allgemeine Notizen der Reise (Packliste, ZTL-Regeln, Notfallnummern …), nicht an einen Ort gebunden.
   * Antippen zeigt die Notiz, Punkte lassen sich dort gleich abhaken; „Bearbeiten“ öffnet das Popup mit
   * Entwurf („Speichern“ schickt nur Geändertes, „Abbrechen“ verwirft). Angepinnte stehen oben und
   * erscheinen auch in der Tagesübersicht. Löschen bietet kurz „Rückgängig“ an.
   */
  import { onMount, tick, untrack } from "svelte";
  import type { PageData } from "./$types.js";
  import type { NoteItem, NoteKind, TripNote } from "$lib/types.js";
  import EditSheet from "$lib/components/EditSheet.svelte";
  import NoteView from "$lib/components/NoteView.svelte";
  import { isReadonly } from "$lib/offline.svelte.js";
  import { autogrow } from "$lib/autogrow.js";
  import { changedFields } from "$lib/draft.js";
  import { reveal, highlight } from "$lib/reveal.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";
  import { looksLikeUrl } from "$lib/linkTitle.js";
  import {
    sortNotes, newItemId, resetItems, linkHref, shortUrl, singleLink, restoreNoteBody, noteSummary, hasEntries, hasValue,
    NOTE_KINDS, NOTE_KIND_LABEL, NOTE_KIND_ICON, NOTE_KIND_HINT, MAX_ITEMS,
  } from "$lib/notes.js";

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
  type Draft = { title: string; kind: NoteKind; body: string; items: NoteItem[]; pinned: boolean };
  /** id null = neue Notiz; choosing = erst die Art wählen */
  let sheet = $state<{ id: number | null; choosing?: boolean } | null>(null);
  let start = $state.raw<Draft | null>(null);
  let draft = $state<Draft | null>(null);
  /** Felder „Neuer Eintrag“ (Name bzw. Punkt, dazu Adresse oder Nummer), noch nicht hinzugefügt */
  let newItem = $state("");
  let newValue = $state("");
  let sheetError = $state<string | null>(null);
  let savingSheet = $state(false);
  const changes = $derived(draft && start ? changedFields(start, draft) : {});
  const dirty = $derived(!sheet?.choosing && (Object.keys(changes).length > 0 || !!newItem.trim() || !!newValue.trim()));

  function fail(text: string) {
    error = text;
    if (sheet) sheetError = text;
  }

  function openSheet(n: TripNote | null) {
    sheetError = null;
    newItem = newValue = "";
    const d: Draft = n
      ? { title: n.title, kind: n.kind, body: n.body, items: $state.snapshot(n.items) as NoteItem[], pinned: n.pinned }
      : { title: "", kind: "text", body: "", items: [], pinned: false };
    start = structuredClone(d);
    draft = d;
    sheet = { id: n?.id ?? null, choosing: !n };
  }
  /** Neue Notiz: Art gewählt, weiter zum Formular */
  function choose(k: NoteKind) {
    if (!draft || !sheet) return;
    draft.kind = k;
    if (start) start = { ...start, kind: k };
    sheet = { id: null };
  }
  function closeSheet() {
    const id = sheet?.id;
    sheet = null;
    draft = start = null;
    sheetError = null;
    if (id) tick().then(() => highlight(`note-${id}`));
  }

  function addItem() {
    if (!draft || draft.items.length >= MAX_ITEMS) return;
    const value = hasValue(draft.kind) ? newValue.trim() : "";
    // ohne Namen ist die Adresse bzw. Nummer der Name
    const href = draft.kind === "links" ? linkHref(value) : "";
    // Link ohne Namen: erst die kurze Domain, dann der Titel der Seite, sobald er da ist
    const named = newItem.trim();
    const text = named || (href ? shortUrl(href) : value);
    if (!text) return;
    const id = newItemId();
    draft.items = [...draft.items, value ? { id, text, done: false, value } : { id, text, done: false }];
    newItem = newValue = "";
    if (href && (!named || looksLikeUrl(named))) fillTitle(id, href, text);
  }
  /** Seitentitel holen und als Namen eintragen, solange der Name noch der Platzhalter ist */
  async function fillTitle(id: string, href: string, placeholder: string) {
    try {
      const res = await fetch(`/api/link-title?url=${encodeURIComponent(href)}`);
      const title = res.ok ? ((await res.json()) as { title: string }).title : "";
      if (!title || !draft) return;
      const it = draft.items.find((i) => i.id === id);
      if (it && it.text === placeholder) editItem(id, { text: title });
    } catch {
      // ohne Titel bleibt die kurze Domain
    }
  }
  /** Enter im Feld „Neuer Eintrag“: im Namensfeld weiter zur Adresse/Nummer, sonst hinzufügen */
  function onNewKey(e: KeyboardEvent, last: boolean) {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (!last) (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLInputElement>(".new-value")?.focus();
    else {
      addItem();
      (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLInputElement>(".new-name")?.focus();
    }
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

  // ── Link-Notiz: genau eine Adresse, der Titel der Notiz ist ihr Name ──
  /** eine Link-Notiz (alte mit mehreren Links behalten die Liste) */
  const single = $derived(!!draft && draft.kind === "links" && draft.items.length <= 1);
  const linkAddr = $derived(draft?.items[0]?.value ?? "");
  function setLinkAddr(v: string) {
    if (!draft) return;
    const value = v.trim();
    const old = draft.items[0];
    draft.items = value ? [{ id: old?.id ?? newItemId(), text: draft.title.trim() || value, done: false, value }] : [];
    const href = linkHref(value);
    // noch kein Titel: den der Seite vorschlagen (du kannst ihn danach ändern)
    if (href && !draft.title.trim()) suggestTitle(href);
  }
  let titleBusy = $state(false);
  async function suggestTitle(href: string) {
    titleBusy = true;
    try {
      const res = await fetch(`/api/link-title?url=${encodeURIComponent(href)}`);
      const title = res.ok ? ((await res.json()) as { title: string }).title : "";
      if (draft && !draft.title.trim() && linkHref(draft.items[0]?.value) === href) draft.title = title || shortUrl(href);
    } catch {
      if (draft && !draft.title.trim()) draft.title = shortUrl(href);
    } finally {
      titleBusy = false;
    }
  }

  async function saveSheet() {
    if (savingSheet || !draft || !sheet) return;
    if (single) {
      // ohne eigenen Titel: die kurze Domain; der Eintrag trägt den Titel der Notiz
      const href = linkHref(draft.items[0]?.value);
      if (!draft.title.trim() && href) draft.title = shortUrl(href);
      if (draft.items[0]) draft.items = [{ ...draft.items[0], text: draft.title.trim() || draft.items[0].text }];
    } else addItem(); // getippter, aber noch nicht hinzugefügter Punkt kommt mit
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

  const sub = noteSummary;
  /** Beschriftungen des Eintrags-Editors je Art */
  const ENTRY: Record<NoteKind, { legend: string; name: string; value?: string; valueMode?: "url" | "tel"; add: string }> = {
    text: { legend: "Punkte zum Abhaken", name: "Neuer Punkt", add: "+ Punkt" },
    checklist: { legend: "Punkte zum Abhaken", name: "Neuer Punkt, z.B. Warnwesten", add: "+ Punkt" },
    links: { legend: "Links", name: "Name, z.B. Fährplan", value: "Adresse, z.B. aferry.de", valueMode: "url", add: "+ Link" },
    contacts: { legend: "Kontakte", name: "Name, z.B. ADAC Notruf", value: "Nummer, z.B. +49 89 22 22 22", valueMode: "tel", add: "+ Kontakt" },
  };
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
      {@const direct = singleLink(n)}
      <li id="note-{n.id}" class:open={openId === n.id} class:pinned={n.pinned}>
        {#snippet rowContent()}
          <span class="icon" aria-hidden="true">{NOTE_KIND_ICON[n.kind] ?? "📝"}</span>
          <span class="what">
            <strong>{n.title}</strong>
            {#if sub(n)}<small>{sub(n)}</small>{/if}
          </span>
          {#if n.pinned}<span class="pin-tag" title="angepinnt">📌</span>{/if}
        {/snippet}
        {#if direct}
          <!-- Notiz mit genau einem Link: die Zeile öffnet den Link, „⋯“ klappt Anpinnen und Bearbeiten auf -->
          <div class="row-line">
            <a class="row" href={direct} target="_blank" rel="noopener" title={direct}>{@render rowContent()}<span class="go" aria-hidden="true">↗</span></a>
            <button type="button" class="more" aria-label="Mehr zu {n.title}" aria-expanded={openId === n.id} onclick={() => toggle(n.id)}>⋯</button>
          </div>
        {:else}
          <button type="button" class="row" aria-expanded={openId === n.id} onclick={() => toggle(n.id)}>{@render rowContent()}</button>
        {/if}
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
    title={sheet.id === null ? (sheet.choosing ? "➕ Neue Notiz: welche Art?" : `➕ Neue Notiz: ${NOTE_KIND_LABEL[draft.kind]}`) : `✏️ Du bearbeitest: ${start?.title ?? "Notiz"}`}
    {dirty}
    askText={sheet.id === null ? undefined : "Änderungen verwerfen?"}
    onClose={closeSheet}
    footer={sheet.choosing ? undefined : sheetFooter}
  >
    {#if sheetError}<p class="sheet-error" role="alert">⚠️ {sheetError}</p>{/if}
    {#if sheet.choosing}
      <div class="choices">
        {#each NOTE_KINDS as k}
          <button type="button" class="choice" onclick={() => choose(k)}>
            <span class="choice-title">{NOTE_KIND_ICON[k]} {NOTE_KIND_LABEL[k]}</span>
            <span class="choice-sub">{NOTE_KIND_HINT[k]}</span>
          </button>
        {/each}
      </div>
    {:else}
    {@const E = ENTRY[draft.kind]}
    <div class="edit">
      {#if sheet.id !== null}
        <div class="kinds" role="group" aria-label="Art der Notiz">
          {#each NOTE_KINDS as k}
            <button type="button" class="kind" class:on={draft.kind === k} aria-pressed={draft.kind === k}
              onclick={() => draft && (draft.kind = k)}>{NOTE_KIND_ICON[k]} {NOTE_KIND_LABEL[k]}</button>
          {/each}
        </div>
      {/if}
      <label>
        Titel
        <!-- svelte-ignore a11y_autofocus -->
        <textarea rows="1" class="title-field" use:autogrow={draft.title} bind:value={draft.title} maxlength="200"
          placeholder={draft.kind === "checklist" ? "z.B. Packliste" : draft.kind === "links" ? (titleBusy ? "Titel der Seite wird geholt …" : "eigener Titel, z.B. Fährplan Elba") : draft.kind === "contacts" ? "z.B. Notfallnummern" : "z.B. ZTL-Regeln"}
          autofocus={sheet.id === null}></textarea>
      </label>

      {#if single}
        <label>
          Adresse
          <input class="item-text" type="url" inputmode="url" autocomplete="off" maxlength="500" value={linkAddr}
            placeholder="z.B. toremar.it/de/fahrplan" onchange={(e) => setLinkAddr(e.currentTarget.value)} />
        </label>
      {/if}
      {#if !single && (hasEntries(draft.kind) || draft.items.length)}
        <fieldset class="items-edit">
          <legend>{E.legend}</legend>
          {#each draft.items as it, i (it.id)}
            <div class="item-row" class:two={hasValue(draft.kind)}>
              {#if !hasValue(draft.kind)}
                <input type="checkbox" checked={it.done} aria-label="erledigt" onchange={(e) => editItem(it.id, { done: e.currentTarget.checked })} />
              {/if}
              <div class="item-fields">
                <textarea rows="1" class="item-text title-field" use:autogrow={it.text} value={it.text} maxlength="300" aria-label="{E.legend} {i + 1}"
                  onchange={(e) => e.currentTarget.value.trim() ? editItem(it.id, { text: e.currentTarget.value.trim() }) : !it.value && removeItem(it.id)}></textarea>
                {#if hasValue(draft.kind)}
                  <input class="item-text" value={it.value ?? ""} maxlength="500" aria-label="{E.valueMode === 'tel' ? 'Nummer' : 'Adresse'} {i + 1}"
                    type={E.valueMode === "tel" ? "tel" : "url"} inputmode={E.valueMode === "tel" ? "tel" : "url"} autocomplete="off"
                    onchange={(e) => editItem(it.id, { value: e.currentTarget.value.trim() })} />
                {/if}
              </div>
              <button type="button" class="mini" aria-label="nach oben" disabled={i === 0} onclick={() => moveItem(it.id, -1)}>↑</button>
              <button type="button" class="mini" aria-label="nach unten" disabled={i === draft.items.length - 1} onclick={() => moveItem(it.id, 1)}>↓</button>
              <button type="button" class="mini del" aria-label="Eintrag löschen" onclick={() => removeItem(it.id)}>✕</button>
            </div>
          {/each}
          <div class="item-row new" class:two={hasValue(draft.kind)}>
            <div class="item-fields">
              <input class="item-text new-name" bind:value={newItem} maxlength="300" placeholder={E.name} enterkeyhint={hasValue(draft.kind) ? "next" : "enter"}
                onkeydown={(e) => onNewKey(e, !hasValue(draft!.kind))} />
              {#if hasValue(draft.kind)}
                <input class="item-text new-value" bind:value={newValue} maxlength="500" placeholder={E.value} autocomplete="off"
                  type={E.valueMode === "tel" ? "tel" : "url"} inputmode={E.valueMode === "tel" ? "tel" : "url"} enterkeyhint="enter"
                  onkeydown={(e) => onNewKey(e, true)} />
              {/if}
            </div>
            <button type="button" class="add-item" disabled={!newItem.trim() && !newValue.trim()} onclick={addItem}>{E.add}</button>
          </div>
          {#if !hasValue(draft.kind) && draft.items.some((i) => i.done)}
            <button type="button" class="link" onclick={() => draft && (draft.items = resetItems(draft.items))}>Alle Haken entfernen</button>
          {/if}
        </fieldset>
      {/if}

      <label>
        {draft.kind === "text" ? "Text" : "Text (optional)"}
        <textarea rows={draft.kind === "text" ? 6 : 2} use:autogrow={draft.body} bind:value={draft.body} maxlength="20000"
          placeholder={draft.kind === "text" ? "z.B. ZTL Florenz Mo–Fr 7:30–20:00, Kennzeichen beim Hotel melden" : ""}></textarea>
        <span class="field-hint">Links und Telefonnummern werden zu Knöpfen. Mit [Name](https://…) steht nur der Name da.</span>
      </label>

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
    {/if}
  </EditSheet>
{/if}

{#snippet sheetFooter(close: () => void, typing: boolean)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  {#if sheet?.id === null}
    <button type="button" class="foot-btn primary" disabled={(!draft?.title.trim() && !(single && linkAddr)) || savingSheet || readonly} onclick={saveSheet}>Anlegen</button>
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
  .row-line {
    display: flex;
    align-items: center;
  }
  a.row {
    text-decoration: none;
  }
  .row .go {
    color: var(--muted);
  }
  .more {
    min-width: var(--tap);
    min-height: var(--tap);
    background: none;
    border: none;
    color: var(--muted);
    font-size: 1.2rem;
    cursor: pointer;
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
  .item-row .item-fields {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .item-row.two {
    padding: 0.35rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .item-row.new.two {
    padding-left: 0.35rem;
    border-style: dashed;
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
  .pin-tag {
    font-size: 0.9rem;
  }
  .kinds {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.3rem;
  }
  .kind {
    min-height: var(--tap);
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .kind.on {
    font-weight: 700;
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .choices {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .choice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0.15rem;
    width: 100%;
    min-height: 4rem;
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .choice-title {
    font-size: 1.05rem;
    font-weight: 700;
  }
  .choice-sub {
    font-size: 0.82rem;
    color: var(--text-2);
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
