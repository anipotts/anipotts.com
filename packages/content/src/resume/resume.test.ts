import { describe, expect, it } from "vitest";
import { isResumeCode, newResumeCode, readLiveResume } from "./link.ts";
import { resumeFileName, resumePdf } from "./pdf.ts";
import { SAMPLE_RESUME } from "./sample.ts";
import { parseResume, resumeProblems, resumeSpans } from "./text.ts";

describe("resume text", () => {
  it("reads a name, lines about it, and dated entries", () => {
    const resume = parseResume(SAMPLE_RESUME);
    expect(resume.name).toBe("Sam Rivera");
    expect(resume.intro).toHaveLength(2);
    expect(resume.sections.map(({ title }) => title)).toEqual([
      "Experience",
      "Projects",
      "Education",
      "Skills",
    ]);
    expect(resume.sections[0]!.entries[0]).toMatchObject({
      title: [{ text: "Software engineer, Example Labs" }],
      when: "Mar 2025 to now",
      lines: [{ kind: "text" }, { kind: "point" }, { kind: "point" }],
    });
    expect(resume.sections[3]!.entries[0]!.title).toBeNull();
  });
  it("links only to addresses the site would link to", () => {
    expect(resumeSpans("a [b](https://example.com), c")).toEqual([
      { text: "a " },
      { text: "b", href: "https://example.com" },
      { text: ", c" },
    ]);
    expect(resumeSpans("[b](javascript:alert)")).toEqual([{ text: "b" }]);
    expect(resumeSpans("[b](http://example.com)")).toEqual([{ text: "b" }]);
  });
  it("keeps a phone number and a street address off the page", () => {
    expect(resumeProblems(SAMPLE_RESUME)).toEqual([]);
    const withLine = (line: string) =>
      resumeProblems(
        SAMPLE_RESUME.replace("## Experience", `${line}\n\n## Experience`),
      );
    for (const phone of [
      "(555) 010-0199",
      "555-010-0199",
      "+1 555 010 0199",
      "(555)  010-0199",
      "555 \t 010   0199",
      "5550100199",
    ])
      expect(withLine(phone)).toEqual(["Take out the phone number"]);
    expect(withLine("[call](tel:123)")).toEqual(["Take out the phone number"]);
    expect(withLine("12 Example Street, Springfield")).toEqual([
      "Take out the street address",
    ]);
    expect(withLine("[a post](https://example.com/p/5550100199)")).toEqual([]);
    expect(withLine("Grew it from 1200 to 45000 people, 2023-2025")).toEqual(
      [],
    );
  });
  it("asks for a name and something to say", () => {
    expect(resumeProblems("hello")).toHaveLength(2);
  });
});

describe("resume link", () => {
  it("makes codes that pass its own check and do not repeat", () => {
    const codes = Array.from({ length: 200 }, newResumeCode);
    expect(codes.every(isResumeCode)).toBe(true);
    expect(new Set(codes).size).toBe(200);
  });
  it("refuses a stored copy it does not understand", () => {
    const live = {
      version: 1,
      code: newResumeCode(),
      text: "x",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    expect(readLiveResume(live)).toEqual(live);
    for (const change of [{ version: 2 }, { code: "short" }, { text: 1 }])
      expect(readLiveResume({ ...live, ...change })).toBeNull();
    expect(readLiveResume(null)).toBeNull();
  });
});

describe("resume pdf", () => {
  const read = (text: string) =>
    new TextDecoder().decode(resumePdf(parseResume(text)));
  it("is a one page file whose table points at its objects", () => {
    const file = read(SAMPLE_RESUME);
    expect(file.startsWith("%PDF-1.4\n")).toBe(true);
    expect(file).toContain("/Count 1 ");
    const offsets = [...file.matchAll(/^(\d{10}) 00000 n $/gmu)].map(([, at]) =>
      Number(at),
    );
    offsets.forEach((offset, index) =>
      expect(file.slice(offset)).toMatch(
        new RegExp(`^${index + 1} 0 obj`, "u"),
      ),
    );
    expect(file).toContain("/URI (https://anipotts.com/work)");
    expect(file).toContain("(\\\\ and all\\)");
  });
  it("goes on to a second page when one is not enough", () => {
    const long = `# A\n## B\n${Array.from({ length: 90 }, (_, at) => `- point ${at}`).join("\n")}`;
    const file = read(long);
    expect(file).toContain("/Count 2 ");
    expect(file).toContain("(point 89)");
  });
  it("breaks an address longer than a line instead of running off the page", () => {
    const address = `example.com/${"a-long-part/".repeat(14)}end`;
    const file = read(`# A\n## B\n- See ${address} [now](/work), then go`);
    const shown = [
      ...file.matchAll(/ ([\d.]+) Tf ([\d.]+) [\d.]+ Td \((.*?)\) Tj/gu),
    ];
    expect(shown.map(([, , , text]) => text).join("")).toContain(address);
    // Helvetica averages about half its size a letter.
    for (const [, size, x, text] of shown)
      expect(Number(x) + text!.length * Number(size) * 0.4).toBeLessThan(612);
  });
  it("puts dates too long for the title's line under it", () => {
    const when =
      "January 2019 to December 2020 (internship), January 2021 to December 2023 (part-time), January 2024 to present";
    const file = read(
      `# A\n## B\n### Software engineer, Example Labs | ${when}`,
    );
    expect(file).toContain("(Software engineer, Example Labs) Tj");
    expect(file).toContain("(January 2019 to December 2020 \\(internship\\)");
  });
  it("names the download after the person", () => {
    expect(resumeFileName(parseResume("# Zoë O’Neil"))).toBe(
      "zoe-oneil-resume.pdf",
    );
  });
});
