import { projectBadges } from "./project-badges.ts";
import GithubSlugger from "github-slugger";
import type { ElementContent, Root, RootContent } from "hast";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { safeAssetUrl } from "../public/urls.ts";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import remarkSmartypants from "remark-smartypants";
import { unified } from "unified";

const heading = /^h[1-6]$/;

function textOf(nodes: ElementContent[]): string {
  return nodes
    .map((node) =>
      node.type === "text"
        ? node.value
        : node.type === "element"
          ? textOf(node.children)
          : "",
    )
    .join("");
}

/** Assign Astro-compatible heading IDs and identify standalone images. */
function markArticleBlocks() {
  return (tree: Root) => {
    const slugger = new GithubSlugger();
    const visit = (nodes: (RootContent | ElementContent)[]) => {
      for (const node of nodes) {
        if (node.type !== "element") continue;
        // CSS :only-child ignores surrounding text in a mixed paragraph.
        const [child] = node.children;
        if (
          node.tagName === "p" &&
          node.children.length === 1 &&
          child?.type === "element" &&
          child.tagName === "img"
        )
          node.properties.className = ["article-image"];
        if (
          heading.test(node.tagName) &&
          typeof node.properties.id !== "string"
        ) {
          const slug = slugger.slug(textOf(node.children));
          node.properties.id = slug.endsWith("-") ? slug.slice(0, -1) : slug;
        }
        visit(node.children);
      }
    };
    visit(tree.children);
  };
}

export type MarkdownOptions = {
  project?: boolean;
  resolveMedia?: (source: string) => string;
};

/** A lightweight sanitized Markdown renderer shared by publication and preview.
 * The exact candidate body is rendered without a content-loader lookup. */
export async function renderEditorialMarkdown(
  body: string,
  options: MarkdownOptions = {},
): Promise<string> {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkSmartypants)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeSanitize)
    .use(markArticleBlocks);
  if (options.resolveMedia) {
    const resolve = options.resolveMedia;
    processor.use(() => (tree: Root) => {
      const visit = (nodes: (RootContent | ElementContent)[]) => {
        for (const node of nodes) {
          if (node.type !== "element") continue;
          if (
            node.tagName === "img" &&
            typeof node.properties.src === "string"
          ) {
            const resolved = resolve(node.properties.src);
            if (safeAssetUrl(resolved)) node.properties.src = resolved;
            else delete node.properties.src;
          }
          visit(node.children);
        }
      };
      visit(tree.children);
    });
  }
  if (options.project) processor.use(projectBadges);
  return String(await processor.use(rehypeStringify).process(body));
}
