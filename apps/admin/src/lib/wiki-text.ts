/**
 * Reads an article's Markdown into plain data, never into HTML: the views
 * draw every node as a React element, so nothing in an article can add
 * markup. It covers exactly what System's compiler lets an article hold.
 */
export type WikiInline =
  | { type: "text"; text: string }
  | { type: "strong" | "em"; children: WikiInline[] }
  | { type: "code"; text: string }
  /** `slug` may be the page itself or one with no article (a red link). */
  | { type: "wiki"; slug: string; anchor: string | null; label: string }
  | { type: "link"; href: string; children: WikiInline[] }
  | { type: "cite"; id: string };

export type WikiBlock =
  | { type: "paragraph"; content: WikiInline[] }
  | { type: "list"; ordered: boolean; start: number; items: WikiListItem[] }
  | { type: "quote"; paragraphs: WikiInline[][] }
  | { type: "table"; head: WikiInline[][]; rows: WikiInline[][][] }
  | { type: "code"; text: string };
export type WikiListItem = { content: WikiInline[]; children: WikiListItem[] };

export type WikiSection = {
  /** The heading's anchor, unique in the page. */
  id: string;
  /** 2 for `##`, 3 for `###`, and so on. */
  level: number;
  title: string;
  heading: WikiInline[];
  /** Marked `{intimate}`, or inside a section that is. */
  intimate: boolean;
  blocks: WikiBlock[];
  children: WikiSection[];
};
export type WikiBody = { lead: WikiBlock[]; sections: WikiSection[] };

/** The slug System gives a name: its headings' anchors use the same rule. */
export function wikiSlug(name: string): string {
  const folded = name
    .normalize("NFKD")
    .replace(/[^\x00-\x7f]/g, "")
    .toLowerCase()
    .replaceAll("'", "");
  return (folded.match(/[a-z0-9]+/g) ?? [])
    .join("-")
    .slice(0, 100)
    .replace(/^-+|-+$/g, "");
}

const INLINE =
  /`([^`\n]+)`|\[\[([^[\]|\n#]+)(?:#([^[\]|\n]*))?(?:\|([^[\]\n]+))?\]\]|\[\^([a-z0-9-]{1,40})\]|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|\*\*(?=\S)(.+?\S|\S)\*\*(?!\*)|(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])|(?<!\w)_(?=\S)([^_\n]*[^_\s])_(?!\w)/g;

/** One line or paragraph of article prose. */
export function parseWikiInline(source: string): WikiInline[] {
  const nodes: WikiInline[] = [];
  let at = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > at)
      nodes.push({ type: "text", text: source.slice(at, match.index) });
    at = match.index + match[0].length;
    const [, code, slug, anchor, label, cite, text, href, strong, star, under] =
      match;
    if (code !== undefined) nodes.push({ type: "code", text: code });
    else if (slug !== undefined)
      nodes.push({
        type: "wiki",
        slug: wikiSlug(slug),
        anchor: anchor ? wikiSlug(anchor) : null,
        label: label ?? slug,
      });
    else if (cite !== undefined) nodes.push({ type: "cite", id: cite });
    else if (href !== undefined)
      nodes.push({ type: "link", href, children: parseWikiInline(text!) });
    else if (strong !== undefined)
      nodes.push({ type: "strong", children: parseWikiInline(strong) });
    else
      nodes.push({ type: "em", children: parseWikiInline((star ?? under)!) });
  }
  if (at < source.length) nodes.push({ type: "text", text: source.slice(at) });
  return nodes;
}

/** Prose without its markup, for previews, titles and labels. */
export function wikiPlain(nodes: readonly WikiInline[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text" || node.type === "code") return node.text;
      if (node.type === "wiki") return node.label;
      return node.type === "cite" ? "" : wikiPlain(node.children);
    })
    .join("");
}

const HEADING = /^(#{2,6})\s+(.+?)\s*$/;
const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** A table row's cells. A pipe inside a `[[link|label]]` is not a cell edge. */
function cells(line: string): WikiInline[][] {
  const row = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const parts = row.match(/(?:\[\[[^\]]*\]\]|\\\||[^|])+|(?<=\|)(?=\|)/g) ?? [];
  return parts.map((part) =>
    parseWikiInline(part.trim().replaceAll("\\|", "|")),
  );
}

function list(lines: string[]): WikiBlock {
  type Open = { indent: number; items: WikiListItem[] };
  const first = ITEM.exec(lines[0]!)!;
  const root: WikiListItem[] = [];
  const stack: Open[] = [{ indent: first[1]!.length, items: root }];
  const texts = new Map<WikiListItem, string>();
  let current: WikiListItem | null = null;
  for (const line of lines) {
    const match = ITEM.exec(line);
    if (!match) {
      if (current)
        texts.set(current, `${texts.get(current)} ${line.trim()}`.trim());
      continue;
    }
    const indent = match[1]!.length;
    while (stack.length > 1 && indent < stack.at(-1)!.indent) stack.pop();
    if (current && indent > stack.at(-1)!.indent)
      stack.push({ indent, items: current.children });
    current = { content: [], children: [] };
    texts.set(current, match[3]!);
    stack.at(-1)!.items.push(current);
  }
  for (const [item, text] of texts) item.content = parseWikiInline(text);
  const ordered = /\d/.test(first[2]!);
  return {
    type: "list",
    ordered,
    start: ordered ? Number.parseInt(first[2]!, 10) : 1,
    items: root,
  };
}

function blocks(lines: string[]): WikiBlock[] {
  const found: WikiBlock[] = [];
  let at = 0;
  const take = (test: (line: string) => boolean) => {
    const start = at;
    while (at < lines.length && test(lines[at]!)) at += 1;
    return lines.slice(start, at);
  };
  while (at < lines.length) {
    const line = lines[at]!;
    if (!line.trim()) at += 1;
    else if (line.startsWith("```")) {
      at += 1;
      const code = take((next) => !next.startsWith("```"));
      at += 1;
      found.push({ type: "code", text: code.join("\n") });
    } else if (line.startsWith(">")) {
      const quote = take((next) => next.startsWith(">"))
        .map((next) => next.replace(/^>\s?/, ""))
        .join("\n");
      found.push({
        type: "quote",
        paragraphs: quote
          .split(/\n\s*\n/)
          .filter((part) => part.trim())
          .map((part) => parseWikiInline(part.replace(/\s*\n\s*/g, " "))),
      });
    } else if (
      line.trimStart().startsWith("|") &&
      RULE.test(lines[at + 1] ?? "")
    ) {
      const table = take((next) => next.trimStart().startsWith("|"));
      found.push({
        type: "table",
        head: cells(table[0]!),
        rows: table.slice(2).map(cells),
      });
    } else if (ITEM.test(line))
      found.push(list(take((next) => ITEM.test(next) || /^\s+\S/.test(next))));
    else {
      const start = at;
      take(
        (next) =>
          Boolean(next.trim()) &&
          (next === line || !/^(?:```|>|\s*(?:[-*]|\d+\.)\s)/.test(next)),
      );
      if (at === start) at += 1;
      found.push({
        type: "paragraph",
        content: parseWikiInline(
          lines
            .slice(start, at)
            .map((next) => next.trim())
            .join(" "),
        ),
      });
    }
  }
  return found;
}

/** An article's body: its lead, then its sections nested by heading. */
export function parseWikiBody(body: string): WikiBody {
  const result: WikiBody = { lead: [], sections: [] };
  const ids = new Set<string>();
  const open: WikiSection[] = [];
  let lines: string[] = [];
  let fenced = false;
  const close = () => {
    const target = open.at(-1);
    if (target) target.blocks = blocks(lines);
    else result.lead = blocks(lines);
    lines = [];
  };
  for (const line of body.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const match = fenced ? null : HEADING.exec(line);
    if (!match) {
      lines.push(line);
      continue;
    }
    close();
    const level = match[1]!.length;
    while (open.length && open.at(-1)!.level >= level) open.pop();
    const parent = open.at(-1);
    const name = match[2]!.replace(/\s*\{intimate\}$/, "");
    const heading = parseWikiInline(name);
    const title = wikiPlain(heading);
    const base = wikiSlug(title) || "section";
    let id = base;
    for (let copy = 2; ids.has(id); copy += 1) id = `${base}-${copy}`;
    ids.add(id);
    const section: WikiSection = {
      id,
      level,
      title,
      heading,
      intimate: name !== match[2] || (parent?.intimate ?? false),
      blocks: [],
      children: [],
    };
    (parent?.children ?? result.sections).push(section);
    open.push(section);
  }
  close();
  return result;
}

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** "2025-08-14" as "August 14, 2025", "2025-08" as "August 2025". */
export function wikiDate(at: string): string {
  const [year, month, day] = at.split("-");
  if (!month) return year!;
  const name = MONTHS[Number(month) - 1];
  return day ? `${name} ${Number(day)}, ${year}` : `${name} ${year}`;
}

/** "Aug 14, 2025", for a narrow column. */
export const shortWikiDate = (at: string) =>
  wikiDate(at).replace(/^([A-Z][a-z]{2})[a-z]+/, "$1");
