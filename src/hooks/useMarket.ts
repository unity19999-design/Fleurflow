import { useCallback, useEffect, useState } from "react";
import { APP } from "../lib/config";
import { friendlyRpcError } from "../lib/chain";
import {
  discoverLaunchpadTokens,
  featuredFallback,
  readStoredDiscovery,
  refreshFeaturedMarket,
  type DiscoverySnapshot,
  type LaunchConfigView,
  type TokenMarket,
} from "../lib/ammora";

function initialSnapshot(): DiscoverySnapshot {
  return (
    readStoredDiscovery() ?? {
      blockNumber: 0n,
      config: null,
      tokens: [featuredFallback()],
    }
  );
}

export function useMarket() {
  const [snapshot, setSnapshot] = useState<DiscoverySnapshot>(initialSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      const featured = await refreshFeaturedMarket();
      setSnapshot((current) => ({
        ...current,
        blockNumber: featured.asOfBlock || current.blockNumber,
        tokens: current.tokens.some((token) => token.token.toLowerCase() === featured.token.toLowerCase())
          ? current.tokens.map((token) =>
              token.token.toLowerCase() === featured.token.toLowerCase() ? featured : token,
            )
          : [featured, ...current.tokens],
      }));
      setError(null);
    } catch (err) {
      setError(friendlyRpcError(err));
    }

    try {
      const result = await discoverLaunchpadTokens();
      let keptLive = false;
      setSnapshot((current) => {
        const resultIsLive = result.tokens.some((token) => !token.provisional);
        const currentIsLive = current.tokens.some((token) => !token.provisional);
        if (!resultIsLive && currentIsLive) {
          keptLive = true;
          return {
            blockNumber: current.blockNumber || result.blockNumber,
            config: result.config ?? current.config,
            tokens: current.tokens,
          };
        }
        return result;
      });
      setUpdatedAt(Date.now());
      if (!keptLive && result.tokens.every((token) => token.provisional)) {
        setError("GIWA Sepolia RPC is busy. Showing the saved GOBLIN launch while reads retry.");
      } else {
        setError(null);
      }
    } catch (err) {
      setError(friendlyRpcError(err));
    }
  }, []);

  useEffect(() => {
    void reload();
    const id = window.setInterval(() => {
      void reload();
    }, APP.refreshMs);
    return () => window.clearInterval(id);
  }, [reload]);

  return {
    tokens: snapshot.tokens,
    config: snapshot.config,
    blockNumber: snapshot.blockNumber > 0n ? snapshot.blockNumber : null,
    loading: snapshot.tokens.every((token) => token.provisional),
    error,
    updatedAt,
    reload,
  };
}

export type MarketState = {
  tokens: TokenMarket[];
  config: LaunchConfigView | null;
  blockNumber: bigint | null;
  loading: boolean;
  error: string | null;
  updatedAt: number | null;
  reload: () => Promise<void>;
};
