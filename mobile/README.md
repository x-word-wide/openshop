# OpenShop Mobile

Escrow-protected commerce, in a Starlink-shaped shell. Five tabs, one hero
object per screen, state colour used only as dots and glyphs, and a slide for
every irreversible money action.

## Stack

| | |
|---|---|
| Runtime | Expo SDK 58 · React Native · Expo Router |
| Styling | NativeWind for layout, design tokens for colour and type |
| Icons | `phosphor-react-native` |
| Chain | `viem` on Base Sepolia |
| Signing | Passkey / MetaMask / Trust Wallet / WalletConnect |
| Native modules | `expo-secure-store`, `expo-local-authentication`, `expo-blur`, `expo-haptics`, `expo-splash-screen`, `expo-system-ui` |

Expo Go cannot run this app — the native modules need a development build.

## Layout

```
src/
  app/
    _layout.tsx           # WalletProvider + SignInSheet + Stack
    (tabs)/
      _layout.tsx         # 5 tabs, custom TabBar
      index.tsx           # Deals — money ring, state line, activity
      browse.tsx          # Browse — product grid, sort sheet
      foodbarn.tsx        # FoodBarn — pot ring, contribute, slot market
      stake.tsx           # Stake — positions, markets
      account.tsx         # Account — identity, settings, OpenCode agent
    deal/[id].tsx         # Deal detail — segmented money bar, slide to release
    foodbarn/market.tsx   # Food slot trading
    account/agent.tsx     # Built-in OpenCode agent
  components/
    MoneyRing.tsx         # Concentric ring, the Home / FoodBarn hero
    ProductHero.tsx       # Tinted product tile
    SlideToConfirm.tsx    # Full-width slide for irreversible actions
    SignInSheet.tsx       # Passkey → MetaMask → Trust → WalletConnect
    TabBar.tsx            # iOS blur, Android scrim, white active state
    ui/                   # Row, Money, StatusDot, Sheet, Skeleton, EmptyState…
  lib/
    layout.ts             # Single responsive contract (see below)
    design-tokens.ts      # Dark + light palettes, type scale, spacing
    theme.ts              # usePalette() / useIsDark() — the only way to read colour
    wallet.tsx            # Auth adapter layer
    chain.ts              # Public client + local (passkey) wallet client
    escrow.ts, foodbarn.ts# Contract reads and writes
```

## Responsive contract

Everything geometric comes from `useLayout()` in `src/lib/layout.ts`. Do not
hard-code a gutter, a ring size or a grid cell.

| Token | Phone (small) | Phone | Tablet |
|---|---|---|---|
| gutter | 16 | 20 | 32 |
| type scale | 0.94 | 1.0 | 1.06 |
| readable column | full | full | 760pt, centred |
| ring | ≤ 0.34 × height | | ≤ 360 |
| grid columns | 2 | 2 | 3 |

Verified at 360×640, 412×915 and 853×1067.

## Design rules

1. Canvas `#08090A` (dark) / `#F6F7F8` (light). No card borders — elevation is a
   2–3 RGB step, and in light mode surfaces lift *towards white*.
2. One hero object per screen; no screen has two focal points.
3. Exactly one 40pt display number per screen.
4. Accent on actions only; the active tab is `ink`, not accent.
5. State colour (`healthy`, `action`, `danger`) appears only as a dot, glyph or
   bar segment — never as a filled card.
6. Money is compact and tabular: `₦45,000`, `₦1.25m`.
7. Irreversible money actions are full-width slides with haptics.
8. Sheets: 28pt radius, grabber, scrim, safe-area footer, 82% of window height.

## Theming

Two palettes, one shape, in `src/lib/design-tokens.ts`. Read colour through
`usePalette()` (or `useIsDark()` when a decision — not just a value — depends on
the mode):

```tsx
const palette = usePalette();
<View style={{ backgroundColor: palette.surface }} />
```

`useColorScheme()` drives it, so a system appearance change repaints the tree.
There is deliberately **no** exported `palette` constant: a module-level object
cannot react, and it is how apps end up with one white card on a black screen.
For the same reason `tailwind.config.js` holds geometry only — colour classes
like `bg-surface` would be frozen at build time.

Light is designed rather than inverted:

| Token | Dark | Light | Why |
|---|---|---|---|
| canvas | `#08090A` | `#F6F7F8` | near-white, slightly cool — pure white is harsh |
| surface | `#111214` | `#FFFFFF` | cards lift *up* in light, *down* in dark |
| accent | `#4C8DFF` | `#2F6FE4` | darkened to clear 4.5:1 on a light canvas |
| accentInk | `#04070D` | `#FFFFFF` | text on the accent must flip |
| healthy | `#2BD576` | `#0F8A4C` | saturated green disappears on white |
| action | `#FFB020` | `#B06A00` | same |
| danger | `#FF5C57` | `#C43B34` | same |
| overlay | 66% black | 34% black | a dark scrim over white reads as a hole |

Platform chrome follows automatically: `StatusBar` style flips, the tab bar
blur tint swaps (`dark`/`light`) with its scrim, `SystemUI.setBackgroundColorAsync`
paints the native window behind the React root, and the splash screen ships
light and dark assets (`splash-icon.png` / `splash-icon-dark.png`).


## Auth

Passkey first, wallets second, WalletConnect last.

1. **Passkey** — a P-256 key in `expo-secure-store`, gated by
   `expo-local-authentication` (Face ID / fingerprint / device passcode).
   Phase A: the key signs locally. Phase B (a real WebAuthn smart account) is
   blocked on deploying the factory and paymaster plus an ERC-4337 bundler.
2. **MetaMask** — WalletConnect pairing URI through `metamask://wc?uri=`,
   falling back to `https://metamask.app.link/wc?uri=`.
3. **Trust Wallet** — `trust://wc?uri=` / `https://link.trustwallet.com/wc?uri=`.
4. **WalletConnect** — QR in our own sheet via `@walletconnect/universal-provider`.

`plugins/withWalletQueries.js` declares MetaMask and Trust in `<queries>`.
Without it, Android 11+ makes `Linking.canOpenURL("metamask://…")` return
`false` and the branded buttons silently fall back to the QR.

## Run

```bash
cd mobile
npm install --legacy-peer-deps     # WalletConnect peer ranges conflict
npx expo run:android               # or: run:ios
```

`android/local.properties` must contain `sdk.dir=/Users/<you>/Library/Android/sdk`
for Gradle, and `app.json` must carry `ios.appleTeamId` for device builds —
prebuild wipes `DEVELOPMENT_TEAM` from the pbxproj.

`ios/` and `android/` are generated (CNG) and gitignored; configure native
behaviour in `app.json` and plugins, never by hand.

## Truth on screen

- **Deal detail** — real escrow reads (`fundedAmountOf`, `releasedAmountOf`,
  `statusOf`); release via slide, dispute via text link.
- **FoodBarn** — balance, shared pot progress, contribute, circle join/settle,
  slot trading (list / bid / accept / decline / freeze).
- **Account** — sign-in methods, OpenCode agent sign-link verify and `createAgreement`.
- **Home** — indexer wallet snapshot (balances + activity) when connected.

Still synthetic: the Browse product grid and the Stake market list. Both are
waiting on indexer endpoints, not on design.

## Not built yet

1. Browse and Stake fed by the indexer.
2. Passkey Phase B — a real WebAuthn P-256 smart account.
3. Rental / swap / task deal kinds.
4. Push notifications on deal state change.
5. EAS production builds.

## Verify

```bash
npx tsc --noEmit
npx expo lint
npx expo export --platform ios   # catches bundling errors
```

Full design and auth rationale: [`DESIGN-AND-AUTH-PLAN.md`](./DESIGN-AND-AUTH-PLAN.md).
