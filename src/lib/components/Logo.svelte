<script lang="ts">
  // Same shapes as static/favicon.svg: white route from the Ulm Minster to a destination pin.
  // Background follows --brand, so it fits light and dark mode.
  let { size = 28, label = "" }: { size?: number; label?: string } = $props();
</script>

<svg
  class="logo"
  width={size}
  height={size}
  viewBox="0 0 64 64"
  role={label ? "img" : undefined}
  aria-label={label || undefined}
  aria-hidden={label ? undefined : "true"}
  focusable="false"
>
  <rect width="64" height="64" rx="14" fill="var(--brand)" />
  <path d="M24 49 C30 40 40 40 40 28" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" />
  <path d="M10 54 L24 54 L24 44 L21 44 L21 34 L19.5 34 L17 14 L14.5 34 L13 34 L13 44 L10 44 Z" fill="#fff" />
  <path d="M44 33 C38 26 34 22 34 17 a10 10 0 0 1 20 0 c0 5 -4 9 -10 16z" fill="#fff" />
  <circle cx="44" cy="17" r="3.8" fill="var(--brand)" />
</svg>

<style>
  .logo {
    display: block;
    flex: none;
  }
</style>
