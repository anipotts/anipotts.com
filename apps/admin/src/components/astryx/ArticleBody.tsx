import React, {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { TextSelection, NodeSelection, type Selection } from "@tiptap/pm/state";
import { Markdown } from "@tiptap/markdown";
import {
  CommandPalette,
  CommandPaletteInput,
} from "@astryxdesign/core/CommandPalette";
import { createStaticSource } from "@astryxdesign/core/Typeahead";
import { Field } from "@astryxdesign/core/Field";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CodeIcon,
  ImageIcon,
  LinkIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  QuotesIcon,
  TextBIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextItalicIcon,
} from "@phosphor-icons/react";
import { safeInlineUrl } from "@anipotts/content/public/inline";
import { SITE_LINKS } from "../../lib/site-links";
import { articleDocument, articleExtensions } from "../../lib/article-markdown";
import { EditorSelectionBookmark } from "../../lib/editor-selection-bookmark";
import {
  ImageInputError,
  imageShown,
  type EditorialImages,
} from "../../lib/editorial-images";
import { editorialMediaPrefix } from "../../lib/editorial-media";
import { completeUrl, looksLikeMarkdown } from "../../lib/typed-text";
import { ImageCropDialog } from "./ImageCropDialog";
import { SelectionOverlay } from "./SelectionOverlay";
import {
  Banner,
  Button,
  TextArea,
  TextInput,
  ToggleButton,
  ToggleButtonGroup,
} from "./WritingControls";

const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/gif";
/** How long a failed photo keeps its retry on screen. */
const RETRY_VISIBLE_MS = 15_000;

const imageSelection = (selection: Selection): selection is NodeSelection =>
  selection instanceof NodeSelection && selection.node.type.name === "image";
const lockedSelection = (selection: Selection): selection is NodeSelection =>
  selection instanceof NodeSelection &&
  selection.node.type.name === "lockedBlock";
const countWords = (text: string) =>
  text.trim() ? text.trim().split(/\s+/u).length : 0;

const insertionSource = createStaticSource([
  { id: "paragraph", label: "Paragraph" },
  { id: "heading", label: "Heading" },
  { id: "subheading", label: "Subheading" },
  { id: "bulletList", label: "Bullet list" },
  { id: "orderedList", label: "Numbered list" },
  { id: "blockquote", label: "Quote" },
  { id: "codeBlock", label: "Code" },
  { id: "divider", label: "Line" },
  { id: "image", label: "Photo" },
  { id: "link", label: "Link" },
]);

const panelNames = {
  link: "Edit link",
  alt: "Describe this photo",
  raw: "Edit this block",
};

const firstImage = (files?: FileList | null) =>
  Array.from(files ?? []).find((file) => file.type.startsWith("image/"));
/** Phones have no slash menu: "/" there is only a character. */
const hasTouchKeyboard = () =>
  Boolean(window.matchMedia?.("(pointer: coarse)").matches);

export function ArticleBody({
  value,
  images,
  onChange,
  disabled,
  resetGeneration = 0,
  flushRef,
  onDirty,
  label,
}: {
  value: string;
  images: EditorialImages;
  /** Shown above the text where it is one field of a form. An article's text
   * is the page itself and goes without. */
  label?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  resetGeneration?: number;
  flushRef?: RefObject<(() => void) | null>;
  onDirty?: () => void;
}) {
  const advancedFormatting = useMemo(
    () => articleDocument(value) === null,
    [value],
  );
  const [sourceMode, setSourceMode] = useState(advancedFormatting);
  const [focusVisual, setFocusVisual] = useState(false);
  const modeReset = useRef(resetGeneration);
  useEffect(() => {
    // A restore or record change may choose a different editing mode. Ordinary
    // source edits keep the textarea mounted until the author switches modes.
    if (modeReset.current !== resetGeneration) {
      modeReset.current = resetGeneration;
      setSourceMode(advancedFormatting);
      setFocusVisual(false);
    } else if (advancedFormatting) setSourceMode(true);
  }, [advancedFormatting, resetGeneration]);
  return advancedFormatting || sourceMode ? (
    <VStack gap={3}>
      <Banner
        status="info"
        title={
          advancedFormatting
            ? "This text includes advanced formatting"
            : "Editing the Markdown"
        }
      />
      {!advancedFormatting && (
        <Button
          label="Use rich text"
          variant="ghost"
          isDisabled={disabled}
          onClick={() => {
            setFocusVisual(true);
            setSourceMode(false);
          }}
        />
      )}
      <TextArea
        label={label ?? "Article body"}
        value={value}
        onChange={onChange}
        rows={20}
        isDisabled={disabled}
      />
    </VStack>
  ) : (
    <VisualArticleBody
      images={images}
      value={value}
      onChange={onChange}
      disabled={disabled}
      resetGeneration={resetGeneration}
      flushRef={flushRef}
      onDirty={onDirty}
      label={label}
      focusOnMount={focusVisual}
    />
  );
}

function VisualArticleBody({
  value,
  images,
  onChange,
  disabled,
  resetGeneration = 0,
  flushRef,
  onDirty,
  label,
  focusOnMount = false,
}: {
  value: string;
  images: EditorialImages;
  onChange: (value: string) => void;
  disabled?: boolean;
  resetGeneration?: number;
  flushRef?: RefObject<(() => void) | null>;
  onDirty?: () => void;
  label?: string;
  focusOnMount?: boolean;
}) {
  const id = useId();
  const toast = useToast();
  const lastValue = useRef(value);
  const lastReset = useRef(resetGeneration);
  const change = useRef(onChange);
  change.current = onChange;
  const dirty = useRef(false);
  const dirtyCallback = useRef(onDirty);
  dirtyCallback.current = onDirty;
  const [focused, setFocused] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  /** What the small panel at the text edits, and the place it opened on. */
  const [panel, setPanel] = useState<"link" | "alt" | "raw" | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const panelTarget = useRef(new EditorSelectionBookmark());
  const panelInput = useRef<HTMLInputElement>(null);
  const rawInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (panel) (panelInput.current ?? rawInput.current)?.focus();
  }, [panel]);
  const [cropping, setCropping] = useState<string | null>(null);
  const cropTarget = useRef(new EditorSelectionBookmark());
  /** Where the photo being added goes. It outlives a failed upload, so Try
   * again still finds the place after more writing. */
  const photoTarget = useRef(new EditorSelectionBookmark());
  /** A photo on its way in. A newer one replaces it. */
  const [adding, setAdding] = useState(false);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);
  const picker = useRef<HTMLInputElement>(null);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions: [...articleExtensions(), Markdown],
    content: articleDocument(value) ?? undefined,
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
        if (
          event.key === "/" &&
          !hasTouchKeyboard() &&
          view.state.selection.$from.parent.textContent === ""
        ) {
          event.preventDefault();
          setCommandsOpen(true);
          return true;
        }
        return false;
      },
      handlePaste: (view, event) => {
        if (!view.editable) return false;
        const file = firstImage(event.clipboardData?.files);
        if (file) {
          event.preventDefault();
          void addPhoto(file);
          return true;
        }
        const pasted = event.clipboardData?.getData?.("text/plain") ?? "";
        if (
          view.state.selection.$from.parent.type.spec.code ||
          event.clipboardData?.getData?.("text/html") ||
          !looksLikeMarkdown(pasted)
        )
          return false;
        event.preventDefault();
        const { content } = articleDocument(pasted) ?? {};
        // A table or HTML would come apart as text, so it arrives locked.
        if (content?.some((part) => part.type === "lockedBlock"))
          editor?.commands.insertContent(content);
        else
          editor?.commands.insertContent(pasted, { contentType: "markdown" });
        return true;
      },
      handleDrop: (view, event) => {
        if (!view.editable) return false;
        const file = firstImage(event.dataTransfer?.files);
        if (!file) return false;
        event.preventDefault();
        const point = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        if (point)
          view.dispatch(
            view.state.tr.setSelection(
              TextSelection.near(view.state.doc.resolve(point.pos)),
            ),
          );
        void addPhoto(file);
        return true;
      },
      attributes: {
        id,
        role: "textbox",
        "aria-label": label ?? "Article body",
        "aria-multiline": "true",
        "data-placeholder": "Write",
        spellcheck: "true",
      },
    },
    onTransaction: ({ transaction }) => {
      panelTarget.current.map(transaction);
      cropTarget.current.map(transaction);
      photoTarget.current.map(transaction);
    },
    onUpdate: ({ editor }) => {
      if (dirtyCallback.current && flushRef) {
        dirty.current = true;
        dirtyCallback.current();
      } else {
        const next = editor.getMarkdown();
        lastValue.current = next;
        change.current(next);
      }
    },
  });
  const state = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor
        ? {
            image: imageSelection(editor.state.selection),
            locked: lockedSelection(editor.state.selection),
            imageSrc: String(editor.getAttributes("image").src ?? ""),
            wordCount: countWords(editor.getText({ blockSeparator: " " })),
            bold: editor.isActive("bold"),
            italic: editor.isActive("italic"),
            link: editor.isActive("link"),
            heading: editor.isActive("heading", { level: 2 }),
            subheading: editor.isActive("heading", { level: 3 }),
            bulletList: editor.isActive("bulletList"),
            orderedList: editor.isActive("orderedList"),
            blockquote: editor.isActive("blockquote"),
            codeBlock: editor.isActive("codeBlock"),
            undo: editor.can().undo(),
            redo: editor.can().redo(),
          }
        : null,
  });
  const wordCount =
    state?.wordCount ??
    countWords(editor?.getText({ blockSeparator: " " }) ?? "");
  useEffect(() => {
    if (focusOnMount) editor?.view.focus();
  }, [editor, focusOnMount]);
  useEffect(() => {
    if (!flushRef || !editor) return;
    const flush = () => {
      if (!dirty.current) return;
      dirty.current = false;
      const next = editor.getMarkdown();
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
      dirty.current = false;
      lastValue.current = value;
      const document = articleDocument(value);
      if (document) editor.commands.setContent(document, { emitUpdate: false });
    }
  }, [value, editor, resetGeneration]);
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);
  const command = () => editor?.chain().focus();
  const marks = [
    {
      name: "bold",
      label: "Bold",
      icon: <TextBIcon />,
      run: () => command()?.toggleBold().run(),
    },
    {
      name: "italic",
      label: "Italic",
      icon: <TextItalicIcon />,
      run: () => command()?.toggleItalic().run(),
    },
  ] as const;
  const blocks = [
    {
      name: "heading",
      label: "Heading",
      icon: <TextHTwoIcon />,
      run: () => command()?.toggleHeading({ level: 2 }).run(),
    },
    {
      name: "subheading",
      label: "Subheading",
      icon: <TextHThreeIcon />,
      run: () => command()?.toggleHeading({ level: 3 }).run(),
    },
    {
      name: "bulletList",
      label: "Bullet list",
      icon: <ListBulletsIcon />,
      run: () => command()?.toggleBulletList().run(),
    },
    {
      name: "orderedList",
      label: "Numbered list",
      icon: <ListNumbersIcon />,
      run: () => command()?.toggleOrderedList().run(),
    },
    {
      name: "blockquote",
      label: "Quote",
      icon: <QuotesIcon />,
      run: () => command()?.toggleBlockquote().run(),
    },
    {
      name: "codeBlock",
      label: "Code",
      icon: <CodeIcon />,
      run: () => command()?.toggleCodeBlock().run(),
    },
  ] as const;
  const isOff = disabled || !editor;

  function openPanel(next: "link" | "alt" | "raw") {
    if (!editor) return;
    panelTarget.current.capture(editor.state.selection);
    setText(
      String(
        (next === "link"
          ? editor.getAttributes("link").href
          : next === "alt"
            ? editor.getAttributes("image").alt
            : editor.getAttributes("lockedBlock").raw) ?? "",
      ),
    );
    setError("");
    setPanel(next);
  }
  /** Writing goes on under the photo. Typing never replaces it. */
  function continueBelow(image: number) {
    if (!editor) return;
    editor
      .chain()
      .focus(undefined, { scrollIntoView: false })
      .setTextSelection(Math.min(image + 1, editor.state.doc.content.size))
      .run();
  }
  function closePanel() {
    setPanel(null);
    if (panel !== "alt" || !editor) return;
    const { selection } = editor.state;
    if (imageSelection(selection)) continueBelow(selection.from);
  }
  function applyPanel() {
    if (isOff || !editor) return;
    const selection = panelTarget.current.resolve(editor.state.doc);
    if (!selection) {
      setError("What this was for is gone. Close this and pick a new place.");
      return;
    }
    if (panel === "alt") {
      if (!imageSelection(selection)) return;
      editor.view.dispatch(editor.state.tr.setSelection(selection));
      editor.commands.updateAttributes("image", { alt: text.trim() });
      setPanel(null);
      continueBelow(selection.from);
      return;
    }
    if (panel === "raw") {
      if (!lockedSelection(selection)) return;
      const next = articleDocument(text);
      if (!next) {
        setError("This Markdown isn’t finished. Close any open code block.");
        return;
      }
      // What it says now decides whether it is still locked.
      editor
        .chain()
        .focus()
        .insertContentAt(
          { from: selection.from, to: selection.to },
          text.trim() ? (next.content ?? []) : [],
        )
        .run();
      setPanel(null);
      return;
    }
    const href = completeUrl(text);
    if (!href || !safeInlineUrl(href)) {
      setError("That address doesn’t look right.");
      return;
    }
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    if (selection.empty && !editor.isActive("link"))
      command()
        ?.insertContent({
          type: "text",
          text: text.trim(),
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    else command()?.extendMarkRange("link").setLink({ href }).run();
    setPanel(null);
  }
  function removeLink() {
    const selection = editor && panelTarget.current.resolve(editor.state.doc);
    if (isOff || !editor || !selection) return;
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    command()?.extendMarkRange("link").unsetLink().run();
    setPanel(null);
  }
  /** Picking a photo is the whole job: it lands where the cursor was, or in
   * place of the selected photo, and then asks what it shows. */
  async function addPhoto(
    file: File,
    retry?: EditorSelectionBookmark,
  ): Promise<void> {
    if (isOff || !editor) return;
    const target = retry ?? new EditorSelectionBookmark();
    if (!retry) target.capture(editor.state.selection);
    photoTarget.current = target;
    upload.current?.abort();
    const mine = new AbortController();
    upload.current = mine;
    const { signal } = mine;
    setAdding(true);
    const placeNow = () => {
      const place = target.resolve(editor.state.doc);
      if (place) return place;
      throw new ImageInputError("The photo’s place was deleted. Add it again.");
    };
    try {
      placeNow();
      const decoded = await createImageBitmap(file).catch(() => {
        throw new ImageInputError(
          "This photo couldn’t be opened. Try a JPEG, PNG, WebP or GIF.",
        );
      });
      decoded.close();
      signal.throwIfAborted();
      const src = await images.upload(file, signal);
      await imageShown(src);
      signal.throwIfAborted();
      if (editor.isDestroyed) return;
      const place = placeNow();
      if (imageSelection(place)) {
        editor.view.dispatch(editor.state.tr.setSelection(place));
        editor.commands.updateAttributes("image", { src });
        return;
      }
      // Photos are blocks. A caret inside prose should never cut a word in two.
      const { $to } = place;
      const insertAt =
        $to.parent.isTextblock && $to.parentOffset > 0 ? $to.end() : place.to;
      editor.commands.insertContentAt(insertAt, {
        type: "image",
        attrs: { src, alt: "" },
      });
      let added: number | null = null;
      editor.state.doc.descendants((node, position) => {
        if (node.type.name === "image" && node.attrs.src === src)
          if (
            added === null ||
            Math.abs(position - insertAt) < Math.abs(added - insertAt)
          )
            added = position;
      });
      if (added === null) return;
      editor.commands.setNodeSelection(added);
      const photo = editor.view.nodeDOM(added);
      if (photo instanceof HTMLElement)
        photo.scrollIntoView?.({ block: "center" });
      openPanel("alt");
    } catch (reason) {
      if (signal.aborted) return;
      void toast({
        type: "error",
        body:
          reason instanceof ImageInputError
            ? reason.message
            : "Couldn’t save the photo.",
        uniqueID: "article-photo",
        isAutoHide: true,
        autoHideDuration: RETRY_VISIBLE_MS,
        endContent: target.resolve(editor.state.doc) && (
          <Button
            label="Try again"
            size="sm"
            onClick={() => void addPhoto(file, target)}
          />
        ),
      });
    } finally {
      if (upload.current === mine) {
        upload.current = null;
        setAdding(false);
      }
    }
  }
  const editsImage = Boolean(state?.image && focused);
  const editsLocked = Boolean(state?.locked && focused);
  const canCrop =
    state?.imageSrc.startsWith(editorialMediaPrefix) &&
    !/\.gif(?:[?#]|$)/iu.test(state.imageSrc);
  return (
    <Field label={label ?? "Article body"} isLabelHidden={!label} inputID={id}>
      <VStack
        gap={0}
        className={`article-composer${label ? " article-composer-field" : ""}`}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setFocused(false);
        }}
      >
        <Toolbar
          label={label ? `${label} formatting` : "Article formatting"}
          size="sm"
          className="document-editor-toolbar"
          // The text keeps its cursor, and a phone its keyboard.
          onMouseDown={(event) => event.preventDefault()}
          startContent={
            editsImage ? (
              <HStack
                gap={1}
                className="editor-toolbar-controls"
                role="group"
                aria-label="Selected photo"
              >
                <Button
                  label="Describe"
                  size="sm"
                  variant="ghost"
                  isDisabled={isOff}
                  onClick={() => openPanel("alt")}
                />
                <Button
                  label="Replace"
                  size="sm"
                  variant="ghost"
                  isDisabled={isOff}
                  isLoading={adding}
                  onClick={() => picker.current?.click()}
                />
                {canCrop && (
                  <Button
                    label="Crop"
                    size="sm"
                    variant="ghost"
                    isDisabled={isOff}
                    onClick={() => {
                      cropTarget.current.capture(editor!.state.selection);
                      setCropping(state!.imageSrc);
                    }}
                  />
                )}
                <Button
                  label="Remove"
                  size="sm"
                  variant="ghost"
                  isDisabled={isOff}
                  onClick={() => command()?.deleteSelection().run()}
                />
              </HStack>
            ) : editsLocked ? (
              <HStack
                gap={1}
                className="editor-toolbar-controls"
                role="group"
                aria-label="Selected block"
              >
                <Button
                  label="Edit"
                  size="sm"
                  variant="ghost"
                  isDisabled={isOff}
                  onClick={() => openPanel("raw")}
                />
                <Button
                  label="Remove"
                  size="sm"
                  variant="ghost"
                  isDisabled={isOff}
                  onClick={() => command()?.deleteSelection().run()}
                />
              </HStack>
            ) : (
              <HStack gap={1} className="editor-toolbar-controls">
                <Formats
                  label="Text style"
                  items={marks}
                  active={state}
                  isDisabled={isOff}
                />
                <Button
                  label="Link"
                  tooltip="Link"
                  icon={<LinkIcon />}
                  isIconOnly
                  variant="ghost"
                  aria-pressed={Boolean(state?.link)}
                  isDisabled={isOff}
                  onClick={() => openPanel("link")}
                />
                <Button
                  label="Photo"
                  tooltip="Photo"
                  icon={<ImageIcon />}
                  isIconOnly
                  variant="ghost"
                  isDisabled={isOff}
                  isLoading={adding}
                  onClick={() => picker.current?.click()}
                />
                <Formats
                  label="Paragraph style"
                  items={blocks}
                  active={state}
                  isDisabled={isOff}
                />
                <HStack gap={1} className="editor-toolbar-group">
                  <Button
                    label="Undo"
                    tooltip="Undo"
                    icon={<ArrowCounterClockwiseIcon />}
                    isIconOnly
                    variant="ghost"
                    isDisabled={isOff || !state?.undo}
                    onClick={() => command()?.undo().run()}
                  />
                  <Button
                    label="Redo"
                    tooltip="Redo"
                    icon={<ArrowClockwiseIcon />}
                    isIconOnly
                    variant="ghost"
                    isDisabled={isOff || !state?.redo}
                    onClick={() => command()?.redo().run()}
                  />
                </HStack>
              </HStack>
            )
          }
        />
        <input
          ref={picker}
          type="file"
          accept={IMAGE_TYPES}
          aria-label="Choose a photo"
          hidden
          disabled={isOff}
          onChange={(event) => {
            const file = firstImage(event.currentTarget.files);
            // The same photo can be picked again.
            event.currentTarget.value = "";
            if (file) void addPhoto(file);
          }}
        />
        <CommandPalette
          isOpen={commandsOpen}
          onOpenChange={(next) => {
            setCommandsOpen(next);
            if (!next) {
              setCommandQuery("");
              editor?.commands.focus();
            }
          }}
          label="Insert into the text"
          searchSource={insertionSource}
          input={
            <CommandPaletteInput
              value={commandQuery}
              onChange={(event) => setCommandQuery(event.currentTarget.value)}
              placeholder="Insert a block…"
            />
          }
          width="min(420px, calc(100vw - 32px))"
          onValueChange={(id) => {
            setCommandsOpen(false);
            setCommandQuery("");
            if (disabled) return;
            if (id === "image") picker.current?.click();
            else if (id === "link") openPanel("link");
            else if (id === "paragraph") command()?.setParagraph().run();
            else if (id === "divider") command()?.setHorizontalRule().run();
            else blocks.find((item) => item.name === id)?.run();
          }}
        />
        {panel && (
          <SelectionOverlay
            editor={editor}
            label={panelNames[panel]}
            onClose={closePanel}
            onApply={applyPanel}
          >
            <VStack gap={3} padding={4}>
              {panel === "raw" ? (
                <TextArea
                  ref={rawInput}
                  label="Markdown"
                  rows={8}
                  value={text}
                  isDisabled={disabled}
                  onChange={(next) => {
                    setText(next);
                    setError("");
                  }}
                  status={error ? { type: "error", message: error } : undefined}
                />
              ) : (
                <TextInput
                  ref={panelInput}
                  label={
                    panel === "link" ? "Link" : "What does this photo show?"
                  }
                  placeholder={panel === "link" ? "example.com" : undefined}
                  list={panel === "link" ? SITE_LINKS : undefined}
                  value={text}
                  isDisabled={disabled}
                  onChange={(next) => {
                    setText(next);
                    setError("");
                  }}
                  status={error ? { type: "error", message: error } : undefined}
                />
              )}
              <HStack gap={2} wrap="wrap">
                <Button
                  label="Done"
                  size="sm"
                  variant="primary"
                  type="submit"
                  isDisabled={disabled}
                />
                {panel === "link" && state?.link ? (
                  <Button
                    label="Remove link"
                    size="sm"
                    variant="ghost"
                    onClick={removeLink}
                  />
                ) : (
                  <Button
                    label={panel === "alt" ? "Skip" : "Cancel"}
                    size="sm"
                    variant="ghost"
                    onClick={closePanel}
                  />
                )}
              </HStack>
            </VStack>
          </SelectionOverlay>
        )}
        {cropping && (
          <ImageCropDialog
            src={cropping}
            images={images}
            onClose={() => {
              setCropping(null);
              editor?.commands.focus(undefined, { scrollIntoView: false });
            }}
            onCropped={(src) => {
              if (isOff || !editor) return;
              const selection = cropTarget.current.resolve(editor.state.doc);
              if (!selection || !imageSelection(selection))
                throw new ImageInputError("This photo is no longer here.");
              editor.view.dispatch(editor.state.tr.setSelection(selection));
              editor.commands.updateAttributes("image", { src });
            }}
          />
        )}
        <EditorContent editor={editor} />
      </VStack>
      {!label && (
        <Text
          className="article-word-count"
          color="secondary"
          type="supporting"
        >
          {wordCount} {wordCount === 1 ? "word" : "words"}
        </Text>
      )}
    </Field>
  );
}

type Format = {
  readonly name: string;
  readonly label: string;
  readonly icon: React.ReactNode;
  readonly run: () => void;
};
/** One tap turns a style on, another turns it off. */
function Formats({
  label,
  items,
  active,
  isDisabled,
}: {
  label: string;
  items: readonly Format[];
  active: Record<string, unknown> | null;
  isDisabled: boolean;
}) {
  return (
    <HStack gap={1} className="editor-toolbar-group">
      <ToggleButtonGroup
        label={label}
        type="multiple"
        isDisabled={isDisabled}
        value={items
          .filter((item) => active?.[item.name])
          .map((item) => item.name)}
        onChange={(values) =>
          items
            .find(
              (item) =>
                values.includes(item.name) !== Boolean(active?.[item.name]),
            )
            ?.run()
        }
      >
        {items.map((item) => (
          <ToggleButton
            key={item.name}
            value={item.name}
            label={item.label}
            tooltip={item.label}
            icon={item.icon}
            isIconOnly
            isDisabled={isDisabled}
          />
        ))}
      </ToggleButtonGroup>
    </HStack>
  );
}
