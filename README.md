# CoinMeow

**A portfolio you can pet.** [Open CoinMeow](https://coinmeow.app/) in a phone or desktop browser. No account, wallet, or API key required to play.

**SOL is asleep. Is the whole market tired?** Each coin you follow becomes a cat. Its posture reflects its day, and its tail traces the week. Tap the cat for the numbers, then open **Pulse** to see whether the rest of your list moved with it.

**New in Worlds** · Take SOL to Snowbell Peak. Pet your cat under the northern lights, tap the price to switch cats, then move your whole watchlist to Coral Cove. All eight worlds are free.

<p align="center">
  <a href="readme/solana.jpg"><img src="readme/solana.jpg" width="24%" alt="SOL closes its eyes above its one-day chart"></a>
  <a href="readme/pulse.jpg"><img src="readme/pulse.jpg" width="24%" alt="Pulse compares SOL, ETH and BTC over seven days"></a>
  <a href="readme/papers.jpg"><img src="readme/papers.jpg" width="24%" alt="WIF Papers shows holder concentration and liquidity"></a>
  <a href="readme/worlds.jpg"><img src="readme/worlds.jpg" width="24%" alt="SOL at Snowbell Peak with its price, daily move, weekly line and the Worlds picker"></a>
</p>

Captured in CoinMeow on 13 December 2026 (SOL, Pulse and WIF Papers) and 14 December (Worlds). Powered by [Coingecko API](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com/).

## A minute in the room

1. Tap SOL and hold a finger on its cat. Drag across the chart to inspect a price at a specific time.
2. Open **Pulse** and switch between **24h**, **7d** and **30d**. Compare the movers with BTC, then tap a row to see the underlying chart.
3. In **Search**, type `wif`. Open the Solana token and look at **Papers**. Check the share held by the ten largest wallets, mint permissions and available liquidity. A missing check means the source didn't answer it.
4. Tap **Watch** to follow a price. To take a coin off the list, swipe left, then tap **Remove**. A connected wallet offers **Hide**, which affects only the display.
5. Pet a cat to earn hearts and fill the room with toys. Hearts are game points. CoinMeow has no token.
6. Tap **Worlds** under **Treat**. Swipe through the scenes and try **Open pearl** in Coral Cove. Tap the camera to make a postcard with the coin’s quote. It leaves out balances and account details. **Use Coral Cove** moves your room, **×** cancels the preview and **Home** takes you back indoors.

## Run locally

This Consumer Apps repository includes the market server, network and wallet adapters, market interpretation, Pulse, calendar, room backup, optional sign-in and offline tests. The [local adapter](ui.mjs) loads the released browser client and assets from **coinmeow.app**. The 3D renderer, game art sources and studio build tools are maintained separately. The local server runs the API code in this repository. The browser runs the hosted client build, so local edits to the included browser modules can be tested with the checks below.

Use Node.js 22.4 or newer, an internet connection, a browser with WebGL 2 and a paid [CoinGecko API key](https://www.coingecko.com/en/api) with access to the endpoints you want to use. No package installation is required.

```sh
git clone https://github.com/zacdoteth/coinmeow.git
cd coinmeow
cp .env.example .env
```

Set `COINGECKO_API_KEY` in the local `.env` file, keep it out of Git, then run

```sh
node --env-file=.env server.mjs
```

Open [127.0.0.1:8790](http://127.0.0.1:8790/). The server listens on loopback and uses your key for market requests. [Health](http://127.0.0.1:8790/api/health) checks the provider connection. The [live app](https://coinmeow.app/) is available without local setup.

## How CoinGecko API is used

- [The server](server.mjs) requests quotes through [yamori.mjs](yamori.mjs), which caches requests and keeps the API key out of the browser. `/coins/markets` supplies the daily move that shapes [each cat’s pose](ketto.js), the seven-day prices drawn as its tail and the returns used by [Pulse](nikki.js).
- Worlds reuses the price, 24-hour move and available seven-day history for the selected cat. Exploring a different scene uses the same market feed.
- Pulse compares **24h, 7d or 30d** returns with Bitcoin where available. Any balance change here uses today’s quantities over the selected period. Purchases and sales during that period can make actual gains differ.
- `/coins/{id}/market_chart` and on-chain price candles supply the charts. [The stream relay](nagare.mjs) passes price updates and supported Solana pool trades to the browser. Quotes also refresh by polling.

## How Solana is used

**Check a token without a wallet.** Search by name or paste a Solana mint address. Under `/onchain/networks/solana`, `tokens/{mint}/info` and `tokens/{mint}` supply available holder, mint, freeze and liquidity facts. Tap a Papers row for its source. A visiting cat comes from `trending_pools`. Open its Papers before deciding whether to follow it.

**Follow a public address.** Select **Get started → Wallet** or **You → Add wallet**. Paste a public Solana, Ethereum or Bitcoin address, enter an ENS name ending in .eth, or connect Phantom. In Coins, the filter above the portraits folds balances below $1 on this device. It keeps the total and your list of cats intact. To play without a wallet, tap **Choose coins**. For Solana wallets the server sends the public address to CoinGecko’s `/onchain/wallets/{address}/balances` and `/pnl` endpoints for holdings and available cost data. **You → Manage cats** controls which holdings appear in Coins and Pulse. The wallet total can include hidden holdings. Tracking is read-only. Watching a coin or recording an entry locally never places an order.

Ethereum addresses also use CoinGecko. Bitcoin tracking uses [Blockstream Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) for the confirmed balance of one address and CoinGecko for prices.

## What we built since 1 December 2026

CoinMeow is a standalone ZCADE app. We adapted our studio’s WebGL renderer, cat models and wallet connector from the December arcade work. Starting **9 December**, we built the portfolio server, watchlist, interactive room, Solana token checks, alerts, daily gifts and Pulse. CoinMeow runs independently of the arcade.

On **14 December** we released Worlds. The eight scenes share the player’s existing cats, coin quotes and heart progress. The scene choice stays on this device. The browser loads the extra scenery when you visit a world or return to a saved one.

## What stays on this device

Guest play saves progress in your browser. Alerts run while CoinMeow is open. Open **Game backup** in **You** to take hearts, stamps and rewards to another device. For guests, it’s under the settings gear. Select **Use a file** to download a copy or preview a restore. The file controls appear directly when sign-in is unavailable. The [game backup](passport.js) excludes wallet addresses, watchlists, balances, trades and alerts.

### Optional account saves

Choose Google, X or email in **Get started** or **You**. On the hosted app, hearts, stamps and gifts sync automatically. Look for **Saved** and use the same account on your next device. The game can retry offline changes when you reconnect. **Review save** means two histories could not be combined safely. Signing out keeps each player's local cache separate from guest play.

[The account API](identity/cloud.mjs) verifies the Privy access token. The first authenticated game request imports any old Privy backup into [PostgreSQL](identity/store.mjs). A conditional update checks the previous revision inside Postgres so a stale tab cannot overwrite another device. The database uses an opaque player ID and accepts a strictly validated game record. It receives no portfolio or wallet data. The points are for play only.

Set a Neon Postgres `DATABASE_URL` in your server environment and run `node identity/migrate.mjs` once. Use a separate test database in development. Without this variable local builds retain manual Privy backups. File export remains available without a login.

For local ENS lookups, install the same dependencies with `npm ci --prefix identity --ignore-scripts`. The read-only `/api/ens?name=cat.eth` route uses viem to normalize a public name and read its Ethereum mainnet address through PublicNode or dRPC. It skips offchain redirects and caches successful lookups in memory for one minute. Watching uses the resolved address.

A Solana pool without a full weekly series can still have a short tail. The market server uses the pool’s own price changes, respects its creation time, and returns the observation times in minutes and the prices relative to the latest quote. The app labels these shorter windows. A curled tail with an ellipsis means there is no trend yet.

For local account testing, run `npm ci --prefix identity --ignore-scripts`. Put the app ID and secret from a separate development Privy project in the server's `.env`. Enable your preferred login methods and allow the local origin. The [sign-in UI](account.js) uses the [SDK adapter](identity/sdk.mjs) in the hosted browser build. No embedded wallet is created. Run `node --test identity/check.mjs` for an offline test with synthetic accounts, including a burst of 1,000 requests for sign-in options. Run `node tools/streamcheck.mjs` to test stream cleanup and backoff without a network connection.

## Offline checks

These checks cover market calculations, wallet routing, missing data, daily rewards and restore behavior. They require neither a network connection nor an API key.

```sh
node tools/basketcheck.mjs
node tools/networkscheck.mjs
node tools/nikkicheck.mjs
node tools/koyomicheck.mjs
node --test tools/passportcheck.mjs
```
