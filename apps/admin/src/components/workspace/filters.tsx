/** The search field and filter menus above a list. */
import React, { type ReactNode, useState, useRef, useEffect } from "react";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { TextInput } from "@astryxdesign/core/TextInput";
import { MagnifyingGlassIcon, type Icon } from "@phosphor-icons/react";
import { useOpenAIUI, AdminMenuContent } from "./AdminUI";
import { Menu as OpenAIMenu } from "@openai/apps-sdk-ui/components/Menu";
import { Button as OpenAIButton } from "@openai/apps-sdk-ui/components/Button";
import { Input as OpenAIInput } from "@openai/apps-sdk-ui/components/Input";

/** How long typing rests before a live search runs. */
export const SEARCH_DEBOUNCE_MS = 200;

type SearchProps = {
  label: string;
  /** The search that is running, from the page's state or URL. */
  value: string;
  /** Runs as you type, once typing rests, and at once on Enter. */
  onChange: (value: string) => void;
  /** The field's clear button. Defaults to `onChange("")`. */
  onClear?: () => void;
  isBusy?: boolean;
  /** Shown but not usable yet, such as while a private session opens. */
  isDisabled?: boolean;
};

/**
 * One row on every list: a live search that flexes, then the page's
 * FilterMenus, which wrap under it only when their names need the room. The field shows keystrokes at once and hands the query on
 * after SEARCH_DEBOUNCE_MS, or immediately on Enter or clear.
 */
export function FilterBar({
  search,
  children,
}: {
  search?: SearchProps;
  children?: ReactNode;
}) {
  return (
    <HStack
      as={search ? "form" : undefined}
      role={search ? "search" : undefined}
      gap={2}
      vAlign="center"
      className="workspace-filter-bar"
      onSubmit={
        search ? (event: React.FormEvent) => event.preventDefault() : undefined
      }
    >
      {search && <LiveSearch {...search} />}
      {children && (
        <HStack gap={1} vAlign="center" className="workspace-filters">
          {children}
        </HStack>
      )}
    </HStack>
  );
}

/** A search keyboard with no autocorrection. TextInput forwards no input
 * attributes, so they go on its input element directly. */
const SEARCH_HINTS: Record<string, string> = {
  inputmode: "search",
  enterkeyhint: "search",
  autocapitalize: "off",
  autocorrect: "off",
  autocomplete: "off",
  spellcheck: "false",
};
function searchHints(input: HTMLInputElement | null) {
  if (!input) return;
  for (const [name, value] of Object.entries(SEARCH_HINTS))
    input.setAttribute(name, value);
}

function LiveSearch({
  label,
  value,
  onChange,
  onClear,
  isBusy,
  isDisabled,
}: SearchProps) {
  const openai = useOpenAIUI();
  const [draft, setDraft] = useState(value);
  const sent = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A timer runs the page's latest handler, not the one from the keystroke.
  const latest = useRef(onChange);
  latest.current = onChange;
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  /** Typing that lands back on the running query sends nothing; Enter always
   * runs the search, so it doubles as a refresh. */
  const send = (next: string, always = false) => {
    cancel();
    if (!always && next === sent.current) return;
    sent.current = next;
    latest.current(next);
  };
  // The page can change the query itself (a reset, back and forward).
  useEffect(() => {
    if (value === sent.current) return;
    cancel();
    sent.current = value;
    setDraft(value);
  }, [value]);
  useEffect(() => cancel, []);
  if (openai)
    return (
      <div className="openai-search">
        <OpenAIInput
          pill={false}
          type="search"
          startAdornment={
            <MagnifyingGlassIcon weight="regular" aria-hidden="true" />
          }
          aria-label={label}
          placeholder={label}
          value={draft}
          size="lg"
          disabled={isDisabled}
          aria-busy={isBusy}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            cancel();
            if (!next) {
              sent.current = "";
              if (onClear) onClear();
              else onChange("");
            } else
              timer.current = setTimeout(() => send(next), SEARCH_DEBOUNCE_MS);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              send(draft, true);
            }
          }}
        />
      </div>
    );
  return (
    <TextInput
      controlClassName="workspace-search"
      label={label}
      isLabelHidden
      placeholder={label}
      startIcon="search"
      value={draft}
      hasClear
      isLoading={isBusy}
      isDisabled={isDisabled}
      ref={searchHints}
      onChange={(next: string, event: unknown) => {
        setDraft(next);
        if (next === "" && event === null) {
          cancel();
          sent.current = "";
          if (onClear) onClear();
          else onChange("");
          return;
        }
        cancel();
        timer.current = setTimeout(() => send(next), SEARCH_DEBOUNCE_MS);
      }}
      onEnter={() => send(draft, true)}
    />
  );
}

/**
 * A filter or sort menu for the FilterBar. At its default it is an icon whose
 * name and tooltip read "Status: All". `isActive` marks any other choice,
 * which also spells the name out, so a narrowed list says what narrows it.
 */
export function FilterMenu({
  label,
  value,
  icon: Glyph,
  isActive = false,
  showLabel = false,
  children,
}: {
  label: string;
  showLabel?: boolean;
  /** The current choice, as the menu names it. */
  value: string;
  icon: Icon;
  isActive?: boolean;
  children: ReactNode;
}) {
  const openai = useOpenAIUI();
  const name = `${label}: ${value}`;
  const labelled = showLabel || isActive;
  if (openai)
    return (
      <div className="workspace-filter-menu" data-active={isActive}>
        <OpenAIMenu>
          <OpenAIMenu.Trigger>
            <OpenAIButton
              pill={false}
              color="secondary"
              variant="ghost"
              size="lg"
              uniform={!labelled}
              aria-label={name}
              title={name}
              selected={isActive}
            >
              <Glyph weight="regular" aria-hidden="true" />
              {labelled && name}
            </OpenAIButton>
          </OpenAIMenu.Trigger>
          <AdminMenuContent align="end">{children}</AdminMenuContent>
        </OpenAIMenu>
      </div>
    );
  return (
    <div className="workspace-filter-menu" data-active={isActive}>
      <DropdownMenu
        button={{
          label: name,
          tooltip: name,
          isIconOnly: !labelled,
          icon: <Glyph weight="regular" aria-hidden="true" />,
          size: "sm",
          variant: "ghost",
        }}
        hasChevron={false}
        menuWidth="max-content"
      >
        {children}
      </DropdownMenu>
    </div>
  );
}
