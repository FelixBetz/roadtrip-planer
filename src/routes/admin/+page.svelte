<script lang="ts">
  import type { ActionData, PageData } from "./$types.js";
  import { confirmClick } from "$lib/confirm.svelte.js";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let copied = $state(false);
  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    copied = true;
  }

  function confirmReset(e: MouseEvent, username: string) {
    confirmClick(e, {
      title: `Passwort von „${username}“ zurücksetzen?`,
      text: `${username} bekommt ein vorläufiges Passwort, alle Geräte von ${username} werden abgemeldet.`,
      ok: "Zurücksetzen",
      danger: true,
    }, () => (copied = false));
  }

  const date = (s: string) => new Date(s).toLocaleDateString("de-DE");
</script>

<svelte:head>
  <title>Admin – Roadtrip-Planer</title>
</svelte:head>

<div class="admin">
  <a class="back" href="/account">← Konto</a>
  <h1>Nutzer</h1>

  {#if form && "error" in form}<p class="error" role="alert">{form.error}</p>{/if}
  {#if form && "reset" in form && form.reset}
    <div class="result" role="status">
      <p>Vorläufiges Passwort für <strong>{form.reset.username}</strong>:</p>
      <p class="pw"><code>{form.reset.password}</code>
        <button type="button" onclick={() => copy(form.reset!.password)}>{copied ? "Kopiert" : "Kopieren"}</button></p>
      <p class="hint">Gib es auf einem sicheren Weg weiter. Es wird nur jetzt angezeigt. Beim nächsten Anmelden muss {form.reset.username} ein eigenes Passwort wählen.</p>
    </div>
  {/if}

  <ul class="users">
    {#each data.users as u (u.id)}
      <li>
        <div class="info">
          <strong>{u.username}</strong>{u.id === data.me ? " (du)" : ""}
          <small>seit {date(u.created_at)} · {u.trips} {u.trips === 1 ? "Reise" : "Reisen"}{u.must_change_password ? " · vorläufiges Passwort" : ""}</small>
        </div>
        {#if u.id !== data.me}
          <form method="POST" action="?/reset">
            <input type="hidden" name="user" value={u.id} />
            <button type="submit" onclick={(e) => confirmReset(e, u.username)}>Passwort zurücksetzen</button>
          </form>
        {/if}
      </li>
    {/each}
  </ul>
  <p class="hint">Dein eigenes Passwort änderst du auf der Konto-Seite.</p>
</div>

<style>
  .admin { max-width: 640px; margin: 0 auto; padding: 1.25rem 1rem 3rem; }
  .back { color: var(--link); text-decoration: none; display: inline-block; padding: 0.5rem 0; min-height: 44px; }
  h1 { margin: 0.25rem 0 1rem; color: var(--heading); font-size: 1.5rem; }
  .users { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
  .users li {
    background: var(--surface); border-radius: var(--radius-lg); box-shadow: var(--shadow);
    padding: 0.75rem 0.9rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem;
  }
  .info { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
  .info small { color: var(--muted); }
  button {
    min-height: 44px; padding: 0.55rem 0.9rem; background: var(--bg); color: var(--text);
    border: 1px solid var(--border-strong); border-radius: var(--radius); font-size: 0.95rem; cursor: pointer;
  }
  .result { background: var(--success-bg); border-radius: var(--radius); padding: 0.75rem 0.9rem; margin-bottom: 1rem; }
  .result p { margin: 0 0 0.5rem; }
  .pw { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .pw code { font-size: 1.3rem; letter-spacing: 0.05em; }
  .hint { color: var(--muted); font-size: 0.85rem; margin: 0.75rem 0 0; }
  .error { background: var(--danger-soft); color: var(--danger); border-radius: var(--radius); padding: 0.6rem 0.8rem; }
</style>
