// oxlint-disable effecttsgo/node-builtin-import -- Vite resolves modules outside the Effect runtime.
import * as NodePath from "node:path";
import type { Plugin } from "vite-plus";

const WEB = NodePath.resolve(import.meta.dirname, "..").replaceAll("\\", "/");
// The icons themselves, and the picker that shows Lucide's whole set for projects.
const KEEPS_LUCIDE = new Set([
  `${WEB}/src/icons/appIcons.generated.ts`,
  `${WEB}/src/icons/phosphorIcon.ts`,
  `${WEB}/src/lib/lucideIconByName.ts`,
]);

/**
 * Gives y3 Code's Phosphor icons to every file that imports from `lucide-react`. The files stay as
 * T3 Code wrote them, so a new release merges without touching 400 import lines.
 */
export function appIconsPlugin(): Plugin {
  return {
    name: "y3code:app-icons",
    enforce: "pre",
    resolveId(source, importer) {
      if (source !== "lucide-react" || importer === undefined) return;
      const file = importer.replaceAll("\\", "/").split("?")[0]!;
      if (file.includes("/node_modules/") || KEEPS_LUCIDE.has(file)) return;
      return `${WEB}/src/icons/appIcons.generated.ts`;
    },
  };
}
