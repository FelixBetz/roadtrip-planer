<script lang="ts">
  /**
   * Bilder, Screenshots und PDFs zu einer Sehenswürdigkeit: als Vorschau-Kacheln, antippen öffnet die
   * Ticket-Ansicht (auch offline). Mehrere Dateien auf einmal; sie gehen direkt vom Gerät in den privaten Speicher.
   */
  import type { BookingFile } from "$lib/types.js";
  import { TICKET_ACCEPT, MAX_FILES_PER_SIGHT } from "$lib/tickets.js";
  import { uploadTicket } from "$lib/ticketUpload.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { openTickets } from "$lib/ticketViewer.svelte.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";
  import { restoreTickets } from "$lib/ticketRestore.js";

  interface Props {
    tripId: number;
    sightId: number;
    title: string;
    files: BookingFile[];
    readonly?: boolean;
    onAdded: (f: BookingFile) => void;
    onRemoved: (id: number) => void;
  }
  let { tripId, sightId, title, files, readonly = false, onAdded, onRemoved }: Props = $props();

  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  const full = $derived(files.length >= MAX_FILES_PER_SIGHT);

  const mimeOf = (f: File) =>
    f.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : /\.png$/i.test(f.name) ? "image/png" : /\.jpe?g$/i.test(f.name) ? "image/jpeg" : "");

  function add(e: Event & { currentTarget: HTMLInputElement }) {
    const input = e.currentTarget;
    const picked = [...(input.files ?? [])];
    input.value = "";
    upload(picked);
  }

  /** Dateien hineinziehen (PC) oder Screenshot mit Strg+V einfügen */
  let dragOver = $state(false);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  function onDragOver(e: DragEvent) {
    if (readonly || busy || full || !hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "copy";
    dragOver = true;
  }
  function onDrop(e: DragEvent) {
    dragOver = false;
    if (readonly || busy || full || !hasFiles(e)) return;
    e.preventDefault();
    upload([...(e.dataTransfer?.files ?? [])]);
  }
  function onPaste(e: ClipboardEvent) {
    if (readonly || busy || full) return;
    const pasted = [...(e.clipboardData?.files ?? [])];
    if (!pasted.length) return;
    e.preventDefault();
    // Screenshots aus der Zwischenablage heißen meist nur „image.png“: mit Datum und Uhrzeit unterscheidbar
    const stamp = new Date().toISOString().slice(0, 19).replace("T", " ").replace(/:/g, "-");
    upload(pasted.map((f, i) => (/^image\.(png|jpe?g)$/i.test(f.name) || !f.name
      ? new File([f], `Screenshot ${stamp}${pasted.length > 1 ? ` ${i + 1}` : ""}.${f.type === "image/jpeg" ? "jpg" : "png"}`, { type: f.type })
      : f)));
  }

  async function upload(picked: File[]) {
    if (!picked.length) return;
    error = null;
    const room = MAX_FILES_PER_SIGHT - files.length;
    if (picked.length > room) {
      error = `Nur noch ${room} ${room === 1 ? "Datei" : "Dateien"} möglich, die übrigen wurden nicht hochgeladen.`;
      picked = picked.slice(0, Math.max(0, room));
      if (!picked.length) return;
    }
    let count = files.length;
    const failed: string[] = [];
    for (const [i, file] of picked.entries()) {
      busy = picked.length > 1 ? `Lade hoch: ${i + 1} von ${picked.length} …` : `${file.name} wird hochgeladen …`;
      try {
        onAdded(await uploadTicket(tripId, { sightId }, file, file.name, mimeOf(file), count));
        count++;
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : "nicht hochgeladen"}`);
      }
    }
    busy = null;
    if (failed.length) error = [error, ...failed].filter(Boolean).join(" · ");
  }

  async function remove(f: BookingFile) {
    error = null;
    try {
      const res = await fetch(ticketUrl(tripId, f.id), { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        error = (await res.json().catch(() => null))?.message ?? "Nicht gelöscht.";
        return;
      }
      onRemoved(f.id);
      offerUndo(`„${f.filename}“ gelöscht`, async () => {
        const { added } = await restoreTickets(tripId, { sightId }, [{ pathname: f.blob_path, filename: f.filename }]);
        for (const a of added) onAdded(a);
        if (!added.length) error = "Die Datei ließ sich nicht wiederherstellen.";
      });
    } catch {
      error = "Nicht gelöscht: keine Verbindung.";
    }
  }
</script>

<svelte:window onpaste={onPaste} />
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="files" class:drag-over={dragOver} ondragover={onDragOver} ondragleave={() => (dragOver = false)} ondrop={onDrop}>
  <span class="label">Bilder und Screenshots</span>
  {#if files.length}
    <ul class="grid">
      {#each files as f, i (f.id)}
        <li>
          <a class="thumb" href={ticketUrl(tripId, f.id)} title={f.filename}
            onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); openTickets(tripId, files, i, title); }}>
            {#if f.mime.startsWith("image/")}
              <img src={ticketUrl(tripId, f.id)} alt={f.filename} loading="lazy" />
            {:else}
              <span class="pdf">📄<small>{f.filename}</small></span>
            {/if}
          </a>
          {#if !readonly}
            <button type="button" class="del" aria-label="„{f.filename}“ löschen" onclick={() => remove(f)}>✕</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if busy}
    <p class="hint" role="status">{busy}</p>
  {:else if full}
    <p class="hint">Höchstens {MAX_FILES_PER_SIGHT} Dateien je Sehenswürdigkeit.</p>
  {:else if !readonly}
    <div class="add">
      <label class="btn">
        🖼️ Bilder hinzufügen
        <input type="file" accept={TICKET_ACCEPT} multiple onchange={add} />
      </label>
      <label class="btn camera">
        📷 Foto
        <input type="file" accept="image/jpeg,image/png" capture="environment" onchange={add} />
      </label>
    </div>
    <p class="hint"><span class="pc-only">Oder Dateien hierher ziehen, Screenshots mit Strg+V einfügen.{" "}</span>JPG, PNG oder PDF, höchstens 10 MB je Datei. Auch offline zu sehen, wenn du die Reise vorher geöffnet hast.</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .files {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.3rem;
    margin: -0.3rem;
    border: 2px dashed transparent;
    border-radius: var(--radius-sm);
  }
  .files.drag-over {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  @media (pointer: coarse) {
    .pc-only {
      display: none;
    }
  }
  .label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 0.4rem;
  }
  .grid li {
    position: relative;
  }
  .thumb {
    display: block;
    aspect-ratio: 1;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--bg);
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .pdf {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    padding: 0.3rem;
    font-size: 1.6rem;
    text-align: center;
    color: var(--text);
  }
  .pdf small {
    font-size: 0.68rem;
    overflow-wrap: anywhere;
    color: var(--text-2);
  }
  .del {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
    font: inherit;
    cursor: pointer;
  }
  .add {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-height: var(--tap, 44px);
    padding: 0 0.8rem;
    border: 1px solid var(--accent-border, var(--border-strong));
    border-radius: var(--radius-sm);
    color: var(--accent);
    font-weight: 600;
    font-size: 0.88rem;
    cursor: pointer;
  }
  .btn input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  @media (pointer: fine) {
    .camera {
      display: none;
    }
  }
  .hint {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-2);
  }
  .error {
    margin: 0;
    font-size: 0.82rem;
    color: var(--danger);
  }
</style>
