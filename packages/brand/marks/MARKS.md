# Brand marks

Every brand, app and device mark the admin shows, vendored here so nothing is
hotlinked. `scripts/brand/build-marks.mjs` turns this folder into one cached
sprite (`sprite.svg`), the lazy file URLs in `src/marks.generated.ts` and the
file ledger at the end of this page. `pnpm brand:marks` rebuilds them and
`pnpm test:brand` fails when a file, a source row or a hash drifts.

The marks identify the services in Ani's own admin. They remain the property of
their owners and do not imply endorsement. No private history, message content
or account information is included in any of them.

## Rules

- Brand artwork keeps its official colours in both themes. It is never
  recoloured, redrawn or used to show state.
- Every mark fills its tile. `svg/` holds flat single-colour glyphs only;
  each sits on its brand's own plate, drawn edge to edge like an app icon,
  in the pairing the brand uses for its own icon (`plate` and `color` in
  `src/marks.ts`: white on GitHub's `#181717`, X's, Vercel's and Resend's
  black, Buttondown's blue, Linear's indigo and npm's red; Cloudflare's
  orange and YouTube's red on white). Plates keep their colours in both
  themes.
- Device renders are the icon itself, with no plate, tile, corner or clip
  behind them. ap-plus, a matte black phone, takes a light drop-shadow rim on
  the dark canvas so its outline reads.
- Nothing is drawn over a mark: no rim, border or shadow (Ani, 2026-12-26). A
  white plate disappears into a white surface, so its glyph is drawn larger.
- `projects/` holds Ani's own project marks redrawn for a 20 px row. Marks
  with their own outline (Chrome's disc, Structured's brackets, the bobcat)
  sit free, with no plate and no clipped corner.
- `img/` holds artwork that brings its own colours: a 40, a 56 and a 112 px
  WebP (2x of the 20 px and 28 px tiles, 4x of the 28 px one) with a 112 px PNG fallback, or one standalone
  vector when the official file needs gradients or clip paths.
- simple-icons ids hidden at the owner's request (openai, slack, linkedin,
  sandisk, windows, microsoft) never come from simple-icons. The build fails
  if one does.

## Processing

- macOS app icons were read from each installed app's `.icns` with
  `iconutil -c iconset` (the largest representation, 256 or 1024 px), then
  cropped to the opaque icon plate so the tile clips the plate edge to edge.
  The transparent margin and drop shadow are removed; the artwork is not
  altered.
- App Store artwork is the publisher-supplied `artworkUrl512` returned by
  `https://itunes.apple.com/lookup?id=<id>`, fetched as PNG.
- Apple Health is Apple's own App Store listing artwork, so the Apple Design
  Resources disk image and its licence are not involved. Its plate is drawn
  on white, so the tile's corner clips the white margin.
- ChatGPT Atlas's `.icns` tops out at 256 px (`icon_128x128@2x`), which
  still covers the 112 px rendition.
- Chrome's vendored icon is its white app plate, so it fills the tile like
  every other app plate.
- Rasters were resized with ImageMagick (Lanczos), written as WebP with
  `cwebp -q 90 -alpha_q 100 -m 6 -sharp_yuv`, and the PNG fallback was
  quantized with `pngquant --quality 80-98` (kept lossless when that would cost
  quality).
- Glyphs were optimized with svgo 4.0.1 (`preset-default`, titles, roles,
  dimensions, fills and styles removed) so the tile supplies their colour.
- The device renders (ap-mini, ap-pro, ap-phone, ap-plus) were generated with
  ChatGPT on 2026-09-21 from the Mac mini source icon
  (`apps/www/public/brand/sources/mac-mini.png`), as transparent 512 px PNGs
  sharing one bounding box. On 2026-09-22 each was cropped to its own alpha
  bounding box (alpha above 8 of 255, with Pillow), centred on a transparent
  square as wide as its longer side, then resized with ImageMagick (Lanczos)
  and encoded as above. The device's longer side fills the tile, so the Mac
  mini fills its box like an app plate, the MacBook spans its width and the
  phones its height; the source hashes below are the uncropped renders.

- On 2026-12-26 the 40 and 56 px files were made from the 112 px WebP with
  ImageMagick (Lanczos, `-unsharp 0x0.5+0.4+0`) and written as lossless WebP,
  so a 20 px row at 2x is drawn pixel for pixel.

## Project marks

| file                                | source                                                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `projects/quantercise.svg`          | `anipotts/quantercise` `public/favicon.svg`, its corners squared for the tile                                                            |
| `projects/chainedchat.svg`          | redrawn as a vector from `apps/www/public/images/brand/chainedchat-logo.png` (Lucide `link-2`, turned 45 degrees), enlarged in its plate |
| `projects/claudemon.svg`            | `anipotts/claudemon` `public/favicon.svg`, cropped to its plate                                                                          |
| `projects/saeshify.svg`             | traced from `anipotts/saeshify` `public/icon-512x512.png` (the green disc and black s)                                                   |
| `projects/range-media-partners.png` | `apps/www/public/images/brand/range-media-partners-favicon.png`, padded so its plate's corners clear the letter                          |
| `projects/paragon.png`              | `anipotts/pgi` `public/logos/pgiLogoTransparentDark.png` (1024 px), in white on the site's navy `#00172b`                                |
| `projects/nyu-purity-test.png`      | `apps/www/public/images/brand/nyu-purity-test-favicon.png`, trimmed to its outline                                                       |

## Not vendored yet

- Calendar sources stay on the Phosphor calendar glyph until it is settled
  whether the calendar source is Google or Apple.

## Sources

| mark           | source                                                                                                                                                         | retrieved  | source sha256                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| 1password      | `/Applications/1Password.app/Contents/Resources/icon.icns` (com.1password.1password 8.12.36)                                                                   | 2026-09-21 | `67e7aee5c6e0234358b39734b951c54ffb987a1837f04fffffab25c04a181429` |
| ap-mini        | ChatGPT-generated device render from the Mac mini source icon (Ani, 2026-09-21)                                                                                | 2026-09-21 | `43aa258174f81bbcf09543baba564697ea32bd78d1af0cc5775f2f75fd0bf045` |
| ap-phone       | ChatGPT-generated device render, iPhone 16 in blue (Ani, 2026-09-21)                                                                                           | 2026-09-21 | `6bfdc5ae41451304085f5129f7002e2b9976639440358c29d4fe1c1b2d78be88` |
| ap-plus        | ChatGPT-generated device render, iPhone 15 Plus in matte black (Ani, 2026-09-21)                                                                               | 2026-09-21 | `eaf979cac984a9e1f3c21120ea16af0548cbc2f3f97051b7a68493d3432e6438` |
| ap-pro         | ChatGPT-generated device render, MacBook (Ani, 2026-09-21)                                                                                                     | 2026-09-21 | `d7a90470e04017e477c148d0d33571953a372a434ae4ef74c309d42561716f86` |
| applehealth    | App Store lookup 1242545199 (Apple Health, Apple Inc.), `artworkUrl512`                                                                                        | 2026-09-22 | `8b2cf50fdd2cfa1acfc4145524338d17775bad5dd4a247faa7461ddfa7933778` |
| buttondown     | Buttondown press kit, `https://buttondown.com/next-assets/Buttondown_PressKit.zip`, `Buttondown-Logo.svg`                                                      | 2026-09-21 | `81e75a670065a2cbd3928ad056d172d3b1015f0aa59471c149207b2d542a83ea` |
| calendar       | `/System/Applications/Calendar.app/Contents/Resources/AppIcon.icns` (com.apple.iCal 16.0)                                                                      | 2026-09-21 | `279f89daa017127bde7751e920576b1269621664827cccb00b19d829d1f6b0e4` |
| chatgpt        | `/Applications/ChatGPT.app/Contents/Resources/AppIcon.icns` (com.openai.chat 1.2026.153)                                                                       | 2026-09-21 | `6899c38554e58b034e84c43695d3d1f5f2e8109803a67d784022ec4274b0ff1b` |
| chatgpt-atlas  | `/Applications/ChatGPT Atlas.app/Contents/Resources/AppIcon.icns` (com.openai.atlas 1.2025.344.9)                                                              | 2026-09-22 | `c72e9b2be76257b8342d3723df818d1ad47514da029d5cc8c0dbdf6258a4e695` |
| chrome         | `/Applications/Google Chrome.app/Contents/Resources/app.icns` (com.google.Chrome 153.0.8010.53)                                                                | 2026-09-21 | `770c76bce29805a54ffd4fa28929f7f03a86d42d8cf281cadcff694e17483b95` |
| claude         | Anthropic press kit `ClaudeIcon-Rounded.svg`, `https://www.anthropic.com/press-kit`, unmodified (previously `apps/admin/src/assets/provider-marks/claude.svg`) | 2026-09-21 | `059e22f525d67c6258c4f64514f0b0e717c914df8a706936d0299d5e6b8082d9` |
| cloudflare     | `simple-icons@16.32.0` `icons/cloudflare.svg`, colour `#F38020`, guidelines `https://www.cloudflare.com/trademark/`                                            | 2026-09-21 | `408096d99907fd99e0863cb5d73f77a72537c6a85fd8d5e2704178a83a891f08` |
| codex          | `/Applications/AI/ChatGPT.app/Contents/Resources/icon-codex-dark-color.png` (com.openai.codex 26.915.31945)                                                    | 2026-09-21 | `69fb4384e161be8a20dcb94a9ac34aea4fbfaeb67514110a71e7b0732eccb0fc` |
| contacts       | `/System/Applications/Contacts.app/Contents/Resources/Contacts.icns` (com.apple.AddressBook 14.0)                                                              | 2026-09-21 | `daeaf494a411800ac5b5896cd77da7d60ce16d7af88df12ea447b11fa7f57f39` |
| github         | `simple-icons@16.32.0` `icons/github.svg`, colour `#181717`, guidelines `https://github.com/logos`                                                             | 2026-09-21 | `3bf8cceead820aec50d4ee825a3fd02c5a1cd6665cc9cf4cbf3d9c8861a204bb` |
| gmail          | App Store lookup 422689480 (Gmail, Google LLC), `artworkUrl512`                                                                                                | 2026-09-21 | `a1f181f16b9b081a136584a50a40b05a49d1032119fa251d99a36a38d0125e00` |
| googlecalendar | App Store lookup 909319292 (Google Calendar, Google LLC), `artworkUrl512`                                                                                      | 2026-09-21 | `1eaa40f511f0575f992ed8da589cbcc3e6e732db09a19ebee938b31d2a8acf25` |
| googledrive    | `/Applications/Google Drive.app/Contents/Resources/drive_fs.icns` (com.google.drivefs 131.0)                                                                   | 2026-09-21 | `93d314f3161a44f90a7d75a2025a9ff07f7f63a0e444fe3a02b4a7755a7a3d19` |
| granola        | `/Applications/Granola.app/Contents/Resources/icon.icns` (com.granola.app 7.576.0)                                                                             | 2026-09-21 | `f2306e63509d1fa1dd776cf60111f6c14a26a87ef19f3db29ec8e7b4e96b844c` |
| instagram      | App Store lookup 389801252 (Instagram, Instagram, Inc.), `artworkUrl512`                                                                                       | 2026-09-21 | `dc0149edc49fce2d599dd7d02c0c957bf7bfd2c4bf9e117206abf606310fd002` |
| lexar          | App Store lookup 6670745871 (Lexar, Lexar International), `artworkUrl512`                                                                                      | 2026-09-21 | `7ac2201a2158b0b87d73e2d6e045868187011819e85dc84853d3ff02c1f6bc1a` |
| linear         | `simple-icons@16.32.0` `icons/linear.svg`, colour `#5E6AD2`                                                                                                    | 2026-09-21 | `90b91b61090f4f9c94f9cb24769642278f03e8eedcfe5680738cf3a186bfc00f` |
| linkedin       | App Store lookup 288429040 (LinkedIn, LinkedIn Corporation), `artworkUrl512`                                                                                   | 2026-09-21 | `d313c49c3507cb31806221f5661cfa78fea21f58f590c9ecf5873aebdce97eae` |
| mercury        | App Store lookup 1491984028 (Mercury, Mercury Technologies, Inc.), `artworkUrl512`                                                                             | 2026-09-21 | `c79f982fa705110b267950acd87a7d7c79d6113fb6a6784b375eb8fc2114c362` |
| messages       | `/System/Applications/Messages.app/Contents/Resources/AppIcon.icns` (com.apple.MobileSMS 26.0)                                                                 | 2026-09-21 | `016775c2d0c7950ba6f7950434502b32e112af2ef6e7b4c583d69afa6f2fb4f0` |
| notes          | `/System/Applications/Notes.app/Contents/Resources/AppIcon.icns` (com.apple.Notes 4.13)                                                                        | 2026-09-21 | `3936b1834b262e7b8ae651a58dd536cd9b14af4a5da40145a899407445d04190` |
| npm            | `simple-icons@16.32.0` `icons/npm.svg`, colour `#CB3837`, guidelines `https://docs.npmjs.com/policies/logos-and-usage`                                         | 2026-09-21 | `00b410dc2c839cfa62910a065eaf28a48cbdb4babe503cf34d475cc94ba03be1` |
| obsidian       | `/Applications/Obsidian.app/Contents/Resources/icon.icns` (md.obsidian 1.8.7)                                                                                  | 2026-09-21 | `313153fc79bbf31b3c7e4639cf71552441f2e7de449e2965267eebaf58f326b5` |
| resend         | `simple-icons@16.32.0` `icons/resend.svg`, colour `#000000`, guidelines `https://resend.com/brand`                                                             | 2026-09-21 | `1a95a84811b2f856852afdbcb475419d9f8d18d6cc9dd7353d89a246162662eb` |
| safari         | `/Applications/Safari.app/Contents/Resources/AppIcon.icns` (com.apple.Safari 26.5)                                                                             | 2026-09-21 | `3dd019e290d9402434ebecac8a1944168e27f3a9b0b53ad05150da2ea5066846` |
| spotify        | `/Applications/Spotify.app/Contents/Resources/AppIcon.icns` (com.spotify.client 1.2.99.317)                                                                    | 2026-09-21 | `2ffd073e04a43233725fcf548c048df63d558510ec499db784717aaab5e1dfc2` |
| stripe         | App Store lookup 978516833 (Stripe Dashboard, Stripe, LLC), `artworkUrl512`                                                                                    | 2026-09-21 | `0ae1f0ae9fbe8e28f14a3abed5fd7a5a9c1a63b564f5890c30a31848c60f3947` |
| tailscale      | `/Applications/Tailscale.app/Contents/Resources/AppIcon.icns` (io.tailscale.ipn.macsys 1.96.2)                                                                 | 2026-09-21 | `443cf1bd77be64877b754db2a5fff7dad5ef698542ade59184a554e666ddf1a5` |
| vercel         | `simple-icons@16.32.0` `icons/vercel.svg`, colour `#000000`, guidelines `https://vercel.com/geist/brands`                                                      | 2026-09-21 | `57f1e4135486c566e9878fddd259f7f6bf8ec43f31e7e6e38a36d9e814a1c0e0` |
| voicememos     | `/System/Applications/VoiceMemos.app/Contents/Resources/VoiceMemosApp.icns` (com.apple.VoiceMemos 3.2)                                                         | 2026-09-21 | `2488403d403e06fc7e7d27537df3db41b43077c57b6ff1094e35f00266e80f2b` |
| whatsapp       | `/Applications/WhatsApp.app/Contents/Resources/AppIcon.icns` (net.whatsapp.WhatsApp 26.34.74)                                                                  | 2026-09-21 | `6be065440cf354497973693324f822802e54017b5401fe533742ba63cf6c525b` |
| x              | `simple-icons@16.32.0` `icons/x.svg`, colour `#000000`, guidelines `https://about.x.com/en/who-we-are/brand-toolkit`                                           | 2026-09-21 | `693e68863eceb8dc9f72e2acd386ab9c20a10858dab2c076212f7084cb7a32fe` |
| youtube        | `simple-icons@16.32.0` `icons/youtube.svg`, colour `#FF0000`, guidelines `https://www.youtube.com/howyoutubeworks/resources/brand-resources/`                  | 2026-09-21 | `5038808acbbc4e6edda16cbeb1cc6dec80e4e4ee4e227e039c41229fa222aa8c` |

The simple-icons tarball is
`https://registry.npmjs.org/simple-icons/-/simple-icons-16.32.0.tgz`
(`sha512-BwqATHxAulx7X6kNdTkecy7PBjLkgtAHcgrwYLd9iA+cD2At9DzhJwdwaSELk2+aZe01IfiM/Wxtyp68Dvup2A==`),
checked against the registry's published integrity. Source SHA-256 values are
for the file named in the source column (the `.icns`, the App Store PNG, the
press-kit SVG or the simple-icons SVG) before processing.

## Files

<!-- files:start -->

| file                          | bytes | sha256                                                             |
| ----------------------------- | ----- | ------------------------------------------------------------------ |
| `svg/buttondown.svg`          | 1213  | `d6df088e6f0be9463c7cd2511c3b645b21dafe549c6c52ec11c5e171a689c96d` |
| `svg/cloudflare.svg`          | 807   | `4beaf58d7244deb33e887625d7575cba7a68c5a9dba8e8996a2ae5fa53b3b4f6` |
| `svg/github.svg`              | 755   | `ee16cb441b9b7d95febc0c7ec45fb8885ca75f23ea942d036dda87adceaa0519` |
| `svg/linear.svg`              | 356   | `98312e7462500e6d067d32c2ee09d59c2904b122dd7091dbf07d39f75ce06fec` |
| `svg/npm.svg`                 | 253   | `7a2cfea9ccda1f5371bd15df80ae337af0e26ad037823e35fd3cb04b5ca71cb0` |
| `svg/resend.svg`              | 277   | `7fdaf028ed41d5ffece28b6488f65a36cd33e6fbb74f54caa2ecd76807c84e02` |
| `svg/vercel.svg`              | 65    | `83366e6182644327df4b2a51178fc7cea892fb312ca13b5bc5e7d196b214a40c` |
| `svg/x.svg`                   | 237   | `330a6edbdbc6ab0fd10e4449a144e4d6fc25873ed973b910b83ac583fda4cdbf` |
| `svg/youtube.svg`             | 369   | `f84ac559337643c57dee859e3348dbe20288d8f3ab344d1fabda2661250d1521` |
| `img/1password-112.png`       | 7247  | `440ceeb4c182a5d22c1b70184724586c0f2221c66e5f21be4af4bd4d7ef15997` |
| `img/1password-112.webp`      | 4692  | `fb07bb3bc50d083449cf674bbed9d7b905531d623b5720f547b4b6f5f7407d39` |
| `img/1password-40.webp`       | 3278  | `b7dbb7e0513ea1a8d3ddfd0d89b44a6a7772449383e7d8ebe8654c0538e804c5` |
| `img/1password-56.webp`       | 5552  | `b645c023452d91cc5d077b9e03c714ba6be7b10ce8b873edd9bdd65bc46b68a3` |
| `img/ap-mini-112.png`         | 6885  | `e29d0adf2568d147e78a079b6344863e5feeebc1b3eb4496944b79d6a223b107` |
| `img/ap-mini-112.webp`        | 3328  | `634e374c2cf3d704298b596bd59a4a6cc468a32a4a17f3bb9370cd968573b1bc` |
| `img/ap-mini-40.webp`         | 2104  | `bd5ef91bd57fa5b3307889a4d8e183aac0b648264cd4de70811f05387628200d` |
| `img/ap-mini-56.webp`         | 3012  | `820c4beebbf82ff28312fb2b88097f656a5d036a0958eb90283eca7afb9de7c6` |
| `img/ap-phone-112.png`        | 5660  | `115e7c2888f63dc63773aa9a6a3135ddb7dfd40f5abb79ecaa08268f11b6dca3` |
| `img/ap-phone-112.webp`       | 2798  | `8f56ea7637b2074861af46ef6aefa0db4e35d4b26b2dacc456af7b6348f4d25e` |
| `img/ap-phone-40.webp`        | 2092  | `c15f970bc2aa69dc42d50e2c5611919f49c56fbbd0bbdee4d8283121ae771ed8` |
| `img/ap-phone-56.webp`        | 3086  | `7c261ef43caef816eb3c4517f44553fb0ccf21925efc55d09bc2f1174d4b791a` |
| `img/ap-plus-112.png`         | 4247  | `3154766333b287839e0acae79200450161e18eeef5a9fb432b2acbf801baeba4` |
| `img/ap-plus-112.webp`        | 1902  | `4053bb69a29d968dd61c27f865a894be0574019c802e057cabdcf5422e7b3b89` |
| `img/ap-plus-40.webp`         | 1784  | `6015c8698747f1c73d0b0f33e955d0846f59c0ffeacab18600b871eefdbfa748` |
| `img/ap-plus-56.webp`         | 2528  | `c8c6238b8c3b2fc5c4bf5feccb02caec1635b0fecdbad2e9960703db71ac665d` |
| `img/ap-pro-112.png`          | 5601  | `44bd9f6cd2c9b96c6f49ce3504246c42e61763746ea3d193d3552f85f05682c7` |
| `img/ap-pro-112.webp`         | 2288  | `18f6ca9a674f0bbb511a04dd19b52530517eedda4621d69fb32b1d2ec2e50278` |
| `img/ap-pro-40.webp`          | 1998  | `310bda581f6aace57021722c5b8e4e3746217dd4efe09ff73b61134df3b95e3a` |
| `img/ap-pro-56.webp`          | 2646  | `015999f7d3f13574111c1e637e3cfdbef5edd3356e0b56d8082e3918184fa2ab` |
| `img/applehealth-112.png`     | 3095  | `9c8296094631d66df5962577363d6a09b3a90c6f5debdd55c2fcc8410bde7f57` |
| `img/applehealth-112.webp`    | 1090  | `78c9950b63ebbee78380ac8785b544cf060e4fd616b9f9515eaa63a8fe2d7b56` |
| `img/applehealth-40.webp`     | 1190  | `0555ce5b895fb2aaa73b6bc8895a28c8593f04d31077607d4579231ed9d49918` |
| `img/applehealth-56.webp`     | 1782  | `696154cc8fee6fc1027c1bf08a91bca2e7b273a066faaff1e461ae51af0ade32` |
| `img/calendar-112.png`        | 3638  | `f4247602c43dd3777430cec58ef162b47dfdd0646b25cb6fc1c3461ed454dea4` |
| `img/calendar-112.webp`       | 3266  | `cc2df506923c389da2f2e8e1e5e26676d66b69d8a15ba86e0ffd06f737200425` |
| `img/calendar-40.webp`        | 1958  | `f58a55f53114c4eb2ac855df31c7a8894440cdbc8a4debb6d3fcb6c3eb0f7708` |
| `img/calendar-56.webp`        | 2892  | `36b5df27544367555da4cb462ce7df1d832f97ca3044aab32e1ca1d5b0391694` |
| `img/chatgpt-112.png`         | 6218  | `a23a532da42682e230419ee155ca33bfb07f46787af9119bfeb2ac3dc1f30fae` |
| `img/chatgpt-112.webp`        | 4030  | `d887e095827a75e60acf7255ce6376b140b75068ec93db5bc8355664549673e8` |
| `img/chatgpt-40.webp`         | 1540  | `52a8f85d39e20894b9e62b4e92bdf471c7d2e808a54d3822f0e134fde9fe18b0` |
| `img/chatgpt-56.webp`         | 2500  | `823c3ca41733c012e386610b281d4ea4e24ce29670a5860de064f0ef1056d61d` |
| `img/chatgpt-atlas-112.png`   | 5767  | `dfb5ba9dee2582500bd5e6f34433a238207167fc1ed1419c704eb8aaa3429a0f` |
| `img/chatgpt-atlas-112.webp`  | 3366  | `9e9f5bc4972cb1a245fd56e5fde74c4743fc0750fc6e8a183f0f6f662cda01b4` |
| `img/chatgpt-atlas-40.webp`   | 3166  | `ce6d70648a1d7cbdfa2009e451d6abc761e09f2a19fc892f9f8e67e7b9c0187f` |
| `img/chatgpt-atlas-56.webp`   | 5140  | `25bb28d40919f9ef257ea169eb4ef8a068a2f716b899f8aa3afb414e4f047d51` |
| `img/chrome-112.png`          | 6037  | `4f4c7626770e9f3b6d731549f88b5c951483037c8c60852e04da7e3c5ec91a32` |
| `img/chrome-112.webp`         | 4708  | `d7e44f32ec19ab7663bb0f9f1a3aad9810dec1807e93c99a46d24eae2af00b0e` |
| `img/chrome-40.webp`          | 3260  | `45938f02dd237e81027fb1219ee8245562de3363406096b2e88130ac61420a3e` |
| `img/chrome-56.webp`          | 5304  | `4e50a584710e39466a4b3e116ef87483110dcdbeb3df3e38a6d98faf9e718970` |
| `img/claude.svg`              | 3064  | `059e22f525d67c6258c4f64514f0b0e717c914df8a706936d0299d5e6b8082d9` |
| `img/codex-112.png`           | 5560  | `b6c37e956f833a2a270c9546e78ebc32c90183a046f5ee52d15feda1a072bae4` |
| `img/codex-112.webp`          | 2862  | `3287a4258c5ddead39a5f45b1613b326ed97219fad3f420cefe02353f2018290` |
| `img/codex-40.webp`           | 2786  | `5dd024ef75ca320a3ae404f8350f784b9f9ae031f4fcd9f1bafa813085fbdbfa` |
| `img/codex-56.webp`           | 4454  | `ffc9ad58c6fbd0b57d217fc6044f3c9d99e0064f8907d8f5f76025ae4eac6e75` |
| `img/contacts-112.png`        | 5678  | `7059cb7d893113e9b2a345c0902cd7e5c6a692a3087961993cb7a0a90c4dfbd2` |
| `img/contacts-112.webp`       | 2852  | `9a7be306a73af4d1f8567924fd80c86209a057bf396b44e31dfcf98b0af0807b` |
| `img/contacts-40.webp`        | 2454  | `26ce1e6d2760f4f23061741e67a1fdb5470d571874f1306d9133b92ed57fd2fd` |
| `img/contacts-56.webp`        | 3736  | `3cb5312c0cc46304c39ed928575a7acfc36f2e840b36a287338e0ec7f439af25` |
| `img/gmail-112.png`           | 3447  | `1203e06594c2cf6a5e93bc0c00b6dc31900e3814754d4652940c2ebdc225296c` |
| `img/gmail-112.webp`          | 1616  | `cd36474bc062424284c2c83caf7434b3cabe04e4b54a2964046d1003529d7a6f` |
| `img/gmail-40.webp`           | 1646  | `512f300cceba095a25311511831625a7d02eb05c257aeb3a55eeb18e1675515e` |
| `img/gmail-56.webp`           | 2534  | `f9515e335a9b95a306c3902e409665e06270edc7a82e921f7bc7191e32baf6f0` |
| `img/googlecalendar-112.png`  | 3082  | `b3dd0ec8b21bf5acdb295c3f519e3f4b22eb32809ed016a22f27bb37e03b237b` |
| `img/googlecalendar-112.webp` | 1760  | `ca939ef792e4e1f73a23c27b3ce22f939b55ce7412884148b3fbed0f24b2d26f` |
| `img/googlecalendar-40.webp`  | 1690  | `0db24649975943d74174acb2c5446e12deb5945b8caaa9badf58eac2e46964e4` |
| `img/googlecalendar-56.webp`  | 2658  | `28c6b3d554df9072ef8fc742b64a43192baa09eb00e335705a1c14e7426d599c` |
| `img/googledrive-112.png`     | 4147  | `59d4f3969dc8cbb5b9193906d5494704c7414991890a7476fce6071e598bc52d` |
| `img/googledrive-112.webp`    | 2874  | `ffbb50b953dc6719c205c386e9ff7056e494d6cc0efd1382fc6e9b7b2fb52613` |
| `img/googledrive-40.webp`     | 2054  | `37742b813e9c9bc0b811cc2062f2eae6c6a5bc8c0640721e4645d7a7725638ec` |
| `img/googledrive-56.webp`     | 3216  | `954cc7bd6c82c734b33307d53346387918483566315500f2589507939d0cb955` |
| `img/granola-112.png`         | 5528  | `de1ef1f0a8153ef255a52d7316224d28fd786a7620d03c263bd5e78f254a1851` |
| `img/granola-112.webp`        | 3864  | `c45916e37adfbe22a06c769ca7cbde78088626356a23a869930000aec2f4f5d4` |
| `img/granola-40.webp`         | 3006  | `d71fec1f49512febbc71be7f6a48a85e98085e46bcf7bd32a1dd1176853ba485` |
| `img/granola-56.webp`         | 5002  | `14d2b607796f2b6795d27bcd857c720eceb5259c5524a41a3eec3ceaf818058f` |
| `img/instagram-112.png`       | 6442  | `a4506d353e33e47a749087ef9020b5891c3ea54290b9cfd098aac2c84e3d27cb` |
| `img/instagram-112.webp`      | 3662  | `5d608f0986a961c5aad451d9253dba41310035e613a3d570f06e905a0043e4fe` |
| `img/instagram-40.webp`       | 3104  | `cdcba2e16e8ac3000c27e6604adedcca13295f38595a819426801fed2df1b8b5` |
| `img/instagram-56.webp`       | 5348  | `40feb748f109813243c586a776e8c7d67bc9075e1116d1926254bab22edde151` |
| `img/lexar-112.png`           | 1220  | `c9aa9b30fb407e6777f1fc3d88af1e57ab9208b3bfd0aa76adceec38afa206a8` |
| `img/lexar-112.webp`          | 1232  | `c468e2902358b36a87246a1d53191893015d89098ab9a999933cc76a8cebe4bf` |
| `img/lexar-40.webp`           | 526   | `a05d76757d911512fffa94289d6380b1b147c4267a9fa67b810ca5d5aaf6b79c` |
| `img/lexar-56.webp`           | 770   | `c2876e511c19b5f9aff995a5bf5f3d908ca2b639033e9262dee10a3458a7904f` |
| `img/linkedin-112.png`        | 831   | `135aa070851d2288ca8ac87436795d8f3bf5cd48caf998d4449368b94cf4c82f` |
| `img/linkedin-112.webp`       | 1228  | `537306bb15097fd3d38f337c224d5858e3b7a9af825d87f63ce4762a9f4a2de0` |
| `img/linkedin-40.webp`        | 1226  | `14bc5a692d8e25c62a8ac615c1911c0fe0d76f13fb6d202adf93da1237ae6068` |
| `img/linkedin-56.webp`        | 1788  | `e7e9cdb1bfaf80aa851b8f1c9fb3f641e0a991b8affe5d6db20c7185374e6906` |
| `img/mercury-112.png`         | 6642  | `c9edc7fdb82cb35a3e7acb726e21a830f2203a2d0574b7de2fd1e1021073414f` |
| `img/mercury-112.webp`        | 3818  | `fa689bc76ea066e4c30e4f56d23555c731245f2ca404f77ac0ae2a9a13eb73eb` |
| `img/mercury-40.webp`         | 2536  | `8fe362878e54e0dcaf5f77b5d8bdae5da0e0a3b5659548b74e3c65226ad0df12` |
| `img/mercury-56.webp`         | 4332  | `2f494fc914ed5551330bc4505e7eb42a805a0f1b1a3311b350b60b648b14822b` |
| `img/messages-112.png`        | 5544  | `25f6016c93a0fc8b3c17eec9a37be7adc4ccf496d55066439dbe26d7edf2d9a5` |
| `img/messages-112.webp`       | 2894  | `67cb3f03899aa66509ca7cc14be0b79722f6a84a9a7cd3bc59948f7191d89530` |
| `img/messages-40.webp`        | 2770  | `c028aa9131f444a828097ad14eafb69345b2af57b5d0bf78d33abc1077578312` |
| `img/messages-56.webp`        | 4346  | `883b7cf6785a3223fddf708340fa792c7c673f55afc29270c523b049b0b0706f` |
| `img/notes-112.png`           | 2255  | `42a7f9b288b189e8cc555af1bb21fdee70819e07b68586a028cfd8d2a3d3a23d` |
| `img/notes-112.webp`          | 2262  | `76643739898d89816d860f38201e56206f85a081a87b79b958ceb82d6bb6ff71` |
| `img/notes-40.webp`           | 1420  | `5b30d7c6e5f1e0997a760d97bb3525da22c8131bb78e81f3be8e8cc3c3f767a5` |
| `img/notes-56.webp`           | 2204  | `183dc00ff90820ac796bd66b877ffe31e521000c91c2c769825b387517775652` |
| `img/obsidian-112.png`        | 4891  | `1b0b4958326190a0828c4e931861998d8de348bb29768be5222bd5c012e4a80e` |
| `img/obsidian-112.webp`       | 2566  | `57225508d4fd9a35b9fb1b52c898c23ee41ddaa87bcc6e94f78c37909abbebd7` |
| `img/obsidian-40.webp`        | 2366  | `3b98c65f47988100733724d755a969eeb6c63306f2c106d28fd935232dbb6381` |
| `img/obsidian-56.webp`        | 3670  | `0d6aa2fa34a942fd54c2cf0fc6607e074924021c4876b847d46af166352ec86f` |
| `img/safari-112.png`          | 6254  | `1d788bb9403a91a4f48f099a7ead1868e72e41be380118609f137b08d686e49e` |
| `img/safari-112.webp`         | 4932  | `9daf9590ae1aca53bd7471933f87d16d43782768f6dbed1cc27c72ab22395ae5` |
| `img/safari-40.webp`          | 3012  | `f55c0e2a9a48aaa2e9ee5c64c127564b1199794821bc106795b2a36592694d74` |
| `img/safari-56.webp`          | 5138  | `c5b0c5f3bf7f5ade637df1cb55456b3853f0856acf1c116be382445efffca31b` |
| `img/spotify-112.png`         | 2603  | `45ddcead8d153124554ad2cdbcd185453809d4c53a0d6069891d0591dd4b3706` |
| `img/spotify-112.webp`        | 3312  | `072fbd76add0066f97cc2617f3014ceb748918d14dc499cd419455e7b6e5f77f` |
| `img/spotify-40.webp`         | 2614  | `44adaa2b07572da074ad14c62730cafeae1aea7c142e73ab62eee8908088a52c` |
| `img/spotify-56.webp`         | 4264  | `575a96027d7193e9210ce9b71f0879c49c4a0b595e990cb71240f273be9fb573` |
| `img/stripe-112.png`          | 1476  | `090ec829ef2881ab6b4d78bec7c85ec8d326d2cbfb7b227a1d3532ca9c27fc2e` |
| `img/stripe-112.webp`         | 1116  | `105fd52462939465e947f3fd14d7b89f54c61788902fa1848e211e0b9e2df39b` |
| `img/stripe-40.webp`          | 1254  | `198c24b68b7c581fd040729d425188054ba615446a9370f166c0cfeada0d73fa` |
| `img/stripe-56.webp`          | 1868  | `7ed1e2087ee3552749f30f1aeb70424c0591af7eaba64a1cd3b0ee7e4d0f167b` |
| `img/tailscale-112.png`       | 2531  | `7c515dfbe9f50220c1d51fae6cb530576d62d44b39f323b415c1dda0d1d2d573` |
| `img/tailscale-112.webp`      | 2134  | `e98f27c63653d26cf1f014f1c108399471ebec8183a21f1383a9f37796c5eb49` |
| `img/tailscale-40.webp`       | 1212  | `04836a45dfd2eaf480bf9e5950c2dee8ccb9b5ead7c39296d7a522dd2321c82b` |
| `img/tailscale-56.webp`       | 1682  | `2d607b87134c903d75d7ce70495f1c2acc63927aa27f8dd78179f08251a948ea` |
| `img/voicememos-112.png`      | 5028  | `3369d788d7c705481e1eb0d460e4fcc5d5c7f3975868ed9790942fc59d5e3f6c` |
| `img/voicememos-112.webp`     | 2866  | `42d6cac17b818a586fd0b22e41ee33f6ca660ec56ed09c8a8d3ee1a26c0445cb` |
| `img/voicememos-40.webp`      | 2102  | `ee316775f1eb43c452abf749518f9a6c20bf237811149ccecb661237a35384ff` |
| `img/voicememos-56.webp`      | 3372  | `1d0dba2c0b2338859d6012a17e007af532b4a1efb09ce89f646bfeb8beabae37` |
| `img/whatsapp-112.png`        | 6298  | `1d1dfc46bd5794d6f2d66d85cb53b68ec1d1ca595cde620822b525b1da490089` |
| `img/whatsapp-112.webp`       | 3918  | `c1d78394eab21d7f9f27be7eb3c970254895ca43c49c8d8f5ceff491a5660885` |
| `img/whatsapp-40.webp`        | 3240  | `b56bed996d7be7749da217d9286ae0da5485987a92d0657bc378643af429f777` |
| `img/whatsapp-56.webp`        | 5350  | `ddf2cac15adf8ca99fe3aa78f46f4f8e294e785404c2d4839c1fc3c8a6a2cbd9` |
| `sprite.svg`                  | 4552  | `011380b05fa8b2d9fb4554e9a7ff5bd0b64c32f80727ac143517e412f3093e22` |

<!-- files:end -->
