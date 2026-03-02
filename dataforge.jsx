import { useState, useRef, useCallback, useEffect } from "react";
import * as XLSX from "https://cdn.sheetjs.com/xlsx-0.20.1/package/xlsx.mjs";

const FONTS = `@import url('https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=DM+Sans:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap');`;

const THEMES = {
  light: {
    bg: "#F5F0E8",
    surface: "#FDFAF5",
    surface2: "#F0EBE0",
    border: "#E5DDD0",
    text: "#1A1510",
    textMuted: "#8A7D6B",
    accent: "#C8822A",
    accentBg: "#FFF3E0",
    green: "#4A8C5C",
    greenBg: "#E8F5ED",
    card: "#FFFFFF",
    shadow: "rgba(0,0,0,0.06)",
  },
  dark: {
    bg: "#141210",
    surface: "#1E1C18",
    surface2: "#252220",
    border: "#2E2A24",
    text: "#F0EBE0",
    textMuted: "#6B6055",
    accent: "#D4924A",
    accentBg: "#2A1F0F",
    green: "#5AAD72",
    greenBg: "#0F2018",
    card: "#1E1C18",
    shadow: "rgba(0,0,0,0.3)",
  }
};

function parseFile(file) {
  return new Promise((resolve, reject) => {
    const ext = file.name.split(".").pop().toLowerCase();
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        if (ext === "json") {
          const data = JSON.parse(e.target.result);
          const rows = Array.isArray(data) ? data : [data];
          resolve({ headers: Object.keys(rows[0] || {}), rows, raw: JSON.stringify(data, null, 2) });
        } else if (ext === "csv" || ext === "txt") {
          const text = e.target.result;
          const lines = text.trim().split("\n").filter(Boolean);
          const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g, ""));
          const rows = lines.slice(1).map(line => {
            const vals = line.split(",").map(v => v.trim().replace(/^"|"$/g, ""));
            return Object.fromEntries(headers.map((h, i) => [h, vals[i] ?? ""]));
          });
          resolve({ headers, rows, raw: text.slice(0, 3000) });
        } else if (ext === "xlsx" || ext === "xls") {
          const wb = XLSX.read(e.target.result, { type: "array" });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(ws);
          resolve({ headers: Object.keys(rows[0] || {}), rows, raw: JSON.stringify(rows.slice(0, 5), null, 2) });
        } else {
          resolve({ headers: [], rows: [], raw: e.target.result?.slice(0, 3000) || "" });
        }
      } catch (err) { reject(err); }
    };
    if (["xlsx", "xls"].includes(ext)) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  });
}

async function analyzeWithClaude(parsedData, fileName) {
  const sample = JSON.stringify(parsedData.rows.slice(0, 50), null, 2);
  const prompt = `You are an elite AI Data Intelligence Agent. Analyze this dataset from "${fileName}".

Headers: ${parsedData.headers.join(", ")}
Sample rows (first 50):
${sample}

Return ONLY valid JSON (no markdown, no explanation) with this exact structure:
{
  "summary": "2-3 sentence executive summary of what this data is about and key findings",
  "data_quality_score": <number 0-100>,
  "cleaning_log": ["action 1", "action 2", "action 3", "action 4", "action 5"],
  "statistics": {
    "total_rows": <number>,
    "total_columns": <number>,
    "numeric_columns": <number>,
    "text_columns": <number>,
    "null_percentage": <number 0-100>,
    "duplicate_rows": <number>
  },
  "insights": ["insight 1", "insight 2", "insight 3", "insight 4"],
  "anomalies": ["anomaly 1", "anomaly 2"],
  "kpis": [
    {"label": "KPI name", "value": "value string", "trend": "up|down|neutral", "sub": "context"},
    {"label": "KPI name", "value": "value string", "trend": "up|down|neutral", "sub": "context"},
    {"label": "KPI name", "value": "value string", "trend": "up|down|neutral", "sub": "context"},
    {"label": "KPI name", "value": "value string", "trend": "up|down|neutral", "sub": "context"}
  ],
  "chart_data": {
    "bar": {"labels": ["a","b","c","d","e"], "values": [10,20,30,25,15], "title": "Chart title", "x_label": "X axis", "y_label": "Y axis"},
    "line": {"labels": ["a","b","c","d","e"], "values": [10,20,30,25,15], "title": "Chart title", "x_label": "X axis", "y_label": "Y axis"},
    "pie": {"labels": ["a","b","c"], "values": [40,35,25], "title": "Chart title"}
  },
  "clean_data": ${JSON.stringify(parsedData.rows.slice(0, 100))},
  "predictions": ["prediction 1", "prediction 2"]
}`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4000,
      messages: [{ role: "user", content: prompt }]
    })
  });
  const data = await response.json();
  const text = data.content?.map(b => b.text || "").join("") || "{}";
  const clean = text.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
}

async function chatWithClaude(question, analysisResult, history) {
  const context = `Dataset analysis summary: ${analysisResult.summary}. KPIs: ${JSON.stringify(analysisResult.kpis)}. Insights: ${analysisResult.insights?.join(", ")}.`;
  const messages = [
    ...history.map(h => ({ role: h.role, content: h.content })),
    { role: "user", content: `Context: ${context}\n\nQuestion: ${question}\n\nAnswer concisely in 1-3 sentences.` }
  ];
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 500, messages })
  });
  const data = await response.json();
  return data.content?.[0]?.text || "Unable to answer.";
}

function exportToExcel(analysis, fileName) {
  const wb = XLSX.utils.book_new();
  if (analysis.clean_data?.length) {
    const ws = XLSX.utils.json_to_sheet(analysis.clean_data);
    XLSX.utils.book_append_sheet(wb, ws, "Clean Data");
  }
  const statsData = [
    ["Metric", "Value"],
    ["Total Rows", analysis.statistics?.total_rows],
    ["Total Columns", analysis.statistics?.total_columns],
    ["Null %", analysis.statistics?.null_percentage + "%"],
    ["Data Quality Score", analysis.data_quality_score + "/100"],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statsData), "Statistics");
  const insightsData = [["Insights"], ...(analysis.insights || []).map(i => [i]), [""], ["Predictions"], ...(analysis.predictions || []).map(p => [p])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(insightsData), "Insights");
  XLSX.writeFile(wb, `dataforge_${fileName.replace(/\.[^.]+$/, "")}_clean.xlsx`);
}

// BarChart SVG
function BarChart({ data, theme }) {
  if (!data?.labels?.length) return null;
  const t = THEMES[theme];
  const max = Math.max(...data.values, 1);
  const w = 340, h = 160, padL = 10, padR = 10, padT = 10, padB = 30;
  const barW = (w - padL - padR) / data.labels.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "100%" }}>
      {data.values.map((v, i) => {
        const bh = ((v / max) * (h - padT - padB));
        const x = padL + i * barW + barW * 0.15;
        const y = h - padB - bh;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW * 0.7} height={bh} rx={4}
              fill={t.accent} opacity={0.85} />
            <text x={x + barW * 0.35} y={h - padB + 14} textAnchor="middle"
              fontSize={9} fill={t.textMuted} fontFamily="DM Sans">
              {String(data.labels[i]).slice(0, 6)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// LineChart SVG
function LineChart({ data, theme }) {
  if (!data?.labels?.length) return null;
  const t = THEMES[theme];
  const max = Math.max(...data.values, 1);
  const min = Math.min(...data.values, 0);
  const w = 340, h = 160, pad = 20;
  const pts = data.values.map((v, i) => {
    const x = pad + (i / (data.values.length - 1 || 1)) * (w - pad * 2);
    const y = pad + (1 - (v - min) / (max - min || 1)) * (h - pad * 2);
    return `${x},${y}`;
  });
  const path = "M" + pts.join(" L");
  const area = path + ` L${w - pad},${h - pad} L${pad},${h - pad} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "100%" }}>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={t.accent} stopOpacity="0.25" />
          <stop offset="100%" stopColor={t.accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#lg)" />
      <path d={path} fill="none" stroke={t.accent} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {data.values.map((v, i) => {
        const [x, y] = pts[i].split(",").map(Number);
        return <circle key={i} cx={x} cy={y} r={3.5} fill={t.accent} />;
      })}
      {data.labels.map((l, i) => {
        const [x] = pts[i].split(",").map(Number);
        return <text key={i} x={x} y={h - 4} textAnchor="middle" fontSize={9} fill={t.textMuted} fontFamily="DM Sans">{String(l).slice(0, 6)}</text>;
      })}
    </svg>
  );
}

// PieChart SVG
function PieChart({ data, theme }) {
  if (!data?.labels?.length) return null;
  const t = THEMES[theme];
  const colors = [t.accent, t.green, "#A0826D", "#7B6E5C", "#C4A882"];
  const total = data.values.reduce((a, b) => a + b, 0) || 1;
  let angle = -Math.PI / 2;
  const slices = data.values.map((v, i) => {
    const sweep = (v / total) * Math.PI * 2;
    const x1 = 80 + 60 * Math.cos(angle);
    const y1 = 80 + 60 * Math.sin(angle);
    angle += sweep;
    const x2 = 80 + 60 * Math.cos(angle);
    const y2 = 80 + 60 * Math.sin(angle);
    const large = sweep > Math.PI ? 1 : 0;
    return { path: `M80,80 L${x1},${y1} A60,60 0 ${large},1 ${x2},${y2} Z`, color: colors[i % colors.length], label: data.labels[i], pct: Math.round(v / total * 100) };
  });
  return (
    <svg viewBox="0 0 200 160" style={{ width: "100%", height: "100%" }}>
      {slices.map((s, i) => <path key={i} d={s.path} fill={s.color} opacity={0.9} stroke={t.surface} strokeWidth={1.5} />)}
      {slices.map((s, i) => (
        <g key={i}>
          <rect x={115} y={20 + i * 24} width={10} height={10} rx={2} fill={s.color} />
          <text x={130} y={30 + i * 24} fontSize={10} fill={t.text} fontFamily="DM Sans">{String(s.label).slice(0, 10)} ({s.pct}%)</text>
        </g>
      ))}
    </svg>
  );
}

// QualityRing
function QualityRing({ score, theme }) {
  const t = THEMES[theme];
  const r = 40, c = 2 * Math.PI * r;
  const fill = (score / 100) * c;
  const color = score >= 80 ? t.green : score >= 60 ? t.accent : "#C0392B";
  return (
    <svg viewBox="0 0 100 100" style={{ width: 100, height: 100 }}>
      <circle cx={50} cy={50} r={r} fill="none" stroke={t.border} strokeWidth={8} />
      <circle cx={50} cy={50} r={r} fill="none" stroke={color} strokeWidth={8}
        strokeDasharray={`${fill} ${c - fill}`} strokeLinecap="round"
        transform="rotate(-90 50 50)" style={{ transition: "stroke-dasharray 1s ease" }} />
      <text x={50} y={54} textAnchor="middle" fontSize={20} fontWeight="600"
        fill={t.text} fontFamily="DM Mono">{score}</text>
    </svg>
  );
}

export default function App() {
  const [theme, setTheme] = useState("light");
  const [file, setFile] = useState(null);
  const [parsed, setParsed] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("");
  const [activeTab, setActiveTab] = useState("overview");
  const [chatHistory, setChatHistory] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState("");
  const [cleaningVisible, setCleaningVisible] = useState([]);
  const chatEndRef = useRef(null);
  const fileRef = useRef(null);

  const t = THEMES[theme];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory]);

  useEffect(() => {
    if (analysis?.cleaning_log) {
      setCleaningVisible([]);
      analysis.cleaning_log.forEach((_, i) => {
        setTimeout(() => setCleaningVisible(p => [...p, i]), i * 350);
      });
    }
  }, [analysis]);

  const handleFile = async (f) => {
    setError("");
    setFile(f);
    setAnalysis(null);
    setChatHistory([]);
    try {
      const p = await parseFile(f);
      setParsed(p);
    } catch {
      setError("Could not parse file. Try CSV, Excel, or JSON.");
    }
  };

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }, []);

  const handlePasteSubmit = () => {
    if (!pasteText.trim()) return;
    const lines = pasteText.trim().split("\n");
    const headers = lines[0].split(",").map(h => h.trim());
    const rows = lines.slice(1).map(line => {
      const vals = line.split(",").map(v => v.trim());
      return Object.fromEntries(headers.map((h, i) => [h, vals[i] ?? ""]));
    });
    setParsed({ headers, rows, raw: pasteText.slice(0, 3000) });
    setFile({ name: "pasted_data.csv" });
    setPasteMode(false);
  };

  const runAnalysis = async () => {
    if (!parsed) return;
    setLoading(true);
    setError("");
    setAnalysis(null);
    setActiveTab("overview");
    try {
      setLoadingMsg("Reading your data...");
      await new Promise(r => setTimeout(r, 600));
      setLoadingMsg("AI is analyzing patterns...");
      const result = await analyzeWithClaude(parsed, file?.name || "data");
      setLoadingMsg("Building your dashboard...");
      await new Promise(r => setTimeout(r, 400));
      setAnalysis(result);
    } catch (e) {
      setError("Analysis failed. Check your API key or try again.");
    } finally {
      setLoading(false);
    }
  };

  const sendChat = async () => {
    if (!chatInput.trim() || !analysis) return;
    const q = chatInput;
    setChatInput("");
    const newHistory = [...chatHistory, { role: "user", content: q }];
    setChatHistory(newHistory);
    setChatLoading(true);
    try {
      const ans = await chatWithClaude(q, analysis, chatHistory.slice(-6));
      setChatHistory([...newHistory, { role: "assistant", content: ans }]);
    } catch {
      setChatHistory([...newHistory, { role: "assistant", content: "Sorry, I couldn't process that." }]);
    } finally {
      setChatLoading(false);
    }
  };

  const styles = {
    app: { minHeight: "100vh", background: t.bg, fontFamily: "'DM Sans', sans-serif", color: t.text, transition: "all 0.3s ease" },
    nav: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 32px", borderBottom: `1px solid ${t.border}`, background: t.surface, position: "sticky", top: 0, zIndex: 100 },
    logo: { fontFamily: "'Instrument Serif', serif", fontSize: 22, color: t.text, letterSpacing: "-0.02em" },
    logoAccent: { color: t.accent },
    themeBtn: { width: 40, height: 40, borderRadius: 20, border: `1px solid ${t.border}`, background: t.surface2, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, transition: "all 0.2s" },
    main: { maxWidth: 1200, margin: "0 auto", padding: "32px 24px" },
    card: { background: t.card, borderRadius: 20, border: `1px solid ${t.border}`, padding: 24, boxShadow: `0 2px 12px ${t.shadow}` },
    uploadZone: { border: `2px dashed ${dragOver ? t.accent : t.border}`, borderRadius: 20, padding: "48px 32px", textAlign: "center", cursor: "pointer", transition: "all 0.2s", background: dragOver ? t.accentBg : t.surface },
    btn: { background: t.accent, color: "#FFFFFF", border: "none", borderRadius: 12, padding: "12px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", transition: "all 0.2s", display: "inline-flex", alignItems: "center", gap: 8 },
    btnSecondary: { background: t.surface2, color: t.text, border: `1px solid ${t.border}`, borderRadius: 12, padding: "10px 20px", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", transition: "all 0.2s" },
    tab: (active) => ({ padding: "8px 20px", borderRadius: 10, fontSize: 13, fontWeight: 500, cursor: "pointer", border: "none", fontFamily: "'DM Sans', sans-serif", background: active ? t.accent : "transparent", color: active ? "#fff" : t.textMuted, transition: "all 0.2s" }),
    kpiCard: { background: t.card, borderRadius: 16, border: `1px solid ${t.border}`, padding: "20px 24px", boxShadow: `0 1px 6px ${t.shadow}` },
    insightChip: { background: t.accentBg, border: `1px solid ${t.border}`, borderRadius: 12, padding: "10px 16px", fontSize: 13, color: t.text, display: "flex", alignItems: "flex-start", gap: 8 },
    anomalyChip: { background: "rgba(192,57,43,0.06)", border: "1px solid rgba(192,57,43,0.2)", borderRadius: 12, padding: "10px 16px", fontSize: 13, color: t.text, display: "flex", alignItems: "flex-start", gap: 8 },
    chatBubble: (role) => ({ background: role === "user" ? t.accent : t.surface2, color: role === "user" ? "#fff" : t.text, borderRadius: role === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px", padding: "10px 14px", maxWidth: "80%", fontSize: 13, lineHeight: 1.5, alignSelf: role === "user" ? "flex-end" : "flex-start" }),
    input: { background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 12, padding: "10px 16px", fontSize: 13, color: t.text, fontFamily: "'DM Sans', sans-serif", outline: "none", width: "100%", boxSizing: "border-box" },
    tableContainer: { overflowX: "auto", borderRadius: 12, border: `1px solid ${t.border}` },
    th: { padding: "10px 16px", textAlign: "left", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, background: t.surface2, whiteSpace: "nowrap" },
    td: { padding: "10px 16px", fontSize: 12, fontFamily: "'DM Mono', monospace", borderTop: `1px solid ${t.border}`, color: t.text, whiteSpace: "nowrap", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis" },
  };

  return (
    <>
      <style>{FONTS}</style>
      <div style={styles.app}>
        {/* NAV */}
        <nav style={styles.nav}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: t.accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 4h2v-2h-2zm0-4h2v2h-2zm2 0h2v2h-2zm0 4h2v-2h-2zm2-4h2v6h-6v-2h4z" fill="white" /></svg>
            </div>
            <span style={styles.logo}>Data<span style={styles.logoAccent}>Forge</span> AI</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {analysis && (
              <button style={styles.btnSecondary} onClick={() => exportToExcel(analysis, file?.name || "data")}>
                ↓ Export Excel
              </button>
            )}
            <button style={styles.themeBtn} onClick={() => setTheme(t => t === "light" ? "dark" : "light")}>
              {theme === "light" ? "🌙" : "☀️"}
            </button>
          </div>
        </nav>

        <div style={styles.main}>
          {/* UPLOAD SECTION */}
          {!analysis && (
            <div style={{ maxWidth: 640, margin: "0 auto" }}>
              <div style={{ textAlign: "center", marginBottom: 32 }}>
                <h1 style={{ fontFamily: "'Instrument Serif', serif", fontSize: 42, fontWeight: 400, margin: "0 0 8px", letterSpacing: "-0.02em" }}>
                  Raw data in.<br /><span style={{ color: t.accent }}>Intelligence out.</span>
                </h1>
                <p style={{ color: t.textMuted, fontSize: 15, margin: 0 }}>Upload any file — AI handles everything else.</p>
              </div>

              {!pasteMode ? (
                <div
                  style={styles.uploadZone}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileRef.current?.click()}
                >
                  <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.json,.txt" style={{ display: "none" }} onChange={e => e.target.files[0] && handleFile(e.target.files[0])} />
                  <div style={{ fontSize: 40, marginBottom: 12 }}>📂</div>
                  <p style={{ fontSize: 16, fontWeight: 500, margin: "0 0 4px" }}>Drop your file here</p>
                  <p style={{ color: t.textMuted, fontSize: 13, margin: "0 0 16px" }}>CSV, Excel, JSON, TXT — up to 25MB</p>
                  <button style={{ ...styles.btnSecondary, pointerEvents: "none" }}>Browse files</button>
                </div>
              ) : (
                <div style={{ ...styles.card, padding: 20 }}>
                  <textarea
                    style={{ ...styles.input, height: 160, resize: "vertical", marginBottom: 12 }}
                    placeholder="Paste CSV data here (with headers in first row)..."
                    value={pasteText}
                    onChange={e => setPasteText(e.target.value)}
                  />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button style={styles.btn} onClick={handlePasteSubmit}>Parse Data</button>
                    <button style={styles.btnSecondary} onClick={() => setPasteMode(false)}>Cancel</button>
                  </div>
                </div>
              )}

              <div style={{ textAlign: "center", marginTop: 12 }}>
                <button style={{ background: "none", border: "none", color: t.textMuted, fontSize: 13, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }} onClick={() => setPasteMode(p => !p)}>
                  {pasteMode ? "← Back to upload" : "Or paste data directly"}
                </button>
              </div>

              {/* File preview */}
              {parsed && file && (
                <div style={{ ...styles.card, marginTop: 20 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                    <div>
                      <p style={{ fontSize: 15, fontWeight: 600, margin: "0 0 2px" }}>📄 {file.name}</p>
                      <p style={{ fontSize: 12, color: t.textMuted, margin: 0 }}>{parsed.rows.length} rows · {parsed.headers.length} columns</p>
                    </div>
                    <button style={styles.btn} onClick={runAnalysis} disabled={loading}>
                      {loading ? loadingMsg : "⚡ Analyze with AI"}
                    </button>
                  </div>
                  <div style={styles.tableContainer}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>{parsed.headers.map(h => <th key={h} style={styles.th}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {parsed.rows.slice(0, 5).map((row, i) => (
                          <tr key={i}>{parsed.headers.map(h => <td key={h} style={styles.td}>{String(row[h] ?? "—")}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {parsed.rows.length > 5 && <p style={{ fontSize: 11, color: t.textMuted, margin: "10px 0 0", textAlign: "center" }}>Showing 5 of {parsed.rows.length} rows</p>}
                </div>
              )}

              {error && <div style={{ background: "rgba(192,57,43,0.08)", border: "1px solid rgba(192,57,43,0.2)", borderRadius: 12, padding: "12px 16px", marginTop: 12, fontSize: 13, color: "#C0392B" }}>{error}</div>}

              {loading && (
                <div style={{ ...styles.card, marginTop: 20, textAlign: "center", padding: 32 }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>🧠</div>
                  <p style={{ fontSize: 15, fontWeight: 500, margin: "0 0 4px" }}>{loadingMsg}</p>
                  <div style={{ display: "flex", gap: 4, justifyContent: "center", marginTop: 12 }}>
                    {[0, 1, 2].map(i => <div key={i} style={{ width: 8, height: 8, borderRadius: 4, background: t.accent, animation: `pulse 1.2s ${i * 0.2}s infinite` }} />)}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DASHBOARD */}
          {analysis && (
            <div>
              {/* Header */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
                <div>
                  <h2 style={{ fontFamily: "'Instrument Serif', serif", fontSize: 28, margin: "0 0 4px", letterSpacing: "-0.01em" }}>Analysis Complete</h2>
                  <p style={{ color: t.textMuted, fontSize: 13, margin: 0 }}>📄 {file?.name} · {parsed?.rows?.length} rows · {parsed?.headers?.length} columns</p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button style={styles.btnSecondary} onClick={() => { setAnalysis(null); setParsed(null); setFile(null); }}>+ New Analysis</button>
                  <button style={styles.btn} onClick={() => exportToExcel(analysis, file?.name || "data")}>↓ Export Excel</button>
                </div>
              </div>

              {/* Tabs */}
              <div style={{ display: "flex", gap: 4, marginBottom: 24, background: t.surface2, borderRadius: 14, padding: 4, width: "fit-content" }}>
                {["overview", "charts", "data", "chat"].map(tab => (
                  <button key={tab} style={styles.tab(activeTab === tab)} onClick={() => setActiveTab(tab)}>
                    {{ overview: "Overview", charts: "Charts", data: "Data", chat: "AI Chat" }[tab]}
                  </button>
                ))}
              </div>

              {/* OVERVIEW TAB */}
              {activeTab === "overview" && (
                <div style={{ display: "grid", gap: 16 }}>
                  {/* Summary + Quality */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 16, alignItems: "start" }}>
                    <div style={styles.card}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 10px" }}>Executive Summary</p>
                      <p style={{ fontSize: 15, lineHeight: 1.6, margin: 0 }}>{analysis.summary}</p>
                    </div>
                    <div style={{ ...styles.card, textAlign: "center", padding: "24px 32px" }}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 12px" }}>Quality Score</p>
                      <QualityRing score={analysis.data_quality_score || 0} theme={theme} />
                      <p style={{ fontSize: 12, color: t.textMuted, margin: "8px 0 0" }}>
                        {analysis.data_quality_score >= 80 ? "Excellent" : analysis.data_quality_score >= 60 ? "Good" : "Needs Cleaning"}
                      </p>
                    </div>
                  </div>

                  {/* KPIs */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                    {(analysis.kpis || []).map((kpi, i) => (
                      <div key={i} style={styles.kpiCard}>
                        <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 8px" }}>{kpi.label}</p>
                        <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                          <span style={{ fontSize: 28, fontWeight: 700, fontFamily: "'DM Mono', monospace", letterSpacing: "-0.02em" }}>{kpi.value}</span>
                          <span style={{ fontSize: 14, color: kpi.trend === "up" ? t.green : kpi.trend === "down" ? "#C0392B" : t.textMuted }}>
                            {kpi.trend === "up" ? "↑" : kpi.trend === "down" ? "↓" : "—"}
                          </span>
                        </div>
                        {kpi.sub && <p style={{ fontSize: 12, color: t.textMuted, margin: "4px 0 0" }}>{kpi.sub}</p>}
                      </div>
                    ))}
                  </div>

                  {/* Stats row */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 12 }}>
                    {[
                      { label: "Rows", val: analysis.statistics?.total_rows },
                      { label: "Columns", val: analysis.statistics?.total_columns },
                      { label: "Null %", val: (analysis.statistics?.null_percentage || 0) + "%" },
                      { label: "Duplicates", val: analysis.statistics?.duplicate_rows },
                      { label: "Numeric Cols", val: analysis.statistics?.numeric_columns },
                    ].map((s, i) => (
                      <div key={i} style={{ ...styles.card, padding: "16px 20px", textAlign: "center" }}>
                        <p style={{ fontSize: 22, fontWeight: 700, fontFamily: "'DM Mono', monospace", margin: "0 0 4px" }}>{s.val ?? "—"}</p>
                        <p style={{ fontSize: 11, color: t.textMuted, margin: 0, textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.label}</p>
                      </div>
                    ))}
                  </div>

                  {/* Insights + Cleaning + Anomalies */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <div style={styles.card}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 12px" }}>💡 Key Insights</p>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {(analysis.insights || []).map((ins, i) => (
                          <div key={i} style={styles.insightChip}>
                            <span style={{ color: t.accent, fontSize: 14, flexShrink: 0 }}>›</span>
                            <span style={{ lineHeight: 1.4 }}>{ins}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                      <div style={styles.card}>
                        <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 12px" }}>🔧 Cleaning Log</p>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {(analysis.cleaning_log || []).map((log, i) => (
                            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, opacity: cleaningVisible.includes(i) ? 1 : 0, transition: "opacity 0.4s ease", fontSize: 13 }}>
                              <span style={{ color: t.green, fontSize: 14 }}>✓</span>
                              <span>{log}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      {(analysis.anomalies?.length > 0) && (
                        <div style={styles.card}>
                          <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: "#C0392B", margin: "0 0 12px" }}>⚠ Anomalies</p>
                          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {analysis.anomalies.map((a, i) => (
                              <div key={i} style={styles.anomalyChip}>
                                <span style={{ color: "#C0392B", fontSize: 14, flexShrink: 0 }}>!</span>
                                <span style={{ lineHeight: 1.4 }}>{a}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Predictions */}
                  {analysis.predictions?.length > 0 && (
                    <div style={styles.card}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 12px" }}>🔮 Predictions & Forecasts</p>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 }}>
                        {analysis.predictions.map((p, i) => (
                          <div key={i} style={{ background: t.accentBg, borderRadius: 12, padding: "12px 16px", fontSize: 13, lineHeight: 1.5, border: `1px solid ${t.border}` }}>
                            <span style={{ color: t.accent, marginRight: 6 }}>→</span>{p}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* CHARTS TAB */}
              {activeTab === "charts" && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
                  {analysis.chart_data?.bar && (
                    <div style={styles.card}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 4px" }}>Bar Chart</p>
                      <p style={{ fontSize: 14, fontWeight: 500, margin: "0 0 16px" }}>{analysis.chart_data.bar.title}</p>
                      <div style={{ height: 160 }}><BarChart data={analysis.chart_data.bar} theme={theme} /></div>
                    </div>
                  )}
                  {analysis.chart_data?.line && (
                    <div style={styles.card}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 4px" }}>Trend Line</p>
                      <p style={{ fontSize: 14, fontWeight: 500, margin: "0 0 16px" }}>{analysis.chart_data.line.title}</p>
                      <div style={{ height: 160 }}><LineChart data={analysis.chart_data.line} theme={theme} /></div>
                    </div>
                  )}
                  {analysis.chart_data?.pie && (
                    <div style={styles.card}>
                      <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 4px" }}>Distribution</p>
                      <p style={{ fontSize: 14, fontWeight: 500, margin: "0 0 16px" }}>{analysis.chart_data.pie.title}</p>
                      <div style={{ height: 160 }}><PieChart data={analysis.chart_data.pie} theme={theme} /></div>
                    </div>
                  )}
                  <div style={styles.card}>
                    <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 12px" }}>Column Types</p>
                    <BarChart
                      data={{ labels: ["Numeric", "Text", "Nulls", "Dupes"], values: [analysis.statistics?.numeric_columns || 0, analysis.statistics?.text_columns || 0, analysis.statistics?.null_percentage || 0, analysis.statistics?.duplicate_rows || 0] }}
                      theme={theme}
                    />
                  </div>
                </div>
              )}

              {/* DATA TAB */}
              {activeTab === "data" && (
                <div style={styles.card}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                    <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Clean Data Preview</p>
                    <span style={{ fontSize: 12, color: t.textMuted }}>{analysis.clean_data?.length || 0} rows</span>
                  </div>
                  <div style={styles.tableContainer}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>{parsed?.headers?.map(h => <th key={h} style={styles.th}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {(analysis.clean_data || []).slice(0, 20).map((row, i) => (
                          <tr key={i} style={{ background: i % 2 === 0 ? "transparent" : t.surface2 }}>
                            {parsed?.headers?.map(h => <td key={h} style={styles.td}>{String(row[h] ?? "—")}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {(analysis.clean_data?.length || 0) > 20 && (
                    <p style={{ fontSize: 12, color: t.textMuted, margin: "12px 0 0", textAlign: "center" }}>
                      Showing 20 of {analysis.clean_data.length} rows · Export Excel to see all
                    </p>
                  )}
                </div>
              )}

              {/* CHAT TAB */}
              {activeTab === "chat" && (
                <div style={styles.card}>
                  <p style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: t.textMuted, margin: "0 0 16px" }}>AI Chat — Ask about your data</p>
                  <div style={{ minHeight: 260, maxHeight: 400, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, marginBottom: 16, padding: "4px 0" }}>
                    {chatHistory.length === 0 && (
                      <div style={{ textAlign: "center", padding: "40px 20px", color: t.textMuted }}>
                        <div style={{ fontSize: 32, marginBottom: 8 }}>💬</div>
                        <p style={{ fontSize: 14, margin: 0 }}>Ask me anything about your data</p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 16 }}>
                          {["What are the main trends?", "Any unusual patterns?", "What does this data suggest?"].map(q => (
                            <button key={q} style={{ ...styles.btnSecondary, fontSize: 12 }} onClick={() => { setChatInput(q); }}>{q}</button>
                          ))}
                        </div>
                      </div>
                    )}
                    {chatHistory.map((msg, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: msg.role === "user" ? "flex-end" : "flex-start" }}>
                        <div style={styles.chatBubble(msg.role)}>{msg.content}</div>
                      </div>
                    ))}
                    {chatLoading && (
                      <div style={{ display: "flex", gap: 4, padding: "10px 14px" }}>
                        {[0, 1, 2].map(i => <div key={i} style={{ width: 6, height: 6, borderRadius: 3, background: t.textMuted, animation: `pulse 1s ${i * 0.15}s infinite` }} />)}
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      style={{ ...styles.input }}
                      placeholder="Ask about your data..."
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && !chatLoading && sendChat()}
                    />
                    <button style={{ ...styles.btn, flexShrink: 0 }} onClick={sendChat} disabled={chatLoading}>Send</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes pulse { 0%,100% { opacity: 0.3; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1); } }
        * { box-sizing: border-box; }
        button:hover { opacity: 0.88; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: ${t.border}; border-radius: 3px; }
      `}</style>
    </>
  );
}
