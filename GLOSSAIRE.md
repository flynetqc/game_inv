# Glossaire GeekShelf

Référence rapide en français de l'architecture, des vues, des modales, des routes API et du modèle de données du dépôt **GeekShelf** (`Next.js 16.2.6`, App Router, React `19.2.4`, SQLite `node:sqlite` + Supabase Cloud).

---

## 1. Vues & Pages principales

| Nom affiché dans l'interface | Fichier / Composant | Rôle |
| --- | --- | --- |
| **Accueil / Ma Collection** (`/`) | `src/app/page.js` + `src/components/CollectionManager.js` | Page principale serveur qui charge les jeux depuis SQLite (avec repli sur `games_fallback.json`), les thèmes, les mécaniques et les emplacements personnalisés, puis affiche le tableau de bord interactif. |
| **Mode Grille** | `src/components/CollectionManager.js` + `src/components/GameCard/GameCard.js` | Vue par défaut (`viewMode === 'grid'`) présentant les jeux sous forme de cartes avec couverture, note, joueurs, durée, nombre de parties, badge d'emplacement et tags. |
| **Mode Liste** | `src/components/CollectionManager.js` + `src/components/GameCard/GameCard.js` | Vue compacte horizontale (`viewMode === 'list'`) affichant une ligne par jeu avec miniature, année, métadonnées, emplacement cliquable et mots-clés. |
| **Mode Bibliothèque Physique** (`📚`) | `src/components/ShelfView/ShelfView.js` | Vue par tablette (`viewMode === 'shelf'`) regroupant uniquement les jeux ayant un `location` explicite en piles horizontales (max 4 boîtes par pile, grille 1 à 5 colonnes) avec fond flouté tiré de la couverture et aperçu au survol. |
| **Mes Défis (BG Stats)** (`🏆`) | `src/components/ChallengesView/ChallengesView.js` | Vue de suivi des défis importés depuis un export `.json` de Board Game Stats (10×10, 20×5, etc.), traitée côté client avec filtres *Tous / En cours / Complétés* et lien direct vers la fiche de chaque jeu GeekShelf. |
| **Écran d'accueil (base vide)** | `src/components/CollectionManager.js` | Écran affiché lorsque `games.length === 0`, invitant à importer sa collection BoardGameGeek. |
| **Accès privé** (`/login`) | `src/app/login/page.js` + `src/app/login/login.module.css` | Page minimale de connexion par mot de passe protégée côté serveur lorsque `SITE_PASSWORD` est défini. |
| **En-tête & Layout global** | `src/app/layout.js` + `src/components/Header/Header.js` | Enveloppe HTML globale (`lang="fr"`, `referrer: no-referrer`) affichant le logo GeekShelf (`/geekshelf-logo.png`) et le slogan en haut de toutes les pages. |
| **Garde d'accès (Proxy / Middleware)** | `src/proxy.js` | Intercepte les pages et routes `/api/*` (hors `/login`, `/api/auth/login`, `/api/auth/logout`, `/_next/`, `/favicon.ico`, `/geekshelf-logo.png`) pour vérifier le cookie de session signé si `SITE_PASSWORD` est configuré (convention Next.js 16 remplaçant `middleware.js`). |

---

## 2. Modales & Fenêtres pop-up

Toutes les modales utilisent le hook `src/hooks/useLockBodyScroll.js` et `overscroll-behavior: contain` pour empêcher le défilement de l'arrière-plan.

| Nom affiché | Fichier | Ce qu'on peut y faire |
| --- | --- | --- |
| **Fiche détaillée du jeu** | `src/components/GameDetailModal/GameDetailModal.js` | Consulter la couverture, le bandeau vert sarcelle (titre, année, note BGG, parties, badge Extension), la barre de métadonnées horizontale (joueurs, durée, lien `#ID ↗` BGG), les **Thématiques** et **Mécaniques** en 2 colonnes (bouton `+X autres` / `Réduire` après 7 mécaniques), modifier l'emplacement (champ libre ou pastilles `LocationBadge` cliquables), dissocier un code-barres UPC, gérer les mots-clés personnalisés, voir le jeu de base parent ou les **Extensions rattachées**, remettre une extension dans la boîte du jeu parent et lire la description. |
| **Emplacement physique** *(édition rapide)* | `src/components/CollectionManager.js` (`quickEditGame`) | Modifier rapidement la tablette d'un jeu depuis le badge de sa carte sans ouvrir la fiche complète, via un champ texte libre ou les pastilles `LocationBadge` existantes. |
| **Gestion de l'Organisation** | `src/components/AdminManagerModal/AdminManagerModal.js` | Administrer globalement les **Emplacements (Tablettes)** et les **Mots-Clés (Tags)** (ajouter, filtrer, renommer, supprimer, déplier la liste des jeux associés) et déclencher la sauvegarde manuelle complète vers Supabase Cloud. |
| **Scanner d'Étagère (Photo IA)** | `src/components/BarcodeScanModal/BarcodeScanModal.js` + `src/components/BarcodeScanModal/ShelfPhotoScanner.js` | Photographier ou importer plusieurs étagères successivement (compression JPEG côté client avant envoi à Gemini Flash), créer de nouveaux emplacements à la volée, valider les jeux détectés (groupés par statut : prêt, ambigu, doublon, non trouvé), ajuster la tablette par ligne de jeu, éviter les doublons stricts et enregistrer l'inventaire. |
| **Synchronisation d'inventaire (CSV / Sheet)** | `src/components/InventorySyncModal/InventorySyncModal.js` | Télécharger un modèle CSV UTF-8 (`Tablette,Nom du jeu,BGG_ID`), importer un fichier ou coller un tableau (virgule, point-virgule ou tabulation détectés automatiquement), profiter du match exact par `BGG_ID` puis du fuzzy match FR/EN, créer automatiquement les nouveaux emplacements et prévisualiser/valider par statut (*Prêt*, *Ambigu*, *Doublon*, *Non trouvé*, *Absents*). |
| **Synchroniser votre collection (BGG / CSV)** | `src/components/ImportModal/ImportModal.js` | Deux onglets : **API BGG Direct** (synchronisation `own=1` et `preordered=1` avec exclusion `prevowned`/`fortrade`, prune des jeux retirés de BGG, puis chaînage automatique par lots de 20 de `/api/bgg/fix-types` pour lier toutes les extensions sans parent) et **Fichier CSV** (import manuel d'un export collection BGG). |
| **Resynchroniser les types (Base / Extension)** | `src/components/FixTypesModal/FixTypesModal.js` | Interroger `/api/bgg/fix-types` par lots de 20 avec barre de progression et bouton d'arrêt pour corriger `item_type` (`standalone`/`expansion`) et les liens `parent_bgg_id`/`parent_name` — soit sur toute la collection (**Resynchroniser tous les types**), soit rapidement via **Lier les extensions sans parent (N)** — sans jamais toucher aux emplacements, codes-barres ni mots-clés. |

---

## 3. Composants d'interface & Vocabulaire UI

- **`LocationBadge`** (`src/components/LocationBadge/LocationBadge.js` + `.module.css`) : pastille réutilisable affichant une mini-grille **CSS Grid** dynamique à gauche du libellé d'emplacement (la case correspondant au numéro de tablette est allumée dans la couleur principale) ou une icône boîte SVG neutre pour les emplacements nommés (`Cards`, `Cube`, `Kallax`, `Bureau`, etc.).
  - Couleurs centralisées (`BOOKCASE_THEMES`) : `A` Violet (`#7C3AED`), `B` Bleu (`#2563EB`), `C` Turquoise (`#0D9488`), `D` Orange (`#EA580C`), `E` Rose (`#DB2777`), autres Gris ardoise (`#475569`).
  - Grilles centralisées (`BOOKCASE_GRIDS`) : `A` `2×3`, `B` `2×3`, `C` `2×4`, `D` `2×3` (auto-étendu si un numéro dépasse la grille, ex. `D7` → `2×4`).
  - Tailles & options : `sm` / `md`, `active`, `showEditIcon`, `iconOnly`, `onClick`.
- **`GameCard`** (`src/components/GameCard/GameCard.js` + `.module.css`) : carte d'un jeu en mode **Grille** ou ligne compacte en mode **Liste**. Affiche l'emplacement via `LocationBadge` si explicite, le badge hérité vert pour une extension rangée chez son parent, ou le bouton `+ Emplacement` / `+ Ranger` sinon.
- **`Header`** (`src/components/Header/Header.js` + `.module.css`) : barre supérieure avec le logo GeekShelf cliquable vers `/` et la phrase d'accroche.
- **Barre latérale des filtres** (`src/components/CollectionManager.js`) : filtres combinables en temps réel :
  - *Recherche* (titre et description, insensible aux accents via `stripDiacritics`),
  - *Nombre de joueurs*,
  - *Thématique*,
  - *Mécanique*,
  - *Mot-clé (Tag)*,
  - *Emplacement* (*Tous les emplacements*, *Non placé* avec compteur excluant les extensions, puis chaque tablette triée avec compteur),
  - *Type de jeu* (*Tous*, *Jeux de base*, *Extensions*),
  - Bouton *Réinitialiser les filtres*.
- **Barre d'outils principale & Menu « ⚡ Outils & Actions »** (`src/components/CollectionManager.js`) : sélecteur de vue (Grille / Liste / Bibliothèque / Mes Défis), tri (*Nom (A-Z)*, *Votre Note*, *Nombre de parties*, *Année de sortie*, *Tablette (A-Z)* — ordre naturel alphanumérique incluant l'emplacement hérité des extensions, jeux non placés en dernier, tri secondaire par titre) et menu déroulant donnant accès à : *Scanner Étagère (Photo IA)*, *Synchro Sheet*, *Organisation & Admin*, *Synchro BGG (API / CSV)* et *Resynchroniser les types (Base / Extension)*.
- **Badges d'extension — « 📦 Dans la boîte » vs tablette explicite** :
  - Si une extension (`item_type === 'expansion'`) a son propre `location` (ex. `A2`), elle affiche sa pastille `LocationBadge` `A2` et apparaît dans la tablette `A2` en Bibliothèque Physique.
  - Si elle n'a **pas** de `location` explicite mais qu'elle est reliée à un jeu de base (`parent_bgg_id`), elle affiche **`📦 Dans la boîte (C1)`** (si le parent est sur `C1`) ou **`📦 Dans la boîte (Nom du parent)`** (si le parent n'est pas encore placé), et elle est exclue du compteur *Non placé*.
  - Dans la fiche du jeu de base, la section **Extensions rattachées** liste ses extensions avec leur statut individuel (*Dans la boîte* ou tablette explicite).
- **`useLockBodyScroll`** (`src/hooks/useLockBodyScroll.js`) : hook client avec compteur de verrous qui désactive le défilement de `body` et `html` tant qu'une ou plusieurs modales sont ouvertes.

---

## 4. Routes API & Synchronisation (Backend)

Toutes les routes ci-dessous se trouvent dans `src/app/api/` et sont protégées par `src/proxy.js` lorsque `SITE_PASSWORD` est défini (sauf `/api/auth/login` et `/api/auth/logout`).

| Endpoint | Méthode | Rôle |
| --- | --- | --- |
| `/api/bgg/sync` | `POST` | Récupère la collection BGG (`own=1` et `preordered=1` avec `prevowned=0` et `trade=0`), recense/exclut explicitement `prevowned` et `fortrade`, met à jour SQLite, enrichit les premiers lots d'extensions (jusqu'à 4 lots de 20 pour rester sous 60s sur Vercel), supprime (prune) les jeux qui ne sont plus dans BGG si la réponse n'est pas vide et retourne `games`, `pendingExpansionIds` et `excludedBggIds`. |
| `/api/bgg/fix-types` | `GET` | Retourne la liste des jeux, la taille de lot (`20`), le nombre de lots et `hasToken`. |
| `/api/bgg/fix-types` | `POST` | Interroge `/xmlapi2/thing?id=...` sur un lot de max 20 IDs BGG, met à jour uniquement `item_type`, `parent_bgg_id` et `parent_name` dans SQLite (sans toucher à `location`, `barcode` ni tags), sélectionne le parent présent dans la collection parmi `parent_candidates` et renvoie `resolved`, `updated` et `parentUpdates`. |
| `/api/import` | `GET` | Retourne `{ token, username }` configurés pour préremplir la modale d'import BGG/CSV. |
| `/api/import` | `POST` | Importe un fichier CSV exporté depuis BGG (`FormData`), enrichit optionnellement via `/xmlapi2/thing` par lots de 20 si un jeton BGG est disponible, puis insère/met à jour les jeux, mécaniques et thématiques dans SQLite. |
| `/api/games/update` | `PATCH` | Met à jour `location` et/ou `barcode` (accepte `null` pour retirer un emplacement ou dissocier un code-barres) dans SQLite. |
| `/api/admin/locations` | `POST` | Ajoute un ou plusieurs emplacements personnalisés dans `settings.custom_locations` (SQLite). |
| `/api/admin/locations` | `PATCH` | Renomme globalement un emplacement (`action: 'rename'`) sur tous les jeux et dans `settings.custom_locations`. |
| `/api/admin/locations` | `DELETE` | Supprime un emplacement (`?name=...`), dissocie les jeux associés (`location = NULL`) et retire le nom de `settings.custom_locations`. |
| `/api/tags` | `GET` | Liste tous les mots-clés personnalisés (`custom_tags`) ou recherche des jeux par `?keywords=...`. |
| `/api/tags` | `POST` | Crée un mot-clé global, l'applique à un jeu (`gameId`) ou en lot (`gameIds`). |
| `/api/tags` | `PATCH` | Renomme globalement un mot-clé (`action: 'rename'`). |
| `/api/tags` | `DELETE` | Retire un mot-clé d'un jeu (`?gameId=...&tagName=...`) ou le supprime globalement (`?tagName=...`). |
| `/api/inventory/sync` | `POST` | Analyse un CSV/TSV d'inventaire (détection auto du séparateur `,`/`;`/`\t`, tolérance sur les en-têtes FR/EN, priorité match exact `BGG_ID` puis `fuzzyMatch.js`) et retourne un aperçu classé par statut (*ready*, *ambiguous*, *duplicate*, *not_found*, *missing*). |
| `/api/inventory/sync` | `PATCH` | Applique les mises à jour d'emplacements validées (et efface optionnellement `location` des jeux absents) dans SQLite et enregistre les nouveaux emplacements dans `settings.custom_locations`. |
| `/api/shelf/scan` | `POST` | Reçoit une image (base64 ou `FormData`) et un `shelfLocation`, appelle l'API Gemini Flash côté serveur (`GEMINI_API_KEY`, fallback automatique entre modèles Flash avec timeout 12s/modèle et budget 48s, `thinkingBudget: 0`), puis rapproche chaque titre détecté avec SQLite via `fuzzyMatch.js`. |
| `/api/auth/login` | `POST` | Compare le mot de passe saisi avec `process.env.SITE_PASSWORD` (hash SHA-256 + `timingSafeEqual`) et pose le cookie `HttpOnly`, `Secure` (prod), `SameSite=Lax` valable 30 jours. |
| `/api/auth/logout` | `POST` | Supprime le cookie de session `geekshelf_session` (`maxAge: 0`). |

### Modules utilitaires backend & client (`src/lib/`)

- `src/lib/db.js` : accès SQLite (`node:sqlite`, base `boardgames.db` copiée vers `/tmp/boardgames.db` sur Vercel/Lambda) avec repli lecture seule sur `src/lib/games_fallback.json`.
- `src/lib/bgg.js` : client XML API2 BoardGameGeek avec `fast-xml-parser` (`fetchBggUserCollection`, `parseBggCollectionXml`, `fetchBggDetails`, `parseBggXml`).
- `src/lib/fuzzyMatch.js` : normalisation FR/EN et correspondance approximative de titres utilisée par `/api/inventory/sync` et `/api/shelf/scan`.
- `src/lib/bgStatsParser.js` : parseur client du fichier `.json` d'export Board Game Stats (défis, filtres joueurs, exclusions de parties).
- `src/lib/auth.js` : utilitaires crypto pour `SITE_PASSWORD` et le cookie `geekshelf_session`.
- `src/lib/supabase.js` : client Supabase (`createClient`) conditionnel selon `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

---

## 5. Modèle de données & Termes techniques

### Champs principaux d'un jeu (SQLite `games` & `src/lib/games_fallback.json`)

| Champ | Où | Définition |
| --- | --- | --- |
| `id` *(alias logique `bgg_id`)* | SQLite, JSON, UI | Identifiant numérique unique BoardGameGeek du jeu (clé primaire de la table `games`). Certaines interfaces/CSV l'appellent `BGG_ID` ; dans la base GeekShelf il est stocké dans `id`. |
| `title` | SQLite, JSON | Titre principal du jeu. |
| `image_url` / `thumbnail_url` | SQLite, JSON | URLs de l'image haute résolution et de la miniature BGG. |
| `min_players` / `max_players` / `playing_time` / `year_published` | SQLite, JSON | Nombre de joueurs min/max, durée moyenne (en minutes) et année de sortie. |
| `description` | SQLite, JSON | Description complète provenant de BGG. |
| `rating` / `num_plays` | SQLite, JSON | Note personnelle BGG (`REAL`) et nombre de parties jouées (`INTEGER`). |
| `location` | SQLite, JSON, `localStorage`, Supabase | Emplacement physique explicite du jeu (ex. `"A1"`, `"C7"`, `"Cards"`), ou `null`/vide s'il n'est pas placé (ou rangé dans la boîte de son jeu de base pour une extension). |
| `barcode` | SQLite, `localStorage`, Supabase | Code-barres UPC/EAN optionnel associé à la boîte (modifiable ou dissociable avec `null`). |
| `item_type` | SQLite, JSON, `localStorage`, Supabase (`-4`) | Type réel BGG : `'standalone'` (jeu de base) ou `'expansion'` (extension). *(Note : le booléen `is_expansion` est uniquement utilisé dans la réponse JSON structurée de Gemini pour `/api/shelf/scan`.)* |
| `parent_bgg_id` | SQLite, `localStorage`, Supabase (`-4`) | ID BGG du jeu de base parent auquel une extension est rattachée (extrait des balises `<link type="boardgameexpansion" inbound="true"/>` ou en repli `boardgameintegration`). |
| `parent_name` | SQLite, `localStorage`, Supabase (`-4`) | Nom du jeu de base parent correspondant à `parent_bgg_id`. |
| `mechanics` / `themes` | SQLite (tables liées), JSON | Listes de chaînes représentant les mécaniques (`boardgamemechanic`) et catégories/thématiques (`boardgamecategory`) BGG. |
| `customTags` *(SQLite `custom_tags` / Supabase `custom_tags`)* | SQLite (tables liées), `localStorage`, Supabase | Mots-clés personnalisés attribués par l'utilisateur à un jeu. |
| `last_imported_at` | SQLite | Horodatage ISO/SQLite de la dernière importation/synchronisation du jeu. |

### Tables SQLite (`boardgames.db`)

- `games` : fiches de jeux (colonnes ci-dessus).
- `mechanics` & `game_mechanics` : dictionnaire des mécaniques et table de liaison N-N avec `games`.
- `themes` & `game_themes` : dictionnaire des thématiques et table de liaison N-N avec `games`.
- `custom_tags` & `game_custom_tags` : dictionnaire des mots-clés utilisateur et table de liaison N-N avec `games`.
- `settings` : paires clé/valeur (ex. `bgg_api_token`, `custom_locations`).

### Persistance Cloud Supabase (`game_overrides` + Realtime)

Table unique synchronisée en temps réel entre appareils (`postgres_changes`), permettant de conserver l'état durablement malgré le `/tmp/boardgames.db` éphémère sur Vercel :

| `game_id` | Contenu stocké |
| --- | --- |
| `> 0` | Surcharge d'un jeu précis (`location`, `barcode`, `custom_tags`, `updated_at`). |
| `-1` | Liste globale des emplacements personnalisés (`custom_tags` = tableau JSON de chaînes). |
| `-2` | Liste globale des mots-clés personnalisés définis (`custom_tags` = tableau JSON de chaînes). |
| `-3` | Résumé léger des défis BG Stats importés (`location` = objet JSON sérialisé). |
| `-4` | Carte compacte des types et liens parent/enfant des extensions (`location` = JSON `{ [id]: { t, p, n } }`). |
| `-5` | Liste des IDs BGG exclus/retirés lors de la dernière synchro (`Prev. Owned`, `For Trade`, absents de BGG) (`location` = tableau JSON de chaînes). |

### Clés `localStorage` (cache navigateur instantané)

- `geekshelf_game_overrides` : `{ [gameId]: { location, barcode, customTags } }`.
- `geekshelf_custom_locations` : tableau de chaînes des emplacements créés.
- `geekshelf_defined_tags` : tableau de chaînes des mots-clés globaux définis.
- `geekshelf_bgstats_challenges` : résumé JSON des défis BG Stats importés.
- `geekshelf_expansion_links` : carte `{ [id]: { t, p, n } }` des types et liens parent/enfant des extensions.
- `geekshelf_excluded_bgg_ids` : tableau JSON des IDs BGG exclus (`Prev. Owned`, `For Trade`, absents). *(Remplace l'ancienne clé `geekshelf_excluded_fortrade_ids`, encore lue en migration.)*

### Statuts de collection BGG (`/xmlapi2/collection`)

| Statut | Attribut XML | Rôle dans GeekShelf |
| --- | --- | --- |
| `own` | `own="1"` | Jeu possédé — **inclus** (sauf si `prevowned="1"` ou `fortrade="1"`). |
| `preordered` | `preordered="1"` | Jeu précommandé — **inclus** via une requête séparée (car `own=1&preordered=1` agit comme un ET logique sur l'API BGG). |
| `prevowned` | `prevowned="1"` | Jeu anciennement possédé — **exclu** via `prevowned=0`, recensé via `prevowned=1&brief=1`, rejeté au parsing et retiré par le prune automatique. |
| `fortrade` | `fortrade="1"` | Jeu à échanger — **exclu** via le paramètre API **`trade=0`** (et non `fortrade=0`), recensé via `trade=1&brief=1`, rejeté au parsing et retiré par le prune automatique. |

### Variables d'environnement (`.env.example`)

| Variable | Portée | Rôle |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Serveur | URL du projet Supabase pour la synchronisation cloud et temps réel. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client & Serveur | Clé publique anonyme Supabase. |
| `BGG_API_TOKEN` | Serveur | Jeton Bearer officiel pour interroger l'API XML2 de BoardGameGeek. |
| `BGG_USERNAME` | Serveur | Nom d'utilisateur BGG par défaut lors des synchronisations. |
| `GEMINI_API_KEY` | Serveur uniquement | Clé API Google Gemini utilisée par `/api/shelf/scan` pour lire les titres sur les photos d'étagères. |
| `SITE_PASSWORD` | Serveur uniquement | Mot de passe unique protégeant tout GeekShelf via `src/proxy.js` et `/login` (si vide en local, l'accès reste ouvert avec un avertissement console). |
