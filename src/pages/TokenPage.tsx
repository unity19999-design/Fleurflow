import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { WalletState } from "../App";
import { Identicon } from "../components/Identicon";
import { ProgressBar } from "../components/ProgressBar";
import { ReviewDialog } from "../components/ReviewDialog";
import {
  buildApproveTx,
  buildWrapTx,
  initialMarketFor,
  loadTokenMarket,
  planCurveTrade,
  planMigrate,
  quoteBuy,
  quoteSell,
  readAllowance,
  readBalances,
  type LaunchConfigView,
  type TokenMarket,
  type TradeQuote,
} from "../lib/ammora";
import { friendlyRpcError } from "../lib/chain";
import { APP, explorerAddress, explorerTx } from "../lib/config";
import { formatAmount, formatBps, formatWeth, parseAmount, shortAddress, statusLabel } from "../lib/format";
import { sendReviewedTransaction, waitForSuccess } from "../lib/tx";
import { walletErrorMessage } from "../lib/wallet";

type PendingAction =
  | { kind: "wrap"; amount: bigint }
  | { kind: "approve"; token: `0x${string}`; spender: `0x${string}`; amount: bigint }
  | { kind: "trade"; direction: "buy" | "sell"; quote: TradeQuote }
  | { kind: "migrate" };

export function TokenPage({
  wallet,
  config,
}: {
  wallet: WalletState;
  config: LaunchConfigView | null;
}) {
  const { address = "" } = useParams();
  const [market, setMarket] = useState<TokenMarket | null>(() => initialMarketFor(address));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [direction, setDirection] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("0.01");
  const [slippageBps, setSlippageBps] = useState<number>(APP.defaultSlippageBps);
  const [quote, setQuote] = useState<TradeQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [balances, setBalances] = useState<{ native: bigint; weth: bigint; token: bigint } | null>(null);
  const [review, setReview] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const next = await loadTokenMarket(address);
      setMarket(next);
      setLoadError(null);
      if (wallet.account) {
        setBalances(await readBalances(wallet.account, next.token));
      }
    } catch (err) {
      setLoadError(friendlyRpcError(err));
    }
  }, [address, wallet.account]);

  useEffect(() => {
    setMarket(initialMarketFor(address));
    setLoadError(null);
  }, [address]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const decimals = direction === "buy" ? 18 : market?.decimals ?? 9;
  const rawAmount = useMemo(() => parseAmount(amount, decimals), [amount, decimals]);

  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
  }, [direction, amount, slippageBps]);

  const curveAddress = market?.curve;
  const curveStatus = market?.state.status;
  const provisional = Boolean(market?.provisional);
  const creatorShare = config?.config.creatorShareOfNonProtocolBps;

  useEffect(() => {
    if (!curveAddress || provisional || !rawAmount || curveStatus !== 1 || creatorShare === undefined) {
      setQuote(null);
      setQuoting(false);
      return;
    }
    let cancelled = false;
    const id = window.setTimeout(() => {
      setQuoting(true);
      const request =
        direction === "buy"
          ? quoteBuy({
              curve: curveAddress,
              amountIn: rawAmount,
              slippageBps,
              creatorShareOfNonProtocolBps: creatorShare,
            })
          : quoteSell({
              curve: curveAddress,
              amountIn: rawAmount,
              slippageBps,
              creatorShareOfNonProtocolBps: creatorShare,
            });
      void request
        .then((next) => {
          if (cancelled) return;
          setQuote(next);
          setQuoteError(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : "Quote failed.");
        })
        .finally(() => {
          if (!cancelled) setQuoting(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [curveAddress, curveStatus, creatorShare, rawAmount, direction, slippageBps, provisional]);

  async function openTradePreview() {
    if (!market || !rawAmount || !quote) return;
    setTxError(null);
    if (quote.fill.kind === "terminal-dust" || quote.wouldLeaveTerminalDust) {
      setTxError("This amount is unsafe at the graduation boundary. Adjust the size and preview again.");
      return;
    }
    if (!wallet.account) {
      setReview({ kind: "trade", direction, quote });
      return;
    }
    const bals = await readBalances(wallet.account, market.token);
    setBalances(bals);
    if (direction === "buy" && bals.weth < rawAmount) {
      const missing = rawAmount - bals.weth;
      if (bals.native < missing) {
        setTxError("Not enough WETH or ETH to fund this buy. Wrap test ETH first.");
        return;
      }
      setReview({ kind: "wrap", amount: missing });
      return;
    }
    const tokenIn = direction === "buy" ? market.state.quoteToken : market.token;
    const allowance = await readAllowance(tokenIn, wallet.account, market.curve);
    if (allowance < rawAmount) {
      setReview({ kind: "approve", token: tokenIn, spender: market.curve, amount: rawAmount });
      return;
    }
    setReview({ kind: "trade", direction, quote });
  }

  async function confirmReview() {
    if (!review) return;
    if (!wallet.connected) {
      await wallet.connect();
      return;
    }
    if (!wallet.onGiwa) {
      await wallet.switchNetwork();
      return;
    }
    if (!wallet.walletClient || !wallet.account || !market) return;
    setBusy(true);
    setTxError(null);
    try {
      if (review.kind === "wrap") {
        const hash = await sendReviewedTransaction(wallet.walletClient, wallet.account, buildWrapTx(review.amount));
        await waitForSuccess(hash);
        setTxHash(hash);
        setReview(null);
        await reload();
        return;
      }
      if (review.kind === "approve") {
        const hash = await sendReviewedTransaction(
          wallet.walletClient,
          wallet.account,
          buildApproveTx(review.token, review.spender, review.amount),
        );
        await waitForSuccess(hash);
        setTxHash(hash);
        setReview(null);
        return;
      }
      if (review.kind === "migrate") {
        const tx = await planMigrate(market.curve);
        const hash = await sendReviewedTransaction(wallet.walletClient, wallet.account, tx);
        await waitForSuccess(hash);
        setTxHash(hash);
        setReview(null);
        await reload();
        return;
      }
      const plan = await planCurveTrade({
        curve: market.curve,
        amountIn: rawAmount!,
        direction: review.direction,
        slippageBps,
        recipient: wallet.account,
      });
      const hash = await sendReviewedTransaction(wallet.walletClient, wallet.account, plan.transaction);
      await waitForSuccess(hash);
      setTxHash(hash);
      setReview(null);
      await reload();
    } catch (err) {
      setTxError(walletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loadError && !market) {
    return (
      <div className="page">
        <p className="form-error">{loadError}</p>
        <div className="row-actions">
          <button type="button" className="primary" onClick={() => void reload()}>
            Retry live read
          </button>
          <Link to="/">Back to discover</Link>
        </div>
      </div>
    );
  }

  if (!market) {
    return (
      <div className="page">
        <p className="muted">Loading live curve state…</p>
      </div>
    );
  }

  return (
    <div className="page token-layout">
      <section className="panel token-main">
        <Link to="/" className="back-link">
          ← Discover
        </Link>
        <div className="featured-id token-hero">
          <Identicon seed={market.token} label={market.symbol} />
          <div>
            <p className="eyebrow">
              Config #{market.configId.toString()}
              {market.featured ? " · featured" : ""}
            </p>
            <h1>
              {market.name} <span>${market.symbol}</span>
            </h1>
            <p>
              Token{" "}
              <a href={explorerAddress(market.token)} target="_blank" rel="noreferrer">
                {shortAddress(market.token, 6)}
              </a>{" "}
              · curve{" "}
              <a href={explorerAddress(market.curve)} target="_blank" rel="noreferrer">
                {shortAddress(market.curve, 6)}
              </a>
            </p>
          </div>
        </div>
        {loadError ? <p className="form-error">{loadError} Showing the saved launch.</p> : null}
        <div className="featured-metrics">
          <div>
            <span>Price</span>
            <strong>
              {market.provisional ? "Syncing" : market.priceWeth ? `${market.priceWeth.toExponential(3)} WETH` : "—"}
            </strong>
          </div>
          <div>
            <span>WETH reserve</span>
            <strong>{market.provisional ? "Syncing" : formatWeth(market.wethReserve, 6)}</strong>
          </div>
          <div>
            <span>Volume</span>
            <strong>{market.provisional ? "Syncing" : formatWeth(market.wethVolume, 4)}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{market.provisional ? "Syncing" : statusLabel(market.state.status)}</strong>
          </div>
        </div>
        {market.provisional ? <p className="muted">Waiting for curve data…</p> : (
          <>
            <ProgressBar progressBps={market.progressBps}
              label={`Graduation · ${formatWeth(market.progressCurrent, 6)} / ${formatWeth(market.progressTarget, 4)}`} />
            <dl className="facts">
              <div><dt>Snapshot block</dt><dd>{market.asOfBlock.toString()}</dd></div>
              <div><dt>Current fee</dt><dd>{formatBps(market.state.currentFeeBps)}</dd></div>
              <div><dt>Creator</dt><dd>{shortAddress(market.creator, 6)}</dd></div>
            </dl>
          </>
        )}
        {market.state.status === 2 ? (
          <button type="button" className="primary" onClick={() => setReview({ kind: "migrate" })}>
            Preview migration
          </button>
        ) : null}
        {market.migrated ? (
          <p>
            Graduated pool{" "}
            <a href={explorerAddress(market.canonicalPool)} target="_blank" rel="noreferrer">
              {shortAddress(market.canonicalPool, 6)}
            </a>
          </p>
        ) : null}
      </section>

      <aside className="panel trade-panel">
        <h2>Trade <span>${market.symbol}</span></h2>
        <div className="tabs">
          <button
            type="button"
            aria-pressed={direction === "buy"}
            className={direction === "buy" ? "active" : ""}
            onClick={() => {
              setDirection("buy");
              setAmount("0.01");
            }}
          >
            Buy
          </button>
          <button
            type="button"
            aria-pressed={direction === "sell"}
            className={direction === "sell" ? "active" : ""}
            onClick={() => {
              setDirection("sell");
              setAmount("");
            }}
          >
            Sell
          </button>
        </div>
        <label>
          {direction === "buy" ? "Spend WETH" : `Sell ${market.symbol}`}
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Slippage
          <select value={slippageBps} onChange={(e) => setSlippageBps(Number(e.target.value))}>
            <option value={50}>0.50%</option>
            <option value={100}>1.00%</option>
            <option value={200}>2.00%</option>
            <option value={500}>5.00%</option>
          </select>
        </label>
        {balances ? (
          <p className="muted">
            ETH {formatAmount(balances.native, 18, 4)} · WETH {formatAmount(balances.weth, 18, 4)} ·{" "}
            {market.symbol} {formatAmount(balances.token, market.decimals, 2)}
          </p>
        ) : (
          <p className="muted">Connect a wallet to see balances. Quotes work without connecting.</p>
        )}
        {quote ? (
          <dl className="facts compact">
            <div>
              <dt>Expected out</dt>
              <dd>
                {direction === "buy"
                  ? `${formatAmount(quote.amountOut, market.decimals, 4)} ${market.symbol}`
                  : formatWeth(quote.amountOut, 6)}
              </dd>
            </div>
            <div>
              <dt>Minimum received</dt>
              <dd>
                {direction === "buy"
                  ? `${formatAmount(quote.minimumAmountOut, market.decimals, 4)} ${market.symbol}`
                  : formatWeth(quote.minimumAmountOut, 6)}
              </dd>
            </div>
            <div>
              <dt>Trade fee</dt>
              <dd>{formatWeth(quote.fee, 6)}</dd>
            </div>
            <div>
              <dt>Protocol / owner / creator</dt>
              <dd>
                {formatAmount(quote.feeBreakdown.protocolFeeNet, 18, 6)} /{" "}
                {formatAmount(quote.feeBreakdown.partnerFee, 18, 6)} /{" "}
                {formatAmount(quote.feeBreakdown.creatorFee, 18, 6)} WETH
              </dd>
            </div>
            <div>
              <dt>Fill</dt>
              <dd>{quote.fill.kind}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted">
            {provisional
              ? "Showing the saved GOBLIN launch. Quotes start once the live curve syncs."
              : quoting
                ? "Quoting the live bonding curve…"
                : (quoteError ?? "Enter an amount to preview a live SDK quote.")}
          </p>
        )}
        <button
          type="button"
          className="primary"
          disabled={!quote || market.state.status !== 1}
          onClick={() => void openTradePreview()}
        >
          Preview {direction}
        </button>
        {txError ? <p className="form-error">{txError}</p> : null}
        {txHash ? (
          <p>
            Last transaction{" "}
            <a href={explorerTx(txHash)} target="_blank" rel="noreferrer">
              {shortAddress(txHash, 6)}
            </a>
          </p>
        ) : null}
      </aside>

      <ReviewDialog
        title={
          review?.kind === "wrap"
            ? "Review WETH wrap"
            : review?.kind === "approve"
              ? "Review token approval"
              : review?.kind === "migrate"
                ? "Review graduation migration"
                : `Review ${direction}`
        }
        open={Boolean(review)}
        onClose={() => setReview(null)}
        confirmLabel={wallet.connected ? "Confirm and sign in wallet" : "Connect wallet to continue"}
        confirming={busy}
        onConfirm={() => void confirmReview()}
      >
        {review?.kind === "wrap" ? (
          <p>Wrap {formatWeth(review.amount, 6)} so the curve can pull WETH. This preview does not sign yet.</p>
        ) : null}
        {review?.kind === "approve" ? (
          <p>
            Approve {formatAmount(review.amount, review.token.toLowerCase() === market.token.toLowerCase() ? market.decimals : 18, 6)}{" "}
            for curve {shortAddress(review.spender, 6)}. Exact allowance only.
          </p>
        ) : null}
        {review?.kind === "trade" ? (
          <dl className="facts">
            <div>
              <dt>Side</dt>
              <dd>{review.direction}</dd>
            </div>
            <div>
              <dt>Amount in</dt>
              <dd>
                {review.direction === "buy"
                  ? formatWeth(review.quote.amountIn, 6)
                  : `${formatAmount(review.quote.amountIn, market.decimals, 4)} ${market.symbol}`}
              </dd>
            </div>
            <div>
              <dt>Minimum received</dt>
              <dd>
                {review.direction === "buy"
                  ? `${formatAmount(review.quote.minimumAmountOut, market.decimals, 4)} ${market.symbol}`
                  : formatWeth(review.quote.minimumAmountOut, 6)}
              </dd>
            </div>
            <div>
              <dt>Slippage</dt>
              <dd>{formatBps(review.quote.slippageBps)}</dd>
            </div>
            <div>
              <dt>Owner fee</dt>
              <dd>{formatWeth(review.quote.feeBreakdown.partnerFee, 6)}</dd>
            </div>
            <div>
              <dt>Protocol fee</dt>
              <dd>{formatWeth(review.quote.feeBreakdown.protocolFeeNet, 6)}</dd>
            </div>
          </dl>
        ) : null}
        {review?.kind === "migrate" ? (
          <p>Migrate this ready curve to its destination pool. Anyone can submit this once the final buy lands.</p>
        ) : null}
        <p className="muted">The wallet signature request happens only after you confirm.</p>
      </ReviewDialog>
    </div>
  );
}
