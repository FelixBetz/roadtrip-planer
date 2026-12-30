<script lang="ts">
  // Feste Leiste unten am Handy (am PC ausgeblendet, dort bleiben die Links oben).
  // Macht der Bildschirmtastatur Platz, damit sie nichts verdeckt.
  import { onMount } from "svelte";
  import { tripNavItems, keyboardLikelyOpen, opensKeyboard } from "$lib/tripNav.js";

  let { tripId, pathname, running = false }: { tripId: number; pathname: string; running?: boolean } = $props();

  const items = $derived(tripNavItems(tripId, pathname, running));
  let typing = $state(false);

  onMount(() => {
    const vv = window.visualViewport;
    const update = () => {
      typing = opensKeyboard(document.activeElement as HTMLInputElement | null)
        || (vv ? keyboardLikelyOpen(window.innerHeight, vv.height) : false);
    };
    // focusout kommt vor dem neuen focusin: kurz warten, sonst flackert die Leiste beim Feldwechsel
    const later = () => setTimeout(update, 50);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    vv?.addEventListener("resize", update);
    document.documentElement.classList.add("has-tabbar");
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
      vv?.removeEventListener("resize", update);
      document.documentElement.classList.remove("has-tabbar");
    };
  });
</script>

<nav class="tabbar" class:hidden={typing} class:many={items.length > 5} aria-label="Bereiche der Reise">
  {#each items as item (item.href)}
    <a href={item.href} class:active={item.active} aria-current={item.active ? "page" : undefined}>
      <span class="icon" aria-hidden="true">{item.icon}</span>
      <span class="label">{item.label}</span>
    </a>
  {/each}
</nav>

<style>
  .tabbar {
    display: none;
  }
  @media screen and (max-width: 760px) {
    .tabbar {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 1500; /* über der Karte, unter dem Offline-Hinweis */
      display: flex;
      background: color-mix(in srgb, var(--surface) 94%, transparent);
      backdrop-filter: blur(10px);
      border-top: 1px solid var(--border);
      padding-bottom: env(safe-area-inset-bottom);
      transition: transform 0.15s;
    }
    .tabbar.hidden {
      transform: translateY(110%);
      visibility: hidden;
    }
    a {
      flex: 1;
      min-height: 56px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1px;
      color: var(--muted);
      text-decoration: none;
      font-size: 0.75rem;
      font-weight: 600;
    }
    /* sechs Bereiche (mit „Heute“): etwas kleinere Schrift, damit „Buchungen“ ganz passt */
    .tabbar.many a {
      font-size: 0.68rem;
      min-width: 0;
    }
    .icon {
      font-size: 1.25rem;
      line-height: 1;
      filter: grayscale(0.6);
      opacity: 0.85;
    }
    a.active {
      color: var(--link);
    }
    a.active .icon {
      filter: none;
      opacity: 1;
    }
    a.active .label {
      border-bottom: 2px solid currentColor;
    }
  }
</style>
