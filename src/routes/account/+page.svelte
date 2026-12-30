<script lang="ts">
  import type { ActionData, PageData } from "./$types.js";
  import { readOutbox, writeOutbox, forgetUser } from "$lib/outbox.js";
  import { confirmClick } from "$lib/confirm.svelte.js";
  import PushSettings from "$lib/components/PushSettings.svelte";
  import { install, promptInstall } from "$lib/install.svelte.js";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const until = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const msg = (which: string) => (form && "form" in form && form.form === which ? form : null);
  const pw = $derived(msg("password"));
  const del = $derived(msg("delete"));
  const lockText = (f: object | null) => (f && "until" in f && f.until ? ` Wieder möglich ab ${until(String(f.until))} Uhr.` : "");

  let deleteOpen = $state(false);
  $effect(() => { if (del) deleteOpen = true; });

  /** Letzte Rückfrage; wie beim Abmelden fallen noch nicht gesendete Ausgaben dieses Geräts weg */
  function confirmDelete(e: MouseEvent) {
    const n = readOutbox(localStorage).filter((p) => p.user === data.user.id).length;
    const outbox = n ? ` ${n} ohne Netz erfasste Ausgabe${n === 1 ? "" : "n"} auf diesem Gerät gehen verloren.` : "";
    confirmClick(e, {
      title: `Konto „${data.user.username}“ endgültig löschen?`,
      text: `Das lässt sich nicht rückgängig machen.${outbox}`,
      ok: "Konto löschen",
      danger: true,
    }, () => writeOutbox(localStorage, forgetUser(readOutbox(localStorage), data.user.id)));
  }
</script>

<svelte:head>
  <title>Konto – Roadtrip-Planer</title>
</svelte:head>

<div class="account">
  <header>
    {#if !data.mustChange}<a class="back" href="/">← Meine Reisen</a>{/if}
    <h1>Konto <span class="who">{data.user.username}</span></h1>
  </header>

  {#if data.mustChange}
    <p class="notice" role="status">Dein Passwort wurde vorläufig zurückgesetzt. Bitte wähle jetzt ein eigenes; danach geht es weiter.</p>
    <form method="POST" action="/logout" class="logout">
      <button type="submit" class="secondary">Abmelden</button>
    </form>
  {/if}

  <section class="card">
    <h2>Passwort ändern</h2>
    <form method="POST" action="?/password">
      {#if pw && "error" in pw}<p class="error" role="alert">{pw.error}{lockText(pw)}</p>{/if}
      {#if pw && "done" in pw}<p class="ok" role="status">{pw.done}</p>{/if}
      <label>
        {data.mustChange ? "Vorläufiges Passwort" : "Aktuelles Passwort"}
        <input type="password" name="current" required autocomplete="current-password" />
      </label>
      <label>
        Neues Passwort <small>(mindestens 8 Zeichen)</small>
        <input type="password" name="password" required minlength="8" autocomplete="new-password" />
      </label>
      <label>
        Neues Passwort wiederholen
        <input type="password" name="passwordConfirm" required minlength="8" autocomplete="new-password" />
      </label>
      <button type="submit">Passwort ändern</button>
      <p class="hint">Danach sind alle anderen Geräte abgemeldet; dieses bleibt angemeldet.</p>
    </form>
  </section>

  {#if install.possible && !data.mustChange}
    <section class="card">
      <h2>App installieren</h2>
      {#if install.possible === "prompt"}
        <button type="button" onclick={promptInstall}>Als App installieren</button>
      {:else}
        <p class="hint">In Safari unten auf Teilen tippen, dann „Zum Home-Bildschirm“. Danach die App vom Home-Bildschirm öffnen.</p>
      {/if}
      <p class="hint">Startet schneller, funktioniert offline und kann Benachrichtigungen schicken.</p>
    </section>
  {/if}

  {#if data.pushKey && !data.mustChange}
    <PushSettings publicKey={data.pushKey} />
  {/if}

  {#if data.admin && !data.mustChange}
    <section class="card">
      <h2>Admin</h2>
      <a class="button-link" href="/admin">Nutzer verwalten, Passwort zurücksetzen</a>
    </section>
  {/if}

  {#if !data.mustChange}
    <section class="card danger-zone">
      <button type="button" class="toggle" aria-expanded={deleteOpen} onclick={() => (deleteOpen = !deleteOpen)}>
        Konto löschen {deleteOpen ? "▴" : "▾"}
      </button>
      {#if deleteOpen}
        <form method="POST" action="?/delete">
          <p>Das passiert mit deinen Reisen:</p>
          <ul class="fates">
            {#each data.plan as p (p.trip_id)}
              {@const trip = data.owned.find((t) => t.id === p.trip_id)!}
              <li>
                <strong>{p.name}</strong>
                {#if p.action === "delete"}
                  <span class="gone">wird gelöscht (niemand plant mit)</span>
                {:else if trip.members.length === 1}
                  <span>geht an <strong>{p.toName}</strong></span>
                  <input type="hidden" name="to_{p.trip_id}" value={p.to} />
                {:else}
                  <label class="inline">
                    geht an
                    <select name="to_{p.trip_id}">
                      {#each trip.members as m (m.user_id)}
                        <option value={m.user_id} selected={m.user_id === p.to}>{m.username}</option>
                      {/each}
                    </select>
                  </label>
                {/if}
              </li>
            {:else}
              <li>Du hast keine eigenen Reisen.</li>
            {/each}
          </ul>
          {#if data.memberOf.length}
            <p>Bei {data.memberOf.map((t) => `„${t.name}“ von ${t.owner}`).join(", ")} planst du nicht mehr mit.</p>
          {/if}

          {#if data.blocking.length}
            <p class="error" role="alert">
              In {data.blocking.map((t) => `„${t.name}“`).join(", ")} gibt es noch Ausgaben, die du bezahlt hast oder an denen
              du beteiligt bist. Sie würden mit dem Konto verschwinden und die Abrechnung der anderen ändern. Bitte rechnet
              vorher ab und löscht oder ändert diese Ausgaben.
            </p>
          {:else}
            {#if del && "error" in del}<p class="error" role="alert">{del.error}{lockText(del)}</p>{/if}
            <label>
              Passwort zur Bestätigung
              <input type="password" name="password" required autocomplete="current-password" />
            </label>
            <label class="check">
              <input type="checkbox" name="sure" required />
              Ich will mein Konto und alles oben Genannte endgültig löschen.
            </label>
            <button type="submit" class="danger" onclick={confirmDelete}>Konto endgültig löschen</button>
          {/if}
        </form>
      {/if}
    </section>
  {/if}
</div>

<style>
  .account {
    max-width: 560px;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
  }
  header { margin-bottom: 1rem; }
  .back { color: var(--link); text-decoration: none; display: inline-block; padding: 0.5rem 0; min-height: 44px; }
  h1 { margin: 0.25rem 0 0; color: var(--heading); font-size: 1.5rem; }
  .who { color: var(--muted); font-weight: 500; font-size: 1.1rem; }
  h2 { margin: 0 0 0.75rem; font-size: 1.1rem; color: var(--heading); }
  .card {
    background: var(--surface);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow);
    padding: 1.1rem;
    margin-bottom: 1rem;
  }
  form { display: flex; flex-direction: column; gap: 0.75rem; }
  label { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.9rem; font-weight: 500; }
  label small { color: var(--muted); font-weight: 400; }
  input[type="password"], select {
    padding: 0.6rem 0.8rem;
    min-height: 44px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    font-size: 1rem;
    background: var(--bg);
    color: var(--text);
  }
  label.check { flex-direction: row; align-items: center; gap: 0.6rem; font-weight: 400; min-height: 44px; }
  label.check input { width: 22px; height: 22px; flex: none; }
  label.inline { flex-direction: row; align-items: center; gap: 0.5rem; font-weight: 400; display: inline-flex; }
  button, .button-link {
    min-height: 44px;
    padding: 0.65rem 1rem;
    background: var(--accent);
    color: var(--on-accent);
    border: none;
    border-radius: var(--radius);
    font-size: 1rem;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    text-align: center;
    display: inline-block;
  }
  button.danger { background: var(--danger); color: #fff; }
  .toggle {
    background: none;
    color: var(--danger);
    padding: 0.4rem 0;
    text-align: left;
    width: 100%;
  }
  .logout { margin-bottom: 1rem; align-items: flex-start; }
  button.secondary { background: var(--bg); color: var(--text); border: 1px solid var(--border-strong); font-weight: 500; }
  .hint { color: var(--muted); font-size: 0.85rem; margin: 0; }
  .notice { background: var(--warn-soft); border-left-color: var(--warn); border-left: 4px solid var(--accent); padding: 0.75rem 0.9rem; border-radius: var(--radius); }
  .error { background: var(--danger-soft); color: var(--danger); border-radius: var(--radius); padding: 0.6rem 0.8rem; font-size: 0.9rem; margin: 0; }
  .ok { background: var(--success-bg); color: var(--success); border-radius: var(--radius); padding: 0.6rem 0.8rem; margin: 0; font-size: 0.9rem; }
  .fates { margin: 0; padding-left: 1.1rem; display: flex; flex-direction: column; gap: 0.5rem; }
  .fates li { line-height: 1.6; }
  .gone { color: var(--danger); }
  .danger-zone p { margin: 0; }
</style>
