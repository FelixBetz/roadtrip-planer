<script lang="ts">
  import { enhance } from "$app/forms";
  import type { PageData, ActionData } from "./$types.js";
  import { readOutbox, writeOutbox, forgetUser } from "$lib/outbox.js";
  import { onMount } from "svelte";
  import { afterNavigate, goto, preloadData } from "$app/navigation";
  import { localIso, runningTripId } from "$lib/today.js";
  import { applyTheme, nextTheme, saveTheme, themeLabel, type Theme } from "$lib/theme.js";
  import Logo from "$lib/components/Logo.svelte";
  import EditSheet from "$lib/components/EditSheet.svelte";
  import { confirmClick } from "$lib/confirm.svelte.js";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  /** Popup „Neue Reise“ */
  let showCreate = $state(false);
  let newName = $state("");
  let newDesc = $state("");
  let creating = $state(false);

  let theme = $state<Theme>("auto");
  onMount(() => (theme = applyTheme()));
  // Läuft gerade eine Reise, öffnet die App beim Start gleich deren „Heute“. Nur einmal je Sitzung,
  // damit „Meine Reisen“ erreichbar bleibt (auch nach Neuladen) und es keine Schleife gibt.
  const OPENED_KEY = "roadtrip.todayOpened";
  const running = $derived(runningTripId(data.ranges, localIso(new Date())));
  afterNavigate(({ type }) => {
    if (running === null) return;
    preloadData(`/trip/${running}/today`).catch(() => {}); // auch offline verfügbar
    if (type !== "enter") return;
    try {
      if (sessionStorage.getItem(OPENED_KEY)) return;
      sessionStorage.setItem(OPENED_KEY, "1");
    } catch {
      return;
    }
    goto(`/trip/${running}/today`, { replaceState: false });
  });

  function switchTheme() {
    theme = nextTheme(theme);
    saveTheme(theme);
  }

  /** Ohne Netz erfasste Ausgaben gingen beim Abmelden verloren: vorher fragen */
  function confirmLogout(e: MouseEvent) {
    const n = readOutbox(localStorage).filter((p) => p.user === data.user.id).length;
    if (!n) return;
    const what = n === 1 ? "1 Ausgabe wartet" : `${n} Ausgaben warten`;
    confirmClick(e, {
      title: "Trotzdem abmelden?",
      text: `${what} noch auf Netz und wurde${n === 1 ? "" : "n"} noch nicht gespeichert. Beim Abmelden werden sie von diesem Gerät gelöscht.`,
      ok: "Abmelden",
      danger: true,
    }, () => writeOutbox(localStorage, forgetUser(readOutbox(localStorage), data.user.id)));
  }
</script>

<svelte:head>
  <title>Roadtrip-Planer – Meine Reisen</title>
</svelte:head>

<div class="dashboard">
  <header class="dash-header">
    <div class="dash-header-left">
      <!-- Startseite: das Logo groß neben Titel und Begrüßung -->
      <span class="brand-logo"><Logo size={64} /></span>
      <div>
        <h1>Roadtrip-Planer</h1>
        <p class="welcome">Hallo, <strong>{data.user.username}</strong></p>
      </div>
    </div>
    <div class="dash-actions">
      <button type="button" class="logout-btn" onclick={switchTheme} title="Darstellung: Automatisch (wie das System), Hell oder Dunkel">
        {themeLabel(theme)}
      </button>
      <a class="logout-btn" href="/account">Konto</a>
      <form method="POST" action="/logout">
        <button type="submit" class="logout-btn" onclick={confirmLogout}>Abmelden</button>
      </form>
    </div>
  </header>

  <section class="tours-section">
    <div class="tours-header">
      <h2>Meine Reisen</h2>
      <button class="create-btn" onclick={() => (showCreate = true)}>+ Neue Reise</button>
    </div>


    {#if data.trips.length === 0}
      <div class="empty">
        <p>Noch keine Reisen. Plane deinen ersten Roadtrip!</p>
      </div>
    {:else}
      <ul class="tour-list">
        {#each data.trips as trip (trip.id)}
          <li class="tour-card">
            <a class="tour-link" href={trip.id === running ? `/trip/${trip.id}/today` : `/trip/${trip.id}`}>
              <span class="tour-name">{trip.name}{#if trip.id === running}<span class="running">📍 läuft gerade</span>{/if}</span>
              {#if trip.description}
                <span class="tour-desc">{trip.description}</span>
              {/if}
              {#if trip.user_id !== data.user.id}
                <span class="shared">👥 geteilt von {trip.owner_name}</span>
              {/if}
              <span class="tour-date"
                >{new Date(trip.created_at).toLocaleDateString("de-DE")}</span
              >
            </a>
            {#if trip.user_id === data.user.id}
              <form
                method="POST"
                action="?/delete"
                use:enhance
                class="delete-form"
              >
                <input type="hidden" name="id" value={trip.id} />
                <button
                  type="submit"
                  class="delete-btn"
                  title="Reise löschen"
                  onclick={(e) => confirmClick(e, {
                    title: `Reise „${trip.name}“ löschen?`,
                    text: "Alle Daten werden entfernt, auch für alle, mit denen du sie geteilt hast.",
                    ok: "Löschen",
                    danger: true,
                  })}>🗑</button
                >
              </form>
            {:else}
              <form
                method="POST"
                action="?/leave"
                use:enhance
                class="delete-form"
              >
                <input type="hidden" name="id" value={trip.id} />
                <button
                  type="submit"
                  class="delete-btn"
                  title="Aus meiner Liste entfernen"
                  onclick={(e) => confirmClick(e, {
                    title: `Geteilte Reise „${trip.name}“ verlassen?`,
                    text: `Sie bleibt bei ${trip.owner_name} erhalten.`,
                    ok: "Verlassen",
                  })}>🚪</button
                >
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>


{#if showCreate}
  <EditSheet title="➕ Neue Reise" dirty={!!(newName.trim() || newDesc.trim())} onClose={() => (showCreate = false)} footer={createFooter}>
    <form
      method="POST"
      action="?/create"
      use:enhance={() => {
        creating = true;
        return async ({ result, update }) => {
          creating = false;
          // zur neuen Reise; der Eintrag des Popups im Verlauf wird dabei ersetzt
          if (result.type === "redirect") return goto(result.location, { replaceState: true });
          await update();
        };
      }}
      id="create-trip"
      class="create-form"
    >
      {#if form?.createError}
        <p class="error">{form.createError}</p>
      {/if}
      <input
        name="name"
        type="text"
        bind:value={newName}
        placeholder="Name der Reise, z.B. Ulm – Rom"
        required
        maxlength="100"
      />
      <input
        name="description"
        type="text"
        bind:value={newDesc}
        placeholder="Beschreibung (optional)"
        maxlength="300"
      />
    </form>
  </EditSheet>
{/if}

{#snippet createFooter(close: () => void)}
  <button type="button" class="foot-btn cancel" onclick={close}>Abbrechen</button>
  <button type="submit" form="create-trip" class="foot-btn primary" disabled={creating || !newName.trim()}>
    {creating ? "Erstelle…" : "Anlegen"}
  </button>
{/snippet}

<style>
  :global(*, *::before, *::after) {
    box-sizing: border-box;
  }

  .dashboard {
    max-width: 720px;
    margin: 0 auto;
    padding: 2rem 1rem;
  }

  .dash-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 2rem;
    gap: 1rem;
  }

  .dash-header-left {
    display: flex;
    align-items: center;
    gap: 0.9rem;
  }
  .brand-logo {
    display: flex;
    flex: none;
    filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.25));
  }
  .dash-header-left h1 {
    margin: 0;
    font-size: 1.9rem;
    line-height: 1.15;
    color: var(--heading);
  }
  .welcome {
    margin: 0.2rem 0 0;
    color: var(--muted);
    font-size: 0.9rem;
  }

  .dash-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .logout-btn {
    color: var(--text);
    padding: 0.5rem 1rem;
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    cursor: pointer;
    font-size: 0.9rem;
    transition: background 0.15s;
  }
  a.logout-btn {
    text-decoration: none;
    display: inline-flex;
    align-items: center;
  }
  .logout-btn:hover {
    background: var(--border);
  }

  .tours-section {
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    box-shadow: var(--shadow);
  }

  .tours-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1rem;
  }
  .tours-header h2 {
    margin: 0;
    font-size: 1.2rem;
  }

  .create-btn {
    padding: 0.45rem 1rem;
    background: var(--accent);
    color: var(--on-accent);
    border: none;
    border-radius: var(--radius);
    cursor: pointer;
    font-weight: 600;
    font-size: 0.9rem;
    transition: background 0.15s;
  }
  .create-btn:hover {
    background: var(--accent);
  }

  /* im Popup „Neue Reise“ */
  .create-form {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .create-form input {
    width: 100%;
    min-height: 44px;
    padding: 0.55rem 0.8rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 16px;
    box-sizing: border-box;
  }
  .foot-btn {
    flex: 1;
    min-height: 44px;
    border-radius: var(--radius-sm);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .foot-btn.primary {
    border: none;
    background: var(--accent);
    color: var(--on-accent);
  }
  .foot-btn.cancel {
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
  }
  .foot-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .error {
    width: 100%;
    background: var(--danger-soft);
    color: var(--danger);
    border-radius: var(--radius);
    padding: 0.5rem 0.8rem;
    font-size: 0.9rem;
    margin: 0;
  }

  .empty {
    text-align: center;
    color: var(--faint);
    padding: 2rem 0;
  }

  .tour-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .tour-card {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    transition: border-color 0.15s;
  }
  .tour-card:hover {
    border-color: var(--accent);
  }

  .tour-link {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 0.8rem 1rem;
    text-decoration: none;
    color: inherit;
    gap: 0.15rem;
  }

  .tour-name {
    font-weight: 600;
    font-size: 1rem;
  }
  .running {
    margin-left: 0.5rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--success);
  }
  .tour-desc {
    font-size: 0.85rem;
    color: var(--muted);
  }
  .shared {
    font-size: 0.78rem;
    color: var(--violet);
  }
  .tour-date {
    font-size: 0.78rem;
    color: var(--faint);
    margin-top: 0.1rem;
  }

  .delete-form {
    padding: 0.5rem;
  }
  .delete-btn {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 1.1rem;
    padding: 0.4rem;
    border-radius: var(--radius-sm);
    transition: background 0.15s;
  }
  .delete-btn:hover {
    background: var(--danger-soft);
  }

  /* ── Mobile ── */
  @media (max-width: 480px) {
    .dashboard {
      padding: 1.25rem 0.75rem;
    }

    .dash-header-left h1 {
      font-size: 1.4rem;
    }
    .brand-logo :global(svg) {
      width: 48px;
      height: 48px;
    }

    .tours-section {
      padding: 1rem;
    }

  }

  /* Touch: Knöpfe groß genug zum Tippen */
  @media (pointer: coarse) {
    .logout-btn,
    .create-btn {
      min-height: 44px;
    }
    .delete-btn {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
