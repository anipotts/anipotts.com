import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AdminPortalScope } from "../workspace/AdminUI";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import {
  Button,
  DropdownMenu,
  IconButton,
  ToggleButton,
} from "./WritingControls";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { useTooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ClockCounterClockwiseIcon,
  DotsThreeIcon,
  EyeIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { below } from "../../lib/breakpoints";
import {
  PageHeader,
  type PageParent,
  type PageView,
} from "../workspace/PageHeader";
import { SaveStatus, type SaveStatusState } from "./SaveStatus";

type EditorMenuItem = {
  label: string;
  onClick: () => void;
  isDisabled?: boolean;
};
/** A group of overflow items, set apart by space. */
export type EditorMenuSection = EditorMenuItem[];

const COMPACT = below("medium");

const watchCompact = (changed: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(COMPACT);
  query.addEventListener?.("change", changed);
  return () => query.removeEventListener?.("change", changed);
};
/** Phones get every action but Publish in one sheet; wider screens a menu.
 * Known before the first paint, so the bar never redraws itself. */
const useCompact = () =>
  useSyncExternalStore(
    watchCompact,
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia(COMPACT).matches,
    () => false,
  );

type EditorPanelAction = {
  onClick: () => void;
  isDisabled?: boolean;
  isPressed?: boolean;
};

/** Compact controls retain native keyboard focus without instant hover noise. */
function EditorIconButton({
  label,
  ...props
}: Omit<React.ComponentProps<typeof IconButton>, "tooltip" | "size">) {
  const tooltip = useTooltip({ delay: 300, placement: "below" });
  return (
    <>
      <IconButton
        {...props}
        label={label}
        size="sm"
        ref={tooltip.ref}
        aria-describedby={tooltip.describedBy}
      />
      {tooltip.renderTooltip(
        <Text type="supporting" style={{ color: "inherit" }}>
          {label}
        </Text>,
      )}
    </>
  );
}

function PreviewButton({
  isPressed,
  isDisabled,
  onChange,
}: NonNullable<EditorActionBarProps["preview"]>) {
  const tooltip = useTooltip({ delay: 300, placement: "below" });
  return (
    <>
      <ToggleButton
        label="Preview"
        size="sm"
        isIconOnly
        icon={<EyeIcon weight="regular" aria-hidden="true" />}
        isPressed={isPressed}
        isDisabled={isDisabled}
        onPressedChange={onChange}
        ref={tooltip.ref}
        aria-describedby={tooltip.describedBy}
      />
      {tooltip.renderTooltip(
        <Text type="supporting" style={{ color: "inherit" }}>
          Preview
        </Text>,
      )}
    </>
  );
}

function EditorMoreMenu({ sections }: { sections: EditorMenuSection[] }) {
  const [open, setOpen] = useState(false);
  const tooltip = useTooltip({
    delay: 300,
    placement: "below",
    isEnabled: !open,
  });
  return (
    <>
      <DropdownMenu
        hasChevron={false}
        alignment="end"
        onOpenChange={setOpen}
        button={{
          label: "More actions",
          icon: <DotsThreeIcon weight="regular" aria-hidden="true" />,
          variant: "ghost",
          size: "sm",
          isIconOnly: true,
          ref: tooltip.ref,
          "aria-describedby": tooltip.describedBy,
        }}
        items={sections.map((section, index) => ({
          type: "section" as const,
          id: `group-${index}`,
          items: section,
        }))}
      />
      {tooltip.renderTooltip(
        <Text type="supporting" style={{ color: "inherit" }}>
          More actions
        </Text>,
      )}
    </>
  );
}

export type EditorActionBarProps = {
  /** The library the record belongs to, and the way back to it. `name` is the
   * library's own title. */
  back: { label: string; href: string; name?: string };
  title: string;
  /** The page's first line is its title, so the header's shows once that has
   * scrolled away. */
  isTitleHidden?: boolean;
  /** Another view of the record, opened over its fields. */
  view?: PageView;
  status?: SaveStatusState;
  preview?: {
    isPressed: boolean;
    onChange: (pressed: boolean) => void;
    isDisabled?: boolean;
  };
  publish?: {
    label: string;
    onClick: () => void;
    isDisabled?: boolean;
  };
  properties?: EditorPanelAction;
  history?: EditorPanelAction;
  menu?: EditorMenuSection[];
};

/** Whether the document's own title has scrolled out of sight. */
function useTitlePassed(bar: React.RefObject<HTMLElement | null>) {
  const [passed, setPassed] = useState(false);
  const watched = useRef<{ field: Element; stop: () => void }>(null);
  // The field arrives after the bar does, so every render looks again.
  useEffect(() => {
    const field =
      bar.current
        ?.closest(".editor-workspace")
        ?.querySelector(".document-title") ?? null;
    if (field === (watched.current?.field ?? null)) return;
    watched.current?.stop();
    watched.current = null;
    setPassed(false);
    if (!field || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setPassed(!entry!.isIntersecting),
      { rootMargin: `-${bar.current!.offsetHeight}px 0px 0px` },
    );
    observer.observe(field);
    watched.current = { field, stop: () => observer.disconnect() };
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );
  return passed;
}

/**
 * The page header (PageHeader) of a page being edited, held at the top of
 * every width: the library, the title, what state the record is in, its
 * tools, Publish, and everything else behind one button.
 */
export function EditorActionBar({
  back,
  title,
  isTitleHidden = false,
  view,
  status,
  preview,
  publish,
  properties,
  history,
  menu = [],
}: EditorActionBarProps) {
  const compact = useCompact();
  const tools: EditorMenuSection = [
    ...(preview && !preview.isPressed
      ? [
          {
            label: "Preview",
            isDisabled: preview.isDisabled,
            onClick: () => preview.onChange(true),
          },
        ]
      : []),
    ...(properties ? [{ ...properties, label: "Properties" }] : []),
    ...(history ? [{ ...history, label: "History" }] : []),
  ];
  const sections = [...(compact ? [tools] : []), ...menu].filter(
    (section) => section.length > 0,
  );
  const barRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    const workspace = bar?.closest<HTMLElement>(".editor-workspace");
    if (!bar || !workspace || typeof ResizeObserver === "undefined") return;
    // The text tools stick right under the bar.
    const measure = () =>
      workspace.style.setProperty(
        "--editor-bar-height",
        `${bar.getBoundingClientRect().height}px`,
      );
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    measure();
    return () => {
      observer.disconnect();
      workspace.style.removeProperty("--editor-bar-height");
    };
  }, []);
  const [sheet, setSheet] = useState(false);
  const sheetTrigger = useRef<HTMLElement | null>(null);
  const passed = useTitlePassed(barRef);
  const parent: PageParent = {
    label: back.name,
    href: back.href,
    backLabel: back.label,
  };
  const actions = (
    <>
      {status && <SaveStatus state={status} />}
      <HStack className="editor-bar-actions" gap={1} vAlign="center">
        {tools.length > 0 && (
          <HStack className="editor-bar-tools" gap={1} vAlign="center">
            {properties && (
              <EditorIconButton
                label="Properties"
                variant="ghost"
                icon={
                  <SlidersHorizontalIcon weight="regular" aria-hidden="true" />
                }
                aria-pressed={properties.isPressed}
                isDisabled={properties.isDisabled}
                onClick={properties.onClick}
              />
            )}
            {history && (
              <EditorIconButton
                label="History"
                variant="ghost"
                icon={
                  <ClockCounterClockwiseIcon
                    weight="regular"
                    aria-hidden="true"
                  />
                }
                aria-pressed={history.isPressed}
                isDisabled={history.isDisabled}
                onClick={history.onClick}
              />
            )}
            {preview && <PreviewButton {...preview} />}
          </HStack>
        )}
        {publish && (
          <Button
            label={publish.label}
            className="editor-publish-action"
            variant="primary"
            size="sm"
            isDisabled={publish.isDisabled}
            onClick={publish.onClick}
          />
        )}
        {sections.length > 0 &&
          (compact ? (
            <EditorIconButton
              label="More actions"
              variant="ghost"
              icon={<DotsThreeIcon weight="regular" aria-hidden="true" />}
              aria-haspopup="dialog"
              aria-expanded={sheet}
              onClick={(event) => {
                sheetTrigger.current = event.currentTarget;
                setSheet(true);
              }}
            />
          ) : (
            <EditorMoreMenu sections={sections} />
          ))}
      </HStack>
      {compact && sections.length > 0 && (
        <BottomSheet
          padding={0}
          label="More actions"
          isOpen={sheet}
          onOpenChange={setSheet}
          finalFocusRef={sheetTrigger}
          height="hug"
          className="editor-action-sheet"
        >
          <AdminPortalScope>
            <VStack gap={3} padding={3}>
              {sections.map((section, index) => (
                <VStack key={index} gap={0} role="group">
                  {section.map((item) => (
                    <Button
                      key={item.label}
                      label={item.label}
                      variant="ghost"
                      className="editor-action-sheet-item"
                      isDisabled={item.isDisabled}
                      onClick={() => {
                        setSheet(false);
                        item.onClick();
                      }}
                    />
                  ))}
                </VStack>
              ))}
            </VStack>
          </AdminPortalScope>
        </BottomSheet>
      )}
    </>
  );
  return (
    <PageHeader
      ref={barRef}
      className="editor-bar"
      data-editor-bar=""
      title={title}
      isTitleQuiet={isTitleHidden && !view && !passed}
      parent={parent}
      view={view}
      actions={
        status || tools.length > 0 || publish || sections.length > 0
          ? actions
          : undefined
      }
    />
  );
}
