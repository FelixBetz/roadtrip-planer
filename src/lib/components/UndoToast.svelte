<script lang="ts">
	/** Hinweis „… gelöscht · Rückgängig“ (offerUndo); im Layout und in einem offenen EditSheet (sonst läge er dahinter) */
	import { undoState, runUndo, dismissUndo } from '$lib/undoToast.svelte.js';
</script>

{#if undoState.run}
	<div class="undo-toast" role="status">
		<span>{undoState.text}</span>
		<button type="button" class="undo-btn" onclick={runUndo}>Rückgängig</button>
		<button type="button" class="undo-x" onclick={dismissUndo} aria-label="Hinweis schließen">✕</button>
	</div>
{/if}

<style>
	.undo-toast {
		position: fixed;
		left: 50%;
		transform: translateX(-50%);
		bottom: calc(16px + env(safe-area-inset-bottom));
		z-index: 2100;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		max-width: calc(100vw - 24px);
		padding: 0.35rem 0.4rem 0.35rem 1rem;
		border-radius: var(--radius);
		background: var(--text);
		color: var(--bg);
		box-shadow: var(--shadow-lg);
		font: 0.95rem/1.3 var(--font);
	}
	/* über der Leiste unten am Handy */
	@media screen and (max-width: 760px) {
		:global(html.has-tabbar) .undo-toast {
			bottom: calc(68px + env(safe-area-inset-bottom));
		}
	}
	.undo-toast button {
		font: inherit;
		border: none;
		background: none;
		color: inherit;
		cursor: pointer;
		min-height: var(--tap);
		border-radius: var(--radius-sm);
	}
	.undo-btn {
		font-weight: 700 !important;
		padding: 0 0.8rem;
		color: color-mix(in srgb, var(--accent) 45%, var(--bg)) !important;
	}
	.undo-x {
		min-width: var(--tap);
		opacity: 0.8;
	}
	@media print {
		.undo-toast {
			display: none;
		}
	}
</style>
