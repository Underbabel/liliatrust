# Application Android LiliaTrust Pro (APK téléchargeable)

L'application est le site `app.liliatrust.com` installé comme une application (TWA). Elle se met à jour toute seule
avec le site : l'APK ne change que si le nom, l'icône ou la clé changent.

Règles : PARTENAIRES et ADMINS uniquement (un AGENT est déconnecté avec un message). La sécurité réelle reste dans la
base (RLS), identique pour le web et l'application.

## Fichiers du dépôt
- `public/manifest.webmanifest`, `public/sw.js`, `public/icons/*` : application installable.
- `public/assetlinks.json` : empreinte de la clé de signature (copié par le build vers `/.well-known/assetlinks.json`).
- `public/download/index.html` : page de téléchargement `https://app.liliatrust.com/download/`.
- `public/download/liliatrust.apk` : l'APK (à ajouter après la création avec PWABuilder).

## Créer / mettre à jour l'APK
1. https://www.pwabuilder.com → adresse `https://app.liliatrust.com` → Start → Package for stores → Android.
2. Package ID `com.liliatrust.pro`, nom « LiliaTrust Pro », version 1.0.0 (version code 1), clé de signature : « Create new ».
3. Télécharger le zip. **Conserver `signing.keystore` et son mot de passe en lieu sûr** : sans eux, impossible de publier une mise à jour.
4. Dans le zip : renommer `app-release-signed.apk` en `liliatrust.apk` → dépôt `public/download/`.
5. Ouvrir `assetlinks.json` du zip → copier son contenu dans `public/assetlinks.json` (remplace le texte à remplacer).
6. Commit sur la branche, vérifier le Preview, fusionner dans `main`. Si l'ancien fichier s'affiche : Cloudflare → Caching → Purge Cache.
