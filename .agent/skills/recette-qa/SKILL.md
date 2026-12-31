---
name: recette-qa
description: >-
  Système complet de recette fonctionnelle QA et matrice de traçabilité (RTM) pour ImageLab :
  hiérarchie stricte à 4 niveaux (Grande Page PG-* → Sous-Module SM-* → Outil TL-* → Feature FT-*),
  besoins utilisateurs (REQ-*), critères d'acceptation Gherkin (AC-*), cas de test pas-à-pas (TC-*),
  audit automatique des 6 registres vivants du codebase (30 outils, 35 modes de fusion, 45 filtres GPU,
  27 pinceaux, 24 formats RAW, 16 dialogues), workbench HTML5 Atelier Frosted Glass 100 % offline
  (recette-studio.html) et pont Git-Sync Node ESM local (serve-workbench.mjs).
  À activer pour préparer, exécuter, enrichir ou auditer la recette QA d'ImageLab.
---

# ImageLab — Skill Recette QA & Matrice RTM (`recette-qa`)

Référentiel vivant de qualification fonctionnelle d'ImageLab (Schema `2.0.0`), unifiant la rigueur de traçabilité RTM 4 niveaux (Gherkin `AC-*`, registre `BUG-*`, verdict Go/No-Go, périmètre global synchronisé, synchronisation Git JSON directe) avec le couplage live au code source ImageLab (`177/177` éléments des 6 registres) et la capture d'écran `Ctrl+V` intégrée.

---

## 1. Architecture du Skill (`.agent/skills/recette-qa/`)

```text
.agent/skills/recette-qa/
├── SKILL.md                                  # Ce guide opératoire
├── recette-studio.html                       # Workbench HTML5 autonome 100 % offline (double-clic file:///)
├── recette-index.md                          # Index Markdown Git-lisible (métriques, pages, campagne active, Go/No-Go)
├── schema/
│   └── recette.schema.json                   # JSON Schema Draft 2020-12 strict (Schema 2.0.0 : PG/SM/TL/FT/REQ/AC/TC)
├── workbench/
│   └── recette-workbench.template.html       # Template HTML5 Atelier Frosted Glass (Papier Écru & Darkroom Espresso)
├── data/
│   ├── meta.json                             # Métadonnées globales, environnements (Web/Win/macOS/Linux), personas, seuils Go/No-Go
│   ├── imagelab-recette.compiled.json        # Catalogue canonique consolidé (généré automatiquement)
│   ├── template.example.json                 # Gabarit d'exemple prêt à copier
│   └── pages/
│       ├── 01-shell-navigation.json          # PG-01 : Interface Générale, Navigation & Fenêtres
│       ├── 02-compose-viewport.json          # PG-02 : Composer : Toile, Zoom, Sélections, Recadrage, Retouche, Texte & Pixel
│       ├── 03-compose-layers-fx.json         # PG-03 : Composer : Calques, Masques, 35 Blends, 45 Filtres & Studio FX
│       ├── 04-compose-brushes-vector.json    # PG-04 : Composer : 27 Pinceaux (Aquarelle, Huile 3D, .abr) & Dessin Vectoriel
│       ├── 05-compose-color-darkroom.json    # PG-05 : Composer : Couleurs, Scopes, Courbes, 24 Formats RAW & Relight 3D
│       ├── 06-generate-ai-sprites.json       # PG-06 : Générer : IA BYOK, Références, Sprite Forge (session isolée) & Sunmill
│       ├── 07-shoot-tether.json              # PG-07 : Shoot : Bibliothèque Photo, Tri Clavier & Pilotage Boîtier
│       ├── 08-io-history-desktop-sec.json    # PG-08 : Transverse : .ilb, Studio Export, Historique, Multi-OS & 5 Parcours E2E
│       ├── 09-vector-studio.json             # PG-09 : Vecteur : Courbes, Pathfinder, Apparence, Maillages & SVG/PDF/DXF
│       ├── 10-cross-workflows-interop.json   # PG-10 : Workflows Croisés, Groupes Vectoriels & Matrice Outils × Calques
│       ├── 11-editorial-print-publishing.json# PG-11 : Édition, Mise en Page, Chemin de Fer, PDF/.ai/.idml/.indd & CMJN
│       └── 12-resilience-security-stress-a11y.json # PG-12 : Résilience, Sécurité Locale, Stress 4K/8K, Endurance & A11y
├── campaigns/
│   ├── active.json                           # Pointeur vers la campagne active
│   └── cmp-pass10-chrome-2026-12-24.json     # Campagne légère versionnée Git (résultats TC-* + anomalies BUG-*)
└── scripts/
    ├── validate-recette.mjs                  # Validateur schéma 2.0.0 + RTM 100 % + anti-jargon + 6 registres live
    ├── build-recette-html.mjs                # Compilateur recette-studio.html + compiled.json + recette-index.md (--check)
    ├── serve-workbench.mjs                   # Serveur loopback 127.0.0.1:4399 (auto-save direct vers campaigns/*.json)
    ├── sync-recette.mjs                      # Import CLI d'un snapshot JSON vers campaigns/*.json & data/pages/*.json
    └── generate-template.mjs                 # Générateur CLI de squelettes feature / page Schema 2.0.0
```

---

## 2. Taxonomie Stricte à 4 Niveaux & Conventions d'ID

1. **Grande Page (`PG-01`..`PG-99`)** — Plan fonctionnel (`shell | compose | vector | generate | shoot | editorial | transverse`).
2. **Sous-Module (`SM-XX.YY`)** — Domaine cohérent dans la page (ex. `SM-12.02` Gestion d'Erreurs & Dégradations Gracieuses).
3. **Outil / Composant (`TL-XX.YY.ZZ`)** — Outil concret, panneau, fenêtre, moteur ou flux (`kind`), relié à `sourceFiles[]`.
4. **Feature Atomique (`FT-XX.YY.ZZ.NN`)** — Capacité testable portant :
   - `sourceFiles[]` (vérifiés sur disque) + `automatedTests[]` + `coverageRefs` (règle atomique : **1 élément max par registre**).
   - `userNeeds[]` (**`REQ-*`**) : `asA` / `iWant` / `soThat`, `businessValue` (`critique | elevee | moyenne | faible`), `category`, `deliveryStatus` (`livre | partiel | cible-roadmap`).
   - `acceptanceCriteria[]` (**`AC-*`**) : Gherkin structuré `given` / `when` / `then`.
   - `tests[]` (**`TC-*`**) : `requirementIds[]`, `type`, `priority` (`P0..P3`), `cost` (`free | byok`), `automationStatus`, `audience` (`testeur-qa | tech-qa | dev-auto`), `environments[]` (`web`, `desktop-win`, `desktop-mac`, `desktop-linux`), `preconditions[]`, `steps[]` numérotées `1..N` (`{ step, action, expected }`), `expectedResult`.

---

## 3. Commandes CLI Officielles (Zéro Dépendance Python)

Toujours exécuter depuis la racine du dépôt ImageLab :

```powershell
# 1. Valider le schéma 2.0.0, la RTM 100 %, la lisibilité testeur et les 6 registres live
npm run recette:validate

# 2. Compiler recette-studio.html, imagelab-recette.compiled.json et recette-index.md
npm run recette:build

# 3. Vérifier l'absence de dérive entre sources JSON et livrables compilés (CI)
node .agent/skills/recette-qa/scripts/build-recette-html.mjs --check

# 4. Lancer le Workbench avec sauvegarde automatique directe dans les JSON Git (127.0.0.1:4399)
npm run recette:sync

# 5. Importer un snapshot JSON exporté hors-ligne vers campaigns/*.json et recompiler
node .agent/skills/recette-qa/scripts/sync-recette.mjs chemin/vers/campagne.json

# 6. Générer un squelette Schema 2.0.0 pour une nouvelle Feature ou Page
node .agent/skills/recette-qa/scripts/generate-template.mjs feature 8 2 1 7 "Nom de la Feature"
node .agent/skills/recette-qa/scripts/generate-template.mjs page 13 "Nom de la Page" transverse
```

---

## 4. Règles Qualité & Anti-Dérive

- **Couverture multi-axes sur les features critiques (`P0`/`P1`) :** associer au scénario nominal au moins un cas erreur, limite, sécurité, accessibilité ou multi-OS dès que pertinent.
- **Garde-fou anti-jargon testeur :** `validate-recette.mjs` rejette automatiquement noms de fichiers code (`.ts/.tsx/.rs`), composants React internes et jargon moteur dans les champs lus par les testeurs (`audience === 'testeur-qa'`). Placer les détails développeurs uniquement dans `technicalNotes` ou `sourceFiles`.
- **Couplage live codebase 100 % :** tout ajout dans `toolRegistry.ts`, `blendModes.ts`, `filterCatalog.ts`, `defaultBrushes.ts`, `rawFormats.ts` ou `*Dialog.tsx` impose la mise à jour de `data/pages/*.json`, suivie de `npm run recette:validate` et `npm run recette:build`.

---

## 5. Workbench Interactif (`recette-studio.html`)

- **5 vues synchronisées** avec le bandeau de **Périmètre global** (`Tout · Local 0 € · Web · App Bureau · Clé API (IA) · P0 Bloquants`) :
  1. **Recette :** Arbre 4 niveaux redimensionnable avec puces `pass✓/total`, `fail✕`, `blocked!`, barres empilées, vérification étape par étape (`✓ / ✕ / !`), bouton `Tout ✓`, collage de captures d'écran `Ctrl+V` (stockage local + visionneuse) et bouton `+ Anomalie`.
  2. **Go / No-Go :** Verdict de sortie automatique, audit live des 6 registres codebase (`177/177`), 6 KPIs, pyramide de valeur métier et barres cliquables par Grande Page.
  3. **Matrice RTM :** Tableau responsive à en-tête et colonne ID figés avec filtres multi-axes et saut direct vers chaque feature.
  4. **Anomalies (`BUG-*`) :** Registre complet pré-rempli depuis tout test en échec + bouton **`Copier Prompt ImageLab`** prêt à coller dans l'agent pour corriger la cause racine.
  5. **Exports & Campagnes :** Gestion des campagnes, exports JSON / CSV Excel UTF-8 / PV Markdown / PDF, import JSON par glisser-déposer et ajout structurel en modal.
- **Raccourcis clavier :** `/` recherche, `J`/`K` test suivant/précédent, `P` Succès, `F` Échec, `B` Bloqué, `N` N/A, `R` Non testé, `Ctrl+V` dans une zone de preuve pour coller une capture.
