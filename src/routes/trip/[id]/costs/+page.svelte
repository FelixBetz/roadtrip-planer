<script lang="ts">
  import { onMount } from "svelte";
  import { deserialize } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import type { PageData } from "./$types.js";
  import {
    balances, settle, shareCents, sharePercents, validateExpense, parseEuro, parsePercent, evenPercents,
    fmtCents, fmtPercent, centsToInput, percentToInput, FULL_PERCENT,
    type Expense, type SplitMode,
  } from "$lib/costs.js";
  import { fmtDate } from "$lib/plan.js";

  let { data }: { data: PageData } = $props();

  const trip = $derived(data.trip);
  const people = $derived(data.people);
  const expenses = $derived(data.expenses);
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? "?";

  const bal = $derived(balances(people, expenses));
  const transfers = $derived(settle(bal));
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

  // Live: Änderungen der anderen alle 15 s holen, solange die Seite sichtbar ist
  onMount(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && !busy) invalidateAll();
    }, 15000);
    return () => clearInterval(t);
  });

  /** aktuelle Mitglieder der Reise (ehemalige nur, solange sie noch in Ausgaben stehen) */
  const members = $derived(people.filter((p) => !p.former));

  // ── Ausgabe erfassen / bearbeiten ─────────────────────
  type Draft = {
    id: number | null;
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

  function emptyDraft(): Draft {
    return {
      id: null, title: "", amount: "", date: today(), split_mode: "equal",
      paid_by: members.some((p) => p.id === data.me) ? data.me : (members[0]?.id ?? 0),
      in: Object.fromEntries(people.map((p) => [p.id, !p.former])),
      pct: {},
      fixed: {},
    };
  }

  let draft = $state<Draft>(emptyDraft());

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
      id: e.id, title: e.title, amount: centsToInput(e.amount_cents), date: e.date, paid_by: e.paid_by,
      split_mode: asPercent ? "percent" : e.split_mode,
      in: Object.fromEntries(people.map((p) => [p.id, sh.has(p.id)])),
      pct: Object.fromEntries(people.map((p) => [p.id, asPercent && pct.has(p.id) ? percentToInput(pct.get(p.id)!) : ""])),
      fixed: Object.fromEntries(people.map((p) => [p.id, e.split_mode === "amounts" && sh.has(p.id) ? centsToInput(sh.get(p.id)!) : ""])),
    };
    error = null;
    document.getElementById("expense-form")?.scrollIntoView({ behavior: "smooth" });
  }

  function cancelEdit() {
    draft = emptyDraft();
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

  async function saveExpense(e: SubmitEvent) {
    e.preventDefault();
    const fields: Record<string, string | number | boolean> = {
      title: draft.title, amount: draft.amount, date: draft.date, paid_by: draft.paid_by, split_mode: draft.split_mode,
    };
    if (draft.id) fields.id = draft.id;
    for (const p of people) {
      fields[`in_${p.id}`] = !!draft.in[p.id];
      fields[`p_${p.id}`] = draft.pct[p.id] ?? "";
      fields[`a_${p.id}`] = draft.fixed[p.id] ?? "";
    }
    if (await act("saveExpense", fields)) draft = emptyDraft();
  }

  function deleteExpense(e: Expense) {
    if (confirm(`„${e.kind === "transfer" ? "Ausgleich" : e.title}“ über ${fmtCents(e.amount_cents)} löschen?`)) {
      if (draft.id === e.id) draft = emptyDraft();
      act("deleteExpense", { id: e.id });
    }
  }

  function markPaid(t: { from: number; to: number; cents: number }) {
    if (confirm(`${nameOf(t.from)} hat ${nameOf(t.to)} ${fmtCents(t.cents)} gezahlt?`)) act("settle", { ...t, date: today() });
  }

  const date = (d: string) => (d ? fmtDate(new Date(d + "T00:00:00")) : "");
  const splitLabel = (e: Expense) => {
    const names = e.shares.map((s) => nameOf(s.person_id));
    const forWhom = members.length > 1 && members.every((p) => e.shares.some((s) => s.person_id === p.id)) && e.shares.length === members.length ? "alle" : names.join(", ");
    if (e.split_mode === "shares" || e.split_mode === "percent") {
      const pct = sharePercents(e);
      return e.shares.map((s) => `${nameOf(s.person_id)} ${fmtPercent(pct.get(s.person_id) ?? 0)}`).join(", ");
    }
    if (e.split_mode === "amounts") return `${forWhom}, feste Beträge`;
    return forWhom;
  };
</script>

<svelte:head>
  <title>{trip.name} – Kosten</title>
</svelte:head>

<div class="costs-page">
  <div class="top-bar">
    <a href="/trip/{trip.id}" class="back-link">← Zurück zur Planung</a>
    <a href="/trip/{trip.id}/summary" class="back-link">📅 Tagesübersicht</a>
  </div>

  <header class="card head">
    <h1>💶 Kosten · {trip.name}</h1>
    {#if expenses.length}
      <p class="total">Ausgaben gesamt <strong>{fmtCents(totalSpent)}</strong>
        {#if people.length}· pro Person ⌀ {fmtCents(Math.round(totalSpent / people.length))}{/if}</p>
    {/if}
  </header>

  {#if error}<p class="alert">⚠️ {error}</p>{/if}

  <section class="card">
    <h2>👥 Wer ist dabei?</h2>
    <ul class="people">
      {#each people as p (p.id)}
        <li class:former={p.former} title={p.former ? "hat die Reise verlassen, steht aber noch in Ausgaben" : ""}>
          {p.name}{p.id === data.me ? " (du)" : ""}{p.former ? " · nicht mehr dabei" : ""}
        </li>
      {/each}
    </ul>
    <p class="hint">
      Abgerechnet wird zwischen allen, die die Reise planen.
      {#if members.length < 2}Teile die Reise in der <a href="/trip/{trip.id}">Planung</a> über „Teilen“, damit andere mitrechnen können.{:else}Neue Personen kommen über „Teilen“ in der <a href="/trip/{trip.id}">Planung</a> dazu.{/if}
    </p>
  </section>

  {#if people.length}
    <section class="card">
      <h2>⚖️ Abrechnung</h2>
      <table class="bal">
        <thead><tr><th>Person</th><th class="num">ausgelegt</th><th class="num">Anteil</th><th class="num">Saldo</th></tr></thead>
        <tbody>
          {#each bal as b (b.person_id)}
            <tr>
              <td>{b.name}</td>
              <td class="num">{fmtCents(b.paid)}</td>
              <td class="num">{fmtCents(b.owed)}</td>
              <td class="num" class:plus={b.balance > 0} class:minus={b.balance < 0}>
                {b.balance > 0 ? "+" : ""}{fmtCents(b.balance)}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if transfers.length}
        <h3>So wird ausgeglichen</h3>
        <ul class="transfers">
          {#each transfers as t}
            <li>
              <span><strong>{nameOf(t.from)}</strong> zahlt <strong>{nameOf(t.to)}</strong></span>
              <span class="amt">{fmtCents(t.cents)}</span>
              <button disabled={busy} onclick={() => markPaid(t)}>✓ Bezahlt</button>
            </li>
          {/each}
        </ul>
      {:else if expenses.length}
        <p class="even">Alles ausgeglichen 🎉</p>
      {/if}
    </section>

    <section class="card" id="expense-form">
      <h2>{draft.id ? "✏️ Ausgabe bearbeiten" : "➕ Ausgabe erfassen"}</h2>
      <form class="expense" onsubmit={saveExpense}>
        <div class="row">
          <label class="grow">Wofür
            <input bind:value={draft.title} placeholder="z.B. Tanken, Abendessen" maxlength="120" />
          </label>
          <label>Betrag (€)
            <input bind:value={draft.amount} inputmode="decimal" placeholder="0,00" required class="amount" />
          </label>
          <label>Datum
            <input type="date" bind:value={draft.date} />
          </label>
        </div>
        <div class="row">
          <label>Ausgelegt von
            <select bind:value={draft.paid_by}>
              {#each formPeople as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            </select>
          </label>
          <fieldset class="modes">
            <legend>Aufteilung</legend>
            {#each [["equal", "gleich"], ["percent", "in Prozent"], ["amounts", "feste Beträge"]] as [m, label]}
              <label class="mode"
                ><input type="radio" bind:group={draft.split_mode} value={m} onchange={() => m === "percent" && spreadPercents()} /> {label}</label
              >
            {/each}
          </fieldset>
        </div>

        <div class="who">
          <div class="who-head">
            <span>Betrifft</span>
            <button type="button" class="link" onclick={toggleAll}>{allIn ? "keinen" : "alle"}</button>
          </div>
          {#each formPeople as p (p.id)}
            <div class="who-row" class:off={!draft.in[p.id]}>
              <label class="who-name"><input type="checkbox" bind:checked={draft.in[p.id]} onchange={() => draft.split_mode === "percent" && spreadPercents()} /> {p.name}</label>
              {#if draft.in[p.id] && draft.split_mode === "percent"}
                <input bind:value={draft.pct[p.id]} inputmode="decimal" placeholder="0" class="small" class:bad-input={(draft.pct[p.id] ?? "") !== "" && parsePercent(draft.pct[p.id]) === null} aria-label="Prozent {p.name}" /> <span class="unit">%</span>
              {:else if draft.in[p.id] && draft.split_mode === "amounts"}
                <input bind:value={draft.fixed[p.id]} inputmode="decimal" placeholder="0,00" class="small" aria-label="Betrag {p.name}" /> <span class="unit">€</span>
              {/if}
              <span class="share">{previewShares.has(p.id) ? fmtCents(previewShares.get(p.id)!) : ""}</span>
            </div>
          {/each}
          {#if draft.split_mode === "percent"}
            <p class="rest" class:bad={pctRest !== 0 || pctInvalid}>
              {pctInvalid ? "Bitte Prozent mit höchstens zwei Nachkommastellen eingeben, z.B. 33,34"
                : pctRest === 0 ? "✓ 100 %" : pctRest > 0 ? `Noch ${fmtPercent(pctRest)} übrig` : `${fmtPercent(-pctRest)} zu viel`}
            </p>
          {/if}
          {#if draft.split_mode === "amounts" && preview.amount_cents}
            <p class="rest" class:bad={fixedRest !== 0}>
              {fixedRest === 0 ? "✓ Beträge gehen auf" : fixedRest > 0 ? `Noch ${fmtCents(fixedRest)} zu verteilen` : `${fmtCents(-fixedRest)} zu viel verteilt`}
            </p>
          {/if}
        </div>

        {#if previewProblem && draft.split_mode === "equal"}<p class="rest bad">{previewProblem}</p>{/if}

        <div class="actions">
          <button type="submit" class="primary" disabled={busy || !!previewProblem || pctInvalid || !draft.amount}>
            {draft.id ? "Änderung speichern" : "Ausgabe speichern"}
          </button>
          {#if draft.id}<button type="button" onclick={cancelEdit}>Abbrechen</button>{/if}
        </div>
      </form>
    </section>

    {#if expenses.length}
      <section class="card">
        <h2>🧾 Ausgaben</h2>
        <ul class="list">
          {#each expenses as e (e.id)}
            <li class:transfer={e.kind === "transfer"} class:editing={draft.id === e.id}>
              <span class="when">{date(e.date)}</span>
              {#if e.kind === "transfer"}
                <span class="what">↔ {nameOf(e.paid_by)} hat {nameOf(e.shares[0]?.person_id)} gezahlt <span class="meta">Ausgleich</span></span>
              {:else}
                <span class="what">
                  {e.title}
                  <span class="meta">{nameOf(e.paid_by)} hat ausgelegt · für {splitLabel(e)}</span>
                </span>
              {/if}
              <span class="amt">{fmtCents(e.amount_cents)}</span>
              <span class="btns">
                {#if e.kind === "expense"}<button class="icon" title="Bearbeiten" onclick={() => editExpense(e)}>✎</button>{/if}
                <button class="icon" title="Löschen" disabled={busy} onclick={() => deleteExpense(e)}>✕</button>
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
</div>

<style>
  :global(*, *::before, *::after) {
    box-sizing: border-box;
  }
  :global(body) {
    margin: 0;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #f3f4f6;
    color: #1e293b;
  }
  .costs-page {
    max-width: 860px;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
  }
  .top-bar {
    display: flex;
    justify-content: space-between;
    margin-bottom: 1rem;
  }
  .back-link {
    color: #2563eb;
    text-decoration: none;
    font-size: 0.9rem;
  }
  .card {
    background: white;
    border-radius: 12px;
    padding: 1rem 1.25rem;
    margin-bottom: 1rem;
  }
  h1 {
    margin: 0;
    font-size: 1.5rem;
    color: #0f172a;
  }
  h2 {
    margin: 0 0 0.75rem;
    font-size: 1.05rem;
  }
  h3 {
    margin: 1rem 0 0.4rem;
    font-size: 0.95rem;
  }
  .total {
    margin: 0.4rem 0 0;
    color: #475569;
  }
  .alert {
    background: #fef2f2;
    color: #b91c1c;
    border-radius: 8px;
    padding: 0.5rem 0.8rem;
  }
  .hint {
    color: #64748b;
    font-size: 0.85rem;
    margin: 0.5rem 0 0;
  }
  button {
    font: inherit;
    border: 1px solid #cbd5e1;
    background: white;
    border-radius: 8px;
    padding: 0.3rem 0.7rem;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button.primary {
    background: #2563eb;
    border-color: #2563eb;
    color: white;
    font-weight: 600;
  }
  button.link {
    border: none;
    padding: 0;
    color: #2563eb;
    background: none;
    font-size: 0.85rem;
  }
  button.icon {
    padding: 0.1rem 0.45rem;
  }
  input,
  select {
    font: inherit;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0.3rem 0.45rem;
  }

  .people {
    list-style: none;
    padding: 0;
    margin: 0 0 0.6rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .people li {
    background: #eef2ff;
    color: #3730a3;
    font-weight: 600;
    border-radius: 999px;
    padding: 0.2rem 0.75rem;
  }
  .people li.former {
    background: #f1f5f9;
    color: #64748b;
    font-weight: 400;
  }
  .hint a {
    color: #2563eb;
  }

  .bal {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  .bal th {
    text-align: left;
    color: #64748b;
    font-weight: 600;
    border-bottom: 2px solid #e2e8f0;
    padding: 0.3rem 0.4rem;
  }
  .bal td {
    padding: 0.3rem 0.4rem;
    border-bottom: 1px solid #f1f5f9;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .bal th.num {
    text-align: right;
  }
  .plus {
    color: #15803d;
    font-weight: 700;
  }
  .minus {
    color: #b91c1c;
    font-weight: 700;
  }
  .transfers {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .transfers li {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    background: #f8fafc;
    border-radius: 8px;
    padding: 0.4rem 0.6rem;
  }
  .transfers .amt {
    margin-left: auto;
    font-weight: 700;
  }
  .even {
    color: #15803d;
    font-weight: 600;
    margin: 0.75rem 0 0;
  }

  .expense {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: flex-end;
  }
  .row label,
  .modes legend {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.8rem;
    font-weight: 600;
    color: #475569;
  }
  .grow {
    flex: 1;
    min-width: 12rem;
  }
  .amount {
    width: 7rem;
    text-align: right;
  }
  .modes {
    border: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  .modes legend {
    padding: 0;
    margin-bottom: 0.3rem;
  }
  .modes .mode {
    flex-direction: row;
    align-items: center;
    gap: 0.3rem;
    font-weight: 400;
    color: #1e293b;
    font-size: 0.9rem;
  }
  .who {
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 0.5rem 0.75rem;
  }
  .who-head {
    display: flex;
    justify-content: space-between;
    font-size: 0.8rem;
    font-weight: 600;
    color: #475569;
    margin-bottom: 0.3rem;
  }
  .who-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.15rem 0;
  }
  .who-row.off {
    color: #94a3b8;
  }
  .who-name {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 9rem;
  }
  .small {
    width: 5.5rem;
    text-align: right;
  }
  .bad-input {
    border-color: #dc2626;
    background: #fef2f2;
  }
  .unit {
    font-size: 0.8rem;
    color: #64748b;
  }
  .share {
    margin-left: auto;
    color: #475569;
    font-variant-numeric: tabular-nums;
  }
  .rest {
    margin: 0.4rem 0 0;
    font-size: 0.85rem;
    color: #15803d;
  }
  .rest.bad {
    color: #b91c1c;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
  }

  .list {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .list li {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    padding: 0.45rem 0;
    border-bottom: 1px solid #f1f5f9;
  }
  .list li.editing {
    background: #eff6ff;
  }
  .list li.transfer {
    color: #475569;
  }
  .when {
    font-size: 0.8rem;
    color: #64748b;
    min-width: 5.5rem;
  }
  .what {
    display: flex;
    flex-direction: column;
    font-weight: 600;
  }
  .meta {
    font-weight: 400;
    font-size: 0.8rem;
    color: #64748b;
  }
  .list .amt {
    margin-left: auto;
    font-weight: 700;
    white-space: nowrap;
  }
  .btns {
    display: flex;
    gap: 0.25rem;
  }
  @media (max-width: 600px) {
    .when {
      display: none;
    }
    .who-name {
      min-width: 6rem;
    }
  }
</style>
