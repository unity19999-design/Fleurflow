# GIWA PUMP

GIWA PUMP is a memecoin launchpad on GIWA Sepolia (chain ID `91342`) built with `@ammora-protocol/sdk` `0.4.4` and the pinned `giwaSepoliaAutoRouteDeployment` catalog.

Live app: [https://giwa-pump.apps.grok.bot](https://giwa-pump.apps.grok.bot)

The app reads live bonding-curve state for registered config `252`, highlights Gradient Goblin (`GOBLIN`), and keeps every create, wrap, approve, buy, sell, and migrate in preview until the user confirms in a wallet.

## Local setup

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Discovery and quotes work before a wallet is connected.

## Build

```bash
npm run build
npm run preview
```

`npm run preview` serves the production build at `http://127.0.0.1:4173`.

## Environment

No private keys or API secrets are required. Public chain settings live in `src/lib/config.ts`. See `.env.example` for the public placeholder names (chain ID, RPC, config registry, config ID, and token addresses). Copy it to `.env` only if you later wire Vite env vars; the current app does not read a `.env` file.

## Testnet walkthrough

1. Connect MetaMask and switch or add GIWA Sepolia (`91342`, RPC `https://sepolia-rpc.giwa.io`).
2. Claim test ETH from [faucet.giwa.io](https://faucet.giwa.io).
3. Open GOBLIN, wrap ETH to WETH if needed, then preview a buy or sell.
4. Create a token under config `252` after reviewing the immutable fee and graduation policy.
5. Watch graduation progress. Migration is a separate transaction after the curve is ready.

Preferred owner fee `1.5%` is displayed against the live config. Config `252` currently charges a `1%` trade fee, so that registered preset is the supported choice.

## Network

- Chain: GIWA Sepolia
- Chain ID: `91342`
- RPC: `https://sepolia-rpc.giwa.io`
- Explorer: `https://sepolia-explorer.giwa.io`
- Config registry: `0x6d043014972b87406C4757a5f2d655A24e0b0aF9`
- Config ID: `252`
- Operator: `0xEC0C4EB92F3256e78bf4bF786165030b37c5dE59`
- Featured token: `0xAE61362B8768CB1aE78C46962c4397404dc14935`
- Featured curve: `0xf3BBA393290a415902377327159e0E5BC4977C5e`

Powered by Ammora.
