<script lang="ts">
  /**
   * Popup für jedes Anlegen und Bearbeiten: am Handy ein Blatt von unten über fast den ganzen Bildschirm,
   * am PC ein Dialog in der Mitte. Kopf mit Titel und Knopf rechts, Inhalt scrollt, Fuß bleibt unten
   * (auch über der Bildschirmtastatur). Esc, „Zurück“ (Android) und der Knopf im Kopf schließen;
   * Tippen daneben nicht. Mit dirty fragt Schließen erst, ob die Eingaben verworfen werden sollen.
   * Ein Eintrag im Verlauf sorgt dafür, dass „Zurück“ nur das Popup schließt (wie in der Ticket-Ansicht).
   */
  import { onMount, tick, type Snippet } from "svelte";
  import { pushState } from "$app/navigation";
  import { page } from "$app/state";
  import UndoToast from "./UndoToast.svelte";
  import { enterNext } from "$lib/enterNext.js";

  interface Props {
    /** z.B. „✏ Du bearbeitest: Uffizien“ oder „➕ Neue Buchung“ */
    title: string;
    onClose: () => void;
    /** Knopf rechts im Kopf: „✓ Fertig“, wenn jede Änderung schon gespeichert ist, sonst „✕“ */
    closeLabel?: string;
    /** schon etwas eingegeben, das beim Schließen verloren ginge */
    dirty?: boolean;
    /** Rückfrage beim Schließen mit dirty, z.B. „Änderungen verwerfen?“ */
    askText?: string;
    children: Snippet;
    /**
     * Fuß mit dem Hauptknopf; bekommt die Funktion zum Schließen (mit Rückfrage bei dirty) und typing:
     * im aktuellen Feld wird gerade getippt, die Eingabe ist aber noch nicht übernommen (das passiert erst
     * beim Verlassen des Felds). „Speichern“ soll dann schon aktiv aussehen.
     */
    footer?: Snippet<[() => void, boolean]>;
  }
  let { title, onClose, closeLabel = "✕", dirty = false, askText = "Eingaben verwerfen?", children, footer }: Props = $props();

  let dialog: HTMLDialogElement;
  let opened = false;
  let closing = false;
  /** Rückfrage „Eingaben verwerfen?“ sichtbar */
  let asking = $state(false);
  /**
   * Im Feld getippt, aber noch kein change: die meisten Felder übernehmen ihren Wert erst beim Verlassen.
   * Bis dahin gilt das Popup schon als geändert, damit Schließen nachfragt und „Speichern“ aktiv ist.
   */
  let typing = $state(false);
  function onInput(e: Event) {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(t.type))) typing = true;
  }
  /** Eingabe im aktuellen Feld übernehmen (löst dessen change aus) */
  async function commitTyping() {
    if (!typing) return;
    if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) document.activeElement.blur();
    typing = false;
    await tick();
  }
  /** sichtbare Höhe (mit Bildschirmtastatur kleiner) */
  let viewH = $state<number | null>(null);

  onMount(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pushState("", { ...page.state, editSheet: true });
    dialog.showModal();
    opened = true;
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    const vv = window.visualViewport;
    const onResize = () => (viewH = vv ? Math.round(vv.height) : null);
    onResize();
    vv?.addEventListener("resize", onResize);
    return () => {
      vv?.removeEventListener("resize", onResize);
      html.style.overflow = overflow;
      // vom Aufrufer geschlossen (z.B. nach dem Speichern): den eigenen Eintrag im Verlauf wieder entfernen
      if (!closing && page.state.editSheet) history.back();
      before?.focus({ preventScroll: true });
    };
  });

  // „Zurück“ gedrückt: der Eintrag im Verlauf ist weg
  $effect(() => {
    if (!opened || closing || page.state.editSheet) return;
    if (dirty || typing) {
      commitTyping();
      pushState("", { ...page.state, editSheet: true });
      asking = true;
      return;
    }
    closing = true;
    onClose();
  });

  // Ticket-Ansicht aus dem Popup heraus: das Popup tritt so lange zurück (sonst läge es darüber)
  $effect(() => {
    if (!opened) return;
    if (page.state.ticketView && dialog.open) dialog.close();
    else if (!page.state.ticketView && !dialog.open) dialog.showModal();
  });

  /** Schließen über Kopf, Fuß oder Esc; bei dirty erst nachfragen (auch von außen über bind:this) */
  export async function requestClose() {
    const wasTyping = typing;
    await commitTyping();
    if ((dirty || wasTyping) && !asking) {
      asking = true;
      return;
    }
    discard();
  }
  function discard() {
    asking = false;
    closing = true;
    if (page.state.editSheet) history.back();
    onClose();
  }

  function onCancel(e: Event) {
    e.preventDefault();
    if (asking) asking = false;
    else requestClose();
  }
</script>

<dialog bind:this={dialog} class="edit-sheet" aria-labelledby="edit-sheet-title" oncancel={onCancel}
  style:--view-h={viewH ? `${viewH}px` : null}>
  <header class="head">
    <h2 id="edit-sheet-title">{title}</h2>
    <button type="button" class="close" class:done={closeLabel !== "✕"} aria-label={closeLabel === "✕" ? "Schließen" : undefined}
      onclick={requestClose}>{closeLabel}</button>
  </header>
  {#if asking}
    <div class="ask" role="alert">
      <span>{askText}</span>
      <button type="button" class="ask-no" onclick={() => (asking = false)}>Weiter bearbeiten</button>
      <button type="button" class="ask-yes" onclick={discard}>Verwerfen</button>
    </div>
  {/if}
  <div class="body" use:enterNext oninputcapture={onInput} onchangecapture={() => (typing = false)}>
    {@render children()}
  </div>
  {#if footer}
    <footer class="foot">{@render footer(requestClose, typing)}</footer>
  {/if}
  <UndoToast />
</dialog>

<style>
  .edit-sheet {
    box-sizing: border-box;
    flex-direction: column;
    width: 100%;
    max-width: none;
    height: calc(var(--view-h, 100dvh) - 0.75rem);
    max-height: none;
    margin: auto 0 0;
    padding: 0;
    /* nur .body scrollt; der Rahmen selbst nie (sonst zweite Leiste bei Rundung, z.B. Skalierung 125 %) */
    overflow: hidden;
    border: none;
    border-radius: var(--radius) var(--radius) 0 0;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-lg);
    font: 0.92rem/1.35 var(--font);
  }
  .edit-sheet[open] {
    display: flex;
  }
  .edit-sheet::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }
  @media (min-width: 640px) {
    .edit-sheet {
      width: min(560px, calc(100vw - 2rem));
      height: fit-content;
      max-height: min(88vh, calc(var(--view-h, 100vh) - 2rem));
      margin: auto;
      border-radius: var(--radius);
    }
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.4rem 0.35rem 0.85rem;
    border-bottom: 1px solid var(--border);
    background: var(--accent-soft);
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1rem;
    color: var(--heading);
    overflow-wrap: anywhere;
  }
  button {
    font: inherit;
    cursor: pointer;
  }
  .close {
    flex: none;
    min-width: var(--tap);
    min-height: var(--tap);
    padding: 0 0.6rem;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-2);
    font-size: 1.15rem;
  }
  .close.done {
    padding: 0 1rem;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.95rem;
    font-weight: 700;
  }
  .ask {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
    padding: 0.5rem 0.85rem;
    background: var(--warn-soft);
    color: var(--warn);
    font-weight: 600;
  }
  .ask span {
    flex: 1 1 100%;
  }
  .ask button {
    flex: 1;
    min-height: var(--tap);
    border-radius: var(--radius-sm);
    font-weight: 600;
  }
  .ask-no {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .ask-yes {
    border: 1px solid var(--danger-border);
    background: var(--danger-soft);
    color: var(--danger);
  }
  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    /* Sicherung: nie waagerecht scrollen */
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding: 0.75rem 0.85rem;
  }
  .foot {
    flex: none;
    display: flex;
    gap: 0.5rem;
    padding: 0.5rem 0.85rem calc(0.5rem + env(safe-area-inset-bottom));
    border-top: 1px solid var(--border);
    background: var(--surface);
  }
</style>
