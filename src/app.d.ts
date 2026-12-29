// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { User } from '$lib/types.js';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			user: User | null;
		}
		// interface PageData {}
		/** Ticket-Ansicht offen: ein Eintrag im Verlauf, damit „Zurück“ nur sie schließt */
		interface PageState {
			ticketView?: true;
			confirm?: true;
			/** Popup zum Anlegen oder Bearbeiten offen (EditSheet), ebenso mit eigenem Eintrag */
			editSheet?: true;
		}
		// interface Platform {}
	}
}

export { };
