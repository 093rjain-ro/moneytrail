import { useEffect, useMemo, useRef, useState } from "react";
import NetworkGraph from "./components/NetworkGraph";
import ModelComparison from "./components/ModelComparison";
import StandoutPanel from "./components/StandoutPanel";

const PATTERNS = [
  { key: "all", label: "All" },
  { key: "loop", label: "Loops" },
  { key: "fan_in", label: "Fan-In" },
  { key: "pass_through", label: "Pass-Through" },
];

const DISPOSITIONS = [
  { key: "open", label: "Open" },
  { key: "under_review", label: "Under Review" },
  { key: "frozen", label: "Freeze Hold" },
  { key: "escalated_sar", label: "Escalate SAR" },
  { key: "dismissed", label: "Dismissed" },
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
  const [accountList, setAccountList] = useState([]);
  const [graphData, setGraphData] = useState({ nodes: [], edges: [], stats: {} });
  const [patternFilter, setPatternFilter] = useState("all");

  const [sideTab, setSideTab] = useState("alerts"); // "alerts" | "accounts"
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedAlert, setSelectedAlert] = useState(null);
  const [selectedAccountId, setSelectedAccountId] = useState(null);
  const [accountDetail, setAccountDetail] = useState(null);
  const [dispStatus, setDispStatus] = useState("open");
  const [dispNote, setDispNote] = useState("");
  const [dispSaving, setDispSaving] = useState(false);

  const [freezePlan, setFreezePlan] = useState(null);
  const [freezeHighlightActive, setFreezeHighlightActive] = useState(false);

  const highlightedFreeze = useMemo(
    () =>
      freezeHighlightActive
        ? (freezePlan?.freeze_accounts || []).map((f) => f.account)
        : [],
    [freezeHighlightActive, freezePlan]
  );

  const fetchFreezePlan = async () => {
    try {
      const res = await fetch("/api/freeze-plan");
      if (res.ok) setFreezePlan(await res.json());
    } catch {
      // ignore if offline
    }
  };

  const fetchAccountDirectory = async () => {
    try {
      const res = await fetch("/api/accounts?only_flagged=true&limit=250");
      if (res.ok) {
        const data = await res.json();
        setAccountList(data.accounts || []);
      }
    } catch {
      // ignore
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
      const detail = await res.json();
      setAccountDetail(detail);
      setDispStatus(detail.disposition || "open");
      setDispNote(detail.disposition_note || "");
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
      await Promise.all([fetchFreezePlan(), fetchAccountDirectory()]);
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
    setFreezeHighlightActive(false);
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
    setFreezeHighlightActive(false);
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

  const handleSaveDisposition = async () => {
    if (!accountDetail) return;
    setDispSaving(true);
    setError("");
    try {
      const res = await fetch(
        `/api/accounts/${encodeURIComponent(accountDetail.account)}/disposition`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: dispStatus, note: dispNote }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to save disposition");
      setAccountDetail((prev) =>
        prev
          ? {
              ...prev,
              disposition: data.status,
              disposition_note: data.note,
              disposition_updated_at: data.updated_at,
            }
          : prev
      );
      await fetchAccountDirectory();
    } catch (err) {
      setError(err.message);
    } finally {
      setDispSaving(false);
    }
  };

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
          await Promise.all([fetchFreezePlan(), fetchAccountDirectory()]);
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

  const filteredAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return alerts;
    return alerts.filter(
      (a) =>
        a.alert_id.toLowerCase().includes(q) ||
        a.primary_account.toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q) ||
        a.accounts.some((ac) => ac.toLowerCase().includes(q))
    );
  }, [alerts, searchQuery]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accountList;
    return accountList.filter(
      (a) =>
        a.account.toLowerCase().includes(q) ||
        a.disposition.toLowerCase().includes(q) ||
        a.patterns.some((p) => p.toLowerCase().includes(q))
    );
  }, [accountList, searchQuery]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>MoneyTrail</h1>
          <p>Quantum-Enhanced AML &amp; Financial Crime Investigation Platform</p>
        </div>
        <div className="controls">
          <span className={`badge ${health === "Online" ? "badge-ok" : "badge-high"}`}>
            API: {health}
          </span>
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
          <a className="btn" href="/api/export/sar" download="moneytrail_sar_report.csv">
            Export SAR CSV
          </a>
        </div>
      </header>

      {summary && (
        <section className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">Active Dataset</div>
            <div className="kpi-value" style={{ fontSize: "0.98rem" }}>{summary.dataset_name}</div>
            <div className="kpi-sub">
              {summary.n_transactions.toLocaleString()} txs / {summary.n_accounts.toLocaleString()} accounts
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Total Flow Volume</div>
            <div className="kpi-value">
              ${Number(summary.total_volume ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
            <div className="kpi-sub">
              Flagged: ${Number(summary.flagged_volume ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">AML Alerts</div>
            <div className="kpi-value">{summary.alert_count}</div>
            <div className="kpi-sub">
              {summary.high_severity_alerts ?? 0} high severity
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Flagged Accounts</div>
            <div className="kpi-value">
              {summary.flagged_accounts_count} / {summary.ml_flagged_accounts_count}
            </div>
            <div className="kpi-sub">Rule flagged / RBF SVM flagged</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Loop Freeze Efficiency</div>
            <div className="kpi-value">
              {freezePlan ? `${freezePlan.accounts_to_freeze_count} holds` : "-"}
            </div>
            <div className="kpi-sub">
              {freezePlan
                ? `Breaks ${freezePlan.loops_broken}/${freezePlan.total_loops} loops (${freezePlan.harm_reduction_pct}% saved)`
                : "Pending analysis"}
            </div>
          </div>
        </section>
      )}

      {error && <div className="error-banner">{error}</div>}

      <section className="main-grid">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2>Transaction Network Graph</h2>
              <div className="subtext">
                Showing {graphData.stats?.nodes ?? 0} accounts &amp; {graphData.stats?.edges ?? 0} transfers
                ({graphData.stats?.alert_edges ?? 0} alert edges).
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
            <h2>
              {sideTab === "alerts"
                ? `Alert Queue (${filteredAlerts.length})`
                : `Risk Directory (${filteredAccounts.length})`}
            </h2>
            <div className="tabs">
              <button
                className={`tab-btn ${sideTab === "alerts" ? "active" : ""}`}
                onClick={() => setSideTab("alerts")}
              >
                Alerts
              </button>
              <button
                className={`tab-btn ${sideTab === "accounts" ? "active" : ""}`}
                onClick={() => setSideTab("accounts")}
              >
                Accounts
              </button>
            </div>
          </div>

          <input
            className="search-input"
            type="text"
            placeholder={
              sideTab === "alerts"
                ? "Search account ID, alert ID, or reason..."
                : "Search flagged account ID, pattern, or status..."
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <div className="alert-scroll">
            {sideTab === "alerts" ? (
              <>
                {filteredAlerts.length === 0 && (
                  <div className="subtext">No alerts match the current filter.</div>
                )}
                {filteredAlerts.map((a) => (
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
              </>
            ) : (
              <>
                {filteredAccounts.length === 0 && (
                  <div className="subtext">No flagged accounts match the search.</div>
                )}
                {filteredAccounts.map((ac) => (
                  <div
                    key={ac.account}
                    className={`alert-card ${
                      selectedAccountId === ac.account ? "selected" : ""
                    }`}
                    onClick={() => loadAccountDetail(ac.account)}
                  >
                    <div className="alert-card-top">
                      <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                        <strong style={{ fontSize: "0.86rem" }}>{ac.account}</strong>
                        {ac.patterns.map((p) => (
                          <span key={p} className={`badge badge-${p}`}>
                            {p.replace("_", " ")}
                          </span>
                        ))}
                      </div>
                      <span className="badge badge-warn">
                        Risk {(ac.risk_score * 100).toFixed(0)}% · {ac.disposition}
                      </span>
                    </div>
                    <div className="subtext">
                      Rule: {ac.is_flagged_rule ? "Yes" : "No"} | RBF SVM:{" "}
                      {ac.classical_14f_pred ? "Yes" : "No"} | Q-SVM:{" "}
                      {ac.quantum_4f_pred ? "Yes" : "No"}
                    </div>
                  </div>
                ))}
              </>
            )}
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
                Plain-English rule triggers, ML/Quantum verdicts, case disposition, and timeline
              </div>
            </div>
            {accountDetail && (
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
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
            <div className="subtext">Select a node, alert, or account to inspect details.</div>
          ) : (
            <>
              {(accountDetail.reasons || []).map((r, i) => (
                <div key={i} className="reason-box">
                  {r}
                </div>
              ))}

              <div className="disp-bar">
                <span className="subtext" style={{ fontWeight: 600 }}>Case Status:</span>
                <select
                  className="tab-btn"
                  value={dispStatus}
                  onChange={(e) => setDispStatus(e.target.value)}
                  aria-label="Case disposition"
                >
                  {DISPOSITIONS.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </select>
                <input
                  className="search-input"
                  style={{ flex: 1, minWidth: "160px", marginBottom: 0 }}
                  type="text"
                  placeholder="Analyst compliance note (optional)..."
                  value={dispNote}
                  onChange={(e) => setDispNote(e.target.value)}
                />
                <button
                  className="btn btn-primary"
                  disabled={dispSaving}
                  onClick={handleSaveDisposition}
                >
                  {dispSaving ? "Saving..." : "Save Case"}
                </button>
              </div>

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
                  <span>Transactions</span>
                  <strong>
                    {accountDetail.transactions?.length ?? 0} of{" "}
                    {accountDetail.total_transactions ?? accountDetail.transactions?.length ?? 0}
                  </strong>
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
                    {(accountDetail.transactions || []).map((t) => (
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
        freezeHighlightActive={freezeHighlightActive}
        onComputeFreeze={fetchFreezePlan}
        onToggleFreezeHighlight={() => setFreezeHighlightActive((v) => !v)}
        onSelectAccount={loadAccountDetail}
      />
    </div>
  );
}
