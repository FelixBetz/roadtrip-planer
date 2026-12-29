<script lang="ts">
  /**
   * Tickets einer Buchung oder Bestätigungen einer Unterkunft: hinzufügen (Datei oder Kamera), öffnen, löschen.
   * Die Datei geht direkt vom Gerät in den privaten Speicher (uploadTicket).
   */
  import type { BookingFile } from "$lib/types.js";
  import { TICKET_ACCEPT, MAX_FILES_PER_BOOKING, type TicketTarget } from "$lib/tickets.js";
  import { uploadTicket } from "$lib/ticketUpload.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { openTickets } from "$lib/ticketViewer.svelte.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";
  import { restoreTickets } from "$lib/ticketRestore.js";

  interface Props {
    tripId: number;
    /** wohin hochgeladen wird: Buchung oder Unterkunft eines Orts */
    target: TicketTarget;
    /** Titel in der Ticket-Ansicht */
    title: string;
    /** Überschrift und Knopf, z.B. „Bestätigung“ bei einer Unterkunft */
    label?: string;
    addLabel?: string;
    /** Tickets dieses Ziels */
    tickets: BookingFile[];
    readonly?: boolean;
    onAdded: (f: BookingFile) => void;
    onRemoved: (id: number) => void;
  }
  let { tripId, target, title, label = "Tickets", addLabel = "Ticket hinzufügen", tickets, readonly = false, onAdded, onRemoved }: Props = $props();

  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);
  const full = $derived(tickets.length >= MAX_FILES_PER_BOOKING);

  const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

  async function message(res: Response, fallback: string) {
    return (await res.json().catch(() => null))?.message ?? fallback;
  }

  async function add(e: Event & { currentTarget: HTMLInputElement }) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    error = null;
    // Ohne Typ (manche Handys): nach der Endung
    const mime = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : /\.png$/i.test(file.name) ? "image/png" : /\.jpe?g$/i.test(file.name) ? "image/jpeg" : "");
    // vorab dieselbe Prüfung wie auf dem Server (ohne Kontingente der Reise), damit nichts unnötig hochgeht
    try {
      busy = `${file.name} wird hochgeladen …`;
      onAdded(await uploadTicket(tripId, target, file, file.name, mime, tickets.length));
    } catch (err) {
      error = err instanceof Error ? err.message : "Das Ticket wurde nicht hochgeladen.";
    } finally {
      busy = null;
    }
  }

  async function remove(f: BookingFile) {
    error = null;
    try {
      const res = await fetch(ticketUrl(tripId, f.id), { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        error = await message(res, "Das Ticket wurde nicht gelöscht.");
        return;
      }
      onRemoved(f.id);
      // die Datei bleibt bis zum Aufräumlauf liegen: „Rückgängig“ trägt sie wieder ein
      offerUndo(`${label === "Tickets" ? "Ticket" : label} „${f.filename}“ gelöscht`, async () => {
        const { added } = await restoreTickets(tripId, target, [{ pathname: f.blob_path, filename: f.filename }]);
        for (const a of added) onAdded(a);
        if (!added.length) error = "Das Ticket ließ sich nicht wiederherstellen.";
      });
    } catch {
      error = "Das Ticket wurde nicht gelöscht: keine Verbindung.";
    }
  }
</script>

<div class="tickets">
  <span class="label">{label}</span>
  {#if tickets.length}
    <ul>
      {#each tickets as f, i (f.id)}
        <li>
          <a class="open" href={ticketUrl(tripId, f.id)}
            onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); openTickets(tripId, tickets, i, title); }}>
            {f.mime === "application/pdf" ? "📄" : "🖼️"} <span class="name">{f.filename}</span> <small>{kb(f.size_bytes)}</small>
          </a>
          <button type="button" class="del" disabled={readonly} aria-label="Ticket {f.filename} löschen" onclick={() => remove(f)}>🗑</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if busy}
    <p class="busy" role="status">{busy}</p>
  {:else if full}
    <p class="hint">Höchstens {MAX_FILES_PER_BOOKING} Tickets je Buchung.</p>
  {:else}
    <div class="add">
      <label class="btn" class:disabled={readonly}>
        📎 {addLabel}
        <input type="file" accept={TICKET_ACCEPT} disabled={readonly} onchange={add} />
      </label>
      <label class="btn camera" class:disabled={readonly}>
        📷 Foto
        <input type="file" accept="image/jpeg,image/png" capture="environment" disabled={readonly} onchange={add} />
      </label>
    </div>
    <p class="hint">PDF, JPG oder PNG, höchstens 10 MB.</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .tickets {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--tap);
    padding: 0.2rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    color: var(--link);
    text-decoration: none;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open small {
    color: var(--muted);
    margin-left: auto;
    white-space: nowrap;
  }
  .del {
    min-width: var(--tap);
    min-height: var(--tap);
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .add {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 0.8rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    color: var(--accent);
    font-weight: 600;
    font-size: 0.88rem;
    cursor: pointer;
  }
  .btn.disabled {
    opacity: 0.5;
    pointer-events: none;
  }
  .btn input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  /* Kamera nur, wo es eine gibt (Handy, Tablet) */
  @media (pointer: fine) {
    .camera {
      display: none;
    }
  }
  .hint,
  .busy {
    margin: 0;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .error {
    margin: 0;
    font-size: 0.82rem;
    color: var(--danger);
  }
</style>
