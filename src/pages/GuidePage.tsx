import { Link } from "react-router-dom";
import { APP, CHAIN_ID, CORE, EXPLORER_URL, LAUNCH, RPC_URL } from "../lib/config";

export function GuidePage() {
  return (
    <div className="page narrow">
      <p className="eyebrow">GIWA Sepolia testnet</p>
      <h1>Getting started</h1>
      <p className="lede">
        GIWA PUMP runs entirely on GIWA Sepolia. Test ETH has no value. Every create, wrap, approve,
        buy, sell, and migrate stays in preview until you confirm in your wallet.
      </p>

      <section className="panel">
        <h2>Testnet walkthrough</h2>
        <ol className="steps">
          <li>
            Install MetaMask and click <strong>Connect wallet</strong>. The app requests GIWA Sepolia
            (chain ID {CHAIN_ID}) and can add the network with RPC {RPC_URL}.
          </li>
          <li>
            Fund the wallet with test ETH from the{" "}
            <a href={APP.faucetUrl} target="_blank" rel="noreferrer">
              GIWA faucet
            </a>{" "}
            or the{" "}
            <a href={APP.noditFaucetUrl} target="_blank" rel="noreferrer">
              Nodit faucet
            </a>
            .
          </li>
          <li>
            Open <Link to={`/token/${APP.featured.token}`}>Gradient Goblin (GOBLIN)</Link> from Discover. Curve buys spend WETH, so wrap
            ETH first if your WETH balance is short.
          </li>
          <li>
            Enter a buy or sell amount, review the SDK quote, minimum received, slippage, and fee split,
            then confirm only if the preview looks right.
          </li>
          <li>
            Launch a new token from <Link to="/create">Create</Link>. The form uses registered config #{APP.configId.toString()} and
            shows the creation fee and policy before any signature.
          </li>
          <li>
            Watch graduation progress. When the curve reaches the quote target it becomes ready to
            migrate; migration is a separate transaction.
          </li>
        </ol>
      </section>

      <details className="panel">
        <summary>Local setup</summary>
        <pre>{`git clone https://github.com/unity19999-design/Fleurflow.git
cd Fleurflow
npm install
npm run dev`}</pre>
        <p>
          The app pins <code>@ammora-protocol/sdk@0.4.4</code> and reads the SDK catalog{" "}
          <code>giwaSepoliaAutoRouteDeployment</code>. Production build: <code>npm run build</code>.
        </p>
      </details>

      <details className="panel">
        <summary>Network and deployment</summary>
        <dl className="facts">
          <div>
            <dt>Chain</dt>
            <dd>GIWA Sepolia · {CHAIN_ID}</dd>
          </div>
          <div>
            <dt>RPC</dt>
            <dd>{RPC_URL}</dd>
          </div>
          <div>
            <dt>Explorer</dt>
            <dd>
              <a href={EXPLORER_URL} target="_blank" rel="noreferrer">
                {EXPLORER_URL}
              </a>
            </dd>
          </div>
          <div>
            <dt>Factory</dt>
            <dd>{LAUNCH.factory}</dd>
          </div>
          <div>
            <dt>Config registry</dt>
            <dd>{CORE.configRegistry}</dd>
          </div>
          <div>
            <dt>Config ID</dt>
            <dd>{APP.configId.toString()}</dd>
          </div>
          <div>
            <dt>Operator</dt>
            <dd>{APP.operator}</dd>
          </div>
          <div>
            <dt>Featured token</dt>
            <dd>
              {APP.featured.name} ({APP.featured.symbol}) · token {APP.featured.token} · curve {APP.featured.curve}
            </dd>
          </div>
        </dl>
      </details>
    </div>
  );
}
