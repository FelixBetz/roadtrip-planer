<script lang="ts">
	import favicon from '$lib/assets/favicon.svg';
	// Global laden, damit die Leaflet-Karte beim ersten Mount korrekt positioniert ist.
	import 'leaflet/dist/leaflet.css';
	import { onMount } from 'svelte';
	import { updated } from '$app/state';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { net, isReadonly, checkCached, watchNetwork } from '$lib/offline.svelte.js';

	let { children } = $props();

	onMount(watchNetwork);

	afterNavigate(({ type, to }) => {
		if (to) checkCached(to.url.pathname, type === 'enter');
	});

	// Nach einem Deploy: beim nächsten Seitenwechsel die neue Version ganz laden, nie mitten in einer Eingabe
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) location.href = to.url.href;
	});

	$effect(() => {
		document.documentElement.classList.toggle('readonly', isReadonly());
	});

	const fmtStand = (ms: number) =>
		new Date(ms).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if isReadonly()}
	<div class="pwa-bar offline" role="status">
		<span>
			{net.online ? '📡 Keine Verbindung zum Server' : '📡 Offline'}{#if net.cachedAt}, Stand von {fmtStand(net.cachedAt)}{/if}.
			Bearbeiten erst wieder mit Netz; neue Ausgaben werden auf dem Gerät gemerkt.
		</span>
		{#if net.online}<button type="button" onclick={() => location.reload()}>Neu laden</button>{/if}
	</div>
{:else if updated.current}
	<div class="pwa-bar update" role="status">
		<span>✨ Neue Version verfügbar.</span>
		<button type="button" onclick={() => location.reload()}>Neu laden</button>
	</div>
{/if}

{@render children()}

<style>
	.pwa-bar {
		position: sticky;
		top: 0;
		z-index: 2000; /* über der Karte */
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.3rem 0.8rem;
		padding: 0.45rem 0.8rem;
		font: 0.85rem/1.35 system-ui, -apple-system, sans-serif;
		text-align: center;
	}
	.offline {
		background: #fef3c7;
		color: #78350f;
		border-bottom: 1px solid #fcd34d;
	}
	.update {
		background: #dbeafe;
		color: #1e3a8a;
		border-bottom: 1px solid #93c5fd;
	}
	.pwa-bar button {
		font: inherit;
		font-weight: 600;
		padding: 0.2rem 0.8rem;
		border-radius: 999px;
		border: 1px solid currentColor;
		background: #fff;
		color: inherit;
		cursor: pointer;
	}
	@media (pointer: coarse) {
		.pwa-bar button {
			min-height: 44px;
			padding: 0 1rem;
		}
	}
	/* Nur ansehen: Eingabefelder lassen sich nicht antippen (Tastatur sperrt watchNetwork).
	   Ausnahme .offline-ok: dort wird ohne Netz auf dem Gerät gemerkt (neue Ausgaben). */
	:global(html.readonly :is(input, textarea, select, label:has(input, textarea, select)):not(.offline-ok *)) {
		pointer-events: none;
	}
	:global(html.readonly :is(input, textarea, select):not(.offline-ok *)) {
		opacity: 0.65;
	}
	@media print {
		.pwa-bar {
			display: none;
		}
	}
</style>
