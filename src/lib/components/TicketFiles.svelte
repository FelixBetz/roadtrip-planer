<script lang="ts">
  /**
   * Tickets einer Buchung in der Planung: hinzufügen (Datei oder Kamera), öffnen, löschen.
   * Die Datei geht direkt vom Gerät in den privaten Speicher; der Server gibt dafür ein kurzes
   * Token für genau einen Pfad und trägt das Ticket danach erst nach einer Prüfung ein.
   */
  import { put } from "@vercel/blob/client";
  import type { Booking, BookingFile } from "$lib/types.js";
  import { checkUpload, uploadError, TICKET_ACCEPT, MAX_FILES_PER_BOOKING } from "$lib/tickets.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { openTickets } from "$lib/ticketViewer.svelte.js";

  interface Props {
    tripId: number;
    booking: Booking;
    /** Tickets dieser Buchung */
    tickets: BookingFile[];
    readonly?: boolean;
    onAdded: (f: BookingFile) => void;
    onRemoved: (id: number) => void;
  }
  let { tripId, booking, tickets, readonly = false, onAdded, onRemoved }: Props = $props();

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
    const problem = checkUpload({ mime, size: file.size }, { bookingFiles: tickets.length, tripBytes: 0, ownerBytes: 0 });
    if (problem) {
      error = problem;
      return;
    }
    const base = `/api/trips/${tripId}/bookings/${booking.id}/files`;
    try {
      busy = `${file.name} wird hochgeladen …`;
      const t = await fetch(`${base}/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, mime, size: file.size }),
      });
      if (!t.ok) {
        error = await message(t, "Das Ticket wurde nicht hochgeladen.");
        return;
      }
      const { pathname, token } = (await t.json()) as { pathname: string; token: string };
      try {
        await put(pathname, file, { access: "private", token, contentType: mime });
      } catch (err) {
        error = uploadError(err instanceof Error ? err.message : "");
        return;
      }
      const done = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pathname, filename: file.name }),
      });
      if (!done.ok) {
        error = await message(done, "Das Ticket wurde nicht gespeichert.");
        return;
      }
      onAdded((await done.json()) as BookingFile);
    } catch {
      error = "Das Ticket wurde nicht hochgeladen: keine Verbindung.";
    } finally {
      busy = null;
    }
  }

  async function remove(f: BookingFile) {
    if (!confirm(`Ticket „${f.filename}“ löschen?`)) return;
    error = null;
    try {
      const res = await fetch(ticketUrl(tripId, f.id), { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        error = await message(res, "Das Ticket wurde nicht gelöscht.");
        return;
      }
      onRemoved(f.id);
    } catch {
      error = "Das Ticket wurde nicht gelöscht: keine Verbindung.";
    }
  }
</script>

<div class="tickets">
  <span class="label">Tickets</span>
  {#if tickets.length}
    <ul>
      {#each tickets as f, i (f.id)}
        <li>
          <a class="open" href={ticketUrl(tripId, f.id)}
            onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); openTickets(tripId, tickets, i, booking.title); }}>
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
        📎 Ticket hinzufügen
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
