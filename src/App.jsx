import React, { useState, useRef, useCallback, useEffect } from "react";
import * as XLSX from "xlsx";
import {
    BarChartJS, LineChartJS, DoughnutChartJS, HistogramJS,
    ScatterChartJS, HorizontalBarChartJS, AreaChartJS, RadarChartJS,
    extractNumericColumns, extractCategoryColumns, getColumnValues, getCategoryDistribution
} from "./Charts";

/* ─── Error Boundary ─── */
class ChartErrorBoundary extends React.Component {
    constructor(props) { super(props); this.state = { hasError: false }; }
    static getDerivedStateFromError() { return { hasError: true }; }
    componentDidCatch(e) { console.warn("Chart error:", e.message); }
    render() {
        if (this.state.hasError) return (
            <div style={{ padding: 32, textAlign: "center", opacity: 0.4 }}>
                <p style={{ fontSize: 20, marginBottom: 6 }}>📊</p>
                <p style={{ fontSize: 12 }}>Chart unavailable</p>
                <button className="btn btn-secondary" style={{ marginTop: 8, fontSize: 11, padding: "4px 12px" }}
                    onClick={() => this.setState({ hasError: false })}>Retry</button>
            </div>
        );
        return this.props.children;
    }
}

/* ─── File Parsing ─── */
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
                    const lines = e.target.result.trim().split("\n").filter(Boolean);
                    const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g, ""));
                    const rows = lines.slice(1).map(line => {
                        const vals = line.split(",").map(v => v.trim().replace(/^"|"$/g, ""));
                        return Object.fromEntries(headers.map((h, i) => [h, vals[i] ?? ""]));
                    });
                    resolve({ headers, rows, raw: e.target.result.slice(0, 3000) });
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

/* ─── AI Backend (OpenRouter) ─── */
const FREE_MODELS = [
    "google/gemini-2.0-flash-exp:free",
    "meta-llama/llama-3.3-70b-instruct:free",
    "qwen/qwen-2.5-coder-32b-instruct:free",
    "deepseek/deepseek-r1:free",
    "openrouter/auto",
];

async function callAI(apiKey, messages, maxTokens = 4096) {
    let lastError = null;
    let authError = null;
    for (const model of FREE_MODELS) {
        try {
            console.log(`[DataForge] Trying ${model}...`);
            const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}`, "HTTP-Referer": window.location.origin, "X-Title": "The Analyst" },
                body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.7 })
            });
            const data = await res.json();
            if (data.error) {
                const errMsg = data.error.message || JSON.stringify(data.error);
                lastError = errMsg;
                if (res.status === 401 || errMsg.toLowerCase().includes("key") || errMsg.toLowerCase().includes("unauthorized")) {
                    authError = `Invalid or missing OpenRouter API key (${errMsg})`;
                    break;
                }
                continue;
            }
            console.log(`[DataForge] Success with ${model}`);
            return data.choices?.[0]?.message?.content || "";
        } catch (e) { lastError = e.message; }
    }
    if (authError) throw new Error(authError);
    throw new Error(lastError || "All free AI models failed. Please check your API key.");
}

async function analyzeWithGemini(parsedData, fileName, apiKey) {
    const sample = JSON.stringify(parsedData.rows.slice(0, 8), null, 2);
    const prompt = `You are "The Analyst", an elite AI Data Intelligence Agent. Analyze this dataset from "${fileName}".

Headers: ${parsedData.headers.join(", ")}
Total rows: ${parsedData.rows.length}
Sample rows (first 8):
${sample}

CRITICAL INSTRUCTION: DO NOT return the actual data rows. Keep your response extremely concise to avoid cutoff.
Return ONLY valid JSON with this exact structure:
{
  "summary": "2-3 sentence executive summary",
  "data_quality_score": 85,
  "cleaning_log": ["action 1", "action 2"],
  "statistics": {
    "total_rows": 100, "total_columns": 5, "numeric_columns": 3,
    "text_columns": 2, "null_percentage": 5, "duplicate_rows": 2
  },
  "insights": ["insight 1", "insight 2"],
  "anomalies": ["anomaly 1"],
  "kpis": [
    {"label": "KPI name", "value": "value", "trend": "up", "sub": "context"}
  ],
  "chart_data": {
    "bar": {"labels": ["a","b"], "values": [10,20], "title": "Chart title"},
    "line": {"labels": ["a","b"], "values": [10,20], "title": "Chart title"},
    "pie": {"labels": ["a","b"], "values": [40,60], "title": "Chart title"}
  },
  "predictions": ["prediction 1"]
}`;

    const text = await callAI(apiKey, [{ role: "user", content: prompt }], 4096);
    let clean = text.replace(/```json/gi, "").replace(/```/g, "").trim();

    // Fallback JSON parser for truncated responses
    let result = {};
    try {
        result = JSON.parse(clean);
    } catch (e) {
        console.warn("[DataForge] JSON parse failed, attempting auto-fix...", e);
        const closures = ['', '}', ']}', '"]}', '"}', '}]}'];
        let fixed = false;
        for (const closure of closures) {
            try {
                result = JSON.parse(clean + closure);
                fixed = true;
                break;
            } catch (err) { }
        }
        if (!fixed) {
            const lastBrace = clean.lastIndexOf('}');
            if (lastBrace > 0) {
                try {
                    result = JSON.parse(clean.substring(0, lastBrace + 1));
                    fixed = true;
                } catch (err) { }
            }
        }
        if (!fixed) throw new Error("Could not parse AI response into valid JSON. Try a smaller dataset or a better model.");
    }

    result.clean_data = parsedData.rows.slice(0, 100);
    return result;
}

async function chatWithGemini(question, analysisResult, history, apiKey) {
    const context = `Dataset analysis summary: ${analysisResult.summary}. KPIs: ${JSON.stringify(analysisResult.kpis)}. Insights: ${analysisResult.insights?.join(", ")}.`;
    const messages = [
        ...history.map(h => ({ role: h.role === "assistant" ? "assistant" : "user", content: h.content })),
        { role: "user", content: `Context: ${context}\n\nQuestion: ${question}\n\nAnswer concisely in 1-3 sentences.` }
    ];
    return await callAI(apiKey, messages, 1024);
}

function exportToExcel(analysis, fileName) {
    const wb = XLSX.utils.book_new();
    if (analysis.clean_data?.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analysis.clean_data), "Clean Data");
    const stats = [["Metric", "Value"], ["Total Rows", analysis.statistics?.total_rows], ["Total Columns", analysis.statistics?.total_columns], ["Null %", analysis.statistics?.null_percentage + "%"], ["Quality Score", analysis.data_quality_score + "/100"]];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(stats), "Statistics");
    const insights = [["Insights"], ...(analysis.insights || []).map(i => [i]), [""], ["Predictions"], ...(analysis.predictions || []).map(p => [p])];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(insights), "Insights");
    XLSX.writeFile(wb, `dataforge_${fileName.replace(/\.[^.]+$/, "")}_clean.xlsx`);
}

/* ─── Quality Ring ─── */
function QualityRing({ score }) {
    const r = 44, c = 2 * Math.PI * r, fill = (score / 100) * c;
    const color = score >= 80 ? "#4ADE80" : score >= 60 ? "#FF8C42" : "#FF5A5A";
    return (
        <svg viewBox="0 0 100 100" style={{ width: 100, height: 100 }}>
            <circle cx={50} cy={50} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={7} />
            <circle cx={50} cy={50} r={r} fill="none" stroke={color} strokeWidth={7}
                strokeDasharray={`${fill} ${c - fill}`} strokeLinecap="round"
                transform="rotate(-90 50 50)" style={{ transition: "stroke-dasharray 1s ease" }} />
            <text x={50} y={54} textAnchor="middle" fontSize={22} fontWeight="700"
                fill="#E6EDF3" fontFamily="Inter">{score}</text>
        </svg>
    );
}

/* ─── SVG Icons ─── */
const Icons = {
    home: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>,
    grid: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /></svg>,
    file: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>,
    settings: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>,
    sun: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg>,
    moon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>,
    send: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>,
    upload: <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>,
    download: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>,
    key: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" /></svg>,
    zap: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>,
    chat: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>,
};

/* ═══════════════════════════════════════ */
/* ─── MAIN APP ─── */
/* ═══════════════════════════════════════ */
export default function App() {
    const [theme, setTheme] = useState(() => localStorage.getItem("dataforge_theme") || "dark");
    const [apiKey, setApiKey] = useState(() => localStorage.getItem("dataforge_api_key") || "");
    const [showApiModal, setShowApiModal] = useState(false);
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
    const chatEndRef = useRef(null);
    const fileRef = useRef(null);

    useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chatHistory]);
    useEffect(() => { localStorage.setItem("dataforge_theme", theme); document.documentElement.setAttribute("data-theme", theme); }, [theme]);

    const handleApiKeySave = (key) => { setApiKey(key); localStorage.setItem("dataforge_api_key", key); setShowApiModal(false); };

    const handleFile = async (f) => {
        setError(""); setFile(f); setAnalysis(null); setChatHistory([]);
        try { setParsed(await parseFile(f)); } catch { setError("Could not parse file."); }
    };

    const handleDrop = useCallback((e) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); }, []);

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
        if (!apiKey) { setShowApiModal(true); return; }
        setLoading(true); setError(""); setAnalysis(null); setActiveTab("overview");
        try {
            setLoadingMsg("Reading data..."); await new Promise(r => setTimeout(r, 500));
            setLoadingMsg("AI analyzing patterns..."); const result = await analyzeWithGemini(parsed, file?.name || "data", apiKey);
            setLoadingMsg("Building dashboard..."); await new Promise(r => setTimeout(r, 400));
            setAnalysis(result);
        } catch (e) { setError("Analysis failed: " + (e.message || "Check your API key.")); }
        finally { setLoading(false); }
    };

    const sendChat = async () => {
        if (!chatInput.trim() || !analysis) return;
        const q = chatInput; setChatInput("");
        const newHistory = [...chatHistory, { role: "user", content: q }];
        setChatHistory(newHistory); setChatLoading(true);
        try { const ans = await chatWithGemini(q, analysis, chatHistory.slice(-6), apiKey); setChatHistory([...newHistory, { role: "assistant", content: ans }]); }
        catch { setChatHistory([...newHistory, { role: "assistant", content: "Sorry, I couldn't process that." }]); }
        finally { setChatLoading(false); }
    };

    const sidebarPage = analysis ? "dashboard" : "home";
    const tabs = ["overview", "charts", "data", "chat"];

    return (
        <div className="app-layout">
            {/* ─── API Key Modal ─── */}
            {showApiModal && (
                <div className="modal-overlay" onClick={() => setShowApiModal(false)}>
                    <div className="modal-card slide-up" onClick={e => e.stopPropagation()}>
                        <div style={{ textAlign: "center", marginBottom: 20 }}>
                            <div style={{ width: 48, height: 48, borderRadius: 12, background: "rgba(74,158,255,0.12)", display: "inline-flex", alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
                                {Icons.key}
                            </div>
                            <h2 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 4px" }}>Connect Your AI</h2>
                            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Enter your free OpenRouter API key</p>
                        </div>
                        <input className="modal-input" type="password" placeholder="sk-or-v1-..."
                            onKeyDown={e => { if (e.key === "Enter" && e.target.value.trim()) handleApiKeySave(e.target.value.trim()); }}
                            autoFocus />
                        <button className="btn btn-primary" style={{ width: "100%", marginTop: 12, justifyContent: "center" }}
                            onClick={e => { const inp = e.target.closest('.modal-card').querySelector('input'); if (inp.value.trim()) handleApiKeySave(inp.value.trim()); }}>
                            Save & Continue
                        </button>
                        <p style={{ fontSize: 11, color: "var(--text-muted)", textAlign: "center", marginTop: 12 }}>
                            Get your free key at <a href="https://openrouter.ai/keys" target="_blank" rel="noopener" style={{ color: "var(--accent)" }}>openrouter.ai/keys</a>. No credit card needed.
                        </p>
                    </div>
                </div>
            )}

            {/* ─── Sidebar ─── */}
            <aside className="sidebar">
                <div className="sidebar-logo" style={{ background: "transparent", boxShadow: "none", width: 44, height: 44 }}>
                    <svg viewBox="0 10 100 110" width="100%" height="100%" style={{ filter: "drop-shadow(0 0 8px rgba(74,158,255,0.6))" }}>
                        <path d="M15 35 Q50 45 85 35 L60 65 L60 80 Q50 82 40 80 L40 65 Z" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.6" />
                        <ellipse cx="50" cy="35" rx="35" ry="6" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.6" />
                        <path d="M50 78 L55 90 L67 95 L55 100 L50 112 L45 100 L33 95 L45 90 Z" fill="var(--accent)" />
                        <circle cx="50" cy="20" r="3" fill="#fff" opacity="0.8" />
                        <circle cx="35" cy="25" r="2" fill="#fff" opacity="0.6" />
                        <circle cx="65" cy="22" r="2.5" fill="#fff" opacity="0.7" />
                        <circle cx="45" cy="45" r="1.5" fill="#fff" opacity="0.9" />
                        <circle cx="55" cy="55" r="2" fill="#fff" opacity="0.8" />
                        <circle cx="52" cy="70" r="1.5" fill="#fff" opacity="0.9" />
                    </svg>
                </div>
                <button className={`sidebar-btn ${sidebarPage === "home" ? "active" : ""}`} title="Home"
                    onClick={() => { setAnalysis(null); setParsed(null); setFile(null); setChatHistory([]); }}>
                    {Icons.home}
                </button>
                <button className={`sidebar-btn ${sidebarPage === "dashboard" ? "active" : ""}`} title="Dashboard" disabled={!analysis}>{Icons.grid}</button>
                <button className="sidebar-btn" title="Export" onClick={() => analysis && exportToExcel(analysis, file?.name || "data")} disabled={!analysis}>{Icons.file}</button>
                <div className="sidebar-bottom">
                    <button className="sidebar-btn" title="API Key" onClick={() => setShowApiModal(true)}>{Icons.key}</button>
                </div>
            </aside>

            {/* ─── Main ─── */}
            <div className="main-wrap">
                {/* Top Bar */}
                <header className="topbar">
                    <span className="topbar-title">
                        {analysis ? "Dashboard" : "The Analyst"}
                    </span>
                    <div style={{ flex: 1 }} />
                    <button className="theme-toggle" onClick={() => setTheme(t => t === "dark" ? "light" : "dark")} title={theme === "dark" ? "Switch to Light" : "Switch to Dark"}>
                        {theme === "dark" ? Icons.sun : Icons.moon}
                        <span>{theme === "dark" ? "Light" : "Dark"}</span>
                    </button>
                    <div className="topbar-actions">
                        {analysis && (
                            <button className="icon-btn" title="Export Excel" onClick={() => exportToExcel(analysis, file?.name || "data")}>
                                {Icons.download}
                            </button>
                        )}
                        <button className="icon-btn" title={apiKey ? "API Key Set" : "Set API Key"} onClick={() => setShowApiModal(true)}
                            style={apiKey ? { color: "var(--green)" } : {}}>
                            {Icons.key}
                        </button>
                    </div>
                </header>

                {/* Content */}
                <div className="content-area">
                    {/* ═══ UPLOAD STATE ═══ */}
                    {!analysis && (
                        <div style={{ maxWidth: 640, margin: "40px auto" }} className="fade-in">
                            <div style={{ textAlign: "center", marginBottom: 36 }}>
                                <h1 style={{ fontSize: 40, fontWeight: 800, letterSpacing: "-0.03em", marginBottom: 8, lineHeight: 1.15 }}>
                                    Raw data in.<br /><span style={{ color: "var(--accent)" }}>Intelligence out.</span>
                                </h1>
                                <p style={{ color: "var(--text-muted)", fontSize: 15, maxWidth: 300, margin: "0 auto" }}>Upload any file — The Analyst handles everything else.</p>
                            </div>

                            {error && <div className="glass-card" style={{ background: "var(--red-dim)", border: "1px solid rgba(255,90,90,0.2)", marginBottom: 16, padding: 14, fontSize: 13 }}>⚠️ {error}</div>}

                            {!pasteMode ? (
                                <div className={`upload-zone ${dragOver ? "dragging" : ""}`}
                                    onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                                    onDragLeave={() => setDragOver(false)}
                                    onDrop={handleDrop}
                                    onClick={() => fileRef.current?.click()}>
                                    <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.json,.txt" style={{ display: "none" }}
                                        onChange={e => e.target.files[0] && handleFile(e.target.files[0])} />
                                    <div style={{ color: "var(--accent)", marginBottom: 16 }}>{Icons.upload}</div>
                                    <p style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Drop your file here</p>
                                    <p style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 16 }}>CSV, Excel, JSON, TXT — up to 25MB</p>
                                    <button className="btn btn-secondary" style={{ pointerEvents: "none" }}>Browse files</button>
                                </div>
                            ) : (
                                <div className="glass-card">
                                    <textarea className="chat-input" style={{ height: 160, resize: "vertical", marginBottom: 12 }}
                                        placeholder="Paste CSV data here (with headers in first row)..."
                                        value={pasteText} onChange={e => setPasteText(e.target.value)} />
                                    <div style={{ display: "flex", gap: 8 }}>
                                        <button className="btn btn-primary" onClick={handlePasteSubmit}>Parse Data</button>
                                        <button className="btn btn-secondary" onClick={() => setPasteMode(false)}>Cancel</button>
                                    </div>
                                </div>
                            )}

                            <div style={{ textAlign: "center", marginTop: 12 }}>
                                <button style={{ background: "none", border: "none", color: "var(--text-muted)", fontSize: 13, cursor: "pointer", fontFamily: "var(--font)" }}
                                    onClick={() => setPasteMode(p => !p)}>
                                    {pasteMode ? "← Back to upload" : "Or paste data directly"}
                                </button>
                            </div>

                            {/* File Preview */}
                            {parsed && file && (
                                <div className="glass-card fade-in" style={{ marginTop: 20 }}>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
                                        <div>
                                            <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 2 }}>📄 {file.name}</p>
                                            <p style={{ fontSize: 12, color: "var(--text-muted)" }}>{parsed.rows.length} rows · {parsed.headers.length} columns</p>
                                        </div>
                                        <button className="btn btn-primary" onClick={runAnalysis} disabled={loading}>
                                            {loading ? <><span className="loading-pulse">{loadingMsg}</span></> : <>{Icons.zap} Analyze with AI</>}
                                        </button>
                                    </div>
                                    <div style={{ overflowX: "auto", borderRadius: 10, border: "1px solid var(--glass-border)" }}>
                                        <table className="data-table">
                                            <thead><tr>{parsed.headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
                                            <tbody>{parsed.rows.slice(0, 5).map((row, i) => <tr key={i}>{parsed.headers.map(h => <td key={h}>{String(row[h] ?? "—")}</td>)}</tr>)}</tbody>
                                        </table>
                                    </div>
                                    {parsed.rows.length > 5 && <p style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 8, textAlign: "center" }}>Showing 5 of {parsed.rows.length} rows</p>}
                                </div>
                            )}
                        </div>
                    )}

                    {/* ═══ DASHBOARD STATE ═══ */}
                    {analysis && (
                        <div className="fade-in">
                            {/* Header row */}
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 12 }}>
                                <div>
                                    <h1 style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em", marginBottom: 4 }}>Analysis Complete</h1>
                                    <p style={{ fontSize: 13, color: "var(--text-muted)" }}>📄 {file?.name} · {parsed?.rows?.length} rows · {parsed?.headers?.length} columns</p>
                                </div>
                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                    <button className="btn btn-secondary" onClick={() => { setAnalysis(null); setParsed(null); setFile(null); setChatHistory([]); }}>+ New Analysis</button>
                                    <button className="btn btn-primary" onClick={() => exportToExcel(analysis, file?.name || "data")}>{Icons.download} Export</button>
                                </div>
                            </div>

                            {/* Tabs */}
                            <div className="tab-bar" style={{ marginBottom: 20, display: "inline-flex" }}>
                                {tabs.map(tab => (
                                    <button key={tab} className={`tab-btn ${activeTab === tab ? "active" : ""}`} onClick={() => setActiveTab(tab)}>
                                        {tab === "chat" ? "AI Chat" : tab.charAt(0).toUpperCase() + tab.slice(1)}
                                    </button>
                                ))}
                            </div>

                            {/* ─── Overview Tab ─── */}
                            {activeTab === "overview" && (
                                <div style={{ display: "grid", gap: 16 }}>
                                    {/* Summary + Quality */}
                                    <div className="grid-2">
                                        <div className="glass-card">
                                            <div className="glass-card-header">Executive Summary</div>
                                            <p style={{ fontSize: 14, lineHeight: 1.7, color: "var(--text)" }}>{analysis.summary}</p>
                                        </div>
                                        <div className="glass-card" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                                            <div className="glass-card-header">Quality Score</div>
                                            <QualityRing score={analysis.data_quality_score || 0} />
                                            <span className={`badge ${(analysis.data_quality_score || 0) >= 80 ? "badge-green" : (analysis.data_quality_score || 0) >= 60 ? "badge-orange" : "badge-red"}`} style={{ marginTop: 8 }}>
                                                {(analysis.data_quality_score || 0) >= 80 ? "Excellent" : (analysis.data_quality_score || 0) >= 60 ? "Good" : "Needs Work"}
                                            </span>
                                        </div>
                                    </div>

                                    {/* KPIs */}
                                    {analysis.kpis?.length > 0 && (
                                        <div className="grid-4">
                                            {analysis.kpis.map((kpi, i) => (
                                                <div key={i} className="glass-card">
                                                    <div className="glass-card-header">{kpi.label}</div>
                                                    <div className="kpi-value">{kpi.value}</div>
                                                    <div className={`kpi-trend ${kpi.trend}`}>
                                                        {kpi.trend === "up" ? "↑" : kpi.trend === "down" ? "↓" : "—"} {kpi.sub}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* Stats Row */}
                                    <div className="grid-4">
                                        {[
                                            { label: "Rows", value: analysis.statistics?.total_rows, icon: "📊" },
                                            { label: "Columns", value: analysis.statistics?.total_columns, icon: "📋" },
                                            { label: "Null %", value: (analysis.statistics?.null_percentage || 0) + "%", icon: "⚠️" },
                                            { label: "Duplicates", value: analysis.statistics?.duplicate_rows || 0, icon: "🔄" }
                                        ].map((s, i) => (
                                            <div key={i} className="glass-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                                <span style={{ fontSize: 22 }}>{s.icon}</span>
                                                <div>
                                                    <div style={{ fontSize: 20, fontWeight: 700 }}>{s.value}</div>
                                                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{s.label}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Insights + Anomalies */}
                                    <div className="grid-2">
                                        <div className="glass-card">
                                            <div className="glass-card-header">💡 Key Insights</div>
                                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                                {(analysis.insights || []).map((ins, i) => <div key={i} className="insight-chip"><span style={{ color: "var(--accent)" }}>▸</span>{ins}</div>)}
                                            </div>
                                        </div>
                                        <div className="glass-card">
                                            <div className="glass-card-header">⚠️ Anomalies</div>
                                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                                {(analysis.anomalies || []).length > 0
                                                    ? analysis.anomalies.map((a, i) => <div key={i} className="anomaly-chip"><span>🔴</span>{a}</div>)
                                                    : <p style={{ fontSize: 13, color: "var(--text-muted)" }}>No anomalies detected</p>
                                                }
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ─── Charts Tab ─── */}
                            {activeTab === "charts" && (() => {
                                const rows = parsed?.rows || [];
                                const headers = parsed?.headers || [];
                                const numCols = extractNumericColumns(rows, headers);
                                const catCols = extractCategoryColumns(rows, headers);
                                const firstNum = numCols[0], secondNum = numCols[1], firstCat = catCols[0];
                                const catDist = firstCat ? getCategoryDistribution(rows, firstCat) : null;
                                const firstNumVals = firstNum ? getColumnValues(rows, firstNum) : [];
                                const secondNumVals = secondNum ? getColumnValues(rows, secondNum) : [];

                                return (
                                    <div style={{ display: "grid", gap: 16 }}>
                                        <div className="grid-2">
                                            {analysis.chart_data?.bar && <div className="glass-card"><ChartErrorBoundary key="bar"><BarChartJS data={analysis.chart_data.bar} theme="dark" title={analysis.chart_data.bar.title || "Bar Chart"} /></ChartErrorBoundary></div>}
                                            {analysis.chart_data?.line && <div className="glass-card"><ChartErrorBoundary key="line"><LineChartJS data={analysis.chart_data.line} theme="dark" title={analysis.chart_data.line.title || "Trend"} /></ChartErrorBoundary></div>}
                                        </div>
                                        <div className="grid-2">
                                            {analysis.chart_data?.pie && <div className="glass-card"><ChartErrorBoundary key="pie"><DoughnutChartJS data={analysis.chart_data.pie} theme="dark" title={analysis.chart_data.pie.title || "Distribution"} /></ChartErrorBoundary></div>}
                                            {firstNumVals.length > 5 && <div className="glass-card"><ChartErrorBoundary key="hist"><HistogramJS values={firstNumVals} theme="dark" title={`${firstNum} — Distribution`} bins={Math.min(12, Math.ceil(Math.sqrt(firstNumVals.length)))} /></ChartErrorBoundary></div>}
                                        </div>
                                        <div className="grid-2">
                                            {firstNumVals.length > 2 && secondNumVals.length > 2 && (
                                                <div className="glass-card"><ChartErrorBoundary key="scatter"><ScatterChartJS xValues={firstNumVals.slice(0, 200)} yValues={secondNumVals.slice(0, 200)} xLabel={firstNum} yLabel={secondNum} theme="dark" title={`${firstNum} vs ${secondNum}`} /></ChartErrorBoundary></div>
                                            )}
                                            {catDist && <div className="glass-card"><ChartErrorBoundary key="hbar"><HorizontalBarChartJS data={catDist} theme="dark" title={`${firstCat} — Top Values`} /></ChartErrorBoundary></div>}
                                        </div>
                                        <div className="grid-2">
                                            <div className="glass-card"><ChartErrorBoundary key="radar"><RadarChartJS data={{ labels: ["Complete", "Unique", "Numeric", "Quality", "Coverage"], values: [Math.max(0, 100 - (analysis.statistics?.null_percentage || 0)), Math.max(0, 100 - ((analysis.statistics?.duplicate_rows || 0) / Math.max(analysis.statistics?.total_rows || 1, 1)) * 100), Number(((analysis.statistics?.numeric_columns || 0) / Math.max(analysis.statistics?.total_columns || 1, 1) * 100).toFixed(0)), analysis.data_quality_score || 0, Math.min(100, (analysis.statistics?.total_rows || 0) / 10)] }} theme="dark" title="Data Quality Radar" /></ChartErrorBoundary></div>
                                            <div className="glass-card"><ChartErrorBoundary key="cstats"><BarChartJS data={{ labels: ["Numeric", "Text", "Null %", "Dupes"], values: [analysis.statistics?.numeric_columns || 0, analysis.statistics?.text_columns || 0, analysis.statistics?.null_percentage || 0, analysis.statistics?.duplicate_rows || 0] }} theme="dark" title="Column Statistics" /></ChartErrorBoundary></div>
                                        </div>
                                        {numCols.length > 1 && (
                                            <div className="glass-card"><ChartErrorBoundary key="area"><AreaChartJS data={{ labels: Array.from({ length: Math.min(30, rows.length) }, (_, i) => i + 1), datasets: numCols.slice(0, 4).map(col => ({ label: col, values: getColumnValues(rows.slice(0, 30), col) })) }} theme="dark" title="Numeric Columns — First 30 Rows" /></ChartErrorBoundary></div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* ─── Data Tab ─── */}
                            {activeTab === "data" && (
                                <div className="glass-card">
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                                        <div className="glass-card-header" style={{ margin: 0 }}>Clean Data Preview</div>
                                        <span className="badge badge-blue">{analysis.clean_data?.length || 0} rows</span>
                                    </div>
                                    <div style={{ overflowX: "auto", borderRadius: 10, border: "1px solid var(--glass-border)" }}>
                                        <table className="data-table">
                                            <thead>
                                                <tr>{Object.keys(analysis.clean_data?.[0] || {}).map(h => <th key={h}>{h}</th>)}</tr>
                                            </thead>
                                            <tbody>
                                                {(analysis.clean_data || []).slice(0, 50).map((row, i) => (
                                                    <tr key={i}>{Object.values(row).map((v, j) => <td key={j}>{String(v ?? "—")}</td>)}</tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {/* ─── Chat Tab ─── */}
                            {activeTab === "chat" && (
                                <div className="glass-card" style={{ height: "calc(100vh - 240px)", display: "flex", flexDirection: "column" }}>
                                    <div className="glass-card-header" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                        {Icons.chat} AI Chat — Ask About Your Data
                                    </div>
                                    <div className="chat-messages" style={{ flex: 1 }}>
                                        {chatHistory.length === 0 && (
                                            <div style={{ textAlign: "center", padding: "60px 20px", color: "var(--text-dim)" }}>
                                                <p style={{ fontSize: 28, marginBottom: 8 }}>💬</p>
                                                <p style={{ fontSize: 14 }}>Ask anything about your data</p>
                                                <p style={{ fontSize: 12, marginTop: 4 }}>Try: "What are the top trends?" or "Summarize the key metrics"</p>
                                            </div>
                                        )}
                                        {chatHistory.map((msg, i) => <div key={i} className={`chat-bubble ${msg.role}`}>{msg.content}</div>)}
                                        {chatLoading && <div className="chat-bubble assistant loading-pulse">Thinking...</div>}
                                        <div ref={chatEndRef} />
                                    </div>
                                    <div className="chat-input-area">
                                        <input className="chat-input" placeholder="Ask about your data..."
                                            value={chatInput} onChange={e => setChatInput(e.target.value)}
                                            onKeyDown={e => e.key === "Enter" && sendChat()} />
                                        <button className="btn btn-primary" onClick={sendChat} disabled={chatLoading}>
                                            {Icons.send}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
