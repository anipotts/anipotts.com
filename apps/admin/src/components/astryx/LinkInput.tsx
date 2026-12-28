import { useState, type ComponentProps } from "react";
import { SITE_LINKS } from "../../lib/site-links";
import { completeUrl } from "../../lib/typed-text";
import { TextInput } from "./WritingControls";

/** A web address. `example.com` becomes the secure site on leaving the field,
 * and a half-typed address is not called wrong. */
export function LinkInput({
  value,
  status,
  onChange,
  ...props
}: Omit<
  ComponentProps<typeof TextInput>,
  "value" | "onChange" | "onFocus" | "onBlur"
> & { value: string; onChange: (value: string) => void }) {
  const [typing, setTyping] = useState(false);
  return (
    <TextInput
      {...props}
      value={value}
      list={SITE_LINKS}
      status={typing ? undefined : status}
      onChange={(next) => onChange(next)}
      onFocus={() => setTyping(true)}
      onBlur={() => {
        setTyping(false);
        const complete = completeUrl(value);
        if (complete !== value) onChange(complete);
      }}
    />
  );
}
