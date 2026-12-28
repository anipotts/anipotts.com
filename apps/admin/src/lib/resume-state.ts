/** What the resume page and its endpoint say to each other. */
export type ResumeAction = "save" | "publish" | "take-down" | "new-link";

export type ResumeState = {
  /** The saved private words. */
  text: string;
  /** Names the saved copy, so a second window can't save over a newer one. */
  etag: string | null;
  /** The page people with the link see, or null while there is none. */
  live: { code: string; isCurrent: boolean } | null;
};
