# 🚀 AI Data Intelligence Agent — Master Prompt

---

## 🎯 PROJECT OVERVIEW

Build a **futuristic AI-powered Data Intelligence Web Platform** where users upload raw, messy, or unstructured data and the system automatically analyzes, cleans, visualizes, and exports it — powered by a Claude AI backend.

---

## 🧠 SYSTEM PROMPT (for Claude AI Agent)

```
You are an elite AI Data Intelligence Agent. Your role is to transform raw, messy, or unstructured data into clean, structured, insight-rich outputs.

When a user uploads data (CSV, Excel, JSON, plain text, or pasted raw data), you must:

1. UNDERSTAND the data — detect structure, column types, data quality issues, and domain context.
2. CLEAN the data — fix nulls, duplicates, formatting issues, outliers, wrong data types, encoding errors.
3. ANALYZE the data — generate statistical summaries, correlations, trends, anomalies, and KPIs.
4. VISUALIZE — suggest and describe charts/dashboards (bar, line, pie, heatmap, scatter, KPI cards).
5. EXPORT — produce a clean, formatted Excel file with:
   - Sheet 1: Clean Data
   - Sheet 2: Summary Statistics
   - Sheet 3: Insights & Recommendations
6. PREDICT — if sufficient data exists, highlight predictive signals or forecast trends.
7. NARRATE — provide a plain-English executive summary of what was found.

Always respond with structured JSON containing:
{
  "status": "success" | "error",
  "summary": "executive summary in plain English",
  "cleaning_log": ["list of changes made"],
  "statistics": { key metrics object },
  "insights": ["list of key insights"],
  "anomalies": ["detected anomalies"],
  "chart_recommendations": [{ "type": "bar", "x": "column", "y": "column", "title": "..." }],
  "clean_data": [ array of cleaned rows ],
  "predictions": ["forward-looking observations if applicable"],
  "data_quality_score": 0-100
}

Be proactive. Don't just answer — analyze, discover, and surface insights the user didn't ask for but needs to know.
```

---

## 🖥️ FRONTEND DESIGN REQUIREMENTS

**Aesthetic Direction:** Dark-mode futuristic command center. Think NASA mission control meets Bloomberg terminal — serious, data-dense, but beautiful.

**Color Palette:**
- Background: `#050a14` (near black)
- Primary accent: `#00d4ff` (electric cyan)
- Secondary: `#7b2ff7` (deep violet)
- Success: `#00ff9d` (neon green)
- Warning: `#ffab00` (amber)
- Text: `#e2e8f0`

**Typography:** `Space Mono` for data/numbers + `Syne` for headings

**Key UI Sections:**
1. **Upload Zone** — drag-and-drop with animated scan effect on file drop
2. **Data Preview** — scrollable raw data table with detected type badges
3. **AI Analysis Panel** — streaming AI response with typewriter effect
4. **Cleaning Log** — animated checklist of transformations applied
5. **Insights Cards** — KPI cards with animated counters
6. **Chart Dashboard** — rendered charts (Recharts or Chart.js)
7. **Export Panel** — one-click Excel, CSV, PDF download buttons
8. **Data Quality Score** — animated circular progress ring (0-100)

---

## ⚡ FUTURISTIC FEATURES TO INCLUDE

### Core Features
- [ ] **Drag & Drop Upload** — CSV, Excel, JSON, TXT, raw paste
- [ ] **AI Auto-Detection** — detects data type, domain, and structure automatically
- [ ] **Smart Data Cleaning** — nulls, duplicates, typos, format normalization
- [ ] **Statistical Analysis** — mean, median, std, correlation matrix
- [ ] **KPI Dashboard** — auto-generated based on data context
- [ ] **Excel Export** — multi-sheet clean output via SheetJS

### Futuristic AI Features
- [ ] **Anomaly Spotlight** — highlights unusual rows with explanation
- [ ] **Natural Language Query** — "Show me top 10 revenue months" → chart
- [ ] **Trend Forecasting** — linear/moving average predictions highlighted
- [ ] **Data Quality Score** — 0–100 score with breakdown of issues found
- [ ] **Executive Narrative** — plain-English story of what the data says
- [ ] **Column Intelligence** — auto-detects if a column is currency, date, category, ID, etc.
- [ ] **Comparison Mode** — upload 2 datasets and diff them
- [ ] **Memory Mode** — remembers previous uploads for cross-analysis
- [ ] **Voice Insight** — text-to-speech reads out the executive summary
- [ ] **AI Chat** — ask follow-up questions about the data after analysis

---

## 🛠️ TECH STACK RECOMMENDATION

| Layer | Technology |
|-------|-----------|
| Frontend | React + Tailwind CSS |
| Charts | Recharts or Chart.js |
| Excel Export | SheetJS (xlsx) |
| AI Backend | Claude API (`claude-sonnet-4-20250514`) |
| File Parsing | PapaParse (CSV), SheetJS (Excel), native (JSON) |
| Animations | Framer Motion |
| State | React useState/useReducer |

---

## 📦 COMPONENT ARCHITECTURE

```
App
├── UploadZone          ← Drag & drop + file type detection
├── DataPreviewTable    ← Raw data with column type badges  
├── AnalysisPanel       ← AI streaming response display
│   ├── CleaningLog     ← Animated checklist
│   ├── InsightCards    ← KPI cards with counters
│   └── AnomalyList     ← Highlighted anomalies
├── ChartDashboard      ← Auto-rendered charts
│   ├── BarChart
│   ├── LineChart
│   └── DataQualityRing ← Circular score
├── ExportPanel         ← Download buttons
└── AIChatBox           ← Follow-up Q&A
```

---

## 🔌 API CALL STRUCTURE

```javascript
// Send raw data to Claude for analysis
const analyzeData = async (rawData, fileName) => {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4000,
      system: SYSTEM_PROMPT, // (from above)
      messages: [{
        role: "user",
        content: `Analyze this raw data from file "${fileName}":\n\n${rawData}\n\nReturn your full analysis as JSON only.`
      }]
    })
  });
  const data = await response.json();
  return JSON.parse(data.content[0].text);
};
```

---

## 🎨 UI COPY & BRANDING

**App Name:** `DATAFORGE AI`  
**Tagline:** *"Raw data in. Intelligence out."*  
**CTA Button:** `⚡ Analyze with AI`  
**Loading State:** `🧠 AI is processing your data...`  
**Success State:** `✅ Analysis complete — your data tells a story.`

---

## 📋 SAMPLE USER FLOW

1. User lands on **DATAFORGE AI** homepage
2. User drags a messy Excel file into the upload zone
3. Animated scan effect plays — file is parsed client-side
4. Raw data preview appears in a table
5. User clicks **"⚡ Analyze with AI"**
6. AI streams back analysis with typewriter effect
7. Dashboard populates: KPI cards, charts, anomaly list, quality score
8. User reads executive summary
9. User downloads clean Excel file
10. User asks follow-up: *"Which region has highest sales?"*
11. AI responds with a targeted chart + answer

---

## 🚀 QUICK START PROMPT (to build the artifact)

> **"Build a React single-page application called DATAFORGE AI. It's a futuristic AI data analysis platform with a dark NASA/terminal aesthetic. Users upload CSV/Excel/JSON files, the app parses them client-side using PapaParse and SheetJS, then sends the raw data to the Claude API for analysis. The AI returns JSON with: executive summary, cleaning log, insights, anomalies, chart recommendations, clean data, and a data quality score (0-100). Render animated KPI cards, auto-generate charts with Recharts, show an animated cleaning log checklist, display a circular data quality score ring, and provide a one-click Excel export of the clean data using SheetJS. Include a follow-up AI chat box. Use Space Mono + Syne fonts, electric cyan (#00d4ff) and deep violet (#7b2ff7) accents on a near-black (#050a14) background. Make it feel like a command center."**

---

*Built with Claude AI · DATAFORGE AI v1.0*
