import {
  AMMORA_FEE_POLICY_VERSION,
  AmmoraV4LaunchCurveClient,
  ammoraLaunchFactoryV4Abi,
  ammoraLaunchPoolV4Abi,
  buildCreateAmmoraV4Launch,
  classifyAmmoraV4ExactInputFill,
  getAmmoraV4ConfigAtBlock,
  parseAmmoraV4LaunchCreatedReceipt,
  parseAmmoraV4SwapReceipt,
  previewAmmoraLaunchFeeDistribution,
  verifyAmmoraV4CoreAtBlock,
  type AmmoraLaunchFeeBreakdown,
  type AmmoraV4ConfigSnapshot,
  type AmmoraV4ExactInputFill,
  type AmmoraV4ExactInputQuote,
  type AmmoraV4LaunchCurveState,
} from "@ammora-protocol/sdk";
import {
  encodeFunctionData,
  erc20Abi,
  getAddress,
  parseAbiItem,
  zeroAddress,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { friendlyRpcError, publicClient } from "./chain";
import { APP, CORE, LAUNCH, WETH } from "./config";
import { decodeMetadataUri } from "./metadata";

const launchCreatedEvent = parseAbiItem(
  "event LaunchCreated(address indexed token, address indexed curve, address indexed creator, uint256 configId, bytes32 configHash, uint16 protocolVersion, string metadataURI)",
);
const swapEvent = parseAbiItem(
  "event Swap(address indexed trader, bool indexed baseForQuote, bool exactInput, uint256 amountIn, uint256 amountOut, uint256 fee, uint256 amountLeft, uint128 nextSqrtPrice, address recipient)",
);

export type LaunchConfigView = AmmoraV4ConfigSnapshot & {
  tradeFeeBps: number;
  tradeFeePercent: number;
  ownerFeePercent: number;
  preferredFeeSupported: boolean;
};

export type TokenMarket = {
  token: Address;
  curve: Address;
  creator: Address;
  configId: bigint;
  name: string;
  symbol: string;
  decimals: number;
  metadataURI: string;
  description: string;
  image: string | null;
  launchBlock: bigint;
  launchTx: Hex | null;
  state: AmmoraV4LaunchCurveState;
  progressBps: number;
  progressCurrent: bigint;
  progressTarget: bigint;
  ready: boolean;
  migrated: boolean;
  canonicalPool: Address;
  priceWeth: number;
  wethVolume: bigint;
  wethReserve: bigint;
  featured: boolean;
  asOfBlock: bigint;
  provisional: boolean;
};

export type TradeQuote = {
  direction: "buy" | "sell";
  amountIn: bigint;
  amountOut: bigint;
  minimumAmountOut: bigint;
  slippageBps: number;
  fee: bigint;
  feeBreakdown: AmmoraLaunchFeeBreakdown;
  fill: AmmoraV4ExactInputFill;
  wouldLeaveTerminalDust: boolean;
  quote: AmmoraV4ExactInputQuote;
  asOfBlock: bigint;
};

function curveClient(curve: Address): AmmoraV4LaunchCurveClient {
  return new AmmoraV4LaunchCurveClient(publicClient, curve, {
    launchFactory: CORE.launchFactory,
    feePolicy: CORE.feePolicy,
  });
}

export async function readHeadBlock(): Promise<bigint> {
  return publicClient.getBlockNumber();
}

let coreVerified = false;
let corePromise: Promise<void> | null = null;

export async function verifyCore(blockNumber: bigint): Promise<void> {
  if (coreVerified) return;
  if (!corePromise) {
    corePromise = verifyAmmoraV4CoreAtBlock(publicClient, CORE, blockNumber)
      .then(() => {
        coreVerified = true;
      })
      .catch((error: unknown) => {
        corePromise = null;
        throw error;
      });
  }
  await corePromise;
}

let configCache: { view: LaunchConfigView; at: number } | null = null;
let configPromise: Promise<LaunchConfigView> | null = null;

export async function loadLaunchConfig(blockNumber?: bigint): Promise<LaunchConfigView> {
  if (configCache && Date.now() - configCache.at < 20_000) return configCache.view;
  if (configPromise) return configPromise;
  configPromise = readLaunchConfig(blockNumber).finally(() => {
    configPromise = null;
  });
  return configPromise;
}

async function readLaunchConfig(blockNumber?: bigint): Promise<LaunchConfigView> {
  const asOf = blockNumber ?? (await readHeadBlock());
  await verifyCore(asOf);
  const snapshot = await getAmmoraV4ConfigAtBlock(
    publicClient,
    CORE.configRegistry,
    APP.configId,
    asOf,
  );
  const tradeFeeBps = snapshot.config.cliffFeeBps;
  const tradeFeePercent = tradeFeeBps / 100;
  const protocolShare = 0.2;
  const ownerShareOfRemainder = 1 - snapshot.config.creatorShareOfNonProtocolBps / 10_000;
  const ownerFeePercent = tradeFeePercent * (1 - protocolShare) * ownerShareOfRemainder;
  const view: LaunchConfigView = {
    ...snapshot,
    tradeFeeBps,
    tradeFeePercent,
    ownerFeePercent,
    preferredFeeSupported: Math.abs(tradeFeePercent - APP.preferredOwnerFeePercent) < 0.001,
  };
  configCache = { view, at: Date.now() };
  return view;
}

async function getLogsChunked<T>(
  fromBlock: bigint,
  toBlock: bigint,
  loader: (from: bigint, to: bigint) => Promise<T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (let start = fromBlock; start <= toBlock; start += APP.logSpan) {
    const end = start + APP.logSpan - 1n > toBlock ? toBlock : start + APP.logSpan - 1n;
    const chunk = await loader(start, end);
    out.push(...chunk);
  }
  return out;
}

async function readTokenMeta(token: Address): Promise<{ name: string; symbol: string; decimals: number }> {
  const [name, symbol, decimals] = await Promise.all([
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "name" }),
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }),
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
  ]);
  return { name, symbol, decimals };
}

type VolumeCache = { volume: bigint; scannedTo: bigint };
const volumeCache = new Map<string, VolumeCache>();

async function readCurveVolume(curve: Address, fromBlock: bigint, toBlock: bigint): Promise<bigint> {
  const key = curve.toLowerCase();
  const cached = volumeCache.get(key);
  const start = cached && cached.scannedTo >= fromBlock ? cached.scannedTo + 1n : fromBlock;
  let volume = cached && cached.scannedTo >= fromBlock ? cached.volume : 0n;
  if (start <= toBlock) {
    const logs = await getLogsChunked(start, toBlock, (from, to) =>
      publicClient.getLogs({
        address: curve,
        event: swapEvent,
        fromBlock: from,
        toBlock: to,
      }),
    );
    for (const log of logs) {
      const buy = log.args.baseForQuote === false;
      volume += buy ? (log.args.amountIn ?? 0n) : (log.args.amountOut ?? 0n);
    }
  }
  volumeCache.set(key, { volume, scannedTo: toBlock });
  return volume;
}

function spotPriceWeth(sqrtPrice: bigint, baseDecimals: number): number {
  const ratio = Number(sqrtPrice) / 2 ** 64;
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  return ratio * ratio * 10 ** (baseDecimals - 18);
}

async function hydrateMarket(input: {
  token: Address;
  curve: Address;
  creator: Address;
  configId: bigint;
  metadataURI: string;
  launchBlock: bigint;
  launchTx: Hex | null;
  blockNumber: bigint;
}): Promise<TokenMarket> {
  const sdk = curveClient(input.curve);
  const [meta, state, factoryToken] = await Promise.all([
    readTokenMeta(input.token),
    sdk.getStateAtBlock(input.blockNumber),
    publicClient.readContract({
      address: LAUNCH.factory,
      abi: ammoraLaunchFactoryV4Abi,
      functionName: "tokenForCurve",
      args: [input.curve],
      blockNumber: input.blockNumber,
    }),
  ]);
  if (
    factoryToken === zeroAddress ||
    factoryToken.toLowerCase() !== state.baseToken.toLowerCase() ||
    state.feePolicy.toLowerCase() !== CORE.feePolicy.toLowerCase() ||
    state.feePolicyVersion !== AMMORA_FEE_POLICY_VERSION
  ) {
    throw new Error(`Curve ${input.curve} is not bound to the reviewed Ammora factory.`);
  }
  const decoded = decodeMetadataUri(input.metadataURI);
  const volume = await readCurveVolume(input.curve, input.launchBlock, input.blockNumber);
  const target = state.migrationQuoteThreshold;
  const progressBps = target === 0n ? 0 : Number((state.quoteReserve * 10_000n) / target);
  return {
    token: getAddress(input.token),
    curve: getAddress(input.curve),
    creator: getAddress(state.creator),
    configId: state.configId,
    name: meta.name || decoded.name || "Unnamed token",
    symbol: meta.symbol || decoded.symbol || "TOKEN",
    decimals: meta.decimals,
    metadataURI: input.metadataURI,
    description: decoded.description || "",
    image: decoded.image ?? null,
    launchBlock: input.launchBlock,
    launchTx: input.launchTx,
    state,
    progressBps: Math.max(0, Math.min(10_000, progressBps)),
    progressCurrent: state.quoteReserve,
    progressTarget: target,
    ready: state.status === 2,
    migrated: state.status === 3,
    canonicalPool: state.canonicalPool,
    priceWeth: spotPriceWeth(state.sqrtPrice, meta.decimals),
    wethVolume: volume,
    wethReserve: state.quoteReserve,
    featured: input.token.toLowerCase() === APP.featured.token.toLowerCase(),
    asOfBlock: input.blockNumber,
    provisional: false,
  };
}

const DISCOVERY_KEY = "giwa-pump-discovery-v1";
const HYDRATE_TTL_MS = 12_000;
const DISCOVERY_TTL_MS = 20_000;

export type DiscoverySnapshot = {
  blockNumber: bigint;
  config: LaunchConfigView | null;
  tokens: TokenMarket[];
};

function featuredSeed(fromBlock: bigint): LaunchSeed {
  return {
    token: APP.featured.token,
    curve: APP.featured.curve,
    creator: APP.operator,
    configId: APP.configId,
    metadataURI: "",
    launchBlock: fromBlock,
    launchTx: null,
  };
}

export function featuredFallback(): TokenMarket {
  return {
    token: APP.featured.token,
    curve: APP.featured.curve,
    creator: APP.operator,
    configId: APP.configId,
    name: APP.featured.name,
    symbol: APP.featured.symbol,
    decimals: 9,
    metadataURI: "",
    description: "",
    image: null,
    launchBlock: 0n,
    launchTx: null,
    state: {
      configId: APP.configId,
      baseToken: APP.featured.token,
      quoteToken: WETH,
      creator: APP.operator,
      sqrtPrice: 0n,
      status: 1,
      currentFeeBps: 100,
      currentDynamicFeeBps: 0,
      baseReserve: 0n,
      quoteReserve: 0n,
      migrationQuoteThreshold: 10n ** 18n,
      migrationBaseThreshold: 0n,
      canonicalPool: zeroAddress,
      postMigrationLiquidity: 0n,
      partnerRecipient: APP.operator,
      feeVault: zeroAddress,
      graduationAdapter: CORE.graduationAdapter,
      migrationSqrtPrice: 0n,
      protocolRecipient: zeroAddress,
      feePolicy: CORE.feePolicy,
      feePolicyVersion: AMMORA_FEE_POLICY_VERSION,
      asOfBlock: 0n,
    },
    progressBps: 0,
    progressCurrent: 0n,
    progressTarget: 10n ** 18n,
    ready: false,
    migrated: false,
    canonicalPool: zeroAddress,
    priceWeth: 0,
    wethVolume: 0n,
    wethReserve: 0n,
    featured: true,
    asOfBlock: 0n,
    provisional: true,
  };
}

function isFeaturedAddress(value: string): boolean {
  const key = value.toLowerCase();
  return key === APP.featured.token.toLowerCase() || key === APP.featured.curve.toLowerCase();
}

function ensureFeatured(tokens: TokenMarket[]): TokenMarket[] {
  if (tokens.some((token) => token.token.toLowerCase() === APP.featured.token.toLowerCase())) return tokens;
  return [featuredFallback(), ...tokens];
}

function sortTokens(tokens: TokenMarket[]): TokenMarket[] {
  return [...tokens].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    if (a.provisional !== b.provisional) return a.provisional ? 1 : -1;
    if (a.wethVolume === b.wethVolume) return Number(b.launchBlock - a.launchBlock);
    return a.wethVolume > b.wethVolume ? -1 : 1;
  });
}

function reviveDiscovery(raw: string): DiscoverySnapshot | null {
  try {
    const parsed = JSON.parse(raw, (_key, value: unknown) => {
      if (typeof value === "string" && /^-?\d+n$/.test(value)) return BigInt(value.slice(0, -1));
      return value;
    }) as DiscoverySnapshot;
    if (!parsed || !Array.isArray(parsed.tokens)) return null;
    return { ...parsed, tokens: ensureFeatured(parsed.tokens) };
  } catch {
    return null;
  }
}

export function readStoredDiscovery(): DiscoverySnapshot | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(DISCOVERY_KEY);
    return raw ? reviveDiscovery(raw) : null;
  } catch {
    return null;
  }
}

function rememberDiscovery(payload: DiscoverySnapshot): void {
  discoveryCache = { payload, at: Date.now() };
  if (typeof sessionStorage === "undefined") return;
  if (payload.tokens.every((token) => token.provisional)) return;
  try {
    sessionStorage.setItem(
      DISCOVERY_KEY,
      JSON.stringify(payload, (_key, value: unknown) => (typeof value === "bigint" ? `${value.toString()}n` : value)),
    );
  } catch {
    // The in-memory cache still serves this tab when storage is full.
  }
}

const hydratedMarkets = new Map<string, { market: TokenMarket; at: number }>();

function rememberMarket(market: TokenMarket): void {
  hydratedMarkets.set(market.token.toLowerCase(), { market, at: Date.now() });
  hydratedMarkets.set(market.curve.toLowerCase(), { market, at: Date.now() });
}

export function peekCachedMarket(address: string): TokenMarket | null {
  try {
    const key = getAddress(address).toLowerCase();
    const hit = hydratedMarkets.get(key);
    if (hit && Date.now() - hit.at < HYDRATE_TTL_MS && !hit.market.provisional) return hit.market;
  } catch {
    return null;
  }
  const stored = readStoredDiscovery();
  const match = stored?.tokens.find(
    (token) =>
      !token.provisional &&
      (token.token.toLowerCase() === address.toLowerCase() || token.curve.toLowerCase() === address.toLowerCase()),
  );
  return match ?? null;
}

export function initialMarketFor(address: string): TokenMarket | null {
  const cached = peekCachedMarket(address);
  if (cached) return cached;
  try {
    if (isFeaturedAddress(getAddress(address))) return featuredFallback();
  } catch {
    return null;
  }
  return null;
}

async function hydrateMarketCached(
  input: Parameters<typeof hydrateMarket>[0],
): Promise<TokenMarket> {
  const key = input.curve.toLowerCase();
  const hit = hydratedMarkets.get(key);
  if (hit && Date.now() - hit.at < HYDRATE_TTL_MS && !hit.market.provisional) return hit.market;
  const market = await hydrateMarket(input);
  rememberMarket(market);
  return market;
}

type LaunchSeed = {
  token: Address;
  curve: Address;
  creator: Address;
  configId: bigint;
  metadataURI: string;
  launchBlock: bigint;
  launchTx: Hex | null;
};

let launchCache: { seeds: LaunchSeed[]; scannedTo: bigint; scannedAt: number } | null = null;
let discoveryCache: { payload: DiscoverySnapshot; at: number } | null = null;
let discoveryInflight: Promise<DiscoverySnapshot> | null = null;

function withFeaturedSeed(seeds: LaunchSeed[], fromBlock: bigint): LaunchSeed[] {
  if (seeds.some((seed) => seed.token.toLowerCase() === APP.featured.token.toLowerCase())) return seeds;
  return [featuredSeed(fromBlock), ...seeds];
}

async function discoverLaunchSeeds(fromBlock: bigint, toBlock: bigint): Promise<LaunchSeed[]> {
  const now = Date.now();
  const shouldRescan =
    !launchCache ||
    now - launchCache.scannedAt > APP.logRefreshMs ||
    toBlock > launchCache.scannedTo;
  if (!shouldRescan && launchCache) return withFeaturedSeed(launchCache.seeds, fromBlock);

  const start = launchCache && launchCache.scannedTo >= fromBlock ? launchCache.scannedTo + 1n : fromBlock;
  const seeds = launchCache ? [...launchCache.seeds] : [];
  const seen = new Set(seeds.map((seed) => seed.token.toLowerCase()));

  if (start <= toBlock) {
    try {
      const logs = await getLogsChunked(start, toBlock, (from, to) =>
        publicClient.getLogs({
          address: LAUNCH.factory,
          event: launchCreatedEvent,
          fromBlock: from,
          toBlock: to,
        }),
      );
      for (const log of logs) {
        if (log.args.configId !== APP.configId) continue;
        if (!log.args.token || !log.args.curve || !log.args.creator) continue;
        const key = log.args.token.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        seeds.push({
          token: log.args.token,
          curve: log.args.curve,
          creator: log.args.creator,
          configId: log.args.configId,
          metadataURI: log.args.metadataURI ?? "",
          launchBlock: log.blockNumber ?? fromBlock,
          launchTx: log.transactionHash,
        });
      }
      launchCache = { seeds: withFeaturedSeed(seeds, fromBlock), scannedTo: toBlock, scannedAt: now };
    } catch {
      launchCache = {
        seeds: withFeaturedSeed(seeds, fromBlock),
        scannedTo: launchCache?.scannedTo ?? fromBlock - 1n,
        scannedAt: now - APP.logRefreshMs + 15_000,
      };
    }
  } else {
    launchCache = { seeds: withFeaturedSeed(seeds, fromBlock), scannedTo: toBlock, scannedAt: now };
  }

  return launchCache.seeds;
}

function fallbackDiscovery(previous: DiscoverySnapshot | null): DiscoverySnapshot {
  return {
    blockNumber: previous?.blockNumber ?? 0n,
    config: previous?.config ?? null,
    tokens: ensureFeatured(previous?.tokens ?? []),
  };
}

async function discoverUncached(): Promise<DiscoverySnapshot> {
  const previous = discoveryCache?.payload ?? readStoredDiscovery();
  try {
    const blockNumber = await readHeadBlock();
    const config = await loadLaunchConfig(blockNumber);
    const fromBlock = config.identity.createdAtBlock;
    let featuredMarket: TokenMarket = featuredFallback();
    try {
      featuredMarket = await hydrateMarketCached({ ...featuredSeed(fromBlock), blockNumber });
    } catch {
      const prior = previous?.tokens.find((token) => token.featured && !token.provisional);
      if (prior) featuredMarket = prior;
    }
    const seeds = await discoverLaunchSeeds(fromBlock, blockNumber);
    const tokens: TokenMarket[] = [];
    for (const seed of withFeaturedSeed(seeds, fromBlock)) {
      if (seed.token.toLowerCase() === featuredMarket.token.toLowerCase() && !featuredMarket.provisional) {
        tokens.push(featuredMarket);
        continue;
      }
      try {
        tokens.push(await hydrateMarketCached({ ...seed, blockNumber }));
      } catch {
        const prior = previous?.tokens.find((token) => token.token.toLowerCase() === seed.token.toLowerCase());
        if (prior && !prior.provisional) tokens.push(prior);
        else if (seed.token.toLowerCase() === APP.featured.token.toLowerCase()) tokens.push(featuredMarket);
      }
    }
    const payload: DiscoverySnapshot = {
      blockNumber,
      config,
      tokens: sortTokens(ensureFeatured(tokens)),
    };
    rememberDiscovery(payload);
    return payload;
  } catch {
    const fallback = fallbackDiscovery(previous);
    if (fallback.tokens.some((token) => !token.provisional)) rememberDiscovery(fallback);
    return fallback;
  }
}

export async function refreshFeaturedMarket(): Promise<TokenMarket> {
  const cached = peekCachedMarket(APP.featured.token);
  if (cached) return cached;
  const blockNumber = await readHeadBlock();
  const config = await loadLaunchConfig(blockNumber);
  return hydrateMarketCached({ ...featuredSeed(config.identity.createdAtBlock), blockNumber });
}

export async function discoverLaunchpadTokens(): Promise<DiscoverySnapshot> {
  if (
    discoveryCache &&
    Date.now() - discoveryCache.at < DISCOVERY_TTL_MS &&
    discoveryCache.payload.tokens.some((token) => !token.provisional)
  ) {
    return discoveryCache.payload;
  }
  if (discoveryInflight) return discoveryInflight;
  discoveryInflight = discoverUncached().finally(() => {
    discoveryInflight = null;
  });
  return discoveryInflight;
}

export async function loadTokenMarket(tokenOrCurve: string): Promise<TokenMarket> {
  const address = getAddress(tokenOrCurve);
  const cached = peekCachedMarket(address);
  if (cached) return cached;
  const blockNumber = await readHeadBlock();
  await verifyCore(blockNumber);
  let token = address;
  let curve: Address;
  if (isFeaturedAddress(address)) {
    token = APP.featured.token;
    curve = APP.featured.curve;
  } else {
    curve = await publicClient.readContract({
      address: LAUNCH.factory,
      abi: ammoraLaunchFactoryV4Abi,
      functionName: "curveForToken",
      args: [address],
      blockNumber,
    });
    if (curve === zeroAddress) {
      const mapped = await publicClient.readContract({
        address: LAUNCH.factory,
        abi: ammoraLaunchFactoryV4Abi,
        functionName: "tokenForCurve",
        args: [address],
        blockNumber,
      });
      if (mapped === zeroAddress) throw new Error("No Ammora launch found for this address.");
      token = mapped;
      curve = address;
    }
  }
  return hydrateMarketCached({
    token,
    curve,
    creator: APP.operator,
    configId: APP.configId,
    metadataURI: "",
    launchBlock: (await loadLaunchConfig(blockNumber)).identity.createdAtBlock,
    launchTx: null,
    blockNumber,
  });
}

function minimumOut(amountOut: bigint, slippageBps: number): bigint {
  const minimum = (amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
  return minimum === 0n ? 1n : minimum;
}

export async function quoteBuy(input: {
  curve: Address;
  amountIn: bigint;
  slippageBps: number;
  creatorShareOfNonProtocolBps: number;
}): Promise<TradeQuote> {
  return quoteTrade({ ...input, direction: "buy" });
}

export async function quoteSell(input: {
  curve: Address;
  amountIn: bigint;
  slippageBps: number;
  creatorShareOfNonProtocolBps: number;
}): Promise<TradeQuote> {
  return quoteTrade({ ...input, direction: "sell" });
}

async function quoteTrade(input: {
  curve: Address;
  amountIn: bigint;
  slippageBps: number;
  creatorShareOfNonProtocolBps: number;
  direction: "buy" | "sell";
}): Promise<TradeQuote> {
  if (input.amountIn <= 0n) throw new Error("Enter a positive amount.");
  if (input.slippageBps < 0 || input.slippageBps > 1_000) {
    throw new Error("Slippage must be between 0 and 10%.");
  }
  const blockNumber = await readHeadBlock();
  await verifyCore(blockNumber);
  const sdk = curveClient(input.curve);
  const state = await sdk.getStateAtBlock(blockNumber);
  if (state.status !== 1) {
    throw new Error(
      state.status === 2
        ? "This curve is ready to graduate. Curve trading is closed until migration finishes."
        : "This token has graduated. Trade the destination pool instead.",
    );
  }
  const baseForQuote = input.direction === "sell";
  let quote: AmmoraV4ExactInputQuote;
  try {
    quote = await sdk.quoteExactInputAtBlock(input.amountIn, baseForQuote, blockNumber);
  } catch (error) {
    if (input.direction === "sell") {
      throw new Error(
        `Sell quote unavailable. The curve currently holds ${state.quoteReserve.toString()} wei of WETH, so this sell cannot fill until more buys add reserve.`,
      );
    }
    throw new Error(friendlyRpcError(error));
  }
  const fill = classifyAmmoraV4ExactInputFill(quote, baseForQuote);
  const wouldLeaveTerminalDust =
    !baseForQuote && fill.kind !== "graduation-boundary" && quote.amountLeft > 0n;
  return {
    direction: input.direction,
    amountIn: quote.amountIn,
    amountOut: quote.amountOut,
    minimumAmountOut: minimumOut(quote.amountOut, input.slippageBps),
    slippageBps: input.slippageBps,
    fee: quote.fee,
    feeBreakdown: previewAmmoraLaunchFeeDistribution(
      quote.fee,
      input.creatorShareOfNonProtocolBps,
      false,
    ),
    fill,
    wouldLeaveTerminalDust,
    quote,
    asOfBlock: blockNumber,
  };
}

export async function planCurveTrade(input: {
  curve: Address;
  amountIn: bigint;
  direction: "buy" | "sell";
  slippageBps: number;
  recipient: Address;
}): Promise<{
  quote: TradeQuote;
  transaction: { to: Address; data: Hex; value?: bigint };
  approval: { token: Address; spender: Address; amount: bigint };
}> {
  const config = await loadLaunchConfig();
  const quote = await quoteTrade({
    curve: input.curve,
    amountIn: input.amountIn,
    slippageBps: input.slippageBps,
    creatorShareOfNonProtocolBps: config.config.creatorShareOfNonProtocolBps,
    direction: input.direction,
  });
  if (quote.fill.kind === "terminal-dust") {
    throw new Error("This buy returns zero at the curve end. Stop and request operator review.");
  }
  if (quote.wouldLeaveTerminalDust) {
    throw new Error("This buy would leave terminal dust. Use a smaller amount or the final fill.");
  }
  const sdk = curveClient(input.curve);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60);
  const plan = await sdk.planSwapExactInput({
    includedAmountIn: input.amountIn,
    baseForQuote: input.direction === "sell",
    allowPartialFill: quote.fill.allowPartialFill,
    slippageBps: input.slippageBps,
    recipient: input.recipient,
    deadline,
  });
  return {
    quote: {
      ...quote,
      minimumAmountOut: plan.quote.minimumAmountOut,
      amountOut: plan.quote.amountOut,
    },
    transaction: plan.transaction,
    approval: plan.approvalRequirement,
  };
}

export async function readAllowance(token: Address, owner: Address, spender: Address): Promise<bigint> {
  return publicClient.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, spender],
  });
}

export async function readBalances(owner: Address, token?: Address): Promise<{
  native: bigint;
  weth: bigint;
  token: bigint;
}> {
  const [native, weth, tokenBal] = await Promise.all([
    publicClient.getBalance({ address: owner }),
    publicClient.readContract({
      address: WETH,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [owner],
    }),
    token
      ? publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [owner],
        })
      : Promise.resolve(0n),
  ]);
  return { native, weth, token: tokenBal };
}

export function buildApproveTx(token: Address, spender: Address, amount: bigint): {
  to: Address;
  data: Hex;
} {
  return {
    to: token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [spender, amount],
    }),
  };
}

export function buildWrapTx(amount: bigint): { to: Address; data: Hex; value: bigint } {
  return {
    to: WETH,
    data: encodeFunctionData({
      abi: [
        {
          type: "function",
          name: "deposit",
          stateMutability: "payable",
          inputs: [],
          outputs: [],
        },
      ],
      functionName: "deposit",
    }),
    value: amount,
  };
}

export async function previewCreateLaunch(input: {
  name: string;
  symbol: string;
  metadataURI: string;
  account?: Address;
}): Promise<{
  config: LaunchConfigView;
  transaction: { to: Address; data: Hex; value: bigint };
  simulationOk: boolean;
  simulationError: string | null;
}> {
  const config = await loadLaunchConfig();
  if (!config.enabled) throw new Error(`Config #${APP.configId} is disabled.`);
  const built = buildCreateAmmoraV4Launch(
    {
      name: input.name,
      symbol: input.symbol,
      metadataURI: input.metadataURI,
      creatorMetadataURI: input.metadataURI,
      tokenDecimals: config.config.tokenDecimals,
    },
    APP.configId,
    config.config.poolCreationFee,
  );
  const transaction = {
    to: LAUNCH.factory,
    data: built.data,
    value: built.value,
  };
  let simulationOk = false;
  let simulationError: string | null = null;
  if (input.account) {
    try {
      await publicClient.call({
        account: input.account,
        to: transaction.to,
        data: transaction.data,
        value: transaction.value,
      });
      simulationOk = true;
    } catch (error) {
      simulationError = error instanceof Error ? error.message : "Simulation failed.";
    }
  }
  return { config, transaction, simulationOk, simulationError };
}

export async function planMigrate(curve: Address): Promise<{ to: Address; data: Hex; value?: bigint }> {
  const blockNumber = await readHeadBlock();
  const plan = await curveClient(curve).planMigrateAtBlock(blockNumber);
  return plan.transaction;
}

export function parseLaunchReceipt(receipt: TransactionReceipt) {
  return parseAmmoraV4LaunchCreatedReceipt(receipt, LAUNCH.factory);
}

export function parseSwapReceipt(receipt: TransactionReceipt, curve: Address) {
  return parseAmmoraV4SwapReceipt(receipt, curve);
}

export { ammoraLaunchPoolV4Abi };
