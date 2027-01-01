<script lang="ts">
  import BetaBadge from "$lib/components/BetaBadge.svelte";
  import type { PageData } from "./$types.js";
  import { buildPlan, fmtKm, fmtDuration, fmtDate, fmtDayDate, isToday, fmtDayTimes } from "$lib/plan.js";
  import { SESSION_COLORS } from "$lib/colors.js";
  import { estimateTolls, tollsForLegs, fmtEuro, COUNTRY_NAME, TOLL_RULES, TOLL_SOURCES } from "$lib/tolls.js";
  import RouteStrip from "$lib/components/RouteStrip.svelte";
  import { googleMapsUrl, adacUrl, lodgingNavUrl } from "$lib/gmaps.js";
  import { nights, addressUrl, parkingText } from "$lib/lodging.js";
  import type { Stop } from "$lib/types.js";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import PrintDialog from "$lib/components/PrintDialog.svelte";
  import ExportMenu from "$lib/components/ExportMenu.svelte";
  import CostsPrint from "$lib/components/CostsPrint.svelte";
  import { dayChosen, printTarget, type PrintOptions } from "$lib/printOptions.js";
  import { handOver, takeOver, printWith } from "$lib/printNow.js";
  import DayBookings from "$lib/components/DayBookings.svelte";
  import { bookingsByDay } from "$lib/bookings.js";
  import { invalidateAll } from "$app/navigation";
  import NoteView from "$lib/components/NoteView.svelte";
  import { singleLink } from "$lib/notes.js";
  import { isReadonly } from "$lib/offline.svelte.js";
  import type { TripNote } from "$lib/types.js";
  import WeatherChip from "$lib/components/WeatherChip.svelte";
  import WeatherDetail from "$lib/components/WeatherDetail.svelte";
  import { hourAt, weatherAsks, weatherPlace, type DayForecast } from "$lib/weather.js";
  import { loadWeather } from "$lib/weatherClient.js";
  import { localIso } from "$lib/today.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  const stops = $derived(data.stops);
  const plan = $derived(buildPlan(data.stops, data.route, data.trip.start_date));
  const startDate = $derived(trip.start_date ? new Date(trip.start_date + "T00:00:00") : null);
  const endDate = $derived(plan.days.length ? plan.days[plan.days.length - 1].date : null);

  const tollCost = $derived(estimateTolls(data.route?.tolls));
  /** Maut je Fahrtag (nur Tage mit Maut) */
  const tollDays = $derived(
    plan.days.flatMap((d) => {
      if (d.type !== "drive") return [];
      const t = tollsForLegs(tollCost, d.legIndices);
      return t ? [{ day: d, toll: t }] : [];
    }),
  );
  const tollFor = (legs: number[]) => tollsForLegs(tollCost, legs);

  /** Alle Stopps eines Fahrtags (Start, Zwischenziele, Wegpunkte, Etappenziel) */
  const dayStops = (legs: number[]) => stops.slice(legs[0], legs[legs.length - 1] + 2);

  const hasLodging = (s: Stop) =>
    !!(s.lodging_name || s.lodging_address || s.lodging_url || s.lodging_checkin || s.lodging_checkout
      || s.lodging_price || s.lodging_booking_ref || s.lodging_phone);

  /** Unterkunftskosten: Summe der eingetragenen Preise (nur Etappenziele, die übernachtet werden) */
  const lodgingStops = $derived(stops.slice(1, -1).filter((s) => s.kind === "stage"));
  const lodgingTotal = $derived(lodgingStops.reduce((a, s) => a + (s.lodging_price || 0), 0));
  const lodgingMissing = $derived(lodgingStops.filter((s) => !s.lodging_price).length);

  /** Vorhersage je Tag (nur die nächsten 16 Tage; erst im Browser, der Server kennt das Datum des Geräts nicht) */
  let weather = $state(new Map<number, DayForecast>());
  /** Tage, deren Wetter nach Uhrzeit aufgeklappt ist */
  let weatherOpen = $state<number[]>([]);
  const toggleWeather = (n: number) =>
    (weatherOpen = weatherOpen.includes(n) ? weatherOpen.filter((x) => x !== n) : [...weatherOpen, n]);
  /** Wetter an einem Zwischenziel: zur ungefähren Ankunft, ohne Abfahrtszeit der ganze Tag */
  const poiWeather = (dayNumber: number, stopId: number) =>
    weather.get(dayNumber)?.places.find((p) => p.place.role === "poi" && p.place.stopId === stopId) ?? null;
  const asks = $derived(typeof window === "undefined" ? [] : weatherAsks(plan, localIso(new Date())));
  $effect(() => {
    const a = asks;
    if (!a.length) { weather = new Map(); return; }
    let live = true;
    loadWeather(a).then((w) => { if (live) weather = w; });
    return () => { live = false; };
  });

  const color = (i: number) => SESSION_COLORS[i % SESSION_COLORS.length];

  /** Angepinnte Notizen der Reise (Seite „Notizen“); Abhaken geht auch hier */
  let pinnedNotes = $state<TripNote[]>([]);
  $effect(() => {
    pinnedNotes = data.notes.filter((n) => n.pinned);
  });
  let noteError = $state<string | null>(null);
  const noteSaved = (n: TripNote) => {
    noteError = null;
    pinnedNotes = pinnedNotes.map((x) => (x.id === n.id ? n : x));
  };

  /** Buchungen je Tag (nach Uhrzeit); orphans = ihren Tag gibt es im Plan nicht mehr */
  const booked = $derived(bookingsByDay(data.bookings, stops));

  // ── Drucken mit Auswahl ────────────────────────────────────
  let printOpen = $state(false);
  /** Auswahl, solange mit ihr gedruckt wird; sonst (z.B. Strg+P) die ganze Seite */
  let printOpts = $state<PrintOptions | null>(null);
  const skipDay = (n: number) => !!printOpts && !dayChosen(printOpts, n);

  function doPrint(o: PrintOptions) {
    if (printTarget(o) === "costs") {
      handOver(o);
      goto(`/trip/${trip.id}/costs?print`);
      return;
    }
    // kurz warten, bis der Auswahldialog zu ist
    setTimeout(() => printWith(o, (x) => (printOpts = x)), 50);
  }

  onMount(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("print")) return;
    history.replaceState(history.state, "", url.pathname);
    const o = takeOver();
    if (o) setTimeout(() => printWith(o, (x) => (printOpts = x)), 300);
  });
</script>

<svelte:head>
  <title>{trip.name} – Tagesübersicht</title>
</svelte:head>

{#if printOpen}
  <PrintDialog page="summary" dayCount={plan.days.length} onPrint={doPrint} onClose={() => (printOpen = false)} />
{/if}

<div
  class="summary-page"
  class:p-no-pois={printOpts && !printOpts.pois}
  class:p-no-lodging={printOpts && !printOpts.lodging}
  class:p-no-contact={printOpts && !printOpts.contact}
  class:p-no-prices={printOpts && !printOpts.prices}
  class:p-no-notes={printOpts && !printOpts.notes}
>
  <div class="top-bar">
    <a href="/trip/{trip.id}" class="back-link tabbar-dup">← Zurück zur Planung</a>
    <div class="actions">
      <button class="print" onclick={() => (printOpen = true)}>🖨 Drucken</button>
      <ExportMenu tripId={trip.id} hasStartDate={!!trip.start_date} />
    </div>
  </div>

  <header class="cover">
    <h1 class="trip-title">🚗 {trip.name}</h1>
    {#if startDate}
      <p class="trip-dates">{fmtDate(startDate)}{#if endDate}{" – "}{fmtDate(endDate)}{/if}</p>
    {/if}
    {#if trip.description}
      <p class="trip-desc">{trip.description}</p>
    {/if}
    <div class="cover-stats">
      {#if data.route}
        <div class="cstat">
          <span class="cval">{fmtKm(plan.distance)}</span>
          <span class="clabel"><span class="long">Gesamt</span></span>
        </div>
        <div class="cstat">
          <span class="cval">{fmtDuration(plan.duration)}</span>
          <span class="clabel">Fahrzeit</span>
        </div>
      {/if}
      <div class="cstat">
        <span class="cval">{plan.driveDays}</span>
        <span class="clabel">Fahrtage</span>
      </div>
      <div class="cstat">
        <span class="cval">{plan.restDays}</span>
        <span class="clabel">Erkundungstage</span>
      </div>
      <div class="cstat">
        <span class="cval">{plan.days.length}</span>
        <span class="clabel">Tage gesamt</span>
      </div>
    </div>
    {#if printOpts && (printOpts.from || printOpts.to)}
      <p class="print-only print-range">Ausdruck: Tag {printOpts.from ?? 1} bis {printOpts.to ?? plan.days.length}</p>
    {/if}
    {#if tollCost}
      <p class="tolls price">
        💶 Maut ca. <strong>{fmtEuro(tollCost.total)}{tollCost.incomplete ? "+" : ""}</strong>
        · <a href="#maut"><span class="long">Aufteilung und </span>Rechenweg</a> <BetaBadge />
      </p>
    {/if}
    {#if lodgingTotal > 0}
      <p class="tolls price">
        🛏️ Unterkünfte <strong>{fmtEuro(lodgingTotal, true)}{lodgingMissing ? "+" : ""}</strong>
        {#if lodgingMissing}· bei {lodgingMissing} {lodgingMissing === 1 ? "Unterkunft" : "Unterkünften"} fehlt der Preis{/if}
        {#if tollCost}· mit Maut ca. <strong>{fmtEuro(lodgingTotal + tollCost.total)}</strong>{/if}
      </p>
    {/if}
    {#if stops.length > 1}
      <p class="gmaps-all">
        <a
          class="gmaps"
          href={googleMapsUrl(stops)}
          target="_blank"
          rel="noopener"
          title="Die ganze Reise in Google Maps öffnen">🧭 <span class="long">Gesamtstrecke in </span>Google Maps</a
        >
        <a
          class="gmaps adac-btn"
          href={adacUrl(stops)}
          target="_blank"
          rel="noopener"
          title="Die ganze Reise im ADAC-Routenplaner öffnen (mit Mautkosten)">🟡 <span class="long">Gesamtstrecke beim </span>ADAC<span class="long"> (Mautrechner)</span></a
        >
        {#if stops.length > 11}<span class="gmaps-hint">mit den wichtigsten 9 Zwischenstopps, mehr nehmen die Links nicht an</span>{/if}
      </p>
    {/if}
    {#if trip.avoid_highways || trip.avoid_tolls}
      <p class="route-opts">
        Route {[trip.avoid_highways ? "ohne Autobahn" : "", trip.avoid_tolls ? "ohne Maut" : ""].filter(Boolean).join(", ")}
      </p>
    {/if}
  </header>

  {#if pinnedNotes.length}
    <section class="pinned-notes" aria-label="Angepinnte Notizen">
      {#if noteError}<p class="alert">⚠️ {noteError}</p>{/if}
      {#each pinnedNotes as n (n.id)}
        <article class="pinned-note">
          {#if singleLink(n)}
            <!-- Link-Notiz: der Titel öffnet gleich den Link -->
            <h2><a href={singleLink(n)} target="_blank" rel="noopener" title={singleLink(n)}>📌 🔗 {n.title} <span class="go" aria-hidden="true">↗</span></a></h2>
          {:else}
            <h2><a href="/trip/{trip.id}/notes#note-{n.id}">📌 {n.title}</a></h2>
          {/if}
          <NoteView tripId={trip.id} note={n} readonly={isReadonly()} onSaved={noteSaved} onError={(t) => (noteError = t)} />
        </article>
      {/each}
    </section>
  {/if}

  {#if data.routeError}
    <p class="alert">⚠️ {data.routeError}</p>
  {/if}

  <!-- Auf Papier nur bei kurzen Reisen: bei vielen Tagen überlappen die Beschriftungen -->
  <section class="strip-card" class:print-long={plan.days.length > 7}>
    <RouteStrip {stops} route={data.route} {plan} mobileVertical />
  </section>

  {#if booked.orphans.length}
    <section class="orphans">
      <h2>🎫 Buchungen ohne Tag im Plan</h2>
      <p>Diese Tage gibt es nach einer Änderung (z.B. weniger Erkundungstage) nicht mehr. In der Planung beim Ort einen anderen Tag wählen.</p>
      <DayBookings tripId={trip.id} bookings={booked.orphans} {stops} startDate={trip.start_date} tickets={data.tickets} onChanged={invalidateAll} />
    </section>
  {/if}

  <div class="days">
    {#each plan.days as day}
      {#if day.type === "drive"}
        {@const isFinal = day.to === stops[stops.length - 1]}
        {@const startNotes = day.from === stops[0] ? day.from.notes : ""}
        <article class="day" class:print-skip={skipDay(day.dayNumber)} style="--c:{color(day.colorIndex)}">
          <div class="day-head">
            {#if day.date}<span class="day-date">{fmtDayDate(day.date)}</span>{#if isToday(day.date)}<span class="today-tag">Heute</span>{/if}{/if}
            <span class="day-no">Tag {day.dayNumber}</span>
            <span class="day-route">{day.from.name} → {isFinal ? "🏁" : "🏨"} {day.to.name}</span>
            {#if !isFinal}
              {@const n = nights(day.to)}
              <span class="nights" title="Übernachtungen in {day.to.name}">🌙 {n} {n === 1 ? "Nacht" : "Nächte"}</span>
            {/if}
            {#if weather.get(day.dayNumber)?.main}<WeatherChip weather={weather.get(day.dayNumber)!.main} place={weatherPlace(day).name} open={weatherOpen.includes(day.dayNumber)} onclick={() => toggleWeather(day.dayNumber)} />{/if}
            {#if data.route}
              <span class="day-stats">
                {fmtKm(day.distance)} · 🚗 {fmtDuration(day.duration)}
                {#if day.visitMinutes > 0}<span class="visit">+ {fmtDuration(day.visitMinutes * 60)} Besichtigung</span>{/if}
                {#if day.breakMinutes > 0 && !day.departTime}<span class="visit">+ {fmtDuration(day.breakMinutes * 60)} Pause</span>{/if}
                {#if tollFor(day.legIndices)}
                  {@const t = tollFor(day.legIndices)!}
                  <a class="day-toll" href="#maut">💶 ca. {fmtEuro(t.total)}{t.incomplete ? "+" : ""}</a>
                {/if}
              </span>
            {/if}
            {#if day.departTime}
              <span class="day-clock">🕗 {fmtDayTimes(day)}</span>
            {/if}
            <a
              class="gmaps"
              href={googleMapsUrl(dayStops(day.legIndices))}
              target="_blank"
              rel="noopener"
              title="Diesen Tag in Google Maps öffnen (mit allen Zwischenzielen)">🧭 Google Maps</a
            >
            <a
              class="gmaps adac-btn"
              href={adacUrl(dayStops(day.legIndices))}
              target="_blank"
              rel="noopener"
              title="Diesen Tag im ADAC-Routenplaner öffnen (mit Mautkosten)">🟡 ADAC</a
            >
          </div>
          {#if weatherOpen.includes(day.dayNumber) && weather.get(day.dayNumber)}<WeatherDetail forecast={weather.get(day.dayNumber)!} />{/if}

          {#if startNotes || day.pois.length || day.to.notes || hasLodging(day.to)}
            <ul class="day-items">
              {#if startNotes}
                <li class="notes-li">
                  <span class="item-name">🚩 {day.from.name}</span>
                  <span class="item-notes">{startNotes}</span>
                </li>
              {/if}
              {#each day.pois as p}
                <li class="poi">
                  <span class="item-name">📍 {p.stop.name}</span>
                  {#if poiWeather(day.dayNumber, p.stop.id)}
                    {@const w = poiWeather(day.dayNumber, p.stop.id)!}
                    {@const h = hourAt(w.hours, w.place.at)}
                    <WeatherChip hour={h} weather={h ? null : w.day} place={p.stop.name} />
                  {/if}
                  <span class="item-meta">
                    {fmtDuration(p.fromDayStartDuration)} ab {day.from.name}{#if p.stop.visit_minutes}{" · "}{fmtDuration(p.stop.visit_minutes * 60)} Aufenthalt{/if}
                  </span>
                  {#if p.stop.notes}<span class="item-notes">{p.stop.notes}</span>{/if}
                </li>
              {/each}
              {#if hasLodging(day.to)}
                <li class="lodging">
                  <span class="item-name">🛏️ {day.to.lodging_name || "Unterkunft"}</span>
                  {#if lodgingNavUrl(day.to)}
                    <a
                      class="nav-btn"
                      href={lodgingNavUrl(day.to)}
                      target="_blank"
                      rel="noopener"
                      title="Google Maps: Route vom aktuellen Standort zur Unterkunft">🚘 Navigieren</a
                    >
                  {/if}
                  {#if day.to.lodging_address}
                    <a
                      class="item-meta lodging-addr"
                      href={addressUrl(day.to.lodging_address)}
                      target="_blank"
                      rel="noopener"
                      title="Adresse in Google Maps öffnen">{day.to.lodging_address}</a
                    >
                  {/if}
                  <span class="item-meta lodging-info">
                    {#if day.to.lodging_checkin}<span>Check-in ab {day.to.lodging_checkin}</span>{/if}
                    {#if day.to.lodging_checkout}<span>Check-out bis {day.to.lodging_checkout}</span>{/if}
                    {#if day.to.lodging_price}
                      {@const n = nights(day.to)}
                      <span class="price">💶 {fmtEuro(day.to.lodging_price, true)}{#if n > 1}{" "}({fmtEuro(day.to.lodging_price / n, true)}/Nacht){/if}</span>
                    {/if}
                    {#if day.to.lodging_booking_ref}<span class="contact">Buchung {day.to.lodging_booking_ref}</span>{/if}
                    {#if day.to.lodging_phone}<a class="contact" href="tel:{day.to.lodging_phone.replace(/[^\d+]/g, '')}">📞 {day.to.lodging_phone}</a>{/if}
                    {#if day.to.lodging_url}<a class="no-print" href={day.to.lodging_url} target="_blank" rel="noopener">Buchung öffnen ↗</a>{/if}
                  </span>
                  {#if parkingText(day.to)}<span class="item-meta" style="white-space: pre-line">🅿️ {parkingText(day.to)}</span>{/if}
                </li>
              {/if}
              {#if day.to.notes}
                <li class="notes-li">
                  <span class="item-name">{isFinal ? "🏁" : "🏨"} {day.to.name}</span>
                  <span class="item-notes">{day.to.notes}</span>
                </li>
              {/if}
            </ul>
          {/if}
          <DayBookings
            tripId={trip.id}
            bookings={booked.byDay.get(day.dayNumber) ?? []}
            {stops}
            startDate={trip.start_date}
            tickets={data.tickets}
            hideContact={!!printOpts && !printOpts.contact}
            hidePrices={!!printOpts && !printOpts.prices}
            hideNotes={!!printOpts && !printOpts.notes}
            onChanged={invalidateAll}
          />
        </article>
      {:else}
        <article class="day rest" class:print-skip={skipDay(day.dayNumber)}>
          <div class="day-head">
            {#if day.date}<span class="day-date">{fmtDayDate(day.date)}</span>{#if isToday(day.date)}<span class="today-tag">Heute</span>{/if}{/if}
            <span class="day-no">Tag {day.dayNumber}</span>
            <span class="day-route">🏛️ Erkundungstag in {day.at.name}{#if day.restCount > 1}{" "}({day.restIndex}/{day.restCount}){/if}</span>
            {#if weather.get(day.dayNumber)?.main}<WeatherChip weather={weather.get(day.dayNumber)!.main} place={day.at.name} open={weatherOpen.includes(day.dayNumber)} onclick={() => toggleWeather(day.dayNumber)} />{/if}
          </div>
          {#if weatherOpen.includes(day.dayNumber) && weather.get(day.dayNumber)}<WeatherDetail forecast={weather.get(day.dayNumber)!} />{/if}
          {#if day.at.rest_notes && day.restIndex === 1}
            <ul class="day-items">
              <li class="notes-li"><span class="item-notes">{day.at.rest_notes}</span></li>
            </ul>
          {/if}
          <DayBookings
            tripId={trip.id}
            bookings={booked.byDay.get(day.dayNumber) ?? []}
            {stops}
            startDate={trip.start_date}
            tickets={data.tickets}
            hideContact={!!printOpts && !printOpts.contact}
            hidePrices={!!printOpts && !printOpts.prices}
            hideNotes={!!printOpts && !printOpts.notes}
            onChanged={invalidateAll}
          />
        </article>
      {/if}
    {/each}
  </div>
  {#if weather.size}
    <p class="weather-credit">Wettervorhersage: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0), am Etappenziel bzw. Ort des Erkundungstags, bei Zwischenzielen zur ungefähren Ankunft (mit eingetragener Abfahrt). Tippen auf das Wetter eines Tags zeigt es nach Uhrzeit. Bis 16 Tage im Voraus.</p>
  {/if}

  {#if tollCost}
    <section class="toll-card price" id="maut">
      <h2>💶 Maut nach Etappen <BetaBadge /></h2>
      <p class="adac">
        <a href={adacUrl(stops)} target="_blank" rel="noopener">Genauen Preis beim ADAC-Routenplaner prüfen ↗</a>
        <span>öffnet die ganze Reise, je Tag über den ADAC-Link in der Tabelle</span>
      </p>
      <table>
        <thead>
          <tr><th>Etappe</th><th class="land">Land</th><th>Posten</th><th class="calc">Rechnung</th><th class="num">Betrag</th></tr>
        </thead>
        <tbody>
          {#each tollDays as { day, toll }}
            {#each toll.items as item, k}
              <tr class:first={k === 0}>
                {#if k === 0}
                  <td rowspan={toll.items.length} class="stage">
                    <strong>Tag {day.dayNumber}</strong><br />{day.from.name} → {day.to.name}
                    <br /><a class="adac-day" href={adacUrl(dayStops(day.legIndices))} target="_blank" rel="noopener" title="Diesen Tag im ADAC-Routenplaner öffnen">ADAC ↗</a>
                  </td>
                {/if}
                <td class="land">{COUNTRY_NAME[item.country] ?? item.country}</td>
                <td>
                  <span class="land-inline">{COUNTRY_NAME[item.country] ?? item.country}:</span>
                  {item.label}
                </td>
                <td class="calc">{item.calc}</td>
                <td class="num">{item.euro === null ? "?" : fmtEuro(item.euro, true)}</td>
              </tr>
            {/each}
            <tr class="subtotal">
              <td colspan="4">Summe Tag {day.dayNumber}</td>
              <td class="num">{fmtEuro(toll.total, true)}{toll.incomplete ? "+" : ""}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="4">Gesamt (geschätzt)</td>
            <td class="num">{fmtEuro(tollCost.total, true)}{tollCost.incomplete ? "+" : ""}</td>
          </tr>
        </tfoot>
      </table>

      <h3>So wird gerechnet</h3>
      <p class="toll-intro">
        Welche Teile der Strecke mautpflichtig sind und in welchem Land sie liegen, kommt von
        OpenRouteService (Kartendaten von OpenStreetMap). Echte Tarife kennt der Dienst nicht, deshalb
        rechnet die App mit Durchschnittswerten (Stand 2026):
      </p>
      <ul class="toll-rules">
        {#each TOLL_RULES as r}
          <li><strong>{r.country}:</strong> {r.rule}</li>
        {/each}
      </ul>
      <p class="toll-intro">
        Das ist eine grobe Schätzung. Für den genauen Preis die Mautrechner der Betreiber nutzen. Quellen:
        {#each TOLL_SOURCES as src, i}<a href={src.url} target="_blank" rel="noopener">{src.label}</a>{i < TOLL_SOURCES.length - 1 ? " · " : ""}{/each}
      </p>
    </section>
  {/if}

  {#if printOpts && (printOpts.balance || printOpts.expenses)}
    <CostsPrint people={data.people} expenses={data.expenses} me={data.me} balance={printOpts.balance} list={printOpts.expenses} />
  {/if}

  <footer class="summary-footer">Tagesübersicht · {trip.name}</footer>
</div>

<style>
  .orphans {
    background: var(--warn-soft);
    border: 1px solid var(--warn-border);
    border-radius: var(--radius);
    padding: 0.6rem 0.8rem;
    margin-bottom: 1rem;
  }
  .orphans h2 {
    margin: 0;
    font-size: 1rem;
    color: var(--warn);
  }
  .orphans p {
    margin: 0.2rem 0 0;
    font-size: 0.85rem;
  }
  :global(*, *::before, *::after) {
    box-sizing: border-box;
  }
  :global(body) {
    margin: 0;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: var(--bg);
    color: var(--text);
  }

  .summary-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 1.25rem 1.25rem 3rem;
  }

  .top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1.25rem;
  }
  .back-link {
    color: var(--link);
    text-decoration: none;
    font-size: 0.9rem;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
  }
  .print {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    border-radius: var(--radius);
    padding: 0.35rem 0.75rem;
    cursor: pointer;
  }

  .cover {
    text-align: center;
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    margin-bottom: 1rem;
  }
  .trip-title {
    font-size: 1.7rem;
    font-weight: 800;
    margin: 0 0 0.3rem;
    color: var(--text);
  }
  .trip-desc {
    color: var(--muted);
    margin: 0 0 1.25rem;
  }
  .trip-dates {
    margin: 0 0 0.75rem;
    font-weight: 700;
    color: var(--heading);
  }
  .cover-stats {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 1.5rem;
  }
  .cstat {
    display: flex;
    flex-direction: column;
  }
  .cval {
    font-size: 1.5rem;
    font-weight: 800;
    color: var(--heading);
  }
  .clabel {
    font-size: 0.75rem;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .route-opts {
    margin: 1rem 0 0;
    font-size: 0.85rem;
    color: var(--warn);
  }
  .tolls {
    margin: 0.75rem 0 0;
    font-size: 0.9rem;
    color: var(--text-2);
  }
  .tolls + .tolls {
    margin-top: 0.2rem;
  }
  .tolls strong {
    color: var(--warn);
  }
  .tolls a,
  .day-toll {
    color: var(--warn);
  }
  .day-toll {
    margin-left: 0.4rem;
    text-decoration: none;
  }

  .toll-card {
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    margin-top: 1rem;
    break-inside: avoid;
  }
  .toll-card h2 {
    margin: 0 0 0.75rem;
    font-size: 1.1rem;
  }
  .adac {
    margin: -0.4rem 0 0.75rem;
    font-size: 0.85rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.5rem;
  }
  .adac a {
    font-weight: 600;
    color: var(--link);
  }
  .adac span {
    color: var(--muted);
  }
  .adac-day {
    font-size: 0.8rem;
    color: var(--link);
  }
  .toll-card h3 {
    margin: 1.25rem 0 0.4rem;
    font-size: 0.95rem;
  }
  .toll-card table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }
  .toll-card th {
    text-align: left;
    color: var(--muted);
    font-weight: 600;
    border-bottom: 2px solid var(--border);
    padding: 0.3rem 0.5rem;
  }
  .toll-card td {
    padding: 0.3rem 0.5rem;
    vertical-align: top;
  }
  .toll-card tr.first td {
    border-top: 1px solid var(--border);
  }
  .toll-card .stage {
    color: var(--heading);
  }
  .toll-card .calc {
    color: var(--muted);
  }
  .toll-card .num {
    text-align: right;
    white-space: nowrap;
  }
  .toll-card .subtotal td {
    font-weight: 600;
    color: var(--text-2);
    padding-bottom: 0.6rem;
  }
  .toll-card .subtotal td:first-child {
    text-align: right;
  }
  .toll-card tfoot td {
    border-top: 2px solid var(--border);
    font-weight: 800;
    color: var(--warn);
    padding-top: 0.5rem;
  }
  .toll-card tfoot td:first-child {
    text-align: right;
  }
  .toll-intro {
    font-size: 0.85rem;
    color: var(--text-2);
    margin: 0.4rem 0;
  }
  .toll-rules {
    font-size: 0.85rem;
    color: var(--text-2);
    margin: 0.25rem 0 0.5rem;
    padding-left: 1.2rem;
  }
  .land-inline {
    display: none;
  }
  @media (max-width: 600px) {
    .toll-card {
      padding: 0.75rem;
    }
    .toll-card .calc,
    .toll-card .land {
      display: none;
    }
    .land-inline {
      display: inline;
    }
  }
  .alert {
    background: var(--danger-soft);
    color: var(--danger);
    border-radius: var(--radius);
    padding: 0.5rem 0.8rem;
  }

  .strip-card {
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 0.75rem 1rem;
    margin-bottom: 1rem;
  }

  .pinned-notes {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }
  .pinned-note {
    background: var(--surface);
    border-radius: var(--radius-lg);
    border-left: 4px solid var(--accent);
    padding: 0.6rem 1rem 0.7rem;
    break-inside: avoid;
  }
  .pinned-note h2 {
    margin: 0 0 0.3rem;
    font-size: 1rem;
  }
  .pinned-note .go {
    color: var(--link);
  }
  .pinned-note h2 a {
    color: var(--heading);
    text-decoration: none;
  }

  .days {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .day {
    background: var(--surface);
    border-left: 5px solid var(--c);
    border-radius: var(--radius);
    padding: 0.5rem 0.85rem;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
    break-inside: avoid;
  }
  .day.rest {
    border-left: 5px solid var(--warn-border);
    background: var(--warn-soft);
  }
  .day-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.75rem;
  }
  .day-date {
    font-size: 1.1rem;
    font-weight: 800;
    color: var(--heading);
    min-width: 8.5rem;
  }
  .day-no {
    font-size: 0.85rem;
    color: var(--muted);
    min-width: 3rem;
  }
  .today-tag {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--link);
    background: var(--accent-soft);
    border-radius: 999px;
    padding: 0.05rem 0.5rem;
  }
  .day-route {
    font-weight: 600;
    color: var(--heading);
  }
  .weather-credit {
    margin: 0.4rem 0 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .nights {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--link);
    background: var(--accent-soft);
    border-radius: 999px;
    padding: 0.05rem 0.5rem;
    white-space: nowrap;
  }
  .day-stats {
    margin-left: auto;
    font-size: 0.85rem;
    color: var(--text-2);
    white-space: nowrap;
  }
  .day-clock {
    font-size: 0.85rem;
    color: var(--text-2);
  }
  .gmaps {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--link);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 999px;
    padding: 0.05rem 0.55rem;
    text-decoration: none;
    white-space: nowrap;
  }
  .gmaps:hover {
    background: var(--accent-soft);
  }
  .adac-btn {
    color: var(--warn);
    background: var(--warn-soft);
    border-color: var(--warn-border);
  }
  .adac-btn:hover {
    background: var(--warn-soft);
  }
  .gmaps-all {
    margin: 0.6rem 0 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.2rem 0.6rem;
  }
  .gmaps-all .gmaps {
    font-size: 0.9rem;
    padding: 0.2rem 0.8rem;
  }
  .gmaps-hint {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .visit {
    margin-left: 0.4rem;
    color: var(--pink);
  }
  .day-items {
    list-style: none;
    margin: 0.3rem 0 0;
    padding: 0 0 0 calc(3.6rem + 0.75rem);
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    font-size: 0.85rem;
  }
  .day-items li {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.5rem;
  }
  .item-name {
    font-weight: 600;
  }
  .item-meta {
    color: var(--muted);
  }
  /* Unterkunft: Name und Navigieren in einer Zeile, Adresse darunter in eigener Zeile */
  .day-items li.lodging {
    align-items: center;
    row-gap: 0.2rem;
  }
  .lodging-addr {
    flex-basis: 100%;
    text-decoration: none;
  }
  .lodging-addr:hover {
    text-decoration: underline;
  }
  /* Navigation zur Unterkunft: grün, damit sie sich von den blauen Tages-Links abhebt */
  .nav-btn {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--success-bg);
    border-radius: 999px;
    padding: 0.05rem 0.6rem;
    text-decoration: none;
    white-space: nowrap;
  }
  .nav-btn:hover {
    background: var(--success-bg);
  }
  .lodging-info {
    flex-basis: 100%;
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.9rem;
  }
  .lodging-info:empty {
    display: none;
  }
  .lodging-info a {
    color: var(--link);
  }
  .item-notes {
    color: var(--text-2);
    white-space: pre-wrap;
    flex-basis: 100%;
  }
  .item-name + .item-notes {
    flex-basis: auto;
    flex: 1;
  }
  /* Touch: Links und Knöpfe groß genug zum Tippen */
  @media (pointer: coarse) {
    .back-link,
    .print {
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
    .nav-btn {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0 1rem;
      font-size: 0.95rem;
    }
    .gmaps {
      display: inline-flex;
      align-items: center;
      min-height: 36px;
      padding: 0.2rem 0.8rem;
      font-size: 0.9rem;
    }
  }

  @media (max-width: 600px) {
    .summary-page {
      padding: 0.75rem 0.6rem 2rem;
    }
    /* Kopf kompakt: Zahlen als Zeile, kurze Beschriftungen, Links nebeneinander */
    .top-bar {
      margin-bottom: 0.6rem;
    }
    .cover {
      padding: 0.8rem 0.7rem;
      margin-bottom: 0.75rem;
    }
    .trip-title {
      font-size: 1.3rem;
      margin: 0;
    }
    .trip-dates {
      margin: 0.1rem 0 0.5rem;
      font-size: 0.9rem;
    }
    .trip-desc {
      margin: 0.2rem 0 0.5rem;
      font-size: 0.9rem;
    }
    .cover-stats {
      gap: 0.15rem 0.9rem;
    }
    .cstat {
      flex-direction: row;
      align-items: baseline;
      gap: 0.25rem;
    }
    .cval {
      font-size: 1.05rem;
    }
    .clabel {
      font-size: 0.8rem;
      text-transform: none;
      letter-spacing: 0;
    }
    .cover .long {
      display: none;
    }
    .tolls {
      margin: 0.45rem 0 0;
      font-size: 0.85rem;
    }
    .gmaps-all {
      margin-top: 0.5rem;
      gap: 0.4rem;
    }
    .gmaps-all .gmaps {
      font-size: 0.85rem;
      padding: 0.2rem 0.7rem;
    }
    .day-stats {
      margin-left: 0;
      white-space: normal;
    }
    .day-items {
      padding-left: 0;
    }
  }

  .summary-footer {
    text-align: center;
    color: var(--faint);
    font-size: 0.8rem;
    margin-top: 2rem;
  }

  @media print {
    .summary-page {
      max-width: none;
      padding: 0;
    }
    .top-bar,
    .gmaps,
    .gmaps-all,
    .nav-btn,
    .adac,
    .adac-day,
    .strip-card.print-long {
      display: none;
    }
    /* Kopf kompakt: Name, Zeitraum und Summen in wenigen Zeilen */
    .cover {
      padding: 0 0 0.5rem;
      margin-bottom: 0.6rem;
      border: none;
      border-bottom: 2px solid #000;
      border-radius: 0;
    }
    .trip-title {
      font-size: 18pt;
      margin: 0;
    }
    .cover-stats {
      gap: 0.3rem 1.4rem;
      margin: 0.35rem 0 0.1rem;
    }
    .cval {
      font-size: 12pt;
      color: #000;
    }
    .cover p {
      margin: 0.15rem 0;
    }
    .day,
    .strip-card,
    .toll-card {
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 0.35rem 0.6rem;
    }
    .day {
      border-left: 3px solid #000;
    }
    .day.rest {
      border-left: 3px dashed #000;
    }
    .days {
      gap: 0.3rem;
    }
    .nights {
      background: none;
      border: 1px solid var(--border-strong);
      color: #000;
    }
    .day-route,
    .day-date {
      color: #000;
    }
    .toll-card {
      break-before: auto;
    }
    /* Auswahl beim Drucken */
    .print-skip,
    .p-no-pois .poi,
    .p-no-lodging .lodging,
    .p-no-contact .contact,
    .p-no-prices .price,
    .p-no-prices .day-toll,
    .p-no-notes .notes-li,
    .p-no-notes .item-notes {
      display: none !important;
    }
  }
</style>
