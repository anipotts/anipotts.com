import { setOptionalField } from "./optional-field";

type ArtifactField = "artifact_url" | "artifact_label" | "artifact_type";

export const setArticleArtifactField = (
  source: string,
  field: ArtifactField,
  value: string,
) =>
  setOptionalField(
    source,
    field,
    field === "artifact_url" ? value.trim() : value,
  );
