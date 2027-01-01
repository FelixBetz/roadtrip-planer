<script lang="ts">
  import { flushSync, onMount, tick } from "svelte";
  import EditSheet from "$lib/components/EditSheet.svelte";
  import { highlight } from "$lib/reveal.js";
  import { deserialize } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import type { PageData } from "./$types.js";
  import {
    balances, settle, shareCents, sharePercents, validateExpense, parseEuro, parsePercent, evenPercents,
    fmtCents, fmtPercent, centsToInput, percentToInput, FULL_PERCENT,
    splitLabel as splitCostLabel, sortExpenses, isExpenseSort, EXPENSE_SORTS,
    type Expense, type SplitMode, type ExpenseSort,
  } from "$lib/costs.js";
  import { fmtDate, buildPlan } from "$lib/plan.js";
  import PrintDialog from "$lib/components/PrintDialog.svelte";
  import CostsPrint from "$lib/components/CostsPrint.svelte";
  import { printTarget, type PrintOptions } from "$lib/printOptions.js";
  import { handOver, takeOver as takePrint, printWith } from "$lib/printNow.js";
  import { goto } from "$app/navigation";
  import { isReadonly } from "$lib/offline.svelte.js";
  import { offerUndo } from "$lib/undoToast.svelte.js";
  import { autogrow } from "$lib/autogrow.js";
  import { restorePayload } from "$lib/undo.js";
  import { lastSplit, QUICK_TITLES } from "$lib/quickExpense.js";
  import { lodgingSuggestions, plannedPriceDiffers, type LodgingSuggestion } from "$lib/lodgingCosts.js";
  import { bookingSuggestions, type BookingSuggestion } from "$lib/bookings.js";
  import {
    readOutbox, writeOutbox, putPending, removePending, pendingFor, outcomeOf,
    type Outcome, type PendingExpense,
  } from "$lib/outbox.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  const people = $derived(data.people);
  const expenses = $derived(data.expenses);
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? "?";

  const bal = $derived(balances(people, expenses));
  const transfers = $derived(settle(bal));
  // Sortierung der Ausgabenliste, je Gerät gemerkt
  const SORT_KEY = "roadtrip.costs.sort";
  let sortBy = $state<ExpenseSort>("date");
  let sortDesc = $state(true);
  const sortedExpenses = $derived(sortExpenses(expenses, sortBy, sortDesc, nameOf));
  function saveSort() {
    try { localStorage.setItem(SORT_KEY, JSON.stringify({ by: sortBy, desc: sortDesc })); } catch { /* egal */ }
  }
  function setSort(by: ExpenseSort) {
    // Name von A–Z ist der natürliche Start, sonst neueste/größte zuerst
    if (by !== sortBy) sortDesc = by !== "paid_by";
    sortBy = by;
    saveSort();
  }
  const sortDirLabel = $derived(
    sortBy === "paid_by" ? (sortDesc ? "Z–A" : "A–Z")
      : sortBy === "amount" ? (sortDesc ? "größte zuerst" : "kleinste zuerst")
      : sortDesc ? "neueste zuerst" : "älteste zuerst",
  );

  const totalSpent = $derived(expenses.filter((e) => e.kind === "expense").reduce((a, e) => a + e.amount_cents, 0));

  let error = $state<string | null>(null);
  let busy = $state(false);

  /** Form-Action aufrufen; danach alles neu laden */
  async function act(name: string, fields: Record<string, string | number | boolean>): Promise<boolean> {
    busy = true;
    error = null;
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (v === false) continue;
      fd.set(k, v === true ? "on" : String(v));
    }
    try {
      const res = await fetch(`?/${name}`, { method: "POST", body: fd, headers: { "x-sveltekit-action": "true" } });
      const result = deserialize(await res.text());
      if (result.type === "failure") {
        error = (result.data?.error as string) ?? "Speichern fehlgeschlagen.";
        return false;
      }
      if (result.type === "error") {
        error = result.error?.message ?? "Speichern fehlgeschlagen.";
        return false;
      }
      await invalidateAll();
      return true;
    } catch (e) {
      error = `Speichern fehlgeschlagen: ${(e as Error).message}`;
      return false;
    } finally {
      busy = false;
    }
  }

  // ── Warteschlange: neue Ausgaben ohne Netz ─────────────
  // Jede neue Ausgabe kommt zuerst hierher (localStorage) und wird von hier gesendet; so geht
  // nichts verloren, wenn das Netz fehlt oder hängt. Die cid sorgt dafür, dass der Server sie nur
  // einmal anlegt, auch wenn sie doppelt ankommt.

  let outbox = $state<PendingExpense[]>([]);
  const pending = $derived(pendingFor(outbox, data.me, trip.id));
  const pendingTotal = $derived(pending.reduce((a, p) => a + p.preview.amount_cents, 0));

  const loadOutbox = () => (outbox = readOutbox(localStorage));
  function updateOutbox(change: (list: PendingExpense[]) => PendingExpense[]) {
    const list = change(readOutbox(localStorage)); // frisch lesen: ein anderer Tab kann gesendet haben
    writeOutbox(localStorage, list);
    outbox = list;
  }

  /** Neue Ausgabe an die Form-Action senden, ohne neu zu laden */
  async function sendFields(fields: Record<string, string>): Promise<Outcome> {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    try {
      const res = await fetch(`/trip/${trip.id}/costs?/saveExpense`, { method: "POST", body: fd, headers: { "x-sveltekit-action": "true" } });
      if (res.redirected && new URL(res.url).pathname.startsWith("/login")) return "login";
      return outcomeOf(res.status, deserialize(await res.text()) as Parameters<typeof outcomeOf>[1]);
    } catch {
      return "retry"; // kein Netz oder keine lesbare Antwort: später nochmal
    }
  }

  let syncing = false;
  async function syncOutbox() {
    if (syncing || !navigator.onLine) return;
    syncing = true;
    let saved = false;
    try {
      for (const p of pendingFor(readOutbox(localStorage), data.me, trip.id)) {
        if (p.error) continue; // abgelehnt: wartet, bis du sie änderst oder verwirfst
        const out = await sendFields(p.fields);
        if (out === "saved") {
          updateOutbox((l) => removePending(l, p.cid));
          saved = true;
        } else if (out === "retry") {
          break;
        } else if (out === "login") {
          error = "Anmeldung abgelaufen. Bitte neu anmelden, danach werden die wartenden Ausgaben gesendet.";
          break;
        } else {
          updateOutbox((l) => putPending(l, { ...p, error: out.rejected }));
        }
      }
    } finally {
      syncing = false;
      if (saved) await invalidateAll();
    }
  }

  // ── Vorschläge: Unterkünfte aus der Planung ───────────
  const HIDDEN_KEY = "roadtrip.hiddenLodging.v1";
  let hiddenStops = $state(new Set<number>());
  let showHidden = $state(false);
  const suggestions = $derived(lodgingSuggestions(data.stops, expenses, pending.map((p) => p.cid), hiddenStops));

  function setHidden(next: Set<number>) {
    hiddenStops = next;
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch { /* egal */ }
  }
  const hideSuggestion = (s: LodgingSuggestion) => setHidden(new Set([...hiddenStops, s.stopId]));
  const unhideSuggestion = (s: LodgingSuggestion) => setHidden(new Set([...hiddenStops].filter((id) => id !== s.stopId)));

  // Gebuchte Buchungen mit Preis, wie Unterkünfte (feste client_id je Buchung)
  const HIDDEN_BOOKINGS_KEY = "roadtrip.hiddenBookings.v1";
  let hiddenBookings = $state(new Set<number>());
  const bookingSugg = $derived(bookingSuggestions(data.bookings, data.stops, expenses, pending.map((p) => p.cid), hiddenBookings));
  function setHiddenBookings(next: Set<number>) {
    hiddenBookings = next;
    try { localStorage.setItem(HIDDEN_BOOKINGS_KEY, JSON.stringify([...next])); } catch { /* egal */ }
  }
  const hideBooking = (s: BookingSuggestion) => setHiddenBookings(new Set([...hiddenBookings, s.bookingId]));
  const unhideBooking = (s: BookingSuggestion) => setHiddenBookings(new Set([...hiddenBookings].filter((id) => id !== s.bookingId)));
  const hiddenCount = $derived(suggestions.hidden.length + bookingSugg.hidden.length);

  /** Formular ausgefüllt öffnen; gespeichert wird erst nach dem Prüfen von Zahler und Aufteilung */
  function takeOver(s: { cid: string; title: string; amountCents: number }) {
    draft = { ...emptyDraft(), cid: s.cid, title: s.title, amount: centsToInput(s.amountCents) };
    error = null;
    openForm(false);
  }

  function discardPending(p: PendingExpense) {
    updateOutbox((l) => removePending(l, p.cid));
    if (draft.cid === p.cid) cancelEdit();
    offerUndo(`„${p.preview.title}“ verworfen`, () => updateOutbox((l) => putPending(l, p)));
  }

  // ── Drucken mit Auswahl ────────────────────────────────────
  let printOpen = $state(false);
  let printOpts = $state<PrintOptions | null>(null);
  const dayCount = $derived(buildPlan(data.stops, null, trip.start_date).days.length);

  function doPrint(o: PrintOptions) {
    if (printTarget(o) === "summary") {
      handOver(o);
      goto(`/trip/${trip.id}/summary?print`);
      return;
    }
    setTimeout(() => printWith(o, (x) => (printOpts = x)), 50);
  }

  onMount(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("print")) return;
    history.replaceState(history.state, "", url.pathname);
    const o = takePrint();
    if (o) setTimeout(() => printWith(o, (x) => (printOpts = x)), 300);
  });

  onMount(() => {
    loadOutbox();
    try {
      const saved = JSON.parse(localStorage.getItem(SORT_KEY) ?? "null");
      if (saved && isExpenseSort(saved.by)) { sortBy = saved.by; sortDesc = !!saved.desc; }
    } catch { /* egal */ }
    try { hiddenStops = new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]")); } catch { /* egal */ }
    try { hiddenBookings = new Set(JSON.parse(localStorage.getItem(HIDDEN_BOOKINGS_KEY) ?? "[]")); } catch { /* egal */ }
    syncOutbox();
    // Von „Heute“: gleich das Formular für eine neue Ausgabe öffnen
    if (new URL(location.href).searchParams.has("neu")) newExpense(false);
    const onVisible = () => { if (document.visibilityState === "visible") syncOutbox(); };
    const onStorage = (e: StorageEvent) => { if (e.key === null || e.key.startsWith("roadtrip.outbox")) loadOutbox(); };
    window.addEventListener("online", syncOutbox);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    // Live: Änderungen der anderen alle 15 s holen, solange die Seite sichtbar ist
    const t = setInterval(() => {
      if (document.visibilityState !== "visible" || busy) return;
      invalidateAll();
      syncOutbox();
    }, 15000);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", syncOutbox);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  });

  /** aktuelle Mitglieder der Reise (ehemalige nur, solange sie noch in Ausgaben stehen) */
  const members = $derived(people.filter((p) => !p.former));

  // ── Ausgabe erfassen / bearbeiten ─────────────────────
  type Draft = {
    id: number | null;
    /** ID einer neuen Ausgabe, auf dem Gerät erzeugt (auch für wartende); null beim Bearbeiten gespeicherter */
    cid: string | null;
    title: string;
    amount: string;
    date: string;
    paid_by: number;
    split_mode: SplitMode;
    in: Record<number, boolean>;
    pct: Record<number, string>;
    fixed: Record<number, string>;
  };

  /** heutiges Datum in Ortszeit als "JJJJ-MM-TT" */
  function today(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  /** Neue Ausgabe; wer ausgelegt hat und die Aufteilung wie beim letzten Mal (sichtbar und änderbar) */
  function emptyDraft(): Draft {
    const last = lastSplit(expenses, members.map((p) => p.id));
    const fallbackPayer = members.some((p) => p.id === data.me) ? data.me : (members[0]?.id ?? 0);
    return {
      id: null, cid: crypto.randomUUID(), title: "", amount: "", date: today(),
      split_mode: last?.split_mode ?? "equal",
      paid_by: last?.paid_by ?? fallbackPayer,
      in: Object.fromEntries(people.map((p) => [p.id, last ? last.in.includes(p.id) : !p.former])),
      pct: last?.pct ? Object.fromEntries([...last.pct].map(([id, v]) => [id, percentToInput(v)])) : {},
      fixed: {},
    };
  }
  /** Hinweis im Formular, dass Ausgelegt von und Aufteilung von der letzten Ausgabe stammen */
  const likeLast = $derived(!!lastSplit(expenses, members.map((p) => p.id)));

  let draft = $state<Draft>(emptyDraft());
  /** Formular „Ausgabe erfassen“ aufgeklappt */
  let formOpen = $state(false);

  // Neue Personen im Entwurf mit aufnehmen (bei neuen Ausgaben angehakt)
  $effect(() => {
    for (const p of people) {
      if (!(p.id in draft.in)) draft.in[p.id] = draft.id === null && !p.former;
    }
    if (!people.some((p) => p.id === draft.paid_by) && members.length) draft.paid_by = members[0].id;
  });

  function editExpense(e: Expense) {
    const sh = new Map(e.shares.map((s) => [s.person_id, s.value]));
    // Ältere Ausgaben „nach Anteilen“ erscheinen als Prozent; gespeichert wird erst beim Speichern
    const pct = sharePercents(e);
    const asPercent = e.split_mode === "shares" || e.split_mode === "percent";
    draft = {
      id: e.id, cid: null, title: e.title, amount: centsToInput(e.amount_cents), date: e.date, paid_by: e.paid_by,
      split_mode: asPercent ? "percent" : e.split_mode,
      in: Object.fromEntries(people.map((p) => [p.id, sh.has(p.id)])),
      pct: Object.fromEntries(people.map((p) => [p.id, asPercent && pct.has(p.id) ? percentToInput(pct.get(p.id)!) : ""])),
      fixed: Object.fromEntries(people.map((p) => [p.id, e.split_mode === "amounts" && sh.has(p.id) ? centsToInput(sh.get(p.id)!) : ""])),
    };
    error = null;
    openForm(false);
  }

  /** Stand des Entwurfs beim Öffnen: geändert = beim Schließen nachfragen */
  let draftStart = "";
  const dirty = $derived(formOpen && JSON.stringify(draft) !== draftStart);
  /** Titel des Popups: was gerade bearbeitet wird (Name wie gespeichert, nicht wie gerade getippt) */
  const formTitle = $derived.by(() => {
    if (draft.id) return `✏️ Du bearbeitest: ${expenses.find((x) => x.id === draft.id)?.title || "Ausgabe"}`;
    const waiting = pending.find((p) => p.cid === draft.cid);
    return waiting ? `✏️ Du bearbeitest: ${waiting.preview.title} (wartet auf Netz)` : "➕ Neue Ausgabe";
  });

  /**
   * Popup öffnen. focus: erstes Feld fokussieren; das muss direkt in der Tipp-Aktion passieren,
   * sonst öffnet iOS die Tastatur nicht.
   */
  function openForm(focus: boolean) {
    draftStart = JSON.stringify(draft);
    flushSync(() => (formOpen = true));
    if (focus) document.getElementById("expense-amount")?.focus({ preventScroll: true });
  }
  /** Popup zu; danach zur gespeicherten Ausgabe scrollen und sie kurz hervorheben */
  function closeForm(target: string | null) {
    formOpen = false;
    if (target) tick().then(() => highlight(target));
  }

  /** Neue Ausgabe beginnen; ein unberührter Entwurf übernimmt dabei die neueste Ausgabe als Vorschlag */
  function newExpense(focus: boolean) {
    if (!draft.id && !draft.amount && !draft.title) draft = emptyDraft();
    openForm(focus);
  }

  function cancelEdit() {
    const target = draft.id ? `expense-${draft.id}` : null;
    draft = emptyDraft();
    closeForm(target);
    error = null;
  }

  const allIn = $derived(members.length > 0 && members.every((p) => draft.in[p.id]));
  function toggleAll() {
    const v = !allIn;
    for (const p of members) draft.in[p.id] = v;
    if (draft.split_mode === "percent") spreadPercents();
  }
  /** 100 % gleichmäßig auf die Angehakten verteilen (beim Wechsel auf Prozent und bei neuen Häkchen) */
  function spreadPercents() {
    const ids = people.filter((p) => draft.in[p.id]).map((p) => p.id);
    const even = evenPercents(ids.length);
    ids.forEach((id, i) => (draft.pct[id] = percentToInput(even[i])));
  }
  /** Wer im Formular steht: alle Mitglieder, ehemalige nur, wenn sie in dieser Ausgabe vorkommen */
  const formPeople = $derived(people.filter((p) => !p.former || draft.in[p.id] || draft.paid_by === p.id));

  /** Vorschau: der Entwurf als Ausgabe, wie der Server ihn speichern würde */
  const preview = $derived.by((): Expense => ({
    id: draft.id ?? expenses.length + 1,
    title: draft.title, kind: "expense", date: draft.date, paid_by: draft.paid_by, split_mode: draft.split_mode,
    amount_cents: parseEuro(draft.amount) ?? 0,
    shares: people
      .filter((p) => draft.in[p.id])
      .map((p) => ({
        person_id: p.id,
        value: draft.split_mode === "percent" ? (parsePercent(draft.pct[p.id] || "0") ?? 0)
          : draft.split_mode === "amounts" ? (parseEuro(draft.fixed[p.id] || "0") ?? 0) : 1,
      }))
      .filter((s) => s.value > 0),
  }));
  const previewShares = $derived(shareCents(preview));
  const previewProblem = $derived(draft.amount ? validateExpense(preview) : null);
  const fixedRest = $derived(
    draft.split_mode === "amounts" ? preview.amount_cents - preview.shares.reduce((a, s) => a + s.value, 0) : 0,
  );
  const pctRest = $derived(
    draft.split_mode === "percent" ? FULL_PERCENT - preview.shares.reduce((a, s) => a + s.value, 0) : 0,
  );
  /** ein Prozentfeld, das sich nicht lesen lässt (z.B. „abc“ oder über 100) */
  const pctInvalid = $derived(
    draft.split_mode === "percent" && people.some((p) => draft.in[p.id] && (draft.pct[p.id] ?? "") !== "" && parsePercent(draft.pct[p.id]) === null),
  );

  /** Formularfelder der Form-Action saveExpense (Häkchen als "on", ohne Häkchen fehlt das Feld) */
  function draftFields(): Record<string, string> {
    const fields: Record<string, string> = {
      title: draft.title, amount: draft.amount, date: draft.date, paid_by: String(draft.paid_by), split_mode: draft.split_mode,
    };
    if (draft.id) fields.id = String(draft.id);
    if (draft.cid) fields.cid = draft.cid;
    for (const p of people) {
      if (draft.in[p.id]) fields[`in_${p.id}`] = "on";
      fields[`p_${p.id}`] = draft.pct[p.id] ?? "";
      fields[`a_${p.id}`] = draft.fixed[p.id] ?? "";
    }
    return fields;
  }

  async function saveExpense(e: SubmitEvent) {
    e.preventDefault();
    if (draft.id) {
      // gespeicherte Ausgabe ändern: nur mit Netz
      const id = draft.id;
      if (await act("saveExpense", draftFields())) {
        draft = emptyDraft();
        closeForm(`expense-${id}`);
      }
      return;
    }
    // neue (oder wartende) Ausgabe: erst auf dem Gerät merken, dann senden
    const { id: _, kind: __, ...shown } = preview;
    updateOutbox((l) => putPending(l, {
      cid: draft.cid!, user: data.me, trip: trip.id, queuedAt: Date.now(), error: null,
      fields: draftFields(),
      preview: { ...shown, title: draft.title.trim().slice(0, 120) || "Ausgabe" },
    }));
    const target = `pending-${draft.cid}`;
    draft = emptyDraft();
    closeForm(target);
    error = null;
    await syncOutbox();
  }

  /** wartende Ausgabe zurück ins Formular (gleiche cid: Speichern ersetzt sie) */
  function editPending(p: PendingExpense) {
    const f = p.fields;
    draft = {
      id: null, cid: p.cid, title: f.title ?? "", amount: f.amount ?? "", date: f.date ?? "",
      paid_by: Number(f.paid_by), split_mode: (f.split_mode as SplitMode) ?? "equal",
      in: Object.fromEntries(people.map((x) => [x.id, f[`in_${x.id}`] === "on"])),
      pct: Object.fromEntries(people.map((x) => [x.id, f[`p_${x.id}`] ?? ""])),
      fixed: Object.fromEntries(people.map((x) => [x.id, f[`a_${x.id}`] ?? ""])),
    };
    error = null;
    openForm(false);
  }

  /** Löschen ohne Rückfrage; stattdessen kurz „Rückgängig“ (legt dieselbe Ausgabe wieder an) */
  async function deleteExpense(e: Expense) {
    if (draft.id === e.id) cancelEdit();
    if (!(await act("deleteExpense", { id: e.id }))) return;
    offerUndo(`„${e.kind === "transfer" ? "Ausgleich" : e.title}“ gelöscht`, () => {
      act("restoreExpense", { expense: restorePayload(e) });
    });
  }

  /** Gleich eintragen und kurz „Rückgängig“ anbieten; die client_id findet die neue Zahlung wieder */
  async function markPaid(t: { from: number; to: number; cents: number }) {
    const cid = crypto.randomUUID();
    if (!(await act("settle", { ...t, date: today(), cid }))) return;
    offerUndo(`${nameOf(t.from)} → ${nameOf(t.to)}: ${fmtCents(t.cents)} als bezahlt eingetragen`, async () => {
      const e = data.expenses.find((x) => x.client_id === cid);
      if (e) await act("deleteExpense", { id: e.id });
    });
  }

  const date = (d: string) => (d ? fmtDate(new Date(d + "T00:00:00")) : "");
  /** "2026-07-14" -> "14.07." */
  const shortDate = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : "");
  const splitLabel = (e: Expense) => splitCostLabel(e, people);
</script>

<svelte:head>
  <title>{trip.name} – Kosten</title>
</svelte:head>


<div class="costs-page">
  <div class="top-bar">
    <a href="/trip/{trip.id}" class="back-link tabbar-dup">← Planung</a>
    <h1>💶 Kosten · {trip.name}</h1>
    <a href="/trip/{trip.id}/summary" class="back-link tabbar-dup">📅 Tagesübersicht</a>
    <button class="print-btn" onclick={() => (printOpen = true)}>🖨 Drucken</button>
  </div>

  {#if printOpen}
    <PrintDialog page="costs" dayCount={dayCount} onPrint={doPrint} onClose={() => (printOpen = false)} />
  {/if}
  <!-- Auf Papier: Abrechnung und Ausgaben als Tabellen (Strg+P: beides) -->
  <CostsPrint {people} {expenses} me={data.me} balance={printOpts?.balance ?? true} list={printOpts?.expenses ?? true} />

  {#if error}<p class="alert">⚠️ {error}</p>{/if}

  <section class="card no-print">
    <div class="card-head">
      <h2>⚖️ Abrechnung</h2>
      {#if expenses.length}
        <span class="total">gesamt <strong>{fmtCents(totalSpent)}</strong>{#if members.length}{" · ⌀ "}{fmtCents(Math.round(totalSpent / members.length))}{/if}</span>
      {/if}
    </div>
    <table class="bal">
      <thead><tr><th>Person</th><th class="num">ausgelegt</th><th class="num">Anteil</th><th class="num">Saldo</th></tr></thead>
      <tbody>
        {#each bal as b (b.person_id)}
          {@const p = people.find((x) => x.id === b.person_id)}
          <tr class:former={p?.former}>
            <td title={p?.former ? "hat die Reise verlassen, steht aber noch in Ausgaben" : ""}>
              {b.name}{b.person_id === data.me ? " (du)" : ""}{p?.former ? " · weg" : ""}
            </td>
            <td class="num">{fmtCents(b.paid)}</td>
            <td class="num">{fmtCents(b.owed)}</td>
            <td class="num" class:plus={b.balance > 0} class:minus={b.balance < 0}>{b.balance > 0 ? "+" : ""}{fmtCents(b.balance)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if transfers.length}
      <ul class="transfers">
        {#each transfers as t}
          <li>
            <span class="tx"><strong>{nameOf(t.from)}</strong> → <strong>{nameOf(t.to)}</strong></span>
            <span class="amt">{fmtCents(t.cents)}</span>
            <button class="paid" disabled={busy || isReadonly()} onclick={() => markPaid(t)}>✓ Bezahlt</button>
          </li>
        {/each}
      </ul>
    {:else if expenses.length}
      <p class="even">Alles ausgeglichen 🎉</p>
    {/if}
    {#if pending.length}
      <p class="hint waiting no-print">⏳ {pending.length === 1 ? "1 Ausgabe" : `${pending.length} Ausgaben`} über {fmtCents(pendingTotal)}
        {pending.length === 1 ? "wartet" : "warten"} noch auf Netz und {pending.length === 1 ? "ist" : "sind"} hier noch nicht eingerechnet.</p>
    {/if}
    {#if members.length < 2}
      <p class="hint no-print">Abgerechnet wird zwischen allen, die die Reise planen. Teile sie in der <a href="/trip/{trip.id}">Planung</a>, damit andere mitrechnen.</p>
    {/if}
  </section>

  <section class="card no-print">
    <button class="primary add" onclick={() => newExpense(true)}>➕ Ausgabe</button>
  </section>

  {#if formOpen}
    <EditSheet title={formTitle} {dirty} onClose={cancelEdit} footer={expenseFooter}>
      {#if error}<p class="alert">⚠️ {error}</p>{/if}
      {#if isReadonly()}
        <p class="hint waiting">
          {draft.id ? "Gespeicherte Ausgaben lassen sich erst wieder mit Netz ändern."
            : "Ohne Netz: Die Ausgabe wird auf diesem Gerät gemerkt und gespeichert, sobald wieder Netz da ist."}
        </p>
      {/if}
      <!-- offline-ok: neue Ausgaben lassen sich auch ohne Netz erfassen (Sperre im Layout gilt hier nicht) -->
      <form id="expense-form-el" class="expense offline-ok" onsubmit={saveExpense}>
        <div class="fields">
          <label class="f-amount">Betrag €
            <input id="expense-amount" bind:value={draft.amount} inputmode="decimal" placeholder="0,00" required />
          </label>
          <label class="f-title">Wofür
            <textarea id="expense-title" rows="1" class="title-field" bind:value={draft.title} use:autogrow={draft.title} placeholder="z.B. Tanken" maxlength="120"></textarea>
          </label>
          {#if !draft.id}
            <div class="quick" role="group" aria-label="Häufige Ausgaben">
              {#each QUICK_TITLES as q (q.title)}
                <button type="button" class="chip" class:on={draft.title === q.title} onclick={() => (draft.title = q.title)}>{q.icon} {q.title}</button>
              {/each}
            </div>
          {/if}
          <label class="f-date">Datum
            <input type="date" bind:value={draft.date} />
          </label>
          <label class="f-payer">Ausgelegt von
            <select bind:value={draft.paid_by}>
              {#each formPeople as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            </select>
          </label>
        </div>

        {#if !draft.id && likeLast}
          <p class="hint like-last">Ausgelegt von und Aufteilung wie zuletzt</p>
        {/if}
        <div class="modes" role="radiogroup" aria-label="Aufteilung">
          {#each [["equal", "gleich"], ["percent", "in %"], ["amounts", "Beträge"]] as [m, label]}
            <label class="mode" class:on={draft.split_mode === m}
              ><input type="radio" bind:group={draft.split_mode} value={m} onchange={() => m === "percent" && spreadPercents()} />{label}</label
            >
          {/each}
          <button type="button" class="link all" onclick={toggleAll}>{allIn ? "keinen" : "alle"}</button>
        </div>

        <div class="who">
          {#each formPeople as p (p.id)}
            <div class="who-row" class:off={!draft.in[p.id]}>
              <label class="who-name"><input type="checkbox" bind:checked={draft.in[p.id]} onchange={() => draft.split_mode === "percent" && spreadPercents()} /><span>{p.name}</span></label>
              {#if draft.in[p.id] && draft.split_mode === "percent"}
                <span class="unit-in"><input bind:value={draft.pct[p.id]} inputmode="decimal" placeholder="0" class:bad-input={(draft.pct[p.id] ?? "") !== "" && parsePercent(draft.pct[p.id]) === null} aria-label="Prozent {p.name}" />%</span>
              {:else if draft.in[p.id] && draft.split_mode === "amounts"}
                <span class="unit-in"><input bind:value={draft.fixed[p.id]} inputmode="decimal" placeholder="0,00" aria-label="Betrag {p.name}" />€</span>
              {/if}
              <span class="share">{previewShares.has(p.id) && pctRest === 0 ? fmtCents(previewShares.get(p.id)!) : ""}</span>
            </div>
          {/each}
        </div>

      </form>
        <div class="actions">
          {#if draft.split_mode === "percent"}
            <span class="rest" class:bad={pctRest !== 0 || pctInvalid}>
              {pctInvalid ? "Prozent mit max. 2 Nachkommastellen, z.B. 33,34"
                : pctRest === 0 ? "✓ 100 %" : pctRest > 0 ? `noch ${fmtPercent(pctRest)} übrig` : `${fmtPercent(-pctRest)} zu viel`}
            </span>
          {:else if draft.split_mode === "amounts" && preview.amount_cents}
            <span class="rest" class:bad={fixedRest !== 0}>
              {fixedRest === 0 ? "✓ geht auf" : fixedRest > 0 ? `noch ${fmtCents(fixedRest)} offen` : `${fmtCents(-fixedRest)} zu viel`}
            </span>
          {:else if previewProblem && draft.split_mode === "equal"}
            <span class="rest bad">{previewProblem}</span>
          {/if}
        </div>
    </EditSheet>
  {/if}

  {#snippet expenseFooter(close: () => void)}
    <button type="button" class="foot-cancel" onclick={close}>Abbrechen</button>
          <button type="submit" form="expense-form-el" class="primary foot-main" disabled={busy || !!previewProblem || pctInvalid || !draft.amount || (!!draft.id && isReadonly())}>
            {draft.id ? "Speichern" : "Hinzufügen"}
          </button>
  {/snippet}
  {#if suggestions.visible.length || hiddenCount || bookingSugg.visible.length}
    <section class="card suggestions no-print">
      {#if suggestions.visible.length || bookingSugg.visible.length}
        <h2>🛏️ Vorschläge aus der Planung</h2>
        <ul class="list">
          {#each suggestions.visible as s (s.stopId)}
            <li>
              <div class="line"><span class="what">{s.title}</span></div>
              <div class="sub">
                <span class="amt">{fmtCents(s.amountCents)}</span>
                <button class="take" onclick={() => takeOver(s)}>Übernehmen</button>
                <button class="icon" title="Ausblenden (z.B. wenn jeder selbst zahlt)" aria-label="Ausblenden" onclick={() => hideSuggestion(s)}>✕</button>
              </div>
            </li>
          {/each}
          {#each bookingSugg.visible as s (s.bookingId)}
            <li>
              <div class="line"><span class="what">🎫 {s.title}</span></div>
              <div class="sub">
                <span class="amt">{fmtCents(s.amountCents)}</span>
                <button class="take" onclick={() => takeOver(s)}>Übernehmen</button>
                <button class="icon" title="Ausblenden (z.B. wenn jeder selbst zahlt)" aria-label="Ausblenden" onclick={() => hideBooking(s)}>✕</button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if hiddenCount}
        <button type="button" class="link" onclick={() => (showHidden = !showHidden)}>
          {showHidden ? "Ausgeblendete verbergen" : `${hiddenCount} ausgeblendete Vorschl${hiddenCount === 1 ? "ag" : "äge"}`}
        </button>
        {#if showHidden}
          <ul class="list">
            {#each suggestions.hidden as s (s.stopId)}
              <li class="hidden-sugg">
                <div class="line"><span class="what">{s.title}</span></div>
                <div class="sub">
                  <span class="amt">{fmtCents(s.amountCents)}</span>
                  <button type="button" class="link" onclick={() => unhideSuggestion(s)}>wieder anzeigen</button>
                </div>
              </li>
            {/each}
            {#each bookingSugg.hidden as s (s.bookingId)}
              <li class="hidden-sugg">
                <div class="line"><span class="what">🎫 {s.title}</span></div>
                <div class="sub">
                  <span class="amt">{fmtCents(s.amountCents)}</span>
                  <button type="button" class="link" onclick={() => unhideBooking(s)}>wieder anzeigen</button>
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </section>
  {/if}

  {#if pending.length}
    <section class="card no-print">
      <h2>⏳ Wartet auf Netz</h2>
      <ul class="list">
        {#each pending as p (p.cid)}
          <li id="pending-{p.cid}" class="pending" class:rejected={p.error}>
            <div class="line">
              <span class="what">{p.preview.title}</span>
              <span class="amt">{fmtCents(p.preview.amount_cents)}</span>
            </div>
            <div class="sub">
              <span class="meta">
                {shortDate(p.preview.date)} · {nameOf(p.preview.paid_by)} · {p.error ? `⚠️ nicht gespeichert: ${p.error} ${p.error.includes("übernommen") ? "Bitte verwerfen." : "Bitte ändern oder verwerfen."}` : "noch nicht gespeichert"}
              </span>
              <button class="icon" title="Ändern" aria-label="Ändern" onclick={() => editPending(p)}>✎</button>
              <button class="icon" title="Verwerfen" aria-label="Verwerfen" onclick={() => discardPending(p)}>✕</button>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if expenses.length}
    <section class="card no-print">
      <div class="card-head">
        <h2>🧾 Ausgaben</h2>
        <div class="sort">
          <select aria-label="Sortieren nach" value={sortBy} onchange={(ev) => setSort((ev.currentTarget as HTMLSelectElement).value as ExpenseSort)}>
            {#each EXPENSE_SORTS as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
          </select>
          <button class="sort-dir" title="Reihenfolge umdrehen" aria-label="Reihenfolge umdrehen, jetzt {sortDirLabel}" onclick={() => { sortDesc = !sortDesc; saveSort(); }}>
            {sortDesc ? "↓" : "↑"} <span class="sort-dir-label">{sortDirLabel}</span>
          </button>
        </div>
      </div>
      <ul class="list no-print">
        {#each sortedExpenses as e (e.id)}
          <li id="expense-{e.id}" class:transfer={e.kind === "transfer"}>
            <div class="line">
              <span class="what">{e.kind === "transfer" ? `↔ ${nameOf(e.paid_by)} → ${nameOf(e.shares[0]?.person_id)}` : e.title}</span>
              <span class="amt">{fmtCents(e.amount_cents)}</span>
            </div>
            <div class="sub">
              <span class="meta">
                <span title={date(e.date)}>{shortDate(e.date)}</span> · {e.kind === "transfer" ? "Ausgleich" : `${nameOf(e.paid_by)} · für ${splitLabel(e)}`}
                {#if plannedPriceDiffers(e, data.stops) !== null}
                  <span class="price-diff">· in der Planung jetzt {fmtCents(plannedPriceDiffers(e, data.stops)!)}</span>
                {/if}
              </span>
              {#if e.kind === "expense"}<button class="icon" title="Bearbeiten" aria-label="Bearbeiten" disabled={isReadonly()} onclick={() => editExpense(e)}>✎</button>{/if}
              <button class="icon" title="Löschen" aria-label="Löschen" disabled={busy || isReadonly()} onclick={() => deleteExpense(e)}>✕</button>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  :global(*, *::before, *::after) {
    box-sizing: border-box;
  }
  :global(body) {
    margin: 0;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: var(--bg);
    color: var(--text);
  }
  .costs-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 0.75rem 0.75rem 2rem;
    font-size: 0.92rem;
  }
  .top-bar {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    margin-bottom: 0.6rem;
  }
  .top-bar h1 {
    flex: 1;
    margin: 0;
    font-size: 1.15rem;
    color: var(--text);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .back-link {
    color: var(--link);
    text-decoration: none;
    font-size: 0.85rem;
    white-space: nowrap;
  }
  .card {
    background: var(--surface);
    border-radius: var(--radius);
    padding: 0.6rem 0.85rem;
    margin-bottom: 0.6rem;
  }
  .card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
  }
  h2 {
    margin: 0 0 0.35rem;
    font-size: 0.95rem;
  }
  .card-head h2 {
    margin: 0;
  }
  .sort {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    margin-left: auto;
  }
  .sort select {
    padding: 0.2rem 0.35rem;
  }
  .sort-dir {
    font: inherit;
    font-size: 0.82rem;
    white-space: nowrap;
    background: none;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text-2);
    padding: 0.25rem 0.45rem;
    cursor: pointer;
  }
  @media (max-width: 420px) {
    .sort-dir-label { display: none; }
  }
  .total {
    color: var(--text-2);
    font-size: 0.85rem;
  }
  .alert {
    background: var(--danger-soft);
    color: var(--danger);
    border-radius: var(--radius);
    padding: 0.4rem 0.7rem;
    margin: 0 0 0.6rem;
  }
  .hint {
    color: var(--muted);
    font-size: 0.8rem;
    margin: 0.4rem 0 0;
  }
  .hint a {
    color: var(--link);
  }
  button {
    font: inherit;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    border-radius: var(--radius);
    padding: 0.3rem 0.7rem;
    cursor: pointer;
    min-height: 2.25rem;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }
  button.link {
    border: none;
    padding: 0 0.25rem;
    color: var(--link);
    background: none;
    font-size: 0.85rem;
    min-height: 0;
  }
  button.icon {
    padding: 0 0.5rem;
    min-width: 2.25rem;
  }
  /* 16 px, damit iOS beim Antippen nicht hineinzoomt */
  input,
  select,
  textarea {
    font: inherit;
    font-size: 16px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    padding: 0.3rem 0.45rem;
    min-width: 0;
  }

  .bal {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .bal th {
    text-align: left;
    color: var(--muted);
    font-weight: 600;
    font-size: 0.75rem;
    border-bottom: 1px solid var(--border);
    padding: 0.15rem 0.3rem;
  }
  .bal td {
    padding: 0.2rem 0.3rem;
    border-bottom: 1px solid var(--border);
  }
  .bal tr.former td {
    color: var(--faint);
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .bal th.num {
    text-align: right;
  }
  .plus {
    color: var(--success);
    font-weight: 700;
  }
  .minus {
    color: var(--danger);
    font-weight: 700;
  }
  .transfers {
    list-style: none;
    padding: 0;
    margin: 0.4rem 0 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .transfers li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--surface-2);
    border-radius: var(--radius);
    padding: 0.15rem 0.2rem 0.15rem 0.6rem;
  }
  .tx {
    flex: 1;
    min-width: 0;
  }
  .transfers .amt {
    font-weight: 700;
    white-space: nowrap;
  }
  .paid {
    font-size: 0.8rem;
    padding: 0 0.6rem;
    min-height: 2rem;
  }
  .even {
    color: var(--success);
    font-weight: 600;
    margin: 0.4rem 0 0;
  }

  .add {
    width: 100%;
  }
  .expense {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .fields {
    display: grid;
    /* Spalten dürfen schmaler werden: im Popup ist weniger Platz als die Wunschbreiten */
    grid-template-columns: minmax(0, 8rem) minmax(0, 10rem) minmax(0, 1fr);
    gap: 0.4rem;
  }
  .fields label {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-2);
    min-width: 0;
  }
  /* Wofür: immer eine eigene Zeile über die ganze Breite (am Handy siehe unten) */
  .f-title {
    grid-column: 1 / -1;
    order: -1;
  }
  .f-amount input {
    text-align: right;
    font-size: 1.15rem;
    font-weight: 700;
  }
  /* Häufige Ausgaben: eigene Zeile unter den Feldern */
  .quick {
    grid-column: 1 / -1;
    order: 10;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .chip {
    min-height: var(--tap);
    padding: 0 0.8rem;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-weight: 600;
  }
  .like-last {
    margin: 0;
    font-size: 0.8rem;
  }
  .modes {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }
  .mode {
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    padding: 0.2rem 0.75rem;
    cursor: pointer;
    font-size: 0.85rem;
    min-height: 2rem;
    display: flex;
    align-items: center;
  }
  .mode.on {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }
  .mode input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .mode:has(input:focus-visible) {
    outline: 2px solid var(--accent-border);
  }
  .all {
    margin-left: auto;
  }
  .who {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border);
  }
  .who-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.4rem;
    border-bottom: 1px solid var(--border);
  }
  .who-row.off {
    color: var(--faint);
  }
  .who-name {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex: 1;
    min-width: 0;
    cursor: pointer;
    align-self: stretch;
  }
  .who-name input {
    width: 1.15rem;
    height: 1.15rem;
  }
  .who-name span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .unit-in {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    color: var(--muted);
    font-size: 0.8rem;
  }
  .unit-in input {
    width: 5rem;
    text-align: right;
  }
  .bad-input {
    border-color: var(--danger-border);
    background: var(--danger-soft);
  }
  .share {
    width: 5.5rem;
    text-align: right;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .rest {
    font-size: 0.85rem;
    color: var(--success);
  }
  .rest.bad {
    color: var(--danger);
  }

  .list {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .list li {
    padding: 0.15rem 0;
    border-bottom: 1px solid var(--border);
  }
  .list li.pending .what {
    font-style: italic;
  }
  .list li.rejected .meta {
    color: var(--danger);
  }
  .hint.waiting {
    color: var(--warn);
  }
  .suggestions h2 {
    margin-bottom: 0.3rem;
  }

  .take {
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--accent);
    border: none;
    border-radius: 999px;
    padding: 0.15rem 0.7rem;
    cursor: pointer;
    white-space: nowrap;
  }
  .hidden-sugg .what {
    color: var(--faint);
  }
  .price-diff {
    color: var(--warn);
  }
  @media (pointer: coarse) {
    .take {
      min-height: 40px;
      padding: 0 0.9rem;
      font-size: 0.9rem;
    }
  }
  .list li.transfer .what {
    font-weight: 400;
    color: var(--text-2);
  }
  /* Zeile 1: Name ganz (bricht um), Betrag rechts; Zeile 2: Datum, wer, für wen und die Knöpfe */
  .line {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding-top: 0.3rem;
  }
  .sub {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: var(--tap);
  }
  .what {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .list .amt {
    font-weight: 700;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .sub .icon {
    border: none;
    color: var(--muted);
    min-width: var(--tap);
    min-height: var(--tap);
  }
  .meta {
    flex: 1;
    min-width: 0;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .suggestions .sub .amt {
    flex: 1;
  }
  @media (max-width: 600px) {
    .top-bar {
      flex-wrap: wrap;
    }
    .top-bar h1 {
      order: 3;
      flex-basis: 100%;
    }
    .top-bar .back-link:last-child {
      margin-left: auto;
    }
    /* Handy: Betrag und Datum oben, darunter Wofür mit den Vorschlägen, dann wer ausgelegt hat */
    .fields {
      grid-template-columns: 1fr 1fr;
    }
    .f-amount { order: 1; }
    .f-date { order: 2; }
    .f-title {
      grid-column: 1 / -1;
      order: 3;
    }
    .quick { order: 4; }
    .f-payer {
      grid-column: 1 / -1;
      order: 5;
    }
    .bal th:nth-child(2),
    .bal td:nth-child(2),
    .bal th:nth-child(3),
    .bal td:nth-child(3) {
      font-size: 0.8rem;
    }
  }
  /* Fuß des Popups: Abbrechen und Speichern, groß genug für den Daumen */
  .foot-cancel,
  .foot-main {
    flex: 1;
    min-height: var(--tap);
    font-weight: 700;
  }
  .foot-cancel {
    font: inherit;
    font-weight: 700;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .list li {
    scroll-margin-top: 0.75rem;
  }

  /* Touch: Tippflächen etwas größer, ohne die kompakte Ansicht aufzublähen */
  @media (pointer: coarse) {
    .back-link {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
    }
    .icon,
    .paid {
      min-width: 40px;
      min-height: 40px;
    }
  }
  .print-btn {
    font: inherit;
    font-size: 0.85rem;
    min-height: var(--tap);
    padding: 0 0.7rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
    white-space: nowrap;
  }
  @media print {
    .costs-page {
      max-width: none;
      padding: 0;
    }
    .back-link {
      display: none;
    }
    .top-bar h1 {
      font-size: 16pt;
      white-space: normal;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 0.4rem 0.6rem;
    }
    .plus,
    .minus {
      color: #000 !important;
      font-weight: 700;
    }
    .transfers li {
      background: none;
      border: 1px solid var(--border);
    }
  }
</style>
