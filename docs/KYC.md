# KYC Entreprise – recherche web

Le bouton **« Lancer le KYC »** (Vérification › 🏢 KYC Entreprise) vérifie sur Internet qu'une entreprise existe et
compare 6 informations : **ICE, RC, capital, forme juridique, téléphone, année de création**.

## Deux modes (choisis par les secrets présents)
| Mode | Secret | Coût | Fonctionnement |
|---|---|---|---|
| **Gratuit** | `TAVILY_API_KEY` | 1 000 crédits / mois offerts par Tavily, 3 crédits par KYC (≈ 330 KYC / mois) | recherche Tavily (par ICE, par nom + RC, puis dans les annuaires), lecture des pages (texte fourni par Tavily ou page téléchargée directement), extraction par règles fixes (`extract.ts`) |
| IA (optionnel) | `ANTHROPIC_API_KEY` | ≈ 0,05 à 0,15 $ par KYC | recherche Claude + lecture des pages + extraction IA ; prioritaire si la clé existe |

Annuaires interrogés en priorité : welipro, telecontact, optimus, africabizinfo, kerix, charika.
Comparaison (`compare.ts`) : une seule voix par site, normalisation (ICE, RC, téléphone +212, capital, forme juridique).
Le nom de l'entreprise sert uniquement à confirmer qu'il s'agit bien de la même société.

Résultat affiché, **sans nom de site** :

| Statut | Signification |
|---|---|
| ✔ vert | la valeur saisie est confirmée (ou ≥ 2 sites donnent la même valeur) |
| ✘ rouge | la valeur saisie est contredite, ou les sites ne sont pas d'accord entre eux |
| ● 1 source | une seule source donne cette information |
| — | aucune source ne donne cette information |

Verdict : **Entreprise existante** (≥ 2 sites), **Existence probable** (1 site), **Aucune trace**, ou
**ICE attribué à une autre entreprise**. Les deux derniers créent un incident de vigilance « En vérification ».
Le dernier KYC s'affiche aussi sur la fiche client. La liste des sites consultés est conservée dans
`kyc_checks.sources` (piste d'audit), lisible uniquement depuis le tableau de bord Supabase.

## Mise en service
1. **SQL** : exécuter `sql/kyc_web_search.sql` (après `sql/liliatrust_database.sql`, idempotent).
2. **Fonction** : Supabase › Edge Functions › *Deploy a new function* › nom **`kyc-search`** :
   coller la version « un seul fichier » (`index.ts` fusionné), ou déployer les 3 fichiers
   `index.ts`, `compare.ts`, `extract.ts` avec la CLI. Laisser « Verify JWT » activé.
3. **Secrets** : `TAVILY_API_KEY` (compte gratuit sur tavily.com, clé `tvly-…`).
   Optionnels : `KYC_DAILY_LIMIT` (défaut 30 / utilisateur / 24 h), `KYC_CACHE_HOURS` (défaut 24),
   `ANTHROPIC_API_KEY` pour passer en mode IA.

## Limites
- Mode gratuit : les règles lisent les fiches de type « RC 206367 Casablanca », « ICE … », « Capital … ».
  Un annuaire qui masque l'ICE/RC (abonnement payant) ne compte que pour les champs visibles.
- Un même ICE vérifié il y a moins de 24 h est réutilisé sans consommer de crédit.
- Les conditions d'utilisation des annuaires peuvent limiter l'extraction automatique ; pour une preuve
  opposable, la référence reste le registre officiel (OMPIC / directinfo).
- Loi 09-08 : anonymiser ou effacer un client supprime ses KYC.

## Tests
`node --experimental-strip-types scripts/kyctest.mjs` (comparaison) et
`node --experimental-strip-types scripts/kyctest-extract.mjs` (règles d'extraction). Sans réseau.
