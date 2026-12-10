---
name: code-style
description: >-
  Enforces Elie's exact coding style, Prettier formatting (tabs, single quotes,
  no semicolons, no trailing commas), Astro/React/TypeScript/Tauri conventions,
  Zustand selector stability, and verification gates for ImageLab.
---

# Code Style — Conventions d'Elie (ImageLab)

## 1. Formatage Prettier (strict)

- **Indentation** : tabulations (`\t`), jamais d'espaces.
- **Guillemets** : simples `'...'` en TypeScript / JS / React ; doubles `"..."` uniquement en attributs HTML/JSX.
- **Points-virgules** : **aucun** (`semi: false`).
- **Virgules finales** : **aucune** (`trailingComma: "none"`).
- **Largeur de ligne** : `printWidth: 100`.

## 2. Conventions `.astro`, `.ts`, `.tsx` & Tauri

- TypeScript strict (`extends: astro/tsconfigs/strict`, `strictNullChecks: true`).
- Types partagés exportés depuis `src/lib/types.ts`. En-tête sobre `// ModuleName` + `// ----------`.
- **SSR & Dual-Target Safety:** Ne jamais accéder à `window`, `document`, `localStorage`, ou `sessionStorage` au top-level d'un module importé par Astro SSR. Isoler tout IPC Tauri v2 (`__TAURI__`), pickers natifs, presse-papiers et storage dans `src/lib/platform.ts`.
- **Web Workers:** Utiliser `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })` avec fallback synchrone/Node propre pour les tests unitaires (`containerClient.ts`).
- **Zustand + React 19:** Ne jamais retourner de tableau ou d'objet nouvellement alloué depuis un sélecteur `useStudioStore(...)` (provoque des boucles `useSyncExternalStore`). Sélectionner la référence brute et dériver avec des helpers purs dans le rendu.
- **Appels réseau:** Centralisés dans `src/lib/aiClient.ts` via `axios` (`async/await` + `try/catch`).

## 3. Vérification obligatoire avant livraison

1. `npm run check` (`astro check` → 0 erreur, 0 warning).
2. `npm run test:unit` (`esbuild` + `node --test` → tous les tests verts, zéro appel API payant).
3. `npm run build` (`dist/` statique propre pour Caddy 2 et Tauri).
4. Audit secrets (`sk-or-v1-` / `AIza`) = 0 et audit **Zero Purple** (`purple|violet|indigo|fuchsia`) = 0 token UI.

## 4. Philosophie Open Labs (`forkthe.world` — Nécessité, Passion & Malléabilité)

- **Malléable et libre (`MIT-0`) :** écrire du code clair, découplé et facile à forker ou adapter — pas d'abstractions spéculatives ni de complexité gratuite qui n'aident aucun créateur réel.
- **Porter la friction mécanique :** assumer la rigueur des types, les cas limites et les tests automatisés pour que le créateur reste dans son flow sans craindre de casser l'existant.
- **Esprit _sparring partner_ :** si une API interne ou une architecture ajoute de la charge cognitive ou du couplage inutile, le signaler franchement et proposer une alternative plus nette avant de coder.
