<script lang="ts">
  import type { ActionData, PageData } from "./$types.js";
  import Logo from "$lib/components/Logo.svelte";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const date = (s: string) => new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
</script>

<svelte:head>
  <title>Einladung – Roadtrip-Planer</title>
</svelte:head>

<div class="wrap">
  <div class="box">
    <div class="icon"><Logo size={56} /></div>
    {#if data.invite && !form?.error}
      <h1>Mitplanen an „{data.invite.trip_name}“</h1>
      <p><strong>{data.invite.owner_name}</strong> lädt dich ein, an dieser Reise mitzuplanen. Danach steht sie in deiner Liste.</p>
      <form method="POST">
        <button type="submit">Mitplanen</button>
      </form>
      <p class="hint">Der Link gilt bis {date(data.invite.expires_at)}.</p>
    {:else}
      <h1>Link nicht mehr gültig</h1>
      <p>{form?.error ?? "Der Link ist abgelaufen oder wurde zurückgezogen."} Bitte um einen neuen Link.</p>
    {/if}
    <a href="/">Zu meinen Reisen</a>
  </div>
</div>

<style>
  .wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; }
  .box { background: var(--surface); border-radius: var(--radius-lg); box-shadow: var(--shadow); padding: 2rem 1.5rem; max-width: 420px; width: 100%; text-align: center; }
  .icon { display: flex; justify-content: center; margin-bottom: 0.5rem; }
  h1 { font-size: 1.35rem; color: var(--heading); margin: 0 0 0.75rem; }
  p { margin: 0 0 1rem; line-height: 1.5; }
  button { width: 100%; min-height: 48px; background: var(--accent); color: var(--on-accent); border: none; border-radius: var(--radius); font-size: 1.05rem; font-weight: 600; cursor: pointer; }
  form { margin-bottom: 0.75rem; }
  .hint { color: var(--muted); font-size: 0.85rem; }
  a { color: var(--link); display: inline-block; padding: 0.6rem; }
</style>
