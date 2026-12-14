# Wirex Mobile SDK — React Native example

One app that exercises **every surface** of `@wirexapp/mobile-sdk` — card **Reveal**, card **Collect**,
the **3DS** step-up and **Wallet** top-up (Apple Pay / Google Pay, token mode) — against **any
partner's data**. Nothing is hard-coded: a **Config screen** lets you type the integration parameters and
credentials into the running build, and every screen reads them live.

## Install

The app depends on the published package `@wirexapp/mobile-sdk`:

```sh
npm install
npm run start           # Metro
npm run ios             # or: npm run android
```

`@wirexapp/mobile-sdk` installs from the public npm registry; its native iOS pod (`WirexMobileSDK`) and
Android artifact (`com.wirexapp.baas:mobile-sdk`) are resolved automatically by autolinking from
CocoaPods and Maven Central.

## Use it

1. Open the app. It starts on a list of its screens in three groups: Setup, Cards, and Trade and Crypto.
2. Open **Config** and type the values for the surface you want to test (see the table below, and
   `../PARTNER-CONFIG.md` for the full contract). Secrets (bearer, step-up token, checkout token) are held
   in memory only.
3. Go back to the list (the ‹ in the header, or Android's Back) and open **Reveal / Collect / 3DS /
   Wallet**. Each screen reads the config live, so a re-pasted value takes effect on the next action — no
   rebuild. A screen keeps its state after a return to the list, until the app quits.

| Surface | Fill in on Config |
|---|---|
| Reveal | environment, chainId, bearer, step-up action token, cardId |
| Collect | environment, chainId, bearer |
| 3DS | environment; then paste a top-up orchestrator URL on the 3DS screen |
| Wallet | environment, chainId, bearer, provider, amount/currency; a token mode checkout token; a return URL for the Custom Tab |

## Trade: a test trade

The **Trade** screen runs a real stock or coin trade. A full trade runs on `production` only, with small
real amounts, and the screen refuses a trade worth more than 10 USD there. On Arc the SDK reads Circle's fee again
when it funds a buy, up to 5 USDC, so the cap counts that largest fee: a production buy on Arc is at most 5 USD.

1. **Fill in the Config screen:** `environment`, `chainId`, `companyId`, `baasApiUrl` (the BaaS API host,
   without `/api`) and `ownerKey`, the test user's key exported from the company's web app.
   - The key stays in memory only. A seed link can fill every field but `ownerKey`.
   - A change on the Config screen builds a new `Trade` and `Crypto`. A call that still runs keeps the bearer, the
     host and the key it started with.
   - With no `bearer`, the app gets one from the key through `POST /api/v1/user/authorize`, on
     `baasApiUrl`, which must be set. A pasted `bearer` wins.
   - With a `bearer` and no `ownerKey`, the Trade and Crypto screens read only. They read the account, the
     catalog, a quote, the open orders, the balances, the pending sends and the deposit addresses. The
     example refuses the set-up, `Execute`, `Send` and `Resume` before it asks the SDK. It takes the
     owner's address and the chain from the bearer's claims, so `chainId` can stay empty. It never shows
     the token.
   - `Read account` also draws the investment account as bars of USD value: each holding, largest
     first, then the cash.
   - `Load catalog` also shows each symbol's price in USD and its 24-hour change, with a filter for
     stocks and coins. A tap on a symbol fills the quote and draws its 30-day chart under its row. These
     numbers come from the BaaS API with the same bearer, not from the SDK: `/api/v1/rates` for Wirex's
     price, `/api/v1/config/tokens` on Base for the asset each token follows, and `/api/v1/markets/...`
     (in CoinMarketCap's format, at most 100 symbols a request) for the change and the closes.
2. Open **Trade** and follow the panels top to bottom: read or set up the account, load the catalog (a
   tap fills the quote), get a quote, execute, and resume an open order after killing the app.

## Crypto: a test send

The **Crypto** screen sends from the same account, with the same config and key as Trade.
On `production` it refuses a send worth more than 10 USD: USDC, USDT and WUSD count at face value,
EURC and WEUR at ×1.25, and any other token is refused. The cap is checked on the typed amount, and
again at `Send` and `Resume` on what the quote makes leave, valued on fresh balances.

1. **Balances:** `Read balances` lists the main account's tokens.
2. **Send:** pick the network, type the token, the recipient and the amount that arrives, and
   optionally force a provider. `Get quote` shows the rail, the fee, what arrives and what leaves.
   `Send` runs the request and the execute, with a steps table. `Check delivery` shows for a send to
   another network.
3. **Pending:** `Load pending` lists the requests that have not run. A row resumes only with the quote
   this run made for it, matched by `requestHash`. Quotes live in memory only: after the app is killed,
   a row shows "no quote held for this send" and expires by itself.
4. **Deposit:** pick a family, then `Get deposit address`, which shows the address, its networks and
   each token's limits.

## How a partner integrates

The example is deliberately thin — the integration is three steps, the same on every platform:

1. `WirexReveal.configure({ environment, chainId, credentials })` (and `WirexCollect`, `WirexThreeDS`,
   the wallet view) — once.
2. Implement the **credential provider** (`exampleConfig.ts` shows the shape): `getAccessToken` (a Wirex
   bearer), `getActionToken(scope)` (the user's wallet signature for card data / PIN), and the identity.
3. Render the surface's component.

See `../PARTNER-CONFIG.md` for exactly what each surface needs and who supplies it.

## Files

| File | What |
|---|---|
| `exampleConfig.ts` | the runtime config model + the credential provider that reads it |
| `ConfigScreen.tsx` | the Config (debug) screen — the form |
| `RevealScreen` / `CollectScreen` / `ThreeDSScreen` / `WalletScreen` / `TradeScreen` / `CryptoScreen` | one surface each |
| `cryptoGuards.ts` | the Crypto screen's 10 USD cap on `production` |
| `cryptoSdk.ts` | the one `Crypto` built from the Config screen, keyed like `Trade` |
| `cryptoView.ts` | the Crypto hints, the held quotes and the step log line |
| `testSigner.ts` | **testing only**: signs with the test user's key (`@noble/secp256k1`) |
| `keyLogin.ts` | **testing only**: the bearer from the key, through the wallet-signature login |
| `tradeGuards.ts` | the 10 USD cap on `production` |
| `tradeSdk.ts` | the one `Trade` built from the Config screen, with the test signer and the bearer |
| `tradeIdentity.ts` | who the screens act as: the key signs; a pasted bearer alone reads, as its owner |
| `HoldingsChart.tsx` | the investment account as bars of USD value |
| `marketData.ts`, `PriceChart.tsx` | the catalog's prices, the change and the 30-day chart, from the BaaS API |
| `tradeView.ts` | the error line, the step log line and the screen's number formatting |
| `App.tsx` | the list of screens, the header and Back |
| `../PARTNER-CONFIG.md` | the field contract (shared by the iOS / Android / Flutter examples) |
