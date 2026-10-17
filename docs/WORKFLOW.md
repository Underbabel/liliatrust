# Flux de travail
1. Modifier `src/…` (et `sql/…` si besoin) dans une branche Git.
2. `node build.mjs staging` → tester sur le projet de test.
3. Merge dans `main` → `node build.mjs production` → déployer `dist/index.html`.
4. SQL : exécuter d'abord sur staging, puis sur production (script idempotent).
5. Sauvegarde avant chaque mise en production : export du SQL + backup Supabase.
Branches conseillées : `main` (production), `staging`, `feature/…`.
