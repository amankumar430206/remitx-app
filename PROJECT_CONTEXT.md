# RemitX Mobile — Project Context

> **For Claude:** Read this file first before reading individual source files.
> If the information you need is here, use it directly. If you read a file and
> discover something not captured here, add it to the relevant section before
> ending your turn.

---

## Identity & Phase

- **App:** RemitX — white-label cross-border payment platform (Expo React Native)
- **Current phase:** 12A
- **EAS owner:** `ybrut-softwares`
- **EAS project ID:** `9f8c39f1-38f5-4694-bd47-615128ce5f1d`
- **Deep-link scheme:** `remitx://`
- **Orientation:** portrait only

---

## Stack (exact versions)

| Layer | Package | Version |
|---|---|---|
| Runtime | expo | ~54.0.0 |
| RN | react-native | 0.81.5 |
| React | react | 19.1.0 |
| Navigation | @react-navigation/native + native-stack + bottom-tabs | ^7.0.0 |
| Data fetching | @tanstack/react-query | ^5.62.0 |
| State | zustand | ^4.5.6 |
| HTTP | axios | ^1.7.9 |
| Money | big.js | ^6.2.2 |
| Auth storage | expo-secure-store | ~15.0.8 |
| Biometrics | expo-local-authentication | ~17.0.8 |
| Camera | expo-camera | ~17.0.10 |
| Notifications | expo-notifications | ~0.32.17 |
| Print | expo-print | ~15.0.8 |
| Sharing | expo-sharing | ~14.0.8 |
| Icons | @expo/vector-icons (Ionicons) | ^15.0.3 |
| Gradient | expo-linear-gradient | ~15.0.8 |
| Blur | expo-blur | ~15.0.8 |
| Date picker | @react-native-community/datetimepicker | 8.4.4 |
| TypeScript | typescript | ^5.3.0 |

---

## Absolute Rules

1. Tokens ONLY in `expo-secure-store` — never AsyncStorage
2. Biometric check on every app resume (`background → active`, after 30 s gap)
3. Bottom tabs: Dashboard · Payments · Approve · Accounts · Settings
4. Offline: check NetInfo, block payment initiation, show persistent banner
5. Deep links configured in `app.config.js` (`scheme: remitx`)
6. TypeScript strict — no `any`
7. All API calls via `src/api/client.ts` — no raw fetch/axios elsewhere
8. All data fetching via TanStack Query hooks in `src/hooks/`
9. Zustand stores in `src/stores/` — no local state for server data
10. `useColors()` hook for ALL color access in components — never import palette directly

---

## Directory Map

```
remitx-mobile/
├── App.tsx                        — Root component; providers, nav container, biometric gate
├── index.js                       — Expo entry; patches URL.prototype.protocol for Hermes/Android
├── app.config.js                  — Dynamic Expo config (3 variants: dev/staging/production)
├── eas.json                       — EAS build profiles (development/preview/production)
├── babel.config.js                — babel-preset-expo + module-resolver (@→src) + console strip (prod)
├── assets/
│   ├── icon.png                   — 102 KB (needs expo-optimize compression)
│   ├── splash.png                 — 40 KB
│   └── adaptive-icon.png          — 16 KB
└── src/
    ├── api/
    │   ├── client.ts              — Axios instance, auth headers, silent refresh, dev network logger
    │   ├── auth.ts                — login, refresh, logout, me
    │   ├── accounts.ts            — account list/detail
    │   ├── beneficiaries.ts       — list/create/detail
    │   ├── fx.ts                  — FX rate quotes
    │   ├── kyc.ts                 — KYC status, document submit
    │   ├── notifications.ts       — notification list
    │   ├── payments.ts            — payment list/create/detail/approve
    │   ├── tenants.ts             — tenant theme (branding)
    │   └── admin.ts               — admin endpoints
    ├── components/ui/
    │   ├── AlertDialog.tsx        — Custom alert modal (replace native Alert)
    │   ├── Badge.tsx              — Status/label chip
    │   ├── Button.tsx             — Primary/outline/ghost variants
    │   ├── Card.tsx               — Surface card wrapper
    │   ├── EmptyState.tsx         — Empty list placeholder
    │   ├── Input.tsx              — Themed text input
    │   ├── NetworkBanner.tsx      — Offline warning strip (persistent)
    │   └── ScreenHeader.tsx       — Shared screen top bar
    ├── context/
    │   └── AlertContext.tsx       — AlertProvider + useAlert context
    ├── hooks/
    │   ├── useAlert.ts            — Access AlertContext
    │   ├── useColors.ts           — Active color palette (theme + brand merge)
    │   └── useNetworkStatus.ts    — NetInfo online/offline state
    ├── navigation/
    │   ├── AppTabs.tsx            — Bottom tab navigator (5 tabs)
    │   ├── AuthStack.tsx          — Login → MfaChallenge
    │   ├── PaymentsStack.tsx      — PaymentList → PaymentDetail
    │   └── SettingsStack.tsx      — Profile, KYC, Beneficiaries, AIAssistant, NetworkInspector(dev)
    ├── screens/
    │   ├── Login.tsx
    │   ├── MfaChallenge.tsx
    │   ├── BiometricPrompt.tsx
    │   ├── Notifications.tsx
    │   ├── AIAssistant.tsx
    │   ├── Home/Dashboard.tsx
    │   ├── Accounts/AccountList.tsx
    │   ├── Accounts/AccountDetail.tsx
    │   ├── Approve/ApprovalQueue.tsx
    │   ├── Payments/NewPayment.tsx
    │   ├── Payments/PaymentHistory.tsx
    │   ├── Payments/PaymentDetail.tsx
    │   ├── Settings/Profile.tsx
    │   ├── Kyc/KycStatus.tsx
    │   ├── Kyc/KycDocumentUpload.tsx     — uses expo-camera (CameraView)
    │   ├── Beneficiaries/BeneficiaryList.tsx
    │   ├── Beneficiaries/BeneficiaryNew.tsx
    │   ├── Beneficiaries/BeneficiaryDetail.tsx
    │   ├── Dev/NetworkInspector.tsx      — DEV ONLY; excluded from prod bundle via __DEV__ require
    │   └── placeholders/PlaceholderScreen.tsx
    ├── stores/
    │   ├── authStore.ts           — Auth state; field-split SecureStore adapter (avoids 2048-byte limit)
    │   ├── brandStore.ts          — Tenant branding (primaryColor, tenantName, logoUrl); NOT persisted
    │   ├── themeStore.ts          — ThemeMode (dark/light/system); persisted to SecureStore
    │   └── networkLogStore.ts     — Dev network log entries; powers NetworkInspector
    ├── theme/
    │   ├── palette.ts             — darkColors + lightColors objects; type Colors = typeof darkColors
    │   ├── colors.ts              — Re-exports darkColors as `colors` (for non-component code only)
    │   └── spacing.ts             — spacing, radius, fontSize, screenPadding constants
    └── utils/
        ├── apiError.ts            — Extract error message from Axios error
        ├── color.ts               — lighten, darken, hexToRgba, isValidHex helpers
        ├── format.ts              — Currency/date formatting helpers
        ├── receipt.ts             — HTML receipt generation (uses expo-print + expo-sharing)
        └── wallet.ts              — getWalletTotal: all balances in one currency via Big.js; null if a rate is missing
```

---

## Navigation Structure

```
App.tsx
├── (unauthenticated) AuthStack
│   ├── Login
│   └── MfaChallenge  { challengeToken: string; tenantSlug: string }
│
└── (authenticated) AppTabs
    ├── Dashboard
    ├── Payments → PaymentsStack
    │   ├── PaymentList
    │   └── PaymentDetail  { payment: Payment }
    ├── Approve
    ├── Accounts  (AccountList; AccountDetail navigated internally)
    └── Settings → SettingsStack
        ├── Profile
        ├── KycStatus
        ├── KycDocumentUpload  { docType: string }
        ├── BeneficiaryList
        ├── BeneficiaryNew
        ├── BeneficiaryDetail  { id: string }
        ├── AIAssistant
        └── NetworkInspector  (__DEV__ only)
```

Deep links: `remitx://payments/:id/approve` → Approve tab; `remitx://kyc` → KycStatus

---

## Zustand Stores

### `useAuthStore` — `src/stores/authStore.ts`
Persisted to SecureStore via field-split adapter (key prefix `remitx-auth`). Each field stored separately to avoid the 2 KB SecureStore per-key limit.

| Field | Type | Description |
|---|---|---|
| `user` | `AuthUser \| null` | Logged-in user object |
| `accessToken` | `string \| null` | JWT access token |
| `refreshToken` | `string \| null` | JWT refresh token |
| `tenantSlug` | `string \| null` | Active tenant slug |
| `isAuthenticated` | `boolean` | Auth state flag |
| `_hasHydrated` | `boolean` | Set true after SecureStore rehydration (not persisted) |

Actions: `setAuth`, `updateTokens`, `clearAuth`, `setHasHydrated`

`AuthUser` shape:
```typescript
{ id, email, first_name, last_name, role, tenant_id, status, kyc_status? }
```

### `useThemeStore` — `src/stores/themeStore.ts`
Persisted to SecureStore (key `remitx-theme`).
- `mode: 'dark' | 'light' | 'system'` — default `'dark'`
- `setMode(mode)`

### `useBrandStore` — `src/stores/brandStore.ts`
NOT persisted — re-fetched on every session start from `/tenants/theme`.
- `primaryColor: string | null` — tenant hex colour (overrides palette primary)
- `tenantName: string | null`
- `logoUrl: string | null`
- `setBrand(b)`, `clearBrand()`

### `useNetworkLogStore` — `src/stores/networkLogStore.ts`
Dev-only in-memory log of API calls. Powers NetworkInspector screen.

---

## API Client Pattern

**File:** `src/api/client.ts`

```
BASE_URL = EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1'
timeout  = 15 000 ms

Request interceptor:  injects Authorization: Bearer <token> + X-Tenant-Slug
Refresh interceptor:  on 401, dedupes concurrent refreshes via refreshPromise,
                      calls POST /auth/refresh, retries original request once,
                      calls clearAuth() + clearBrand() on refresh failure
Dev interceptor:      logs all requests/responses to networkLogStore (guarded by __DEV__)
```

All `src/api/*.ts` files use `apiClient` — never raw axios/fetch.

---

## Design System

### Colors (`src/theme/palette.ts`)

**Dark palette** (primary theme):

| Token | Value |
|---|---|
| `bg` | `#0A0E1A` |
| `card` | `#111827` |
| `surface` | `#1C2333` |
| `surfaceAlt` | `#242D40` |
| `border` | `#1F2937` |
| `borderLight` | `#2D3748` |
| `primary` | `#6366F1` |
| `primaryDark` | `#4F46E5` |
| `primaryLight` | `#818CF8` |
| `primaryFaded` | `rgba(99,102,241,0.15)` |
| `success` | `#10B981` |
| `warning` | `#F59E0B` |
| `danger` | `#EF4444` |
| `info` | `#3B82F6` |
| `textPrimary` | `#F9FAFB` |
| `textSecondary` | `#D1D5DB` |
| `textMuted` | `#9CA3AF` |
| `textDisabled` | `#4B5563` |

Light palette uses same token names; semantic colors (primary/success/warning/danger/info) are identical.

**Usage:** `useColors()` hook in components; `colors` static export from `src/theme/colors.ts` only in non-component code (e.g. `StyleSheet.create` at module level, receipt HTML).

### Spacing (`src/theme/spacing.ts`)

```typescript
spacing  = { xs:4, sm:8, md:12, base:16, lg:20, xl:24, '2xl':32, '3xl':48, '4xl':64 }
radius   = { sm:6, md:10, lg:14, xl:20, full:9999 }
fontSize = { xs:11, sm:13, md:15, base:16, lg:18, xl:22, '2xl':26, '3xl':32 }
screenPadding = 12  // spacing.md
```

---

## App Config Variants (`app.config.js`)

| `EXPO_PUBLIC_ENV` | App name | Bundle ID (iOS) | Package (Android) |
|---|---|---|---|
| `development` | RemitX (Dev) | `com.remitx.mobile.dev` | `com.remitx.mobile.dev` |
| `staging` | RemitX (Preview) | `com.remitx.mobile.preview` | `com.remitx.mobile.preview` |
| `production` | RemitX | `com.remitx.mobile` | `com.remitx.mobile` |

Key config applied:
- `jsEngine: 'hermes'` — top-level (both platforms)
- `android.enableProguardInRelease: true` — R8 minification on production
- `assetBundlePatterns: ['assets/**']` — only bundle the assets/ folder

---

## EAS Build Profiles (`eas.json`)

| Profile | Distribution | Android type | iOS | Channel | ENV |
|---|---|---|---|---|---|
| `development` | internal | apk | simulator | — | development |
| `preview` | internal | apk | device | preview | staging |
| `production` | store | app-bundle | Release | production | production |

Build script: `node scripts/build.js <profile> <platform>`

---

## Biometric Gate Logic (`App.tsx`)

- AppState listener fires on `background/inactive → active`
- If `isAuthenticated` AND time backgrounded ≥ 30 s → show `BiometricPrompt`
- `expo-local-authentication` is dynamically imported (`import()`) to avoid startup crash
- `BiometricPrompt` success → resume; fallback → `clearAuth()` (forces re-login)

---

## Key Gotchas

- **URL.prototype.protocol patch** in `index.js` — Expo SDK 54 + Hermes on Android crashes without it; the no-op setter prevents the getter-only property error in `expo-asset`
- **SecureStore 2 KB limit** — `authStore` splits each field into its own SecureStore key under the prefix `remitx-auth__<field>`
- **`useColors()` not `colors`** — components must use the hook so theme/brand changes re-render; direct palette import is for StyleSheet/static contexts only
- **`NetworkInspector` excluded from prod** — imported via conditional `require()` inside `__DEV__` block in `SettingsStack.tsx`; Metro dead-code-eliminates it in production
- **`brandStore` not persisted** — by design; re-fetched on every session start so tenant branding changes are always fresh

---

## Pending / Known TODOs

- Web and API changes to bring into mobile are tracked in `MOBILE_CHANGES.md`; start there
- `assets/icon.png` is 102 KB — run `npx expo-optimize` to compress (~50–70% savings)
- Phase 12A screens to be built (see `../02_PHASES.md` Phase 12A spec)
