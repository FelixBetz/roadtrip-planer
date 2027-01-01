<script lang="ts">
  import type { RouteData, Stop } from "$lib/types.js";
  import type { TripPlan } from "$lib/plan.js";
  import { fmtKm, fmtDuration, fmtDate, fmtDayTimes } from "$lib/plan.js";
  import { SESSION_COLORS } from "$lib/colors.js";
  import { flushSync, onMount } from "svelte";

  interface Props {
    stops: Stop[];
    route: RouteData | null;
    plan: TripPlan;
    selectedId?: number | null;
    onSelect?: (id: number) => void;
    /** Auf schmalen Bildschirmen die Strecke senkrecht von oben nach unten zeigen */
    mobileVertical?: boolean;
  }

  let { stops, route, plan, selectedId = null, onSelect, mobileVertical = false }: Props = $props();

  const legsOk = $derived(!!route && route.legs.length === stops.length - 1);

  interface Node {
    stop: Stop;
    index: number;
    x: number; // 0..1
    isEnd: boolean;
  }

  /** Sichtbare Punkte (ohne reine Wegpunkte) mit Position proportional zur Strecke. */
  const nodes = $derived.by((): Node[] => {
    if (stops.length === 0) return [];
    const cum: number[] = [0];
    for (let i = 1; i < stops.length; i++) {
      cum[i] = cum[i - 1] + (legsOk ? route!.legs[i - 1].distance : 1);
    }
    const total = cum[cum.length - 1] || 1;
    return stops
      .map((s, i) => ({ stop: s, index: i, x: cum[i] / total, isEnd: i === 0 || i === stops.length - 1 }))
      .filter((n) => n.isEnd || n.stop.kind !== "via");
  });

  /** Abschnitte zwischen zwei sichtbaren Punkten: Linie in Tagesfarbe + km/Zeit */
  const gaps = $derived.by(() => {
    const out: { x1: number; x2: number; color: string; distance: number; duration: number }[] = [];
    for (let n = 0; n < nodes.length - 1; n++) {
      const a = nodes[n], b = nodes[n + 1];
      let distance = 0, duration = 0;
      for (let i = a.index; i < b.index; i++) {
        distance += route?.legs[i]?.distance ?? 0;
        duration += route?.legs[i]?.duration ?? 0;
      }
      const color = SESSION_COLORS[(plan.legColor[a.index] ?? 0) % SESSION_COLORS.length];
      out.push({ x1: a.x, x2: b.x, color, distance, duration });
    }
    return out;
  });

  /** Klammern „Tag X“ über den Fahrtagen */
  const dayBands = $derived.by(() => {
    const byIndex = new Map(nodes.map((n) => [n.index, n.x]));
    return plan.days
      .filter((d) => d.type === "drive")
      .map((d) => {
        const fromIdx = stops.indexOf(d.from);
        const toIdx = stops.indexOf(d.to);
        return {
          day: d,
          x1: byIndex.get(fromIdx) ?? 0,
          x2: byIndex.get(toIdx) ?? 1,
          color: SESSION_COLORS[d.colorIndex % SESSION_COLORS.length],
        };
      });
  });

  /** Erkundungstage pro Etappenziel (für Badge) */
  function restDaysAt(s: Stop, index: number): number {
    return index > 0 && index < stops.length - 1 && s.kind === "stage" ? s.rest_days : 0;
  }

  /** Datum(e) der Erkundungstage an einem Etappenziel, z.B. „Mi., 02.06.“ oder „Mi., 02.06. – Do., 03.06.“ */
  function restDatesAt(s: Stop): string {
    const dates = plan.days.filter((d) => d.type === "rest" && d.at === s).map((d) => d.date);
    if (!dates.length || !dates[0]) return "";
    const first = fmtDate(dates[0]);
    return dates.length > 1 ? `${first} – ${fmtDate(dates[dates.length - 1])}` : first;
  }

  const startDate = $derived(plan.days[0]?.date ?? null);

  /** Fahrtag, der an diesem Punkt beginnt: für „Tag X“ an der senkrechten Strecke */
  function dayStartingAt(index: number) {
    return plan.days.filter((d) => d.type === "drive").find((d) => stops.indexOf(d.from) === index);
  }

  function stopIcon(n: Node): string {
    if (n.stop.kind === "poi" && !n.isEnd) return "📍";
    return n.index === 0 ? "🚩" : n.index === stops.length - 1 ? "🏁" : "🏨";
  }

  /** Zusatz neben dem Ortsnamen: Abfahrt, Tag + Datum der Ankunft bzw. Aufenthalt am Zwischenziel */
  function stopNote(n: Node): string {
    if (n.stop.kind === "poi" && !n.isEnd) {
      return n.stop.visit_minutes ? `${fmtDuration(n.stop.visit_minutes * 60)} Aufenthalt` : "";
    }
    if (n.index === 0) return startDate ? `Abfahrt ${fmtDate(startDate)}` : "";
    return dayNumbersArriving(n.stop);
  }

  function dayNumbersArriving(s: Stop): string {
    const d = plan.days.find((d) => d.type === "drive" && d.to === s);
    if (!d) return "";
    return d.date ? `Tag ${d.dayNumber} · ${fmtDate(d.date)}` : `Tag ${d.dayNumber}`;
  }

  // Kein horizontales Scrollen: die Leiste passt sich der Breite an. Liegen Beschriftungen
  // zu dicht beieinander, werden sie auf mehrere Zeilen verteilt.
  const PAD = 56; // Platz links/rechts für die Beschriftungen an den Enden
  let width = $state(0);
  /** Beim Drucken für die Breite von A4 anordnen, nicht für die des Bildschirms (z.B. Handy) */
  const PRINT_WIDTH = 680;
  let printing = $state(false);
  onMount(() => {
    const before = () => flushSync(() => (printing = true));
    const after = () => (printing = false);
    addEventListener("beforeprint", before);
    addEventListener("afterprint", after);
    return () => {
      removeEventListener("beforeprint", before);
      removeEventListener("afterprint", after);
    };
  });
  const trackPx = $derived(Math.max(1, (printing ? PRINT_WIDTH : width) - 2 * PAD));

  /** Weist jedem Punkt die erste Zeile zu, in der seine Beschriftung nicht mit der vorherigen kollidiert. */
  function assignRows(xs: number[], labelPx: number): number[] {
    const lastEnd: number[] = [];
    return xs.map((x) => {
      const px = x * trackPx;
      let row = lastEnd.findIndex((end) => px - labelPx / 2 >= end);
      if (row === -1) row = lastEnd.length;
      lastEnd[row] = px + labelPx / 2;
      return row;
    });
  }

  const bottomNodes = $derived(nodes.filter((n) => n.stop.kind !== "poi" || n.isEnd));
  const topNodes = $derived(nodes.filter((n) => n.stop.kind === "poi" && !n.isEnd));
  const bottomRows = $derived(assignRows(bottomNodes.map((n) => n.x), 118));
  const topRows = $derived(assignRows(topNodes.map((n) => n.x), 112));
  const BOTTOM_ROW_H = 62;
  const TOP_ROW_H = 30;
  // Höhe der untersten Beschriftungszeile: mit Erkundungstag-Badge + Datum ist sie höher
  const bottomHeight = $derived.by(() => {
    if (!bottomNodes.length) return 40;
    const maxRow = Math.max(...bottomRows);
    const lastRowHasRest = bottomNodes.some((n, k) => bottomRows[k] === maxRow && restDaysAt(n.stop, n.index) > 0);
    return maxRow * BOTTOM_ROW_H + (lastRowHasRest ? 66 : 40);
  });
  const topHeight = $derived(topNodes.length ? (Math.max(...topRows) + 1) * TOP_ROW_H + 8 : 8);
</script>

{#if nodes.length >= 2}
  {#if mobileVertical}
    <!-- Handy: Strecke senkrecht, jeder Ort direkt an seinem Punkt -->
    <ol class="vstrip">
      {#each nodes as n, k}
        {@const poi = n.stop.kind === "poi" && !n.isEnd}
        {@const rest = restDaysAt(n.stop, n.index)}
        {@const note = stopNote(n)}
        <li class="vrow vstop" class:poi>
          <span class="rail" aria-hidden="true">
            {#if k > 0}<span class="rail-top" style="background:{gaps[k - 1].color}"></span>{/if}
            {#if k < gaps.length}<span class="rail-bottom" style="background:{gaps[k].color}"></span>{/if}
            <span class="vdot" class:poi class:end={n.isEnd}></span>
          </span>
          <span class="vbody">
            {#if onSelect}
              <!-- Planung: Antippen wählt den Ort wie in der waagrechten Strecke -->
              <button type="button" class="vname vselect" class:selected={n.stop.id === selectedId} onclick={() => onSelect(n.stop.id)}
                ><strong>{stopIcon(n)} {n.stop.name}</strong>{#if note}<small>{note}</small>{/if}</button
              >
            {:else}
              <span class="vname"><strong>{stopIcon(n)} {n.stop.name}</strong>{#if note}<small>{note}</small>{/if}</span>
            {/if}
            {#if rest > 0}
              {@const restDates = restDatesAt(n.stop)}
              <span class="vrest">+{rest} Erkundungstag{rest > 1 ? "e" : ""}{#if restDates}{" · "}{restDates}{/if}</span>
            {/if}
          </span>
        </li>
        {#if k < gaps.length}
          {@const g = gaps[k]}
          {@const day = dayStartingAt(n.index)}
          <li class="vrow vleg">
            <span class="rail" aria-hidden="true"><span class="rail-line" style="background:{g.color}"></span></span>
            <span class="vleg-info">
              {#if day}
                <span class="vday" style="--c:{SESSION_COLORS[day.colorIndex % SESSION_COLORS.length]}">Tag {day.dayNumber}</span>
              {/if}
              {#if legsOk}<span>{fmtKm(g.distance)} · {fmtDuration(g.duration)}</span>{/if}
              {#if day?.departTime}<span class="vtimes">🕗 {fmtDayTimes(day)}</span>{/if}
            </span>
          </li>
        {/if}
      {/each}
    </ol>
  {/if}
  <div class="strip-wrap" class:has-vertical={mobileVertical}>
    <div class="strip" style="padding: 0 {PAD}px" bind:clientWidth={width}>
      <!-- Tagesklammern -->
      <div class="bands">
        {#each dayBands as b}
          {@const bandPx = (b.x2 - b.x1) * trackPx}
          <div
            class="band"
            style="left:{b.x1 * 100}%; width:{(b.x2 - b.x1) * 100}%; --c:{b.color}"
            title="{fmtKm(b.day.distance)} · {fmtDuration(b.day.duration)}"
          >
            {#if bandPx >= 44}
              <span>
                Tag {b.day.dayNumber}{#if legsOk && bandPx >= 100}{" · "}{fmtKm(b.day.distance)}{/if}{#if legsOk && bandPx >= 170}{" · "}{fmtDuration(b.day.duration)}{/if}
              </span>
            {/if}
          </div>
        {/each}
      </div>

      <!-- Zwischenziel-Beschriftungen (oben) -->
      <div class="labels top" style="height:{topHeight}px">
        {#each topNodes as n, k}
          <button
            class="label poi print-keep"
            class:selected={n.stop.id === selectedId}
            style="left:{n.x * 100}%; bottom:{2 + topRows[k] * TOP_ROW_H}px"
            onclick={() => onSelect?.(n.stop.id)}
          >
            📍 {n.stop.name}
            {#if n.stop.visit_minutes}
              <small>{fmtDuration(n.stop.visit_minutes * 60)} Aufenthalt</small>
            {/if}
          </button>
        {/each}
      </div>

      <!-- Linie -->
      <div class="track">
        {#each gaps as g}
          <div class="seg" style="left:{g.x1 * 100}%; width:{(g.x2 - g.x1) * 100}%; background:{g.color}">
            {#if legsOk && (g.x2 - g.x1) * trackPx >= 46}
              <span class="seg-info">{fmtKm(g.distance)}<br />{fmtDuration(g.duration)}</span>
            {/if}
          </div>
        {/each}
        {#each nodes as n}
          <button
            class="dot print-keep"
            class:poi={n.stop.kind === "poi" && !n.isEnd}
            class:end={n.isEnd}
            class:selected={n.stop.id === selectedId}
            style="left:{n.x * 100}%"
            title={n.stop.name}
            aria-label={n.stop.name}
            onclick={() => onSelect?.(n.stop.id)}
          ></button>
        {/each}
      </div>

      <!-- Etappenziel-Beschriftungen (unten) -->
      <div class="labels bottom" style="height:{bottomHeight}px">
        {#each bottomNodes as n, k}
            {@const rest = restDaysAt(n.stop, n.index)}
            <button
              class="label stage print-keep"
              class:selected={n.stop.id === selectedId}
              style="left:{n.x * 100}%; top:{4 + bottomRows[k] * BOTTOM_ROW_H}px"
              onclick={() => onSelect?.(n.stop.id)}
            >
              <strong>{n.index === 0 ? "🚩" : n.index === stops.length - 1 ? "🏁" : "🏨"} {n.stop.name}</strong>
              {#if n.index > 0}
                <small>{dayNumbersArriving(n.stop)}</small>
              {:else if startDate}
                <small>Abfahrt {fmtDate(startDate)}</small>
              {/if}
              {#if rest > 0}
                {@const restDates = restDatesAt(n.stop)}
                <span class="rest">+{rest} Erkundungstag{rest > 1 ? "e" : ""}</span>
                {#if restDates}<small class="rest-date">{restDates}</small>{/if}
              {/if}
            </button>
        {/each}
      </div>
    </div>
  </div>
{:else}
  <p class="strip-empty">Füge mindestens zwei Orte hinzu, um die Strecke zu sehen.</p>
{/if}

<style>
  .strip-wrap {
    overflow: hidden;
    padding: 0.25rem 0 0.5rem;
  }
  .strip {
    position: relative;
    box-sizing: border-box;
  }
  .bands,
  .labels,
  .track {
    position: relative;
  }

  .bands {
    height: 26px;
  }
  .band {
    position: absolute;
    top: 4px;
    height: 18px;
    border: 2px solid var(--c);
    border-bottom: none;
    border-radius: 6px 6px 0 0;
    box-sizing: border-box;
    display: flex;
    justify-content: center;
  }
  .band span {
    position: relative;
    top: -10px;
    background: var(--surface);
    padding: 0 6px;
    font-size: 0.75rem;
    font-weight: 700;
    /* Tagesfarbe, zum Text hin abgedunkelt bzw. aufgehellt: gut lesbar, hell wie dunkel */
    color: color-mix(in srgb, var(--c) 70%, var(--text));
    white-space: nowrap;
  }

  .label {
    position: absolute;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    background: none;
    border: none;
    padding: 2px 4px;
    font: inherit;
    font-size: 0.8rem;
    color: var(--text);
    white-space: nowrap;
    cursor: pointer;
    border-radius: var(--radius-sm);
    max-width: 160px;
  }
  .label strong {
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 150px;
  }
  .label small {
    color: var(--muted);
    font-size: 0.7rem;
  }
  .labels.top .label {
    color: var(--pink);
  }
  .label.selected {
    background: var(--warn-soft);
  }
  .label small.rest-date {
    color: var(--warn);
  }
  .rest {
    margin-top: 2px;
    background: var(--warn-soft);
    color: var(--warn);
    border-radius: 999px;
    padding: 0 6px;
    font-size: 0.68rem;
    font-weight: 600;
  }

  .track {
    height: 56px;
  }
  .seg {
    position: absolute;
    top: 15px;
    height: 6px;
  }
  .seg-info {
    position: absolute;
    left: 50%;
    top: 9px;
    transform: translateX(-50%);
    font-size: 0.66rem;
    color: var(--text-2);
    text-align: center;
    line-height: 1.15;
    white-space: nowrap;
    pointer-events: none;
  }
  .dot {
    position: absolute;
    top: 8px;
    width: 20px;
    height: 20px;
    margin-left: -10px;
    border-radius: 50%;
    background: var(--surface);
    border: 4px solid var(--brand);
    box-sizing: border-box;
    cursor: pointer;
    padding: 0;
    z-index: 1;
  }
  .dot.end {
    background: var(--brand);
  }
  .dot.poi {
    top: 11px;
    width: 14px;
    height: 14px;
    margin-left: -7px;
    border: 3px solid var(--pink-border);
    border-radius: 3px;
    transform: rotate(45deg);
  }
  .dot.selected {
    box-shadow: 0 0 0 4px var(--warn-border);
  }

  /* Senkrechte Strecke: nur auf schmalen Bildschirmen, nie im Druck */
  .vstrip {
    display: none;
    list-style: none;
    margin: 0;
    padding: 0.25rem 0;
  }
  @media screen and (max-width: 600px) {
    .strip-wrap.has-vertical {
      display: none;
    }
    .vstrip {
      display: block;
    }
  }
  .vrow {
    display: grid;
    grid-template-columns: 28px 1fr;
    column-gap: 10px;
  }
  .rail {
    position: relative;
  }
  .rail-top,
  .rail-bottom,
  .rail-line {
    position: absolute;
    left: 11px;
    width: 6px;
  }
  .rail-line {
    top: 0;
    bottom: 0;
  }
  .rail-top {
    top: 0;
    height: 17px;
  }
  .rail-bottom {
    top: 17px;
    bottom: 0;
  }
  .vdot {
    position: absolute;
    z-index: 1;
    top: 7px;
    left: 4px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--surface);
    border: 4px solid var(--brand);
    box-sizing: border-box;
  }
  .vdot.end {
    background: var(--brand);
  }
  .vdot.poi {
    top: 10px;
    left: 7px;
    width: 14px;
    height: 14px;
    border: 3px solid var(--pink-border);
    border-radius: 3px;
    transform: rotate(45deg);
  }
  .vbody {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-height: 34px;
    padding: 6px 0;
    line-height: 1.3;
  }
  .vname {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 8px;
  }
  .vselect {
    font: inherit;
    color: inherit;
    text-align: left;
    background: none;
    border: 0;
    padding: 0;
    margin: 0;
    min-height: 0;
    cursor: pointer;
  }
  .vselect.selected strong {
    text-decoration: underline;
    text-decoration-color: var(--warn-border);
    text-decoration-thickness: 3px;
  }
  .vname small {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .vstop.poi .vname strong {
    color: var(--pink);
    font-weight: 600;
  }
  .vrest {
    margin-top: 4px;
    background: var(--warn-soft);
    color: var(--warn);
    border-radius: 999px;
    padding: 1px 8px;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .vleg-info {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    padding: 2px 0 2px 26px;
    font-size: 0.85rem;
    color: var(--text-2);
  }
  .vday {
    border: 2px solid var(--c);
    border-radius: 999px;
    padding: 0 7px;
    font-size: 0.78rem;
    font-weight: 700;
    color: color-mix(in srgb, var(--c) 70%, var(--text));
  }
  .strip-empty {
    color: var(--muted);
    font-size: 0.9rem;
    margin: 0.5rem 0;
  }
</style>
