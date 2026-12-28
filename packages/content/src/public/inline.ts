import { Lexer, type Token } from "marked";
import { safeInlineUrl } from "./urls.ts";
export { safeInlineUrl };

/** A closed inline vocabulary shared by the editor, previews, and public pages.
 * Raw HTML is text except paired <u> tags. Never execute author-supplied HTML.
 */
export type InlineNode =
  | { type: "text"; text: string }
  | { type: "break" }
  | { type: "image"; src: string; alt: string; title?: string }
  | {
      type: "strong" | "em" | "u" | "del" | "code" | "a";
      children: InlineNode[];
      href?: string;
    };

function nodes(tokens: Token[]): InlineNode[] {
  const result: InlineNode[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.type === "html" && token.raw === "<u>") {
      const end = tokens.findIndex(
        (candidate, j) =>
          j > i && candidate.type === "html" && candidate.raw === "</u>",
      );
      if (end > i) {
        result.push({ type: "u", children: nodes(tokens.slice(i + 1, end)) });
        i = end;
        continue;
      }
    }
    switch (token.type) {
      case "strong":
      case "em":
      case "del":
        result.push({ type: token.type, children: nodes(token.tokens ?? []) });
        break;
      case "codespan":
        result.push({
          type: "code",
          children: [{ type: "text", text: token.text }],
        });
        break;
      case "link":
        result.push(
          ...(safeInlineUrl(token.href)
            ? [
                {
                  type: "a" as const,
                  href: token.href,
                  children: nodes(token.tokens ?? []),
                },
              ]
            : nodes(token.tokens ?? [])),
        );
        break;
      case "image":
        result.push(
          safeInlineUrl(token.href, true)
            ? {
                type: "image",
                src: token.href,
                alt: token.text,
                title: token.title ?? undefined,
              }
            : { type: "text", text: token.text },
        );
        break;
      case "br":
        result.push({ type: "break" });
        break;
      case "escape":
      case "text":
        result.push({ type: "text", text: token.text });
        break;
      default:
        result.push({ type: "text", text: token.raw });
    }
  }
  return result;
}
export function parseInline(value: string): InlineNode[] {
  return nodes(Lexer.lexInline(value, { gfm: true, breaks: true }));
}
const escape = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
export function inlineImageClass(title?: string) {
  return [
    "inline-image",
    ...(title
      ?.split(" ")
      .filter((part) => ["white", "wide", "mark"].includes(part))
      .map((part) => `inline-image-${part}`) ?? []),
  ].join(" ");
}
type Link = Extract<InlineNode, { children: InlineNode[] }>;
type Logo = Extract<InlineNode, { type: "image" }>;

/** A logo typed just after a link belongs to that link's name. */
function attachLogos(parts: InlineNode[]): InlineNode[] {
  const result: InlineNode[] = [];
  parts.forEach((part, i) => {
    const last = result.at(-1);
    const gap = last?.type === "text" && /^[ \t]+$/u.test(last.text);
    const link = gap ? result.at(-2) : last;
    const logo = link?.type === "a" && trailingLogo(part, link, parts[i + 1]);
    if (!logo) {
      result.push(part);
      return;
    }
    if (gap) result.pop();
    result[result.length - 1] = {
      ...(link as Link),
      children: [...(link as Link).children, logo],
    };
  });
  return result;
}

function trailingLogo(
  part: InlineNode,
  link: Link,
  next: InlineNode | undefined,
): Logo | undefined {
  if (!plainText(link.children).trim() || link.children.some(isImage)) return;
  if (part.type === "a") {
    const [only, ...rest] = part.children;
    return part.href === link.href &&
      only?.type === "image" &&
      !only.alt.trim() &&
      rest.length === 0
      ? only
      : undefined;
  }
  // A logo touching the next word introduces that word instead.
  const leadsNext =
    next?.type === "a" || (next?.type === "text" && startsWord(next.text));
  return part.type === "image" &&
    part.src.startsWith("/images/brand/") &&
    !leadsNext
    ? part
    : undefined;
}

const isImage = (part: InlineNode): part is Logo => part.type === "image";
const startsWord = (text: string) => /^[\p{L}\p{N}]/u.test(text);

/** The longest name that still fits one line of a small phone. A longer link
 * is a phrase, and stays an underlined link that can wrap. */
const BADGE_NAME_LIMIT = 28;

/** A link that holds one logo and a short plain name is drawn as a badge. */
function badge(part: InlineNode): { logo: Logo; name: string } | undefined {
  if (part.type !== "a") return;
  const logos = part.children.filter(isImage);
  const words = part.children.filter((child) => !isImage(child));
  const name = plainText(words).replace(/\s+/g, " ").trim();
  return logos.length === 1 &&
    words.every((child) => child.type === "text") &&
    name &&
    name.length <= BADGE_NAME_LIMIT
    ? { logo: logos[0]!, name }
    : undefined;
}

export function inlineHtml(
  value: string,
  links = true,
  { badges = false } = {},
): string {
  const badgeHtml = (
    href: string,
    { logo, name }: { logo: Logo; name: string },
  ) => {
    const alt =
      logo.alt.trim().toLowerCase() === name.toLowerCase() ? "" : logo.alt;
    return `<a class="name-badge" href="${escape(href)}"><img class="name-badge__logo" src="${escape(logo.src)}" alt="${escape(alt)}" width="24" height="24" loading="eager" decoding="async"> <span>${escape(name)}</span></a>`;
  };
  const render = (source: InlineNode[]): string => {
    const parts = badges && links ? attachLogos(source) : source;
    const badgeAt = (i: number) =>
      badges && links && parts[i] ? badge(parts[i]) : undefined;
    return parts
      .map((part, i) => {
        if (part.type === "text")
          return `${startsWord(part.text) && badgeAt(i - 1) ? " " : ""}${escape(part.text)}`;
        const found = badgeAt(i);
        if (found) return badgeHtml((part as Link).href!, found);
        if (part.type === "break") return "<br>";
        if (part.type === "image")
          return `<img class="${inlineImageClass(part.title)}" src="${escape(part.src)}" alt="${escape(part.alt)}" loading="lazy" decoding="async">`;
        const content = render(part.children);
        if (part.type === "a")
          return links
            ? `<a href="${escape(part.href!)}">${content}</a>`
            : content;
        return `<${part.type}>${content}</${part.type}>`;
      })
      .join("");
  };
  // Keep each logo with the next word, especially the compact YC batch badge.
  return render(parseInline(value)).replace(
    /(<img [^>]*>)([\p{L}\p{N}][^\s<]*)/gu,
    '<span class="inline-image-run">$1$2</span>',
  );
}
function plainText(parts: InlineNode[]): string {
  return parts
    .map((part) =>
      part.type === "text"
        ? part.text
        : part.type === "break"
          ? " "
          : part.type === "image"
            ? part.alt
              ? `${part.alt} `
              : ""
            : plainText(part.children),
    )
    .join("");
}

export function inlinePlainText(value: string): string {
  return plainText(parseInline(value)).replace(/\s+/g, " ").trim();
}
export function escapeInlineText(value: string) {
  return value.replace(/([\\`*_\[\]<>~])/g, "\\$1");
}
