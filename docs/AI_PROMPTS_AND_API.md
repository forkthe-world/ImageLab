# ImageLab — Documentation des Prompts & Appels API (Nano Banana 3)

> **Références code :** [`src/lib/aiClient.ts`](../src/lib/aiClient.ts) · [`src/lib/prompts.ts`](../src/lib/prompts.ts) · [`src/lib/pricing.ts`](../src/lib/pricing.ts) · [`src/store/slices/aiSlice.ts`](../src/store/slices/aiSlice.ts)

---

## 1. Vue d'ensemble & Architecture réseau

ImageLab n'utilise **aucun serveur backend Node.js** en production : tous les appels vers **Nano Banana 3** (`google/gemini-nano-banana-3`) transitent directement depuis le navigateur (ou le WebView Tauri v2) via une façade réseau unique dans `src/lib/aiClient.ts` (`axios`, `async/await` + `try/catch`, timeout `180 000 ms`, annulation par `AbortSignal`).

### Sécurité des clés (BYOK)

Les clés API ne sont jamais commitées ni loguées :

1. **Réglages utilisateur (`SettingsDialog`)** : stockées en `localStorage` (`keyStorageMode: 'local'`) ou uniquement pour la session dans `sessionStorage` (`keyStorageMode: 'session'`).
2. **Fallback développeur local** : variables d'environnement Vite/Astro `PUBLIC_OPENROUTER_API_KEY` et `PUBLIC_GEMINI_API_KEY` (dans `.env.local`, ignoré par Git) via `getEffectiveKey(provider, settings)`.

### Flux complet d'une requête IA

```mermaid
flowchart LR
    UI["UI (AiStudioTab / RelightInspectorTab / LayersPanel)"] --> Slice["aiSlice.ts (executeAiAction / generatePbrMap / runRelightPolish)"]
    Slice --> Prep["Pré-traitement géométrique (perceptionAlign.ts : pad / aspect)"]
    Prep --> Client["aiClient.ts (runNanoBanana + resolvePrompt)"]
    Client -->|"provider: openrouter"| OR["POST openrouter.ai/api/v1/chat/completions"]
    Client -->|"provider: gemini-direct"| GD["POST generativelanguage.googleapis.com/v1beta/interactions"]
    OR --> Post["Post-traitement (unpad + autoAlign + maskComposite.ts)"]
    GD --> Post
    Post --> Stack["aiLayerStack.ts (nouveau calque au-dessus + masquage original)"]
```

---

## 2. Contrats & Endpoints HTTP

L'application effectue exactement **3 types d'appels HTTP** dans `src/lib/aiClient.ts`.

### A. OpenRouter — Génération & Édition (`runViaOpenRouter`)

- **Endpoint :** `POST https://openrouter.ai/api/v1/chat/completions`
- **Timeout :** `180 000 ms` (`signal` d'annulation supporté)
- **Headers :**
  - `Authorization: Bearer <apiKey>`
  - `Content-Type: application/json`
  - `HTTP-Referer: <window.location.origin | https://imagelab.local>`
  - `X-Title: ImageLab Studio`

#### Ordre strict des blocs dans `userContent`

Le dernier message `user` assemble les blocs dans l'ordre suivant :

1. `sourceImageDataUrl` (`image_url`) — image source (ou composite GPU pour `relight-polish`)
2. `maskImageDataUrl` (`image_url`) — masque d'édition si présent
3. `doodleImageDataUrl` (`image_url`) — croquis d'annotation si présent
4. `references[0..13]` (`image_url`) — jusqu'à **14 images de référence** activées (`r.enabled`)
5. `promptText` (`text`) — prompt final construit par `resolvePrompt(req)`

#### Payload JSON envoyé

```json
{
	"model": "google/gemini-nano-banana-3",
	"modalities": ["image", "text"],
	"messages": [
		{ "role": "user", "content": "..." },
		{
			"role": "assistant",
			"content": "...",
			"reasoning_details": ["..."]
		},
		{
			"role": "user",
			"content": [
				{ "type": "image_url", "image_url": { "url": "data:image/png;base64,..." } },
				{ "type": "text", "text": "<promptText>" }
			]
		}
	],
	"image_config": {
		"aspect_ratio": "1:1",
		"image_size": "1K",
		"background": "transparent"
	},
	"reasoning": { "effort": "minimal" },
	"seed": 42,
	"plugins": [{ "id": "web" }]
}
```

- `image_config.background = 'transparent'` n'est inclus que si `req.transparent || req.action === 'cutout'`.
- `seed` est optionnel (arrondi à l'entier).
- `plugins: [{ id: 'web' }]` est ajouté uniquement si `req.webSearch` est actif (surcharge `+$0.014`).
- **Continuité de conversation :** si `req.continueConversation` est actif (hors actions à géométrie verrouillée), les **4 derniers tours** de `doc.conversation` sont réinjectés, en conservant `reasoning_details` sur les tours `assistant`.

#### Parsing de réponse

- Images extraites depuis `res.data.choices[0].message.images[]` (`im.image_url?.url ?? im.url`). Si aucune image n'est retournée, une erreur `AiClientError('empty_output')` est levée.
- Raisonnement extrait depuis `msg.reasoning` et `msg.reasoning_details`.
- Tokens & coût lus depuis `res.data.usage` (`prompt_tokens`, `completion_tokens_details.reasoning_tokens`, `completion_tokens_details.image_tokens`, `usage.cost` ou calcul fallback via `computeUsageCostUsd`).

---

### B. OpenRouter — Vérification de clé & budget (`checkOpenRouterKey`)

- **Endpoint :** `GET https://openrouter.ai/api/v1/key`
- **Timeout :** `12 000 ms`
- **Header :** `Authorization: Bearer <apiKey>`
- **Retour (`OpenRouterBudget`) :** `label`, `limitUsd` (`limit`), `remainingUsd` (`limit_remaining`), `spendUsd` (`usage`), `resetsAt` (`limit_reset`).
- Les codes `401`/`403` lèvent `AiClientError('auth', ...)`.

---

### C. Gemini Direct — Interactions API (`runViaGeminiDirect`)

- **Endpoint :** `POST https://generativelanguage.googleapis.com/v1beta/interactions`
- **Timeout :** `180 000 ms`
- **Headers :**
  - `x-goog-api-key: <apiKey>`
  - `Content-Type: application/json`
  - `Api-Revision: 2026-05-20`
- Le nom du modèle retire le préfixe `google/` (`settings.model.replace(/^google\//, '')`).

#### Structure de `input` et `response_format`

- `input` commence par `{ type: 'text', text: promptText }`, suivi des blocs `image` (`mime_type`, `data` base64 brut sans préfixe `data:`):
  - Si `maskImageDataUrl` est fourni : l'image source reçoit `image_metadata: { reference_type: 'base_image' }` et le masque reçoit `image_metadata: { reference_type: 'mask' }`.
  - Suivent `doodleImageDataUrl` puis jusqu'à 14 `references` actives.
- `response_format` :
  - `type: 'image'`, `mime_type: req.action === 'svg_layering' ? 'image/svg+xml' : 'image/png'`
  - Dimensions custom `512..5632` : `image_size: "${customWidth}x${customHeight}"` ; sinon `aspect_ratio` + `image_size: resolution`
  - `background: 'transparent'` si `transparent || action === 'cutout'`
  - `task: 'svg_layering'` si `action === 'svg_layering'`
- `generation_config.thinking_level` : mappe `'none'` -> `'minimal'`, sinon `'minimal' | 'high'`.
- `previous_interaction_id` : dernier `interactionId` trouvé dans `doc.conversation` si `continueConversation`.
- `tools: [{ type: 'google_search' }]` si `webSearch`.

#### Parsing de réponse

Parcourt `res.data.steps[]` :

- `step.type === 'thought'` -> `reasoningText` (`step.summary`)
- `step.type === 'model_output'` -> `block.type === 'text'` et `block.type === 'image'` (si `mime_type === 'image/svg+xml'`, décodé via `atob(block.data)` dans `svgMarkup` ; sinon converti en Data URL `data:<mime>;base64,...`).

---

### D. Matrice des capacités & Gestion d'erreurs

| Capacité (`getProviderCapabilities`)                  | OpenRouter                 | Gemini Direct (`v1beta/interactions`) |
| :---------------------------------------------------- | :------------------------- | :------------------------------------ |
| Résolutions `0.5K \| 1K \| 2K \| 4K \| 8K`            | Oui                        | Oui                                   |
| Dimensions custom `W×H`                               | Non                        | Oui                                   |
| Masque binaire natif (`reference_type: 'mask'`)       | Non (préservé côté client) | Oui                                   |
| `svg_layering` natif (`image/svg+xml`)                | Non                        | Oui                                   |
| `interaction_id` stateful (`previous_interaction_id`) | Non (`reasoning_details`)  | Oui                                   |
| Max images de référence                               | 14                         | 14                                    |

**Typologie `AiClientError` :** `missing_key`, `auth` (`401`/`403`), `rate_limit` (`429`), `validation` (`400`/`422`), `aborted` (`AbortController`), `network`, `empty_output`.

---

## 3. Catalogue complet des Prompts (`src/lib/prompts.ts`)

### Enrichissement transverse (`appendBrandAndRefHints`)

Utilisé pour `generate`, `explode` et `edit` (sauf quand `isLockedGeometry` désactive références et Brand Kit) :

- **Références actives (max 14) :** ajoute `Reference mapping:\nReference 1 (<role>): <label>...`
- **Couleurs Brand Kit :** ajoute `Use exact brand colors: <name> <hex>, ...`
- **Polices Brand Kit :** ajoute `Typography preference: <font1>, <font2>.`

### Tableau récapitulatif des 14 actions (`AiActionKind`)

| Action           | Constructeur (`prompts.ts`)             | Effort par défaut             | Transparence / Alpha              | Sortie dans le document                              |
| :--------------- | :-------------------------------------- | :---------------------------- | :-------------------------------- | :--------------------------------------------------- |
| `generate`       | `buildGeneratePrompt`                   | Choix UI (`minimal` / `high`) | Optionnel (clause RGBA)           | Nouveau calque raster                                |
| `explode`        | `buildExplodePrompt`                    | Choix UI                      | Toujours `true`                   | `3..6` calques + masque l'original                   |
| `cutout`         | `buildCutoutPrompt`                     | Choix UI                      | Toujours `true`                   | Nouveau calque RGBA + masque l'original              |
| `edit`           | `buildInpaintPrompt`                    | Choix UI                      | Choix UI                          | Nouveau calque `· AI Edit` + masque l'original       |
| `upscale`        | `buildUpscalePrompt`                    | Choix UI                      | Choix UI                          | Nouveau calque `· AI Upscale` + masque l'original    |
| `normals`        | `buildPerceptionPrompt('normals')`      | `minimal`                     | Préserve alpha ou `(128,128,255)` | Stocké dans `layer.perception.normalDataUrl`         |
| `depth`          | `buildPerceptionPrompt('depth')`        | `minimal`                     | `false` (opaque)                  | Stocké dans `layer.perception.depthDataUrl`          |
| `segmentation`   | `buildPerceptionPrompt('segmentation')` | `minimal`                     | Préserve alpha ou `#000000`       | Stocké dans `layer.perception.segmentationDataUrl`   |
| `albedo`         | `buildPerceptionPrompt('albedo')`       | `high`                        | Préserve alpha source             | Nouveau calque `· AI De-Light` + masque l'original   |
| `roughness`      | `buildPerceptionPrompt('roughness')`    | `minimal`                     | `false`                           | `layer.perception.roughnessDataUrl`                  |
| `metallic`       | `buildPerceptionPrompt('metallic')`     | `minimal`                     | `false`                           | `layer.perception.metallicDataUrl`                   |
| `ao`             | `buildPerceptionPrompt('ao')`           | `minimal`                     | `false`                           | `layer.perception.aoDataUrl`                         |
| `emissive`       | `buildPerceptionPrompt('emissive')`     | `minimal`                     | `false`                           | `layer.perception.emissiveDataUrl`                   |
| `relight-polish` | `buildRelightPolishPrompt`              | `high`                        | `false`                           | Nouveau calque `NB3 Render Polish` + masque visibles |
| `svg_layering`   | Prompt brut utilisateur                 | Choix UI                      | `image/svg+xml`                   | Calques vectoriels/texte via `svgParser.ts`          |

### Détail des instructions envoyées au modèle

1. **`generate` (`buildGeneratePrompt`)**
   - Base utilisateur + indices Brand Kit / Références.
   - Si `transparent: true` : ajoute _« Isolate the subject cleanly on a completely transparent background. Output a 4-channel RGBA PNG with crisp anti-aliased alpha edges. »_

2. **`explode` (`buildExplodePrompt`)**
   - `count` borné entre `3` et `6` calques.
   - Demande **Layer 0** (fond inpainté propre sans objets ni texte) et **Layers 1..N-1** (sujets/typographie isolés sur RGBA transparent).
   - Si une image source est fournie, ajoute **Strict Geometric Registration** (zéro pan/zoom/crop/stretch entre calques) et **Mutually Exclusive Separation** (aucun doublon ni halo fantôme entre Layer 0 et les sujets).
   - Si l'image source a été paddée pour correspondre à un ratio supporté, ajoute **Outer Padding Preservation** pour garder les barres externes transparentes et intactes.

3. **`cutout` (`buildCutoutPrompt`)**
   - _« Isolate `<target>` from the provided image onto a completely transparent 4-channel RGBA PNG background. Keep the exact pixel position, scale, lighting, and edge detail untouched. »_ (+ clause padding si nécessaire).

4. **`edit` (`buildInpaintPrompt`)**
   - Base + Brand Kit / Références.
   - Si `maskImageDataUrl` : indique d'éditer uniquement les zones blanches du masque et de garder le noir inchangé. Sur OpenRouter, `maskComposite.ts` ré-applique ensuite une **préservation byte-à-byte** côté client sur tous les pixels où le masque vaut `0`.
   - Si `doodleImageDataUrl` : indique de suivre l'annotation visuelle sans dessiner l'encre du croquis dans le rendu final.

5. **`upscale` (`buildUpscalePrompt`)**
   - Demande un upscale net au palier choisi (`0.5K` à `8K`) en préservant composition, couleurs, typographie, silhouette et canal alpha.

6. **Cartes de perception & PBR (`buildPerceptionPrompt`)**
   Toutes partagent la clause `registrationClause` (_« Preserve the exact pixel-for-pixel composition, camera framing, alignment, and scale... »_) et la clause padding optionnelle :
   - **`normals`** : carte de normales OpenGL repère main droite (`+X` droite en R, `+Y` haut en G, `+Z` vers caméra en B, normalisée). Si opaque, impose un fond opaque ; si alpha, impose un fond neutre `(128, 128, 255)` transparent.
   - **`depth`** : profondeur métrique continue sans banding (blanc = proche, `#000000` = lointain).
   - **`segmentation`** : carte d'IDs par instance en couleurs RGB plates, uniformes et **non-antialiasées**.
   - **`albedo` (AI De-Light)** : ré-éclaire la photo sous un softbox overcast 360° sans ombre, supprime toutes les ombres portées, points chauds de lampes, reflets miroir/spéculaires, tout en préservant les matériaux réellement sombres (cuir noir, cheveux foncés).
   - **`roughness`** : niveaux de gris linéaires (`#000000` = miroir/verre/céramique polie, gris moyen = satin, `#ffffff` = tissu/peau/pierre mate).
   - **`metallic`** : masque linéaire (`#000000` = diélectrique, `#ffffff` = métal conducteur nu).
   - **`ao`** : Ambient Occlusion cuite (`#ffffff` exposé, sombre dans les plis et contacts).
   - **`emissive`** : tout non-lumineux en `#000000`, uniquement les sources auto-émissives en couleur d'émission.

7. **`relight-polish` (`summarizeRelightLights` + `buildRelightPolishPrompt`)**
   - `summarizeRelightLights` convertit les lumières 3D actives du document en description spatiale (ex. `Warm Key (point at top-right, Z=0.62, color #ffb454, intensity 2.1)`).
   - Reçoit en entrée principale le composite GPU relit, et en `Reference 1` (si disponible) la photo originale non relite pour verrouiller l'identité, la peau et la texture.
   - Demande d'effacer les ombres/reflets résiduels d'origine et de synthétiser des ombres portées cohérentes, des ombres de contact et une illumination globale multi-rebonds.

### Presets intégrés dans l'interface

- **`PROMPT_PRESETS`** ([`AiStudioTab.tsx`](../src/components/studio/inspector/AiStudioTab.tsx)) :
  - _Product RGBA_ (`generate`) : `Studio product shot of a matte brushed-aluminum espresso maker, crisp rim lighting`
  - _3-Layer Poster_ (`explode`) : `Minimalist Swiss poster with warm travertine wall, botanical fern, and bold title "TERRA"`
  - _Isometric Diorama_ (`generate`) : `Isometric architectural clay & warm wood studio room cutaway on clean backdrop`
  - _Brand Recolor_ (`edit`) : `Recolor the selected subject using the pinned Brand Kit HEX palette, keeping lighting intact`
- **Boutons rapides** ([`LayersPanel.tsx`](../src/components/studio/LayersPanel.tsx)) :
  - _Explode_ : `Decompose this image into cleanly separated background and foreground layers.` (`layerCount: 3`)
  - _Cutout_ : `the main foreground subject`

---

## 4. Pipeline géométrique & Calques non-destructifs

1. **Verrouillage géométrique (`isLockedGeometry`) :** pour `normals`, `depth`, `segmentation`, `explode` depuis source et `cutout` depuis source, `aiSlice.ts` force `webSearch: false`, vide `references` et `conversation`, et omet `brandKit` pour éviter toute dérive stylistique ou recadrage.
2. **Pad / Unpad / Auto-alignement (`perceptionAlign.ts`) :** si l'image source a un ratio libre non standard, `preparePerceptionSource` / `prepareAlignedSource` l'encadre sur l'aspect ratio NB3 le plus proche ; au retour, `unpadPerceptionResult` / `unpadImageResult` recadre au format exact puis `autoAlignPerceptionMap` / `autoAlignImageToSource` estime et corrige tout micro-décalage sub-pixel.
3. **Empilement non-destructif (`aiLayerStack.ts`) :** `albedo` (AI De-Light), `relight-polish`, `edit`, `upscale`, `cutout` et `explode` créent de nouveaux calques au-dessus de la source et passent automatiquement le ou les calques d'origine en `visible: false`.

---

## 5. Tarification & Estimation des coûts (`src/lib/pricing.ts`)

Les estimations affichées avant exécution (`estimateRequestCost`) et le suivi réel (`usageLedger`, `sessionSpendUsd`) reposent sur les constantes suivantes :

- **Tokens prompt :** `$1.50 / 1M tokens`
- **Tokens texte / raisonnement :** `$7.50 / 1M tokens`
- **Tokens image générée :** `$30.00 / 1M tokens`
- **Surcharge Google Search :** `+$0.014` par requête si activé

| Palier | Bord long de référence | Tokens image / sortie | Coût image seul (1 calque) |
| :----- | :--------------------- | :-------------------- | :------------------------- |
| `0.5K` | `512 px`               | `560`                 | `~$0.0168`                 |
| `1K`   | `1024 px`              | `1 120`               | `~$0.0336`                 |
| `2K`   | `2048 px`              | `2 240`               | `~$0.0672`                 |
| `4K`   | `4096 px`              | `3 760`               | `~$0.1128`                 |
| `8K`   | `8192 px`              | `11 340`              | `~$0.3402`                 |

- **Effort de raisonnement estimé (`REASONING_TOKENS_BY_EFFORT`) :** `none` = `0`, `minimal` = `220` tokens (`~$0.0017`), `high` = `1 800` tokens (`~$0.0135`), doublé pour les opérations multi-calques (`explode`).
