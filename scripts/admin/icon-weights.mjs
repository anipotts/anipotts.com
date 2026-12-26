/** Each Phosphor icon file holds six drawings. Admin uses only the regular one
 * (src/styles/icon-weights.test.ts holds it to that), so a build ships just
 * that drawing. */
export function regularOnly(code) {
  const react = /import \* as ([\w$]+) from "react"/.exec(code)?.[1];
  const entry = /\n {2}(\[\n {4}"regular",\n[\s\S]*?\n {2}\])/.exec(code)?.[1];
  if (!react || !entry) return null;
  return `import * as ${react} from "react";\nexport default /* @__PURE__ */ new Map([${entry}]);`;
}

export function regularIcons() {
  return {
    name: "admin-regular-icons",
    apply: "build",
    transform: {
      filter: { id: /@phosphor-icons\/react\/dist\/defs\/[^/]+\.es\.js/ },
      handler(code, id) {
        const regular = regularOnly(code);
        if (!regular) this.error(`Phosphor changed its icon files: ${id}`);
        return { code: regular, map: null };
      },
    },
  };
}
