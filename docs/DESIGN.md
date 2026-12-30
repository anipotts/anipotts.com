# Design

How the site and admin should look and behave. Detail lives in the linked
documents and in the components, which win if they disagree with this page.

## Shared principles

1. **Reuse before inventing.** Start from an existing component and its tokens.
   A new pattern needs a reason the current ones cannot meet.
2. **Quiet by default.** Hierarchy comes from type, spacing and alignment.
3. **Motion has a job.** It stays subtle, and
   `prefers-reduced-motion` turns non-essential motion off.
4. **Small screens are real screens.** Check 390px as carefully as desktop.
5. **Everyone can use it.** Keyboard access, visible focus, readable contrast
   and labelled controls are part of done.

## Space and edges

Distance says what belongs together, the way the knobs beside a burner say which
burner they light. The gap inside a thing is always smaller than the gap around it,
so nobody has to work out what goes with what.

| job                                                | site                        | admin               |
| -------------------------------------------------- | --------------------------- | ------------------- |
| a label and the line right under it                | `--s-0`, 4px                | `--spacing-1`, 4px  |
| parts of one thing: an icon and its word           | `--s-1`, 8px                | `--spacing-2`, 8px  |
| a control's side padding, small groups of controls | `--s-2`, 12px               | `--spacing-3`, 12px |
| neighbours: cards, tiles                           | `--grid-gap`, 16 to 24px    | `--spacing-3`, 12px |
| a heading and what it names                        | `--s-4`, 24px               | `--spacing-2`, 8px  |
| blocks of one page                                 | `--block-gap`, 32 to 48px   | `--spacing-5`, 20px |
| named sections                                     | `--section-gap`, 64 to 96px | `--spacing-6`, 24px |
| the edge of the page                               | `--page-gutter`, 20 to 40px | `--admin-gutter`    |

- Only the named gaps above grow with the window. Everything else is a fixed step.
- Corners go from small to large with the thing they are on. Site: `--radius-mark`
  (a logo in a tile), `--radius-control` (controls, blocks in a paragraph),
  `--radius-window` (a picture in a card), `--paper-radius` (the card). Admin:
  `--radius-inner`, `--radius-element`, `--radius-container`.
- A border marks something to type in or press, or the edge of a picture. It never
  separates two things; space does that.
- What sits at the end of a line meets the edge of the lines above and below it.
  An icon in a larger touch target is pulled out until the icon meets the edge
  (`--icon-overhang`).
- `pnpm test:brand` refuses a margin, padding, gap or corner that is off the scale.
  When a length comes from the thing it holds, say so on the line above:
  `/* off-scale: room for the 44px pause button */`.

## Public site

- Light pages run on ocean blue and dark pages on deep navy, both deepening from
  top to bottom (`--tide-1` to `--tide-5`). `#61abea` stays the brand mark's
  color. Colors, spacing, radius and type sizes come from
  `packages/brand/src/tokens.css`; fonts from `packages/brand/src/typography.css`.
- Every blue, its job and where it is set: [blues](design/blues.md). Pick from that
  list before adding one.
- The moving blue ribbon follows [public currents](design/public-currents.md).
- Copy is lowercase where the surrounding page is, direct and specific.
  `pnpm test:public-copy` checks the evergreen pages.
- The ribbon lives inside cards and lists only. The page behind keeps its own
  quiet tide, so a card never looks see-through.
- One project card (`CardLine`): the logo with no tile behind it, the name and a
  solid button share one row as tall as the logo, then the description runs the
  full width. A cover sits in a window above them. A name stops at two lines and
  a description at three, so any text keeps the same shape. The button turns
  blue on hover; the card, its words and its ribbon hold still.
- An icon has one meaning. `→` opens a page here, `↗` leaves the site, `←` goes
  back, and the four-corner expand icon enlarges a picture or video. `linkIcon`
  picks the arrow from the address, so never choose one by hand for a link whose
  address can change.
- A company or product named in a sentence beside its logo is a small white badge
  (`.name-badge`): logo first, then the name in blue, and it opens that company's
  own site. It is always a link, it stays on the sentence's baseline and it never
  splits across two lines. It takes no arrow, because the logo already says whose
  site it opens. A link to a phrase, a source or a page here stays underlined, and
  words inside a card never carry a badge. Authors get one by putting a logo in, or
  just after, a short link; `inlineHtml` does the rest.
- One type scale, listed at the top of `global.css`. A page has one title, one
  line under it, then paragraphs, and all of it runs the full width of the page
  column. Add no sizes between the steps. A named part of a page uses the section
  size; a heading inside a post or project story uses the smaller prose heading.
- Words on the blue page are weight 450, words on a card 400, and bold is 600.
  Letter spacing comes from the three `--*-tracking` values, never a raw number.
- Buttons and small tiles are squircles (`--squircle`), never circles or pills.
- An image in a card has four rounded corners and shares the text's edges.
- A picture is already there. A refresh draws it in the first frame, and on a slow
  first visit its frame is the picture's own main color until the whole one takes
  its place (`CoverImage`). Nothing on a page moves, fades in, blurs or changes
  size as it opens, words included. Run `node scripts/content/covers.mjs` after
  publishing new covers; until then a new one waits on the plain card color.
- A project cover is a small loop. Each is one SVG in `packages/site/src/loops`
  that animates itself, travels inside the page and is paired in `loops.json` with
  the picture it replaces. Uploading a new picture in Admin therefore wins over the
  loop. A loop ends where it starts, its first frame works as a still, and it stops
  for reduced motion and for "pause covers" in the footer.
- Section titles use the display face in lowercase.
  Motion uses `--quick`, `--slow` and one `--ease`, all in `global.css`. Moves
  between whole screens use the water in
  [public currents](design/public-currents.md).
- Posts and projects share one page: waves that settle on one deep blue, which
  runs to the footer in both themes. White belongs to cards, never to the page.

## Admin

- Quiet Precision is the approved direction: neutral surfaces, compact controls
  and restrained accents, built from the existing Astryx components.
- No divider lines, decorative borders or emoji.
- Phosphor is the only generic icon set. Icon-only controls need a tooltip, an
  accessible label and a target of at least 36px on desktop or 44px on mobile.
- One page frame. Every page starts at the same gutter, and its header and lists
  run the full width. A column of prose or fields is capped at
  `--admin-measure` from that same edge. Nothing is centred.
- One header (`PageHeader`, which `WorkspacePage` and the editor's bar draw): the
  title at the start, actions and the clock at the end, all on one line. The title's
  place, size and height never change between pages. A page opened from another one
  puts that page's title first ("Projects / claudemon"); a phone shows a back arrow
  instead. From 641px the header stays in view, and whatever sticks under it starts
  at `--admin-header-stuck`. Never build a second one or stack a bar on it.
- One accent, the theme's blue, on every page. The sidebar is the same on every page
  too: it carries no counts, because the header has the page's own.
- One motion system (`lib/motion.ts`, `styles/motion.css`). Wrap a change that
  moves or resizes the screen in `moveView`: a page drawn in place, a panel, the
  sidebar. Light and dark go through `moveTheme`, the same tide as the public
  site ([public currents](design/public-currents.md)). The sidebar and the right panel stay still; only the sheet
  between them moves, uncovering or covering either one the same way, on
  `--duration-medium` with `--ease-standard`. A control's own state uses
  `--duration-fast`. Stepping between rows beside an open panel is instant, and a
  panel never moves the list's scroll.
- Everything that folds in place opens and closes like the sidebar's groups, on
  that same speed and curve. A section uses `Collapsible`, `details`, or
  `.admin-fold` with `hidden`. Rows in a table or a list use `fold`
  (`lib/fold.ts`). Never mount or remove folded content without one of these.
- Search (`AdminSearch`) opens in the sidebar's place, never as a modal: the
  sidebar widens to 20rem and the sheet slides over. The page beside it stays
  live. On a phone it is a sheet over the page, with every page as a tile until
  something is typed; on a tablet it is a box at the top. A result names the thing first, then
  where it lives ("Project in Wiki").
- The page is one inset sheet beside the sidebar. Whatever a row opens sits in
  one right panel that mirrors the sidebar: full height, 24rem, on the sidebar's
  ground (`SplitView`, `SplitPanel`). Previous, next, the place in the list,
  Details and close share its first line. Below 1160px the open item is the page; the
  editor's panel is a drawer there, and a bottom sheet on phones.
- A page that is one embedded surface fills the window (`WorkspacePage fill`): the
  surface scrolls and the page does not. Lists keep the page as the scroller.
- A list's search and filters sit in `StickyBar`: they stay in view while the
  page scrolls, with the table's column names beneath them. On a phone only the
  column names stay. Nothing inside a page gets its own scroll box.
- A row opens from anywhere on it. Buttons and links inside it keep their own
  click.
- A chip marks an exception. The normal state (OK, Published, live) is a quiet
  dot, a plain word or nothing.
- Overview is a board (`components/workspace/Board.tsx`): the next step first, then
  one tile for each page. Every box has a set size, so loading, hidden, failed and
  loaded states change only the words inside it. A tile opens its page and shows
  one fact, never a list to work through.
- The next step (`NextStep`) keeps the same box on Overview, on Career below the
  desktop width and on its own page (`/career?step=next`). Moving between them
  holds it still while the rest fades (`moveView` with `card`). Where ap-mini can
  write to the tracker, Done leads its buttons, spins while it saves, then moves
  the card on and offers Undo in a toast above the bottom bar.
- Phones and tablets have one bar, at the bottom: Overview and "Search or go to".
  A page being edited has the editor's bar at the top instead, and no other.
- The editor's bar is the page header with one word for the state, Publish and a
  menu at its end. The title joins it once the page's own title scrolls away.
  Publish is always tappable. Its sheet says what and where, lists what is still
  missing as links to those fields, and has one button. Reading the edits is
  optional and in words, never Markdown or a diff.
- What can be undone happens at once and offers Undo in a toast. Taking a page
  off the website, clearing and deleting ask once first, and say what happens to
  the live page. Deleted records are kept under the library's Deleted filter.
- The editor saves by itself and retries by itself. It asks the author only when
  two different texts exist.
- A list row is one line on a wide screen and two on a phone. An app's icon names
  its source, so the source gets no column.
- On a phone a row has no columns: the title with one short fact at the end of its
  line, then the detail under both at full width, two lines each at most. Give long
  text to `RowTitle`'s `mobile` and mark its column `offPhone`.
- Times read on a 12-hour Eastern clock everywhere, as the page clock does.
- Say a fact once. A header does not count what the list under it already
  groups, and a status line appears only when it says something the page does
  not.
- Show a system's reason in plain words (`opsPlainDetail`). The exit code and
  other raw facts stay in the entry's panel.
- An open item's panel is its content. The two or three facts read first sit in
  one quiet line under its name (`RecordHeader`'s `subline`). Every other fact, id
  and earlier version is in one list behind the bar's Details button
  (`SplitPanel`'s `details`, `InfoList`): under the name beside the list, a bottom
  sheet below that. What is wrong, or what limits how far an item can be trusted,
  stays in the panel.
- Facts on a page are a label column and a value column at body size
  (`DefinitionList`).
  History rows share those columns and have no header (`HistoryList`). Section
  titles in a panel are body size and semibold (`FactSection`).
- Saved, reviewed, published and live are separate states with separate labels.

## Read next

- [Quiet Precision component catalog](design/quiet-precision-catalog.md)
- [Quiet Precision delivery contract](design/admin-workspace/quiet-precision-delivery.md)
- [Hybrid web QA](testing/hybrid-qa.md): browser checks and widths
