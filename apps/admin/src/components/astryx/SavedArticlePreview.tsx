import React, { useEffect, useId, useRef, useState } from "react";
import { AdminSkeleton } from "./AdminFeedback";
import { VStack } from "@astryxdesign/core/VStack";
import { Banner } from "./WritingControls";
import { Button } from "./WritingControls";
import {
  previewStatusType,
  type PreviewStatus,
} from "../../lib/preview-status";
const failures = {
  unavailable:
    "The preview could not load. Retry, or return to editing to check your session.",
  stale:
    "This preview no longer matches the saved draft. Return to editing and reopen Preview.",
  "invalid-source": "Correct the draft source before previewing.",
  "source-only":
    "Review this content in Source. A visual preview is unavailable for these changes.",
};
/** The sandboxed frame must identify this exact navigation before its status or size is trusted. */
export function SavedArticlePreview({
  src,
  title,
}: {
  src: string;
  title: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const id = useId();
  const [attempt, setAttempt] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof document === "undefined") return "light";
    const explicit = document.documentElement.dataset.theme;
    if (explicit === "light" || explicit === "dark") return explicit;
    return typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });
  useEffect(() => {
    const root = document.documentElement;
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    const sync = () => {
      const explicit = root.dataset.theme;
      setTheme(
        explicit === "light" || explicit === "dark"
          ? explicit
          : system?.matches
            ? "dark"
            : "light",
      );
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    system?.addEventListener("change", sync);
    sync();
    return () => {
      observer.disconnect();
      system?.removeEventListener("change", sync);
    };
  }, []);
  const request = `${id}:${src}:${attempt}:${theme}`;
  const frameUrl = new URL(src, "https://admin.anipotts.com");
  frameUrl.searchParams.set("embedded", "1");
  frameUrl.searchParams.set("theme", theme);
  frameUrl.searchParams.set("previewRequest", request);
  const frameSrc = frameUrl.pathname + frameUrl.search;
  const [result, setResult] = useState<{
    request: string;
    status: PreviewStatus | "loading";
  }>({ request, status: "loading" });
  const status = result.request === request ? result.status : "loading";
  const [height, setHeight] = useState(800);
  // Start navigation only after the receiver is installed. A cached frame can
  // report readiness before React flushes passive effects. The frame keeps its
  // previous address until then: clearing it mid-load makes WebKit drop the
  // next navigation.
  const [navigatedSrc, setNavigatedSrc] = useState<string | undefined>();
  useEffect(() => {
    setHeight(800);
    setResult({ request, status: "loading" });
    const timeout = window.setTimeout(
      () =>
        setResult((current) =>
          current.request === request && current.status === "loading"
            ? { request, status: "unavailable" }
            : current,
        ),
      15000,
    );
    const receive = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.data?.request !== request
      )
        return;
      if (event.data.type === previewStatusType) {
        const next = event.data.status;
        if (
          typeof next === "string" &&
          (next === "ready" || Object.hasOwn(failures, next))
        ) {
          window.clearTimeout(timeout);
          setResult({ request, status: next as PreviewStatus });
        }
      } else if (event.data.type === "editorial-preview-size") {
        const next = event.data.height;
        if (
          typeof next === "number" &&
          Number.isFinite(next) &&
          next >= 100 &&
          next <= 100000
        )
          setHeight(Math.ceil(next));
      }
    };
    window.addEventListener("message", receive);
    setNavigatedSrc(frameSrc);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", receive);
    };
  }, [request]);
  return (
    <VStack gap={3}>
      {status === "loading" && <AdminSkeleton kind="preview" />}
      {status !== "loading" && status !== "ready" && (
        <VStack gap={2}>
          <Banner
            role="alert"
            status="error"
            title="Preview unavailable"
            description={failures[status]}
          />
          <Button
            label="Retry preview"
            size="sm"
            variant="secondary"
            onClick={() => setAttempt((current) => current + 1)}
          />
        </VStack>
      )}
      <iframe
        ref={frame}
        src={navigatedSrc}
        title={title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="document-preview"
        aria-busy={status === "loading"}
        hidden={status !== "ready"}
        style={{ height, display: status === "ready" ? undefined : "none" }}
      />
    </VStack>
  );
}
