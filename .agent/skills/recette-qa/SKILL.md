---
name: recette-qa
description: >-
  Système complet de recette fonctionnelle QA pour ImageLab : hiérarchie stricte à 4 niveaux
  (Grande Page → Sous-module → Outil → Feature), besoins utilisateurs traçables (BES-*),
  tests fonctionnels détaillés pas-à-pas (TC-*), schéma JSON Schema 2020-12, audit automatique
  de couverture codebase (19 outils, 35 modes de fusion, 45 filtres GPU, 16 brosses, 24 formats
  RAW, 12 dialogues) et studio HTML interactif autonome hors-ligne (recette-studio.html).
  À activer pour préparer, exécuter, enrichir ou auditer la recette QA d'ImageLab.
---

# ImageLab — Skill Recette QA (`recette-qa`)

Référentiel vivant de qualification fonctionnelle d'ImageLab, conçu pour dépasser les standards QA des grands éditeurs tout en restant 100 % local, malléable (`MIT-0`) et directement couplé au code source réel.

---

## 1. Architecture du Skill (`.agent/skills/recette-qa/`)

```text
.agent/skills/recette-qa/
├── SKILL.md                          # Ce guide opératoire
├── recette-studio.html               # Studio HTML autonome hors-ligne (double-clic file:///)
├── schema/
│   └── recette.schema.json           # JSON Schema Draft 2020-12 strict (4 niveaux + BES + TC)
├── data/
│   ├── manifest.json                 # Index des pages + portes Release Go/No-Go
│   ├── template.example.json         # Template JSON prêt à copier/éditer
│   ├── 01-shell-navigation.json      # P1 : Shell, Menus, Aide ?, Palette /, Docks, Multi-Fenêtres, DPI DnD
│   ├── 02-compose-viewport.json      # P2 : Viewport, Loupe/Main, Sélection/Smart ONNX, Recadrage, Retouche, Texte, Pixel
│   ├── 03-compose-layers-fx.json     # P3 : Calques/Dock DnD, Auto-Resample, Masques Ctrl-Clic, 35 Blends, 45 Filtres GPU, FX
│   ├── 04-compose-brushes-vector.json# P4 : Moteur Pinceau GPU, 16 Brosses, Impasto 3D, .abr/.ilbr, Pen/Shape/Pathfinder/Trace
│   ├── 05-compose-color-darkroom.json# P5 : OKLab, Scopes, Courbes, Roues 3-Voies, Camera RAW 24 Formats, Relight 3D PBR
│   ├── 06-generate-ai-sprites.json   # P6 : Settings BYOK, NB3 IA, Refs/Brand, Batch, Sprite Forge 76/97, Cloverpatch, ZIP
│   ├── 07-shoot-tether.json          # P7 : Shoot Bibliothèque/Tri/Proof ZIP & Tethering (Virtuel, CCAPI, WPD, Live View)
│   └── 08-io-history-desktop-sec.json# P8 : .ilb SHA-256, Exports 16-bit/PSD/SVG/AOV, Double Historique, Tauri, Sécu, 5 E2E
├── studio/
│   ├── styles.css                    # Design System Atelier Papier Écru / Darkroom Espresso (0 violet, 0 bordure orange)
│   └── app.js                        # Moteur client ES2023 (Arbre 4 niveaux, RTM, Éditeur JSON, Campagnes, Captures IDB)
└── scripts/
    ├── validate-recette.mjs          # Validateur schéma + traçabilité 100 % BES↔TC + couverture live codebase
    ├── build-recette-html.mjs        # Assembleur du fichier autonome recette-studio.html
    └── generate-template.mjs         # Générateur CLI de squelettes page / feature JSON
```

---

## 2. Taxonomie Stricte à 4 Niveaux & Conventions d'ID

Chaque besoin et chaque test appartient impérativement à un chemin complet :

1. **Grande Page (`P1`..`P8`)** — Workspace ou domaine transverse majeur (`shell | compose | generate | shoot | transverse`).
2. **Sous-module (`SM-<page>.<n>`)** — Bloc fonctionnel cohérent (ex. `SM-5.3` : _Développement Camera RAW 16-bit Linéaire_).
3. **Outil (`TL-<page>.<sm>.<n>`)** — Outil concret, panneau ou dialogue (ex. `TL-5.4.1` : _Outil Lumière 3D (K)_).
4. **Feature de l'outil (`FT-<page>.<sm>.<tl>.<n>`)** — Comportement précis vérifiable, portant obligatoirement :
   - `sourceFiles[]` : chemins réels vérifiés sur disque (`src/...`, `src-tauri/src/...`).
   - `automatedTests[]` (optionnel) : fichiers `src/lib/__tests__/*.test.ts` existants.
   - `coverageRefs` (optionnel) : identifiant exact couvert dans les 6 registres vivants (`tools`, `blends`, `filters`, `brushes`, `rawFormats`, `dialogs`) — **règle atomique stricte : 1 élément maximum par registre et par feature**, sans doublon, pour permettre un verdict `Pass`/`Fail`/`N/A` élément par élément.
   - `userNeeds[]` (`BES-<P>-<NNN>`) : profil utilisateur (champ JSON `persona`, distinct des 3 **Espaces de travail** `Composer · Générer · Shoot`), user story, valeur métier (`critique | haute | moyenne`) et `acceptanceCriteria[]` mesurables (`AC1..ACn`).
   - `tests[]` (`TC-<P>-<NNN>`) : reliés à ≥ 1 `BES-*` via `needIds[]`, avec `type`, `priority` (`P0..P3`), `cost` (`free | byok`), `runtime` (`both | web | tauri`), `automation` (`manual | auto-js | auto-rust | hybrid`), `preconditions[]`, `steps[]` (`{ action, expected }`), `expectedResult` et `edgeCases[]`.

---

## 3. Commandes CLI Officielles

Toujours exécuter depuis la racine du dépôt ImageLab :

```powershell
# 1. Valider la structure JSON, 100 % de traçabilité BES <-> TC, tous les chemins sourceFiles,
#    la lisibilité non-développeur (zéro jargon technique / nom de composant dans la prose testeur)
#    et 100 % de couverture des 6 registres live (19 outils, 35 blends, 45 filtres, 16 brosses, 24 RAW, 12 dialogues)
node .agent/skills/recette-qa/scripts/validate-recette.mjs

# 2. Reconstruire le studio interactif autonome recette-studio.html (zéro serveur, file:///)
node .agent/skills/recette-qa/scripts/build-recette-html.mjs

# 3. Générer un squelette JSON prêt à insérer pour une nouvelle Feature (STDOUT) ou une nouvelle Page (data/)
node .agent/skills/recette-qa/scripts/generate-template.mjs feature 4 1 1 3 "Nom de la Feature"
node .agent/skills/recette-qa/scripts/generate-template.mjs page 9 "Nom de la Grande Page" compose
```

---

## 4. Règle Anti-Dérive (Maintenance Continue du Cahier de Recette)

Dès qu'une PR ou fonctionnalité ajoute ou modifie dans ImageLab :

- un nouvel outil (`src/lib/toolRegistry.ts`),
- un mode de fusion (`src/lib/blendModes.ts`),
- un filtre GPU (`src/lib/filterCatalog.ts`),
- un préréglage de pinceau (`src/lib/brush/defaultBrushes.ts`),
- un format RAW (`src/lib/raw/rawFormats.ts`),
- un dialogue (`src/components/studio/*Dialog.tsx`),
- ou corrige un bug critique (ex. flicker impasto, chroma-key rose, isolation smudge, DnD DPI),

l'agent **DOIT** :

1. Mettre à jour le fichier `data/0X-*.json` correspondant (en ajoutant ou enrichissant les `BES-*` et `TC-*` + `coverageRefs`).
2. Lancer `node .agent/skills/recette-qa/scripts/validate-recette.mjs` et exiger **exit code 0** (`errorCount: 0`, `warnings: []`, 100 % de couverture codebase).
3. Relancer `node .agent/skills/recette-qa/scripts/build-recette-html.mjs` pour régénérer `.agent/skills/recette-qa/recette-studio.html`.

---

## 5. Portes de Décision Release (Go / No-Go)

Définies dans `data/manifest.json` et calculées en temps réel dans la vue **Traçabilité (RTM)** de `recette-studio.html` :

| Porte               | Seuil exigé                         | Bloquant Release            |
| :------------------ | :---------------------------------- | :-------------------------- |
| Échecs **P0**       | `0` échec (`maxP0Failures: 0`)      | Oui (NO-GO immédiat)        |
| Validation **P0**   | `100 %` des tests P0 passés         | Oui                         |
| Validation **P1**   | `>= 95 %` des tests P1 passés       | Oui                         |
| Besoins orphelins   | `0` besoin `BES-*` sans test `TC-*` | Oui (vérifié par CI/script) |
| Couverture codebase | `100 %` sur les 6 registres vivants | Oui (vérifié par CI/script) |

---

## 6. Utilisation du Studio HTML (`recette-studio.html`)

- **Ouvrir directement** `.agent/skills/recette-qa/recette-studio.html` par double-clic dans Edge/Chrome/Firefox (aucun serveur requis, fonctionne hors-ligne).
- **Double mode d'affichage (`Testeur | Tech`) :**
  - **Mode Testeur (par défaut)** — pensé pour déléguer la recette à des testeurs non-développeurs : badges en français simple (`Gratuit`, `Clé API requise`, `Indispensable`, `Important`), consignes visuelles sans noms de fichiers ni jargon moteur, masquage de `Sources`, `Auto`, `#tags`, identifiants techniques et de l'onglet `Éditeur & JSON`.
  - **Mode Tech (bascule en 1 clic en haut à droite ou `#mode=tech`)** — affiche l'intégralité des métadonnées développeur (`sourceFiles`, tests automatisés, `coverageRefs`, couverture codebase 151/151 et `Éditeur & JSON`).
- **Garde-fou anti-jargon :** `validate-recette.mjs` rejette automatiquement tout nom de fichier code (`.ts/.tsx/.rs`), identifiant React interne (`SettingsDialog`, `LayersPanel`, etc.), balise HTML brute ou jargon moteur (`WebGL2`, `RGBA16F`, `IndexedDB`, `BYOK`, etc.) dans la prose lue par les testeurs.
- **Navigation clavier ultra-rapide :** `/` recherche, `J`/`K` test suivant/précédent, `P` Pass, `F` Fail, `B` Bloqué, `N` N/A, `R` Reset, `?` Aide.
- **Preuves visuelles locales :** coller une capture directement avec `Ctrl+V` dans la zone de note d'un test (stockage local dans le navigateur + visionneuse plein écran).
- **Édition & Synchronisation (Mode Tech) :** créer/modifier des éléments dans l'onglet **Éditeur & JSON**, télécharger le `.json` modifié pour le replacer dans `data/`, puis exécuter `validate-recette.mjs` et `build-recette-html.mjs`.
- **Boucle de correction avec l'agent :** dans **Campagnes & Export**, cliquer **Rapport Anomalies (.md)** (même depuis le **Mode Testeur**, l'export embarque automatiquement les `sourceFiles` cachés) puis transmettre le fichier Markdown généré à l'agent pour corriger toutes les anomalies Fail/Bloquées.
