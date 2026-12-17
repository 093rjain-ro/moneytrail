import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";

export default function App() {
  const [health, setHealth] = useState("checking...");
  const graphRef = useRef(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data) => setHealth(`${data.status} (db_ready=${data.db_ready})`))
      .catch(() => setHealth("backend offline"));
  }, []);

  useEffect(() => {
    if (!graphRef.current) return;
    const cy = cytoscape({
      container: graphRef.current,
      elements: [
        { data: { id: "A1", label: "A1" } },
        { data: { id: "A2", label: "A2" } },
        { data: { id: "A3", label: "A3" } },
        { data: { id: "e1", source: "A1", target: "A2" } },
        { data: { id: "e2", source: "A2", target: "A3" } },
        { data: { id: "e3", source: "A3", target: "A1" } },
      ],
      style: [
        {
          selector: "node",
          style: {
            "background-color": "#38bdf8",
            label: "data(label)",
            color: "#e6edf7",
            "text-valign": "center",
            "font-size": 12,
          },
        },
        {
          selector: "edge",
          style: {
            width: 2,
            "line-color": "#64748b",
            "target-arrow-color": "#64748b",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
          },
        },
      ],
      layout: { name: "circle" },
    });
    return () => cy.destroy();
  }, []);

  return (
    <div style={{ padding: "24px", maxWidth: "1100px", margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ margin: 0, fontSize: "1.5rem" }}>MoneyTrail</h1>
        <span style={{ fontSize: "0.9rem", color: "#94a3b8" }}>API: {health}</span>
      </header>
      <p style={{ color: "#94a3b8" }}>
        Quantum-Enhanced Fraud &amp; Money Laundering Detection — Skeleton Ready
      </p>
      <div
        ref={graphRef}
        style={{
          width: "100%",
          height: "360px",
          background: "#11182c",
          border: "1px solid #1e293b",
          borderRadius: "8px",
        }}
      />
    </div>
  );
}
