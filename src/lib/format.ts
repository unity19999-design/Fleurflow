import { formatUnits, parseUnits } from "viem";

export function shortAddress(value: string, size = 4): string {
  if (!value) return "";
  return `${value.slice(0, 2 + size)}…${value.slice(-size)}`;
}

export function formatAmount(value: bigint, decimals: number, digits = 4): string {
  const raw = formatUnits(value, decimals);
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  if (num === 0) return "0";
  if (Math.abs(num) >= 1_000_000) {
    return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (Math.abs(num) >= 1) {
    return num.toLocaleString("en-US", { maximumFractionDigits: digits });
  }
  return num.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

export function formatWeth(value: bigint, digits = 4): string {
  if (value > 0n && value < 10n ** 12n) {
    return `${value.toString()} wei`;
  }
  return `${formatAmount(value, 18, digits)} WETH`;
}

export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}

export function parseAmount(input: string, decimals: number): bigint | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  try {
    return parseUnits(trimmed, decimals);
  } catch {
    return null;
  }
}

export function statusLabel(status: number): string {
  if (status === 1) return "Bonding";
  if (status === 2) return "Ready to graduate";
  if (status === 3) return "Graduated";
  return `Status ${status}`;
}

export function curveProgressPercent(progressBps: number): number {
  return Math.max(0, Math.min(100, progressBps / 100));
}
