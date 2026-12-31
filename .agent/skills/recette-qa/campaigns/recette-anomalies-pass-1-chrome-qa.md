# ImageLab — Rapport de Recette QA (Pass 10 — Chrome Live QA (v0.1.0 Release Candidate · P1–P11 Complet · 0 Fail))

- **Mis à jour :** 2026-12-29T16:54:08.643Z
- **Exécutés :** 453 / 453 (316 Pass · 0 Fail · 0 Blocked · 137 N/A · 0 To Do)
- **P0 exécutables :** 84 / 84 Pass (0 Fail) · **P1 exécutables :** 213 / 213 Pass
- **Statut Release Gate :** GO (0 P0 Fail · 0 P1/P2 Fail · 100 % P0/P1 Pass)

## Synthèse par Page

| Page | Total | Pass | Fail | N/A | To Do | P0 Fail |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **P1 · Interface Générale, Navigation & Fenêtres** | 29 | 25 | 0 | 4 | 0 | 0 |
| **P2 · Composer : Navigation sur la Toile & Outils Principaux** | 36 | 20 | 0 | 16 | 0 | 0 |
| **P3 · Composer : Calques, Masques, 35 Modes de fusion, 45 Filtres & Effets** | 123 | 115 | 0 | 8 | 0 | 0 |
| **P4 · Composer : Pinceaux, Peinture en Relief 3D & Dessin Vectoriel** | 46 | 28 | 0 | 18 | 0 | 0 |
| **P5 · Composer : Couleurs, Scopes, Développement Photo RAW & Éclairage 3D** | 47 | 13 | 0 | 34 | 0 | 0 |
| **P6 · Générer : Création IA, Références, Variantes & Atelier Sprites 2D** | 27 | 11 | 0 | 16 | 0 | 0 |
| **P7 · Shoot : Bibliothèque Photo, Tri Clavier, Galerie Client & Pilotage Appareil Photo** | 16 | 5 | 0 | 11 | 0 | 0 |
| **P8 · Transverse : Fichiers .ilb, Exports, Historique, App Bureau, Sécurité & Parcours complets** | 25 | 6 | 0 | 19 | 0 | 0 |
| **P9 · Vecteur : Courbes, Pathfinder, Apparence, Maillages & Export SVG/PDF** | 55 | 44 | 0 | 11 | 0 | 0 |
| **P10 · Workflows Croisés, Groupes Vectoriels & Matrice Outils × Calques** | 36 | 36 | 0 | 0 | 0 | 0 |
| **P11 · Édition, Mise en Page & Impression Pro** | 13 | 13 | 0 | 0 | 0 | 0 |

## Échecs P0 (0)

Aucun échec P0 ouvert.

## Autres Échecs P1 / P2 (0)

Toutes les 63 nouvelles fiches P2/P3/P4/P10/P11 ont été qualifiées en live dans Chrome (0 erreur console applicative) ; tous les défauts découverts pendant Pass 10 ont été corrigés et re-vérifiés.

## Correctifs Validés en Live (Pass 10 · Pré-v0.1.0)

- **Menus sous-niveaux (`Window > Workspace`, `Arrange`, `Filter`)** — Positionnement relatif au popover parent (`position: absolute`) pour corriger le décalage causé par `backdrop-filter`.
- **Barre latérale gauche / droite** — Poignée de redimensionnement déplacée dans la gouttière 8 px hors du panneau pour ne plus chevaucher la barre de défilement des Brosses.
- **Visibilité 1:1 `Ctrl+Z`** — Bascule d’œil calque / solo / groupe annulable 1:1 sans polluer la frise chronologique.
- **Huile paramétrique & Barre 1440 px (`TC-P4-045`)** — Impasto organique sans stries répétitives, raccourci `4` synchronisé et défilement auto du panneau Brosses, ajustement compact 1440 px sans troncature de `Studio`.
- **Parité Groupes Vectoriels (`TC-P10-008`, `TC-P10-010`, `TC-P10-018`)** — `Décalage de tracé`, `Vectoriser le contour`, `Décomposer l’aspect` et `Concepteur de formes (Shift+M)` fonctionnent directement sur un groupe vectoriel unique sans dégrouper manuellement, avec nettoyage des sous-groupes vides.
- **Pipette (`I`) & Panneau Couleur (`TC-P10-028`)** — `→ Fond vectoriel` et clics Récents / Nuancier / Harmonies recolorient immédiatement la forme simple sélectionnée et la feuille percée d’un groupe vectoriel avec `Ctrl+Z` propre et remise à zéro de la cible percée au changement de calque.
- **Garde-fou Texte (`TC-P10-019`)** — Bornage de `fontSize` (`6..2000 px`) et recadrage serré lors de `Create Outlines`.
