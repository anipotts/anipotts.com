/**
 * Words typed in global search, handed to the page that searches further.
 * They wait in this document's memory for that page to take them, and never
 * reach the URL or the browser's storage. A page that loads a new document
 * starts without them.
 */
export type SearchPage = "wiki" | "records";
let waiting: { page: SearchPage; words: string } | null = null;
const listening = new Map<SearchPage, (words: string) => void>();

export function handSearch(page: SearchPage, words: string): void {
  const kept = words.trim().slice(0, 200);
  const here = listening.get(page);
  waiting = kept && !here ? { page, words: kept } : null;
  if (kept) here?.(kept);
}

/** While `page` is open, words handed to it arrive at once. Returns the way
 * to stop. */
export function onHandedSearch(
  page: SearchPage,
  take: (words: string) => void,
): () => void {
  listening.set(page, take);
  return () => {
    if (listening.get(page) === take) listening.delete(page);
  };
}

/** The words left for `page`, once. Another page's words are dropped. */
export function takeSearch(page: SearchPage): string {
  const words = waiting?.page === page ? waiting.words : "";
  waiting = null;
  return words;
}
