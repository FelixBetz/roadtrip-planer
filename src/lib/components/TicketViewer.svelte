<script lang="ts">
  /**
   * Ticket-Ansicht über der ganzen Seite: PDFs (pdf.js, erst beim ersten PDF geladen) und Bilder,
   * Zoom mit zwei Fingern, Doppeltipp oder + und −, wischen zum nächsten Ticket, „Hell“ für
   * QR-Codes an der Kasse (weißer Hintergrund, Bildschirm bleibt an), Teilen und Herunterladen.
   * Die Datei kommt über dieselbe geschützte Adresse wie „Ticket öffnen“, offline aus dem Ticket-Cache.
   */
  import { onDestroy, tick, untrack } from "svelte";
  import type { BookingFile } from "$lib/types.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { clampZoom, zoomStep, swipe, stepIndex, renderSize, downloadName } from "$lib/ticketView.js";

  interface Props {
    tripId: number;
    files: BookingFile[];
    index: number;
    title?: string;
    onClose: () => void;
  }
  let { tripId, files, index = $bindable(), title = "", onClose }: Props = $props();

  const file = $derived(files[index]);
  let zoom = $state(1);
  let bright = $state(false);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let blob = $state<Blob | null>(null);
  let imgUrl = $state<string | null>(null);
  let stage = $state<HTMLDivElement>();
  let pagesEl = $state<HTMLDivElement>();
  let stageWidth = $state(0);
  /** Vorschau beim Zoomen mit zwei Fingern, bis neu gerendert ist */
  let pinchScale = $state(1);

  type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;
  let pdf: PdfDoc | null = null;
  let task: import("pdfjs-dist").PDFDocumentLoadingTask | null = null;
  let loadSeq = 0;

  async function pdfjs() {
    const lib = await import("pdfjs-dist");
    // Worker liegt bei den App-Dateien (offline im App-Cache), kein CDN
    const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    lib.GlobalWorkerOptions.workerSrc = worker;
    return lib;
  }

  // Ticket laden, wenn es wechselt
  $effect(() => {
    const f = file;
    if (!f) return;
    untrack(() => load(f));
  });

  async function load(f: BookingFile) {
    const seq = ++loadSeq;
    loading = true;
    error = null;
    zoom = 1;
    cleanup();
    try {
      const res = await fetch(ticketUrl(tripId, f.id));
      if (!res.ok) throw new Error(String(res.status));
      const b = await res.blob();
      if (seq !== loadSeq) return;
      blob = b;
      if (f.mime === "application/pdf") {
        const lib = await pdfjs();
        const t = lib.getDocument({ data: new Uint8Array(await b.arrayBuffer()), enableXfa: false });
        task = t;
        const doc = await t.promise;
        if (seq !== loadSeq) {
          t.destroy();
          return;
        }
        pdf = doc;
        await tick();
        await renderPdf();
      } else {
        imgUrl = URL.createObjectURL(b);
      }
    } catch {
      if (seq === loadSeq) {
        error = navigator.onLine
          ? "Das Ticket konnte nicht geöffnet werden."
          : "Dieses Ticket ist noch nicht auf dem Gerät gespeichert. Öffne die Reise einmal mit Netz, dann geht es auch offline.";
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  let renderSeq = 0;
  async function renderPdf() {
    const doc = pdf;
    if (!doc || !pagesEl || !stageWidth) return;
    const seq = ++renderSeq;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(200, stageWidth - 16);
    const canvases: HTMLCanvasElement[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const size = renderSize(base.width, base.height, width, zoom, dpr);
      const vp = page.getViewport({ scale: size.scale });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      c.style.width = `${size.cssWidth}px`;
      c.style.height = `${size.cssHeight}px`;
      c.setAttribute("aria-label", `Seite ${n} von ${doc.numPages}`);
      await page.render({ canvas: c, viewport: vp, background: "#ffffff" }).promise;
      if (seq !== renderSeq) return;
      canvases.push(c);
    }
    pinchScale = 1;
    pagesEl.replaceChildren(...canvases);
  }

  // neu rendern bei Zoom oder anderer Breite (Handy gedreht)
  $effect(() => {
    void zoom;
    void stageWidth;
    if (pdf) untrack(renderPdf);
  });

  function cleanup() {
    task?.destroy();
    task = null;
    pdf = null;
    if (imgUrl) URL.revokeObjectURL(imgUrl);
    imgUrl = null;
    blob = null;
    pagesEl?.replaceChildren();
  }

  // ── Gesten: zwei Finger zoomen, Doppeltipp, wischen ─────────
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchStart = 0;
  let downAt = { x: 0, y: 0, t: 0 };
  let lastTap = 0;

  const dist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  function onDown(e: PointerEvent) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (pointers.size === 2) pinchStart = dist();
  }

  function onMove(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinchStart) pinchScale = clampZoom((zoom * dist()) / pinchStart) / zoom;
  }

  function onUp(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    const wasPinch = pointers.size === 2 || pinchStart > 0;
    pointers.delete(e.pointerId);
    if (wasPinch) {
      if (pointers.size === 0) {
        const z = clampZoom(zoom * pinchScale);
        pinchStart = 0;
        if (Math.abs(z - zoom) > 0.05) zoom = z;
        else pinchScale = 1;
        if (!pdf) pinchScale = 1;
      }
      return;
    }
    const dx = e.clientX - downAt.x;
    const dy = e.clientY - downAt.y;
    if (zoom === 1 && files.length > 1) {
      const dir = swipe(dx, dy);
      if (dir) {
        index = stepIndex(index, files.length, dir);
        return;
      }
    }
    // Doppeltipp: hinein (an die Stelle) oder zurück auf ganze Breite
    if (Math.hypot(dx, dy) < 10 && Date.now() - downAt.t < 300) {
      const now = Date.now();
      if (now - lastTap < 350) {
        zoom = zoom > 1 ? 1 : 2.5;
        lastTap = 0;
      } else lastTap = now;
    }
  }

  /** Der Browser hat die Geste übernommen (Scrollen): nichts auswerten */
  function onCancel(e: PointerEvent) {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      pinchStart = 0;
      pinchScale = 1;
    }
  }

  // ── Hell: weißer Hintergrund, Bildschirm bleibt an ──────────
  let lock: WakeLockSentinel | null = null;
  async function wake(on: boolean) {
    try {
      if (on && !lock && "wakeLock" in navigator && document.visibilityState === "visible") {
        lock = await navigator.wakeLock.request("screen");
        lock.addEventListener("release", () => (lock = null));
      } else if (!on && lock) {
        await lock.release();
        lock = null;
      }
    } catch {
      // nicht unterstützt oder abgelehnt (Akku-Sparmodus): dann eben ohne
    }
  }
  $effect(() => {
    const on = bright;
    untrack(() => wake(on));
  });
  // Nach dem Wechsel in eine andere App gibt der Browser die Sperre frei: zurück, wieder holen
  function onVisible() {
    if (bright && document.visibilityState === "visible") wake(true);
  }

  // ── Teilen und herunterladen ────────────────────────────────
  let shareNote = $state<string | null>(null);
  // Teilen nur, wo das Gerät Dateien teilen kann; sonst gibt es nur „Herunterladen“
  const canShareFiles =
    typeof navigator !== "undefined" &&
    !!navigator.canShare?.({ files: [new File([new Uint8Array(1)], "t.pdf", { type: "application/pdf" })] });

  const current = () => (blob && file ? new File([blob], downloadName(file.filename, file.mime), { type: file.mime }) : null);

  async function share() {
    const f = current();
    if (!f) return;
    try {
      await navigator.share({ files: [f], title: title || f.name });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) download();
    }
  }

  /** aus dem schon geladenen Inhalt, geht also auch offline */
  function download() {
    const f = current();
    if (!f) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    shareNote = "Heruntergeladen.";
    setTimeout(() => (shareNote = null), 3000);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowRight") index = stepIndex(index, files.length, 1);
    else if (e.key === "ArrowLeft") index = stepIndex(index, files.length, -1);
    else if (e.key === "+") zoom = zoomStep(zoom, 1);
    else if (e.key === "-") zoom = zoomStep(zoom, -1);
  }

  // Seite darunter nicht mitscrollen
  $effect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => (document.body.style.overflow = prev);
  });

  onDestroy(() => {
    loadSeq++;
    renderSeq++;
    cleanup();
    wake(false);
  });
</script>

<svelte:window onkeydown={onKey} />
<svelte:document onvisibilitychange={onVisible} />

<div class="viewer" class:bright role="dialog" aria-modal="true" aria-label="Ticket {file?.filename ?? ''}">
  <header>
    <button type="button" class="close" aria-label="Schließen" onclick={onClose}>✕</button>
    <div class="title">
      <strong>{title || file?.filename}</strong>
      {#if files.length > 1}<small>Ticket {index + 1} von {files.length}</small>{:else if title}<small>{file?.filename}</small>{/if}
    </div>
    <button type="button" class="tool" class:on={bright} aria-pressed={bright} onclick={() => (bright = !bright)} title="Weißer Hintergrund, Bildschirm bleibt an">☀️ Hell</button>
    {#if canShareFiles}
      <button type="button" class="tool" disabled={!blob} onclick={share} title="Mit einer anderen App teilen" aria-label="Teilen"><span aria-hidden="true">⤴</span><span class="tool-label">Teilen</span></button>
    {/if}
    <button type="button" class="tool" disabled={!blob} onclick={download} title="Datei auf dem Gerät speichern" aria-label="Herunterladen"><span aria-hidden="true">⬇</span><span class="tool-label">Herunterladen</span></button>
  </header>

  <div
    class="stage"
    role="region"
    aria-label="Ticket"
    bind:this={stage}
    bind:clientWidth={stageWidth}
    onpointerdown={onDown}
    onpointermove={onMove}
    onpointerup={onUp}
    onpointercancel={onCancel}
    style:touch-action={zoom === 1 ? "pan-y" : "pan-x pan-y"}
  >
    {#if loading}<p class="msg">Ticket wird geöffnet …</p>{/if}
    {#if error}<p class="msg error" role="alert">{error}</p>{/if}
    <div class="pages" bind:this={pagesEl} style:transform={pinchScale !== 1 ? `scale(${pinchScale})` : undefined}></div>
    {#if imgUrl}
      <img src={imgUrl} alt={file?.filename} style:width="{100 * zoom * pinchScale}%" draggable="false" />
    {/if}
  </div>

  <footer>
    {#if files.length > 1}
      <button type="button" class="nav" aria-label="Voriges Ticket" disabled={index === 0} onclick={() => (index = stepIndex(index, files.length, -1))}>‹</button>
    {/if}
    <div class="zoom">
      <button type="button" aria-label="Verkleinern" disabled={zoom <= 1} onclick={() => (zoom = zoomStep(zoom, -1))}>−</button>
      <span>{Math.round(zoom * pinchScale * 100)} %</span>
      <button type="button" aria-label="Vergrößern" disabled={zoom >= 5} onclick={() => (zoom = zoomStep(zoom, 1))}>+</button>
    </div>
    {#if files.length > 1}
      <button type="button" class="nav" aria-label="Nächstes Ticket" disabled={index === files.length - 1} onclick={() => (index = stepIndex(index, files.length, 1))}>›</button>
    {/if}
    {#if shareNote}<span class="note" role="status">{shareNote}</span>{/if}
  </footer>
</div>

<style>
  .viewer {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    background: #111418;
    color: #f2f4f7;
  }
  .viewer.bright {
    background: #ffffff;
    color: #111418;
  }
  header,
  footer {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.5rem;
    padding-top: max(0.4rem, env(safe-area-inset-top));
  }
  footer {
    justify-content: center;
    padding-bottom: max(0.5rem, env(safe-area-inset-bottom));
  }
  button {
    font: inherit;
    min-width: 48px;
    min-height: 48px;
    border: 1px solid rgba(127, 127, 127, 0.45);
    border-radius: 10px;
    background: rgba(127, 127, 127, 0.15);
    color: inherit;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .close {
    font-size: 1.2rem;
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title strong,
  .title small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title small {
    opacity: 0.7;
    font-size: 0.8rem;
  }
  .tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    padding: 0 0.6rem;
    font-size: 0.85rem;
    font-weight: 600;
  }
  /* schmale Handys: nur die Zeichen, damit der Titel Platz behält */
  @media (max-width: 480px) {
    .tool-label {
      display: none;
    }
  }
  .tool.on {
    background: #facc15;
    color: #111418;
    border-color: #facc15;
  }
  .stage {
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 8px;
    -webkit-user-select: none;
    user-select: none;
  }
  .pages {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    transform-origin: top left;
  }
  .pages :global(canvas) {
    display: block;
    background: #fff;
    box-shadow: 0 1px 6px rgba(0, 0, 0, 0.35);
  }
  img {
    display: block;
    max-width: none;
    background: #fff;
  }
  .msg {
    text-align: center;
    margin: 2rem 1rem;
  }
  .msg.error {
    color: #f87171;
  }
  .bright .msg.error {
    color: #b91c1c;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .zoom span {
    min-width: 3.5rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .nav {
    font-size: 1.6rem;
    line-height: 1;
  }
  .note {
    font-size: 0.85rem;
    opacity: 0.8;
  }
</style>
