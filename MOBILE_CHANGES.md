# Mobile changes

The running list of web and API changes that affect remitx-mobile. Use it to start work directly, and as the record of what was done, skipped and why.

Read `PROJECT_CONTEXT.md` first for the app's structure and rules, then pick the first entry marked **To do**.

## Keeping this up to date

- When a web or API change affects mobile, add an entry with the next number. Never reuse or renumber IDs.
- When work is finished, set the status to **Done** with the date and commit, and leave the entry in place.
- If mobile should not follow a change, move it to "Not needed on mobile" with the reason.
- Line numbers were correct at mobile commit `66241bc`. Search for the named function if they have moved.
- API contracts live in `../apischema.md`. If an entry disagrees with it, `apischema.md` wins.

## Status

| ID | Change | Type | Status | Added |
|---|---|---|---|---|
| M-01 | Correct the total balance on Accounts | Bug | Done 2026-12-29, `7336dae` | 2026-12-29 |
| M-02 | Wallet on Dashboard, simple list on Accounts | UI | To do | 2026-12-29 |
| M-03 | Counts strip on Dashboard and Accounts | UI | To do | 2026-12-29 |
| M-04 | One shared screen header | UI | To do | 2026-12-29 |
| M-05 | Inter as the app font | UI | To do, after M-04 | 2026-12-29 |
| M-06 | Review and manual-processing statuses shown and counted correctly | Bug | Done 2026-12-29, `2ad40bc` | 2026-12-29 |

Suggested order: M-02, M-03, M-04, M-05. M-05 touches every file with text, so doing it last avoids conflicts.

---

## M-01 Correct the total balance on Accounts

**Problem.** `src/screens/Accounts/AccountList.tsx:100` adds every balance together whatever its currency, and line 115 shows the result with a `$`. 100 USD plus 100 INR shows as $200. It also uses `parseFloat` for money.

**Do this**
1. `npm install big.js` and `npm install -D @types/big.js`.
2. Create `src/utils/wallet.ts` with `getWalletTotal(accounts, rates)`, ported from `../remitx-web/src/lib/wallet.ts`. The mobile `Account` and `FxRate` types already have the fields it needs.
3. In `AccountList.tsx`, fetch rates with the same query as `Dashboard.tsx:195` (`['fx-rates']`, `fxApi.getRates()`) so the cache is shared.
4. Replace `totalUsd` with the result.

**Rules to keep**
- All accounts in one currency: show that currency, no conversion.
- Mixed currencies: convert to USD at `midRate`, trying the direct pair and then the inverse. Label it "Estimated total balance".
- A needed rate is missing: the function returns `null`; show "—", never a partial sum.

**Done when** mixed currencies show a converted, labelled total; one currency shows its own code; and missing rates show "—".

**What was done.** `src/utils/wallet.ts` added and used in `AccountList.tsx`; refreshing also refetches rates. `GET /fx/rates` returns `{ rates, provider }`, but mobile still read it as a plain array, so `src/api/fx.ts` and the Dashboard query were corrected. This also brings back the Dashboard's "Live rates" row, which had been hidden. Not yet seen on a device.

---

## M-02 Wallet on Dashboard, simple list on Accounts

**Web change.** Account cards sit in a wallet: coloured cards tucked into a pocket that shows the total. See `../remitx-web/src/components/ui/organisms/Wallet.tsx` (its phone layout is the one to follow). The web Accounts page is different: a counts strip above a plain list of accounts, see `AccountsTable` in `../remitx-web/src/pages/AccountList.tsx`.

**Mobile today.** `Home/Dashboard.tsx` has a sideways-scrolling row of cards and `Accounts/AccountList.tsx` a vertical list. Each has its own copy of `CARD_GRADIENTS`, `cardGradient` and `AccountCard`.

**Do this**
1. Create `src/components/ui/Wallet.tsx` for the Dashboard. Move the gradients into `src/utils/wallet.ts` and delete both copies.
2. Stack cards vertically so each later card shows only its top strip: currency, masked number, balance. Web uses 144px cards overlapped by 84px, with the pocket covering the last 48px.
3. Show at most 4 cards, then "View all N accounts", which opens the Accounts tab.
4. On Accounts, replace the large cards with compact rows, one per account: currency, masked number, status, balance. Tapping a row opens the account as it does today.
5. The pocket shows the total from M-01 and "N accounts in N currencies".
6. On wallet cards, show the status in place of the number when an account is not active.
7. Port `maskNumber` too: short internal references show whole, real account numbers only their last 4 digits.

**States to cover:** loading (a placeholder, never "No accounts"), failed with retry, no accounts, 1 account, more than 4, both themes.

**Done when** the Dashboard shows the wallet, Accounts shows compact rows, neither file has its own gradients, and tapping still opens what it opens today.

---

## M-03 Counts strip

**Web change.** Large stat cards were replaced by one slim row of number and label. See `../remitx-web/src/components/ui/organisms/StatStrip.tsx`.

**Do this**
1. Create `src/components/ui/StatStrip.tsx`: 2 × 2 grid, 48px cells, number then label, optional `onPress`, warning colour for items needing attention.
2. Accounts: Total balance (from M-01; "Est. total" when converted), Accounts, Active, Currencies. This replaces the total and the "x of y active" text in the header.
3. Dashboard: Active accounts, Pending approvals, Payments today, Currencies. Pending approvals opens the Approve tab and uses the same query as `ApprovalQueue.tsx` (`['approval-queue']`), so the two always match.
4. Payments today counts only the payments loaded. If all of them are from today, add a "+" (mobile loads 5).
5. Show "—" while loading, not 0.

**Done when** the counts match the lists they describe.

---

## M-04 One shared screen header

**Web change.** Every page uses one header: title, one-line subtitle, actions on the right, status beside the title.

**Mobile today.** `src/components/ui/ScreenHeader.tsx` exists, but only `NewPayment.tsx` uses it. The other screens build their own, with titles varying between `fontSize.base`, `lg` and `xl`.

**Do this**
1. Extend `ScreenHeader`: optional `badge` beside the title; `accessibilityLabel="Back"` and a 44px touch area on the back button; long titles shortened instead of pushing the actions off screen.
2. Use one title style everywhere: `fontSize.xl`, weight 800, which most screens already use.
3. Replace the hand-built headers in:
   - `Accounts/AccountList.tsx`, `Accounts/AccountDetail.tsx`
   - `Approve/ApprovalQueue.tsx`
   - `Payments/PaymentHistory.tsx`, `Payments/PaymentDetail.tsx`
   - `Beneficiaries/BeneficiaryList.tsx`, `BeneficiaryNew.tsx`, `BeneficiaryDetail.tsx` (two places)
   - `Kyc/KycStatus.tsx`, `Kyc/KycDocumentUpload.tsx` (two places)
   - `Settings/Profile.tsx`, `Notifications.tsx`, `AIAssistant.tsx`
4. Give each a one-line subtitle. Reuse the web wording: `grep -rn "description=" ../remitx-web/src/pages`.

**Leave alone:** the Dashboard greeting header and the dev-only Network Inspector. Do not add breadcrumbs; the back button does that job on a phone.

**Done when** no listed screen has its own header styles.

---

## M-05 Inter as the app font

**Web change.** Inter is bundled and is the default font.

**Mobile today.** No font is loaded, so the app uses the system font.

**Do this**
1. `npx expo install expo-font @expo-google-fonts/inter`.
2. Load weights 400, 500, 600, 700, 800 and 900 in `App.tsx` (all are in use). Wait for them before showing the app, but continue with the system font if loading fails.
3. Add `src/components/ui/Text.tsx`, a wrapper that turns `fontWeight` into the matching family (`700` becomes `Inter_700Bold`) and clears `fontWeight`. Custom fonts on Android do not pick a weight from `fontWeight` alone.
4. Swap the `Text` import in the files that use it (27 at the time of writing). Give `TextInput` the regular family in `Input.tsx` and the six screens that use it directly.
5. Set `fontFamily` in `tabBarLabelStyle` in `AppTabs.tsx`.

**Leave alone:** styles that set a monospace font, and the receipt HTML in `utils/receipt.ts`.

**Watch for:** Inter is wider than the system font on some devices. Check the tab labels, buttons and payment amounts on a small phone.

**Done when** all weights show correctly on a real Android device and on iOS.

---

## M-06 Review and manual-processing statuses shown and counted correctly

**Problem.** `statusColor` in `src/utils/format.ts` has no case for `pending_compliance` or `pending_manual_processing`, so both show in neutral grey. On web both are amber, labelled "Compliance Review" and "Manual Processing" (`../remitx-web/src/components/ui/molecules/StatusBadge.tsx`).

`Payments/PaymentHistory.tsx` also leaves both out of its Pending count (line 179) and Pending filter (line 170), so those payments are missing from the totals.

**Do this**
1. Add both statuses beside `pending_approval` in `statusColor`.
2. Give them the web labels in `statusLabel`.
3. Add both to the Pending count and filter in `PaymentHistory.tsx`.

**Done when** a payment in compliance review shows amber in the list and on its detail screen, and is counted under Pending.

**What was done.** As above. The Pending filter chip now requests all three waiting statuses and merges them, because the API accepts one status at a time. The receipt uses the same labels and colours. Not yet seen on a device.

---

## API changes: nothing left to do

| Date | Change | Effect on mobile |
|---|---|---|
| 2026-12-29 | `X-Tenant-Slug` is optional on `/auth/login`, `/auth/mfa/challenge` and `/auth/password/reset-request` | None. Mobile sends it, which limits login to that workspace as before |
| 2026-12-29 | Login and MFA challenge responses also return `tenantSlug` | Safe to ignore |
| 2026-12-29 | Login can answer 409 `WORKSPACE_REQUIRED` when several workspaces match | Cannot happen while mobile sends the header |
| Earlier | `GET /fx/rates` returns `{ rates, provider }` instead of an array | Fixed as part of M-01 |
| 2026-12-28 | `network:view` removed from the permission catalog | None. Mobile never used it |

## Not needed on mobile

| Date | Web change | Why |
|---|---|---|
| 2026-12-29 | Login without a workspace field | **Decided by the owner: leave mobile login as is.** The field stays behind "Show workspace" |
| 2026-12-28 | Bottom tab bar instead of a hamburger menu | Mobile already has one |
| 2026-12-28 | Sub navbar, sticky navigation, shared page width | Desktop layout only |
| 2026-12-28 | Notifications removed from the Dashboard | Mobile already shows them only behind the bell |
| 2026-12-28 | Network page removed from navigation | Mobile has no such page |
| 2026-12-29 | Tenants page counts and filters | Mobile has no tenant administration |

---

## Checks before marking anything Done

- `npx tsc --noEmit` shows no new errors.
- Looked at on a device or emulator in both themes, with no items, one item and many.
- Colours come from `useColors()`; API calls go through `src/api/`.
- `PROJECT_CONTEXT.md` updated if files or patterns changed.

## M-07 Remove the combined balance total

**Web change / Problem.** The web wallet and accounts stats no longer add balances of different currencies into one total.
**Mobile today.** `src/screens/Accounts/AccountList.tsx` shows a "Total balance" / "Estimated total balance" from `getWalletTotal` (`src/utils/wallet.ts`).
**Do this.** 1. Remove the total block from `AccountList.tsx`. 2. Delete `getWalletTotal` and the FX rates call if nothing else uses them.
**Leave alone.** The balance on each account.
**Done when.** No screen shows one figure summed across accounts.

## Note: paid account opening (2026-12-29)

Web and API now collect account fees by receipt upload (`/account-requests` in `apischema.md`). The mobile app does not create accounts today, so nothing breaks. If it gains that, it must handle `402 PAYMENT_REQUIRED` from `POST /accounts`.

## Entry template

```markdown
## M-XX Short name

**Web change / Problem.** What changed or is wrong, and where (file and line).
**Mobile today.** What the app does now.
**Do this.** Numbered steps with file names.
**Leave alone.** Anything nearby that should not change.
**Done when.** What you can see or measure.
```

## Note: client branding (2026-12-31)

No mobile change required. `GET /tenants/theme` now also returns `brandCode`, and an unbranded client's `tenantName`
is its own name. Branding the mobile login screen by client code is not built.

## M-08 Save send-payment drafts

Web now saves an unfinished payment as a draft. Mobile (`src/screens/Payments/NewPayment.tsx`) does not.
Use `PUT/GET/DELETE /payments/drafts/:id` (see `apischema.md`), with a client-generated UUID, and send
that UUID as `Idempotency-Key` on submit so the server removes the draft. Rates are not stored: refetch on resume.
The list also holds web's on-behalf and scheduled drafts: show only `kind: "send"`. A mobile scheduled form
can use `kind: "scheduled"` and pass `draftId` to `POST /scheduled-payments`.

## AI assistant off by default (2026-12-31)
- Web hides the assistant unless the `ai_assistant` flag is on. Mobile now does the same: Profile shows the Tools section only when `GET /tenants/feature-flags` returns `ai_assistant: true`.
