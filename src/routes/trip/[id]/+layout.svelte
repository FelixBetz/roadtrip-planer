<script lang="ts">
  import { page } from "$app/state";
  import TripNav from "$lib/components/TripNav.svelte";

  let { children } = $props();
</script>

{@render children()}

<TripNav tripId={Number(page.params.id)} pathname={page.url.pathname} />
