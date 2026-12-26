import { editorialRecordKind } from "@anipotts/content/editorial/layout";
import { editorialRecordSchema } from "@anipotts/content/editorial/source";

/** The sample records in content/public, for tests that need real shapes.
 * Vite compiles the literal glob, so this also works inside the Workers pool. */
export function sampleRecords() {
  const sources = import.meta.glob("../../../../content/public/**/*.md", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>;
  return Object.entries(sources).flatMap(([path, source]) => {
    const match = /\/public\/([^/]+)\/([^/]+)\.md$/.exec(path);
    const kind = match?.[1] ? editorialRecordKind(match[1]) : undefined;
    if (!match || !kind) return [];
    const record = editorialRecordSchema.safeParse({ kind, id: match[2] });
    return record.success ? [{ record: record.data, source }] : [];
  });
}
