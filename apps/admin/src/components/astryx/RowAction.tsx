import type { ReactNode } from "react";
import { CaretDownIcon, CaretUpIcon, XIcon } from "@phosphor-icons/react";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { IconButton } from "../workspace/WorkspaceControls";

/** Move and remove controls: glyphs named by their label and tooltip. */
export function RowAction({
  label,
  icon,
  isDisabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  isDisabled?: boolean;
  onClick: () => void;
}) {
  return (
    <IconButton
      label={label}
      tooltip={label}
      size="sm"
      variant="ghost"
      icon={icon}
      isDisabled={isDisabled}
      onClick={onClick}
    />
  );
}
export const up = <CaretUpIcon weight="regular" aria-hidden="true" />;
export const down = <CaretDownIcon weight="regular" aria-hidden="true" />;
export const remove = <XIcon weight="regular" aria-hidden="true" />;

/** A numbered part of a page, with what can be done to it. */
export function PartActions({
  title,
  name,
  removeName = name,
  index,
  count,
  canRemove = true,
  disabled,
  onMove,
  onRemove,
}: {
  title: string;
  /** What its actions call it: "step 2". */
  name: string;
  removeName?: string;
  index: number;
  count: number;
  canRemove?: boolean;
  disabled?: boolean;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <HStack gap={1} wrap="wrap" vAlign="center" hAlign="between">
      <Text weight="semibold">{title}</Text>
      <HStack gap={0} vAlign="center">
        {index > 0 && (
          <RowAction
            label={`Move ${name} up`}
            icon={up}
            isDisabled={disabled}
            onClick={() => onMove(-1)}
          />
        )}
        {index < count - 1 && (
          <RowAction
            label={`Move ${name} down`}
            icon={down}
            isDisabled={disabled}
            onClick={() => onMove(1)}
          />
        )}
        {canRemove && (
          <RowAction
            label={`Remove ${removeName}`}
            icon={remove}
            isDisabled={disabled}
            onClick={onRemove}
          />
        )}
      </HStack>
    </HStack>
  );
}
