<script lang="ts">
  // Same shapes as static/favicon.svg: the Ulm Minster with a dotted route to a destination pin.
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
  <path
    d="M7.60 58.00 L7.60 35.05 L8.95 35.05 L8.95 26.95 L10.30 26.95 L13.00 4.00 L15.70 26.95 L17.05 26.95 L17.05 35.05 L18.40 35.05 L18.40 45.85 L30.55 41.80 L30.55 37.75 L31.90 29.65 L33.25 37.75 L33.25 44.50 L34.60 44.50 L34.60 37.75 L35.95 29.65 L37.30 37.75 L37.30 58.00 Z"
    fill="#fff"
  />
  <path
    d="M41 56 C48 54 51 48 51 41"
    fill="none"
    stroke="#fff"
    stroke-width="4"
    stroke-linecap="round"
    stroke-dasharray="0.1 6.5"
  />
  <path d="M51 40 C46.2 34.0 43 30.8 43 27.2 a8 8 0 0 1 16 0 c0 3.6 -3.2 6.8 -8 12.8z" fill="#fff" />
  <circle cx="51" cy="27.2" r="3.04" fill="var(--brand)" />
</svg>

<style>
  .logo {
    display: block;
    flex: none;
  }
</style>
