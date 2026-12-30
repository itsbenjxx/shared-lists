# SharedLists — Listes Partagées

Application mobile **offline-first** de listes partagées pour **Android** et **iOS**. Les listes restent consultables et modifiables sans réseau ; les changements sont synchronisés au retour de la connexion.

## Fonctionnalités

- Inscription et connexion par email et mot de passe
- Création de listes, ajout, cochage et retrait d'articles
- Invitation d'un utilisateur déjà inscrit, avec un rôle
- Synchronisation en arrière-plan avec indicateur d'état, et « tirer pour rafraîchir »

| Rôle | Consulter | Modifier les articles | Gérer les membres et supprimer la liste |
| :--- | :---: | :---: | :---: |
| Propriétaire | ✅ | ✅ | ✅ |
| Éditeur | ✅ | ✅ | ❌ |
| Lecteur | ✅ | ❌ | ❌ |

L'invitation nécessite une connexion. La déconnexion efface les données locales : l'application tente d'abord d'envoyer les changements en attente, mais **ceux qui n'ont pas pu partir (hors ligne, par exemple) sont perdus**.

## Stack

- **Mobile :** Expo SDK 58, React Native, Expo Router, TypeScript
- **Stockage local :** `expo-sqlite`
- **Backend :** Supabase Cloud (PostgreSQL, Auth, Realtime, Row-Level Security), sans Docker
- **État et validation :** `zustand`, `zod`
- **Qualité :** Jest (`jest-expo`), ESLint, Prettier, GitHub Actions

## Architecture

SQLite est la source de vérité de l'interface. Une modification est écrite localement et ajoutée à une file d'attente (`outbox`), que le moteur de synchronisation envoie au serveur avant de récupérer les changements distants.

```text
Écrans ──► SQLite (données + outbox) ◄──► SyncEngine ◄──► Interfaces API ◄──► Supabase
```

- Les opérations envoyées sont idempotentes : un nouvel envoi ne crée pas de doublon.
- Les suppressions sont logiques (`deleted_at`).
- Une ligne distante n'écrase jamais une ligne dont une modification locale est encore en attente.
- Le SDK Supabase est confiné à `src/services/api/supabase/`, pour pouvoir brancher un autre backend.

```text
app/                  Écrans et navigation (Expo Router)
src/
├── components/       Composants d'interface
├── core/             Configuration, thème, validation, composition (bootstrap.ts)
├── db/               Schéma SQLite, migrations locales, repositories, outbox
├── services/
│   ├── api/          Interfaces et adaptateur Supabase
│   ├── session/      Cycle de vie des données d'un utilisateur
│   └── sync/         Moteur et coordinateur de synchronisation
└── store/            État (Zustand)
supabase/migrations/  Schéma PostgreSQL, politiques RLS et privilèges
```

## Installation

### Prérequis

- Node.js 22 (version utilisée en CI) et npm
- Un projet [Supabase](https://supabase.com) (l'offre gratuite suffit)
- Un téléphone ou un émulateur Android / simulateur iOS

### 1. Dépendances

```bash
npm install
```

### 2. Variables d'environnement

```bash
cp .env.example .env
```

Renseignez les valeurs publiques de votre projet Supabase (*Project Settings → API*) :

```env
EXPO_PUBLIC_SUPABASE_URL=https://votre-projet.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=votre_cle_anon_publique
```

> N'utilisez jamais la clé `service_role` dans l'application et ne commitez pas `.env`.

### 3. Base de données

```bash
npx supabase login
npx supabase link --project-ref VOTRE_PROJECT_REF
npx supabase db push
```

Sans la CLI, exécutez les fichiers de `supabase/migrations/` dans l'ordre chronologique de leur nom, dans le *SQL Editor* de Supabase.

### 4. Confirmation par email

Si la confirmation par email est activée, ajoutez l'URL de retour dans *Authentication → URL Configuration → Redirect URLs* :

- `sharedlists://auth/callback` pour les builds de l'application ;
- avec Expo Go, l'URL est de la forme `exp://<adresse>/--/auth/callback`.

Le lien de confirmation doit être ouvert sur l'appareil qui a servi à l'inscription.

### 5. Lancement

```bash
npx expo start        # development build (expo-dev-client)
npx expo start --go   # Expo Go
```

La version web n'est pas prise en charge (`app.json` ne déclare que `ios` et `android`).

## Commandes

| Commande | Description |
| :--- | :--- |
| `npm start` | Serveur de développement |
| `npm test` | Tests (Jest) |
| `npm run typecheck` | Vérification des types |
| `npm run lint` | ESLint |
| `npm run format` | Formatage Prettier |

Les tests SQL s'exécutent sur `node:sqlite` et la synchronisation multi-appareils sur un serveur simulé en mémoire : aucun projet Supabase n'est nécessaire. Les migrations PostgreSQL sont seulement vérifiées statiquement.

## Builds et CI/CD

Les builds passent par [EAS](https://docs.expo.dev/build/introduction/), avec les profils de `eas.json` :

```bash
npx eas-cli@latest build --profile preview --platform=android
```

- `preview` produit une application autonome, installable directement ; c'est le bon moyen de tester le mode hors ligne.
- `.env` n'est pas envoyé à EAS : définissez les deux variables `EXPO_PUBLIC_*` dans les environnements EAS (`development`, `preview`, `production`).
- Sur un appareil iOS, la distribution interne requiert un compte Apple Developer payant.
- Pour un fork, remplacez `owner`, `extra.eas.projectId` et les identifiants d'application dans `app.json`.

GitHub Actions :

- **CI** (`ci.yml`), sur les pull requests et `main` : lint, Prettier, types, tests et export du bundle Android et iOS.
- **EAS Build** (`build.yml`), sur un tag `v*` (APK Android `preview`) ou à la demande. Requiert le secret `EXPO_TOKEN`.

## Contribuer

Les conventions du projet (TDD, architecture, sécurité, règles de migration) sont décrites dans [`CLAUDE.md`](CLAUDE.md). Deux points à retenir :

- ne jamais modifier une migration appliquée, en créer une nouvelle ;
- toute nouvelle table doit avoir des politiques RLS **et** des `GRANT` explicites.
