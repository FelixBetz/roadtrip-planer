<script lang="ts">
  /** Auswahl vor dem Drucken: welche Teile und was je Tag. Merkt die Häkchen auf dem Gerät. */
  import { onMount } from "svelte";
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
  let dialog: HTMLDialogElement;

  onMount(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(`${PRINT_KEY}.${page}`); } catch { /* egal */ }
    o = parsePrint(saved, page);
    dialog.showModal();
  });

  const empty = $derived(nothingChosen(o));
  const days = $derived(Array.from({ length: dayCount }, (_, i) => i + 1));

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (empty) return;
    try { localStorage.setItem(`${PRINT_KEY}.${page}`, serializePrint(o)); } catch { /* egal */ }
    const chosen = { ...o };
    dialog.close();
    onPrint(chosen);
  }
</script>

<dialog bind:this={dialog} class="print-dialog" onclose={onClose} aria-labelledby="print-title">
  <form method="dialog" onsubmit={submit}>
    <h2 id="print-title">🖨 Was drucken?</h2>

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
    <div class="actions">
      <button type="button" class="ghost" onclick={() => dialog.close()}>Abbrechen</button>
      <button type="submit" class="primary" disabled={empty}>Drucken</button>
    </div>
  </form>
</dialog>

<style>
  .print-dialog {
    border: none;
    border-radius: var(--radius-lg);
    padding: 1rem 1.1rem;
    width: min(26rem, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-lg);
  }
  .print-dialog::backdrop {
    background: rgba(0, 0, 0, 0.45);
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.15rem;
  }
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
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .actions button {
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
