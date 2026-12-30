<script lang="ts">
  /**
   * Lese-Ansicht einer Notiz: Text mit antippbaren Links und Telefonnummern, darunter die Punkte zum
   * Abhaken. Abhaken speichert sofort (ohne Popup), nur dieser eine Punkt, damit gleichzeitiges Abhaken
   * am anderen Handy nichts überschreibt. Offline nur zum Lesen.
   */
  import type { TripNote } from "$lib/types.js";
  import { linkParts, setItemDone, itemsProgress } from "$lib/notes.js";

  interface Props {
    tripId: number;
    note: TripNote;
    readonly?: boolean;
    onSaved: (n: TripNote) => void;
    onError: (text: string) => void;
    /** „3 von 5 erledigt“ zeigen (auf der Seite „Notizen“ steht es schon in der Zeile darüber) */
    progress?: boolean;
  }
  let { tripId, note, readonly = false, onSaved, onError, progress = true }: Props = $props();

  /** Punkte, die gerade gespeichert werden */
  let busy = $state<string[]>([]);

  async function toggle(itemId: string, done: boolean) {
    const before = note;
    busy = [...busy, itemId];
    onSaved({ ...note, items: setItemDone(note.items, itemId, done) });
    try {
      const res = await fetch(`/api/trips/${tripId}/notes/${note.id}/items/${encodeURIComponent(itemId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done }),
      });
      if (res.ok) onSaved((await res.json()) as TripNote);
      else {
        onSaved(before);
        onError((await res.json().catch(() => null))?.message ?? "Der Haken konnte nicht gespeichert werden.");
      }
    } catch {
      onSaved(before);
      onError("Der Haken konnte nicht gespeichert werden: keine Verbindung.");
    } finally {
      busy = busy.filter((x) => x !== itemId);
    }
  }
</script>

<div class="note-view">
  {#if note.body.trim()}
    <p class="body">{#each linkParts(note.body) as p}{#if p.href}<a class="chip {p.kind}" href={p.href} title={p.kind === "web" ? p.href : `Anrufen: ${p.label}`} target={p.kind === "web" ? "_blank" : undefined} rel="noopener"><span aria-hidden="true">{p.kind === "tel" ? "📞" : "🔗"}</span>{p.label}{#if p.kind === "web"}<span class="ext" aria-hidden="true">↗</span>{/if}</a>{:else}{p.text}{/if}{/each}</p>
  {/if}
  {#if note.items.length}
    {#if progress}<p class="progress">{itemsProgress(note.items)}</p>{/if}
    <ul class="items">
      {#each note.items as it (it.id)}
        <li class:done={it.done}>
          <label>
            <input type="checkbox" checked={it.done} disabled={readonly || busy.includes(it.id)}
              onchange={(e) => toggle(it.id, e.currentTarget.checked)} />
            <span>{it.text}</span>
          </label>
        </li>
      {/each}
    </ul>
  {/if}
  {#if !note.body.trim() && !note.items.length}
    <p class="empty">Noch leer. Über „Bearbeiten“ Text oder Punkte zum Abhaken eintragen.</p>
  {/if}
</div>

<style>
  .note-view {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .body {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    line-height: 1.45;
  }
  /* Links und Telefonnummern als kleine Knöpfe im Text: kurz beschriftet, gut zu treffen */
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    max-width: 100%;
    min-height: 2rem;
    margin: 0.15rem 0;
    padding: 0.15rem 0.65rem;
    border: 1px solid var(--accent-border);
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--link);
    font-weight: 600;
    text-decoration: none;
    vertical-align: middle;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chip:hover {
    border-color: var(--link);
  }
  .chip .ext {
    font-size: 0.8em;
    opacity: 0.8;
  }
  .progress,
  .empty {
    margin: 0;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .items label {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: var(--tap);
    padding: 0 0.2rem;
    cursor: pointer;
  }
  .items input {
    width: 1.3rem;
    height: 1.3rem;
    flex: none;
    margin: 0;
    accent-color: var(--accent);
  }
  .items span {
    overflow-wrap: anywhere;
  }
  .items li.done span {
    color: var(--muted);
    text-decoration: line-through;
  }
</style>
