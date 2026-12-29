<script lang="ts">
  /** Lese-Ansicht einer Buchung oder Unterkunft: Felder aus bookingFacts/lodgingFacts, Buchungsnummer zum Kopieren. */
  import { linkText, type Fact } from "$lib/bookingFacts.js";
  import { addressUrl } from "$lib/lodging.js";

  let { facts }: { facts: Fact[] } = $props();

  let copied = $state<string | null>(null);
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = text;
      setTimeout(() => (copied = null), 1500);
    } catch {
      copied = null;
    }
  }
  const phoneHref = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
</script>

<dl class="facts">
  {#each facts as f (f.label)}
    <dt>{f.label}</dt>
    <dd class:multi={f.kind === "text"}>
      {#if f.kind === "ref"}
        <span class="mono">{f.value}</span>
        <button type="button" class="copy" onclick={() => copy(f.value)} aria-label="Buchungsnummer kopieren">
          {copied === f.value ? "✓ kopiert" : "📋 Kopieren"}
        </button>
      {:else if f.kind === "link"}
        <a href={f.value} target="_blank" rel="noopener">{linkText(f.value)} ↗</a>
      {:else if f.kind === "phone"}
        <a href={phoneHref(f.value)}>📞 {f.value}</a>
      {:else if f.kind === "address"}
        <a href={addressUrl(f.value)} target="_blank" rel="noopener">{f.value}</a>
      {:else}
        {f.value}
      {/if}
    </dd>
  {/each}
</dl>

<style>
  .facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 0.75rem;
    margin: 0;
    font-size: 0.9rem;
  }
  dt {
    color: var(--muted);
    font-size: 0.8rem;
    padding-top: 0.1rem;
  }
  dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  dd.multi {
    white-space: pre-line;
    display: block;
  }
  a {
    color: var(--link);
  }
  .mono {
    font-family: ui-monospace, monospace;
    font-weight: 600;
  }
  .copy {
    min-height: 36px;
    padding: 0 0.6rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
</style>
