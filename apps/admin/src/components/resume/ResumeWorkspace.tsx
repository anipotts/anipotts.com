import React, { useEffect, useMemo, useRef, useState } from "react";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  CheckIcon,
  CopySimpleIcon,
  FilePdfIcon,
  GlobeSimpleIcon,
} from "@phosphor-icons/react";
import { resumePath } from "@anipotts/content/resume/link";
import {
  RESUME_TEXT_LIMIT,
  parseResume,
  resumeProblems,
} from "@anipotts/content/resume/text";
import { readEditorialCsrf } from "../../lib/editorial-client";
import { protectedAdminJson } from "../../lib/protected-admin-json";
import type { ResumeAction, ResumeState } from "../../lib/resume-state";
import { UnsentTextCopy } from "../../lib/unsent-text";
import {
  InlineNotice,
  LoadingSkeleton,
  WorkspacePage,
} from "../workspace/Workspace";
import { AutoSizeTextArea } from "../astryx/AutoSizeTextArea";
import { ResumePreview } from "./ResumePreview";
import { SaveStatus, type SaveStatusState } from "../astryx/SaveStatus";
import { Button, IconButton } from "../astryx/WritingControls";
import "./resume-workspace.css";

const URL_PATH = "/api/editorial/resume";
const SAVE_AFTER_MS = 1200;

const PLACEHOLDER = `# Your Name
One line about you
[website](https://example.com)

## Experience
### Role, Company | dates
- What you did`;

const FAILURES: Record<string, string> = {
  changed_elsewhere:
    "Another window saved a newer version. Copy what you need, then reload.",
  not_live: "Your words are saved, but the page didn’t change. Try again.",
  publishing_off: "Publishing is turned off right now",
};

class ResumeError extends Error {}
type Refusal = { error?: string; problems?: string[] };
const refusal = ({ error, problems }: Refusal) =>
  new ResumeError(problems?.[0] ?? FAILURES[error ?? ""]);

type Unsent = { text: string; etag: string | null };
/** Words this browser kept because no save of them landed. A session that ends
 * empties the whole page, so they have to outlive it. */
function readUnsent(copy: UnsentTextCopy): Unsent | null {
  try {
    const left = JSON.parse(copy.find()?.source ?? "null") as Unsent | null;
    return typeof left?.text === "string" ? left : null;
  } catch {
    return null;
  }
}

/** The resume that no page links to. The words save privately as they are
 * typed; the public page changes only when the button is pressed. */
export function ResumeWorkspace({ siteUrl }: { siteUrl: string }) {
  const [state, setState] = useState<ResumeState | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<ResumeAction | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [asking, setAsking] = useState<"take-down" | "new-link" | null>(null);
  const [copied, setCopied] = useState(false);
  // One request at a time, and each one names the copy the last one made.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const etag = useRef<string | null>(null);
  const current = useRef("");
  const saved = useRef("");
  const [unsent] = useState(
    () => new UnsentTextCopy({ kind: "resume", id: "draft" }),
  );
  const kept = useRef(false);

  const keep = () => {
    kept.current = unsent.keep({
      source: JSON.stringify({ text: current.current, etag: etag.current }),
      revision: 0,
    });
  };
  const accept = (next: ResumeState) => {
    etag.current = next.etag;
    saved.current = next.text;
    if (current.current === next.text) unsent.forget();
    setState(next);
    setFailure(null);
  };
  const load = () => {
    setFailure(null);
    protectedAdminJson(URL_PATH)
      .then(async (response) => {
        if (!response.ok) throw new ResumeError();
        const next = (await response.json()) as ResumeState;
        const left = readUnsent(unsent);
        current.current = left?.text ?? next.text;
        accept(next);
        // They save over the copy they were written on, or are refused.
        if (left && left.text !== next.text) etag.current = left.etag;
        setText(current.current);
      })
      .catch(() => setFailure("Your resume couldn’t be loaded"));
  };
  useEffect(load, []);

  const send = (action: ResumeAction) => {
    const run = queue.current.then(async () => {
      if (action === "save" && current.current === saved.current) return;
      setBusy(action);
      try {
        const response = await protectedAdminJson(URL_PATH, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Editorial-CSRF": await readEditorialCsrf(),
          },
          body: JSON.stringify({
            action,
            text: current.current,
            etag: etag.current,
          }),
        });
        const body = (await response.json()) as ResumeState & Refusal;
        // The words saved even though the page didn't change, so go on from them.
        if (!response.ok && body.error !== "not_live") throw refusal(body);
        if (action === "take-down") {
          // It works from an old copy too, and answers with the newest words.
          // Taking those as this window's would let it save over them.
          setState((was) => was && { ...was, live: body.live });
          setFailure(null);
        } else {
          accept(body);
          // Typed while that ran: they now go on top of the copy it made.
          if (current.current !== body.text) keep();
        }
        if (!response.ok) throw refusal(body);
      } catch (error) {
        setFailure(
          (error instanceof ResumeError && error.message) ||
            (action === "save"
              ? "Not saved yet. Your words are still here."
              : "That didn’t go through. Try again."),
        );
      } finally {
        setBusy(null);
      }
    });
    queue.current = run;
    return run;
  };

  const unsaved = Boolean(state) && text !== state!.text;
  useEffect(() => {
    if (!unsaved) return;
    const timer = setTimeout(() => void send("save"), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text, unsaved]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (current.current === saved.current || kept.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const resume = useMemo(() => parseResume(text), [text]);
  const problems = useMemo(() => resumeProblems(text), [text]);
  const live = state?.live ?? null;
  const link = live && new URL(resumePath(live.code), siteUrl).href;
  const upToDate = Boolean(live?.isCurrent) && !unsaved;
  const status: SaveStatusState = failure
    ? unsaved
      ? "save-failed"
      : "publish-failed"
    : unsaved || busy === "save"
      ? "saving"
      : busy === "publish"
        ? "publishing"
        : !live
          ? "draft"
          : upToDate
            ? "live"
            : "edited";

  return (
    <WorkspacePage
      title="Resume"
      badge={state && <SaveStatus state={status} />}
      actions={
        state && (
          <>
            {link && (
              <Button
                label={copied ? "Copied" : "Copy link"}
                icon={
                  copied ? (
                    <CheckIcon weight="regular" aria-hidden="true" />
                  ) : (
                    <CopySimpleIcon weight="regular" aria-hidden="true" />
                  )
                }
                variant={upToDate ? "primary" : "secondary"}
                onClick={() =>
                  void navigator.clipboard?.writeText(link).then(
                    () => setCopied(true),
                    () => setFailure("The link couldn’t be copied"),
                  )
                }
              />
            )}
            {!upToDate && (
              <Button
                label={live ? "Update" : "Put it live"}
                variant="primary"
                isLoading={busy === "publish"}
                isDisabled={problems.length > 0 || busy !== null}
                onClick={() => void send("publish")}
              />
            )}
          </>
        )
      }
    >
      {failure && (
        <InlineNotice
          tone="error"
          title={failure}
          action={
            <Button
              label={state && unsaved ? "Try again" : "Reload"}
              size="sm"
              variant="ghost"
              onClick={() => {
                if (!state) load();
                else if (failure === FAILURES.changed_elsewhere || !unsaved) {
                  // The notice said to copy them first.
                  unsent.forget();
                  current.current = saved.current;
                  window.location.reload();
                } else void send("save");
              }}
            />
          }
        />
      )}
      {!state && !failure && (
        <LoadingSkeleton rows={14} columns={2} label="your resume" />
      )}
      {state && (
        <>
          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
            <Text color="secondary" className="resume-link-text">
              {link
                ? `${link.replace(/^https?:\/\//u, "")} opens for anyone who has it`
                : "Only you can see this. Live, it opens for anyone who has its link."}
            </Text>
            <HStack gap={1} vAlign="center" wrap="wrap">
              {state.text.trim() && (
                <IconButton
                  label="Open the PDF"
                  tooltip={unsaved ? "Saving first" : "Open the PDF"}
                  isDisabled={unsaved}
                  variant="ghost"
                  icon={<FilePdfIcon weight="regular" aria-hidden="true" />}
                  href={`${URL_PATH}?pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              )}
              {link && (
                <>
                  <IconButton
                    label="Open the page"
                    tooltip="Open the page"
                    variant="ghost"
                    icon={
                      <GlobeSimpleIcon weight="regular" aria-hidden="true" />
                    }
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                  {asking ? (
                    <>
                      <Button
                        label={
                          asking === "take-down"
                            ? "Yes, take it down"
                            : "Yes, end the old link"
                        }
                        size="sm"
                        variant="secondary"
                        isLoading={busy === asking}
                        onClick={() =>
                          void send(asking).then(() => setAsking(null))
                        }
                      />
                      <Button
                        label="Keep it"
                        size="sm"
                        variant="ghost"
                        onClick={() => setAsking(null)}
                      />
                    </>
                  ) : (
                    <>
                      <Button
                        label="New link"
                        size="sm"
                        variant="ghost"
                        onClick={() => setAsking("new-link")}
                      />
                      <Button
                        label="Take it down"
                        size="sm"
                        variant="ghost"
                        onClick={() => setAsking("take-down")}
                      />
                    </>
                  )}
                </>
              )}
            </HStack>
          </HStack>
          <Grid
            columns={{ minWidth: 400, max: 2 }}
            gap={6}
            align="start"
            maxWidth="calc(2 * var(--admin-measure) + var(--spacing-6))"
          >
            <VStack gap={2}>
              <AutoSizeTextArea
                label="Your resume"
                placeholder={PLACEHOLDER}
                isLabelHidden
                value={text}
                status={
                  text && problems.length
                    ? { type: "error", message: problems.join(". ") }
                    : undefined
                }
                onChange={(value) => {
                  const next = value.slice(0, RESUME_TEXT_LIMIT);
                  current.current = next;
                  keep();
                  setText(next);
                }}
              />
            </VStack>
            {text.trim() && <ResumePreview resume={resume} />}
          </Grid>
        </>
      )}
    </WorkspacePage>
  );
}
