import { siteConfig } from "../public/site-config.ts";
import type { Resume, ResumeSpan } from "./text.ts";
import { BOLD, REGULAR } from "./widths.ts";

/** Draws a resume as a PDF: US letter, black on white, real text in reading
 * order, so hiring software and people read the same thing. It uses the
 * Helvetica every PDF reader has, and shrinks a little to stay on one page
 * before it starts a second. */
const WIDTH = 612;
const HEIGHT = 792;
const SIDE = 54;
const EDGE = 48;
const INK = "0.04 0.11 0.2 rg";
const QUIET = "0.3 0.37 0.46 rg";
const BLUE = "0.05 0.23 0.74 rg";

type Face = "regular" | "bold";
type Word = { bytes: number[]; width: number; href?: string; glued: boolean };
type Link = {
  page: number;
  box: [number, number, number, number];
  href: string;
};

const SPECIAL: Record<string, number> = {
  "€": 128,
  "‚": 130,
  ƒ: 131,
  "„": 132,
  "…": 133,
  "†": 134,
  "‡": 135,
  ˆ: 136,
  "‰": 137,
  Š: 138,
  "‹": 139,
  Œ: 140,
  Ž: 142,
  "‘": 145,
  "’": 146,
  "“": 147,
  "”": 148,
  "•": 149,
  "–": 150,
  "—": 151,
  "˜": 152,
  "™": 153,
  š: 154,
  "›": 155,
  œ: 156,
  ž: 158,
  Ÿ: 159,
};

/** The font's own encoding. A letter it lacks loses its accent, or shows "?". */
function encode(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const direct = byteOf(character);
    if (direct !== null) bytes.push(direct);
    else {
      const plain = byteOf(character.normalize("NFKD")[0]!);
      if (plain !== null) bytes.push(plain);
      else if (!/\p{M}|\p{Cf}/u.test(character)) bytes.push(63);
    }
  }
  return bytes;
}

function byteOf(character: string): number | null {
  const code = character.codePointAt(0)!;
  if ((code >= 32 && code < 127) || (code >= 160 && code < 256)) return code;
  return SPECIAL[character] ?? null;
}

const measure = (bytes: number[], face: Face, size: number) =>
  (bytes.reduce(
    (sum, byte) => sum + (face === "bold" ? BOLD : REGULAR)[byte - 32]!,
    0,
  ) *
    size) /
  1000;

const literal = (bytes: number[]) =>
  bytes
    .map((byte) =>
      byte === 40 || byte === 41 || byte === 92
        ? `\\${String.fromCharCode(byte)}`
        : byte > 126
          ? `\\${byte.toString(8)}`
          : String.fromCharCode(byte),
    )
    .join("");

/** Words with their widths. A link's end touching a comma stays touching. */
function wordsOf(spans: ResumeSpan[], face: Face, size: number): Word[] {
  const words: Word[] = [];
  let glued = false;
  for (const { text, href } of spans) {
    if (/^\s/u.test(text)) glued = false;
    for (const part of text.split(/\s+/u).filter(Boolean)) {
      const bytes = encode(part);
      words.push({ bytes, width: measure(bytes, face, size), href, glued });
      glued = false;
    }
    glued = !/\s$/u.test(text);
  }
  return words;
}

/** Words with nothing between them, which stay on one line together. */
function touching(words: Word[]): Word[][] {
  const groups: Word[][] = [];
  for (const word of words)
    if (word.glued && groups.length) groups.at(-1)!.push(word);
    else groups.push([word]);
  return groups;
}

class Sheet {
  pages: string[][] = [[]];
  links: Link[] = [];
  y = HEIGHT - EDGE;

  /** Starts a page when what comes next would not fit on this one. */
  room(height: number) {
    if (this.y - height >= EDGE) return;
    this.pages.push([]);
    this.y = HEIGHT - EDGE;
  }

  show(
    bytes: number[],
    x: number,
    y: number,
    face: Face,
    size: number,
    color: string,
  ) {
    this.pages
      .at(-1)!
      .push(
        `BT ${color} /${face === "bold" ? "F2" : "F1"} ${size.toFixed(2)} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${literal(bytes)}) Tj ET`,
      );
  }

  /** Sets words across `width`, line under line, and moves down past them. */
  flow(
    spans: ResumeSpan[],
    {
      size,
      face = "regular",
      color = INK,
      x = SIDE,
      width = WIDTH - SIDE - x,
      leading = 1.36,
    }: {
      size: number;
      face?: Face;
      color?: string;
      x?: number;
      width?: number;
      leading?: number;
    },
  ) {
    const space = measure([32], face, size);
    const lines: Word[][] = [[]];
    let used = 0;
    const add = (word: Word, gap: number) => {
      lines.at(-1)!.push(word);
      used += gap + word.width;
    };
    const next = () => {
      if (lines.at(-1)!.length) lines.push([]);
      used = 0;
    };
    for (const group of touching(wordsOf(spans, face, size))) {
      const whole = group.reduce((sum, word) => sum + word.width, 0);
      if (used + (used && space) + whole > width) next();
      if (whole <= width) {
        group.forEach((word, at) => add(word, at || !used ? 0 : space));
        continue;
      }
      // Longer than a whole line, such as a long address: it breaks anywhere.
      for (const word of group) {
        let piece: Word = { ...word, bytes: [], width: 0 };
        for (const byte of word.bytes) {
          const wide = measure([byte], face, size);
          if (used + piece.width + wide > width) {
            if (piece.bytes.length) add(piece, 0);
            next();
            piece = { ...word, bytes: [], width: 0, glued: true };
          }
          piece.bytes.push(byte);
          piece.width += wide;
        }
        add(piece, 0);
      }
    }
    for (const line of lines) {
      this.room(size * leading);
      this.y -= size * leading;
      let at = x;
      // One run of words with the same look is one piece of text, so copying
      // it out gives whole sentences.
      let run: { bytes: number[]; x: number; href?: string } | null = null;
      const end = () => {
        if (!run) return;
        this.show(
          run.bytes,
          run.x,
          this.y,
          face,
          size,
          run.href ? BLUE : color,
        );
        if (run.href)
          this.links.push({
            page: this.pages.length - 1,
            box: [run.x, this.y - size * 0.25, at, this.y + size * 0.85],
            href: run.href,
          });
        run = null;
      };
      line.forEach((word, index) => {
        const gap = index > 0 && !word.glued;
        if (run && gap && !(run.href && run.href !== word.href))
          run.bytes.push(32);
        if (run && run.href !== word.href) end();
        if (gap) at += space;
        run ??= { bytes: [], x: at, href: word.href };
        run.bytes.push(...word.bytes);
        at += word.width;
      });
      end();
    }
  }
}

function draw(resume: Resume, size: number): Sheet {
  const sheet = new Sheet();
  sheet.flow([{ text: resume.name }], {
    size: size * 2.2,
    face: "bold",
    leading: 1,
  });
  sheet.y -= size * 0.45;
  for (const line of resume.intro) sheet.flow(line, { size, color: QUIET });
  for (const section of resume.sections) {
    // A heading never sits alone at the foot of a page.
    sheet.room(size * 6);
    sheet.y -= size * 1.15;
    sheet.flow([{ text: section.title }], {
      size: size * 1.2,
      face: "bold",
      color: BLUE,
    });
    sheet.y -= size * 0.1;
    section.entries.forEach((entry, index) => {
      if (index) sheet.y -= size * 0.6;
      if (entry.title) {
        sheet.room(size * 3);
        const when = encode(entry.when ?? "");
        const wide = measure(when, "regular", size);
        // Dates too long to share the line go under the title instead.
        const beside = wide > 0 && wide < (WIDTH - SIDE * 2) * 0.45;
        const top = sheet.y - size * 1.36;
        const page = sheet.pages.at(-1)!;
        sheet.flow(entry.title, {
          size,
          face: "bold",
          width: WIDTH - SIDE * 2 - (beside ? wide + size * 1.5 : 0),
        });
        if (beside)
          page.push(
            `BT ${QUIET} /F1 ${size.toFixed(2)} Tf ${(WIDTH - SIDE - wide).toFixed(2)} ${top.toFixed(2)} Td (${literal(when)}) Tj ET`,
          );
        else if (entry.when)
          sheet.flow([{ text: entry.when }], { size, color: QUIET });
      }
      for (const line of entry.lines) {
        if (line.kind === "text") sheet.flow(line.spans, { size });
        else {
          sheet.room(size * 1.36);
          sheet.show(
            [149],
            SIDE + 2,
            sheet.y - size * 1.36,
            "regular",
            size,
            QUIET,
          );
          sheet.flow(line.spans, { size, x: SIDE + size * 1.2 });
        }
      }
    });
  }
  return sheet;
}

const utf16 = (text: string) =>
  `<FEFF${[...Array(text.length).keys()]
    .map((at) => text.charCodeAt(at).toString(16).padStart(4, "0"))
    .join("")}>`;

export function resumePdf(resume: Resume): Uint8Array<ArrayBuffer> {
  let sheet = draw(resume, 10.5);
  for (const size of [10, 9.5, 9])
    if (sheet.pages.length > 1) sheet = draw(resume, size);
  // Still two pages at the smallest size: then at a size that reads well.
  if (sheet.pages.length > 1) sheet = draw(resume, 10.5);

  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const count = sheet.pages.length;
  const pageId = (index: number) => 6 + index * 2;
  add(
    "<< /Type /Catalog /Pages 2 0 R /Lang (en) /MarkInfo << /Marked false >> >>",
  );
  add(
    `<< /Type /Pages /Count ${count} /Kids [${sheet.pages.map((_, index) => `${pageId(index)} 0 R`).join(" ")}] >>`,
  );
  for (const font of ["Helvetica", "Helvetica-Bold"])
    add(
      `<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`,
    );
  add(
    `<< /Title ${utf16(`${resume.name} resume`)} /Author ${utf16(resume.name)} >>`,
  );
  sheet.pages.forEach((page, index) => {
    const links = sheet.links
      .filter((link) => link.page === index)
      .map(
        ({ box, href }) =>
          `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${box.map((side) => side.toFixed(2)).join(" ")}] /A << /S /URI /URI (${literal([...new TextEncoder().encode(absolute(href))])}) >> >>`,
      );
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId(index) + 1} 0 R /Annots [${links.join(" ")}] >>`,
    );
    const body = page.join("\n");
    add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  });

  let file = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  // Everything above is ASCII, so a character is a byte and offsets are right.
  return new TextEncoder().encode(file);
}

/** The site's own pages are written as paths, which mean nothing in a file.
 * Parsing also escapes whatever the address holds that is not ASCII. */
const absolute = (href: string) => new URL(href, siteConfig.url).href;

/** The name a download gets, in letters every system can save. */
export const resumeFileName = (resume: Resume) =>
  `${
    resume.name
      .normalize("NFKD")
      .replace(/[^\w\s-]/gu, "")
      .trim()
      .replace(/\s+/gu, "-")
      .toLowerCase() || "my"
  }-resume.pdf`;
