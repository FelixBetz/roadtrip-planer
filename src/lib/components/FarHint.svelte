<script lang="ts">
  /** Hinweis unter dem Adressfeld, wenn ein Vorschlag weit vom Ort entfernt liegt (statt einer Rückfrage) */
  let { text, onTake, onSkip }: { text: string; onTake: () => void; onSkip: () => void } = $props();
</script>

<div class="far" role="alert">
  <span>⚠️ {text}</span>
  <div class="btns">
    <button type="button" class="skip" onclick={onSkip}>Nicht übernehmen</button>
    <button type="button" class="take" onclick={onTake}>Trotzdem übernehmen</button>
  </div>
</div>

<style>
  .far {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--warn-border);
    border-radius: var(--radius-sm);
    background: var(--warn-soft);
    color: var(--warn);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .btns {
    display: flex;
    gap: 0.4rem;
  }
  button {
    flex: 1;
    min-height: var(--tap);
    border-radius: var(--radius-sm);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .skip {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .take {
    border: 1px solid var(--warn-border);
    background: var(--surface);
    color: var(--warn);
  }
</style>
