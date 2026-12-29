<script lang="ts">
  /** Auswahl vor dem Drucken: welche Teile und was je Tag. Merkt die Häkchen auf dem Gerät. */
  import { onMount } from "svelte";
  import EditSheet from "./EditSheet.svelte";
  import { PRINT_KEY, parsePrint, serializePrint, nothingChosen, type PrintOptions, type PrintPage } from "$lib/printOptions.js";

  interface Props {
    /** Seite, von der aus gedruckt wird (bestimmt die Vorauswahl) */
    page: PrintPage;
    /** Anzahl der Tage der Reise (für von/bis) */
    dayCount: number;
    onPrint: (o: PrintOptions) => void;
    onClose: () => void;
  }
  let { page, dayCount, onPrint, onClose }: Props = $props();

  let o = $state<PrintOptions>(parsePrint(null, "summary"));

  onMount(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(`${PRINT_KEY}.${page}`); } catch { /* egal */ }
    o = parsePrint(saved, page);
  });

  const empty = $derived(nothingChosen(o));
  const days = $derived(Array.from({ length: dayCount }, (_, i) => i + 1));

  let sheet: EditSheet;

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (empty) return;
    try { localStorage.setItem(`${PRINT_KEY}.${page}`, serializePrint(o)); } catch { /* egal */ }
    const chosen = { ...o };
    // erst drucken, wenn das Popup samt Verlaufseintrag weg ist (sonst nähme „Zurück“ den Sprung zur Tagesübersicht mit)
    let done = false;
    const go = () => { if (!done) { done = true; onPrint(chosen); } };
    window.addEventListener("popstate", () => setTimeout(go, 0), { once: true });
    setTimeout(go, 600);
    sheet.requestClose();
  }
</script>

<EditSheet bind:this={sheet} title="🖨 Was drucken?" {onClose} footer={printFooter}>
  <form id="print-form" class="print-form" onsubmit={submit}>

    <fieldset>
      <legend>Teile</legend>
      <label class="check"><input type="checkbox" bind:checked={o.days} /> Tagesübersicht</label>
      <label class="check"><input type="checkbox" bind:checked={o.balance} /> Kosten: Abrechnung</label>
      <label class="check"><input type="checkbox" bind:checked={o.expenses} /> Kosten: alle Ausgaben</label>
    </fieldset>

    {#if o.days}
      <fieldset>
        <legend>Tagesübersicht</legend>
        <div class="range">
          <label>von
            <select bind:value={o.from}>
              <option value={null}>Tag 1</option>
              {#each days.slice(1) as d}<option value={d}>Tag {d}</option>{/each}
            </select>
          </label>
          <label>bis
            <select bind:value={o.to}>
              <option value={null}>letzter Tag</option>
              {#each days.slice(0, -1) as d}<option value={d} disabled={o.from !== null && d < o.from}>Tag {d}</option>{/each}
            </select>
          </label>
        </div>
        <label class="check"><input type="checkbox" bind:checked={o.pois} /> Zwischenziele</label>
        <label class="check"><input type="checkbox" bind:checked={o.lodging} /> Unterkunft</label>
        <label class="check" class:off={!o.lodging}><input type="checkbox" bind:checked={o.contact} disabled={!o.lodging} /> Buchungsnummer und Telefon</label>
        <label class="check"><input type="checkbox" bind:checked={o.prices} /> Preise und Maut</label>
        <label class="check"><input type="checkbox" bind:checked={o.notes} /> Notizen</label>
      </fieldset>
    {/if}

    {#if empty}<p class="hint" role="status">Bitte mindestens einen Teil auswählen.</p>{/if}
  </form>
</EditSheet>

{#snippet printFooter(doClose: () => void)}
  <button type="button" class="ghost" onclick={doClose}>Abbrechen</button>
  <button type="submit" form="print-form" class="primary" disabled={empty}>Drucken</button>
{/snippet}

<style>
  fieldset {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    margin: 0 0 0.6rem;
    padding: 0.3rem 0.7rem 0.4rem;
  }
  legend {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text-2);
    padding: 0 0.3rem;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: var(--tap);
    cursor: pointer;
  }
  .check input {
    width: 1.2rem;
    height: 1.2rem;
    margin: 0;
  }
  .check.off {
    opacity: 0.55;
  }
  .range {
    display: flex;
    gap: 0.6rem;
    margin: 0.2rem 0 0.2rem;
  }
  .range label {
    flex: 1;
    display: flex;
    flex-direction: column;
    font-size: 0.8rem;
    color: var(--text-2);
  }
  .range select {
    min-height: var(--tap);
  }
  .hint {
    margin: 0 0 0.5rem;
    color: var(--danger);
    font-size: 0.9rem;
  }
  .ghost,
  .primary {
    flex: 1;
    font: inherit;
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .ghost {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .primary {
    border: none;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }
  .primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
