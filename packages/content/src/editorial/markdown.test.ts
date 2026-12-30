import { expect, it } from "vitest";
import { renderEditorialMarkdown } from "./markdown.ts";

it("renders frozen bodies with stable heading ids and GFM without active HTML", async () => {
  const html = await renderEditorialMarkdown(
    "## Repeat\n\n## Repeat\n\n### Code `inline` heading-\n\n**Changed project body**\n\n- [x] done\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))",
  );
  expect(html).toContain('id="repeat"');
  expect(html).toContain('id="repeat-1"');
  expect(html).toContain('id="code-inline-heading"');
  expect(html).toContain("<strong>Changed project body</strong>");
  expect(html).toContain('type="checkbox"');
  expect(html).not.toMatch(/<script|javascript:|onclick=/u);
});
it("applies a pure media resolver after sanitizing and rejects unsafe resolved URLs", async () => {
  const body = "![saved candidate](/images/editorial/asset.png)";
  const html = await renderEditorialMarkdown(body, {
    resolveMedia: () => "/api/editorial/media?id=asset.png",
  });
  expect(html).toContain('src="/api/editorial/media?id=asset.png"');
  expect(
    await renderEditorialMarkdown(body, {
      resolveMedia: () => "javascript:alert(1)",
    }),
  ).not.toContain("src=");
  expect(await renderEditorialMarkdown(body)).toContain(
    'src="/images/editorial/asset.png"',
  );
});

it("badges only explicit, matching project links and leaves media intact", async () => {
  const body = [
    "Claude [Claude](https://claude.ai/) and [Python](https://www.python.org).",
    "[Claude](https://claude.ai.example.org) [Claude](javascript:alert(1)) [other](https://claude.ai/)",
    "## [Claude](https://claude.ai/)",
    "[![demo](/images/work/demo.gif)](https://claude.ai/)",
  ].join("\n\n");
  const html = await renderEditorialMarkdown(body, { project: true });
  expect(html.match(/class="name-badge"/g)).toHaveLength(2);
  expect(html).toContain('src="/images/brand/claude.svg" alt=""');
  expect(html).toContain('src="/images/brand/python.svg"');
  expect(html).toContain("<span>Claude</span>");
  expect(html).toContain('src="/images/work/demo.gif"');
  expect(html).not.toContain("javascript:");
  expect(await renderEditorialMarkdown(body)).not.toContain("name-badge");
});

it("sizes only standalone photos and recordings as blocks", async () => {
  const html = await renderEditorialMarkdown(
    "Before ![icon](/images/icon.png) after\n\n![demo](/images/demo.gif)\n\n![screen](/images/screen.webp)",
  );
  expect(html).toContain(
    '<p>Before <img src="/images/icon.png" alt="icon"> after</p>',
  );
  expect(html.match(/<p class="article-image">/gu)).toHaveLength(2);
});
