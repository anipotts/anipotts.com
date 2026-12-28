import {
  NumberInput,
  TextInput,
  Selector,
} from "../workspace/WorkspaceControls";
import React, { useState, type ReactNode } from "react";
import { LinkInput } from "./LinkInput";
import { RichTextField } from "./RichTextField";
import { TagInput } from "./TagInput";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Text } from "@astryxdesign/core/Text";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { setOptionalField } from "../../lib/optional-field";
import { setProjectLink } from "../../lib/project-properties";
import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";

type Choice = {
  key: string;
  label: string;
  options: readonly (readonly [value: string, label: string])[];
};
const status: Choice = {
  key: "status",
  label: "Status",
  options: [
    ["live", "Live"],
    ["wip", "In progress"],
    ["archived", "Archived"],
  ],
};
const placement: Choice[] = [
  {
    key: "public_state",
    label: "On the Work page",
    options: [
      ["featured", "Featured"],
      ["listed", "Listed"],
      ["hidden", "Not on the site"],
    ],
  },
  {
    key: "homepage_placement",
    label: "On the homepage",
    options: [
      ["work", "Under Work"],
      ["experience", "Under Experience"],
      ["none", "No"],
    ],
  },
];
const sorting: Choice[] = [
  {
    key: "kind",
    label: "Kind",
    options: [
      ["project", "Project"],
      ["experience", "Experience"],
    ],
  },
  {
    key: "category",
    label: "Category",
    options: [
      ["ai", "AI"],
      ["product", "Product"],
      ["quant", "Quant"],
      ["music", "Music"],
      ["other", "Other"],
    ],
  },
  {
    key: "catalog_group",
    label: "Project group",
    options: [
      ["active", "Active"],
      ["past", "Past"],
      ["taken_down", "Taken down"],
    ],
  },
];
const orders = [
  ["homepage_order", "Order on the homepage"],
  ["sort_order", "Order on the Work page"],
] as const;
/** Rarely touched, so they wait under More. */
const folded = [
  "card_title",
  "card_copy_compact",
  "duration",
  ...sorting.map((choice) => choice.key),
  ...orders.map(([key]) => key),
];

export function ProjectSettings({
  source,
  errors,
  disabled,
  resetGeneration,
  address,
  onChange,
}: {
  source: string;
  errors: Map<string, string>;
  disabled?: boolean;
  /** Changes when the text is replaced from outside the form. */
  resetGeneration?: number;
  /** Where the project lives, as its own field. */
  address?: ReactNode;
  onChange: (source: string) => void;
}) {
  const data = parseEditorialSource(source).data as Record<string, unknown>;
  const update = (key: string, value: unknown) =>
    onChange(setEditorialField(source, [key], value));
  const [more, setMore] = useState(false);
  // Something to fix is never folded away.
  const isOpen = more || folded.some((key) => errors.has(key));
  const problem = (key: string) =>
    errors.has(key)
      ? { type: "error" as const, message: errors.get(key) }
      : undefined;
  const text = (key: string) => String(data[key] ?? "");
  const line = (
    key: string,
    label: string,
    change = (value: string) => update(key, value),
  ) => (
    <TextInput
      key={key}
      label={label}
      value={text(key)}
      status={problem(key)}
      isDisabled={disabled}
      onChange={change}
    />
  );
  const choice = ({ key, label, options }: Choice) => (
    <Selector
      key={key}
      label={label}
      value={
        key === "homepage_placement" && data[key] === "making"
          ? "work"
          : text(key)
      }
      isDisabled={disabled}
      status={problem(key)}
      options={options.map(([value, name]) => ({
        value,
        label: name,
        // Taking a project down is its own action (Unpublish).
        disabled: key === "public_state" && value === "hidden",
      }))}
      onChange={(value) => update(key, value)}
    />
  );
  return (
    <FormLayout>
      {line("year", "Year")}
      {line("role", "Role")}
      {choice(status)}
      {(
        [
          ["link_live", "Website link"],
          ["link_repo", "Repository link"],
        ] as const
      ).map(([key, label]) => (
        <LinkInput
          key={key}
          label={label}
          value={text(key)}
          status={problem(key)}
          isDisabled={disabled}
          onChange={(value) => onChange(setProjectLink(source, key, value))}
        />
      ))}
      <TagInput
        value={data.tags}
        disabled={disabled}
        error={errors.get("tags")}
        onChange={(tags) => update("tags", tags)}
      />
      {placement.map(choice)}
      {address}
      <Collapsible
        trigger={<Text weight="semibold">More</Text>}
        isOpen={isOpen}
        onOpenChange={setMore}
      >
        <FormLayout>
          {line("card_title", "Short title for cards", (value) =>
            onChange(setOptionalField(source, "card_title", value)),
          )}
          <RichTextField
            label="Shorter summary for phones"
            tools={["bold", "italic", "link"]}
            limit={180}
            resetGeneration={resetGeneration}
            value={text("card_copy_compact")}
            validationError={errors.get("card_copy_compact")}
            disabled={disabled}
            onChange={(value) =>
              onChange(setOptionalField(source, "card_copy_compact", value))
            }
          />
          {line("duration", "Duration")}
          {sorting.map(choice)}
          {orders.map(([key, label]) => (
            <NumberInput
              key={key}
              label={label}
              value={typeof data[key] === "number" ? data[key] : 0}
              isDisabled={disabled}
              status={problem(key)}
              onChange={(value) => update(key, value)}
            />
          ))}
        </FormLayout>
      </Collapsible>
    </FormLayout>
  );
}
