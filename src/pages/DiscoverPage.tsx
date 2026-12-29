import { useState } from "react";
import { Link } from "react-router-dom";
import { Identicon } from "../components/Identicon";
import { ProgressBar } from "../components/ProgressBar";
import { useMarket } from "../hooks/useMarket";
import { APP } from "../lib/config";
import { formatAmount, formatBps, formatWeth, shortAddress, statusLabel } from "../lib/format";

export function DiscoverPage() {
  const market = useMarket();
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const term = query.trim().toLowerCase().replace(/^\$/, "");
  const results = market.tokens
    .map((token, index) => ({ token, rank: index + 1 }))
    .filter(({ token }) => [token.name, token.symbol, token.token].some(value => value.toLowerCase().includes(term)));
  const featured = market.tokens.find((token) => token.featured) ?? market.tokens[0];
  const totalVolume = market.tokens.reduce((sum, token) => sum + token.wethVolume, 0n);
  const bonding = market.tokens.filter((token) => token.state.status === 1).length;

  return (
    <div className="page">
      <section className="hero-strip">
        <div className="hero-copy">
          <p className="eyebrow">GIWA Sepolia · Testnet</p>
          <h1>GIWA <em>PUMP</em></h1>
          <p>Discover and launch memecoins on GIWA.<br />Explore markets without a wallet.</p>
          <div className="hero-actions">
            <Link className="primary" to="/create">＋ Create token</Link>
            <Link to="/guide">Read guide →</Link>
          </div>
        </div>
      </section>
        <div className="stat-grid">
          <article>
            <span>Tokens</span>
            <strong>{market.tokens.length}</strong>
          </article>
          <article>
            <span>Bonding</span>
            <strong>{market.loading ? "…" : bonding}</strong>
          </article>
          <article>
            <span>Curve volume</span>
            <strong>{market.loading ? "…" : formatWeth(totalVolume, 4)}</strong>
          </article>
          <article>
            <span>Block</span>
            <strong>{market.blockNumber?.toString() ?? "…"}</strong>
          </article>
        </div>

      {market.error ? <p className="banner error">{market.error}</p> : null}

      {featured ? (
        <section className="featured-card">
          <div className="featured-id">
            <Identicon seed={featured.token} label={featured.symbol} />
            <div>
              <p className="eyebrow">Featured token</p>
              <h2>
                {featured.name} <span>${featured.symbol}</span>
              </h2>
              <p>
                {shortAddress(featured.token, 6)} · curve {shortAddress(featured.curve, 6)}
              </p>
            </div>
          </div>
          <div className="featured-metrics">
            <div>
              <span>Price</span>
              <strong>
                {featured.provisional ? "Syncing" : featured.priceWeth ? `${featured.priceWeth.toExponential(3)} WETH` : "—"}
              </strong>
            </div>
            <div>
              <span>WETH reserve</span>
              <strong>{featured.provisional ? "Syncing" : formatWeth(featured.wethReserve, 6)}</strong>
            </div>
            <div>
              <span>Volume</span>
              <strong>{featured.provisional ? "Syncing" : formatWeth(featured.wethVolume, 4)}</strong>
            </div>
            <div>
              <span>Status</span>
              <strong>{featured.provisional ? "Syncing" : statusLabel(featured.state.status)}</strong>
            </div>
          </div>
          {featured.provisional ? <span className="muted">Waiting for curve data…</span> :
            <ProgressBar progressBps={featured.progressBps} />}
          <Link className="primary inline" to={`/token/${featured.token}`}>
            Open market →
          </Link>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Leaderboard</h2>
          <input type="search" aria-label="Search tokens" placeholder="Name, ticker or address" value={query}
            onChange={event => setQuery(event.target.value)} />
          <button type="button" className="ghost" disabled={refreshing} onClick={async () => {
            setRefreshing(true);
            try { await market.reload(); } finally { setRefreshing(false); }
          }}>
            {refreshing ? "Updating…" : "↻ Refresh"}
          </button>
        </div>
        {market.loading && market.tokens.length === 0 ? (
          <p className="muted">Reading live GIWA Sepolia curves…</p>
        ) : market.tokens.length === 0 ? (
          <p className="muted">
            {market.error
              ? "Live reads are retrying. GOBLIN will appear as soon as GIWA Sepolia responds."
              : `No config #${APP.configId.toString()} launches found yet.`}
          </p>
        ) : (
          results.length === 0 ? <p role="status">No matches. <button className="ghost" onClick={() => setQuery("")}>Clear search</button></p> :
          <>
          <div className="leader-cards">
            {results.map(({ token, rank }) => (
              <Link key={token.token} to={`/token/${token.token}`} className="leader-card">
                <div className="token-link">
                  <Identicon seed={token.token} label={token.symbol} />
                  <span>
                    <strong>
                      {rank}. {token.name}
                    </strong>
                    <small>
                      ${token.symbol}
                      {token.featured ? " · featured" : ""}
                    </small>
                  </span>
                </div>
                <dl className="facts compact">
                  <div>
                    <dt>Price (WETH)</dt>
                    <dd>{token.provisional ? "Syncing" : token.priceWeth ? token.priceWeth.toExponential(3) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Progress</dt>
                    <dd>{token.provisional ? "Syncing" : `${(token.progressBps / 100).toFixed(2)}%`}</dd>
                  </div>
                  <div>
                    <dt>WETH reserve</dt>
                    <dd>{token.provisional ? "Syncing" : formatAmount(token.wethReserve, 18, 6)}</dd>
                  </div>
                  <div>
                    <dt>Volume (WETH)</dt>
                    <dd>{token.provisional ? "Syncing" : formatAmount(token.wethVolume, 18, 4)}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>{token.provisional ? "Syncing" : statusLabel(token.state.status)}</dd>
                  </div>
                </dl>
              </Link>
            ))}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Token</th>
                  <th>Price (WETH)</th>
                  <th>Progress</th>
                  <th>WETH reserve</th>
                  <th>Volume (WETH)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {results.map(({ token, rank }) => (
                  <tr key={token.token} className={token.featured ? "featured-row" : undefined}>
                    <td>{rank}</td>
                    <td>
                      <Link to={`/token/${token.token}`} className="token-link">
                        <Identicon seed={token.token} label={token.symbol} />
                        <span>
                          <strong>{token.name}</strong>
                          <small>
                            ${token.symbol}
                            {token.featured ? " · featured" : ""}
                          </small>
                        </span>
                      </Link>
                    </td>
                    <td>{token.provisional ? "Syncing" : token.priceWeth ? token.priceWeth.toExponential(3) : "—"}</td>
                    <td>{token.provisional ? "Syncing" : `${(token.progressBps / 100).toFixed(2)}%`}</td>
                    <td>{token.provisional ? "Syncing" : formatAmount(token.wethReserve, 18, 6)}</td>
                    <td>{token.provisional ? "Syncing" : formatAmount(token.wethVolume, 18, 4)}</td>
                    <td>
                      <span className={`status status-${token.state.status}`}>
                        {token.provisional ? "Syncing" : statusLabel(token.state.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
      {market.config ? (
        <section className="config-banner">
          <div>
            <span className="eyebrow">Registered launch config</span>
            <h2>
              Config #{market.config.configId.toString()} · {market.config.enabled ? "Enabled" : "Disabled"}
            </h2>
            <p>
              Operator {shortAddress(market.config.identity.owner, 6)} · trade fee{" "}
              {formatBps(market.config.tradeFeeBps)} · graduation target{" "}
              {formatWeth(market.config.config.migrationQuoteThreshold, 2)}
            </p>
          </div>
          <div className="fee-note">
            Preferred owner fee {APP.preferredOwnerFeePercent}% is{" "}
            {market.config.preferredFeeSupported ? "supported" : "not on this immutable config"}. Live
            trade fee is {market.config.tradeFeePercent}%.
          </div>
        </section>
      ) : (
        <section className="config-banner">
          <div>
            <span className="eyebrow">Registered launch config</span>
            <h2>Config #{APP.configId.toString()}</h2>
            <p>Operator {shortAddress(APP.operator, 6)} · saved launch stays visible while the fee snapshot syncs.</p>
          </div>
        </section>
      )}

    </div>
  );
}
