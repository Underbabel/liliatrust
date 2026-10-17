# Surveillance
- **Erreurs navigateur** : créer un projet gratuit sur sentry.io (JavaScript), copier le DSN dans `SENTRY_DSN=` du fichier env, rebuild. L'environnement (production/staging) est envoyé.
- **Logs Supabase** : Logs → API / Postgres / Edge Functions ; consulter après chaque mise à jour.
- **Alertes** : Supabase → Reports ; activer les e-mails d'usage.
- **Sauvegardes** : une fois par trimestre, restaurer une sauvegarde dans le projet staging et vérifier que l'application s'ouvre et que les factures sont lisibles.
- **Journal d'audit** : revue mensuelle (comptes créés, changements de rôle, tarifs).
