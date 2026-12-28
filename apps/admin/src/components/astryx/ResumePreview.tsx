import React from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import {
  resumeBlocks,
  type Resume,
  type ResumeSpan,
} from "@anipotts/content/resume/text";

const Words = ({ spans }: { spans: ResumeSpan[] }) =>
  spans.map(({ text, href }, index) =>
    href ? (
      <a key={index} href={href} target="_blank" rel="noopener noreferrer">
        {text}
      </a>
    ) : (
      text
    ),
  );

/** The words as a sheet of paper, in the order and shape the PDF has. */
export function ResumePreview({ resume }: { resume: Resume }) {
  return (
    <section className="resume-sheet" aria-label="Preview">
      <h2>{resume.name || "Your name"}</h2>
      {resume.intro.map((line, index) => (
        <p key={index} data-quiet="true">
          <Words spans={line} />
        </p>
      ))}
      {resume.sections.map(({ title, entries }, at) => (
        <section key={at}>
          <h3>{title}</h3>
          {entries.map((entry, index) => (
            <VStack key={index} className="resume-sheet-entry">
              {entry.title && (
                <HStack
                  hAlign="between"
                  wrap="wrap"
                  gap={4}
                  className="resume-sheet-head"
                >
                  <h4>
                    <Words spans={entry.title} />
                  </h4>
                  {entry.when && <p data-quiet="true">{entry.when}</p>}
                </HStack>
              )}
              {resumeBlocks(entry.lines).map(({ kind, lines }, block) =>
                kind === "point" ? (
                  <ul key={block}>
                    {lines.map((spans, line) => (
                      <li key={line}>
                        <Words spans={spans} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  lines.map((spans, line) => (
                    <p key={`${block}-${line}`}>
                      <Words spans={spans} />
                    </p>
                  ))
                ),
              )}
            </VStack>
          ))}
        </section>
      ))}
    </section>
  );
}
