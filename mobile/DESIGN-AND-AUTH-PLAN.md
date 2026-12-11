# OpenShop Mobile — Design & Auth Plan

**Status:** shipped · Dec 2026 (see §11)
**Files audited:** `mobile/src/**`, `starlink-re/*`, `src/OpenShopAccount*.sol`, `broadcast/Deploy.s.sol/84532`

---

## 0. Verdict

The rebuild is structurally right — Expo Router, real on-chain reads, real escrow
writes — but visually it is still a **generic dark dashboard**. It has Starlink's
*color values* and none of its *composition*.

Starlink looks expensive because of five things we currently do not do:

1. **True black canvas.** We use `#101317` (blue-gray). Starlink uses near-black
   `#08090A–#141414`. Our gray makes every card look like Bootstrap.
2. **One hero object per screen.** Starlink centres a dish/router/obstruction map.
   We centre nothing — every screen is an equal stack of rounded rectangles.
3. **Typographic scale.** We use `text-2xl font-bold` everywhere. Starlink uses a
   40px display number, 28px title, 16px body, 13px caption — and almost no
   uppercase.
4. **Restraint.** Starlink is ~95% monochrome. We put accent and state color on
   borders, pills, icons, and labels at the same time.
5. **Row rhythm.** Starlink is built from 56–64px list rows with chevrons. We are
   built from 12px cards with 12px gaps and no chevrons.

The auth layer has the same problem: the third-party WalletConnect modal is the
single most "off-brand" surface in the app. Replacing it with our own sheet is
both a design win and an auth-architecture win.

---

## 1. Screen-by-screen diagnosis

| Screen | What's wrong | Why it reads cheap |
|---|---|---|
| **Home** | Connect card + balance card + activity cards + demo cards, all `rounded-xl bg-surface` | No focal point; disconnected state is the loudest thing on screen |
| **Home (connected)** | Four label/value rows in a box | Looks like a settings panel, not a money app |
| **Deal detail** | Header says `Deal #0x…`; `MoneyStateCard` uses `border`; amounts repeated 4× | Raw hex in the title, bordered alert box, no product image |
| **FoodBarn** | Seven stacked cards, uppercase section labels, inputs inline | Administrative form, not a shared pot |
| **Stake** | Empty "Your Positions" card + two bordered market cards | Nothing to look at; APY is a small pill |
| **Browse** | `Product Image` placeholder boxes, trust-score text, 2-col boxes | Wireframe, not marketplace |
| **Account** | Wallet card + huge BYO-AI block + menu, all same weight | The most important row (identity) has no hierarchy |
| **Tabs** | 5 equal icons, blue active tint, default tab bar with border | Default React Navigation chrome |
| **All** | `border border-line`, `border-warning/30`, `bg-positive/10` on cards | Borders are the #1 tell of an unstyled app |

**Specific violations of the design language we already wrote down:**
- `DealCard` and `MoneyStateCard` still use borders.
- Canvas tint function exists but is never used by any screen.
- `SlideToConfirm` is fixed at 300px wide — it doesn't fill the device.
- Accent is used for icons, links, buttons, and tab tint simultaneously.
- `formatKobo` always prints `.00` — money should be compact (`₦45,000`).
- `expo-haptics` is installed and never called.
- Tab bar labels are default-sized; no blur, no hairline.

---

## 2. The rules we adopt (non-negotiable)

1. **Black is the instrument.** Canvas is near-black. Surfaces lift by 4–6 RGB
   values. No card borders, ever. Hairlines only inside lists.
2. **One hero per screen.** Every screen has exactly one large object: money
   ring (Home), product photo (Deal/Browse), pot (FoodBarn), portfolio (Stake),
   identity (Account).
3. **One accent.** `#4C8DFF` for primary actions only. Active tab is **white**,
   not blue. Links are white with an underline or chevron.
4. **State is a dot, not a fill.** Green/amber/red appear as a 8px dot, a glyph,
   or a thin progress segment. Never as a card background or border.
5. **Type does the hierarchy.** Weight and size, not color and boxes.
6. **No uppercase** except 11px tab labels and 11px overlines (max one per screen).
7. **Money is tabular and compact.** `fontVariant: ["tabular-nums"]`, `₦45,000`,
   never `₦45,000.00` in headlines.
8. **Everything tappable is a row** (64px, chevron) or a full-width button (56px).
9. **Irreversible = slide.** Full-bleed slide track pinned above the safe area.
10. **Motion is short and physical.** Press 120ms, sheet 320ms spring, slide
    thumb spring, haptic on commit.

---

## 3. Foundation tokens (replaces `design-tokens.ts` + `tailwind.config.js`)

### 3.1 Color

```ts
export const palette = {
  // Canvas — near-black, slightly cool
  canvas:      "#08090A",
  surface:     "#111214",   // +9
  surface2:    "#17181B",   // +6
  surface3:    "#1E2024",   // +7
  overlay:     "rgba(0,0,0,0.66)",

  // Text
  ink:         "#FFFFFF",
  ink2:        "#8E9196",
  ink3:        "#5A5D63",

  // One accent — actions only
  accent:      "#4C8DFF",
  accentPress: "#3B78E0",
  accentInk:   "#04070D",

  // State — dots/glyphs/segments only
  healthy:     "#2BD576",
  action:      "#FFB020",
  danger:      "#FF5C57",
  info:        "#A5C7EC",

  // Hairline (list separators only)
  hairline:    "rgba(255,255,255,0.07)",
} as const;

// Canvas tints — used ONLY on Deal detail and FoodBarn pot states
export const tints = {
  healthy: "#08090A",
  action:  "#0C0A07",
  danger:  "#0D0808",
  done:    "#070C0A",
} as const;
```

Why `#08090A` not `#000`: pure black crushes OLED contrast and makes photos
float. Starlink's measured base is `#141414` with `#000` overlays; we go a touch
darker so `surface` (`#111214`) still reads as a layer.

### 3.2 Type scale

| Token | Size/Line | Weight | Tracking | Use |
|---|---|---|---|---|
| `display` | 40/42 | 700 | -1.2 | Hero money, pot total |
| `title` | 28/32 | 700 | -0.6 | Screen titles |
| `headline` | 20/26 | 600 | -0.2 | Card titles, sheet titles |
| `body` | 16/22 | 400 | 0 | Paragraphs, rows |
| `label` | 14/20 | 500 | 0 | Row labels, buttons |
| `caption` | 13/18 | 400 | 0 | Secondary metadata |
| `micro` | 11/14 | 500 | +0.3 | Tab labels, one overline max |

- Font: **system** (SF Pro on iOS, Roboto on Android). Do not bundle Inter; the
  system face is what makes Starlink feel native.
- Amounts: always `fontVariant: ["tabular-nums"]`.
- Never use `font-bold` on body text; reserve 700 for `display`/`title`.

### 3.3 Spacing / radius

```ts
export const space = { xs:4, sm:8, md:12, lg:16, xl:20, "2xl":24, "3xl":32, "4xl":40, "5xl":56 };
export const radius = { row:14, card:20, sheet:28, pill:999 };
```

- Screen gutter: **20**
- Section gap: **32**
- Card padding: **20**
- List row height: **64**
- Primary button height: **56**, radius **999** (full pill) or **16**

### 3.4 Elevation

| Layer | Hex | Use |
|---|---|---|
| L0 | `#08090A` | Canvas |
| L1 | `#111214` | Cards, grouped rows |
| L2 | `#17181B` | Inputs, nested rows, sheets |
| L3 | `#1E2024` | Pressed / selected |
| Scrim | `rgba(0,0,0,.66)` | Sheets |

No shadows except the bottom sheet: `0 -8 32 rgba(0,0,0,.5)`.

### 3.5 Motion + haptics

```ts
export const motion = {
  press: { scale: 0.98, duration: 120 },
  sheet: { damping: 22, stiffness: 220 },
  screen: { duration: 180 },
  slide:  { damping: 18, stiffness: 180 },
};
```

- `Haptics.selectionAsync()` on every wallet option tap.
- `Haptics.notificationAsync(Success)` when a slide commits.
- `Haptics.notificationAsync(Warning)` on a rejected action.

---

## 4. Component system to build (replaces the current 3 components)

| Component | Spec |
|---|---|
| `Screen` | `SafeAreaView` + optional `ScrollView` + 20px gutter + `title`/`subtitle` header. Removes per-screen padding drift. |
| `Hero` | Full-width visual block (image / illustration / SVG ring) with a radial glow behind it. 240–320px tall. |
| `SectionHeader` | 17px 600 title + optional right action (`See all`), no uppercase. |
| `Row` | 64px, leading icon 22, label 16, detail 13 gray, chevron. Optional hairline. |
| `Money` | Tabular, compact formatter, size prop. `₦45,000` not `₦45,000.00`. |
| `StatusDot` | 8px dot + 13px label. Drives tint, not fill. |
| `Sheet` | Bottom sheet, radius 28, grabber, scrim, safe-area footer. Used for sign-in, contribute, filters. |
| `PressableScale` | 0.98 scale + haptic on press. Wraps all tappables. |
| `Skeleton` | Shimmering L1 blocks for loading (replaces spinners). |
| `SlideToConfirm` v2 | Full-width track (screen − 40), 56px thumb, glow, haptic, label crossfade, disabled state. |
| `ProductCard` | 4:5 photo, gradient placeholder, title 15/20, price 17/22 tabular, seller 13. |
| `MilestoneList` | Vertical step list, 24px glyphs, connecting hairline, active step white. |
| `TrustChips` | 3 pills: `KYC ✓`, `12 deals`, `₦50k staked`. No borders — L2 fill. |

---

## 5. Screen redesigns

### 5.1 Home — "Your money's sky view"

```
┌───────────────────────────────────────┐
│ OpenShop                 [Sign in]    │  ← 20px gutter, wordmark 17/600
│ Base · Sepolia                        │
│                                       │
│            ╭───────────╮              │
│           ╱   ₦57,000   ╲             │  ← display 40, tabular
│          │  protected    │            │  ← ring segments = deal states
│           ╲   in escrow  ╱            │
│            ╰───────────╯              │
│                                       │
│  ● 2 deals need you                   │  ← amber dot, 13px
│                                       │
│  ┌─────────────────────────────────┐  │
│  │ [photo] iPhone 13 Pro      ›    │  │  ← 80px thumb, 64px row
│  │         ₦45,000 · Approve       │  │
│  └─────────────────────────────────┘  │
│  ┌─────────────────────────────────┐  │
│  │ [photo] MacBook Air        ›    │  │
│  │         ₦12,000 · Disputed      │  │
│  └─────────────────────────────────┘  │
│                                       │
│  Activity                        See all│
│  ─────────────────────────────────────│
│  Released to @techstore    ₦27,000  › │
│  Funded escrow             ₦45,000  › │
└───────────────────────────────────────┘
```

- Delete the "Connect your wallet" card. Sign-in is a **pill in the header**,
  and a single quiet row at the bottom when disconnected.
- Ring is SVG (react-native-svg already installed): 3 arcs, state colors, 6px
  stroke, 280px diameter, soft radial glow behind it.
- Hero number is the total **held + released today**, not "available balance".

### 5.2 Sign-in sheet (new)

```
┌───────────────────────────────────────┐
│                  ▁                    │
│                                       │
│              ◈ OpenShop               │  ← accent glyph 40
│         Your money, held by code.     │  ← caption
│                                       │
│  ┌─────────────────────────────────┐  │
│  │  ⬤  Continue with Passkey       │  │  ← primary, accent fill, 56px
│  │     Face ID · this device        │  │
│  └─────────────────────────────────┘  │
│                                       │
│  ┌─────────────────────────────────┐  │
│  │  [🦊] MetaMask               ›  │  │  ← 64px rows, L1 fill
│  └─────────────────────────────────┘  │
│  ┌─────────────────────────────────┐  │
│  │  [🛡] Trust Wallet           ›  │  │
│  └─────────────────────────────────┘  │
│                                       │
│  ─────────────  or  ─────────────    │
│                                       │
│  ┌─────────────────────────────────┐  │
│  │  ▦  More wallets · WalletConnect│  │  ← last option, quiet row
│  └─────────────────────────────────┘  │
│                                       │
│  No seed phrase. No custody by us.    │
└───────────────────────────────────────┘
```

Behaviour:
- **Passkey** → Face ID prompt → connect (no sheet change).
- **MetaMask / Trust** → row shows spinner + "Opening MetaMask…"; if the app
  doesn't return within 3s, swap to "Didn't open? **Get app** · **Show QR**".
- **More wallets** → QR sheet (`open({ mode: "qr" })`), with the wallet list
  below it.
- Every option uses the same `WalletAdapter` interface, so screens never care
  which one is connected.

### 5.3 Deal detail

```
←   Deal                         ⋯
┌───────────────────────────────────────┐
│                                       │
│           [ product photo ]           │  ← 4:3, radius 20, gutter 20
│                                       │
└───────────────────────────────────────┘
iPhone 13 Pro                    ₦45,000
@techstore · 12 deals            ● In escrow

Released        Held           Fee
██████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
₦27,000        ₦18,000        ₦450

Milestones
✓  Funded                 Dec 3
●  Shipment confirmed     Now
○  Release on approval

Trust
[KYC ✓] [12 deals] [₦50k staked]

┌───────────────────────────────────────┐
│  ──────────●────────────────────────  │  ← pinned, full width
│         Slide to release ₦18,000       │
└───────────────────────────────────────┘
```

- Title becomes `Deal` + product name, never `Deal #0x…`.
- Canvas tint = `tints.action` while approval is pending.
- `MoneyStateCard` is replaced by a **segmented bar**; no border, no copy
  paragraph.
- Dispute is a quiet text button under the slide, not a red box.

### 5.4 FoodBarn — "the pot"

- Hero: SVG pot/basket with a fill level + soft amber glow. Big `₦x / ₦y` and
  `68%` in display type.
- One primary action: **Add to pot** (sheet with amount + quick chips).
- Circle: avatar stack, `4 of 8` seats, cycle progress as a thin ring.
- Slot trading moves to a **Market** link → `src/app/foodbarn/market.tsx`
  (list, bid, accept/decline, freeze on one screen). This alone removes ~200
  lines and six cards from the tab.

### 5.5 Stake — "Grow"

- Title `Grow`, not `Stake`.
- Hero: portfolio value (`₦0.00` when empty) + 30-day sparkline.
- Market rows: name 17/600, APY 24/700 tabular, 5 participants caption,
  sparkline 64×32, chevron. No bordered pills.
- Empty state: line illustration + "Nothing growing yet" + one CTA.

### 5.6 Browse

- Floating search pill at top (L1, 52px, radius 999, blur behind).
- 2-col grid, 4:5 images, radius 20, gutter 12.
- Placeholder = vertical gradient + product silhouette (not text "Product
  Image").
- Card content: title 15/20 (2 lines), price 17/700 tabular, seller 13 gray,
  verified check inline. Trust score number is removed (it's noise; show the
  badge).
- Filter opens a `Sheet`, not a new screen.

### 5.7 Account

```
        ╭───────────╮
        │  avatar   │        ← 72px ring, accent arc
        ╰───────────╯
        0x1234…abcd
        Verified · Base

Passkey              Face ID  ›
Wallets              1 linked ›
Bring your own AI             ›
KYC                  Verified ›
Notifications          On    ›

Sign out
```

- BYO-AI collapses to one row → `/account/agent` screen with the sign-link
  input. The current giant block moves off the tab.
- Menu rows use hairline separators, not a bordered card.

---

## 6. Navigation chrome

Keep **5 destinations** (feature access matters more than tab count), but:

- Custom tab bar component (`src/components/TabBar.tsx`) instead of default:
  - `BlurView` (expo-blur installed) over `rgba(8,9,10,.72)`
  - 1px `hairline` top rule, no background block
  - 22px Phosphor `regular` icons
  - 10px labels, tracking +0.3
  - Active = **white**, inactive = `ink3`
- Replace `ChartLineUp` with `TrendUp` and `Basket` with `Bag` for a cleaner
  silhouette set.
- Title belongs in the screen header, not the nav bar.

---

## 7. Auth: passkey-first, wallets second, WalletConnect last

### 7.1 Target order

| Rank | Method | What the user sees | Under the hood |
|---|---|---|---|
| 1 | **Passkey** | Face ID → signed in | WebAuthn P-256 → OpenShop Smart Account (ERC-4337) |
| 2 | **MetaMask** | Opens MetaMask → approve | WalletConnect v2 pairing URI deep-linked into MetaMask |
| 3 | **Trust Wallet** | Opens Trust → approve | Same, `trust://wc?uri=` |
| 4 | **WalletConnect** | QR / wallet list | Raw pairing URI, our own QR sheet |

### 7.2 Adapter layer (replaces `wallet.tsx`)

```ts
export type WalletKind = "passkey" | "metamask" | "trust" | "walletconnect";

export interface WalletAdapter {
  kind: WalletKind;
  connect(): Promise<{ address: Address }>;
  restore(): Promise<{ address: Address } | null>;
  disconnect(): Promise<void>;
  getClient(): WalletClient;        // viem wallet client
  capabilities: {
    requiresApp: boolean;           // MetaMask / Trust
    supportsQR: boolean;            // all WC-based
    biometric: boolean;             // passkey
  };
}
```

`WalletProvider` holds `{ adapter, address, status }`; screens keep using
`useWallet()` unchanged. Signing calls go through `adapter.getClient()`, so
passkey (UserOp) and wallet (eth_sendTransaction) look identical to the rest of
the app.

### 7.3 Passkey — Phase A (ship now, recommended)

**What it is:** an EOA whose private key is generated once and stored in the
iOS Keychain / Android Keystore via `expo-secure-store` with
`requireAuthentication: true`, unlocked by Face ID / fingerprint. It signs
normal transactions through viem, so **nothing else in the app changes**.

- Packages: `expo-local-authentication`, `expo-secure-store` (SDK 58 versions).
- Flow: `authenticateAsync()` → read key → `privateKeyToAccount` → address.
- Copy must be honest: "Face ID · this device". Not "recoverable anywhere".
- Recovery v1: reveal/export flow behind Face ID; v2: guardian recovery
  (contract already supports `initiateRecovery`).
- This is the only passkey path that works **today** without deploying
  infrastructure.

**Why not true WebAuthn immediately:** the `OpenShopAccount` contract supports
a P-256 passkey, but `OpenShopAccountFactory` is **not deployed** on Base
Sepolia (latest `broadcast/Deploy.s.sol/84532` contains 10 contracts, no
factory/paymaster), there is no bundler service in `services/`, and the factory
has no passkey-initialisation path — `setPasskey` is `onlyOwner`, so a
passkey-only account still needs an EOA owner. Shipping it properly is a
separate workstream.

### 7.4 Passkey — Phase B (true WebAuthn smart account)

Prerequisites, in order:

1. **Contract:** add `initializeAccountWithPasskey(owner, policy, timelock, x, y)`
   or a factory overload, + tests in `test/OpenShopAccount.t.sol`.
2. **Deploy:** `OpenShopAccountFactory` + `OpenShopPaymaster` + EntryPoint v0.8
   reference on Base Sepolia; add addresses to `CONTRACTS`.
3. **Bundler:** run Alto (or Pimlico) as `services/bundler`; expose
   `EXPO_PUBLIC_BUNDLER_URL`.
4. **App:** `react-native-passkeys` (config plugin, `webcredentials:openshop.ng`,
   Android asset links) → create credential with `alg: -7` → extract `(x,y)` →
   compute counterfactual address via factory → send UserOp with
   `initCode` + passkey signature (`0x01 || abi.encode(PasskeySignature)`).
5. **UX:** same sheet; the row just says "Passkey" with no "this device" caveat.

Estimate: 1–2 weeks including deployment + bundler. Do not block the redesign
on it.

### 7.5 MetaMask / Trust Wallet deep links

Both support WalletConnect v2 via URI. Use `@walletconnect/universal-provider`
directly (already in `node_modules` at 2.11.0; pin a current 2.x).

```ts
const provider = await UniversalProvider.init({
  projectId: WC_PROJECT_ID,
  metadata: { name: "OpenShop", description: "Escrow on Base",
              url: "https://openshop.ng", icons: ["https://openshop.ng/icon.png"] },
});

provider.on("display_uri", (uri) => {
  if (kind === "metamask") {
    Linking.openURL(`metamask://wc?uri=${encodeURIComponent(uri)}`)
      .catch(() => Linking.openURL(`https://metamask.app.link/wc?uri=${encodeURIComponent(uri)}`));
  }
  if (kind === "trust") {
    Linking.openURL(`trust://wc?uri=${encodeURIComponent(uri)}`)
      .catch(() => Linking.openURL(`https://link.trustwallet.com/wc?uri=${encodeURIComponent(uri)}`));
  }
});

const session = await provider.connect({
  namespaces: {
    eip155: {
      chains: ["eip155:84532"],
      methods: ["eth_sendTransaction", "personal_sign", "eth_signTypedData_v4"],
      events: ["chainChanged", "accountsChanged"],
    },
  },
});
```

- `display_uri` fires **before** the session is approved, so the deep link goes
  out instantly. This is the mechanism the third-party modal hides.
- Timeout 3s → fall back to the QR sheet. Never leave the user on a dead button.
- Persist `provider.session`; on launch, restore with the stored topic.
- `provider.request({ method, params })` is the EIP-1193 surface; wrap it in
  `walletClientFor(provider)` exactly as today.

### 7.6 WalletConnect (last)

Same provider, `kind = "walletconnect"`:
- `display_uri` → render our own QR with `react-native-qrcode-svg` in a sheet
  (react-native-svg already installed).
- Below the QR: "Open wallet list" (optional: keep the old modal's explorer
  route, or a static list of 6 wallets with `mobile_link`s).
- Copy: "Scan with any wallet".

### 7.7 What gets removed

- `@walletconnect/modal-react-native` and its peer deps (`react-native-modal`,
  `@walletconnect/react-native-compat` can stay if needed by the provider).
- The third-party modal's theme, which currently clashes with the app.
- `src/lib/wallet.tsx`'s single-method assumption.

New explicit deps: `@walletconnect/universal-provider` (2.2x), `expo-local-authentication`,
`expo-secure-store`, `react-native-qrcode-svg`. Phase B adds `react-native-passkeys`.

---

## 8. Execution plan

### Phase 0 — Foundation (0.5–1 day)
- Rewrite `design-tokens.ts` + `tailwind.config.js` with the palette, type,
  spacing, radius above.
- Add `fontVariant` money helpers; compact `formatKobo`.
- Build `Screen`, `Row`, `SectionHeader`, `Money`, `StatusDot`, `PressableScale`,
  `Sheet`, `Skeleton`.
- Delete all `border` usage from `src/**`.

**Done when:** every existing screen renders on the new tokens with zero border
classes, and `tsc` + `lint` are clean.

### Phase 1 — Chrome + Home (1–2 days)
- Custom `TabBar` (blur, white active).
- Home hero ring (SVG) + attention rows + activity rows.
- Header sign-in pill.

### Phase 2 — Auth (2–3 days)
- `WalletAdapter` + `MetaMaskAdapter` + `TrustAdapter` + `WalletConnectAdapter`.
- `PasskeyAdapter` (Phase A).
- `SignInSheet` + `QrSheet` + error/timeout states.
- Migrate `useWallet()` consumers (they should not change).

### Phase 3 — Deal detail (1–2 days)
- Product hero, segmented money bar, milestones, trust chips.
- Full-width `SlideToConfirm` v2 + haptics + pinned footer.
- Canvas tint from `getCanvasTint`.

### Phase 4 — Browse / Grow / FoodBarn (2–3 days)
- Product cards + search sheet + placeholders.
- Grow rows + sparkline + empty state.
- Pot hero + add-to-pot sheet; move slot trading to `foodbarn/market`.

### Phase 5 — Polish (1 day)
- Skeletons, screen transitions, press states, haptics, empty states.
- Design QA against this doc on device (Heartwarmer).

**Total: ~8–12 working days.** Phase 0–3 is the visible transformation; Phase 4
removes the remaining wireframe feel.

---

## 9. Design QA checklist (run on device)

- [ ] Canvas is `#08090A`; no screen has a visible card border.
- [ ] Exactly one 40px display number per screen.
- [ ] No uppercase text except tab labels / one overline.
- [ ] Accent appears on ≤2 elements per screen; active tab is white.
- [ ] State color appears only as dot/glyph/segment.
- [ ] Every list row is 64px with a chevron (or is a full-width button).
- [ ] Every irreversible action is a full-width slide with haptic.
- [ ] Money is tabular and compact; no `.00` in headlines.
- [ ] Sheets have 28px radius, grabber, scrim, safe-area footer.
- [ ] Wallet sheet has exactly the order: Passkey, MetaMask, Trust, WalletConnect.
- [ ] MetaMask/Trust deep link opens the app or falls back within 3s.
- [ ] Passkey cancels cleanly (no stuck spinner) when Face ID is dismissed.

---

## 10. Decisions to confirm

1. **Passkey path** — Phase A (Face ID device key, ships now) then Phase B
   (true WebAuthn smart account). Recommended.
2. **Tab structure** — keep 5 tabs with custom chrome (recommended) vs collapse
   to 4 (Deals / Browse / Grow / Account) with FoodBarn+Stake inside Grow.
3. **Accent** — `#4C8DFF` (recommended) vs Starlink's `#3E80E0` vs current
   `#6E93FF`.
4. **WalletConnect modal** — remove entirely and own the QR sheet
   (recommended) vs keep as the "More wallets" explorer.

---

## Appendix — current vs target at a glance

| | Now | Target |
|---|---|---|
| Canvas | `#101317` blue-gray | `#08090A` near-black |
| Cards | `rounded-xl` + borders | L1/L2 fills, no borders |
| Type | system bold everywhere | 40/28/20/16/13 scale |
| Tabs | default RN, blue active | custom blur, white active |
| Home focal | connect card | money ring |
| Deal header | `Deal #0x…` | product name |
| Money state | bordered alert card | segmented bar |
| FoodBarn | 7 cards | pot hero + 3 actions |
| Browse | placeholder boxes | 4:5 photos |
| Auth | WalletConnect modal only | Passkey → MetaMask → Trust → WC |
| Haptics | none | press + slide commit |

---

## 11. Shipped state

Everything above is implemented except the two items marked deferred.

**Design (Phases 0–5) — done**

| Area | What landed |
|---|---|
| Tokens | `#08090A` canvas, `#111214`/`#17181B`/`#1E2024` fills, one accent `#4C8DFF`, state colors used only as dots/glyphs/segments |
| Primitives | `Row`, `SectionHeader`, `Money`, `StatusDot`, `PressableScale`, `Sheet`, `Skeleton`, `EmptyState` |
| Heroes | `MoneyRing` (Home + FoodBarn pot), `ProductHero` (Browse + deal detail) |
| Chrome | Custom `TabBar`: iOS blur, Android near-opaque scrim, hairline, white active state |
| Screens | Home, Browse, FoodBarn, Stake, Account, Deal detail, slot market, BYO-AI |
| Money actions | `SlideToConfirm` full-width with haptics; dispute is a quiet text link |

**Responsive layer — done**

`src/lib/layout.ts` is the single source of geometry. Everything derives from it:
gutter (16 / 20 / 32), type scale (0.94 / 1 / 1.06), readable column capped at
760pt and centred on tablets, ring and hero sizes, grid columns (2 phones / 3
tablets), action width. Verified at three sizes on an Android emulator:
360×640 (small phone), 412×915 (standard), 853×1067 (tablet, 7"–11").

**Light mode — done**

`userInterfaceStyle: "automatic"`. Two palettes of identical shape in
`design-tokens.ts`, selected by `usePalette()` off `useColorScheme()`. No static
`palette` export and no colour in `tailwind.config.js`, so nothing can be frozen
at build time. Light is designed rather than inverted: surfaces lift towards
white, and accent/state colours are darkened to clear 4.5:1 on the near-white
canvas. Chrome follows: status bar glyphs, tab bar blur tint and scrim, native
window background via `SystemUI.setBackgroundColorAsync`, and a light/dark pair
of splash assets.

Verified by toggling `cmd uimode night` while the app was running: `uiMode` is
listed in `android:configChanges`, so the activity is not recreated and RN's
appearance listener repaints the tree in place — no restart, no white flash, no
stale surface.


**Auth — Phase A done, Phase B deferred**

`src/lib/wallet.tsx` is an adapter over four methods, in this order:

1. **Passkey** — device key in `expo-secure-store`, gated by
   `expo-local-authentication` (Face ID / fingerprint / device passcode).
2. **MetaMask** — WalletConnect pairing URI through `metamask://wc?uri=` with an
   `https://metamask.app.link/wc?uri=` fallback.
3. **Trust Wallet** — `trust://wc?uri=` / `https://link.trustwallet.com/wc?uri=`.
4. **WalletConnect** — QR in our own sheet, via `@walletconnect/universal-provider`.

If a wallet hand-off is not completed within 4s, the sheet drops to a QR plus a
"get the app" link. `@walletconnect/modal-react-native` is gone.

Phase B — a real WebAuthn P-256 smart account — is **deferred**: the factory and
paymaster are not deployed on Base Sepolia, there is no bundler, and
`setPasskey` is `onlyOwner` (needs a contract change first). Phase A keeps the
same UX promise — biometric gate, no seed phrase, key never leaves the device —
while the smart-account path cannot be tested end to end.

**Platform notes**

- `android/` and `ios/` are generated (CNG) and gitignored. `android/local.properties`
  is required locally for Gradle to find the SDK. Device builds need
  `ios.appleTeamId` in `app.json` — prebuild wipes `DEVELOPMENT_TEAM` from the
  pbxproj, and without it `xcodebuild` fails with "requires a development team".
- `plugins/withWalletQueries.js` declares MetaMask and Trust in `<queries>`.
  Without it, Android 11+ makes `Linking.canOpenURL("metamask://…")` return false
  and the branded buttons silently fall through to the QR.
- Blur is iOS-only. The Dimezis blur method renders as an opaque white slab on
  some Android GPUs, so Android gets a solid `rgba(8,9,10,0.98)` scrim.
- Launch is near-black on both platforms: `expo-splash-screen` with
  `backgroundColor: "#08090A"` plus the generated `splash-icon.png` (ring + accent
  arc), and `expo-system-ui` so `userInterfaceStyle: "dark"` is honoured.

**Known gaps**

- Passkey happy path is unverified on both platforms: the emulator has no enrolled
  biometric, and the iOS simulator has no Face ID. The failure copy ("Set up a
  screen lock or biometric unlock first.") is verified.
- The iOS build (scheme `OpenShop`, team `5KB66VZ87Y`) is installed and running on
  the test iPhone, but the device could not be screenshotted from this machine —
  `libimobiledevice` does not see it and `devicectl` has no capture command. The
  Android screenshots stand in for the visual check; the two platforms share all
  JS layout except the tab bar blur and the native splash.
- MetaMask / Trust deep links are unverified — neither wallet is installed on the
  test devices. The `canOpenURL` fallback to QR is verified.
- WalletConnect pairing and deal detail need a second device and a live deal.
- Orientation is locked to portrait. Tablet landscape would need a two-column
  layout for Browse and deal detail; not done.

