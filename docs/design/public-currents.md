# public currents

The blue on anipotts.com is two things that never mix. The **ribbon** lives
inside cards and lists. The **tide** is the page behind them, which gets deeper
from top to bottom. The page never shows the ribbon: when it did, cards looked
half see-through.

`packages/site/src/lib/shared-currents.ts` draws everything that moves. `Shell`
installs it on every page, so pages with no cards move too.

## the ribbon

A ribbon is one band of five close blues (`--flow-1` to `--flow-5` in
`AmbientFlow`). It narrows, turns over and opens again. Every card with an
`AmbientFlow` crops its own window of one page-wide scene. Each row of cards has
one ribbon, sized to the row, so it carries on from a card to its neighbour and
no card is left empty on a wide screen. A list taller than one ribbon gets more.

In work cards the ribbon fades into paper under the words, so text always sits
on a calm ground. The writing list keeps the full ribbon.

| surface       | component                         | where it appears                              |
| ------------- | --------------------------------- | --------------------------------------------- |
| press feature | `PressMention` (a ribbon its own) | home                                          |
| featured work | `ExperienceFeatureCard`           | home, `/work`                                 |
| work card     | `WorkCard`                        | home work list, `/work`, editor card preview  |
| writing list  | `WritingList`                     | home, `/writing`, more writing under articles |

A writing list takes one crop for the whole sheet, so the ribbon runs behind
every row unbroken. Each row also keeps a hidden crop of its own (`quiet`),
which the article's header waves grow from when it opens. Hidden crops are drawn
only on layout and just before that motion.

What moves it:

- **arrival**: the first time a route is shown in a tab, each card's ribbon runs
  in from the left and opens as it goes, when the card scrolls into view.
  Reloads, back and forward, and routes already seen start settled.
- **drift**: at rest it travels slowly one way, drawn at 30 frames a second.
- **scroll**: scrolling carries it along, eased so it coasts to rest, and it
  stands a little taller while it moves.

The mouse never touches the water. Hovering a card or a row changes only its
arrow or its tint, so the waves keep their pace.

## the tide

`PageCurrent` paints four horizons over the whole page, each one step deeper
(`--tide-1` to `--tide-5` in the brand tokens). Its markup is static, so it is
there before any script. The shared scene drifts the horizons at 15 frames a
second, easing in from the authored shapes. It appears behind home, `/work`,
`/writing`, `/systems`, `/business`, `/links` and 404.

Going to another page carries the horizons along on a short surge, the same way
the page itself moves, and they coast back to their drift. They hang at twice
their drawn depth below the page so the surge never shows an end.

Posts and projects open on the same blues. `DetailWaves` paints three still
waves behind the header, and they settle on one deep ground (`--tide-4` in
light, near black in dark) that runs to the footer. In both themes the words sit
on that ground, so the page never changes surface halfway down. In dark,
a writing row's ribbon turns into the header's waves on open and back on close.

## water between screens

`packages/brand/src/tide.ts` moves one full-screen wave, shared with admin. The
layout never moves: the browser holds a picture of the old screen, and the wave
uncovers the new one behind it.

| move                | water                               | started by                      |
| ------------------- | ----------------------------------- | ------------------------------- |
| page to page        | forward runs left, back runs right  | `writing-transitions.ts`        |
| project card, back  | wells up from the cover, runs back  | `cover-motion.ts`               |
| light and dark      | night comes down, day rises         | `Nav`, admin's `moveTheme`      |
| site to admin, back | rises to admin's plain color, falls | `admin-tide.ts`, `site-tide.ts` |
| the same, for ani   | rises to the next step card's blue  | `step.ts`, admin's `step-back`  |

- **back** is the browser's back button, and any link to a page above this one
  (`goesBack`), such as the wordmark or the link over a project.
- **a project card** opens into its page. The browser carries the cover, icon and
  title to their places, cover first, and the same blues as the current well up
  from under the cover until they are the page. Going back, they run back under it
  and the list is there again. The card itself never moves. When the cover is out
  of view, or the pages share no cover, the current runs instead. A
  looping cover plays on through the move: a dot of it outside the body keeps its
  clock running while the page changes.
- **light and dark** works from any page, scroll position or open panel, when
  the device's own setting changes, and in the middle of another move.
- **site and admin** are two addresses, so no browser transition spans them. The
  water rises until the screen is admin's empty background, then the browser
  goes there. A cookie that lasts 15 seconds (`ap-tide`) tells the other side
  to start on that color. It has no part in sign-in, which is still Cloudflare
  Access. If admin does not open within 10 seconds, or on Escape, the water
  falls again.
- **stepping back** replaces that on a desktop that has opened admin in the last
  12 hours. The water rises to the blue of the next step card, with the footer's
  question and address still standing. Admin starts so close to that card that
  it fills the screen, then pulls back until it is one piece of the overview.
  The website link moves in to the card again, and the water falls from its
  blue. A cookie (`ap-owner`) remembers that admin opened; it picks the motion
  and has no part in sign-in. Only the site's public words cross over, never
  the card's. Phones, other admin pages and everyone else get the tide.
- A new move settles the one before it, so quick taps always land.
- In dark, opening a post keeps its own motion, where the row's ribbon becomes
  the header's waves.

Reduced motion and hidden tabs change at once. Browsers without view transitions
cover the screen with the water to change the theme, and change pages plainly.

## past the edges of the page

Pulling past the top or bottom of a page shows the browser's canvas, the color
behind everything. `scripts/page-canvas.ts` keeps it on the blue that end
finishes with: `--tide-1` at the top, `--tide-5` (`data-deep-canvas`) past the
middle, and the reading ground at the end of a post or project. A page that fits the window
does not bounce (`data-fits`). The browser bar on phones
(`theme-color`) follows the blue under it. `PageCurrent` paints its own first
blue, so the change behind it is never seen.

## colors

Light is ocean, dark is deep. White text on the top of the light tide is 5:1,
and card text stays above 4.5:1 on every blue of the ribbon. Check both before
changing a value. In dark, every blue of the ribbon is lighter than the page's
lightest (`--tide-1`) and is a clearer royal blue, so a card never looks like a hole in
the page. `scripts/ci/landscape.test.mjs` holds both rules.

## small screens, reduced motion and pauses

Below 1024px the scroll push is smaller and scrolling
draws at 30 frames a second. `prefers-reduced-motion` draws one still frame and
returns the tide to its authored shapes. Nothing runs in a hidden tab, and cards
out of view are not redrawn. Social cards, article bodies, nav and Admin carry
no currents.

## tuning

Pull request previews have a `tweaks` button at the bottom left. Locally, run
`pnpm dev:www` and open any page with `?motion`. The panel compares dark colors
for the ribbon and the page, edits the motion values, replays the arrival, and
outlines every surface: pink for moving currents, teal for still geometry.
Choices follow you between pages until the tab closes. `copy` puts them on the
clipboard, `reset` returns to the site's own, and `?motion=off` closes the panel.
Production builds do not include it.
