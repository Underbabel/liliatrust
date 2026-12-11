# LiliaTrust Pro – projet

```
src/            front-end découpé (head, styles.css, body.html, js/00…33, tail)
build.mjs       assemble src/ → dist/index.html (production ou staging)
env/            URL + clé publishable Supabase par environnement
sql/            liliatrust_database.sql (idempotent, section 12 toujours en dernier), puis kyc_web_search.sql
edge-functions/ admin-create-user, admin-update-user, admin-disable-user, kyc-search (KYC web)
docs/           STAGING.md, WORKFLOW.md, MONITORING.md, KYC.md
scripts/        dbtest.mjs (tests SQL, PostgreSQL embarqué), kyctest.mjs + kyctest-extract.mjs (KYC)
```

## Commandes
- `node build.mjs production` → `dist/index.html` (identique à la version actuelle)
- `node build.mjs staging` → même page, bandeau orange « ENVIRONNEMENT DE TEST »

Prérequis : Node 18+. Les JS de `src/js` sont concaténés dans l'ordre des numéros : gardez le préfixe numérique.
La clé *publishable* est publique par conception ; **ne mettez jamais** `service_role` ni `sb_secret_…` dans ce dépôt.
