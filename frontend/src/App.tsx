import { FormEvent, useMemo, useState } from "react";

type Network = "mainnet" | "testnet" | "signet";
type Policy = "lowest-ttft" | "lowest-cost" | "tee-only";

type Challenge = {
  invoice: string;
  macaroon: string;
  payment_hash: string;
  amount_sats: number;
  caveats: Record<string, unknown>;
};

type Scan = {
  source: string;
  address: string;
  network: string;
  address_type: string;
  stats: { tx_count: number; spent_txo_count: number; balance_sats: number };
  nonce: {
    sig_count: number;
    duplicate_r: Array<{ r: string; count: number }>;
    lsb_skew: { flagged: boolean; low6_mode: string | null; stuck_bits: number[] };
    lattice_feasible: boolean;
    lattice_threshold: number;
    nonce_bias_risk: string;
  };
  risk: {
    quantum_risk: string;
    nonce_bias_risk: string;
    exposed_pubkey: boolean;
    address_reuse: boolean;
    overall_score: number;
    overall_label: string;
    recommended_actions: string[];
  };
  notes: string[];
};

type Telemetry = {
  subnet: string;
  netuid: number;
  model: string;
  mode: string;
  ttft_ms: number;
  tpot_ms: number;
  tokens_per_sec: number;
  cost_usd: number;
  cost_sats: number;
  tee: boolean;
  error?: string;
};

type Report = {
  scan: Scan;
  quantum: Record<string, unknown>;
  lattice: Record<string, unknown>;
  inference: { text: string; telemetry: Telemetry; attempts: Telemetry[]; failover: boolean };
  probes: Telemetry[];
  checklist: string[];
  receipt: { sats_spent: number; subnet: string; ttft_ms: number; tokens: number };
  mandate: { spent: number; remaining: number; cap: number; reverted: boolean; error?: string };
};

const FIXTURE = "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c";

async function json<T>(url: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const response = await fetch(url, init);
  const body = (await response.json()) as T;
  return { status: response.status, body };
}

export default function App() {
  const [address, setAddress] = useState(FIXTURE);
  const [network, setNetwork] = useState<Network>("testnet");
  const [policy, setPolicy] = useState<Policy>("lowest-ttft");
  const [fixture, setFixture] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [preview, setPreview] = useState<Scan | null>(null);

  const riskClass = useMemo(() => {
    const label = report?.scan.risk.overall_label ?? preview?.risk.overall_label;
    if (label === "HIGH" || label === "CRITICAL") return "high";
    if (label === "MEDIUM") return "mid";
    return "low";
  }, [report, preview]);

  async function loadPreview() {
    setError("");
    const query = new URLSearchParams({
      address,
      network,
      fixture: fixture ? "1" : "0",
    });
    const { status, body } = await json<Scan & { error?: string }>(`/v1/scan?${query}`);
    if (status !== 200) throw new Error(body.error ?? "scan failed");
    setPreview(body);
  }

  async function startAudit(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    setReport(null);
    try {
      await loadPreview();
      const { status, body } = await json<Challenge & { error?: string }>("/v1/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, network, fixture, routing_policy: policy }),
      });
      if (status !== 402) throw new Error(body.error ?? "expected HTTP 402 challenge");
      setChallenge(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "audit failed");
    } finally {
      setBusy(false);
    }
  }

  async function payAndRedeem() {
    if (!challenge) return;
    setBusy(true);
    setError("");
    try {
      const paid = await json<{ preimage?: string; error?: string }>("/v1/l402/demo-pay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payment_hash: challenge.payment_hash }),
      });
      if (paid.status !== 200 || !paid.body.preimage) throw new Error(paid.body.error ?? "demo pay failed");
      const redeemed = await json<Report & { error?: string }>("/v1/audit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `L402 ${challenge.macaroon}:${paid.body.preimage}`,
        },
        body: JSON.stringify({ address, network, fixture, routing_policy: policy }),
      });
      if (redeemed.status !== 200) throw new Error(redeemed.body.error ?? "redeem failed");
      setReport(redeemed.body);
      setChallenge(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "payment failed");
    } finally {
      setBusy(false);
    }
  }

  const scan = report?.scan ?? preview;

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <div className="shield">KG</div>
          <div>
            <h1>KeyGuard</h1>
            <p className="tag">Bitcoin to Bittensor, in today’s era. Scan keys, route inference, settle in sats.</p>
          </div>
        </div>
        <div className="pills">
          <span className="pill">SN48 Quantum</span>
          <span className="pill">SN64 Chutes</span>
          <span className="pill">SN53 engy</span>
          <span className="pill">SN4 Targon</span>
          <span className="pill">L402 / pi402</span>
        </div>
      </header>

      <form className="panel" onSubmit={startAudit}>
        <div className="row">
          <div>
            <label htmlFor="address">Bitcoin address</label>
            <input id="address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="bc1p… / bc1q… / 1… / tb1…" />
          </div>
          <div>
            <label htmlFor="network">Network</label>
            <select id="network" value={network} onChange={(e) => setNetwork(e.target.value as Network)}>
              <option value="mainnet">Mainnet</option>
              <option value="testnet">Testnet</option>
              <option value="signet">Signet</option>
            </select>
          </div>
          <div>
            <label htmlFor="policy">Routing policy</label>
            <select id="policy" value={policy} onChange={(e) => setPolicy(e.target.value as Policy)}>
              <option value="lowest-ttft">lowest-ttft</option>
              <option value="lowest-cost">lowest-cost</option>
              <option value="tee-only">tee-only</option>
            </select>
          </div>
        </div>
        <div className="actions">
          <button className="btn" disabled={busy} type="submit">{busy ? "Working…" : "Pay 42 sats & audit"}</button>
          <button
            className="btn secondary"
            type="button"
            onClick={() => {
              setFixture(true);
              setAddress(FIXTURE);
              setNetwork("testnet");
            }}
          >
            Load demo fixture
          </button>
          <label style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
            <input type="checkbox" checked={fixture} onChange={(e) => setFixture(e.target.checked)} />
            Offline fixture mode
          </label>
        </div>
        {error ? <p className="error">{error}</p> : null}
        <p className="note">Judges can stay in fixture mode. Live scans query public Mempool.space data and never ask for a private key.</p>
      </form>

      {scan ? (
        <section className="panel">
          <h2>Layer 1 · Address scan</h2>
          <p className="note">{scan.address} · {scan.address_type} · {scan.network} · {scan.source}</p>
          <div className="cards">
            <div className="card"><b>Overall risk</b><strong className={riskClass}>{scan.risk.overall_label} {scan.risk.overall_score}</strong></div>
            <div className="card"><b>Quantum / pubkey</b><strong>{scan.risk.exposed_pubkey ? "EXPOSED" : "hidden"} · {scan.risk.quantum_risk}</strong></div>
            <div className="card"><b>Nonce bias</b><strong>{scan.nonce.nonce_bias_risk} · {scan.nonce.sig_count} sigs</strong></div>
          </div>
          <p className="note">
            Duplicate r: {scan.nonce.duplicate_r.length} · LSB skew: {scan.nonce.lsb_skew.flagged ? "flagged" : "clear"} ·
            Lattice counter: {scan.nonce.sig_count} vs ~{scan.nonce.lattice_threshold}
          </p>
        </section>
      ) : null}

      {report ? (
        <div className="grid">
          <section className="panel">
            <h2>Layer 2 · Quantum & lattice</h2>
            <p><b>SN48 mode:</b> {String(report.quantum.mode)} — {String(report.quantum.honest_label ?? "")}</p>
            <p className="mono">{String(report.quantum.circuit ?? "")}</p>
            <p><b>Safe LLL demo:</b> recovered={String(report.lattice.recovered)} in {String(report.lattice.elapsed_seconds)}s on a disposable key.</p>
            <p className="note">{String(report.lattice.disclaimer ?? "")}</p>
            <h2>Layer 4 · Receipt</h2>
            <p>{report.receipt.sats_spent} sats · {report.receipt.subnet} · TTFT {report.receipt.ttft_ms} ms · {report.receipt.tokens} tokens</p>
            <p className="note">Mandate {report.mandate.spent}/{report.mandate.cap} sats spent · remaining {report.mandate.remaining}{report.mandate.reverted ? " · OverCap" : ""}</p>
          </section>
          <section className="panel">
            <h2>Layer 3 · Subnet telemetry</h2>
            <table>
              <thead>
                <tr><th>Subnet</th><th>TTFT</th><th>TPOT</th><th>tok/s</th><th>USD</th><th>sats</th></tr>
              </thead>
              <tbody>
                {report.probes.map((row) => (
                  <tr key={row.netuid}>
                    <td>SN{row.netuid} {row.subnet}{row.tee ? " TEE" : ""} · {row.mode}</td>
                    <td>{row.ttft_ms} ms</td>
                    <td>{row.tpot_ms} ms</td>
                    <td>{row.tokens_per_sec}</td>
                    <td>{row.cost_usd.toFixed(5)}</td>
                    <td>{row.cost_sats}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">Active route: {report.inference.telemetry.subnet} · {report.inference.telemetry.mode}{report.inference.failover ? " · failover used" : ""}</p>
          </section>
          <section className="panel" style={{ gridColumn: "1 / -1" }}>
            <h2>Audit & key-migration checklist</h2>
            <p>{report.inference.text}</p>
            <ol className="checklist">
              {report.checklist.map((item) => <li key={item}>{item}</li>)}
            </ol>
          </section>
        </div>
      ) : null}

      {challenge ? (
        <div className="modal-backdrop">
          <div className="modal">
            <h2>HTTP 402 · L402 / pi402</h2>
            <p>Pay {challenge.amount_sats} sats to unlock the audit. Demo mode returns a test preimage — no funded Lightning node required.</p>
            <p className="mono">invoice: {challenge.invoice}</p>
            <p className="mono">macaroon caveats: {JSON.stringify(challenge.caveats)}</p>
            <div className="actions">
              <button className="btn" disabled={busy} onClick={payAndRedeem}>{busy ? "Settling…" : "Demo-pay & redeem"}</button>
              <button className="btn secondary" type="button" onClick={() => setChallenge(null)}>Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
