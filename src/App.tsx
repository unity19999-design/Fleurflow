import { NavLink, Route, Routes } from "react-router-dom";
import { APP, CHAIN_ID } from "./lib/config";
import { shortAddress } from "./lib/format";
import { useLaunchConfig } from "./hooks/useLaunchConfig";
import { useWallet } from "./hooks/useWallet";
import { CreatePage } from "./pages/CreatePage";
import { DiscoverPage } from "./pages/DiscoverPage";
import { GuidePage } from "./pages/GuidePage";
import { TokenPage } from "./pages/TokenPage";

export default function App() {
  const wallet = useWallet();
  const launch = useLaunchConfig();

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <span className="brand-mark">GP</span>
          <span>
            <strong>{APP.name}</strong>
            <small>GIWA Sepolia · {CHAIN_ID}</small>
          </span>
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end>
            Discover
          </NavLink>
          <NavLink to="/create">Create</NavLink>
          <NavLink to="/guide">Guide</NavLink>
        </nav>
        <div className="wallet-cluster">
          <span className={`network-pill ${wallet.onGiwa ? "ok" : "warn"}`}>
            {wallet.connected ? (wallet.onGiwa ? "GIWA Sepolia" : "Wrong network") : "Read-only"}
          </span>
          {wallet.connected && !wallet.onGiwa ? (
            <button type="button" className="primary" onClick={() => void wallet.switchNetwork()} disabled={wallet.busy}>
              Switch to GIWA
            </button>
          ) : null}
          {wallet.connected ? (
            <button type="button" className="wallet-btn" onClick={wallet.disconnect}>
              {shortAddress(wallet.account ?? "")}
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => void wallet.connect()} disabled={wallet.busy}>
              {wallet.busy ? "Connecting…" : "Connect wallet"}
            </button>
          )}
        </div>
      </header>

      {wallet.error ? <div className="banner error">{wallet.error}</div> : null}
      {launch.error ? <div className="banner error">Live GIWA read failed: {launch.error}</div> : null}

      <main>
        <Routes>
          <Route path="/" element={<DiscoverPage />} />
          <Route path="/token/:address" element={<TokenPage wallet={wallet} config={launch.config} />} />
          <Route path="/create" element={<CreatePage wallet={wallet} config={launch.config} />} />
          <Route path="/guide" element={<GuidePage />} />
        </Routes>
      </main>

      <footer className="footer">
        <div>
          <strong>Powered by Ammora</strong>
          <span>Bonding curves, quotes, and graduation on GIWA Sepolia testnet.</span>
        </div>
        <div className="footer-links">
          <a href={APP.docsUrl} target="_blank" rel="noreferrer">
            Ammora docs
          </a>
          <a href={APP.buildersUrl} target="_blank" rel="noreferrer">
            Builder program
          </a>
        </div>
      </footer>
    </div>
  );
}

export type WalletState = ReturnType<typeof useWallet>;
