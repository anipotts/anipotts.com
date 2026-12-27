/**
 * Words typed in global search, handed to the page that searches further.
 * They wait in this document's memory for that page to take them, and never
 * reach the URL or the browser's storage. A page that loads a new document
 * starts without them.
 */
export type SearchPage = "wiki" | "records";
let waiting: { page: SearchPage; words: string } | null = null;

export function handSearch(page: SearchPage, words: string): void {
  const kept = words.trim().slice(0, 200);
  waiting = kept ? { page, words: kept } : null;
}

/** The words left for `page`, once. Another page's words are dropped. */
export function takeSearch(page: SearchPage): string {
  const words = waiting?.page === page ? waiting.words : "";
  waiting = null;
  return words;
}
