import { safeContactLinkUrl } from "../public/urls.ts";

/** A resume is plain text in a small format, so it can be read, pasted and
 * edited anywhere. The page and the PDF are both drawn from what this reads:
 *
 *   # Name
 *   One line about you, then lines of links
 *
 *   ## Section
 *   ### Role, Company | dates
 *   A sentence
 *   - A point
 */
export type ResumeSpan = { text: string; href?: string };
export type ResumeLine = { kind: "text" | "point"; spans: ResumeSpan[] };
export type ResumeEntry = {
  title: ResumeSpan[] | null;
  when: string | null;
  lines: ResumeLine[];
};
export type Resume = {
  name: string;
  intro: ResumeSpan[][];
  sections: { title: string; entries: ResumeEntry[] }[];
};

export const RESUME_TEXT_LIMIT = 20_000;

const LINK = /\[([^[\]]+)\]\(([^()\s]+)\)/gu;

/** Words and links. An address the site would not link to stays as words. */
export function resumeSpans(line: string): ResumeSpan[] {
  const spans: ResumeSpan[] = [];
  let from = 0;
  for (const match of line.matchAll(LINK)) {
    if (match.index > from) spans.push({ text: line.slice(from, match.index) });
    const [raw, text, href] = match as unknown as [string, string, string];
    spans.push(safeContactLinkUrl(href) ? { text, href } : { text });
    from = match.index + raw.length;
  }
  if (from < line.length) spans.push({ text: line.slice(from) });
  return spans;
}

export function parseResume(text: string): Resume {
  const resume: Resume = { name: "", intro: [], sections: [] };
  let entry: ResumeEntry | null = null;
  const section = () => resume.sections.at(-1);
  for (const raw of text.split(/\r\n?|\n/u)) {
    const line = raw.replace(/\s+/gu, " ").trim();
    if (!line) continue;
    if (line.startsWith("### ") && section()) {
      const [title = "", ...when] = line.slice(4).split(" | ");
      entry = {
        title: resumeSpans(title.trim()),
        when: when.join(" | ").trim() || null,
        lines: [],
      };
      section()!.entries.push(entry);
    } else if (line.startsWith("## ")) {
      resume.sections.push({ title: line.slice(3).trim(), entries: [] });
      entry = null;
    } else if (line.startsWith("# ") && !resume.name) {
      resume.name = line.slice(2).trim();
    } else if (!section()) {
      resume.intro.push(resumeSpans(line));
    } else {
      if (!entry) {
        entry = { title: null, when: null, lines: [] };
        section()!.entries.push(entry);
      }
      const point = /^[-*•] /u.test(line);
      entry.lines.push({
        kind: point ? "point" : "text",
        spans: resumeSpans(point ? line.slice(2) : line),
      });
    }
  }
  return resume;
}

/** An entry's lines as paragraphs and lists, in the order they were written. */
export function resumeBlocks(
  lines: ResumeLine[],
): { kind: ResumeLine["kind"]; lines: ResumeSpan[][] }[] {
  const blocks: ReturnType<typeof resumeBlocks> = [];
  for (const { kind, spans } of lines) {
    const last = blocks.at(-1);
    if (last && last.kind === kind) last.lines.push(spans);
    else blocks.push({ kind, lines: [spans] });
  }
  return blocks;
}

const PHONE =
  /(?<![\d/.-])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?![\d-])/u;
const STREET =
  /\b\d{1,5}\s+(?:[A-Z][\w.'’]*\s+){1,3}(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|boulevard|blvd|way|terrace|place|pl)\b\.?/iu;

/** What stops a resume from going live: it has to say something, and a phone
 * number or a street address never goes on a page anyone with a link can open. */
export function resumeProblems(text: string): string[] {
  const { name, sections } = parseResume(text);
  const problems: string[] = [];
  if (!name) problems.push("Start with your name, like “# Your Name”");
  if (!sections.some(({ entries }) => entries.length))
    problems.push("Add a section, like “## Experience”, with a line under it");
  // A link's address can hold a long number, such as a post's id.
  const words = text
    .replace(LINK, (raw, label: string, href: string) =>
      /^(?:tel|sms):/iu.test(href) ? raw : label,
    )
    // The page shows a run of spaces as one, so they are read that way here.
    .replace(/[^\S\n]+/gu, " ");
  if (PHONE.test(words) || /\((?:tel|sms):/iu.test(words))
    problems.push("Take out the phone number");
  if (STREET.test(words)) problems.push("Take out the street address");
  return problems;
}
