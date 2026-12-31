# Contributing to ImageLab

ImageLab is built in the open under **[MIT-0](LICENSE)** as part of **Open Labs** ([forkthe.world](https://forkthe.world)). Bug fixes, shader work, format parsers, brush physics, translations, documentation, and thoughtful forks are all welcome.

Before diving in, skim [docs/MANIFESTO.md](docs/MANIFESTO.md) and [AGENTS.md](AGENTS.md) — they explain _why_ ImageLab makes the trade-offs it makes.

---

## Quick Setup

Requires **Node.js 22+** (and the **Rust toolchain** only if you modify `src-tauri/`).

```sh
git clone https://github.com/forkthe-world/ImageLab.git
cd ImageLab
npm install
npm run dev        # Studio dev server at http://localhost:4329
```

For the native desktop shell:

```sh
npm run tauri:dev
```

---

## Architectural Guardrails

ImageLab moves fast because a few boundaries stay strict:

1. **Imperative GPU Viewport:** Never render live raster layers, masks, brush previews, perception maps, or 3D light gizmos as React DOM or SVG nodes during interactive dragging. React owns UI chrome only; the canvas runs imperatively via `ImageLabCompositor` (WebGL2 GLSL ES 3.00 with Canvas2D fallback) inside `requestAnimationFrame`.
2. **Local-First & Zero Lock-In:** Never introduce accounts, login walls, subscriptions, telemetry, or required backend servers. Production web builds are pure static files served by Caddy 2.
3. **Byte-Preserving Masks & BYOK Safety:** Unmasked pixels (`mask === 0`) must remain bit-identical across masked composites. Never hardcode, log, or commit API keys (`sk-or-v1-...`, `AIza...`). Always sanitize external or imported SVG markup.
4. **Design System Discipline:** Warm Papier Écru light mode (default) and Darkroom Espresso dark mode share a single Burnished Copper accent (`#c4681e`). Keep chrome terse (no gratuitous explainer copy inside studio panels) and never introduce purple/violet tokens into the studio UI.
5. **9-Locale i18n Parity:** Wrap all new user-facing JSX strings in `t(...)` or `tr(...)` and keep all 9 locales in sync (`node scripts/audit-i18n.mjs --strict`).
6. **Code Style:** Tabs (`\t`), single quotes, no semicolons, no trailing commas, `printWidth: 100` (`.prettierrc`).

---

## Verification Before Opening a PR

Run the full local gate suite (all offline, `$0` API cost):

```sh
npm run format:check                 # Prettier formatting
npm run check                        # Astro + TypeScript strict check
npm run test:unit                    # Unit & regression suite
npm run build                        # Production static bundle -> dist/
npm run recette:validate             # Live 6-registry coverage & Recette schema audit
node scripts/audit-i18n.mjs --strict # 9-locale AST & parity audit
```

If you changed Rust code under `src-tauri/`:

```sh
cargo test --manifest-path src-tauri/Cargo.toml
```

To regenerate the README hero banners and OpenGraph/Social preview covers after brand updates:

```sh
node scripts/generate-brand-assets.mjs
```

---

## License

By contributing to ImageLab, you agree that your contributions are released under **[MIT-0 (No Attribution)](LICENSE)** — free, malleable, and open forever.
