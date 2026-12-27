import { setOptionalField } from "./optional-field";

export const setProjectLink = (
  source: string,
  field: "link_live" | "link_repo",
  value: string,
) => setOptionalField(source, field, value.trim());
