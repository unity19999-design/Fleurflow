import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { WalletState } from "../App";
import { Identicon } from "../components/Identicon";
import { ReviewDialog } from "../components/ReviewDialog";
import {
  parseLaunchReceipt,
  previewCreateLaunch,
  type LaunchConfigView,
} from "../lib/ammora";
import { APP, explorerTx } from "../lib/config";
import { formatBps, formatWeth, shortAddress } from "../lib/format";
import { encodeMetadataUri } from "../lib/metadata";
import { sendReviewedTransaction, waitForSuccess } from "../lib/tx";
import { walletErrorMessage } from "../lib/wallet";

export function CreatePage({
  wallet,
  config,
}: {
  wallet: WalletState;
  config: LaunchConfigView | null;
}) {
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewCreateLaunch>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ hash: string; token: string; curve: string } | null>(null);

  const metadataURI = useMemo(
    () => encodeMetadataUri({ name: name.trim(), symbol: symbol.trim().toUpperCase(), description: description.trim() }),
    [name, symbol, description],
  );

  const canPreview = name.trim().length >= 2 && /^[A-Za-z0-9]{2,12}$/.test(symbol.trim());

  async function openPreview() {
    setError(null);
    setResult(null);
    setPreviewing(true);
    try {
      const next = await previewCreateLaunch({
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        metadataURI,
        account: wallet.account ?? undefined,
      });
      setPreview(next);
      setPreviewOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not build a launch preview.");
    } finally {
      setPreviewing(false);
    }
  }

  async function confirmCreate() {
    if (!preview || !wallet.walletClient || !wallet.account) return;
    if (!wallet.onGiwa) {
      await wallet.switchNetwork();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const hash = await sendReviewedTransaction(wallet.walletClient, wallet.account, preview.transaction);
      const receipt = await waitForSuccess(hash);
      const created = parseLaunchReceipt(receipt);
      setResult({ hash, token: created.token, curve: created.curve });
      setPreviewOpen(false);
    } catch (err) {
      setError(walletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const live = preview?.config ?? config;

  return (
    <div className="page narrow">
      <p className="eyebrow">Create on config #{APP.configId.toString()}</p>
      <h1>Launch a new memecoin</h1>
      <p className="lede">
        Token creation uses the already-registered GIWA PUMP policy. Review the factory call, fee, and
        immutable curve settings before MetaMask asks you to sign.
      </p>

      <section className="panel form-panel">
        <div className="token-link draft">
          <Identicon seed={symbol} label={symbol || "?"} />
          <div><strong>{name.trim() || "Token name"}</strong><small>${symbol.trim() || "SYMBOL"} · Draft</small></div>
        </div>
        <label>
          Token name (2–32 characters)
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="River Otter" maxLength={32} />
        </label>
        <label>
          Symbol (2–12 letters or digits)
          <input
            value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
            placeholder="OTTER"
            maxLength={12}
          />
        </label>
        <label>
          Description · {description.length}/240
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A short testnet launch on GIWA PUMP."
            rows={4}
            maxLength={240}
          />
        </label>
        <button type="button" className="primary" disabled={!canPreview || previewing} onClick={() => void openPreview()}>
          {previewing ? "Building preview…" : "Preview launch transaction"}
        </button>
        {!config ? <p className="muted">Loading the live config #252 policy…</p> : null}
        {error ? <p className="form-error">{error}</p> : null}
      </section>

      {live ? (
        <section className="panel">
          <h2>Approved launch configuration</h2>
          <p>
            Preferred owner fee {APP.preferredOwnerFeePercent}% is not a writable setting on this
            launchpad. Config #{APP.configId.toString()} is already registered, so the live fee schedule
            below is the only supported policy.
          </p>
          <div className="preset-row">
            {APP.feePresetsPercent.map((preset) => {
              const supported = Math.abs(preset - live.tradeFeePercent) < 0.001;
              return (
                <span key={preset} className={`preset ${supported ? "active" : "disabled"}`}>
                  {preset}% {supported ? "live" : "unsupported"}
                </span>
              );
            })}
          </div>
          <dl className="facts">
            <div>
              <dt>Trade fee</dt>
              <dd>{formatBps(live.tradeFeeBps)}</dd>
            </div>
            <div>
              <dt>Owner / partner share</dt>
              <dd>{(100 - live.config.creatorShareOfNonProtocolBps / 100).toFixed(0)}% of non-protocol fees</dd>
            </div>
            <div>
              <dt>Creation fee</dt>
              <dd>{formatWeth(live.config.poolCreationFee, 6)}</dd>
            </div>
            <div>
              <dt>Graduation target</dt>
              <dd>{formatWeth(live.config.migrationQuoteThreshold, 4)}</dd>
            </div>
            <div>
              <dt>Token decimals</dt>
              <dd>{live.config.tokenDecimals}</dd>
            </div>
            <div>
              <dt>Partner recipient</dt>
              <dd>{shortAddress(live.config.partnerRecipient, 6)}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      {result ? (
        <section className="panel success">
          <h2>Launch confirmed</h2>
          <p>
            Token {shortAddress(result.token, 6)} · curve {shortAddress(result.curve, 6)}
          </p>
          <div className="row-actions">
            <Link className="primary inline" to={`/token/${result.token}`}>
              Open market
            </Link>
            <a href={explorerTx(result.hash)} target="_blank" rel="noreferrer">
              View receipt
            </a>
          </div>
        </section>
      ) : null}

      <ReviewDialog
        title="Review token launch"
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        confirmLabel={wallet.connected ? "Confirm and sign in wallet" : "Connect wallet to continue"}
        confirming={busy}
        confirmDisabled={!preview}
        onConfirm={() => {
          if (!wallet.connected) {
            void wallet.connect();
            return;
          }
          void confirmCreate();
        }}
      >
        {preview && live ? (
          <dl className="facts">
            <div>
              <dt>Name / symbol</dt>
              <dd>
                {name.trim()} (${symbol.trim().toUpperCase()})
              </dd>
            </div>
            <div>
              <dt>Config</dt>
              <dd>
                #{APP.configId.toString()} · hash {shortAddress(live.configHash, 6)}
              </dd>
            </div>
            <div>
              <dt>Factory</dt>
              <dd>{preview.transaction.to}</dd>
            </div>
            <div>
              <dt>Creation fee</dt>
              <dd>{formatWeth(preview.transaction.value, 6)} plus gas</dd>
            </div>
            <div>
              <dt>Trade fee</dt>
              <dd>{formatBps(live.tradeFeeBps)}</dd>
            </div>
            <div>
              <dt>Graduation</dt>
              <dd>{formatWeth(live.config.migrationQuoteThreshold, 4)} reserve</dd>
            </div>
            <div>
              <dt>Simulation</dt>
              <dd>
                {wallet.account
                  ? preview.simulationOk
                    ? "Call succeeded at the current block"
                    : preview.simulationError ?? "Not simulated"
                  : "Connect a wallet to simulate"}
              </dd>
            </div>
          </dl>
        ) : null}
        <p className="muted">No signature is requested until you confirm this preview.</p>
      </ReviewDialog>
    </div>
  );
}
