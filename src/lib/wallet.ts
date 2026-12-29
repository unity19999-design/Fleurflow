import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type WalletClient,
} from "viem";
import { CHAIN_ID, GIWA_ADD_CHAIN_PARAMS, giwaSepolia } from "./chain";

export type InjectedProvider = EIP1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
};

declare global {
  interface Window {
    ethereum?: InjectedProvider;
  }
}

export function getInjectedProvider(): InjectedProvider | null {
  if (typeof window === "undefined") return null;
  return window.ethereum ?? null;
}

export function walletErrorMessage(error: unknown): string {
  const err = error as { code?: number; message?: string; shortMessage?: string };
  if (err?.code === 4001) return "Request rejected in the wallet.";
  if (err?.code === -32002) return "A wallet request is already pending. Open MetaMask to continue.";
  if (err?.code === 4900) return "Wallet is disconnected.";
  if (err?.code === 4901) return "GIWA Sepolia is not available in this wallet yet.";
  return err?.shortMessage || err?.message || "Wallet request failed.";
}

export async function connectWallet(): Promise<{
  provider: InjectedProvider;
  account: Address;
  chainId: number;
}> {
  const provider = getInjectedProvider();
  if (!provider) {
    throw new Error("No EIP-1193 wallet found. Install MetaMask and refresh.");
  }
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
  const account = accounts[0];
  if (!account) throw new Error("No account returned by the wallet.");
  const chainHex = (await provider.request({ method: "eth_chainId" })) as string;
  return { provider, account, chainId: Number.parseInt(chainHex, 16) };
}

export async function readWalletSession(): Promise<{
  provider: InjectedProvider;
  account: Address;
  chainId: number;
} | null> {
  const provider = getInjectedProvider();
  if (!provider) return null;
  const accounts = (await provider.request({ method: "eth_accounts" })) as Address[];
  if (!accounts[0]) return null;
  const chainHex = (await provider.request({ method: "eth_chainId" })) as string;
  return { provider, account: accounts[0], chainId: Number.parseInt(chainHex, 16) };
}

export async function switchToGiwa(provider: InjectedProvider): Promise<void> {
  const chainHex = GIWA_ADD_CHAIN_PARAMS.chainId;
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: chainHex }],
    });
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 4902 || code === -32603) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [GIWA_ADD_CHAIN_PARAMS],
      });
      return;
    }
    throw error;
  }
}

export function createBrowserWalletClient(
  provider: InjectedProvider,
  account: Address,
): WalletClient {
  return createWalletClient({
    account,
    chain: giwaSepolia,
    transport: custom(provider),
  });
}

export function isGiwaChain(chainId: number | null): boolean {
  return chainId === CHAIN_ID;
}
