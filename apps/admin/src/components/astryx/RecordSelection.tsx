import { currentAddresses } from "@anipotts/content/public/addresses";
import { Field } from "@astryxdesign/core/Field";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import React, { useId } from "react";
import { moved } from "../../lib/moved";
import { down, remove, RowAction, up } from "./RowAction";

export type RecordOption = {
  /** Published public slug, which may differ from the record id. */
  slug: string;
  former_slugs?: readonly string[];
  title: string;
  /** Where it is edited. */
  href?: string;
  /** Only a published record can be added; without it the record is. */
  status?: string;
};

/**
 * The records a page shows, in its order. The page owns the list: `fixed` is
 * one whose members are decided elsewhere, so only the order can change.
 */
export function RecordSelection({
  label,
  noun,
  value: stored,
  options,
  disabled = false,
  fixed = false,
  onChange,
}: {
  label: string;
  /** One of them: "article". */
  noun: string;
  value: readonly string[];
  options: readonly RecordOption[];
  disabled?: boolean;
  fixed?: boolean;
  onChange: (value: string[]) => void;
}) {
  const id = useId();
  const value = currentAddresses(options, stored);
  const isPublished = (option: RecordOption) =>
    (option.status ?? "published") === "published";
  const available = options.filter(
    (option, index) =>
      isPublished(option) &&
      !value.includes(option.slug) &&
      options.findIndex((other) => other.slug === option.slug) === index,
  );
  return (
    <Field label={label} inputID={id} isGroupLabel isDisabled={disabled}>
      <VStack gap={0}>
        {value.map((slug, index) => {
          const record = options.find((option) => option.slug === slug);
          const title = record?.title || slug;
          const exception = !record
            ? "Not on the site"
            : isPublished(record)
              ? null
              : "Not published";
          return (
            <HStack
              key={slug}
              gap={2}
              vAlign="center"
              hAlign="between"
              className="editor-selection-row"
            >
              <Text>
                {record?.href ? <Link href={record.href}>{title}</Link> : title}
                {exception && (
                  <Token
                    size="sm"
                    label={exception}
                    className="workspace-state"
                  />
                )}
              </Text>
              <HStack gap={0} vAlign="center">
                <RowAction
                  label={`Move ${title} up`}
                  icon={up}
                  isDisabled={disabled || index === 0}
                  onClick={() => onChange(moved(value, index, -1))}
                />
                <RowAction
                  label={`Move ${title} down`}
                  icon={down}
                  isDisabled={disabled || index === value.length - 1}
                  onClick={() => onChange(moved(value, index, 1))}
                />
                {!fixed && (
                  <RowAction
                    label={`Remove ${title}`}
                    icon={remove}
                    isDisabled={disabled}
                    onClick={() =>
                      onChange(value.filter((_, other) => other !== index))
                    }
                  />
                )}
              </HStack>
            </HStack>
          );
        })}
        {/* Choosing one adds it; there is no separate Add step. */}
        {!fixed && (
          <Selector
            id={id}
            label={`Add ${/^[aeiou]/u.test(noun) ? "an" : "a"} ${noun}`}
            isLabelHidden
            value=""
            isDisabled={disabled || available.length === 0}
            disabledMessage={
              disabled
                ? "This draft is not editable."
                : available.length === 0
                  ? `Every published ${noun} is here.`
                  : undefined
            }
            hasSearch={available.length > 8}
            options={[
              {
                value: "",
                label: `Add ${/^[aeiou]/u.test(noun) ? "an" : "a"} ${noun}`,
              },
              ...available.map((option) => ({
                value: option.slug,
                label: option.title,
              })),
            ]}
            onChange={(slug) => {
              if (!disabled && available.some((option) => option.slug === slug))
                onChange([...value, slug]);
            }}
          />
        )}
      </VStack>
    </Field>
  );
}
