# ImageLab — Studio Créatif Local-First — Cahier de Recette & Matrice RTM

> **Campagne :** Recette Release Candidate Alpha 0.1.0 (Web + Desktop Windows / macOS / Linux) | **Version :** `Alpha 0.1.0` | **Mise à jour :** `2026-12-30`
> **Workbench Interactif (100 % Offline) :** Ouvrir [recette-studio.html](./recette-studio.html) directement dans votre navigateur (ou lancer `npm run recette:sync` pour sauvegarder chaque clic dans les JSON Git).
> **Source JSON Canonique :** [imagelab-recette.compiled.json](./data/imagelab-recette.compiled.json)
> **Campagnes versionnées Git :** `.agent/skills/recette-qa/campaigns/*.json`

## Synthèse Quantitative de Couverture

| Métrique | Total |
| :--- | ---: |
| Grandes Pages (`PG-*`) | **12** |
| Sous-Modules (`SM-*`) | **50** |
| Outils / Composants (`TL-*`) | **135** |
| Features Atomiques (`FT-*`) | **477** |
| Besoins Utilisateurs (`REQ-*`) | **478** |
| Critères Gherkin (`AC-*`) | **967** |
| Cas de Test Fonctionnels (`TC-*`) | **492** |
| Étapes de Vérification Pas-à-Pas | **832** |

## Avancement de la Campagne Active

- **Campagne :** `cmp-pass10-chrome-2026-12-24` — **Pass 10 — Chrome Live QA (v0.1.0 Release Candidate · P1–P11 Complet · 0 Fail)** (Build : `Alpha 0.1.0`)
- **Exécution :** **453 / 492** tests exécutés (`pass`: **316** · `fail`: **0** · `blocked`: **0** · `skipped`: **137**)
- **Anomalies suivies :** **0** au total (**0** ouvertes)

## Couverture Automatique du Codebase (6 Registres Live)

| Registre | Couvert | Total | Statut |
| :--- | ---: | ---: | :--- |
| `tools` | 31 | 31 | 100 % OK |
| `blends` | 35 | 35 | 100 % OK |
| `filters` | 45 | 45 | 100 % OK |
| `brushes` | 27 | 27 | 100 % OK |
| `rawFormats` | 24 | 24 | 100 % OK |
| `dialogs` | 18 | 18 | 100 % OK |

## Cartographie des Grandes Pages

| ID | Grande Page | Plan | Sous-Modules | Outils | Features | Besoins (`REQ`) | Tests (`TC`) |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| `PG-01` | **Interface Générale, Navigation & Fenêtres** | `shell` | 3 | 8 | 29 | 29 | 29 |
| `PG-02` | **Composer : Navigation sur la Toile & Outils Principaux** | `compose` | 3 | 16 | 38 | 38 | 38 |
| `PG-03` | **Composer : Calques, Masques, 35 Modes de fusion, 45 Filtres & Effets** | `compose` | 5 | 20 | 123 | 123 | 123 |
| `PG-04` | **Composer : Pinceaux, Peinture en Relief 3D & Dessin Vectoriel** | `compose` | 3 | 14 | 46 | 46 | 48 |
| `PG-05` | **Composer : Couleurs, Scopes, Développement Photo RAW & Éclairage 3D** | `compose` | 4 | 9 | 47 | 47 | 47 |
| `PG-06` | **Générer : Création IA, Références, Variantes & Atelier Sprites 2D** | `generate` | 4 | 7 | 28 | 28 | 29 |
| `PG-07` | **Shoot : Bibliothèque Photo, Tri Clavier, Galerie Client & Pilotage Appareil Photo** | `shoot` | 2 | 5 | 16 | 16 | 16 |
| `PG-08` | **Transverse : Fichiers .ilb, Exports, Historique, App Bureau, Sécurité & Parcours complets** | `transverse` | 5 | 7 | 27 | 28 | 35 |
| `PG-09` | **Vecteur : Courbes, Pathfinder, Apparence, Maillages & Export SVG/PDF** | `vector` | 6 | 14 | 56 | 56 | 56 |
| `PG-10` | **Workflows Croisés, Groupes Vectoriels & Matrice Outils × Calques** | `transverse` | 6 | 12 | 36 | 36 | 36 |
| `PG-11` | **Édition, Mise en Page & Impression Pro** | `editorial` | 5 | 15 | 16 | 16 | 19 |
| `PG-12` | **Transverse : Résilience, Sécurité Locale, Stress Graphique, Endurance & Accessibilité** | `transverse` | 4 | 8 | 15 | 15 | 16 |

## Critères Go / No-Go

- **Tests P0 (Bloquants) :** `100%` de réussite obligatoire
- **Tests P1 (Critiques) :** `>= 95%` de réussite
- **Anomalies Bloquantes / Critiques ouvertes :** `0` / `0` maximum
- **Couverture codebase 6 registres :** `100 %` obligatoire

---
*Généré automatiquement par `.agent/skills/recette-qa/scripts/build-recette-html.mjs`. Ne pas éditer manuellement.*
