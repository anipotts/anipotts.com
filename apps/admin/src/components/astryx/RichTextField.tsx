import { ToggleButton } from "./WritingControls";
import { EditorSelectionBookmark } from "../../lib/editor-selection-bookmark";
import { SelectionOverlay } from "./SelectionOverlay";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Field } from "@astryxdesign/core/Field";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { INLINE_ICONS } from "../../lib/inline-icon-library";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { ToggleButtonGroup } from "./WritingControls";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "./WritingControls";
import { Button } from "./WritingControls";
import {
  TextBIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  LinkIcon,
  ImageIcon,
  SquaresFourIcon,
  ArrowCounterClockwiseIcon,
  ArrowClockwiseIcon,
} from "@phosphor-icons/react";
import {
  inlineImageClass,
  inlinePlainText,
  safeInlineUrl,
} from "@anipotts/content/public/inline";
// Relative inline assets belong to the public site, including in local admin
// previews. The admin preview does not serve the public site's image paths.
const publicSiteUrl = "https://anipotts.com/";
import { inlineDocument, inlineMarkdown } from "../../lib/rich-text";
import { completeUrl } from "../../lib/typed-text";

export type RichTool = "bold" | "italic" | "underline" | "link" | "image";
const ALL_TOOLS: readonly RichTool[] = [
  "bold",
  "italic",
  "underline",
  "link",
  "image",
];

// Keep a typed suffix inside its link. Arrow-right still lets the writer leave the mark.
const EditorialStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) =>
      extension.name === "link"
        ? extension.extend({ inclusive: true })
        : extension,
    );
  },
});
const InlineImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (element) => {
          const src = element.getAttribute("src") ?? "";
          return src.startsWith(publicSiteUrl)
            ? "/" + src.slice(publicSiteUrl.length)
            : src;
        },
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "img",
      {
        ...HTMLAttributes,
        src: String(HTMLAttributes.src).startsWith("/")
          ? new URL(HTMLAttributes.src, publicSiteUrl).href
          : HTMLAttributes.src,
        class: inlineImageClass(HTMLAttributes.title),
        title: undefined,
      },
    ];
  },
}).configure({ inline: true, allowBase64: false });

/**
 * useEditor reapplies its initial options on every render, so the initial and
 * updated attributes come from one place. An empty aria-describedby references
 * nothing, so the attribute is omitted when nothing describes the field.
 */
function fieldAttributes(
  id: string,
  label: string,
  description?: string,
  validationError?: string,
  placeholder?: string,
) {
  const describedBy = [
    description ? `${id}-help` : "",
    validationError ? `${id}-error` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    id,
    role: "textbox",
    "aria-label": label,
    "aria-multiline": "true",
    spellcheck: "true",
    autocapitalize: "off",
    ...(placeholder ? { "data-placeholder": placeholder } : {}),
    "aria-invalid": validationError ? "true" : "false",
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
  };
}

export function RichTextField({
  label,
  description,
  validationError,
  value,
  disabled,
  onChange,
  compact = false,
  resetGeneration = 0,
  flushRef,
  onDirty,
  limit,
  tools = ALL_TOOLS,
  placeholder,
  onEnter,
}: {
  label: string;
  description?: string;
  validationError?: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  compact?: boolean;
  resetGeneration?: number;
  flushRef?: RefObject<(() => void) | null>;
  onDirty?: () => void;
  /** Visible characters allowed. The counter appears within 20% of it. */
  limit?: number;
  /** The formatting this field offers; the rest never shows. */
  tools?: readonly RichTool[];
  /** Shown while the field is empty. */
  placeholder?: string;
  /** Return leaves a one-line field for the next one. */
  onEnter?: () => void;
}) {
  // A field of plain words keeps its few tools on its label's line, out of
  // sight until it is being written in.
  const quiet = !tools.includes("image");
  const enter = useRef(onEnter);
  enter.current = onEnter;
  const id = useId();
  const panelSelection = useRef(new EditorSelectionBookmark());
  const iconSelection = useRef(new EditorSelectionBookmark());
  const change = useRef(onChange);
  change.current = onChange;
  const lastValue = useRef(value);
  const lastReset = useRef(resetGeneration);
  const pending = useRef(false);
  const dirtyCallback = useRef(onDirty);
  dirtyCallback.current = onDirty;
  const [panel, setPanel] = useState<"link" | "image" | null>(null);
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const [urlError, setUrlError] = useState("");
  const [editingImage, setEditingImage] = useState(false);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions: [
      EditorialStarterKit.configure({
        heading: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        codeBlock: false,
        horizontalRule: false,
        trailingNode: false,
        link: {
          openOnClick: false,
          autolink: false,
          linkOnPaste: false,
          protocols: ["https"],
          isAllowedUri: (url) => safeInlineUrl(url),
        },
      }),
      InlineImage,
    ],
    content: inlineDocument(value),
    editable: !disabled,
    editorProps: {
      handleKeyDown: (view, event) => {
        if (!view.editable || event.isComposing) return false;
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "k"
        ) {
          event.preventDefault();
          event.stopPropagation();
          openPanel("link");
          return true;
        }
        if (event.key === "Enter" && !event.shiftKey && enter.current) {
          event.preventDefault();
          enter.current();
          return true;
        }
        return false;
      },
      attributes: fieldAttributes(
        id,
        label,
        description,
        validationError,
        placeholder,
      ),
    },
    onTransaction: ({ transaction }) => {
      panelSelection.current.map(transaction);
      iconSelection.current.map(transaction);
    },
    onUpdate: ({ editor }) => {
      if (flushRef && dirtyCallback.current) {
        pending.current = true;
        dirtyCallback.current();
      } else {
        const next = inlineMarkdown(editor.getJSON());
        lastValue.current = next;
        change.current(next);
      }
    },
  });
  const toolbarState = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor
        ? {
            bold: editor.isActive("bold"),
            italic: editor.isActive("italic"),
            underline: editor.isActive("underline"),
            undo: editor.can().undo(),
            redo: editor.can().redo(),
          }
        : null,
  });
  useEffect(() => {
    if (!flushRef || !editor) return;
    const flush = () => {
      if (!pending.current) return;
      pending.current = false;
      const next = inlineMarkdown(editor.getJSON());
      lastValue.current = next;
      change.current(next);
    };
    flushRef.current = flush;
    return () => {
      flush();
      if (flushRef.current === flush) flushRef.current = null;
    };
  }, [editor, flushRef]);
  useEffect(() => {
    if (
      editor &&
      (value !== lastValue.current || resetGeneration !== lastReset.current)
    ) {
      lastReset.current = resetGeneration;
      pending.current = false;
      lastValue.current = value;
      editor.commands.setContent(inlineDocument(value), { emitUpdate: false });
    }
  }, [value, editor, resetGeneration]);
  useEffect(() => {
    editor?.setEditable(!disabled, false);
    editor?.setOptions({
      editorProps: {
        ...editor.options.editorProps,
        attributes: fieldAttributes(
          id,
          label,
          description,
          validationError,
          placeholder,
        ),
      },
    });
  }, [disabled, editor, id, label, description, validationError, placeholder]);
  function openPanel(next: "link" | "image") {
    if (!editor) return;
    panelSelection.current.capture(editor.state.selection);
    const attrs = editor.getAttributes(next);
    setPanel(next);
    setUrl(attrs[next === "link" ? "href" : "src"] ?? "");
    setAlt(attrs.alt ?? "");
    setUrlError("");
    setEditingImage(editor.isActive("image"));
  }
  const actions = (
    [
      {
        label: "Bold",
        icon: TextBIcon,
        active: "bold",
        run: () => editor?.chain().focus().toggleBold().run(),
      },
      {
        label: "Italic",
        icon: TextItalicIcon,
        active: "italic",
        run: () => editor?.chain().focus().toggleItalic().run(),
      },
      {
        label: "Underline",
        icon: TextUnderlineIcon,
        active: "underline",
        run: () => editor?.chain().focus().toggleUnderline().run(),
      },
    ] as const
  ).filter((action) => tools.includes(action.active));
  function applyPanel() {
    if (disabled) return;
    if (!editor) return;
    const address = panel === "link" ? completeUrl(url) : url;
    if (!safeInlineUrl(address, panel === "image") || /[<>"']/u.test(address)) {
      setUrlError("That address doesn’t look right.");
      return;
    }
    const selection = panelSelection.current.resolve(editor.state.doc);
    if (!selection) {
      setUrlError(
        "What this was for is gone. Close this and pick a new place.",
      );
      return;
    }
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    if (panel === "link") {
      if (editor.state.selection.empty && !editor.isActive("link")) {
        setUrlError("Select the words to link first.");
        return;
      }
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: address })
        .run();
    } else if (editingImage)
      editor.chain().focus().updateAttributes("image", { src: url, alt }).run();
    else editor.chain().focus().setImage({ src: url, alt }).run();
    setPanel(null);
  }
  return (
    <VStack
      gap={2}
      className={`rich-field${compact ? " document-subtitle" : ""}${quiet ? " rich-field-quiet" : ""}`}
    >
      <Field
        label={label}
        inputID={id}
        description={description}
        descriptionID={`${id}-help`}
        isDisabled={disabled}
        status={
          validationError
            ? {
                type: "error",
                message: validationError,
                messageID: `${id}-error`,
              }
            : undefined
        }
        statusVariant="detached"
      >
        <VStack
          gap={0}
          className="rich-field-surface"
          data-disabled={disabled || undefined}
          data-toolbar-open={panel ? "true" : undefined}
        >
          <Toolbar
            label={`${label} formatting`}
            size="sm"
            className="document-editor-toolbar"
            startContent={
              <HStack
                gap={1}
                wrap="wrap"
                className="rich-toolbar editor-toolbar-controls"
              >
                <HStack gap={1} className="editor-toolbar-group">
                  <ToggleButtonGroup
                    label="Text style"
                    type="multiple"
                    size="sm"
                    isDisabled={disabled || !editor}
                    value={actions
                      .filter(
                        (action) =>
                          toolbarState?.[
                            action.active as "bold" | "italic" | "underline"
                          ],
                      )
                      .map((action) => action.active)}
                    onChange={(next) => {
                      const changed = actions.find(
                        (action) =>
                          next.includes(action.active) !==
                          Boolean(editor?.isActive(action.active)),
                      );
                      changed?.run();
                    }}
                  >
                    {actions.map((action) => (
                      <ToggleButton
                        isIconOnly
                        key={action.active}
                        value={action.active}
                        label={action.label}
                        tooltip={action.label}
                        icon={<action.icon />}
                        onMouseDown={(event) => event.preventDefault()}
                      />
                    ))}
                  </ToggleButtonGroup>
                </HStack>
                {tools.includes("link") && (
                  <Button
                    label="Edit link"
                    tooltip="Edit link"
                    icon={<LinkIcon />}
                    isIconOnly
                    variant="ghost"
                    isDisabled={disabled || !editor}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => openPanel("link")}
                  />
                )}
                {tools.includes("image") && (
                  <Button
                    label="Edit image"
                    tooltip="Edit image"
                    icon={<ImageIcon />}
                    isIconOnly
                    variant="ghost"
                    isDisabled={disabled || !editor}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => openPanel("image")}
                  />
                )}
                {tools.includes("image") && (
                  <DropdownMenu
                    button={{
                      label: "Insert site icon",
                      tooltip: "Insert site icon",
                      icon: <SquaresFourIcon />,
                      isIconOnly: true,
                      variant: "ghost",
                      isDisabled: disabled || !editor,
                    }}
                    hasChevron={false}
                    menuWidth="max-content"
                    onOpenChange={(open) => {
                      if (open && editor)
                        iconSelection.current.capture(editor.state.selection);
                    }}
                    items={INLINE_ICONS.map((icon) => ({
                      label: icon.label,
                      icon: (
                        <img
                          src={new URL(icon.src, publicSiteUrl).href}
                          alt=""
                          className={`editor-inline-icon ${inlineImageClass(icon.title ?? undefined)}`}
                          style={{
                            width: "var(--spacing-4)",
                            height: "var(--spacing-4)",
                            objectFit: "contain",
                          }}
                        />
                      ),
                      onClick: () => {
                        if (disabled || !editor) return;
                        const selection = iconSelection.current.resolve(
                          editor.state.doc,
                        );
                        if (!selection) return;
                        editor.view.dispatch(
                          editor.state.tr.setSelection(selection),
                        );
                        editor
                          .chain()
                          .focus()
                          .setImage({
                            src: icon.src,
                            alt: icon.label,
                            title: icon.title ?? undefined,
                          })
                          .run();
                      },
                    }))}
                  />
                )}
                {!quiet && (
                  <HStack
                    gap={1}
                    className="editor-toolbar-group editor-history-tools"
                  >
                    <Button
                      label="Undo"
                      tooltip="Undo"
                      icon={<ArrowCounterClockwiseIcon />}
                      isIconOnly
                      variant="ghost"
                      isDisabled={disabled || !toolbarState?.undo}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => editor?.chain().focus().undo().run()}
                    />
                    <Button
                      label="Redo"
                      tooltip="Redo"
                      icon={<ArrowClockwiseIcon />}
                      isIconOnly
                      variant="ghost"
                      isDisabled={disabled || !toolbarState?.redo}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => editor?.chain().focus().redo().run()}
                    />
                  </HStack>
                )}
              </HStack>
            }
          />
          <EditorContent editor={editor} className="rich-writing" />
          {panel && (
            <SelectionOverlay
              editor={editor}
              label={panel === "link" ? "Edit link" : "Edit image"}
              onClose={() => setPanel(null)}
              onApply={applyPanel}
            >
              <VStack gap={3} className="rich-inspector">
                <FormLayout>
                  <TextInput
                    status={
                      urlError
                        ? { type: "error", message: urlError }
                        : undefined
                    }
                    statusVariant="detached"
                    label={panel === "link" ? "Link" : "Image URL"}
                    value={url}
                    onChange={(next) => {
                      setUrl(next);
                      setUrlError("");
                    }}
                    placeholder={
                      panel === "link"
                        ? "example.com"
                        : "/images/brand/logo.svg"
                    }
                    description={
                      panel === "link"
                        ? undefined
                        : "Use an existing image path or an HTTPS image URL. Select an image in the text to replace it."
                    }
                  />
                  {panel === "image" && (
                    <TextInput
                      label="Image description"
                      value={alt}
                      onChange={setAlt}
                      description="Describe meaningful images. Leave blank for a logo beside its written name."
                    />
                  )}
                </FormLayout>
                <HStack gap={2} wrap="wrap">
                  <Button
                    label={
                      panel === "link"
                        ? "Done"
                        : editingImage
                          ? "Update image"
                          : "Insert image"
                    }
                    size="sm"
                    type="submit"
                  />
                  {panel === "link" && editor?.isActive("link") && (
                    <Button
                      label="Remove link"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const selection = panelSelection.current.resolve(
                          editor.state.doc,
                        );
                        if (!selection || disabled) return;
                        editor.view.dispatch(
                          editor.state.tr.setSelection(selection),
                        );
                        editor
                          .chain()
                          .focus()
                          .extendMarkRange("link")
                          .unsetLink()
                          .run();
                        setPanel(null);
                      }}
                    />
                  )}
                  {panel === "image" && editingImage && (
                    <Button
                      label="Remove image"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (!editor || disabled) return;
                        const selection = panelSelection.current.resolve(
                          editor.state.doc,
                        );
                        if (!selection) return;
                        editor.view.dispatch(
                          editor.state.tr.setSelection(selection),
                        );
                        editor.chain().focus().deleteSelection().run();
                        setPanel(null);
                      }}
                    />
                  )}
                  <Button
                    label="Cancel"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPanel(null);
                      editor?.commands.focus();
                    }}
                  />
                </HStack>
              </VStack>
            </SelectionOverlay>
          )}
        </VStack>
        {limit !== undefined &&
          inlinePlainText(value).length >= limit * 0.8 && (
            <Text color="secondary" type="supporting" className="rich-counter">
              {inlinePlainText(value).length} of {limit}
            </Text>
          )}
      </Field>
    </VStack>
  );
}
