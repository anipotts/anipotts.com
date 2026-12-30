# blues

Every blue on anipotts.com, what it is for and where it is set. Light is ocean and
dark is deep. The code wins if this page disagrees, and
`node --test scripts/ci/blue-palette.test.mjs` fails until the two match again.

How the blues move is in [public currents](public-currents.md).

## the page

The tide: five steps from the top of a page to its end. Set in
`packages/brand/src/tokens.css`.

| token      | light     | dark      | where                                            |
| ---------- | --------- | --------- | ------------------------------------------------ |
| `--tide-1` | `#2d6cd3` | `#152f73` | top of a page, the first paint, phone status bar |
| `--tide-2` | `#2764c9` | `#112662` | second step                                      |
| `--tide-3` | `#215cbf` | `#0e1f53` | third step                                       |
| `--tide-4` | `#1b54b6` | `#0b1845` | fourth step, and the light ground of a post      |
| `--tide-5` | `#154dae` | `#081236` | the end of the page and past it                  |

Posts and projects settle on one ground: `--tide-4` in light, `#080f26` in dark.
Code blocks and frames on it are `#2764c9` in light and `#131c3c` in dark. On other
pages that raised surface is `#3b78db` in light and `#0f1630` in dark.

## the ribbon

The moving wave inside cards and lists, never on the page behind them. Set in
`packages/site/src/components/AmbientFlow.astro`.

| token      | light, ocean | dark, royal |
| ---------- | ------------ | ----------- |
| `--flow-1` | `#cfe5fd`    | `#3a62cc`   |
| `--flow-2` | `#aed1fb`    | `#345ac0`   |
| `--flow-3` | `#98c0f8`    | `#2f51b1`   |
| `--flow-4` | `#8bb1f5`    | `#2a48a1`   |
| `--flow-5` | `#87a9f3`    | `#253f90`   |

## cards

Set in `packages/site/src/styles/global.css`. Cards with a ribbon set their own
paper and quieter words in `AmbientFlow.astro`.

| token             | light                             | dark                              | job                             |
| ----------------- | --------------------------------- | --------------------------------- | ------------------------------- |
| `--paper-surface` | `#ffffff`, ribbon cards `#f7faff` | `#0f1630`                         | the card                        |
| `--paper-ink`     | `#0a1c33`                         | `#f1f5ff`                         | names and headings              |
| `--paper-muted`   | `#263a53`                         | `#c6d2ea`, ribbon cards `#e2eaf9` | descriptions and dates          |
| `--paper-accent`  | `#0c3bbd`                         | `#9cc9f8`                         | links, arrows, a hovered button |
| `--card-tile`     | `#ffffff`                         | `#1a2549`                         | the tile behind a project logo  |
| `--badge-ink`     | `--tide-4`                        | `#1f4298`                         | a company name on its badge     |

A light card's shadow is `rgb(6 28 84)` at low strength. A dark card's is black.

## words and controls on the page

Set in `packages/brand/src/tokens.css`. Posts and projects repeat some of these in
`global.css`.

| token                | light                         | dark      | job                      |
| -------------------- | ----------------------------- | --------- | ------------------------ |
| `--color-text`       | `#ffffff`                     | `#f1f5ff` | words                    |
| `--color-text-muted` | white at 94%, posts `#f1f6ff` | `#c6d2ea` | quieter words            |
| `--color-action`     | `#ffffff`                     | `#9cc9f8` | links, buttons           |
| `--color-action-ink` | `--tide-1`, posts `--tide-4`  | `#07111a` | words on a filled button |

## the brand mark

`#61abea` is the mark's blue: the favicon, the app icon and the ground of the social
share image. It is not a page or button color, because white on it is only 2.5:1.
The share image adds three faint waves: `#b0d8f5`, `#3d80d4` and `#2259bf`.

## water between screens

The full-screen wave that carries one screen to the next. Set in
`packages/brand/src/tide.ts`.

| move                | colors                                            |
| ------------------- | ------------------------------------------------- |
| page to page, light | `#5f8fe8` `#88a7f1` `#98bdf8` `#aed1fb` `#cfe5fd` |
| page to page, dark  | `#2f59bd` `#254aa6` `#1c3b8c` `#152f73` `#112662` |
| light to dark       | `#2459bd` `#1f4fae` `#1b449b` `#183b88` `#153278` |
| dark to light       | `#1f4298` `#2450ae` `#285dc0` `#2b65ca` `#4a86e2` |

Between the site and admin, the water ends on admin's empty background: `#f1f4fa`
in light and `#0d1015` in dark, or `#f4f5f7` and `#090b0e` on phones.

## choosing a blue

- Use the token, never its hex. A new blue needs a job none of these does.
- Page and ribbon never share a blue. In dark, every ribbon blue is lighter than
  `--tide-1`, or a card looks like a hole in the page.
- Words stay at 4.5:1 or more on the blue under them. The tightest today are the
  quieter words on `--flow-1` in dark (4.6:1), the same words on `--flow-5` in light
  (5:1) and white on `--tide-1` (5:1).
- `--paper-accent` drops under 4.5:1 on the strongest ribbon blues (3.8:1 in light,
  3.2:1 in dark). Use it there for arrows and icons, not for small words.
- Change a value and its row here together.

## not in this list

Company logos, project covers and the comparison colors in the preview-only `tweaks`
panel keep their own blues. Admin's accent, `#245dbe` in light and `#90baff` in dark,
belongs to its theme (`apps/admin/src/themes`).
