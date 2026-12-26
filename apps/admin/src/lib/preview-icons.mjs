import { workflowProviders } from "@anipotts/content/public";
import { publicIcons } from "../../../../config/astro/public-icons.mjs";

// Reused public renderers need the same provider marks in private previews.
// Include just the registered marks, rather than shipping entire brand sets.
/** @type {Record<string, string[]>} */
export const previewIcons = { ph: [...publicIcons] };
for (const { icon } of Object.values(workflowProviders)) {
  if (!icon) continue;
  const [set, name] = icon.split(":");
  (previewIcons[set] ??= []).push(name);
}
