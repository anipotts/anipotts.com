/** A web address as people type it: `example.com` means the secure site.
 * Site paths, section links and other schemes stay as typed. */
export function completeUrl(typed: string): string {
  const value = typed.trim().replace(/^http:\/\//iu, "https://");
  return /^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:[/?#:]|$)/iu.test(value)
    ? `https://${value}`
    : value;
}

/** Text that is plainly Markdown: a heading, list, quote, fence, link or
 * emphasis written out. Ordinary prose is left alone. */
export function looksLikeMarkdown(text: string): boolean {
  return (
    /^(?:#{1,6} \S|[-*+] \S|\d{1,3}\. \S|> ?\S|```)/mu.test(text) ||
    /\[[^\]\n]+\]\([^)\s]+\)|\*\*[^*\n]+\*\*/u.test(text)
  );
}

/** An address as it is typed: lowercase, hyphens for anything else, and a
 * trailing hyphen kept so the next word can follow it. */
export function typedAddress(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-/u, "")
    .slice(0, 120);
}
