import { Node, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { MarkdownManager } from "@tiptap/markdown";
import { safeInlineUrl } from "@anipotts/content/public/inline";
import { editorialImagePreview, editorialImageSource } from "./editorial-media";

const ArticleImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (element) =>
          editorialImageSource(element.getAttribute("src") ?? ""),
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "img",
      {
        ...HTMLAttributes,
        src: editorialImagePreview(String(HTMLAttributes.src ?? "")),
      },
    ];
  },
});

type Token = ReturnType<MarkdownManager["instance"]["lexer"]>[number];
function hasHtml(tokens: Token[]): boolean {
  let found = false;
  markdown.instance.walkTokens(tokens, (token) => {
    if (token.type === "html") found = true;
  });
  return found;
}

const lockedKinds: Record<string, string> = {
  table: "Table",
  list: "Checklist",
  def: "Link address",
};
/** What a locked block is, in a word. */
export function lockedKind(raw: string): string {
  if (/^\[\^/u.test(raw)) return "Footnote";
  const tokens = markdown.instance.lexer(raw);
  const [token] = tokens;
  if (hasHtml(tokens)) return "HTML";
  return lockedKinds[token?.type ?? ""] ?? "Advanced formatting";
}

/**
 * A block this editor cannot draw faithfully, kept exactly as it was written.
 * It can be moved or removed here, and edited in Markdown.
 */
const LockedBlock = Node.create({
  name: "lockedBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      raw: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-raw") ?? "",
        renderHTML: ({ raw }) => ({ "data-raw": String(raw) }),
      },
    };
  },
  parseHTML: () => [{ tag: "div[data-raw]" }],
  renderHTML: ({ node, HTMLAttributes }) => [
    "div",
    { ...HTMLAttributes, class: "article-locked" },
    ["span", {}, lockedKind(String(node.attrs.raw))],
    ["code", {}, String(node.attrs.raw)],
  ],
  renderMarkdown: (node) => String(node.attrs?.raw ?? ""),
});

export function articleExtensions() {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        isAllowedUri: (url) => safeInlineUrl(url),
      },
    }),
    ArticleImage.configure({ allowBase64: false }),
    LockedBlock,
  ];
}

const markdown = new MarkdownManager({ extensions: articleExtensions() });

const html = (tokens: Token[]) =>
  markdown.instance.Parser.parse(tokens, markdown.instance.defaults);

/** Whether the visual editor gives this block back as it reads now. Its HTML
 * is judged in its own document, where a link can name an address below. */
function isFaithful(token: Token): boolean {
  if (token.type === "def" || /\[\^/u.test(token.raw)) return false;
  if (hasHtml([token])) return false;
  const written = markdown.serialize(markdown.parse(token.raw));
  return html([token]) === html(markdown.instance.lexer(written));
}

const sameText = (before: string, after: string) => {
  const [left, right] = [before, after].map((text) =>
    html(markdown.instance.lexer(text)).trimEnd(),
  );
  return left === right;
};

/**
 * The text as the visual editor holds it, with what it cannot draw locked in
 * place. Null when even that would change what the text says.
 */
export function articleDocument(value: string): JSONContent | null {
  try {
    const tokens = markdown.instance.lexer(value);
    const content: JSONContent[] = [];
    let open = "";
    // What was read, without the blank lines a locked block ends with.
    let read = "";
    const close = () => {
      // Blank lines at the end of a part would become empty paragraphs.
      const text = open.replace(/^(?:[ \t]*\n)+|\s+$/gu, "");
      open = "";
      if (text) content.push(...(markdown.parse(text).content ?? []));
    };
    for (const token of tokens) {
      if (token.type === "space" || isFaithful(token)) {
        open += token.raw;
        read += token.raw;
        continue;
      }
      close();
      const raw = token.raw.replace(/\n+$/u, "");
      // A block that never ends would swallow whatever is written after it.
      if (markdown.instance.lexer(`${raw}\n\nafter`).at(-1)?.raw !== "after")
        return null;
      content.push({ type: "lockedBlock", attrs: { raw } });
      read += `${raw}\n\n`;
    }
    close();
    const document: JSONContent = {
      type: "doc",
      content: content.length ? content : [{ type: "paragraph" }],
    };
    return sameText(read, markdown.serialize(document)) ? document : null;
  } catch {
    return null;
  }
}

export const articleMarkdown = (document: JSONContent) =>
  markdown.serialize(document);
