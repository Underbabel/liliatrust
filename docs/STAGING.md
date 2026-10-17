# Créer l'environnement de test (staging)
1. supabase.com → New project « liliatrust-staging » (même région que la production).
2. SQL Editor : coller et exécuter `sql/liliatrust_database.sql` en entier.
3. Authentication → Providers/URL : mêmes réglages que la production (Site URL = URL de test).
4. Edge Functions : déployer les trois fonctions de `edge-functions/` (Deploy a new function → Via Editor), JWT verify activé.
5. Settings → API Keys : copier l'URL et la clé `sb_publishable_…`.
6. `cp env/.env.staging.example env/.env.staging`, remplir, puis `node build.mjs staging`.
7. Héberger `dist/index.html` sur une URL distincte (Netlify/Cloudflare Pages/GitHub Pages).
8. Créer un premier ADMIN de test (Authentication → Add user, puis ligne dans `profiles` avec role ADMIN).
Règle : tout changement SQL/fonction/écran passe d'abord par le staging, puis en production.
