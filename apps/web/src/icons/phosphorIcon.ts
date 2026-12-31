import { createLucideIcon } from "lucide-react";

const drawn = { stroke: "none", transform: "scale(.09375)" };

/** A Phosphor drawing that takes the same props and classes as the Lucide icon it replaces. */
export function icon(name: string, bold: string, filled?: string, transform = drawn.transform) {
  return createLucideIcon(name, [
    // Takes the fill of the icon: none, unless the icon has `fill-current`.
    ...(filled === undefined
      ? []
      : [["path", { ...drawn, d: filled, transform, key: "filled" }] as ["path", object]]),
    ["path", { ...drawn, d: bold, transform, fill: "currentColor", key: "bold" }],
  ] as Parameters<typeof createLucideIcon>[1]);
}
