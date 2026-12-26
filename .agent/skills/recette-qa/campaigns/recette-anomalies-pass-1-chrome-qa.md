# ImageLab — Rapport d'Anomalies Recette QA (Pass 5 — Chrome Live QA (Phase 1 Vector Core · 0 P0))

- **Mis à jour :** 2026-12-25T19:55:39.596Z
- **Exécutés :** 339 / 379 (195 Pass · 18 Fail · 0 Blocked · 126 N/A · 40 To Do)
- **Statut Release Gate :** OK

## Synthèse par Page

| Page | Total | Pass | Fail | N/A | To Do | P0 Fail |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **P1 · Interface Générale, Navigation & Fenêtres** | 28 | 21 | 3 | 4 | 0 | 0 |
| **P2 · Composer : Navigation sur la Toile & Outils Principaux** | 34 | 14 | 4 | 16 | 0 | 0 |
| **P3 · Composer : Calques, Masques, 35 Modes de fusion, 45 Filtres & Effets** | 122 | 107 | 7 | 8 | 0 | 0 |
| **P4 · Composer : Pinceaux, Peinture en Relief 3D & Dessin Vectoriel** | 35 | 17 | 0 | 18 | 0 | 0 |
| **P5 · Composer : Couleurs, Scopes, Développement Photo RAW & Éclairage 3D** | 47 | 12 | 1 | 34 | 0 | 0 |
| **P6 · Générer : Création IA, Références, Variantes & Atelier Sprites 2D** | 27 | 10 | 1 | 16 | 0 | 0 |
| **P7 · Shoot : Bibliothèque Photo, Tri Clavier, Galerie Client & Pilotage Appareil Photo** | 16 | 4 | 1 | 11 | 0 | 0 |
| **P8 · Transverse : Fichiers .ilb, Exports, Historique, App Bureau, Sécurité & Parcours complets** | 25 | 5 | 1 | 19 | 0 | 0 |
| **P9 · Vecteur : Courbes, Pathfinder, Apparence, Maillages & Export SVG/PDF** | 45 | 5 | 0 | 0 | 40 | 0 |

## Échecs P0 (0)

## Autres Échecs P1 / P2 (18)

### TC-P1-002 [P1] — Bascule Clair ↔ Sombre ↔ Automatique et mémorisation après F5
- **Sources :** src/components/studio/AppBar.tsx, src/layouts/BaseLayout.astro, src/styles/global.css
- **Note :** Étape 2 OK : bascule Clair->Sombre propre et mémorisée après F5 sans flash blanc (script inline localStorage). Étape 1 ÉCHEC en mode Automatique (System) : lors d'un changement dynamique de prefers-color-scheme OS, le chrome CSS bascule mais le fond WebGL du canevas, les règles et l'icône de thème restent désynchronisés dans l'ancien thème jusqu'au rechargement.

### TC-P1-003 [P1] — Bascule complète Français ↔ Anglais sans texte coupé
- **Sources :** src/components/studio/AppBar.tsx, src/lib/i18n/fr.ts, src/lib/i18n/en.ts, src/lib/i18n/index.ts
- **Note :** Étape 2 OK à 1280x800 : barre supérieure, 7 menus (Fichier..Fenêtre), espaces Composer/Générer/Shoot et 5 presets 3D alignés sur une ligne sans coupure ni débordement. Étape 1 ÉCHEC : traduction française incomplète dans les panneaux latéraux (Lumière, Props, IA), la barre Déplacer et plusieurs sous-menus (Filtres, Fenêtre > Disposition) où de nombreux libellés restent en anglais.

### TC-P1-020 [P2] — Détachement d'une fenêtre, mise à jour en direct et réintégration sans perte
- **Sources :** src/lib/multiWindowController.ts, src/lib/multiWindowSync.ts, src/components/studio/dock/DetachedViewShell.tsx, src/components/studio/dock/DetachedPanelShell.tsx
- **Note :** La synchro live d'un coup de pinceau vers une fenêtre OS détachée et sa réintégration à la fermeture fonctionnent avec une vue jumelle (:2). ÉCHEC toutefois sur le détachement direct du document actif via Fenêtre > Disposition > Ouvrir dans une fenêtre OS (2+ docs ouverts) : la fenêtre principale affiche Mug 3D Relight sur le canevas et l'onglet actif, mais document.title, le panneau Calques et la Chronologie restent bloqués sur le document détaché (Untitled Canvas).

### TC-P2-009 [P1] — Comparaison Avant/Après par touche « \ » et par rideau glissant
- **Sources :** src/components/studio/Viewport.tsx, src/lib/webgl/compositor.ts
- **Note :** ÉCHEC : la touche "\" ne bascule pas la comparaison Avant/Après mais déclenche l'Incrustation Rubylith de masque (toast "Selected layer has no mask" observé sur Mug 3D Relight, confirmé dans Raccourcis Clavier : "Toggle Rubylith Mask Overlay : \"). Le rideau glissant Volet (RAW | LIT) fonctionne correctement au glisser.

### TC-P2-013 [P1] — Sélection cercle (Shift+M) et découpe vers un nouveau calque
- **Sources :** src/components/studio/toolVariants.ts, src/lib/selectionMask.ts
- **Note :** ÉCHEC (bug visuel sévère sur Mug 3D Relight) : Shift+M active bien l'Ellipse et "To Layer" (Calque par copier) crée un calque découpé (149×512), mais copie les cartes 3D Normales/Profondeur 1024×1024 non recadrées sur ce calque, produisant une tasse 3D miniature écrasée dans l'éclairage de la découpe. (Contrainte cercle Maj+Glisser non testable via MCP.)

### TC-P2-023 [P1] — Agrandissement de toile avec ancrage Haut-Gauche et redimensionnement proportionnel
- **Sources :** src/components/studio/CropResizeDialog.tsx, src/lib/canvasCrop.ts
- **Note :** Dans Image > Recadrage & Taille du Canevas… : (1) aucune grille d'ancrage 9 points (Haut-Gauche) dans Recadrer ni Redimensionner ; (2) bug de clamping immédiat (min=64) à chaque frappe dans W/H et Width/Height : saisir 1200 produit 64200 (invalide dans Recadrer, clampé à 16384×16384 dans Redimensionner).

### TC-P2-027 [P1] — Correcteur (J) sur un petit défaut et annulation Ctrl+Z
- **Sources :** src/lib/retouchEngine.ts, src/components/studio/options/RetouchOptions.tsx
- **Note :** Deux défauts : (1) J ne répond pas dans le workflow par défaut Composer (outil uniquement présent dans Shoot) ; (2) dans Shoot, sur Layer 1 Cactus (RGBA, calque par défaut de SOL), un clic de Spot Heal sur le bord du cactus produit des pixels bruités noir/blanc (en revanche sur calque opaque Layer 0 mur, taille [ / ] 42→47→32 px, correction d'une tache et restauration Ctrl+Z fonctionnent proprement).

### TC-P3-053 [P1] — Filtre « Tilt-Shift Lens » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** Focus Plane (0,20→0,80), Focus Band (0,08), Angle 25° et Bokeh Glow (0,86) réagissent bien (œil, 50 % et aperçu Export PNG 1,83 Mo conformes), mais deux défauts visuels majeurs sur image opaque 1024×1024 : (1) vignettage/bordure sombre semi-transparente sur les bords floutés du cadre dès 16 px et marquée à 28 px (défaut de clamp UV, visible aussi dans l'export PNG) ; (2) anneaux concentriques discrets (sous-échantillonnage) sur les contours contrastés (« SOL »).

### TC-P3-055 [P1] — Filtre « Anamorphic Halation » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** Testé sur Mug détouré RGBA et Mug+fond opaque (Intensity 1,40, Threshold 0,40–0,55, Spread 26–38 px, Anamorphic 0,90–0,96) : œil, 50 % et aperçu Export PNG (1,39/1,44 Mo) correspondent, mais deux bugs visuels nets : (1) fort sous-échantillonnage horizontal produisant 4 à 5 contours fantômes verticaux séparés dès Spread 26 px et flagrants à 38 px au lieu d'un étirement anamorphique lisse ; (2) sur calque détouré RGBA, le halo est coupé net par la silhouette alpha sans déborder sur le fond. De plus, Tint utilise un <input type="color"> natif sans saisie hex éditable.

### TC-P3-057 [P1] — Filtre « Starburst Diffraction » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** 4/6/8-Point, Threshold (0,45→0,80), Ray Length (64→120 px), Angle (35°–45°) et Prism Split (0,86) réagissent et s'alignent sur les spéculaires (œil, 50 % et aperçu Export PNG 1,40/1,58 Mo conformes), mais deux défauts visuels majeurs : (1) fort crénelage par paliers/stries fantômes parallèles et pointillés le long des rayons dès 64 px et très marqués à 120 px ; (2) sur calque détouré RGBA (Mug), toutes les pointes de diffraction sont tronquées net à la frontière alpha sans rayonner hors de la silhouette.

### TC-P3-059 [P1] — Filtre « Polygon Bokeh » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** Testé sur Mug+fond opaque et sur points blancs ponctuels sur fond sombre (Pentagon/Hexagon/Octagon/Round, Radius 16→34→48 px, Specular Boost 2,00, Edge Fringe 0,90, Rotation 0°→45°). Œil, opacité 50 % et aperçu Export PNG (1,44 Mo) correspondent, mais grave défaut de sous-échantillonnage : dès 34–48 px, les points lumineux se désagrègent en nuages clairsemés de ~30–40 points gris distincts au lieu de polygones bokeh pleins et nets, et les contours du sujet se strient en 8–10 anneaux concentriques (déjà festonnés dès 16 px).

### TC-P3-067 [P1] — Filtre « Ripple / Wave » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** Ondulations internes fluides et détourage RGBA propre, mais sur image plein cadre les UV hors bornes renvoient alpha=0 (sans clamp/miroir) en creusant des encoches transparentes en dents de scie sur les 4 bords dès 10px par défaut (très marquées à 28px) ; curseur Angle plafonné à 0°–180° (non 360°). Œil, 50% et Export PNG conformes.

### TC-P3-070 [P1] — Filtre « Fisheye / Spherize » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** Deux défauts shader nets : (1) en courbure positive (+0.55/+0.86) avec Edge Fringe > 0 (dès 0.25 par défaut), un liseré cyan saturé entoure tout le bord courbé (canal R échantillonné hors-champ à 0 avec alpha=1) ; (2) en courbure négative (-0.74), repliement/inversion géométrique sévère dans les coins et séparation RGB explosive. Œil, 50% et Export PNG conformes.

### TC-P3-085 [P1] — Filtre « Organic Silver Grain » — Vérification des réglages et de l’export
- **Sources :** src/lib/filterCatalog.ts, src/lib/webgl/filterShaders.ts, src/lib/webgl/filterRunner.ts
- **Note :** Défaut shader vérifié à 100 % zoom (Amount 0.76, Color Grain 0 vs 1) : fin à 1.5×, mais dès Grain Scale 5×–10× (max 12×) le filtre génère des blocs mosaïques carrés orthogonaux durs (cellules quantifiées en grille) au lieu d'un grain argentique organique, légèrement visibles jusque sur les noirs de SOL à 10×. Œil, 50 % et aperçu PNG conformes.

### TC-P5-043 [P1] — Ombres portées entre calques, distance de profondeur et contre-jour
- **Sources :** src/components/studio/DepthSliceGizmo.tsx, src/components/studio/inspector/RelightInspectorTab.tsx, src/lib/webgl/shaders.ts, src/lib/webgl/compositor.ts
- **Note :** Aucune ombre portée 2.5D visible ni décalage/adoucissement en modifiant Profondeur Z ou Écart Z calques : sur SOL (mur clair sans N/D, Opacité 1.0, Écart Z 1.0) comme sur Mug (fond sombre #0c0f15, Opacité 0.95, toggle Ombres portées ON vs OFF identique ; libellé Z inversé : Profondeur Z 0.22 affiche Z 0.31, 0.90 affiche Z 0.04). Côté occlusion, SSAO 1.0 + Auto-ombres 1.0 assombrissent bien la cavité et l'anse du mug (non vérifié : lumière colorée placée spéciquement entre Z sujet et Z fond).

### TC-P6-020 [P1] — Continuité visuelle des raccords chemins, herbe et eau dans le village
- **Sources :** src/lib/spriteAutotile.ts
- **Note :** Défaut visuel net observé en direct dans « 4. Cloverpatch World » (zoom 2× et 3×, vues Village et Farm, modes Forged et Template, et même avec 4×4 Grass désactivé) : toutes les tuiles intérieures des chemins de terre (place centrale du village et carrefour de la ferme) présentent des bordures pointillées brunes/vertes aux jonctions formant une grille cassée au lieu d'un sol continu. Des artefacts de coins sont aussi visibles sur les parcelles labourées (points sombres isolés aux angles extérieurs) et aux coins inférieurs des mares (empiètement d'herbe).

### TC-P7-016 [P1] — 3 prises de vue pendant Live View, arrivée en pellicule et envoi vers Composer
- **Sources :** src/components/studio/panels/TetherDeckPanel.tsx, src/components/studio/TetherLiveViewStage.tsx, src/store/tetherStore.ts, src/store/shootStore.ts, src-tauri/src/tether.rs
- **Note :** 3 prises déclenchées enchaînées pendant Live View actif (IMG_SIM_0001.JPG à IMG_SIM_0003.JPG, compteur 428 → 425 left, statut confirmé). Échec du flux pellicule : sans dossier Shoot ouvert, les clichés n'apparaissent pas dans la bande Shoot Filmstrip ni dans Grille (« Open Studio Shots (1) »), et CAPTURE SESSION reste à 0 All / 0 Picks / 0 ★3+ / 0 Rej. Ils sont empilés comme calques 1200×800 dans le document actif SOL Poster (Calques 3 → 6), donc aucun bouton « Envoyer vers Composer » n'est présent sur la 3e photo (ni dans Filmstrip, ni dans Grille, ni dans Actions du calque > Export & Reuse). Pour P7A : 2 captures supplémentaires effectuées (IMG_SIM_0004.JPG et IMG_SIM_0005.JPG, total 5 calques IMG_SIM_0001–0005 laissés en place, vue Loupe active, Live View toujours actif en arrière-plan via Stop Live View).

### TC-P8-014 [P1] — Navigation sur la frise en bas d'écran et synchronisation avec l'Historique
- **Sources :** src/components/studio/timeline/ProceduralTimelineBar.tsx, src/lib/proceduralTimeline.ts
- **Note :** Testé en direct avec 5 actions variées sur la frise (Add Paint Layer, Layer Opacity, Paint, Add Adjustment 1, Add Layer Mask). Deux écarts constatés : (1) cliquer directement sur la 2e icône (Layer Opacity) ne déplace pas l'épingle de retour et n'atténue pas les icônes futures — cela ouvre le mode d'édition inline (« Édition · Layer Opacity [Terminer] ») avec la frise toujours à 5/5 ; (2) les boutons Précédent (5/5 → 3/5), Suivant (3/5 → 4/5) et Fin (4/5 → 5/5) déplacent bien l'épingle, atténuent les icônes futures et mettent à jour Calques, mais le panneau Historique reste figé à 9/9 (« Add Layer Mask · Adjustment 1 (#9) ») sans se synchroniser.
