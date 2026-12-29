<script lang="ts">
  /** Bestätigungsdialog zu ask() aus $lib/confirm.svelte; dieselbe Hülle wie EditSheet, nur klein. */
  import { page } from "$app/state";
  import { confirmState, answer, backed } from "$lib/confirm.svelte.js";

  let dialog = $state<HTMLDialogElement>();
  let cancelBtn = $state<HTMLButtonElement>();

  $effect(() => {
    if (!dialog) return;
    if (confirmState.ask && !dialog.open) {
      dialog.showModal();
      cancelBtn?.focus();
    } else if (!confirmState.ask && dialog.open) dialog.close();
  });

  // „Zurück“ gedrückt
  $effect(() => {
    if (confirmState.ask && !page.state.confirm) backed();
  });
</script>

<dialog bind:this={dialog} class="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-text"
  oncancel={(e) => { e.preventDefault(); answer(false); }}>
  {#if confirmState.ask}
    <header class="head"><h2 id="confirm-title">{confirmState.ask.title}</h2></header>
    <p id="confirm-text">{confirmState.ask.text}</p>
    <footer class="foot">
      <button type="button" bind:this={cancelBtn} class="no" onclick={() => answer(false)}>Abbrechen</button>
      <button type="button" class="yes" class:danger={confirmState.ask.danger} onclick={() => answer(true)}>
        {confirmState.ask.ok}
      </button>
    </footer>
  {/if}
</dialog>

<style>
  .confirm {
    box-sizing: border-box;
    width: min(400px, calc(100vw - 1.5rem));
    margin: auto;
    padding: 0;
    overflow: hidden auto;
    border: none;
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-lg);
    font: 0.95rem/1.4 var(--font);
  }
  .confirm::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }
  .head {
    padding: 0.6rem 0.85rem;
    border-bottom: 1px solid var(--border);
    background: var(--accent-soft);
  }
  h2 {
    margin: 0;
    font-size: 1rem;
    color: var(--heading);
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
    padding: 0.85rem;
    overflow-wrap: anywhere;
  }
  .foot {
    display: flex;
    gap: 0.5rem;
    padding: 0 0.85rem 0.85rem;
  }
  button {
    flex: 1;
    min-height: var(--tap);
    border-radius: var(--radius-sm);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .no {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .yes {
    border: 1px solid var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .yes.danger {
    border-color: var(--danger);
    background: var(--danger);
    color: var(--surface);
  }
</style>
