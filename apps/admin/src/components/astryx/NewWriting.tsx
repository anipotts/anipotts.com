import { AuthReentry } from "./AuthReentry";
import {
  adminNavigationEvent,
  commitAdminNavigation,
} from "../../lib/editorial-navigation";
import { editorialReturnPath } from "../../lib/editorial-return-path";
import {
  protectedAdminJson,
  protectedSessionIsLocked,
  watchProtectedSession,
} from "../../lib/protected-admin-json";
import { dispatchEditorialRecordCreated } from "../../lib/editorial-inventory-events";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { TextInput } from "./WritingControls";
import { Button } from "./WritingControls";
import { IconButton } from "./WritingControls";
import { Banner } from "./WritingControls";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import { AutoSizeTextArea } from "./AutoSizeTextArea";
import { EditorActionBar } from "./EditorActionBar";
import { writingId, validWritingId } from "../../lib/writing-draft";
import { logoutGenerationKey } from "../../lib/editorial-logout";
import { readEditorialCsrf } from "../../lib/editorial-client";

class DraftCreationError extends Error {}
/** The address is taken: the field names it and links to the record. */
class AddressTakenError extends DraftCreationError {}

/** Addresses tried for one title before asking. */
const LAST_ATTEMPT = 9;
const unconfirmedCreation = "Couldn’t confirm draft creation";

/** An address as it is typed: lowercase, hyphens for anything else, and a
 * trailing hyphen kept so the next word can follow it. */
function typedAddress(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-/u, "")
    .slice(0, 120);
}

/** An address keyboard: no capitals, corrections or spelling marks. */
const ADDRESS_HINTS: Record<string, string> = {
  inputmode: "url",
  autocapitalize: "none",
  autocorrect: "off",
  autocomplete: "off",
  spellcheck: "false",
  enterkeyhint: "go",
};
function addressHints(input: HTMLInputElement | null) {
  if (!input) return;
  for (const [name, value] of Object.entries(ADDRESS_HINTS))
    input.setAttribute(name, value);
}

type NewWritingProps = {
  recordKind?: "writing" | "work";
  back?: { href: string; label: string; name?: string };
  /** Open the created draft in place. Without it the page navigates. */
  onCreated?: (record: { kind: "writing" | "work"; id: string }) => void;
};
export function NewWriting(props: NewWritingProps) {
  const { recordKind = "writing" } = props;
  return <NewWritingForm key={recordKind} {...props} recordKind={recordKind} />;
}
/**
 * Create is the editor itself: a large title and, under it, the address it
 * derives with a pencil to change it. Start writing or Return explicitly
 * creates the private draft and opens it. Until then, the title stays in
 * this tab and navigation warns before abandoning it.
 */
function NewWritingForm({
  recordKind = "writing",
  back,
  onCreated,
}: NewWritingProps) {
  const project = recordKind === "work";
  const collection = project ? "projects" : "writing";
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [customSlug, setCustomSlug] = useState(false);
  const [editingSlug, setEditingSlug] = useState(false);
  const [error, setError] = useState("");
  const [taken, setTaken] = useState(false);
  const titleHost = useRef<HTMLDivElement>(null);
  /** The pencil opened the address field: it takes focus as it mounts, in
   * the same tap, so a phone keeps its keyboard. */
  const focusAddress = useRef(false);
  const addressField = useCallback((input: HTMLInputElement | null) => {
    addressHints(input);
    if (input && focusAddress.current) {
      focusAddress.current = false;
      input.focus();
    }
  }, []);
  const form = useRef<HTMLFormElement>(null);

  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  /** Fields open once the page runs, so nothing typed earlier is dropped. */
  const [ready, setReady] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  /** Typed input the server has not confirmed. Set as the input happens,
   * before React renders, so an immediate click or unload still warns. */
  const unsaved = useRef(false);
  const [leaveError, setLeaveError] = useState("");
  const typed = useRef({ title, slug });
  typed.current = { title, slug };
  const changed = () => {
    unsaved.current = true;
    setLeaveError("");
  };
  const active = useRef(true);
  const heldUnsaved = useRef(false);
  const createAbort = useRef<AbortController | null>(null);
  const [loggedOut, setLoggedOut] = useState(false);
  useEffect(() => {
    if (!ready || loggedOut) return;
    const field = titleHost.current?.querySelector("textarea");
    if (!field) return;
    field.setAttribute("enterkeyhint", "go");
    field.setAttribute("autocapitalize", "off");
    // A hardware keyboard starts typing at once; a phone waits for a tap, so
    // the keyboard never covers the page before it is wanted.
    if (window.matchMedia?.("(pointer: fine)").matches) field.focus();
  }, [ready, loggedOut]);
  useEffect(() => {
    active.current = true;
    if (!protectedSessionIsLocked()) setReady(true);
    const logout = (event: Event) => {
      if (event instanceof StorageEvent && event.key !== logoutGenerationKey)
        return;
      const preserveInput =
        event instanceof CustomEvent && event.detail !== "logout";
      heldUnsaved.current =
        preserveInput && Boolean(typed.current.title || typed.current.slug);
      active.current = false;
      createAbort.current?.abort();
      request.current = null;
      setLoggedOut(true);
      if (!preserveInput) {
        setTitle("");
        setSlug("");
      }
      setError("");
    };
    const stopWatching = watchProtectedSession((reason) =>
      logout(new CustomEvent("session-lock", { detail: reason })),
    );
    window.addEventListener("storage", logout);
    window.addEventListener(logoutGenerationKey, logout);
    return () => {
      stopWatching();
      active.current = false;
      createAbort.current?.abort();
      window.removeEventListener("storage", logout);
      window.removeEventListener(logoutGenerationKey, logout);
    };
  }, []);
  const leaveDocument = (href: string) => {
    if (!active.current || protectedSessionIsLocked()) return;
    if (pending.current) {
      setLeaveError("Wait for draft creation before leaving.");
      return;
    }
    if (
      unsaved.current &&
      !window.confirm(
        "Leave without creating this draft? Your title has not been saved.",
      )
    )
      return;
    commitAdminNavigation(href);
  };
  const leaveDocumentRef = useRef(leaveDocument);
  leaveDocumentRef.current = leaveDocument;
  useEffect(() => {
    const requested = (event: Event) => {
      if (
        !active.current ||
        !(event instanceof CustomEvent) ||
        typeof event.detail !== "string"
      )
        return;
      event.preventDefault();
      leaveDocumentRef.current(event.detail);
    };
    const linked = (event: MouseEvent) => {
      if (
        !active.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self")
      )
        return;
      const url = new URL(anchor.href);
      if (
        url.origin !== window.location.origin ||
        (url.pathname === window.location.pathname &&
          url.search === window.location.search)
      )
        return;
      event.preventDefault();
      leaveDocumentRef.current(anchor.href);
    };
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (
        heldUnsaved.current ||
        (active.current && (pending.current || unsaved.current))
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener(adminNavigationEvent, requested);
    // Run before React's sidebar handler can commit an in-document route.
    document.addEventListener("click", linked, true);
    window.addEventListener("beforeunload", preventLoss);
    return () => {
      window.removeEventListener(adminNavigationEvent, requested);
      document.removeEventListener("click", linked, true);
      window.removeEventListener("beforeunload", preventLoss);
    };
  }, []);
  const valid =
    ready &&
    !loggedOut &&
    Boolean(title.trim()) &&
    title.length <= 300 &&
    validWritingId(slug);
  /** A title used before gets a number after its address. An address the
   * author chose is theirs to change. */
  async function create(address = slug, attempt = 1): Promise<void> {
    if (!valid || pending.current || !active.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    const abort = new AbortController();
    createAbort.current = abort;
    const key = JSON.stringify([title.trim(), address]);
    if (request.current?.key !== key)
      request.current = { key, id: crypto.randomUUID() };
    changed();
    try {
      const csrf = await readEditorialCsrf(
        AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
      ).catch(() => {
        throw new DraftCreationError(
          "Your session needs refreshing. Your title is still here.",
        );
      });
      if (!active.current || abort.signal.aborted) return;
      const response = await protectedAdminJson(
        `/api/editorial/create?kind=${recordKind}&id=${encodeURIComponent(address)}`,
        {
          method: "POST",
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
          headers: {
            "Content-Type": "application/json",
            "X-Editorial-CSRF": csrf,
          },
          body: JSON.stringify({
            title: title.trim(),
            expectedRevision: 0,
            requestId: request.current.id,
          }),
        },
      );
      const result = await response.json();
      if (!active.current || abort.signal.aborted) return;
      if (!response.ok || !result.ok)
        throw response.status === 409
          ? new AddressTakenError(
              result.error === "record_deleted"
                ? `You deleted ${project ? "a project" : "an article"} at this address`
                : project
                  ? "A project already uses this address"
                  : "An article already uses this address",
            )
          : new DraftCreationError(unconfirmedCreation);
      // The library in this tab and in other open tabs lists the new draft
      // without a reload.
      if (result.draft)
        dispatchEditorialRecordCreated({
          record: { kind: recordKind, id: address },
          title: title.trim(),
          summary: "",
          revision: result.draft.revision,
          updatedAt: new Date(result.draft.updatedAt).toISOString(),
        });
      // The server confirmed the created record, so leaving no longer risks
      // losing this form.
      unsaved.current = false;
      pending.current = false;
      if (onCreated) onCreated({ kind: recordKind, id: address });
      else window.location.assign(`/content/${collection}/${address}`);
    } catch (error) {
      if (!active.current || abort.signal.aborted) return;
      if (
        error instanceof AddressTakenError &&
        !customSlug &&
        attempt < LAST_ATTEMPT
      ) {
        const next = `${slug.slice(0, 110).replace(/-+$/u, "")}-${attempt + 1}`;
        setSlug(next);
        pending.current = false;
        return await create(next, attempt + 1);
      }
      setTaken(error instanceof AddressTakenError);
      if (error instanceof AddressTakenError) setEditingSlug(true);
      setError(
        error instanceof DraftCreationError
          ? error.message
          : unconfirmedCreation,
      );
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  const addressLabel = project ? "Project address" : "Article address";
  const path = `/${project ? "work" : "writing"}/`;
  const slugError =
    slug && !validWritingId(slug)
      ? "Lowercase letters, numbers and hyphens"
      : taken
        ? error
        : undefined;
  if (loggedOut)
    return (
      <VStack gap={3}>
        <Banner
          role="alert"
          status="warning"
          title="Session ended. Sign in again to resume."
        />
        {(title || slug) && (
          <>
            <p>
              Your unsaved title and address are still in this tab. Copy them or
              download them before signing in again.
            </p>
            <p>Title: {title}</p>
            <p>Address: {slug}</p>
            <Button
              label="Download current draft"
              clickAction={() => {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify({ title, slug }, null, 2)], {
                    type: "application/json",
                  }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = "unfinished-draft.json";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            />
          </>
        )}
        <AuthReentry
          href={editorialReturnPath(location.pathname + location.search)}
        />
      </VStack>
    );
  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <VStack gap={3} className="new-writing-form">
        {back && (
          <EditorActionBar
            back={back}
            title={project ? "New project" : "New article"}
          />
        )}
        <VStack
          gap={0}
          ref={titleHost}
          className="document-title"
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            form.current?.requestSubmit();
          }}
        >
          <AutoSizeTextArea
            label="Title"
            isLabelHidden
            placeholder="Title"
            value={title}
            isDisabled={!ready || busy || loggedOut}
            status={
              title.length > 300
                ? { type: "error", message: "Up to 300 characters" }
                : undefined
            }
            onChange={(input) => {
              const value = input.replace(/[\r\n]+/gu, " ");
              const nextSlug = customSlug ? slug : writingId(value);
              changed();
              setTitle(value);
              setTaken(false);
              if (!customSlug) setSlug(nextSlug);
            }}
          />
        </VStack>
        {editingSlug ? (
          <TextInput
            label={addressLabel}
            value={slug}
            ref={addressField}
            isDisabled={!ready || busy || loggedOut}
            status={
              slugError ? { type: "error", message: slugError } : undefined
            }
            onEnter={() => form.current?.requestSubmit()}
            onChange={(value) => {
              const next = typedAddress(value);
              changed();
              setCustomSlug(next.length > 0);
              setTaken(false);
              setSlug(next);
            }}
          />
        ) : (
          <HStack gap={1} vAlign="center" className="editor-address">
            <span className="sr-only">{addressLabel}</span>
            <code className="editor-address-path">
              {path}
              {slug}
            </code>
            <IconButton
              label="Edit address"
              tooltip="Edit address"
              variant="ghost"
              size="sm"
              icon={<PencilSimpleIcon weight="regular" aria-hidden="true" />}
              isDisabled={!ready || busy || loggedOut}
              onClick={() => {
                focusAddress.current = true;
                setEditingSlug(true);
              }}
            />
          </HStack>
        )}
        <HStack gap={1} wrap="wrap">
          <Button
            label="Start writing"
            variant="primary"
            size="sm"
            type="submit"
            isLoading={busy}
            isDisabled={!valid || busy}
          />
        </HStack>
        {taken && (
          <Link href={`/content/${collection}/${slug}`}>
            Open the existing {project ? "project" : "article"}
          </Link>
        )}
        {loggedOut && (
          <Banner role="alert" status="warning" title="Session ended" />
        )}
        {leaveError && (
          <Banner role="alert" status="warning" title={leaveError} />
        )}
        {error && !taken && (
          <Banner
            role="alert"
            status="error"
            title={error}
            endContent={
              <Button
                label="Retry"
                size="sm"
                isLoading={busy}
                onClick={() => void create()}
              />
            }
          />
        )}
        {busy && (
          <Text role="status" className="sr-only">
            Creating draft
          </Text>
        )}
      </VStack>
    </form>
  );
}
