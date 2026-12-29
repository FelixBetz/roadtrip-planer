<script lang="ts">
  import type { ActionData } from "./$types.js";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { clearPersonalCaches } from "$lib/offline.svelte.js";
  import Logo from "$lib/components/Logo.svelte";

  let { form }: { form: ActionData } = $props();
  // Zurück zur aufgerufenen Seite (z.B. Einladungslink) auch über den Umweg Registrieren/Anmelden
  const next = $derived(page.url.searchParams.get("next"));
  const until = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  // Abgemeldet oder Benutzerwechsel: gespeicherte Reisen des vorigen Benutzers vom Gerät löschen
  onMount(clearPersonalCaches);
</script>

<svelte:head>
  <title>Registrieren</title>
</svelte:head>

<div class="auth-wrap">
  <div class="auth-box">
    <div class="auth-icon"><Logo size={64} /></div>
    <h1>Konto erstellen</h1>
    <p class="subtitle">Registriere dich, um Roadtrips zu planen.</p>

    <form method="POST">
      {#if form?.error}
        <p class="error" role="alert">{form.error}{#if "until" in form && form.until}{" "}Wieder möglich ab {until(String(form.until))} Uhr.{/if}</p>
      {/if}
      <label>
        Benutzername
        <input
          type="text"
          name="username"
          required
          minlength="3"
          maxlength="32"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
        />
      </label>
      <label>
        Passwort
        <input
          type="password"
          name="password"
          required
          minlength="8"
          autocomplete="new-password"
        />
      </label>
      <label>
        Passwort bestätigen
        <input
          type="password"
          name="passwordConfirm"
          required
          autocomplete="new-password"
        />
      </label>
      <button type="submit">Registrieren</button>
    </form>

    <p class="switch">Bereits ein Konto? <a href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}>Anmelden</a></p>
  </div>
</div>

<style>

  .auth-wrap {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
  }

  .auth-box {
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 2.5rem;
    width: 100%;
    max-width: 380px;
    box-shadow: var(--shadow);
    text-align: center;
  }

  .auth-icon {
    display: flex;
    justify-content: center;
    margin-bottom: 0.75rem;
  }

  h1 {
    margin: 0 0 0.25rem;
    font-size: 1.6rem;
    color: var(--heading);
  }

  .subtitle {
    color: var(--muted);
    font-size: 0.9rem;
    margin: 0 0 1.5rem;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    text-align: left;
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    font-size: 0.9rem;
    font-weight: 500;
  }

  input {
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    font-size: 1rem;
    outline: none;
    transition: border-color 0.15s;
  }

  input:focus {
    border-color: var(--accent);
  }

  button {
    margin-top: 0.5rem;
    padding: 0.7rem;
    background: var(--accent);
    color: var(--on-accent);
    border: none;
    border-radius: var(--radius);
    font-size: 1rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s;
  }

  button:hover {
    background: var(--accent);
  }

  .error {
    background: var(--danger-soft);
    color: var(--danger);
    border-radius: var(--radius);
    padding: 0.6rem 0.8rem;
    font-size: 0.9rem;
    margin: 0;
  }

  .switch {
    margin-top: 1.25rem;
    font-size: 0.88rem;
    color: var(--muted);
  }
  .switch a {
    color: var(--link);
    text-decoration: none;
    font-weight: 500;
  }
  .switch a:hover {
    text-decoration: underline;
  }
</style>
