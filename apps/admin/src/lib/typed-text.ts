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
