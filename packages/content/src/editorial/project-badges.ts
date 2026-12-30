import type { Element, Root } from "hast";

// Only linked mentions opt in. A label alone never adds a destination, and
// a link to a different site never borrows a company's identity.
const badges = new Map<string, [string, string]>([
  ["structured ai", ["getstructured.ai", "structured-ai-mark.svg"]],
  ["yc f25", ["www.ycombinator.com", "ycombinator-favicon.ico"]],
  [
    "paragon global investments",
    ["paragoninvestments.org", "paragon-favicon.png"],
  ],
  ["our bad habit", ["ourbadhabit.com", "bad-habit-favicon.png"]],
  [
    "atlantic records",
    ["www.atlanticrecords.com", "atlantic-records-logo-cropped.png"],
  ],
  ["quantercise", ["quantercise.com", "quantercise-legacy-icon.png"]],
  ["chrome", ["www.google.com/chrome", "google-chrome-logo.svg"]],
  ["python", ["www.python.org", "python.svg"]],
  ["claude code", ["claude.com/product/claude-code", "claude.svg"]],
  ["claude", ["claude.ai", "claude.svg"]],
  ["codex", ["openai.com/codex", "codex.svg"]],
  ["openai", ["openai.com", "openai.svg"]],
  ["chatgpt", ["chatgpt.com", "openai.svg"]],
  ["gpt-4o", ["openai.com/index/hello-gpt-4o", "openai.svg"]],
  ["gemini", ["gemini.google.com", "gemini.svg"]],
  ["grok", ["grok.com", "grok.svg"]],
  ["spotify", ["open.spotify.com", "spotify.svg"]],
  ["youtube", ["www.youtube.com", "youtube.svg"]],
  ["tiktok", ["www.tiktok.com", "tiktok.svg"]],
  ["instagram", ["www.instagram.com", "instagram.svg"]],
]);

function decorate(link: Element) {
  const [label] = link.children;
  if (link.children.length !== 1 || label?.type !== "text") return;
  const badge = badges.get(label.value.toLowerCase());
  const href = link.properties.href;
  if (!badge || typeof href !== "string") return;
  const [destination, file] = badge;
  const prefix = "https://" + destination;
  if (href !== prefix && !href.startsWith(prefix + "/")) return;
  link.properties.className = ["name-badge"];
  link.children = [
    {
      type: "element",
      tagName: "img",
      properties: {
        className: ["name-badge__logo"],
        src: "/images/brand/" + file,
        alt: "",
        width: 24,
        height: 24,
        decoding: "async",
      },
      children: [],
    },
    { type: "text", value: " " },
    { type: "element", tagName: "span", properties: {}, children: [label] },
  ];
}

export function projectBadges() {
  function visit(parent: Root | Element) {
    for (const child of parent.children) {
      if (child.type !== "element") continue;
      if (
        child.tagName === "a" &&
        parent.type === "element" &&
        parent.tagName === "p"
      )
        decorate(child);
      else visit(child);
    }
  }
  return visit;
}
