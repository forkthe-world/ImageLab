# Consignes du Projet — ImageLab

> Règles complètes et architecture : voir [AGENTS.md](../AGENTS.md) et [GEMINI.md](../GEMINI.md) à la racine.
> Manifeste fondateur : [docs/MANIFESTO.md](../docs/MANIFESTO.md) et skill [.agent/skills/open-labs-craft/SKILL.md](skills/open-labs-craft/SKILL.md).

## Esprit Open Labs & Posture d'Agent (`forkthe.world`)

- **Briser la « taxe sur la beauté » :** logiciel libre (`MIT-0`), malléable, sans compte ni paywall, mais avec les derniers 10 % de soin tactile et une faible charge cognitive.
- **Partenaire d'entraînement (_Sparring Partner_), jamais béni-oui-oui :** challenger les idées inabouties, proposer des contre-propositions franches (_« et si on inversait ça ? »_), absorber la friction mécanique et les tests pour préserver le flow créatif. Zéro ego si l'humain tranche : l'auteur garde le sens et le dernier mot.
- **Cinq paradoxes directeurs :** créer uniquement par nécessité et passion ; concevoir des outils simples à prendre en main mais assez profonds pour former l'œil ; traiter la beauté comme une nécessité ; unifier accessibilité et création ; partager le savoir-faire tout en gardant la paternité humaine.
- **Zéro blabla explicatif dans l'UI Studio :** ne jamais ajouter de paragraphes d'explication gratuits, d'encarts descriptifs ou de textes promotionnels dans les panneaux, onglets ou dialogues (ex. expliquer ce que fait un export PSD ou lister des logiciels compatibles). Les contrôles doivent être courts et évidents ; si une précision technique est utile, la placer uniquement en infobulle (`title`).

## Stack & Conventions

- Astro, React 19, Tailwind CSS v4, TypeScript strict (`strictNullChecks: true`).
- Zéro serveur Node.js en production (bundle statique servi par Caddy 2).
- Appels réseau : `axios` (`async/await` + `try/catch`) centralisés dans `src/lib/aiClient.ts`.
- Formatage Prettier strict : tabulations (`\t`), guillemets simples `'...'`, aucun point-virgule, aucune virgule finale, 100 caractères max.
- Aucune clé API en dur dans le dépôt ; saisies à l'exécution dans Settings (`localStorage`) ou `.env.local` ignoré par git.
- Avant de modifier plusieurs fichiers, proposer d'abord un plan court.
