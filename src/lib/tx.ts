import type { Address, Hash, Hex, WalletClient } from "viem";
import { publicClient } from "./chain";
import { giwaSepolia } from "./chain";

export async function sendReviewedTransaction(
  wallet: WalletClient,
  account: Address,
  tx: { to: Address; data: Hex; value?: bigint },
): Promise<Hash> {
  const hash = await wallet.sendTransaction({
    account,
    chain: giwaSepolia,
    to: tx.to,
    data: tx.data,
    value: tx.value,
  });
  return hash;
}

export async function waitForSuccess(hash: Hash) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== "success") {
    throw new Error(`Transaction reverted: ${hash}`);
  }
  return receipt;
}
