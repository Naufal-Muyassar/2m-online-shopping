# 2M Design System

The house rules for the three 2M apps (admin-web, courier-pwa, customer-web). The source of truth for values is the shared preset `packages/config/tailwind-preset.js`; behaviour that all three apps share lives in `packages/ui` (`@2m/ui`). This file explains what they are for. Motion, materials and type follow the Apple design skill in `.claude/skills/apple-design/SKILL.md`. Where this file and the skill differ, this file records the deliberate choice for 2M.

Direction since 26 Dec 2026: **Permen 2M**, the look of the 2M POS (`2m_project/pos/apps/web`, skin "permen"), so a branch that runs both sees one brand. A pale periwinkle page, white rounded cards without borders, one candy blue for actions, pastel tiles for groups, and bars that float a little above the page. Before that (14 Nov): warm Swiss grid in sand and ink.

The one thing only the online shop does: **the shop sign.** The courier welcome is built like the 2M logo itself, a white band with four red squares over the logo's blue (`SignPanel`). One per screen; everything around it stays quiet.

## 1. What the product needs to feel like

- **Calm and confident.** Admins watch orders all day and couriers work on the move. Nothing should blink, bounce or ask for attention unless something needs a decision.
- **One strong element per screen.** On admin Tracking that is the live map; for the courier it is the blue status panel and its big action button; in the shop it is the event banner and the product grid. Everything around it stays quiet.
- **State is never hidden.** Every list shows a count, every courier shows Online or Offline, and every empty area explains itself. A screen is never blank.
- **Indonesian, plain, sentence case.** Buttons are a verb plus an object ("Catat penarikan", "Tugaskan manual"). Errors say what happened and what to do next. Labels are sentence case, never uppercase.

## 2. Tokens

All colours are HSL triplets on `:root`, used through Tailwind (`bg-primary`, `text-muted-foreground`, `bg-primary/10`). Never hard-code a hex value in a component. Map shapes and pins read the same variables through the classes in `packages/map/src/map.css`.

### Colour ("Permen 2M")

| Role | Token | Use |
|---|---|---|
| Page | `--background` (#EDF1FF) | Body background, and the fill of an area inside a card |
| Surface | `--surface`, `--card` (white) | Cards, lists, bars, menus |
| Ink | `--foreground` (#232846) | Body text. Never a fill |
| Muted | `--muted`, `--muted-foreground` | Icon buttons, disabled buttons, table header strip, secondary text |
| Hairline | `--border`, `--input` | Dividers inside a card; `--input` for control borders and dashed frames |
| Primary | `--primary` (#3863E1), `--primary-pressed`, `--primary-surface` | Actions and the current item: buttons, active navigation, selected chips, tabs. Text on a tint or a price uses `--primary-pressed` |
| Logo blue | `--rail` (#00349B), `--rail-foreground`, `--rail-muted` | The heaviest surface: `SignPanel`, `.panel-ink`, the assistant robot |
| Logo red | `--brand-red` (#E50000) | Only the sign's four squares and the 2M loader |
| Success on blue | `--success-on-ink` | Mint that reads on the logo blue: the courier `.status-dot`, the robot's light |
| Promo | `--promo` | A signal, never a general accent: the unread badge, the destination pin, the cart bar |
| Status | `success`, `warning`, `info` (lilac), `destructive`, each with a `-surface` tint | Status pills, alerts, notices |
| Tones | `--tone-1` to `--tone-5`, each with an `-ink` | Pastel groups in the POS's order: blue, coral, mint, lilac, butter |
| Scrim | `--scrim` | Behind dialogs and sheets, and under map pins |

**Tones** go through `data-tone="1"` to `"5"` on an element, which sets `--tone` and `--tone-ink` for `.ichip`, `.metric`, `.tone-fill` and `.empty-state-icon`. A tone groups things; it never carries a status. In the shop each category keeps one icon and one tone everywhere (`components/category.tsx`).

Text colours are a step darker than the POS's own, so every text and background pair in the preset is at least 4.5:1. Check a new pair before adding it.

Order status colours are the same in every app:

| Status | Pill |
|---|---|
| PENDING_PAYMENT | `pill-warning` |
| PAID, ACCEPTED | `pill-info` |
| PICKING | `pill-warning` (admin, courier), `pill-primary` (customer) |
| ON_DELIVERY | `pill-primary` |
| DELIVERED | `pill-success` |
| FAILED, CANCELLED | `pill-danger` |

PICKING differs between admin and customer; pick one before adding a new screen that shows it.

### Mode gelap

`.dark` on `<html>` swaps the tokens (`darkTokens` in the preset, from the POS's dark "permen"). A screen built from tokens needs nothing extra.

- **Choosing it.** `ThemePicker` (Terang, Gelap, Otomatis) sits in Akun (customer), Profil (courier) and, on phones, Bantuan (admin). `ThemeButton` in the header switches with one press (admin from `sm`, customer from `lg`). "Otomatis" follows the device and is the default. The choice is saved per browser under `2m.theme`.
- **No flash.** A small script that `appHead()` (`packages/config/vite-app.js`) puts in each `index.html` sets the class before the first paint. It repeats the rule in `packages/ui/src/theme.ts`; change both together.
- **The change** is the POS's wave (`themeWave.ts`, 2.2s): the new colours spread from the middle of the control that was pressed, with ripples along the edge, and each card lifts a little as the wave passes it. The page stays usable meanwhile, and a second press starts a new wave. A device that stutters gets a short fade for the rest of the session. Reduced motion, or a browser without view transitions, switches at once. It is the one long motion in the apps; do not reuse it elsewhere.
- **What is different in the dark.** Actions are light blue with dark text, so `--primary-pressed` is lighter, not darker. Always pair a fill with its own `-foreground`, never with `white`. `--layer` lifts menus and toasts a step above the card under them. `--photo` keeps the frame of a product photo light, because packs are shot on white; the photo goes on it with `mix-blend-multiply`. Map tiles are inverted and let the navy through (`map.css`). The logo, the sign and `.panel-ink` do not change. Neither do event banners and framed product photos: the admin picked their colours on the light palette, so they carry `.theme-light`, which puts the light tokens back inside them.
- **Contrast.** `packages/ui/src/theme.test.ts` checks every text pair in both themes at 4.5:1. Add a new pair there.

### Type

- **Face:** Plus Jakarta Sans Variable, self-hosted through `@fontsource-variable/plus-jakarta-sans` and imported in each app's `main.tsx`; the system stack is the fallback. The skill says to prefer the system font. We override it because Segoe UI on Windows desktops made the admin look generic, and Jakarta, designed in Indonesia, fits the product.
- **Scale.** Use the type classes, not ad-hoc sizes:

| Class | Size | Use |
|---|---|---|
| `.t-display` | 2–3.375rem fluid, 800, tracking -0.035em | One per screen at most: the shop hero, the branch picker, the sign panel |
| `.t-headline` | 1.5–2rem fluid, 800 | Page title (`h1`), a receiver's name |
| `.t-title` | 1.125rem, 800 | Section and card titles |
| `.t-figure` | 1.75–2.25rem fluid, 800, tabular | The one number that matters: a total, a balance |
| `.t-label` | 0.75rem, 600, muted | Metadata, field hints, timestamps |

- **Tracking depends on size.** Display and headline tighten and add word-spacing so the word gaps stay open; body stays at `0`; labels stay at `0`.
- **Numbers that change or line up** (counts, codes, money, times) use `tabular-nums`. Order codes and prices are `font-extrabold tracking-tight`.
- **Section titles.** `.section-head` is a title on the left and a count or action on the right. Space separates sections; there is no rule above them.

### Shape and depth

| Value | Use |
|---|---|
| Pill (`rounded-full`) | Buttons, chips, segmented tabs, navigation items, select triggers, search fields, steppers |
| `--radius` (1rem) | Form fields |
| `rounded-md` 0.875rem | Thumbnails in a row |
| `rounded-lg` 1.25rem | A tinted area inside a card |
| `.card`, `.list`, `rounded-xl` 1.5rem | Cards, lists, product cards, metric tiles |
| `rounded-2xl` 1.625rem | Floating bars, the sidebar, `SignPanel`, the map frame |
| Dialogs and sheets | 1.75rem |

Three depths, all tinted with the brand blue, never grey (`lift` in the preset; stronger and near black in the dark through `--shadow-k`): `card` for resting cards, `bar` for bars that float over content, `layer` for menus, panels and toasts. A selected pill adds `glow`. Cards have no border. No gradients.

### Easing

| Name | Curve | Use |
|---|---|---|
| `settle` | `cubic-bezier(0.32, 0.72, 0, 1)` | Tabs, thumbs, content swaps, arrow nudges, dialogs. Critically damped, no overshoot |
| `slow` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | Sheets, toasts, `animate-rise` |
| `nav` | `cubic-bezier(0.34, 1.45, 0.64, 1)` | Only the courier dock tab widening |
| `pop` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Only the icon chip of a `.metric` that is a link, on hover |

### Logo

The logo is the official 2.M Sembako sign, the same one the POS shows. It lives in one place, `packages/brand` (`@2m/brand`), redrawn as curves from the owner's PNG:

| Piece | Use |
|---|---|
| `Logo` (`app`: `sembako`, `kurir`, `admin`) | The whole sign, from about 56px up: sign-in cards, the branch picker |
| `LogoMark` | The small sign without the word, for 16–44px: headers, the sidebar, the branch pin on the map. The name always stands beside it as text |
| `BrandLockup` | `LogoMark`, the name and one quiet line |
| `SignPanel`, `Glyph2M` | A panel built like the sign: the band with four squares over the blue field. `Glyph2M` is the "2.M" alone, on event banners |
| `BrandLoader` | The four red squares lighting up in turn, shared with the POS. For the first load of an app |

App icons (`apps/*/public`, `docs/brand`) add the app's own icon: a cart, a motorbike, a headset. Do not type "2M" in a coloured box, recolour the sign, or stretch it.

## 3. Layout

Check every screen at 375, 768, 1100 and 1440. The page never scrolls sideways. A grid that stacks on phones needs `grid-cols-1`, and a grid child that holds a horizontal scroller needs `min-w-0`, or the track grows past the viewport.

### Admin (desktop first, works down to 375px)

- **Navigation:** a white sidebar card (`.sidebar`) from `md`, with the logo, three groups (Pesanan, Kurir, Toko), a primary pill that slides behind the current item, and the user with "Keluar" at the bottom. The menu button in the top bar collapses it to icons; it starts open from 1360px and the choice is saved per browser. Below `md`, the floating `.tab-bar`. "Segera" items are hidden on mobile.
- **Header:** a floating white bar (`.topbar`): menu button, search (Tracking only), branch select (super admin) or the branch name, "Bantuan". On phones it shows the logo and "Keluar", and the search drops to its own row.
- **Tracking and Pesan:** a 22–23rem list column, then a working area, both level with the bars around them.
  - Tracking has a `DatePicker` under the heading. Empty is the live board; a date lists every order created that day (any status) and lands on the first status tab that has orders. "Kembali ke live" clears it.
  - On Tracking the working area is the live map. An order card sits on the page colour; the selected one is the primary tint with a 2px primary ring, and a late card is the destructive tint (ring too when selected).
  - From `xl` (1280px) up, the order panel floats over the right side of the map as a `.material` sheet. It is 24rem wide and can be widened with a grip on its left edge (shown on panel hover or keyboard focus; drag, arrow keys, double-click to reset) up to a quarter of the window, never capped below 32rem. The width is saved per browser and the map's fit padding follows it.
  - Rings on order cards are inset, so the scrolling list never clips them.
  - Below `xl` the panel stacks under the map; below `lg` the list is capped in height so the map stays reachable.
- **Saldo, recording a withdrawal:** after "Catat" the dialog turns into a receipt step ("Penarikan tercatat": amount, remaining balance) and the slip PDF downloads straight away; "Unduh ulang slip" and "Selesai" close it. Each withdrawal in "Riwayat" has a "Slip PDF" button, and the courier PWA shows a "Slip penarikan" button on its withdrawal rows.
- **Refund:** headline and one line on the job, "Refund manual" (`btn-secondary`, dialog with order code, amount and a reason the customer sees), a `Segmented` "Perlu diproses (n)" / "Selesai", then a `.data-table` card (order + customer, reason, amount, destination account in full, status pill: `pill-warning` "Menunggu rekening", `pill-info` "Siap ditransfer", `pill-success` "Selesai"). "Bayar & unggah bukti" opens a dialog: amount as `.t-figure`, the account, the receipt upload (preview, "Ganti foto"), the transfer reference, then "Tandai selesai". The sidebar shows a `count-badge` with refunds that are ready to pay. On the customer order page a "Pengembalian dana" card lists each refund: amount, reason, status pill, the destination form while it is missing, then the masked account, reference and the receipt photo (tap to enlarge).
- **Kurir and Saldo:** a row of `Metric` tiles (Siap, Mengantar, Offline; Belum ditarik, Kurir punya saldo; `compact`, so phones show label and figure side by side), then a `.data-table` in a card. Each row starts with an avatar, statuses are pills with Indonesian labels. Under 768px every row becomes a labelled block (`data-label`, `data-primary`, `data-actions` on the cells). Kurir has "Tambah kurir" (dialog: name, phone, initial password, partner `Select`; the courier signs in with the phone) and a "Riwayat lepas" row action listing the orders the courier gave back with their reasons. Each release also lands as a courier message ("Melepas order … Alasan: …") in the Pesan › Kurir inbox.
- **Ulasan:** headline, a `Segmented` period (7, 30, 90 hari), four `Metric` tiles (average, positive, neutral, negative, counted from the stars), a stacked bar per day (per week for 90 days; success, input and destructive fills with a legend), then a `.data-table` of the latest negative reviews. On the customer order page a delivered order shows a card with five star radio buttons (`.icon-btn`), an optional comment and "Kirim ulasan"; after sending, the same card shows the review read-only.
- **Config › Promo:** the event banners as rows with a live thumbnail, status pill (Tampil, Menunggu giliran, Terjadwal, Berakhir, Disembunyikan), order arrows and "Ubah"; under them the product column. The banner editor is a page, not a dialog: controls left, the real banner for computer and phone right (sticky from `xl`), and the photo is dragged inside those previews.
- **Config:** a `Segmented` control (Produk, Promo, Lokasi, and Katalog and Cabang for super_admin) above the section. Produk, Katalog and Cabang are `.data-table`s with a row action that opens a `Dialog`. "Tambah produk" is a two-step dialog: a searchable `.list` of catalogue products, then the price and stock form with a "Kembali" step back. Produk opens with a `.stock-warning` when anything is out of stock or low (it ignores the filters and offers "Lihat habis" / "Lihat menipis"), then search, a category `Select`, and status `.chip`s with counts. The Katalog dialog (super_admin) ends with a "Halaman produk" section: photos (up to 8, resized in the browser to a JPEG of at most 1600px / 400 KB and uploaded straight to storage), the description (2000 characters) and label/value spec rows (up to 20, with suggested labels). Size variants: the Katalog dialog has a group `Select`, label, order and an "Ecer" checkbox, and "Kelola grup" opens a dialog to create, rename and delete (empty) groups; on the customer product page a group with two or more sizes on sale shows an "Ukuran" row of `btn btn-secondary btn-sm` with `aria-pressed` (selected is solid ink), and ecer items carry a `pill-info` "Ecer". Lokasi puts the `MapPicker` (the service circle follows the pin) beside a form card, stacking under `lg`.
- **Bantuan:** opened from the header button (`aria-pressed` while open), because the phone bar is full. It is the one tab with an address (`/bantuan`). Seven topics in two columns from `lg` (three from `2xl`), each a card with a button that opens the screen it describes, then `.steps`. The first sign-in on a browser shows a short welcome `Dialog` with "Tutup" and "Buka panduan".

### Courier PWA (phone first)

- One centred column (`--content-max-width` 34rem) on the page colour, with a floating white header (`.app-header`) and a floating white dock.
- Home leads with the blue status panel and its action, then the balance row, the four-tile `Layanan` grid (`.metric` links in four tones; a tile with nothing behind it is greyed) and the job list.
  - The status panel is compact so the list starts on the first screen of a phone: a `.status-dot` and a one-line `.t-title` ("Siap menerima order", "Sedang mengantar", "Anda offline"), one hint line with a count, then one full-width 3.5rem button ("Berhenti bekerja", "Mulai bekerja", or "Lihat pesanan aktif" while delivering).
  - The header shows only the avatar, greeting and name; the panel is the one place the work status appears.
- Actions use `Button` (full width, 3.5rem). Destructive actions sit last and use `variant="destructive"`.
- The Chat tab is a list: the branch admin first, then the customer chats that are still open. Back in a chat room returns to the page it was opened from (the list, an order, Home); a room opened directly falls back to its order, else to the Chat tab.
- The order detail shows the two-step progress rule, the delivery map (your position, the destination, the route line, and a `.material-chip` top-left with "km · ±mnt" plus "via jalan" or "perkiraan"), then the receiver card.
- Help (`/bantuan`): the question mark in the Beranda header and "Panduan kurir" in Profil. A first-use card under the status panel gives the three steps and can be closed for good.
- Route line on every map (`MapView` `routePath`): a solid `.map-route-road` line along the road when the API has a road route; the dashed `.map-route` straight line only when the distance is an estimate. The pins stay the line's ends.

### Customer web (phone first, wide from 768px)

- A floating white header (`.topbar`) with the logo mark and the branch switcher. From `md` the destinations are pills in the header, the current one solid (icons join from `lg`); below that, a floating `.tab-bar` whose current icon sits in a primary pill.
- Content sits in a 72rem shell and every page uses its full width, so the content edge lines up with the header on both sides. Pages that have two concerns split at `lg`: catalogue (category card + grid), cart, address list and checkout (main column + a 22rem sticky aside with the summary and the one primary button), mock pay (invoice + the same aside), order (tracking and timeline + a 25rem aside, 28rem from `xl`), address form (map + fields). List pages (branch picker, chat list, account) use the full shell width. `.page-narrow` (44rem) is only for a single message (payment return).
- Order detail: while ON_DELIVERY the tracking card leads the left column. The aside holds "Ringkasan belanja" (one row per item: name, then `qty unit × price` under it, line total on the right; no multi-column table in a side column) and "Pengiriman" (receiver, address, note, payment). "Chat <kurir>" sits on the right of the header from `sm`.
- Tracking fullscreen (`.map-fullscreen`, portalled to `<body>`): opened only from the "Layar penuh" chip on the map (one control per action; a second button under the map squeezed the status title on phones); kept in the URL as `?lacak=1`, so the back gesture, "Kembali" and Escape all close it and focus returns to the opener. The map fills the screen; "Kembali" and "Pusatkan peta" float top-left as `.material-chip` + `.map-chip-btn`; a `.material` panel (`.map-fullscreen-panel`) floats on the right from 768px and along the bottom on phones, with the status pill, a sentence on what the courier is doing ("Kurir menuju alamat Anda", "Kurir hampir sampai", "Lokasi kurir terputus"), ETA and distance, freshness (`.live-dot`), the courier with "Chat", and the destination. On phones the zoom buttons hide (pinch) and the attribution moves to the top right; `fitPadding` keeps both pins clear of the panel.
- The branch picker (`/`) shows the whole logo beside the branch cards. The catalogue opens with the shop home (`HomePromo`): the event banners, and from `lg` the product column beside them at the same height; below `lg` the products are one swipeable row under the banner. Both are set in admin Config › Promo; without a banner the 2M welcome stands in, and without products the banner runs the full width. Choices and sources: `docs/design/home-promo.md`.
- Catalogue cards (`.product-card`): a white card on the page. The cover photo, shown whole (or the category icon on its pastel when there is none), and the text are one link to the product page (`.product-card-link`); the cart button or stepper under it stays outside the link. The price is primary and the button under it is `.btn-soft`, because a grid of solid blue buttons shouts. On hover the whole card lifts 3px and the photo scales a little (`settle`); the name is never underlined. Pressing scales the card to 0.99. Category, search and page live in the URL (`?kategori=&q=&hal=`), and the grid's scroll position is restored on back, so returning from a product lands where the shopper was.
- Cart bar (`.cart-bar`, `CartBar.tsx`): on the catalogue, while the cart has something in it, a red pill with the item count and running total leads to the cart. On phones it shares the row above the tab bar with the assistant button; from 768px it is centred.
- Product page (`/b/:branchId/p/:productId`): "Kembali ke katalog" (history back when opened from the catalogue), then the gallery beside the info from `md` (gallery sticky). Info: in white cards: the category chip, name (`.t-headline`), price (`.t-figure`) with unit and weight, the live stock line (`.stock-live`: a status pill that always carries the count, "Stok 128 bungkus" / "Sisa 3 bungkus" / "Stok habis", the number rolling in with `.stock-tick` when it changes; then `.stock-live-meta` with a `.live-dot` and "Live", or a grey dot and "Diperbarui berkala" when the stream is down), the one primary button (or the `QtyStepper` and "Lihat keranjang"), then "Deskripsi" and "Spesifikasi" (`.spec-list`: the admin's rows, then Satuan, Berat, Kategori; the SKU is internal and not shown to customers). The list row stands in from the query cache while the detail loads, with a skeleton for the description.
- Below `md` the catalogue's category chips move into a bottom sheet behind a filter button beside the search field; the button turns primary while a category is active. From `md` they show inline as `.cat-item` (a scroll row, then a white side card with the search field at `lg`).
- The tracking card shows the map while the order is ON_DELIVERY.
- Help (`/bantuan`, no sign-in needed): "Bantuan" in the header from `md`, a question-mark `icon-btn` in the phone header (the tab bar is full at five), and "Panduan belanja" in Akun. Four topics of `.steps`, two columns from `lg`. First-time visitors see a welcome card above "Pilih cabang"; closing it or opening the guide hides it for good (localStorage). The last card offers "Tanya asisten" (primary) and "Buka di Telegram" (secondary, new tab).
- Login and register: one card in the middle of the page (27rem), at every width: the whole logo, a centred title and one line, then the form. No sign panel beside it; a half-screen of logo blue read as a poster. Admin sign-in is built the same way.
- Assistant (`/asisten`, `features/assistant`): opened from `.assistant-fab` (the robot, `IconBot`) on every page except cart, address, checkout and payment, where the page's own primary button sits low. Full-height like a chat room: back `icon-btn`, the robot `.bot-avatar`, "Asisten 2M" with an `AI` pill and the quota left today, an `icon-btn` to the Telegram bot (`IconTelegram`, a plane in a circle so it is not read as "send"; URL in `lib/links.ts`), history from the API (oldest at the top, "Muat pertanyaan sebelumnya" for older pages), then this visit's questions. The robot is how a customer tells an AI reply from a person, so it never stands for the admin chat. Questions stay `.bubble-mine`; answers are `.ai-msg`: the avatar, then the text open on the page in `.ai-prose` (paragraphs, lists and **bold** from `rich.ts`, never raw HTML), then source chips, the time and a copy `icon-btn-sm`. A fresh answer appears as if written (about 90 characters a second, at most 1.6s, a caret at the end, the list follows it while the reader is at the bottom); screen readers get the whole text once, and reduced motion shows it at once. While waiting, `Thinking`: the robot looks side to side with a pulsing antenna light, and a line moves from "Membaca FAQ toko…" to "Menyusun jawaban…". `fallback_used` adds a `pill-info` "Ringkasan langsung dari FAQ". Each failure is its own message, indented under the avatar (`.ai-msg-aside`): service down or slow (`.alert-box`, "Chat admin toko" + "Coba lagi"), quota used up (`.alert-box`, "Chat admin toko" only), no answer (empty `sources`: `.notice` + "Chat admin toko"), too long (checked before sending, a line above the field and a counter). Only the newest failure's "Chat admin toko" is primary. The question field is a `.composer` frame with the send button inside, and a line under it says the AI can be wrong.

## 4. Components

**No text-only actions.** Every action is a visible button: `.btn` with a fill or a border (`btn-secondary btn-sm` for small row actions like "Ubah", `btn-danger-quiet btn-sm` for "Hapus"), or an `.icon-btn`. Never underlined text, never a borderless text button. The `.link` and `.btn-ghost` classes were removed from the preset for this reason; do not bring them back. Only the header destinations (`.nav-link`, tab bar) stay text.

| Component | Where | Rules |
|---|---|---|
| `.btn` + `.btn-primary` / `-soft` / `-secondary` / `-danger` / `-danger-quiet` / `-invert` / `-invert-outline`; sizes `.btn-lg`, `.btn-sm`, `.btn-block` | preset | The only buttons, all pills. One primary per view. `-soft` (primary tint) is for an action that repeats in a grid or list, or a quiet step beside a primary. `-invert*` only on the logo blue. A disabled primary or danger button turns neutral, not faded. `.btn-sm` is for table rows and inline actions and grows to the tap target on touch. A `<Link>` that does an action ("Ubah", "Kembali ke katalog", "Daftar") gets the same `.btn` classes |
| `Button` (courier) | `apps/courier-pwa/src/components/ui/button.tsx` | `btn btn-lg btn-block`; variants `primary`, `secondary`, `destructive`; `loading` shows "Memproses…" |
| `.icon-btn`, `.send-btn` | preset | Round icon buttons on `--muted`; `aria-current` or `aria-pressed` turns one solid primary. Icon-only buttons carry an `aria-label` |
| `.field`, `.field-label`, `.option-row`, `.stepper`, `.meter` | preset | Form controls. Focus is a primary border plus a 3px ring. `.option-row` makes the whole row the radio's hit area |
| `QtyStepper` + `.stepper-input` | `apps/customer-web/src/components/QtyStepper.tsx`, preset | Minus, a typed number (numeric keypad, 16px so iOS does not zoom, commits on Enter or blur, clamps to `max` with a toast that names the limit) and plus. Never disable it while a request is in flight: taps update the cart at once through `useCartSync` |
| `.chip` | preset | Filter chips with `aria-pressed` (or `data-active` on a button that opens the filter); selected is solid primary with a glow |
| `Select` + `.select-trigger` / `.select-menu` / `.select-option` / `.select-highlight` | `@2m/ui`, preset | The only dropdown in the three apps; never a native `<select>`. `placeholder` shows while nothing is chosen; typing a name jumps to it; rows are 3rem on touch. The trigger looks like a field; on hover the border turns primary and the chevron dips 2px, and it rotates while open. The menu is portalled and fixed (so dialogs and the order panel cannot clip it), opens with `menu-in`, and one highlight slides between options under the pointer or keyboard. `active` marks a filter that is narrowing a list. Options can carry a `hint` (a count, "Nonaktif") |
| `DatePicker` + `.calendar*` | `@2m/ui`, preset | Date filter on the same trigger. Monday-first month grid, six rows, today ringed, picked day solid primary, days after `max` disabled; months slide with `.swap-in`. Arrows move by day and week, PageUp/PageDown by month. Footer: "Semua tanggal" (clear) and "Hari ini" |
| `SuggestField` | `@2m/ui` | A text field that offers known values and still takes a new one (category, spec labels). Replaces `<datalist>` |
| `SearchField` + `.search-field` | `@2m/ui`, preset | The only search pill: glass on the left, a clear button that grows in when there is text. The browser's own cross is hidden |
| `.check`, `.radio` | preset | Checkbox and radio: the native input drawn by us, so keyboards and screen readers keep working. Usually inside an `.option-row` |
| `Slider` + `.slider` | `@2m/ui`, preset | A range with a filled track (photo zoom, shade over a banner) |
| `Form` + `FieldError` | `@2m/ui` | A form with `required`, `minLength` or `type` checks. Messages appear under the field in Indonesian, never as the browser's bubble. Each checked field needs a `name` and a `FieldError` that says what to fill in |
| `Tooltips` + `data-tip` | `@2m/ui`, preset | `data-tip="…"` instead of `title`. Shows on hover and keyboard focus, never on touch; `data-tip-side="right"` puts it beside. An icon-only button still needs its `aria-label` |
| `PhotoZoom` | `@2m/ui` | One photo over the dimmed page; a tap, Escape or the round button closes it |
| `ThemePicker`, `ThemeButton` | `@2m/ui` | See "Mode gelap" |
| `.date-divider` | preset, `groupByDay` in `@2m/shared` | Day heading between groups of a list ("Hari ini", "Kemarin", "Kamis, 12 November"): label, hairline, count on the right. Used by Pesanan saya (customer), Riwayat and Saldo keuntungan (courier); rows inside then show only the time |
| `.stock-warning` | preset | A standing warning above a list with its own actions; warning surface, not a toast |
| `Segmented` | `@2m/ui` | The only tab control. Click, or arrow keys; no swipe. All items are visible with no horizontal scroll. Shorten labels to fit and put the full name in `title` (the accessible name, and shown as a tooltip). Counts sit above the label when the tab is a list filter |
| `useThumb` + `.nav-thumb` | `@2m/ui`, preset | Slides an indicator to the active element on either axis. Used by `Segmented`, the admin sidebar, the customer header and the phone tab bars |
| `useSwapX` + `.swap-in` | `@2m/ui`, preset | New tab content slides in from the side of the clicked tab, starting at 35% opacity, so there is never an empty frame. Key the container by the tab id |
| `.card`, `.card-link`, `.card-footer` | preset | A white rounded surface with a soft blue shadow for a region of the page. An area inside it uses the page colour (`bg-background`), not another card. A card whose only child is a `.data-table` insets it by itself |
| `.ichip` | preset | Round icon chip; colour from `data-tone`, primary tint without one. Rows, section leads, category marks |
| `.metric`, `Metric` | preset, `apps/admin-web/src/components/Metric.tsx` | A pastel tile: label, figure, hint, icon in the corner. Plain in admin; as a link or button (courier `Layanan`) it lifts on hover and its icon turns solid |
| `.cat-item` | preset | A row in a side filter: `.ichip` and name; the current one is a solid pill |
| `.sidebar`, `.side-link`, `.side-group`, `.who` | preset, `app/App.tsx` (admin) | The admin navigation card. `data-collapsed` leaves the icons |
| `.list`, `.list-row`, `.row-arrow` | preset | Rows that share one card and hairline dividers. Prefer this to a stack of separate cards. The arrow nudges on hover |
| `.inbox-row`, `.inbox-row-title` | preset, `MessagesPage.tsx` (admin) | A conversation row in an inbox (`aria-pressed` marks the open one). Hover tints it with `--primary-surface` and lifts the avatar 6%; the open row sits on `--primary-surface`, fills its avatar with primary and tints the title |
| `.panel-ink` | preset | Solid logo-blue block without the sign's band (courier status, balance, profile). One per screen at most |
| `PromoBannerView`, `PromoTile`, `PromoPicture` | `packages/promo` (`@2m/promo`) | The event banner, the product tile and a framed photo (focal point, zoom, fill or whole), shared by the shop and the admin's previews. Plain CSS sized by the banner's own height (`cqh`), so a preview scales exactly. The shade behind text on a photo is the one gradient in the system: it exists for contrast |
| `.promo-home`, `.promo-track`, `.promo-controls`, `.promo-column`, `.promo-row`, `.promo-card` | preset, `features/catalog` (customer) | The shop home: carousel (native scroll snap), its dots and arrows, the product column and the phone row. Banners turn by themselves only with a mouse, and stop for good once touched |
| `Price` | `apps/customer-web/src/components/Price.tsx` | A price; with a discount, a `pill-promo` cut and the old price struck through above it. Use it wherever a product price shows |
| `.promo-drag`, `.promo-swatch`, `.promo-color`, `.promo-drop`, `.promo-style`, `.promo-place` | preset, `features/promo` (admin) | Photo editing: drag surface, colour swatches, photo slot, style cards, the nine text places |
| `.status-dot` | preset | Courier work status on the blue panel, set by `data-status`: `IDLE` mint with the `live-ring` pulse, `DELIVERING` white, `OFFLINE` a hollow ring. `aria-hidden`; the title next to it carries the status in words |
| `.section-head` | preset | The title row above a section |
| `.steps` | preset, `features/help` (all three apps) | Numbered instructions: each number in a round primary chip on the left. One sentence or two per step; the name of a button or menu is bold and matches the screen exactly. When a label on a screen changes, change it in the help page too |
| `.data-table` | preset | Admin tables: a tinted header strip with rounded ends, hairline rows; stacks under 768px |
| `Dialog` | `@2m/ui` | Admin modal. Rendered through a portal on `<body>`, because `backdrop-filter` on the order panel would otherwise trap a fixed child inside it. `wide` (`.dialog-panel-wide`, 40rem) is for a dialog that holds a map or a two-column form Pass `onClose` for Escape (leave it out while a request is pending). Focus goes in, stays in and returns to the opener; a click on the scrim does nothing, so a half-filled form is safe |
| `.material` / `.material-chip` | preset | Translucent floating layers: the panel over the map, the status chip on the map. Never put one translucent layer on another. Solid fallbacks exist for reduced transparency and increased contrast |
| `.map-chip-btn` (+ `.map-chip-icon`) | preset | A pill button floating on a map, always with `.material-chip`: "Layar penuh", "Kembali", "Pusatkan peta" |
| `.map-fullscreen`, `-bar`, `-panel` | preset | A map that fills the screen with a top-left control bar and a floating `.material` info panel (right from 768px, bottom on phones). Portal it to `<body>`: an ancestor's entry-animation transform would trap it. Customer tracking uses it |
| `.pill`, `.pill-dot` | preset | Status. Use the colour table above. One pill per row at most |
| `.avatar` | preset | First letter on a flat primary tint. Add `grayscale` when the person is offline |
| `.empty-state` | preset | Dashed box with a sentence that says what will appear here and when. Centre it in the empty area (`my-auto`) |
| `ErrorBoundary` | `@2m/ui` | Wraps the page in every shell (admin keys it by the tab, the other two reset it by address). A render error shows a message and "Coba lagi"; the sidebar stays A page file that did not arrive says so and "Coba lagi" reloads |
| `MapView` | `packages/map` (`@2m/map`) | The live map. `className` is required because Tailwind does not scan the package. Pins: `courier` (primary circle with a truck, `live` adds a pulse), `destination` (red drop), `branch` (the 2M sign). Pin labels go through `textContent`. Pass `fitKey` to refit when the subject changes and `fitPadding` to keep pins clear of floating UI. Markers must be memoised |
| `MapPicker` | `packages/map` (`@2m/map`) | Tap to place a pin. `area` draws the service circle: fixed on the customer address form, following the pin in admin Config (`fitArea` refits to it). Uses the `map-2m` frame and the `.map-area`, `.map-area-center`, `.map-pick` classes for colour. `className` is required |
| `.bubble-mine` / `.bubble-other`, `.chat-day` | preset | Chat. Mine is primary, right aligned; others are surface with a border, left aligned |
| `.bubble-has-photo`, `.bubble-photo`, `.photo-draft` | preset, `features/chat/ChatPhoto.tsx` (customer, admin) | Chat photos. A photo fills its bubble (4px inset, at most 17rem wide and 20rem tall) and opens full size in a new tab; any text sits under it. The composer has a `Lampirkan foto` `icon-btn` left of the field; the picked photo shows above the field as a `.photo-draft` thumbnail with a round remove `icon-btn`, and goes out with the next send. Courier chat shows photos but has no picker |
| `.assistant-fab` (+ `.fab-bubble`), `.typing-dots` | preset, `features/assistant` (customer) | The assistant entry: a round, icon-only button in the logo blue with a large robot (56px, 68px from 768px), fixed above the tab bar. On hover and keyboard focus it zooms a little (`scale`/`translate`, not `transform`, because `animate-rise` holds `transform`), the robot leans aside by 2px, and a light chat bubble with three typing dots pops out of its upper-left corner; at rest the antenna light breathes. Reduced motion makes these single short steps. The page shell adds bottom room so it never hides the last row. `.typing-dots` are three dots rising in turn; reduced motion leaves them still |
| `.bot-avatar` (+ `-lg`, `.is-thinking`), `.ai-msg`, `.ai-prose`, `.thinking-label`, `.source-chip`, `.composer`, `.icon-btn-sm` | preset, `AssistantMessage.tsx` (customer) | The AI assistant. `.bot-avatar` is an ink circle with `IconBot`; its eyes blink now and then on the large size and the floating button, and `.is-thinking` adds the look-around, antenna pulse and a 1px bob. `.ai-msg` is avatar plus an unboxed answer (max 40rem); `.ai-prose` styles the parsed Markdown subset and shows a caret while `.is-writing`. `.composer` frames a borderless `.composer-field` and the `.send-btn`. On hover (pointer devices only) the floating button lifts 2px and the robot tilts, looks around once and blinks its antenna; an answer's avatar blinks once; the send arrow nudges toward its direction; the composer frame darkens. Reduced motion stops every loop at its rest pose |
| Assistant answer cards | `features/assistant/AssistantCard.tsx` (customer) | Figures and buttons under a data answer, inside `.ai-msg-body`, shown once the text has appeared. Rows use `.list` / `.list-row` with `flex-wrap`, so the button drops under the text on phones. Actions are `btn btn-secondary btn-sm`. Cards are not kept in history |
| `.sheet-backdrop` / `.sheet-panel` / `.dialog-backdrop` / `.dialog-panel` | preset | Bottom sheets (courier) and centred dialogs. They dim the page, so use them for modal tasks only |
| `BottomSheet` | `@2m/ui` | The draggable sheet: springs up on open, follows the finger 1:1 after a 10px slop, rubber-bands when pulled up, and on release projects the finger's velocity to close or spring back. Closes on the round X (`icon-btn rounded-full`, never a "Tutup" text link), the scrim, Escape, or a pick. The whole sheet drags when its content fits; otherwise only `[data-sheet-drag]`. `locked` holds it open while a request is pending. Used by the category sheet (customer) and "Lepas order" (courier) |
| `.photo-tile`, `.photo-add`, `.photo-tile-badge`, `.photo-tile-state` | preset, `ProductContentFields.tsx`, `OrderProofs.tsx` (admin: the courier's two photos in the order panel; a tile opens the full photo in a `Dialog`) | Square photo frames on `--muted`. In the catalogue dialog a tile is a toggle (`aria-pressed`, primary ring); the actions for the picked photo (move left/right, "Jadikan sampul", "Hapus") sit in one row under the grid, so every control keeps the tap target. The first photo is the cover and carries a `pill-primary` "Sampul". `.photo-add` is the dashed "Tambah foto" tile around a hidden file input; `-wide` and `-row` are its full-width forms for the courier's proof photo. Never show the browser's own file input. Also used at 2.75rem as the row thumbnail in Produk and Katalog |
| `.gallery-track`, `.gallery-slide`, `.gallery-thumb`, `.gallery-dot` | preset, `ProductGallery.tsx` (customer) | Product photos as one native scroll-snap track (1:1 finger tracking and momentum without a library). Thumbnails from `sm`, dots and an "n/m" pill on phones, round arrow buttons from `md`, arrow keys on the focused track. Jumps scroll smoothly unless reduced motion is on |
| `.spec-list` | preset | Two-column `dl` of label (muted) and value, ruled by hairlines |
| `usePageMotion` | `@2m/ui` | Moves a page in when the address or tab changes (see Motion). In the shell only, once |
| `lazyPage`, `preloadPages` | `@2m/ui` | A page in its own file (see Performance) |
| `.dialog-footer` | preset | Sticky footer inside a long `Dialog` form so Batal and the primary button stay in reach while the form scrolls |
| `.toast` | preset | White toast with a round status mark: a check on green, an exclamation mark on red |
| `.skeleton` | preset | Loading placeholder with `role="status"` and `aria-busy` |
| `WakingNotice` | `src/components/WakingNotice.tsx` in each app | `.notice` that appears after 4 s of waiting: "Server sedang bangun, tunggu sebentar." Render it only while a request is pending |

Add a new token or component class to the preset. Do not rebuild a button, row or panel from utilities inside a feature file.

## 5. Motion

Follow the skill. These are the rules as 2M applies them:

1. **Feedback happens on press.** Every button and tappable row responds on `:active`: 0.96 for tabs and nav items, 0.97 for buttons, 0.99 for cards; list rows darken instead of scaling.
2. **Hover is quiet and physical.** A border or fill turns to the primary tint, an arrow moves 3px with `settle`, a product icon scales a little. Hover styles sit under `@media (hover: hover)` so a tapped control on a phone does not keep its hover colour.
3. **Interruptible.** CSS transitions retarget from the current on-screen value, so clicking another tab mid-move redirects the thumb with no jump. The map pin tween reads the marker's live position before every move.
4. **No bounce by default.** Use `settle` everywhere. Overshoot only belongs to a gesture that carried momentum: the dock, and a `BottomSheet` released after a drag (damping 0.8, response 0.3).
5. **No scroll-driven motion.** Nothing animates because the page scrolled. Entry animations (`animate-rise`, a 0.5rem lift) only on first render of a page section, with fill mode `backwards`: once they end they hold no transform, so nothing stays on its own layer.
6. **The live map moves gently.** A new courier position tweens over 900ms with an ease-out curve. The view refits only when the subject changes or a pin leaves the frame, so the admin's own panning is never undone by a poll.
7. **Reduced motion.** The preset reduces every animation and transition to near zero; the map pin jumps instead of tweening and the pulse stops. Never hide content behind an animation that may not run.
8. **Changing page.** `usePageMotion` in each shell slides the new page 16px: tabs in the direction the bar reads, a page opened from another from the right, back from the left; in the admin sidebar it is 12px up or down. It starts at 35% opacity, so there is never an empty frame. Going forward starts at the top; back keeps the browser's position. Another size of the same product does not move.
9. **Closing has motion too.** Dialogs, menus and photos fade out in 130–160ms (`useLeave`, the `.is-leaving` rules); toasts leave by themselves. The caller keeps the plain `{open && <Dialog />}`.
10. **If a gesture is added** (drag-to-dismiss sheets, swipe actions), follow skill sections 2–6: 1:1 tracking with pointer capture, a spring that takes the release velocity, momentum projection to pick the snap point, and rubber-banding at the edges. CSS transitions are not enough. `BottomSheet` carries a small spring integrator (damping ratio + response, seeded with the live position and velocity) instead of a library; reuse it before adding one.

## 6. Materials and depth

- **Weight shows hierarchy.** The sign and `.panel-ink` are the heaviest (solid logo blue). Bars, the sidebar and the dock are white and float on the `bar` shadow. The order panel is a thick translucent material (28px blur, `layer` shadow). Chips over the map are lighter (16px blur). Cards and lists rest on the `card` shadow.
- **Translucency only over the map.** The bars, the dock and the bottom sheet's scrim are solid or plain: a blur there was invisible or redrawn on every frame of a scroll or drag.
- **Dim to focus, float to keep flow.** A modal task (assign courier, record withdrawal) uses a dimming dialog. A parallel view (order details next to the map) floats without dimming.

### Performance

- **One file per page.** Only the first screen of each app is in the main file (branch picker and catalogue, courier home, admin sign-in). Every other page is a `lazyPage`; `preloadPages` fetches the rest while the browser is idle, so a click renders in the same frame. A new page follows this.
- **Libraries keep their own files** (`react`, `data`, `map` in `packages/config/vite-app.js`), so a deploy does not make people download them again. Leaflet loads only with a page that has a map: import `@2m/map` from a page, never from a shell.
- **Animate `transform`, `translate`, `scale` and `opacity`.** `.skeleton` moves its shine that way too.

## 7. States

Every data view handles four states:

| State | Treatment |
|---|---|
| Loading | `.skeleton` blocks shaped like the content. The first screen and the login forms add `WakingNotice`, because the free-tier API can take a minute to wake |
| Error | `.alert-box` with the server's message (through `errorMessage`), or the page `ErrorBoundary` for a render error |
| Empty | `.empty-state` with a sentence about what appears here, for example "Order baru muncul di sini setelah pelanggan membayar." |
| Success | The data, plus a toast for an action the user just took |

## 8. Accessibility

- Touch targets are at least `--tap-target` (2.75rem); courier actions are 3.5rem.
- Focus uses the global `:focus-visible` ring (2px, offset 2px); on the logo blue the ring turns white. Fields swap the outline for a border and ring. Never remove an outline without a replacement.
- Tabs use `role="tablist"`/`"tab"` with `aria-selected` and arrow keys. Nav items use `aria-current="page"`. Filter chips use `aria-pressed`.
- Icons are `aria-hidden`; icon-only buttons carry an `aria-label`.
- The map is `role="application"` with a label naming what it shows. Information on the map (distance, last ping) is repeated as text in the chip.
- Scrollbars are thin and visible from 768px up, hidden on phones. Use `.no-scrollbar` only on a horizontal chip row.

## 9. Known gaps

These do not yet meet the standard. Fix them when touching the area:

- **Photos in the admin catalogue** (`.photo-tile`) keep their own white in the dark.
- **PDF slips** (courier withdrawals) are always light.

## 10. Before shipping UI

1. Run the change on the isolated local stack (`pnpm local:up`, `pnpm local:reset`, `pnpm local:api`, `pnpm local:web`; see `docs/runbook/demo.md`) against the real API, not only a mock.
2. Check both themes, and widths 1440, 1100, 768 and 375: no horizontal scroll, no truncated tab labels, the thumb on the right item.
3. Check loading, empty and error states, and one interrupted animation (click two tabs quickly).
4. Run `pnpm typecheck`, `pnpm exec eslint .` and `pnpm build`.
