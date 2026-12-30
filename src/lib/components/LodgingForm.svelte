<script lang="ts">
  /**
   * Unterkunft eines Etappenziels bearbeiten (Buchungsseite). Gespeichert wird am Ort (PATCH …/stops/<id>),
   * weil Route, Navigieren, Parken und ZTL daran hängen. Mit onEdit (Popup) ändert jedes Feld nur den Entwurf,
   * gespeichert wird dann mit „Speichern“; ohne onEdit speichert jedes Feld beim Verlassen.
   * Eine Adresse aus der Adresssuche hat Koordinaten: dann führt die Route bis zur Unterkunft
   * (neu berechnet beim nächsten Laden der Reise).
   */
  import type { BookingFile, GeocodeResult, Stop } from "$lib/types.js";
  import { url as normalizeUrl, distanceKm, LODGING_WARN_KM, nights, price } from "$lib/lodging.js";
  import { lodgingNavUrl } from "$lib/gmaps.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";
  import LodgingParking from "./LodgingParking.svelte";
  import TicketFiles from "./TicketFiles.svelte";
  import FarHint from "./FarHint.svelte";
  import { autogrow } from "$lib/autogrow.js";

  interface Props {
    tripId: number;
    stop: Stop;
    readonly?: boolean;
    /** gespeicherter Stand des Orts */
    onSaved: (s: Stop) => void;
    onError: (text: string) => void;
    /** Bestätigungen dieser Unterkunft (PDF, Bild) */
    tickets?: BookingFile[];
    /** gibt es einen Ticket-Speicher? */
    ticketsOn?: boolean;
    /** und hat die Datenbank schon die Spalte dafür (setup-db)? */
    lodgingFilesOn?: boolean;
    onTicketAdded?: (f: BookingFile) => void;
    onTicketRemoved?: (id: number) => void;
    /** Entwurf: Änderungen nur hierhin, nicht zum Server */
    onEdit?: (fields: Partial<Stop>) => void;
  }
  let {
    tripId, stop: s, readonly = false, onSaved, onError,
    tickets = [], ticketsOn = false, lodgingFilesOn = false, onTicketAdded = () => {}, onTicketRemoved = () => {}, onEdit,
  }: Props = $props();

  const n = $derived(nights(s));

  async function patch(fields: Partial<Stop>): Promise<void> {
    if (readonly) return;
    if (onEdit) return onEdit(fields);
    onSaved({ ...s, ...fields });
    try {
      const res = await fetch(`/api/trips/${tripId}/stops/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (res.ok) onSaved((await res.json()) as Stop);
      else if (res.status === 404) onError("Dieser Ort wurde inzwischen von jemand anderem gelöscht. Bitte die Seite neu laden.");
      else onError("Die Unterkunft konnte nicht gespeichert werden.");
    } catch {
      onError("Die Unterkunft konnte nicht gespeichert werden: keine Verbindung.");
    }
  }

  // ── Adresse (Vorschläge wie in der Planung) ──
  let results = $state<GeocodeResult[]>([]);
  let open = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Am Handy geht der Fokus vor dem Tippen auf einen Vorschlag verloren: Speichern des Texts wartet kurz */
  const PICK_GRACE_MS = 600;
  let pickSeq = 0;

  function onInput(text: string) {
    clearTimeout(timer);
    const q = text.trim();
    if (q.length < 3) {
      results = [];
      return;
    }
    timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&lat=${s.lat}&lon=${s.lon}`);
        results = res.ok ? await res.json() : [];
        open = true;
      } catch {
        results = [];
      }
    }, 300);
  }

  function onChange(text: string) {
    const seq = pickSeq;
    setTimeout(() => {
      // freier Text ohne Vorschlag: keine Koordinaten, die Route endet in der Ortsmitte
      if (seq === pickSeq && text !== s.lodging_address) patch({ lodging_address: text, lodging_lat: null, lodging_lon: null });
    }, PICK_GRACE_MS);
  }

  function onBlur() {
    const seq = pickSeq;
    setTimeout(() => { if (seq === pickSeq) open = false; }, PICK_GRACE_MS);
  }

  /** weit entfernter Vorschlag: erst nach „Trotzdem übernehmen“ */
  let far = $state<{ r: GeocodeResult; km: number; input: HTMLInputElement | null } | null>(null);

  function pick(r: GeocodeResult) {
    open = false;
    results = [];
    const km = distanceKm(s, r);
    const input = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    if (km > LODGING_WARN_KM) far = { r, km, input };
    else {
      far = null;
      if (input) input.value = r.label;
    }
    input?.blur();
    // erst nach blur: es kann ein „change“ mit dem getippten Text auslösen, das hier verfällt
    pickSeq++;
    if (!far) patch({ lodging_address: r.label, lodging_lat: r.lat, lodging_lon: r.lon });
  }

  function takeFar() {
    if (!far) return;
    const { r, input } = far;
    far = null;
    if (input) input.value = r.label;
    patch({ lodging_address: r.label, lodging_lat: r.lat, lodging_lon: r.lon });
  }

  /** Unterkunft leeren (z.B. storniert); Parken bleibt. Ohne Popup kurz „Rückgängig“. */
  const LODGING_FIELDS = [
    "lodging_name", "lodging_address", "lodging_url", "lodging_checkin", "lodging_checkout", "lodging_price",
    "lodging_booking_ref", "lodging_phone", "lodging_lat", "lodging_lon", "lodging_ztl", "lodging_ztl_reported",
  ] as const;
  async function clear() {
    const before = Object.fromEntries(LODGING_FIELDS.map((k) => [k, s[k]])) as Partial<Stop>;
    await patch({
      lodging_name: "", lodging_address: "", lodging_url: "", lodging_checkin: "", lodging_checkout: "", lodging_price: 0,
      lodging_booking_ref: "", lodging_phone: "", lodging_lat: null, lodging_lon: null, lodging_ztl: false, lodging_ztl_reported: false,
    });
    // im Popup ist erst der Entwurf geleert: gespeichert wird mit „Speichern“, zurück geht es mit „Abbrechen“
    if (!onEdit) offerUndo(`Unterkunft in ${s.name} geleert`, () => patch(before));
  }
</script>

<div class="lodging-form">
  <label>
    Name der Unterkunft
    <textarea rows="1" class="title-field" use:autogrow={s.lodging_name} placeholder="z.B. Hotel Alpenblick" value={s.lodging_name} disabled={readonly}
      onchange={(e) => patch({ lodging_name: e.currentTarget.value })}></textarea>
  </label>
  <div class="addr-box">
    <label>
      Adresse
      <input
        placeholder="Straße, Ort – Vorschlag antippen"
        value={s.lodging_address}
        autocomplete="off"
        disabled={readonly}
        oninput={(e) => onInput(e.currentTarget.value)}
        onchange={(e) => onChange(e.currentTarget.value)}
        onblur={onBlur}
      />
    </label>
    {#if open && results.length}
      <ul class="results">
        {#each results as r}
          <li><button type="button" onpointerdown={(e) => e.preventDefault()} onmousedown={(e) => e.preventDefault()} onclick={() => pick(r)}>{r.label}</button></li>
        {/each}
      </ul>
    {/if}
  </div>
  {#if far}
    <FarHint text={`„${far.r.label}“ liegt ${Math.round(far.km)} km Luftlinie von ${s.name} entfernt.`}
      onTake={takeFar} onSkip={() => (far = null)} />
  {/if}
  {#if s.parking_lat !== null && s.parking_lon !== null}
    <small class="hint ok">🅿️ Route führt bis zum Parkplatz</small>
  {:else if s.lodging_lat !== null && s.lodging_lon !== null}
    <small class="hint ok">🛏️ Route führt bis zur Unterkunft</small>
  {:else if s.lodging_address}
    <small class="hint">Route endet in der Ortsmitte. Für die Route zur Unterkunft einen Vorschlag auswählen.</small>
  {/if}
  <div class="field-row">
    <label>
      Check-in ab
      <input type="time" value={s.lodging_checkin} disabled={readonly} onchange={(e) => patch({ lodging_checkin: e.currentTarget.value })} />
    </label>
    <label>
      Check-out bis
      <input type="time" value={s.lodging_checkout} disabled={readonly} onchange={(e) => patch({ lodging_checkout: e.currentTarget.value })} />
    </label>
  </div>
  <div class="field-row">
    <label>
      Preis gesamt (€) für {n} {n === 1 ? "Nacht" : "Nächte"}
      <input type="number" min="0" step="0.01" inputmode="decimal" value={s.lodging_price || ""} disabled={readonly}
        onchange={(e) => patch({ lodging_price: price(e.currentTarget.value) })} />
    </label>
  </div>
  <div class="field-row">
    <label>
      Buchungsnummer
      <input value={s.lodging_booking_ref} disabled={readonly} onchange={(e) => patch({ lodging_booking_ref: e.currentTarget.value })} />
    </label>
    <label>
      Telefon
      <input type="tel" value={s.lodging_phone} disabled={readonly} onchange={(e) => patch({ lodging_phone: e.currentTarget.value })} />
    </label>
  </div>
  <label>
    Buchungslink
    <input type="url" placeholder="https://…" value={s.lodging_url} disabled={readonly}
      onchange={(e) => patch({ lodging_url: normalizeUrl(e.currentTarget.value) })} />
  </label>
  <LodgingParking stop={s} onPatch={patch} onRouteChange={async () => {}} />
  {#if ticketsOn && lodgingFilesOn}
    <TicketFiles {tripId} target={{ stopId: s.id }} title={s.lodging_name || `Unterkunft ${s.name}`} label="Bestätigung"
      addLabel="Bestätigung hinzufügen" {tickets} {readonly} onAdded={onTicketAdded} onRemoved={onTicketRemoved} />
  {:else if ticketsOn}
    <p class="hint">Bestätigungen hochladen geht nach einem Datenbank-Update (npm run setup-db).</p>
  {:else}
    <p class="hint">Bestätigungen hochladen ist auf diesem Server nicht eingerichtet.</p>
  {/if}
  <div class="actions">
    {#if lodgingNavUrl(s)}
      <a class="nav-btn" href={lodgingNavUrl(s)} target="_blank" rel="noopener">🚘 Navigieren</a>
    {/if}
    {#if s.lodging_url}<a class="ext" href={s.lodging_url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
    {#if s.lodging_name || s.lodging_address}
      <button type="button" class="delete" disabled={readonly} onclick={clear}>🗑 Unterkunft leeren</button>
    {/if}
  </div>
</div>

<style>
  .lodging-form {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-2);
  }
  input,
  textarea {
    font: inherit;
    font-weight: 400;
    font-size: 0.88rem;
    color: var(--text);
    padding: 0.4rem 0.55rem;
    min-height: 40px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-sizing: border-box;
  }
  .field-row {
    display: flex;
    gap: 0.5rem;
  }
  .field-row > label {
    flex: 1;
    min-width: 0;
  }
  .hint {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .hint.ok {
    color: var(--success, var(--text-2));
  }
  .addr-box {
    position: relative;
  }
  .results {
    position: absolute;
    z-index: 2000;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    list-style: none;
    margin: 0;
    padding: 0.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
  }
  .results button {
    width: 100%;
    text-align: left;
    border: none;
    background: none;
    color: var(--text);
    padding: 0.55rem 0.6rem;
    border-radius: var(--radius-sm);
    font: inherit;
    font-size: 0.88rem;
    cursor: pointer;
  }
  .results button:hover {
    background: var(--accent-soft);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .nav-btn {
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--success-bg);
    border-radius: 999px;
    padding: 0.5rem 0.9rem;
    text-decoration: none;
  }
  .ext {
    font-size: 0.85rem;
    color: var(--link);
  }
  .delete {
    margin-left: auto;
    min-height: var(--tap);
    padding: 0 0.8rem;
    font: inherit;
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-sm);
    background: var(--danger-soft);
    color: var(--danger);
    cursor: pointer;
  }
</style>
