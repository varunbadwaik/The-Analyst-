import { Bar, Line, Doughnut, Scatter, Radar } from "react-chartjs-2";
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    BarElement,
    LineElement,
    PointElement,
    ArcElement,
    RadialLinearScale,
    Filler,
    Tooltip,
    Legend,
    Title,
} from "chart.js";

ChartJS.register(
    CategoryScale, LinearScale, BarElement, LineElement,
    PointElement, ArcElement, RadialLinearScale,
    Filler, Tooltip, Legend, Title
);

const COLORS = [
    "#D4924A", "#5AAD72", "#A0826D", "#6B8CB5",
    "#C4A882", "#7B6E5C", "#E8A756", "#4A8C5C",
    "#B47850", "#8BA5BE", "#C0392B", "#9B59B6"
];

function th(theme) {
    const dk = theme === "dark";
    return {
        grid: dk ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)",
        text: dk ? "#F0EBE0" : "#1A1510",
        muted: dk ? "#6B6055" : "#8A7D6B",
        accent: dk ? "#D4924A" : "#C8822A",
        green: dk ? "#5AAD72" : "#4A8C5C",
        surface: dk ? "#1E1C18" : "#FFFFFF",
        bg: dk ? "#252220" : "#fff",
        border: dk ? "#2E2A24" : "#E5DDD0",
    };
}

function tip(t) {
    return { backgroundColor: t.bg, titleColor: t.text, bodyColor: t.text, borderColor: t.border, borderWidth: 1, cornerRadius: 10, padding: 12 };
}

/* ── BAR ── */
export function BarChartJS({ data, theme, title }) {
    if (!data?.labels?.length) return null;
    const t = th(theme);
    return (
        <div style={{ height: 260 }}>
            <Bar
                data={{
                    labels: data.labels,
                    datasets: [{ data: data.values, backgroundColor: COLORS.slice(0, data.values.length).map(c => c + "CC"), borderColor: COLORS.slice(0, data.values.length), borderWidth: 2, borderRadius: 8, borderSkipped: false }]
                }}
                options={{
                    responsive: true, maintainAspectRatio: false,
                    animation: { duration: 800 },
                    plugins: { legend: { display: false }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) },
                    scales: { x: { grid: { display: false }, ticks: { color: t.muted } }, y: { grid: { color: t.grid }, ticks: { color: t.muted }, border: { display: false } } }
                }}
            />
        </div>
    );
}

/* ── LINE ── */
export function LineChartJS({ data, theme, title }) {
    if (!data?.labels?.length) return null;
    const t = th(theme);
    return (
        <div style={{ height: 260 }}>
            <Line
                data={{
                    labels: data.labels,
                    datasets: [{ data: data.values, borderColor: t.accent, backgroundColor: t.accent + "20", borderWidth: 3, fill: true, tension: 0.4, pointRadius: 5, pointBackgroundColor: t.accent, pointBorderColor: t.surface, pointBorderWidth: 2 }]
                }}
                options={{
                    responsive: true, maintainAspectRatio: false,
                    animation: { duration: 1000 },
                    plugins: { legend: { display: false }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) },
                    scales: { x: { grid: { display: false }, ticks: { color: t.muted } }, y: { grid: { color: t.grid }, ticks: { color: t.muted }, border: { display: false } } }
                }}
            />
        </div>
    );
}

/* ── DOUGHNUT ── */
export function DoughnutChartJS({ data, theme, title }) {
    if (!data?.labels?.length) return null;
    const t = th(theme);
    return (
        <div style={{ height: 280 }}>
            <Doughnut
                data={{
                    labels: data.labels,
                    datasets: [{ data: data.values, backgroundColor: COLORS.slice(0, data.values.length).map(c => c + "DD"), borderColor: t.surface, borderWidth: 3, hoverOffset: 12 }]
                }}
                options={{
                    responsive: true, maintainAspectRatio: false, cutout: "60%",
                    plugins: { legend: { position: "right", labels: { color: t.text, font: { size: 12 }, padding: 16, usePointStyle: true } }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) }
                }}
            />
        </div>
    );
}

/* ── HISTOGRAM ── */
export function HistogramJS({ values, theme, title, bins = 10 }) {
    const nums = (values || []).filter(v => typeof v === "number" && !isNaN(v));
    if (nums.length < 2) return null;
    const t = th(theme);
    const min = Math.min(...nums), max = Math.max(...nums), bw = (max - min) / bins || 1;
    const counts = Array(bins).fill(0);
    const labels = [];
    nums.forEach(v => { counts[Math.min(Math.floor((v - min) / bw), bins - 1)]++; });
    for (let i = 0; i < bins; i++) labels.push(`${(min + i * bw).toFixed(0)}-${(min + (i + 1) * bw).toFixed(0)}`);
    return (
        <div style={{ height: 260 }}>
            <Bar
                data={{ labels, datasets: [{ label: "Frequency", data: counts, backgroundColor: t.green + "88", borderColor: t.green, borderWidth: 2, borderRadius: 4, barPercentage: 1, categoryPercentage: 0.95 }] }}
                options={{
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) },
                    scales: { x: { grid: { display: false }, ticks: { color: t.muted, maxRotation: 45, font: { size: 10 } } }, y: { grid: { color: t.grid }, ticks: { color: t.muted }, border: { display: false }, title: { display: true, text: "Frequency", color: t.muted } } }
                }}
            />
        </div>
    );
}

/* ── SCATTER ── */
export function ScatterChartJS({ xValues, yValues, xLabel, yLabel, theme, title }) {
    const pts = (xValues || []).map((x, i) => ({ x: Number(x), y: Number(yValues?.[i]) })).filter(p => !isNaN(p.x) && !isNaN(p.y));
    if (pts.length < 2) return null;
    const t = th(theme);
    return (
        <div style={{ height: 260 }}>
            <Scatter
                data={{ datasets: [{ data: pts, backgroundColor: "#6B8CB599", borderColor: "#6B8CB5", pointRadius: 5, pointHoverRadius: 8 }] }}
                options={{
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: { ...tip(t), callbacks: { label: (c) => `(${c.parsed.x}, ${c.parsed.y})` } } },
                    scales: { x: { grid: { color: t.grid }, ticks: { color: t.muted }, title: { display: true, text: xLabel || "X", color: t.muted } }, y: { grid: { color: t.grid }, ticks: { color: t.muted }, border: { display: false }, title: { display: true, text: yLabel || "Y", color: t.muted } } }
                }}
            />
        </div>
    );
}

/* ── HORIZONTAL BAR ── */
export function HorizontalBarChartJS({ data, theme, title }) {
    if (!data?.labels?.length) return null;
    const t = th(theme);
    const h = Math.max(180, data.labels.length * 36);
    return (
        <div style={{ height: h }}>
            <Bar
                data={{ labels: data.labels, datasets: [{ data: data.values, backgroundColor: COLORS.slice(0, data.values.length).map(c => c + "BB"), borderColor: COLORS.slice(0, data.values.length), borderWidth: 2, borderRadius: 6 }] }}
                options={{
                    indexAxis: "y", responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) },
                    scales: { x: { grid: { color: t.grid }, ticks: { color: t.muted }, border: { display: false } }, y: { grid: { display: false }, ticks: { color: t.muted } } }
                }}
            />
        </div>
    );
}

/* ── AREA (multi-series line) ── */
export function AreaChartJS({ data, theme, title }) {
    if (!data?.labels?.length) return null;
    const t = th(theme);
    const ds = (data.datasets || [{ values: data.values || [], label: "Values" }]).map((d, i) => ({
        label: d.label || `Series ${i + 1}`, data: d.values || d.data || [],
        borderColor: COLORS[i % COLORS.length], backgroundColor: COLORS[i % COLORS.length] + "25",
        borderWidth: 2.5, fill: true, tension: 0.4, pointRadius: 3,
    }));
    return (
        <div style={{ height: 260 }}>
            <Line
                data={{ labels: data.labels, datasets: ds }}
                options={{
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: ds.length > 1, labels: { color: t.text, font: { size: 11 }, usePointStyle: true } }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) },
                    scales: { x: { grid: { display: false }, ticks: { color: t.muted } }, y: { grid: { color: t.grid }, ticks: { color: t.muted }, border: { display: false } } }
                }}
            />
        </div>
    );
}

/* ── RADAR ── */
export function RadarChartJS({ data, theme, title }) {
    if (!data?.labels?.length) return null;
    const t = th(theme);
    return (
        <div style={{ height: 280 }}>
            <Radar
                data={{ labels: data.labels, datasets: [{ data: data.values, backgroundColor: t.accent + "30", borderColor: t.accent, borderWidth: 2.5, pointBackgroundColor: t.accent, pointBorderColor: t.surface, pointBorderWidth: 2, pointRadius: 5 }] }}
                options={{
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false }, title: { display: !!title, text: title, color: t.text, font: { size: 14, weight: "600" } }, tooltip: tip(t) },
                    scales: { r: { grid: { color: t.grid }, angleLines: { color: t.grid }, pointLabels: { color: t.text, font: { size: 11 } }, ticks: { display: false }, beginAtZero: true } }
                }}
            />
        </div>
    );
}

/* ── Utilities ── */
export function extractNumericColumns(rows, headers) {
    if (!rows?.length || !headers?.length) return [];
    return headers.filter(h => {
        const s = rows.slice(0, 20).map(r => r[h]);
        return s.filter(v => v !== "" && v != null && !isNaN(Number(v))).length > s.length * 0.6;
    });
}

export function extractCategoryColumns(rows, headers) {
    if (!rows?.length || !headers?.length) return [];
    return headers.filter(h => {
        const s = rows.slice(0, 50).map(r => r[h]);
        const u = new Set(s.filter(Boolean));
        return u.size > 1 && u.size <= 15 && s.some(v => isNaN(Number(v)));
    });
}

export function getColumnValues(rows, col) {
    return rows.map(r => Number(r[col])).filter(v => !isNaN(v));
}

export function getCategoryDistribution(rows, col) {
    const c = {};
    rows.forEach(r => { const v = String(r[col] || "").trim(); if (v) c[v] = (c[v] || 0) + 1; });
    const s = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 10);
    return { labels: s.map(e => e[0]), values: s.map(e => e[1]) };
}
