import { giwaSepoliaAutoRouteDeployment } from "@ammora-protocol/sdk";

export const deployment = giwaSepoliaAutoRouteDeployment;

export const APP = {
  name: "GIWA PUMP",
  shortName: "GIWA PUMP",
  tagline: "Launch and trade memecoins on GIWA Sepolia",
  configId: 252n,
  operator: "0xEC0C4EB92F3256e78bf4bF786165030b37c5dE59" as const,
  preferredOwnerFeePercent: 1.5,
  featured: {
    name: "Gradient Goblin",
    symbol: "GOBLIN",
    token: "0xAE61362B8768CB1aE78C46962c4397404dc14935" as const,
    curve: "0xf3BBA393290a415902377327159e0E5BC4977C5e" as const,
  },
  feePresetsPercent: [1, 1.5, 2] as const,
  defaultSlippageBps: 100,
  logSpan: 9_000n,
  refreshMs: 30_000,
  logRefreshMs: 60_000,
  faucetUrl: "https://faucet.giwa.io",
  noditFaucetUrl: "https://faucet.lambda256.io/giwa-sepolia",
  docsUrl: "https://docs.ammora.org/#launchpad-builder",
  buildersUrl: "https://ammora.org/builders",
} as const;

export const CHAIN_ID = deployment.chain.id;
export const RPC_URL = "https://sepolia-rpc.giwa.io";
export const EXPLORER_URL = deployment.chain.blockExplorerUrl;
export const WETH = deployment.contracts.tokens.wrappedNative;
export const LAUNCH = deployment.contracts.launch;

export const CORE = {
  configRegistry: LAUNCH.configRegistry,
  launchFactory: LAUNCH.factory,
  graduationAdapter: LAUNCH.graduationAdapter,
  feePolicy: LAUNCH.feePolicy,
} as const;

export function explorerTx(hash: string): string {
  return `${EXPLORER_URL}/tx/${hash}`;
}

export function explorerAddress(address: string): string {
  return `${EXPLORER_URL}/address/${address}`;
}
