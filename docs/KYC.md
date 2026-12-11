# KYC Entreprise – recherche web

Le bouton **« Lancer le KYC »** (Vérification › 🏢 KYC Entreprise) vérifie sur Internet qu'une entreprise existe et
compare, champ par champ, ce que l'utilisateur a saisi avec ce que disent les sources publiques.

## Fonctionnement
1. **Recherche IA sur le web** (Claude + outil `web_search`) : annuaires marocains en priorité
   (welipro, telecontact, optimus, africabizinfo, kerix, charika…), puis toute autre source publique.
   Recherche par ICE, par RC et par nom.
2. **Scraping direct** : chaque page trouvée est téléchargée par la fonction et lue en entier
   (les extraits de recherche masquent souvent ICE / RC / capital).
3. **Extraction + comparaison** (`edge-functions/kyc-search/compare.ts`) : une seule voix par site,
   normalisation (ICE, RC, téléphone +212, capital, forme juridique, adresse…).

Résultat affiché, **sans nom de site** :

| Statut | Signification |
|---|---|
| ✔ vert | la valeur saisie est confirmée (ou ≥ 2 sites donnent la même valeur) |
| ✘ rouge | la valeur saisie est contredite, ou les sites ne sont pas d'accord entre eux |
| ● 1 source | une seule source donne cette information |
| — | aucune source ne donne cette information |

Verdict : **Entreprise existante** (≥ 2 sites), **Existence probable** (1 site), **Aucune trace**, ou
**ICE attribué à une autre entreprise** (le même ICE apparaît sous un autre nom). Les deux derniers créent,
comme avant, un incident de vigilance « En vérification ». Le dernier KYC s'affiche aussi sur la fiche client.

La liste des sites consultés est conservée dans `kyc_checks.sources` (piste d'audit), lisible uniquement
depuis le tableau de bord Supabase : le navigateur n'y a pas accès.

## Mise en service
1. **SQL** : exécuter `sql/kyc_web_search.sql` (après `sql/liliatrust_database.sql`, idempotent) sur staging puis production.
2. **Fonction** : Supabase › Edge Functions › *Deploy a new function* › nom **`kyc-search`**, avec les deux
   fichiers `index.ts` et `compare.ts` (ou CLI : copier le dossier dans `supabase/functions/kyc-search`
   puis `supabase functions deploy kyc-search`). Laisser « Verify JWT » activé.
3. **Secrets** (Edge Functions › Secrets) :
   - `ANTHROPIC_API_KEY` (obligatoire, console.anthropic.com)
   - `KYC_MODEL` (défaut `claude-sonnet-5-5`), `KYC_EXTRACT_MODEL` (défaut `claude-haiku-5-5`)
   - `KYC_DAILY_LIMIT` (défaut 30 KYC / utilisateur / 24 h), `KYC_CACHE_HOURS` (défaut 24)

## Coûts et limites
- Environ 0,05 à 0,15 $ par KYC (recherches web + lecture des pages). Un même ICE vérifié il y a moins de
  24 h est réutilisé sans frais (bouton « Relancer une recherche complète » pour forcer).
- Certains annuaires bloquent les robots : la page est alors comparée sur la base de l'extrait de recherche.
- Les conditions d'utilisation des annuaires peuvent limiter l'extraction automatique : à faire valider
  juridiquement avant un usage commercial à grande échelle. Pour une preuve opposable, la référence reste
  le registre officiel (OMPIC / directinfo).
- Loi 09-08 : anonymiser un client supprime ses KYC ; l'effacer les supprime aussi (cascade).

## Tests
`node --experimental-strip-types scripts/kyctest.mjs` (logique de comparaison, sans réseau).
