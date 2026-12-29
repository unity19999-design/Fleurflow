import { useCallback, useEffect, useMemo, useState } from "react";
import type { Address, WalletClient } from "viem";
import { CHAIN_ID } from "../lib/config";
import {
  connectWallet,
  createBrowserWalletClient,
  getInjectedProvider,
  isGiwaChain,
  readWalletSession,
  switchToGiwa,
  walletErrorMessage,
  type InjectedProvider,
} from "../lib/wallet";

export function useWallet() {
  const [provider, setProvider] = useState<InjectedProvider | null>(null);
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const session = await readWalletSession();
    if (!session) {
      setAccount(null);
      setChainId(null);
      setProvider(getInjectedProvider());
      return;
    }
    setProvider(session.provider);
    setAccount(session.account);
    setChainId(session.chainId);
  }, []);

  useEffect(() => {
    void refresh();
    const injected = getInjectedProvider();
    if (!injected?.on) return;
    const onAccounts = () => {
      void refresh();
    };
    const onChain = () => {
      void refresh();
    };
    injected.on("accountsChanged", onAccounts);
    injected.on("chainChanged", onChain);
    injected.on("disconnect", onAccounts);
    return () => {
      injected.removeListener?.("accountsChanged", onAccounts);
      injected.removeListener?.("chainChanged", onChain);
      injected.removeListener?.("disconnect", onAccounts);
    };
  }, [refresh]);

  const connect = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const session = await connectWallet();
      setProvider(session.provider);
      setAccount(session.account);
      setChainId(session.chainId);
      if (session.chainId !== CHAIN_ID) {
        await switchToGiwa(session.provider);
        const next = await readWalletSession();
        if (next) {
          setAccount(next.account);
          setChainId(next.chainId);
        }
      }
    } catch (err) {
      setError(walletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const switchNetwork = useCallback(async () => {
    const injected = provider ?? getInjectedProvider();
    if (!injected) {
      setError("No EIP-1193 wallet found. Install MetaMask and refresh.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await switchToGiwa(injected);
      await refresh();
    } catch (err) {
      setError(walletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [provider, refresh]);

  const disconnect = useCallback(() => {
    setAccount(null);
    setError(null);
  }, []);

  const walletClient: WalletClient | null = useMemo(() => {
    if (!provider || !account) return null;
    return createBrowserWalletClient(provider, account);
  }, [provider, account]);

  return {
    provider,
    account,
    chainId,
    busy,
    error,
    connected: Boolean(account),
    onGiwa: isGiwaChain(chainId),
    walletClient,
    connect,
    switchNetwork,
    disconnect,
    setError,
  };
}
