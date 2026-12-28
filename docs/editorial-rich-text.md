# Editing public text

Use `pnpm admin:preview:ensure`, then open `http://localhost:4311/content`.
Local edits save privately on this Mac. The **Live site** link opens production;
**Preview** renders the selected saved draft locally.

**New article** and **New project** are in Search as well as the libraries. Type a
title and press Return. A title used before gets a number after its address.

One toolbar sits above the article text and scrolls sideways on a phone. Bold,
italic, headings, lists and quotes each turn on with a tap and off with another.
**Link** accepts `example.com` and adds `https://`. **Photo** opens the photo picker
and puts the picture at the cursor, then asks what it shows, which can be skipped.
Pasting or dropping a picture does the same. Selecting a photo swaps the toolbar
for **Describe**, **Replace**, **Crop** and **Remove**. Photos are drawn again at up
to 2560 pixels before upload, which also removes the location a phone saved in
them; PNG graphics that fit and GIFs stay exact. Pasted Markdown becomes formatting.

Other text fields offer bold, italic and links on their label's line while they are
being edited. The homepage's fields also have an **Image** menu with the site's icons
and images by `/images/…` path or HTTPS address; their description may be blank for a decorative logo beside a written
name. An article's opening note is in Properties. A missing field is only marked on
the page after choosing it from the publish sheet.

A project page holds its title, summary, search description, main text, sections and
pictures, in the order the website shows them. The main text comes before the story
sections, and the website shows both when a project has both. The search description
appears on the page only while a project has neither. The
rest is in Properties, with the rarely used fields under **More**. A cover image
starts described by the project's title and a story image by its heading. Removing a
section offers Undo. An unfinished project can be previewed, and publishing leaves
out sections with nothing written.

Undo and redo remain available while editing, and History retains saved
versions across reloads. The **More actions** menu contains **Edit as Markdown**,
**Download a copy** and **Import a file**, then **Unpublish**, **Discard edits**,
**Clear** and **Delete** when they apply.

**Publish** opens one small sheet with the address, anything still missing, and one
button. **See what changed** lists the edits in words. Publishing sets the
publication date and visibility. Discard, clear, restore and import offer Undo.
**Delete** keeps the record under the library's Deleted filter, where it can be
restored.

Formatted fields use inline Markdown in the canonical file. Underline uses paired
`<u>` tags. Raw HTML otherwise displays as text. Images support the optional title
values `white`, `wide`, and `mark` to retain existing brand presentation. The
homepage's first rich edit sets `subheading_format: markdown`; later edits never
restore links based on spelling. Search descriptions and feeds receive plain text.

Preview renders the actual homepage, or the actual card and article for writing
and project field edits. Listing pages preview their introduction; systems also
previews its workflow. Article-body changes remain editable in Source and need
source review; they are not rendered by the field preview.

Local publishing stays disabled. To move a local draft to production, use
**Download a copy** here, open the same record in production Admin and choose
**Import a file**, then check it in Preview and publish.

## What a page lists

A page owns the records it lists and their order.

- The homepage names its experience, projects and articles in
  `sections.<section>.project_slugs` and `writing_slugs`. Work and Writing can trade
  places (`section_order`) and be hidden (`visible`); the introduction is always
  first. Until the homepage names its projects, each project's
  `homepage_placement` and `homepage_order` decide.
- The Work page orders each group in `buckets[].project_slugs`. A project's kind and
  visibility decide its group. A project that the page has not placed yet comes last.
- The Systems page has two to five steps.

`packages/content/src/public/project-order.ts` holds these rules for the site and
Admin. A project that is no longer published drops out of a list by itself.

## Blocks the editor cannot draw

Tables, checklists, HTML, footnotes and named link addresses stay in the text as
locked blocks, byte for byte. Tapping one offers **Edit** (its Markdown) and
**Remove**. Only text that cannot be split into blocks, such as a code block that
never closes, opens as plain Markdown.

## Copies, addresses and unsaved text

**Duplicate** makes a private copy with a new title and address, off the homepage.
An address can be changed in Properties at any time. Once a piece is published, the
address it had is kept in `former_slugs` and forwards (301) to the new one, and page
lists that name it still find it. A new piece can take an old address. The server
refuses a changed address that does not forward.

Text that has not reached the server yet is kept in this browser for up to 14 days,
restored when the piece opens again, and removed as soon as it is saved or Ani signs
out.

Link fields suggest the website's own pages, projects and articles by title while
you type, and fill in their address.
