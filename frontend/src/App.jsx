import { useEffect, useRef, useState } from "react";
import NetworkGraph from "./components/NetworkGraph";
import ModelComparison from "./components/ModelComparison";
import StandoutPanel from "./components/StandoutPanel";

const PATTERNS = [
  { key: "all", label: "All" },
  { key: "loop", label: "Loops" },
  { key: "fan_in", label: "Fan-In" },
  { key: "pass_through", label: "Pass-Through" },
];

export default function App() {
  const fileInputRef = useRef(null);
  const [health, setHealth] = useState("checking...");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [error, setError] = useState("");

  const [summary, setSummary] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [graphData, setGraphData] = useState({ nodes: [], edges: [], stats: {} });
  const [patternFilter, setPatternFilter] = useState("all");

  const [selectedAlert, setSelectedAlert] = useState(null);
  const [selectedAccountId, setSelectedAccountId] = useState(null);
  const [accountDetail, setAccountDetail] = useState(null);
  const [freezePlan, setFreezePlan] = useState(null);
  const [highlightedFreeze, setHighlightedFreeze] = useState([]);

  const fetchFreezePlan = async () => {
    try {
      const res = await fetch("/api/freeze-plan");
      if (res.ok) setFreezePlan(await res.json());
    } catch {
      // ignore if offline
    }
  };

  const fetchAlertsAndGraph = async (pat) => {
    const [alertsRes, graphRes] = await Promise.all([
      fetch(`/api/alerts?pattern=${encodeURIComponent(pat)}`),
      fetch(`/api/graph?pattern=${encodeURIComponent(pat)}&max_edges=320`),
    ]);
    if (!alertsRes.ok || !graphRes.ok) {
      throw new Error("Failed to load alerts or graph from backend.");
    }
    const alertsJson = await alertsRes.json();
    const graphJson = await graphRes.json();
    setAlerts(alertsJson.alerts || []);
    setGraphData(graphJson);
    return alertsJson.alerts || [];
  };

  const loadAccountDetail = async (acctId) => {
    if (!acctId) return;
    setSelectedAccountId(acctId);
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(acctId)}`);
      if (!res.ok) throw new Error(`Account ${acctId} not found`);
      setAccountDetail(await res.json());
    } catch (err) {
      setError(err.message);
    }
  };

  const runAnalysis = async (patOverride) => {
    const activePattern = patOverride ?? patternFilter;
    setBusy(true);
    setBusyLabel("Running graph rules, classical SVM & quantum kernel...");
    setError("");
    try {
      const res = await fetch("/api/analyze", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Analysis failed.");
      setSummary(data.summary);
      setComparison(data.model_comparison);
      const loadedAlerts = await fetchAlertsAndGraph(activePattern);
      await fetchFreezePlan();
      if (loadedAlerts.length > 0) {
        setSelectedAlert(loadedAlerts[0]);
        await loadAccountDetail(loadedAlerts[0].primary_account);
      } else {
        setSelectedAlert(null);
        setAccountDetail(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleLoadDemo = async () => {
    setBusy(true);
    setBusyLabel("Loading seeded 5,000-tx demo...");
    setError("");
    setHighlightedFreeze([]);
    setPatternFilter("all");
    try {
      const res = await fetch("/api/demo/load?seed=42", { method: "POST" });
      if (!res.ok) throw new Error("Failed to load demo dataset.");
      await runAnalysis("all");
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleUpload = async (evt) => {
    const file = evt.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setBusyLabel(`Uploading ${file.name}...`);
    setError("");
    setHighlightedFreeze([]);
    setPatternFilter("all");
    try {
      const form = new FormData();
      form.append("file", file);
      const upRes = await fetch("/api/upload", { method: "POST", body: form });
      const upJson = await upRes.json();
      if (!upRes.ok) throw new Error(upJson.detail || "CSV upload rejected.");
      await runAnalysis("all");
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setBusyLabel("");
    } finally {
      evt.target.value = "";
    }
  };

  // Initial load: check health, restore last run or trigger initial demo analysis
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const hRes = await fetch("/api/health");
        const hJson = await hRes.json();
        if (!cancelled) setHealth(hJson.status === "ok" ? "Online" : "Degraded");

        const mRes = await fetch("/api/metrics");
        const mJson = await mRes.json();
        if (mJson.has_run && !cancelled) {
          setSummary(mJson.summary);
          setComparison(mJson.model_comparison);
          const loaded = await fetchAlertsAndGraph("all");
          await fetchFreezePlan();
          if (loaded.length > 0 && !cancelled) {
            setSelectedAlert(loaded[0]);
            await loadAccountDetail(loaded[0].primary_account);
          }
        } else if (!cancelled) {
          await handleLoadDemo();
        }
      } catch {
        if (!cancelled) setHealth("Offline");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePatternChange = async (pat) => {
    setPatternFilter(pat);
    try {
      const loaded = await fetchAlertsAndGraph(pat);
      if (loaded.length > 0) {
        setSelectedAlert(loaded[0]);
        await loadAccountDetail(loaded[0].primary_account);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSelectAlert = async (alert) => {
    setSelectedAlert(alert);
    await loadAccountDetail(alert.primary_account);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>MoneyTrail</h1>
          <p>Quantum-Enhanced Fraud &amp; Money Laundering Detection Workbench</p>
        </div>
        <div className="controls">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            style={{ display: "none" }}
            onChange={handleUpload}
          />
          <button
            className="btn"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            Upload CSV
          </button>
          <button className="btn btn-accent" disabled={busy} onClick={handleLoadDemo}>
            Seeded Demo (5k txs)
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => runAnalysis()}>
            {busy ? busyLabel || "Running..." : "Analyze"}
          </button>
        </div>
      </header>

      <div className="status-bar">
        <span className="stat-pill">
          API: <strong>{health}</strong>
        </span>
        {summary && (
          <>
            <span className="stat-pill">
              Dataset: <strong>{summary.dataset_name}</strong>
            </span>
            <span className="stat-pill">
              Transactions: <strong>{summary.n_transactions}</strong> ({summary.n_accounts} accts)
            </span>
            <span className="stat-pill">
              Alerts: <strong>{summary.alert_count}</strong> (Loops:{" "}
              {summary.counts_by_pattern?.loop ?? 0}, Fan-In:{" "}
              {summary.counts_by_pattern?.fan_in ?? 0}, Pass-Through:{" "}
              {summary.counts_by_pattern?.pass_through ?? 0})
            </span>
            <span className="stat-pill">
              Rule Flagged: <strong>{summary.flagged_accounts_count}</strong> | SVM Flagged:{" "}
              <strong>{summary.ml_flagged_accounts_count}</strong>
            </span>
          </>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      <section className="main-grid">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2>Transaction Network Graph</h2>
              <div className="subtext">
                Showing {graphData.stats?.nodes ?? 0} accounts &amp; {graphData.stats?.edges ?? 0} transfers
                ({graphData.stats?.alert_edges ?? 0} alert edges). Click any node to inspect.
              </div>
            </div>
            <div className="tabs">
              {PATTERNS.map((p) => (
                <button
                  key={p.key}
                  className={`tab-btn ${patternFilter === p.key ? "active" : ""}`}
                  onClick={() => handlePatternChange(p.key)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <NetworkGraph
            graphData={graphData}
            selectedAccount={selectedAccountId}
            selectedAlert={selectedAlert}
            freezeAccounts={highlightedFreeze}
            onSelectAccount={loadAccountDetail}
          />
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Alert List ({alerts.length})</h2>
            <span className="subtext">Click an alert to highlight &amp; inspect</span>
          </div>
          <div className="alert-scroll">
            {alerts.length === 0 && (
              <div className="subtext">No alerts match the current filter.</div>
            )}
            {alerts.map((a) => (
              <div
                key={a.alert_id}
                className={`alert-card ${
                  selectedAlert?.alert_id === a.alert_id ? "selected" : ""
                }`}
                onClick={() => handleSelectAlert(a)}
              >
                <div className="alert-card-top">
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <span className={`badge badge-${a.pattern}`}>
                      {a.pattern.replace("_", " ")}
                    </span>
                    <span className={`badge badge-${a.severity}`}>{a.severity}</span>
                    <strong style={{ fontSize: "0.86rem" }}>{a.primary_account}</strong>
                  </div>
                  <span style={{ fontSize: "0.82rem", color: "#93c5fd", fontWeight: 600 }}>
                    ${Number(a.total_amount).toLocaleString()}
                  </span>
                </div>
                <div className="alert-reason">{a.reason}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bottom-grid">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2>
                Why Flagged {accountDetail ? `— ${accountDetail.account}` : ""}
              </h2>
              <div className="subtext">
                Plain-English rule triggers, ML/Quantum verdicts, and account timeline
              </div>
            </div>
            {accountDetail && (
              <div style={{ display: "flex", gap: "6px" }}>
                <span
                  className={`badge ${
                    accountDetail.is_flagged_rule ? "badge-high" : "badge-ok"
                  }`}
                >
                  Rule: {accountDetail.is_flagged_rule ? "FLAGGED" : "CLEAR"}
                </span>
                <span
                  className={`badge ${
                    accountDetail.classical_14f_pred ? "badge-warn" : "badge-ok"
                  }`}
                >
                  RBF SVM: {accountDetail.classical_14f_pred ? "ILLICIT" : "BENIGN"}
                </span>
                <span
                  className={`badge ${
                    accountDetail.quantum_4f_pred ? "badge-warn" : "badge-ok"
                  }`}
                >
                  Q-SVM: {accountDetail.quantum_4f_pred ? "ILLICIT" : "BENIGN"}
                </span>
              </div>
            )}
          </div>

          {!accountDetail ? (
            <div className="subtext">Select a node or alert to see explanation details.</div>
          ) : (
            <>
              {(accountDetail.reasons || []).map((r, i) => (
                <div key={i} className="reason-box">
                  {r}
                </div>
              ))}

              <div className="kv-grid">
                <div className="kv-item">
                  <span>Composite Risk</span>
                  <strong>{(accountDetail.risk_score * 100).toFixed(1)}%</strong>
                </div>
                <div className="kv-item">
                  <span>In/Out Balance</span>
                  <strong>{accountDetail.features?.in_out_balance_ratio ?? "-"}</strong>
                </div>
                <div className="kv-item">
                  <span>12h Burst Senders</span>
                  <strong>{accountDetail.features?.max_in_burst_12h ?? "-"}</strong>
                </div>
                <div className="kv-item">
                  <span>Rapid Pass Ratio</span>
                  <strong>{accountDetail.features?.rapid_pass_ratio ?? "-"}</strong>
                </div>
                <div className="kv-item">
                  <span>Peer Burst Max</span>
                  <strong>{accountDetail.features?.max_peer_in_burst_12h ?? "-"}</strong>
                </div>
                <div className="kv-item">
                  <span>SCC Size (log)</span>
                  <strong>{accountDetail.features?.in_scc_size ?? "-"}</strong>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tx ID</th>
                      <th>Dir</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Amount</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(accountDetail.transactions || []).slice(0, 50).map((t) => (
                      <tr key={t.tx_id}>
                        <td>{t.tx_id}</td>
                        <td>{t.direction.toUpperCase()}</td>
                        <td>{t.from}</td>
                        <td>{t.to}</td>
                        <td>${t.amount.toLocaleString()}</td>
                        <td>{t.time}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <ModelComparison comparison={comparison} />
      </section>

      <StandoutPanel
        freezePlan={freezePlan}
        onComputeFreeze={fetchFreezePlan}
        onHighlightFreeze={setHighlightedFreeze}
        onSelectAccount={loadAccountDetail}
      />
    </div>
  );
}
