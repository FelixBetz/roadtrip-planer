<script lang="ts">
  // „Heute“ während der Reise: alles für den Tag auf einen Blick, mit einer Hand bedienbar.
  import { onMount, untrack } from "svelte";
  import type { PageData } from "./$types.js";
  import { buildPlan, fmtKm, fmtDuration, fmtDate, type PlanDay, fmtDayTimes } from "$lib/plan.js";
  import { googleMapsUrl, lodgingNavUrl } from "$lib/gmaps.js";
  import { addressUrl, nights, parkingText } from "$lib/lodging.js";
  import { localIso, todayInPlan, tripRange, addDays } from "$lib/today.js";
  import { fmtEuro } from "$lib/tolls.js";
  import type { BookingFile, Sight, Stop } from "$lib/types.js";
  import StopSights from "$lib/components/StopSights.svelte";
  import { sightsOf } from "$lib/sights.js";
  import { isReadonly } from "$lib/offline.svelte.js";
  import DayBookings from "$lib/components/DayBookings.svelte";
  import { bookingsByDay } from "$lib/bookings.js";
  import { filesOf } from "$lib/tickets.js";
  import { ticketUrl } from "$lib/pwa.js";
  import { openTickets } from "$lib/ticketViewer.svelte.js";
  import { lodgingHref } from "$lib/lodgingEntries.js";
  import { invalidateAll } from "$app/navigation";
  import WeatherChip from "$lib/components/WeatherChip.svelte";
  import WeatherDetail from "$lib/components/WeatherDetail.svelte";
  import { hourAt, weatherAsks, weatherPlace, type DayForecast } from "$lib/weather.js";
  import { loadWeather } from "$lib/weatherClient.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  const plan = $derived(buildPlan(data.stops, data.route, data.trip.start_date));
  // Datum des Geräts, erst im Browser (der Server kennt die Zeitzone nicht)
  let today = $state("");
  onMount(() => {
    today = localIso(new Date());
    // Tageswechsel bei offener App
    const t = setInterval(() => (today = localIso(new Date())), 60_000);
    return () => clearInterval(t);
  });
  const found = $derived(today ? todayInPlan(plan, today) : null);
  /** Wetter heute und morgen am Ziel bzw. Ort des Erkundungstags */
  let weather = $state(new Map<number, DayForecast>());
  let weatherOpen = $state(false);
  $effect(() => {
    const a = found ? weatherAsks(plan, today).filter((x) => x.dayNumber === found.today.dayNumber || x.dayNumber === found.tomorrow?.dayNumber) : [];
    if (!a.length) { weather = new Map(); return; }
    let live = true;
    loadWeather(a).then((w) => { if (live) weather = w; });
    return () => { live = false; };
  });
  // Sehenswürdigkeiten: eigener Stand für schnelles Abhaken; kommt die Seite neu vom Server, gilt der Server
  let sights = $state<Sight[]>(untrack(() => data.sights ?? []));
  $effect(() => { sights = data.sights ?? []; });
  const sightSaved = (x: Sight) => {
    const i = sights.findIndex((y) => y.id === x.id);
    sights = i < 0 ? [...sights, x] : sights.map((y) => (y.id === x.id ? x : y));
  };
  const sightRemoved = (id: number) => (sights = sights.filter((y) => y.id !== id));
  let files = $state<BookingFile[]>(untrack(() => data.tickets));
  $effect(() => { files = data.tickets; });
  /** Orte des Tages für die Sehenswürdigkeiten: Ziel bzw. Ort des Erkundungstags immer, die übrigen nur mit Einträgen */
  const sightPlaces = (d: PlanDay): Stop[] => {
    if (d.type === "rest") return [d.at];
    const others = [...(d.from === data.stops[0] ? [d.from] : []), ...d.pois.map((p) => p.stop)];
    return [...others.filter((x) => sightsOf(sights, x.id).length), d.to];
  };
  const range = $derived(tripRange(data.stops, data.trip.start_date));
  const booked = $derived(bookingsByDay(data.bookings, data.stops).byDay);

  /** Übernachtung heute: Ziel des Fahrtags bzw. Ort des Ruhetags (nicht am letzten Ziel) */
  const sleepAt = (d: PlanDay): Stop | null => {
    const s = d.type === "drive" ? d.to : d.at;
    return s === data.stops[data.stops.length - 1] ? null : s;
  };
  const dayStops = (legs: number[]) => data.stops.slice(legs[0], legs[legs.length - 1] + 2);
  const phoneHref = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
  const daysUntil = (from: string, to: string) =>
    Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
</script>

<svelte:head>
  <title>{trip.name} – Heute</title>
</svelte:head>

<div class="today-page">
  <header class="top">
    <a href="/" class="back">← Meine Reisen</a>
    <h1>📍 {trip.name}</h1>
  </header>

  {#if !today}
    <p class="muted">Lade …</p>
  {:else if !found}
    <section class="card">
      <h2>Heute ist kein Reisetag</h2>
      {#if !range}
        <p class="muted">Für die Reise ist noch kein Startdatum eingetragen.</p>
        <a class="btn" href="/trip/{trip.id}">Startdatum in der Planung setzen</a>
      {:else if today < range.first}
        {@const n = daysUntil(today, range.first)}
        <p>Es geht {n === 1 ? "morgen" : `in ${n} Tagen`} los: {fmtDate(new Date(range.first + "T00:00:00"), true)}.</p>
        <a class="btn" href="/trip/{trip.id}/summary">📅 Tagesübersicht ansehen</a>
      {:else}
        <p class="muted">Die Reise endete am {fmtDate(new Date(range.last + "T00:00:00"), true)}.</p>
        <a class="btn" href="/trip/{trip.id}/costs">💶 Kosten abrechnen</a>
      {/if}
    </section>
  {:else}
    {@const day = found.today}
    {@const stay = sleepAt(day)}
    <section class="card hero">
      <p class="when">Tag {day.dayNumber} von {plan.days.length} · {fmtDate(day.date, true)}</p>
      {#if day.type === "drive"}
        <h2>{day.from.name} → {day.to.name}</h2>
        {#if weather.get(day.dayNumber)}
          <p class="weather-line"><WeatherChip big weather={weather.get(day.dayNumber)!.main} place={weatherPlace(day).name} open={weatherOpen} onclick={() => (weatherOpen = !weatherOpen)} /> <span class="muted">in {weatherPlace(day).name}</span></p>
        {#if weatherOpen}<WeatherDetail forecast={weather.get(day.dayNumber)!} />{/if}
        {/if}
        {#if data.route}
          <p class="stats">
            <strong>{fmtKm(day.distance)}</strong> · 🚗 <strong>{fmtDuration(day.duration)}</strong>
            {#if day.visitMinutes > 0}<span class="muted"> + {fmtDuration(day.visitMinutes * 60)} Besichtigung</span>{/if}
            {#if day.breakMinutes > 0 && !day.departTime}<span class="muted"> + {fmtDuration(day.breakMinutes * 60)} Pause</span>{/if}
          </p>
        {/if}
        {#if day.departTime}
          <p class="stats">🕗 {fmtDayTimes(day)}</p>
        {/if}
        {#if day.pois.length}
          <ul class="pois">
            {#each day.pois as p}
              {@const pw = weather.get(day.dayNumber)?.places.find((x) => x.place.role === "poi" && x.place.stopId === p.stop.id)}
              <li>📍 {p.stop.name}{#if pw}{" "}<WeatherChip hour={hourAt(pw.hours, pw.place.at)} weather={hourAt(pw.hours, pw.place.at) ? null : pw.day} place={p.stop.name} />{/if} <span class="muted">· nach {fmtDuration(p.fromDayStartDuration)}{#if p.stop.visit_minutes}, {fmtDuration(p.stop.visit_minutes * 60)} Aufenthalt{/if}</span></li>
            {/each}
          </ul>
        {/if}
        <a class="btn ghost" href={googleMapsUrl(dayStops(day.legIndices))} target="_blank" rel="noopener">🧭 Ganze Tagesstrecke in Google Maps</a>
      {:else}
        <h2>🏛️ Erkundungstag in {day.at.name}</h2>
        {#if weather.get(day.dayNumber)}
          <p class="weather-line"><WeatherChip big weather={weather.get(day.dayNumber)!.main} place={weatherPlace(day).name} open={weatherOpen} onclick={() => (weatherOpen = !weatherOpen)} /> <span class="muted">in {weatherPlace(day).name}</span></p>
        {#if weatherOpen}<WeatherDetail forecast={weather.get(day.dayNumber)!} />{/if}
        {/if}
        {#if day.at.rest_notes}<p class="notes">{day.at.rest_notes}</p>{/if}
      {/if}
    </section>

    {#if booked.get(day.dayNumber)?.length}
      <section class="card">
        <h2>🎫 Heute gebucht und geplant</h2>
        <DayBookings tripId={trip.id} bookings={booked.get(day.dayNumber)!} stops={data.stops} startDate={trip.start_date} tickets={data.tickets} big onChanged={invalidateAll} />
      </section>
    {/if}

    {#if data.sightsOn}
      {@const places = sightPlaces(day)}
      <section class="card">
        <h2>👀 Heute anschauen</h2>
        {#each places as p (p.id)}
          {#if places.length > 1}<h3 class="sight-place">{p.name}</h3>{/if}
          <StopSights tripId={trip.id} stop={p} {sights} readonly={isReadonly()} big onSaved={sightSaved} onRemoved={sightRemoved}
            extrasOn={data.sightExtrasOn} filesOn={data.sightExtrasOn && data.ticketsOn} {files}
            onFileAdded={(f) => (files = [...files.filter((x) => x.id !== f.id), f])}
            onFileRemoved={(id) => (files = files.filter((x) => x.id !== id))} />
        {/each}
      </section>
    {/if}

    {#if stay}
      <section class="card">
        <h2>🛏️ {stay.lodging_name || `Unterkunft in ${stay.name}`}</h2>
        {#if lodgingNavUrl(stay)}
          <a class="btn big nav" href={lodgingNavUrl(stay)} target="_blank" rel="noopener">🚘 {stay.parking_address || stay.parking_lat !== null ? "Zum Parkplatz navigieren" : "Navigieren"}</a>
        {/if}
        <dl class="facts">
          {#if stay.lodging_address}
            <dt>Adresse</dt>
            <dd><a href={addressUrl(stay.lodging_address)} target="_blank" rel="noopener">{stay.lodging_address}</a></dd>
          {/if}
          {#if stay.lodging_checkin && day.type === "drive"}<dt>Check-in</dt><dd>ab {stay.lodging_checkin}</dd>{/if}
          {#if stay.lodging_checkout}<dt>Check-out</dt><dd>bis {stay.lodging_checkout}</dd>{/if}
          {#if stay.lodging_phone}<dt class="print-only">Telefon</dt><dd class="print-only">{stay.lodging_phone}</dd>{/if}
          {#if stay.lodging_booking_ref}<dt>Buchung</dt><dd class="mono">{stay.lodging_booking_ref}</dd>{/if}
          {#if stay.lodging_price}
            {@const n = nights(stay)}
            <dt>Preis</dt><dd>{fmtEuro(stay.lodging_price, true)}{#if n > 1}{" "}für {n} Nächte{/if}</dd>
          {/if}
        </dl>
        {#if parkingText(stay)}<p style="white-space: pre-line">🅿️ {parkingText(stay)}</p>{/if}
        <div class="row">
          {#each filesOf(data.tickets, { stopId: stay.id }) as f, i (f.id)}
            {@const all = filesOf(data.tickets, { stopId: stay.id })}
            <a class="btn ghost" href={ticketUrl(trip.id, f.id)} title={f.filename}
              onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); openTickets(trip.id, all, i, stay.lodging_name || `Unterkunft ${stay.name}`); }}>
              📄 Bestätigung{#if all.length > 1} {i + 1}{/if}
            </a>
          {/each}
          {#if stay.lodging_phone}<a class="btn ghost" href={phoneHref(stay.lodging_phone)}>📞 Anrufen</a>{/if}
          {#if stay.lodging_url}<a class="btn ghost" href={stay.lodging_url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
        </div>
        {#if !stay.lodging_name && !stay.lodging_address}
          <p class="muted">Noch keine Unterkunft eingetragen. <a href={lodgingHref(trip.id, stay.id)}>Bei den Buchungen eintragen</a></p>
        {/if}
      </section>
    {/if}

    <a class="btn big add" href="/trip/{trip.id}/costs?neu">➕ Ausgabe eintragen</a>

    {#if found.tomorrow}
      {@const next = found.tomorrow}
      <section class="card soft">
        <h2>Morgen · {fmtDate(next.date)}{#if weather.get(next.dayNumber)}{" "}<WeatherChip weather={weather.get(next.dayNumber)!.main} place={weatherPlace(next).name} />{/if}</h2>
        {#if next.type === "drive"}
          <p>
            {next.from.name} → <strong>{next.to.name}</strong>
            {#if data.route}<span class="muted"> · {fmtKm(next.distance)} · {fmtDuration(next.duration)}</span>{/if}
          </p>
          {#if day.type === "drive" || day.type === "rest"}
            {@const s = sleepAt(day)}
            {#if s?.lodging_checkout}<p class="muted">Check-out bis {s.lodging_checkout}</p>{/if}
          {/if}
        {:else}
          <p>🏛️ Erkundungstag in {next.at.name}</p>
        {/if}
        {#each booked.get(next.dayNumber) ?? [] as b (b.id)}
          <p class="muted">🎫 {b.start_time ? `${b.start_time} ` : ""}{b.title}</p>
        {/each}
      </section>
    {:else}
      <p class="muted end">🏁 Heute ist der letzte Tag der Reise.</p>
    {/if}
  {/if}
  {#if weather.size}<p class="muted small">Wetter: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a></p>{/if}
  {#if today && range && found}<p class="muted small">Reise vom {fmtDate(new Date(range.first + "T00:00:00"))} bis {fmtDate(new Date(addDays(range.last, 0) + "T00:00:00"))}</p>{/if}
</div>

<style>
  .today-page {
    max-width: 640px;
    margin: 0 auto;
    padding: 1rem 0.9rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }
  .top {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .back {
    font-size: 0.9rem;
    text-decoration: none;
    align-self: flex-start;
    padding: 0.4rem 0;
  }
  h1 {
    margin: 0;
    font-size: 1.35rem;
    color: var(--heading);
  }
  .card {
    background: var(--surface);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow);
    padding: 1rem;
  }
  .card.soft {
    background: var(--surface-2);
    box-shadow: none;
    border: 1px solid var(--border);
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.15rem;
  }
  .soft h2 {
    font-size: 1rem;
    color: var(--muted);
  }
  .weather-line {
    margin: 0.2rem 0 0;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .when {
    margin: 0 0 0.25rem;
    font-size: 0.85rem;
    color: var(--muted);
    font-weight: 600;
  }
  .hero h2 {
    font-size: 1.4rem;
  }
  .stats {
    margin: 0 0 0.6rem;
    font-size: 1.05rem;
  }
  .pois {
    list-style: none;
    margin: 0 0 0.7rem;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .notes {
    white-space: pre-wrap;
    margin: 0;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.8rem;
    text-align: center;
  }
  .end {
    text-align: center;
    margin: 0.4rem 0;
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.35rem 0.9rem;
    margin: 0.7rem 0;
  }
  dt {
    color: var(--muted);
    font-size: 0.9rem;
  }
  dd {
    margin: 0;
    font-weight: 600;
  }
  .mono {
    font-family: ui-monospace, monospace;
    user-select: all; /* zum Kopieren mit einem Tippen markieren */
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .btn {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    text-decoration: none;
  }
  .btn.ghost {
    background: var(--surface-2);
    color: var(--link);
    border: 1px solid var(--border);
  }
  .btn.big {
    width: 100%;
    min-height: 56px;
    font-size: 1.1rem;
  }
  .btn.nav {
    background: var(--success-bg);
    color: var(--on-accent);
  }
  /* Auf Papier: Inhalt ohne Knöpfe (Telefon steht dann als Text in der Liste) */
  @media print {
    .btn,
    .back {
      display: none !important;
    }
    .card {
      border: 1px solid var(--border);
    }
  }  .sight-place {
    margin: 0.6rem 0 0;
    font-size: 0.95rem;
  }
</style>
