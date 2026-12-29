<script lang="ts">
  /**
   * Parken und ZTL an einem Etappenziel (Teil des Unterkunftsformulars in der Planung).
   * Eine Parkadresse aus der Adresssuche hat Koordinaten: dann führen Route und „Navigieren“ zum Parkplatz.
   */
  import FarHint from "./FarHint.svelte";
  import type { GeocodeResult, ParkingKind, Stop } from "$lib/types.js";
  import { PARKING_LABEL, distanceKm, LODGING_WARN_KM, price } from "$lib/lodging.js";
  import { inItaly } from "$lib/italy.js";

  let { stop: s, onPatch, onRouteChange }: {
    stop: Stop;
    onPatch: (fields: Partial<Stop>) => Promise<void>;
    /** Route neu laden (Parkplatz mit Koordinaten gesetzt oder entfernt) */
    onRouteChange: () => Promise<void>;
  } = $props();

  const KINDS: ParkingKind[] = ["", "hotel", "public", "none"];
  const italy = $derived(inItaly(s.lodging_lat ?? s.lat, s.lodging_lon ?? s.lon));
  const hasParkingCoords = $derived(s.parking_lat !== null && s.parking_lon !== null);

  // ── Adresssuche (wie bei der Unterkunft) ──
  let results = $state<GeocodeResult[]>([]);
  let open = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Am Handy verliert das Feld vor dem Tippen auf einen Vorschlag den Fokus: Speichern des Texts wartet kurz */
  const PICK_GRACE_MS = 600;
  let pickSeq = 0;

  function onInput(text: string) {
    clearTimeout(timer);
    const q = text.trim();
    if (q.length < 3) { results = []; return; }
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
    setTimeout(() => { if (seq === pickSeq) setText(text); }, PICK_GRACE_MS);
  }

  function onBlur() {
    const seq = pickSeq;
    setTimeout(() => { if (seq === pickSeq) open = false; }, PICK_GRACE_MS);
  }

  /** Freier Text ohne Vorschlag: keine Koordinaten, die Route bleibt bei der Unterkunft */
  async function setText(text: string) {
    if (text === s.parking_address) return;
    const had = hasParkingCoords;
    await onPatch({ parking_address: text, parking_lat: null, parking_lon: null });
    if (had) await onRouteChange();
  }

  /** weit entfernter Vorschlag: erst nach „Trotzdem übernehmen“ */
  let far = $state<{ r: GeocodeResult; km: number; input: HTMLInputElement | null } | null>(null);

  async function pick(r: GeocodeResult, input: HTMLInputElement | null) {
    open = false;
    results = [];
    const km = distanceKm(s, r);
    far = km > LODGING_WARN_KM ? { r, km, input } : null;
    if (!far && input) input.value = r.label;
    input?.blur();
    pickSeq++;
    if (!far) await take(r, input);
  }

  async function take(r: GeocodeResult, input: HTMLInputElement | null) {
    far = null;
    if (input) input.value = r.label;
    await onPatch({ parking_address: r.label, parking_lat: r.lat, parking_lon: r.lon });
    await onRouteChange();
  }

  let addrInput = $state<HTMLInputElement | null>(null);
</script>

<fieldset class="parking">
  <legend>🅿️ Parken</legend>
  <div class="field-row">
    <label>
      Parkplatz
      <select value={s.parking_kind} onchange={(e) => onPatch({ parking_kind: e.currentTarget.value as ParkingKind })}>
        {#each KINDS as k}<option value={k}>{PARKING_LABEL[k]}</option>{/each}
      </select>
    </label>
    <label>
      Kosten pro Nacht (€)
      <input
        type="number" min="0" step="0.01" inputmode="decimal"
        value={s.parking_price || ""}
        onchange={(e) => onPatch({ parking_price: price(e.currentTarget.value) })}
      />
    </label>
  </div>
  <div class="addr-box">
    <label>
      Adresse des Parkplatzes (falls nicht an der Unterkunft)
      <input
        bind:this={addrInput}
        placeholder="z.B. Parkhaus vor der Altstadt – Vorschlag antippen"
        value={s.parking_address}
        autocomplete="off"
        oninput={(e) => onInput(e.currentTarget.value)}
        onchange={(e) => onChange(e.currentTarget.value)}
        onblur={onBlur}
      />
    </label>
    {#if open && results.length}
      <ul class="results">
        {#each results as r}
          <li><button type="button" onpointerdown={(e) => e.preventDefault()} onmousedown={(e) => e.preventDefault()} onclick={() => pick(r, addrInput)}>{r.label}</button></li>
        {/each}
      </ul>
    {/if}
  </div>
  {#if far}
    {@const f = far}
    <FarHint text={`„${f.r.label}“ liegt ${Math.round(f.km)} km Luftlinie von ${s.name} entfernt.`}
      onTake={() => take(f.r, f.input)} onSkip={() => (far = null)} />
  {/if}
  {#if hasParkingCoords}
    <small class="hint ok">🅿️ Route und „Navigieren“ führen zum Parkplatz</small>
  {:else if s.parking_address}
    <small class="hint">Für Route und „Navigieren“ zum Parkplatz einen Vorschlag auswählen.</small>
  {/if}
  <label>
    Notiz zum Parken
    <input
      placeholder="z.B. Ticket an der Rezeption, Höhe max. 2 m"
      value={s.parking_notes}
      onchange={(e) => onPatch({ parking_notes: e.currentTarget.value })}
    />
  </label>

  {#if italy || s.lodging_ztl}
    <div class="ztl">
      {#if italy}
        <p class="ztl-info">
          🚫 <strong>ZTL:</strong> Viele italienische Altstädte sind Zonen mit Zufahrtsverbot (Zona a traffico limitato).
          Kameras erfassen jedes Kennzeichen, das Bußgeld kommt Monate später per Post. Liegt die Unterkunft in einer ZTL,
          meldet das Hotel dein Kennzeichen für die Zufahrt; sonst vor der Zone parken.
        </p>
      {/if}
      <label class="check">
        <input type="checkbox" checked={s.lodging_ztl} onchange={(e) => onPatch({ lodging_ztl: e.currentTarget.checked })} />
        Unterkunft liegt in einer ZTL (Zufahrtsverbot)
      </label>
      {#if s.lodging_ztl}
        <label class="check">
          <input type="checkbox" checked={s.lodging_ztl_reported} onchange={(e) => onPatch({ lodging_ztl_reported: e.currentTarget.checked })} />
          Kennzeichen ans Hotel gemeldet
        </label>
      {/if}
    </div>
  {/if}
</fieldset>

<style>
  .parking {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.5rem 0.75rem 0.75rem;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
  }
  legend {
    font-weight: 600;
    padding: 0 0.25rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .field-row {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .field-row > label {
    flex: 1 1 9rem;
  }
  input:not([type="checkbox"]),
  select {
    min-height: var(--tap, 44px);
    font: inherit;
    color: var(--text);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm, 6px);
    padding: 0 0.5rem;
  }
  .addr-box {
    position: relative;
  }
  .results {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 30;
    list-style: none;
    margin: 0.2rem 0 0;
    padding: 0.25rem;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    box-shadow: var(--shadow-lg);
  }
  .results button {
    width: 100%;
    text-align: left;
    min-height: 44px;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    padding: 0.25rem 0.5rem;
    cursor: pointer;
  }
  .results button:hover {
    background: var(--accent-soft);
  }
  .hint {
    color: var(--muted);
  }
  .hint.ok {
    color: var(--success);
  }
  .ztl {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    background: var(--warn-soft);
    border: 1px solid var(--warn-border);
    border-radius: var(--radius);
    padding: 0.5rem 0.6rem;
  }
  .ztl-info {
    margin: 0 0 0.25rem;
    font-size: 0.85rem;
    color: var(--text);
  }
  .check {
    flex-direction: row;
    align-items: center;
    gap: 0.6rem;
    min-height: 44px;
    color: var(--text);
    font-size: 0.95rem;
  }
  .check input {
    width: 1.3rem;
    height: 1.3rem;
    flex: none;
  }
</style>
