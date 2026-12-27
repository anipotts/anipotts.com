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
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { useTooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import {
  CaretLeftIcon,
  ClockCounterClockwiseIcon,
  DotsThreeIcon,
  EyeIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { below } from "../../lib/breakpoints";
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
  /** The way out: to the library, or back to editing from another view. */
  back: { label: string } & (
    | { href: string; onClick?: undefined }
    | { href?: undefined; onClick: () => void }
  );
  title: string;
  /** The page shows its own title, so the bar's is for assistive tools. */
  isTitleHidden?: boolean;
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

/**
 * The record editor's one bar, sticky at the top of every width: the way back,
 * what state the record is in, Publish, and everything else behind one button.
 * It is the page header on record pages, and its title is the page's H1.
 */
export function EditorActionBar({
  back,
  title,
  isTitleHidden = false,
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
  return (
    <HStack
      className="editor-bar"
      data-editor-bar=""
      ref={barRef}
      gap={2}
      vAlign="center"
    >
      <EditorIconButton
        className="editor-bar-back"
        label={back.label}
        variant="ghost"
        icon={<CaretLeftIcon weight="regular" aria-hidden="true" />}
        {...(back.href === undefined
          ? { onClick: back.onClick }
          : { href: back.href })}
      />
      <VStack className="editor-bar-title" gap={0}>
        <Heading level={1} className={isTitleHidden ? "sr-only" : undefined}>
          {title}
        </Heading>
        {status && <SaveStatus state={status} />}
      </VStack>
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
    </HStack>
  );
}
