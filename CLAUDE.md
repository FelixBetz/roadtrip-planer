# CLAUDE.md: Roadtrip-Planer

Regeln für dieses Projekt, zusätzlich zu Felix' allgemeinen Regeln.

## Git

- Fertige, geprüfte Änderungen (`npm run check` und `npm test` grün) gehen ohne Rückfrage direkt nach `main`:
  `git fetch origin`, Rebase auf `origin/main`, `git push origin HEAD:main`, nie mit Force. Wird der Push abgelehnt,
  noch einmal holen, rebasen, pushen (Felix, 2026-12-30).
