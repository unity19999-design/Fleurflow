import { createPublicClient, custom, defineChain, http, type PublicClient } from "viem";
import { CHAIN_ID, RPC_URL, deployment } from "./config";

export { CHAIN_ID };

export const giwaSepolia = defineChain({
  id: CHAIN_ID,
  name: deployment.chain.name,
  nativeCurrency: deployment.chain.nativeCurrency,
  rpcUrls: {
    default: { http: [RPC_URL] },
  },
  blockExplorers: {
    default: { name: "GIWA Explorer", url: deployment.chain.blockExplorerUrl },
  },
});

function isRateLimited(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /rate limit|429|over rate|too many requests/i.test(message);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function pacedTransport(url: string) {
  const inner = http(url, { timeout: 20_000, retryCount: 0 })({
    chain: giwaSepolia,
    retryCount: 0,
  });
  const limit = 2;
  const gapMs = 180;
  let active = 0;
  let nextAt = 0;
  let cooledUntil = 0;
  let timer: number | null = null;
  const queue: Array<() => void> = [];

  const pump = () => {
    timer = null;
    const now = Date.now();
    if (queue.length === 0) return;
    if (active >= limit || now < cooledUntil || now < nextAt) {
      const wait = Math.max(40, cooledUntil - now, nextAt - now);
      timer = window.setTimeout(pump, wait);
      return;
    }
    const start = queue.shift();
    if (!start) return;
    active += 1;
    nextAt = Date.now() + gapMs;
    start();
    if (queue.length > 0) timer = window.setTimeout(pump, gapMs);
  };

  const schedule = () => {
    if (timer != null) return;
    timer = window.setTimeout(pump, 0);
  };

  const acquire = () =>
    new Promise<void>((resolve) => {
      queue.push(resolve);
      schedule();
    });

  const release = () => {
    active = Math.max(0, active - 1);
    schedule();
  };

  return custom({
    request: async (args) => {
      await acquire();
      try {
        let lastError: unknown;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          try {
            return await inner.request(args);
          } catch (error) {
            lastError = error;
            if (!isRateLimited(error) || attempt === 4) throw error;
            const pause = 700 * 2 ** attempt;
            cooledUntil = Math.max(cooledUntil, Date.now() + pause);
            await sleep(pause);
          }
        }
        throw lastError;
      } finally {
        release();
      }
    },
  });
}

export const publicClient: PublicClient = createPublicClient({
  chain: giwaSepolia,
  transport: pacedTransport(RPC_URL),
});

export const GIWA_ADD_CHAIN_PARAMS = {
  chainId: `0x${CHAIN_ID.toString(16)}`,
  chainName: deployment.chain.name,
  nativeCurrency: deployment.chain.nativeCurrency,
  rpcUrls: [RPC_URL],
  blockExplorerUrls: [deployment.chain.blockExplorerUrl],
};

export function friendlyRpcError(error: unknown): string {
  if (isRateLimited(error)) {
    return "GIWA Sepolia RPC is busy. Retrying shortly.";
  }
  return error instanceof Error ? error.message : "GIWA Sepolia read failed.";
}
