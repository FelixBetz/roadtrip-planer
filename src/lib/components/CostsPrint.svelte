<script lang="ts">
  /** Kosten auf Papier: Abrechnung mit Ausgleich und/oder alle Ausgaben als Tabelle (nur beim Drucken sichtbar) */
  import { balances, settle, fmtCents, splitLabel, type Expense, type Person } from "$lib/costs.js";

  interface Props {
    people: Person[];
    expenses: Expense[];
    me: number;
    balance: boolean;
    list: boolean;
  }
  let { people, expenses, me, balance, list }: Props = $props();

  const nameOf = (id: number | undefined) => people.find((p) => p.id === id)?.name ?? "?";
  const bal = $derived(balances(people, expenses));
  const transfers = $derived(settle(bal));
  const total = $derived(expenses.filter((e) => e.kind === "expense").reduce((a, e) => a + e.amount_cents, 0));
  const shortDate = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : "");
</script>

<div class="costs-print print-only">
  {#if balance}
    <section>
      <h2>Abrechnung <span class="sum">gesamt {fmtCents(total)}</span></h2>
      <table>
        <thead><tr><th>Person</th><th class="num">ausgelegt</th><th class="num">Anteil</th><th class="num">Saldo</th></tr></thead>
        <tbody>
          {#each bal as b (b.person_id)}
            <tr>
              <td>{b.name}{b.person_id === me ? " (du)" : ""}</td>
              <td class="num">{fmtCents(b.paid)}</td>
              <td class="num">{fmtCents(b.owed)}</td>
              <td class="num strong">{b.balance > 0 ? "+" : ""}{fmtCents(b.balance)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if transfers.length}
        <p class="transfers">
          Ausgleich: {#each transfers as t, k}{k ? "; " : ""}<strong>{nameOf(t.from)} → {nameOf(t.to)} {fmtCents(t.cents)}</strong>{/each}
        </p>
      {:else if expenses.length}
        <p class="transfers">Alles ausgeglichen.</p>
      {/if}
    </section>
  {/if}

  {#if list && expenses.length}
    <section>
      <h2>Ausgaben</h2>
      <table>
        <thead><tr><th>Datum</th><th>Wofür</th><th>Ausgelegt von</th><th>Für</th><th class="num">Betrag</th></tr></thead>
        <tbody>
          {#each expenses as e (e.id)}
            <tr>
              <td>{shortDate(e.date)}</td>
              <td>{e.kind === "transfer" ? "Ausgleich" : e.title}</td>
              <td>{nameOf(e.paid_by)}</td>
              <td>{e.kind === "transfer" ? nameOf(e.shares[0]?.person_id) : splitLabel(e, people)}</td>
              <td class="num">{fmtCents(e.amount_cents)}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot><tr><td colspan="4">Gesamt ohne Ausgleichszahlungen</td><td class="num">{fmtCents(total)}</td></tr></tfoot>
      </table>
    </section>
  {/if}
</div>

<style>
  section {
    margin: 0 0 0.8rem;
  }
  h2 {
    font-size: 12pt;
    margin: 0.4rem 0 0.25rem;
  }
  .sum {
    font-size: 10pt;
    font-weight: 400;
    margin-left: 0.6rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 9.5pt;
  }
  th,
  td {
    text-align: left;
    vertical-align: top;
    padding: 0.15rem 0.35rem;
    border-bottom: 1px solid #c4c4c4;
  }
  th {
    border-bottom: 1.5px solid #000;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .strong,
  tfoot td {
    font-weight: 700;
  }
  tfoot td {
    border-top: 1.5px solid #000;
    border-bottom: none;
  }
  .transfers {
    margin: 0.3rem 0 0;
  }
</style>
