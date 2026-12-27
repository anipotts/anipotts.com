import { expect, it } from "vitest";
import { completeUrl, looksLikeMarkdown } from "./typed-text";

it.each([
  ["example.com", "https://example.com"],
  [" sub.example.co/a?b=1#c ", "https://sub.example.co/a?b=1#c"],
  ["http://example.com", "https://example.com"],
  ["https://example.com", "https://example.com"],
  ["/work/one", "/work/one"],
  ["#section", "#section"],
  ["mailto:a@example.com", "mailto:a@example.com"],
  ["javascript:alert(1)", "javascript:alert(1)"],
  ["just words", "just words"],
])("completes %s as %s", (typed, url) => {
  expect(completeUrl(typed)).toBe(url);
});

it.each([
  ["## Heading", true],
  ["intro\n- one\n- two", true],
  ["1. first", true],
  ["> quoted", true],
  ["a [link](https://example.com) here", true],
  ["some **bold** words", true],
  ["An ordinary sentence - with a dash.", false],
  ["#hashtag and 5 * 3 * 2", false],
  ["In 2026. It was fine", false],
])("reads %j as Markdown: %s", (text, markdown) => {
  expect(looksLikeMarkdown(text)).toBe(markdown);
});
