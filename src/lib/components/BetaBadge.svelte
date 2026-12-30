<!-- Kennzeichnung für Funktionen, die noch nicht ausgereift sind (z.B. Maut) -->
<script lang="ts">
  let { title = "Beta: noch in Arbeit, die Werte sind eine grobe Schätzung und können falsch sein" }: { title?: string } = $props();
</script>

<span class="beta" {title}>Beta</span>

<style>
  .beta {
    display: inline-block;
    margin-left: 0.35em;
    padding: 0 0.4em;
    border-radius: 999px;
    background: var(--violet-soft);
    color: var(--violet);
    font-size: 0.7em;
    font-weight: 600;
    line-height: 1.6;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    vertical-align: middle;
    cursor: help;
  }
</style>
