// Builds the seven redesign mockups (*.dc.html) of the "CRM Home: rediseño (preliminar)" canvas.
// Run: bun docs/design/redesign-2026/generate.ts  (writes the files next to this script).
const ICONS: Record<string, string> = JSON.parse(await Bun.file(import.meta.dir + "/keyline-icons.json").text());
const OUT = import.meta.dir + "/";

const C = {
  bg: "#f1f1f3", side: "#f1f1f3", surface: "#ffffff", line: "#ebebee", lineStrong: "#e2e2e6",
  zone: "#f7f7f8", hover: "#f4f4f6", sel: "#efeff2",
  text: "#18181b", text2: "#62626b", text3: "#71717a",
  green: "#3db56b", greenText: "#18794e", greenBg: "#e9f7ee", greenBorder: "#cdeedb",
  indigo: "#5b5bd6", indigoText: "#4747c2", amber: "#e3a008", orange: "#e8772e",
  brand: "#4f46e5", brandHover: "#4338ca", brandText: "#4338ca", brandSoft: "#eef0ff", brandLine: "#dfe2ff",
  brandGrad: "#4f46e5",
};

const ic = (n: string, s = 16, extra = "") =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"${extra}>${ICONS[n]}</svg>`;

// Status glyphs: the app's states have a colour but no glyph, so these are drawn.
const status = {
  progress: `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="${C.indigo}" stroke-width="2"/><path d="M12 6a6 6 0 0 1 0 12z" fill="${C.indigo}"/></svg>`,
  review: `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="${C.amber}" stroke-width="2"/><circle cx="12" cy="12" r="4.5" fill="${C.amber}"/></svg>`,
  backlog: `<span style="color: ${C.text3}; display: inline-flex">${ic("circle-dashed", 16)}</span>`,
  done: `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="${C.green}"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};
// Priority glyphs (not in the app yet): bars for low/medium/high, a square for urgent.
const prio = (level: "low" | "med" | "high" | "urgent") => {
  if (level === "urgent")
    return `<svg width="16" height="16" viewBox="0 0 16 16" role="img" aria-label="Urgent"><rect x="1" y="1" width="14" height="14" rx="3.5" fill="${C.orange}"/><rect x="7.1" y="3.8" width="1.8" height="5.6" rx=".9" fill="#fff"/><circle cx="8" cy="11.6" r="1.05" fill="#fff"/></svg>`;
  const on = { low: 1, med: 2, high: 3 }[level];
  const bar = (i: number, h: number) =>
    `<rect x="${1.5 + i * 5}" y="${14 - h}" width="3" height="${h}" rx="1" fill="${i < on ? C.text : "#cfcfd6"}"/>`;
  const label = { low: "Low", med: "Medium", high: "High" }[level];
  return `<svg width="16" height="16" viewBox="0 0 16 16" role="img" aria-label="${label} priority">${bar(0, 5)}${bar(1, 8.5)}${bar(2, 12)}</svg>`;
};

const avatar = (a: string, b: string, s = 20) =>
  `<span aria-hidden="true" style="width: ${s}px; height: ${s}px; flex: none; border-radius: 9999px; background: radial-gradient(circle at 30% 30%, ${a}, ${b}); display: inline-block"></span>`;
const AV = {
  sam: ["#c7d2fe", "#6366f1"], alex: ["#bbf7d0", "#38bdf8"], dana: ["#fde68a", "#f97316"], lee: ["#fbcfe8", "#a855f7"],
} as const;

type Row = { p: "low" | "med" | "high" | "urgent"; id: string; title: string; labels: string[]; who: keyof typeof AV; due: string; dueWarn?: boolean };
const groups: { key: keyof typeof status; name: string; rows: Row[]; collapsed?: boolean; count?: number }[] = [
  { key: "progress", name: "In progress", rows: [
    { p: "high", id: "DAT-118", title: "Rebuild churn dashboard with the new cohorts", labels: ["Dashboards"], who: "alex", due: "Nov 8" },
    { p: "med", id: "DAT-131", title: "Weekly exec digest workflow", labels: ["Automation"], who: "dana", due: "Nov 12" },
    { p: "med", id: "DAT-127", title: "Model trial to paid funnel", labels: ["Metrics"], who: "sam", due: "Nov 14" },
    { p: "urgent", id: "DAT-140", title: "BigQuery cost alert over $2k a day", labels: ["Infra"], who: "lee", due: "Today", dueWarn: true },
  ]},
  { key: "review", name: "Review", rows: [
    { p: "high", id: "DAT-109", title: "Revenue by region report for finance", labels: ["Metrics"], who: "dana", due: "Nov 6" },
    { p: "med", id: "DAT-122", title: "Freshness checks for dbt models", labels: ["Pipeline"], who: "alex", due: "Nov 9" },
    { p: "low", id: "DAT-136", title: "Document net revenue edge cases", labels: ["Docs"], who: "sam", due: "Nov 20" },
  ]},
  { key: "backlog", name: "Backlog", rows: [
    { p: "high", id: "DAT-142", title: "Define net revenue metric", labels: ["Metrics"], who: "dana", due: "Nov 15" },
    { p: "urgent", id: "DAT-145", title: "Backfill Snowflake events for Q3", labels: ["Pipeline", "Backfill"], who: "sam", due: "Nov 18" },
    { p: "high", id: "DAT-147", title: "Audit PII columns in Postgres", labels: ["Security"], who: "lee", due: "Nov 22" },
    { p: "med", id: "DAT-149", title: "Retire legacy Looker explores", labels: ["Dashboards"], who: "alex", due: "Nov 28" },
    { p: "low", id: "DAT-150", title: "SLA alerts on Airflow DAGs", labels: ["Infra"], who: "lee", due: "Dec 2" },
    { p: "low", id: "DAT-152", title: "Archive 2023 raw event tables", labels: ["Backfill"], who: "sam", due: "Dec 5" },
  ]},
  { key: "done", name: "Done", rows: [], collapsed: true, count: 24 },
];

const LABEL: Record<string, [string, string, string]> = {
  Dashboards: ["#eff6ff", "#dbeafe", "#1d4ed8"], Automation: ["#f5f3ff", "#ede9fe", "#6d28d9"], Metrics: ["#ecfeff", "#cffafe", "#0e7490"],
  Infra: ["#fff7ed", "#ffedd5", "#c2410c"], Pipeline: ["#ecfdf5", "#d1fae5", "#047857"], Docs: ["#f4f4f5", "#e4e4e7", "#3f3f46"],
  Security: ["#fef2f2", "#fee2e2", "#b91c1c"], Backfill: ["#fffbeb", "#fef3c7", "#b45309"],
};
const chip = (l: string) => { const [bg, bd, fg] = LABEL[l] ?? LABEL.Docs; return `<span style="display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 5px; background: ${bg}; border: 1px solid ${bd}; color: ${fg}; font-size: 13px; font-weight: 500">${l}</span>`; };

function list(narrow: boolean, selectedId?: string) {
  const cols = narrow
    ? `<th scope="col" style="width: 7%">Priority</th><th scope="col" style="width: 14%">ID</th><th scope="col" style="width: 6%">Status</th><th scope="col" style="width: 73%">Title</th>`
    : `<th scope="col" style="width: 4%">Priority</th><th scope="col" style="width: 8%">ID</th><th scope="col" style="width: 4%">Status</th><th scope="col" style="width: 50%">Title</th><th scope="col" style="width: 20%">Labels</th><th scope="col" style="width: 5%">Assignee</th><th scope="col" style="width: 9%">Due</th>`;
  return groups.map((g) => {
    const head = `<h2 style="margin: 0; font-size: 16px; font-weight: 500"><button class="grp" aria-expanded="${g.collapsed ? "false" : "true"}"><span style="color: ${C.text2}; display: inline-flex">${ic(g.collapsed ? "chevron-right" : "chevron-down", 16)}</span>${status[g.key]}<span>${g.name}</span><span style="color: ${C.text3}; font-weight: 400">${g.count ?? g.rows.length}</span></button></h2>`;
    if (g.collapsed) return `<section style="margin-top: 16px">${head}</section>`;
    const rows = g.rows.map((r) => {
      const sel = r.id === selectedId ? ` class="sel"` : "";
      const base = `<td>${prio(r.p)}</td><td class="mono">${r.id}</td><td>${status[g.key]}</td><td class="ttl"><a href="${narrow ? "#" : "Detail.dc.html"}">${r.title}</a></td>`;
      const extra = narrow ? "" : `<td><span style="display: inline-flex; gap: 6px">${r.labels.map(chip).join("")}</span></td><td>${avatar(...AV[r.who], 22)}</td><td style="color: ${r.dueWarn ? C.orange : C.text2}; font-weight: ${r.dueWarn ? 500 : 400}; text-align: right">${r.due}</td>`;
      return `<tr${sel}>${base}${extra}</tr>`;
    }).join("\n");
    const add = g.key === "progress" ? `<button class="ghost" style="margin-top: 8px">${ic("plus", 16)}Add task</button>` : "";
    return `<section style="margin-top: 16px">${head}
<table class="t"><thead><tr>${cols}</tr></thead><tbody>
${rows}
</tbody></table>${add}</section>`;
  }).join("\n");
}

const tab = (icon: string, label: string, on = false) =>
  `<button role="tab" aria-selected="${on}" class="tab${on ? " on" : ""}">${ic(icon, 18)}${label}</button>`;

function projectHeader() {
  return `<div style="display: flex; align-items: center; gap: 16px; margin-top: 32px; flex-wrap: wrap">
<span aria-hidden="true" style="width: 36px; height: 36px; border-radius: 9px; background: ${C.brandGrad}; color: #fff; box-shadow: 0 2px 6px rgb(0 0 0 / 14%); display: inline-flex; align-items: center; justify-content: center">${ic("chart-bar", 18)}</span>
<h1 style="margin: 0; font-size: 30px; font-weight: 600; letter-spacing: -0.02em">Q4 data platform</h1>
<span style="display: inline-flex; align-items: center; gap: 7px; height: 28px; padding: 0 11px; border-radius: 9999px; background: ${C.greenBg}; color: ${C.greenText}; font-size: 14px; font-weight: 500"><span aria-hidden="true" style="width: 7px; height: 7px; border-radius: 9999px; background: ${C.green}"></span>On track</span>
</div>
<p style="margin: 14px 0 0 52px; font-size: 17px; color: ${C.text2}; max-width: 70ch">Warehouse backfills, the metrics layer and the dashboards finance reads every Monday.</p>
<div style="display: flex; align-items: center; gap: 16px; margin: 14px 0 0 52px">
<div role="img" aria-label="62% done: 24 of 39 tasks, 4 in progress" style="width: 200px; height: 6px; border-radius: 9999px; background: #ececef; display: flex; overflow: hidden"><span style="width: 62%; background: ${C.green}"></span><span style="width: 10%; background: ${C.indigo}"></span></div>
<span style="font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums">62%</span><span style="font-size: 17px; color: ${C.text2}; font-variant-numeric: tabular-nums">24 of 39</span>
</div>
<div style="display: flex; align-items: center; gap: 16px; margin-top: 30px; border-bottom: 1px solid ${C.line}">
<div role="tablist" aria-label="Project views" style="display: flex; gap: 30px; overflow-x: auto; flex: 1; min-width: 0">
${tab("columns-3", "Board")}${tab("list", "List", true)}${tab("chart-gantt", "Timeline")}${tab("calendar", "Calendar")}
</div>
<a class="btn" href="Create.dc.html" style="height: 36px; padding: 0 14px; font-size: 14px; text-decoration: none; color: #fff">${ic("plus", 16)}New task</a>
</div>
<div style="display: flex; flex-wrap: wrap; gap: 10px; margin-top: 28px">
<button class="pill">${ic("plus", 16)}Assignee</button><button class="pill">${ic("plus", 16)}Label</button><button class="pill">${ic("plus", 16)}Priority</button>
</div>`;
}

let ACTIVE = "Tasks";
const HREF: Record<string, string> = { Dashboard: "Dashboard.dc.html", Tasks: "Main.dc.html", Timer: "Timer.dc.html", Incomes: "Incomes.dc.html", Settings: "Settings.dc.html" };
const navItem = (icon: string, label: string, _on = false, indent = false) => {
  const on = label === ACTIVE;
  return `<a class="nav${on ? " on" : ""}" href="${HREF[label] ?? "#"}"${on ? ` aria-current="page"` : ""} style="${indent ? "padding-left: 40px" : ""}">${indent ? "" : ic(icon, 18)}${label}</a>`;
};

function sidebar() {
  return `<nav class="side" aria-label="Main navigation" style="flex: 0 0 248px; padding: 16px 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 2px">
<div style="position: relative; margin-bottom: 14px">
<button class="proj" aria-haspopup="listbox" aria-expanded="{{projOpen}}" onClick="{{toggleProj}}">
<span aria-hidden="true" style="width: 28px; height: 28px; flex: none; border-radius: 7px; background: ${C.brandGrad}; color: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / 14%); display: inline-flex; align-items: center; justify-content: center">${ic("chart-bar", 15)}</span>
<span style="flex: 1; min-width: 0; text-align: left"><span style="display: block; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">Q4 data platform</span><span style="display: block; font-size: 12px; color: ${C.text2}">Switch project</span></span>
<span style="color: ${C.text2}; display: inline-flex">${ic("chevrons-up-down", 16)}</span>
</button>
<sc-if value="{{projOpen}}" hint-placeholder-val="{{ false }}">
<div role="listbox" aria-label="Projects" style="position: absolute; z-index: 5; top: calc(100% + 6px); left: 0; right: 0; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; box-shadow: 0 8px 28px rgb(0 0 0 / 12%); padding: 6px">
<div style="padding: 6px 8px 8px"><input aria-label="Find a project" placeholder="Find a project" style="width: 100%; box-sizing: border-box; height: 32px; border: 1px solid ${C.lineStrong}; border-radius: 5px; padding: 0 10px; font: inherit; font-size: 13px"></div>
<button role="option" aria-selected="true" class="opt"><span class="dot" style="background: ${C.indigo}"></span>Q4 data platform<span style="margin-left: auto; color: ${C.text}; display: inline-flex">${ic("check", 15)}</span></button>
<button role="option" aria-selected="false" class="opt"><span class="dot" style="background: ${C.orange}"></span>Mobile SDK v3</button>
<button role="option" aria-selected="false" class="opt"><span class="dot" style="background: ${C.green}"></span>Billing migration</button>
<div style="height: 1px; background: ${C.line}; margin: 6px 0"></div>
<button class="opt" style="color: ${C.text2}">${ic("plus", 15)}New project</button>
</div>
</sc-if>
</div>
${navItem("layout-dashboard", "Dashboard")}
${navItem("square-check", "Tasks", true)}
${navItem("timer", "Timer")}
${navItem("users", "Clients")}
<button class="nav" aria-expanded="{{finOpen}}" onClick="{{toggleFin}}" style="margin-top: 2px">${ic("wallet", 18)}<span style="flex: 1; text-align: left">Finance</span><span style="display: inline-flex; color: ${C.text3}; transform: {{finRotate}}; transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1)">${ic("chevron-down", 16)}</span></button>
<sc-if value="{{finOpen}}" hint-placeholder-val="{{ true }}">
<div style="display: flex; flex-direction: column; gap: 2px">
${navItem("trending-up", "Incomes", false, true)}
${navItem("trending-down", "Expenses", false, true)}
${navItem("arrow-left-right", "Transfers", false, true)}
</div>
</sc-if>
<div style="flex: 1"></div>
${navItem("settings", "Settings")}
</nav>`;
}

function panel() {
  const prop = (k: string, v: string) => `<div class="prop"><span style="color: ${C.text2}">${k}</span><div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">${v}</div></div>`;
  const sub = (done: boolean, t: string, who: keyof typeof AV, running = false) => `<li class="sub"><label style="display: flex; align-items: center; gap: 14px; flex: 1; min-width: 0; cursor: pointer"><input type="checkbox"${done ? " checked" : ""}><span style="${done ? `text-decoration: line-through; color: ${C.text3}` : ""}">${t}</span></label>${running ? `<span style="color: ${C.indigoText}; font-size: 14px; font-weight: 500">Running</span>` : ""}${avatar(...AV[who], 24)}</li>`;
  const act = (dot: string, body: string, when: string) => `<li style="display: flex; align-items: baseline; gap: 16px"><span aria-hidden="true" style="width: 9px; height: 9px; flex: none; border-radius: 9999px; background: ${dot}; margin-left: 8px; box-shadow: 0 0 0 4px ${C.surface}"></span><span style="flex: 1">${body}</span><span style="color: ${C.text3}; font-size: 14px">${when}</span></li>`;
  return `
<aside class="panel" aria-labelledby="task-title" style="position: absolute; top: 0; right: 0; bottom: 0; width: 620px; max-width: 100%; background: ${C.surface}; border-left: 1px solid ${C.line}; border-top-left-radius: 16px; box-shadow: -12px 0 32px rgb(0 0 0 / 8%); display: flex; flex-direction: column; overflow: hidden">
<header style="padding: 28px 24px 24px 32px; border-bottom: 1px solid ${C.line}; display: flex; gap: 8px; align-items: flex-start">
<div style="flex: 1; min-width: 0">
<p style="margin: 0; font-size: 14px; color: ${C.text2}"><span class="mono" style="color: ${C.text2}">DAT-145</span>&nbsp;&nbsp;in Q4 data platform</p>
<h2 id="task-title" style="margin: 8px 0 0; font-size: 22px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.3">Backfill Snowflake events for Q3</h2>
</div>
<button class="ib" aria-label="Copy link">${ic("link", 18)}</button>
<button class="ib" aria-label="Open as full page">${ic("maximize-2", 17)}</button>
<button class="ib" aria-label="Close">${ic("x", 20)}</button>
</header>
<div style="flex: 1; overflow-y: auto; padding: 28px 32px 40px; font-size: 16px">
<div style="display: flex; flex-direction: column; gap: 4px">
${prop("Status", `<button class="val">${status.backlog}Backlog</button>`)}
${prop("Priority", `<button class="val">${prio("urgent")}Urgent</button>`)}
${prop("Assignee", `<button class="val">${avatar(...AV.sam, 24)}Sam Turner</button>`)}
${prop("Labels", `${chip("Pipeline")}${chip("Backfill")}`)}
${prop("Due date", `<button class="val">Nov 18<span style="color: ${C.text2}">in 15 days</span></button>`)}
${prop("Blocks", `<a href="#" class="val" style="text-decoration: none"><span class="mono" style="color: ${C.text2}">DAT-142</span>Define net revenue metric</a>`)}
</div>
<h3 class="h3" style="margin-top: 44px">Description</h3>
<p style="margin: 12px 0 0; line-height: 1.6; color: ${C.text2}">Replay raw events from the S3 archive into <code class="mono" style="color: ${C.text2}">analytics_prod.events</code> for Jul 1 to Sep 30. The metrics layer reads Q3 revenue from this table, so net revenue stays blocked until row counts match the source.</p>
<div style="display: flex; align-items: center; gap: 12px; margin-top: 40px">
<h3 class="h3" style="margin: 0">Subtasks</h3><span style="color: ${C.text2}">2 of 5</span>
<div role="img" aria-label="2 of 5 subtasks done" style="margin-left: auto; width: 120px; height: 4px; border-radius: 9999px; background: #ececef; overflow: hidden"><span style="display: block; width: 40%; height: 100%; background: ${C.green}"></span></div>
</div>
<ul style="list-style: none; margin: 12px 0 0; padding: 0">
${sub(true, "Export Jul to Sep partitions from S3", "sam")}
${sub(true, "Create staging table with the new schema", "alex")}
${sub(false, "Replay events in daily batches", "sam", true)}
${sub(false, "Reconcile row counts against the source", "dana")}
${sub(false, "Swap staging into analytics_prod.events", "sam")}
</ul>
<button class="ghost" style="margin-top: 6px">${ic("plus", 16)}Add subtask</button>
<h3 class="h3" style="margin-top: 40px">Activity</h3>
<ol style="list-style: none; margin: 16px 0 0; padding: 0; position: relative; display: flex; flex-direction: column; gap: 22px">
<li aria-hidden="true" style="position: absolute; left: 12px; top: 14px; bottom: 14px; width: 1px; background: ${C.line}"></li>
<li style="display: flex; gap: 14px; position: relative">
${avatar(...AV.alex, 26)}
<div style="flex: 1; min-width: 0">
<div style="display: flex; align-items: baseline; gap: 6px"><span style="font-weight: 500">Alex Morgan</span><span style="color: ${C.text2}">commented</span><span style="margin-left: auto; color: ${C.text3}; font-size: 14px">2h</span></div>
<p style="margin: 10px 0 0; padding: 12px 16px; border: 1px solid ${C.line}; border-radius: 10px; line-height: 1.55">September is 4% short after the first pass. Looks like late events from the mobile SDK, I will rerun with a 72 hour window.</p>
</div>
</li>
${act(C.indigo, `<strong style="font-weight: 500">Sam Turner</strong> <span style="color: ${C.text2}">set priority to</span> Urgent`, "Yesterday")}
${act("#71717a", `<strong style="font-weight: 500">Dana Walker</strong> <span style="color: ${C.text2}">created the task from</span> Q3 revenue gaps`, "Oct 30")}
</ol>
<div style="display: flex; gap: 12px; margin-top: 24px">
${avatar(...AV.sam, 26)}
<label style="flex: 1"><span class="sr">Comment</span><textarea placeholder="Leave a comment" rows="2" style="width: 100%; box-sizing: border-box; border: 1px solid ${C.lineStrong}; border-radius: 5px; padding: 10px 14px; font: inherit; font-size: 15px; resize: vertical"></textarea></label>
</div>
</div>
</aside>`;
}

const helmet = `<helmet>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&amp;display=swap" rel="stylesheet">
<style>
body{margin:0;background:${C.bg}}
a{color:${C.text}}a:hover{color:${C.indigoText}}
:focus-visible{outline:2px solid ${C.indigo};outline-offset:2px}
::selection{background:#dcdcfa}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;color:${C.text2};font-variant-numeric:tabular-nums}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.t{width:100%;border-collapse:separate;border-spacing:0;overflow:clip;font-size:16px;table-layout:fixed}
.t thead th{height:0;padding:0;border:0;font-size:0;line-height:0;overflow:hidden}
.t td{height:56px;padding:0 10px;border-bottom:1px solid ${C.line};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t td:first-child{padding-left:16px}
.t tbody tr:hover td{background:${C.hover}}
.t tbody tr.sel td{background:${C.sel}}
.t .ttl a{color:${C.text};text-decoration:none}
.grp{display:flex;align-items:center;gap:12px;width:100%;height:46px;padding:0 16px;border:1px solid ${C.line};border-radius:5px;background:${C.zone};font:inherit;font-size:16px;font-weight:500;color:${C.text};cursor:pointer}
.grp:hover{background:${C.hover}}
.tab{display:inline-flex;align-items:center;gap:10px;height:48px;border:0;background:none;font:inherit;font-size:17px;color:${C.text2};cursor:pointer;white-space:nowrap}
.tab:hover{color:${C.text}}.tab.on{color:${C.brandText};font-weight:500;box-shadow:inset 0 -2px 0 ${C.brand}}
.pill{display:inline-flex;align-items:center;gap:10px;height:40px;padding:0 14px;border:1px solid ${C.lineStrong};border-radius:5px;background:${C.surface};font:inherit;font-size:16px;font-weight:500;color:${C.text};cursor:pointer}
.pill:hover{background:${C.hover}}
.ghost{display:inline-flex;align-items:center;gap:12px;height:44px;padding:0 16px;border:0;border-radius:5px;background:none;font:inherit;font-size:16px;color:${C.text2};cursor:pointer}
.ghost:hover{background:${C.hover};color:${C.text}}
.nav{display:flex;align-items:center;gap:12px;width:100%;height:36px;padding:0 10px;box-sizing:border-box;border:0;border-radius:5px;background:none;font:inherit;font-size:14px;color:${C.text2};text-decoration:none;cursor:pointer}
.nav:hover{background:#e7e7ea;color:${C.text}}.nav.on{background:${C.surface};color:${C.brandText};font-weight:500;box-shadow:0 1px 2px rgb(0 0 0 / 6%),0 0 0 1px ${C.line}}
.proj{display:flex;align-items:center;gap:10px;width:100%;padding:8px;border:1px solid ${C.line};border-radius:5px;background:${C.surface};font:inherit;color:${C.text};cursor:pointer}
.proj:hover{border-color:${C.lineStrong}}
.opt{display:flex;align-items:center;gap:10px;width:100%;height:36px;padding:0 8px;border:0;border-radius:5px;background:none;font:inherit;font-size:14px;color:${C.text};cursor:pointer}
.opt:hover{background:${C.hover}}.dot{width:8px;height:8px;border-radius:9999px;flex:none}
.ib{width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border:0;background:none;border-radius:5px;color:${C.text2};cursor:pointer}
.ib:hover{background:${C.hover};color:${C.text}}
.prop{display:grid;grid-template-columns:142px minmax(0,1fr);align-items:center;min-height:40px}
.val{display:inline-flex;align-items:center;gap:10px;padding:5px 8px;margin-left:-8px;border:0;border-radius:5px;background:none;font:inherit;color:${C.text};cursor:pointer}
.val:hover{background:${C.hover}}
.h3{margin:0;font-size:17px;font-weight:600}
.sub{display:flex;align-items:center;gap:14px;min-height:46px;padding:0 10px;border-bottom:1px solid ${C.line}}
.sub input{width:20px;height:20px;margin:0;accent-color:${C.brand}}
@media (max-width:900px){.side{display:none}.panel{width:100%!important;border-radius:0!important}}
</style>
</helmet>`;


const extraCss = `.search{display:flex;align-items:center;gap:10px;width:100%;max-width:560px;height:40px;padding:0 8px 0 14px;box-sizing:border-box;border:1px solid ${C.lineStrong};border-radius:5px;background:${C.surface};color:${C.text3}}
.search:focus-within{border-color:${C.brand};box-shadow:0 0 0 3px rgb(79 70 229 / 12%)}
.search input{flex:1;min-width:0;border:0;outline:0;background:none;font:inherit;font-size:15px;color:${C.text}}
.search input::placeholder,.field::placeholder{color:${C.text3}}
kbd{font-family:inherit;font-size:12px;color:${C.text2};border:1px solid ${C.lineStrong};border-radius:5px;padding:2px 6px;background:${C.zone}}
.card{position:relative;overflow:hidden;background:${C.surface};border:1px solid ${C.line};border-bottom:0;border-radius:16px 16px 0 0}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border:0;border-radius:5px;background:${C.brand};color:#fff;box-shadow:0 1px 2px rgb(0 0 0 / 10%);font:inherit;font-size:15px;font-weight:500;cursor:pointer}
.btn:hover{background:${C.brandHover}}.btn.sec{background:${C.surface};color:${C.text};border:1px solid ${C.lineStrong};box-shadow:0 1px 2px rgb(0 0 0 / 4%)}.btn.sec:hover{background:${C.hover}}
.field{width:100%;box-sizing:border-box;height:42px;padding:0 12px;border:1px solid ${C.lineStrong};border-radius:5px;background:${C.surface};font:inherit;font-size:15px;color:${C.text}}
.field:focus{outline:0;border-color:${C.indigo};box-shadow:0 0 0 3px rgb(91 91 214 / 15%)}.field[readonly]{background:${C.zone};color:${C.text2}}
.lbl{display:block;font-size:14px;font-weight:500;margin-bottom:8px}.hint{margin:8px 0 0;font-size:13px;color:${C.text2}}
.snav{display:flex;align-items:center;gap:10px;width:100%;height:38px;padding:0 10px;border:0;border-radius:5px;background:none;font:inherit;font-size:15px;color:${C.text2};cursor:pointer;text-align:left}
.snav:hover{background:${C.hover};color:${C.text}}.snav.on{background:${C.brandSoft};color:${C.brandText};font-weight:500}
.seg{display:inline-flex;padding:3px;border-radius:5px;background:${C.hover};border:1px solid ${C.line}}
.seg button{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px;border:0;border-radius:3px;background:none;font:inherit;font-size:14px;color:${C.text2};cursor:pointer}
.seg button[aria-pressed="true"]{background:${C.surface};color:${C.text};font-weight:500;box-shadow:0 1px 2px rgb(0 0 0 / 8%)}
.row{display:flex;align-items:center;gap:14px;min-height:56px;padding:0 16px;border-bottom:1px solid ${C.line}}
.row:last-child{border-bottom:0}.row:hover{background:${C.hover}}
.box{border:1px solid ${C.line};border-radius:12px;overflow:hidden;box-shadow:0 1px 2px rgb(0 0 0 / 3%)}
.sec-h{margin:0;font-size:17px;font-weight:600}.sec-p{margin:4px 0 0;font-size:14px;color:${C.text2}}
.tnum{font-variant-numeric:tabular-nums}`;

const STATE_DEFAULTS = `{ finOpen: true, projOpen: false, tab: 'profile', theme: 'light' }`;
const TABS = ["profile", "appearance", "states", "types", "categories", "apps", "currencies"];

const script = (w: number, h: number) => `<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
constructor(props) { super(props); this.state = ${STATE_DEFAULTS}; }
renderVals() {
const s = this.state;
const v = {
finOpen: s.finOpen, projOpen: s.projOpen,
finRotate: s.finOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
toggleFin: () => this.setState({ finOpen: !s.finOpen }),
toggleProj: () => this.setState({ projOpen: !s.projOpen }),
};
${JSON.stringify(TABS)}.forEach((t) => {
v['is_' + t] = s.tab === t;
v['cls_' + t] = s.tab === t ? 'snav on' : 'snav';
v['cur_' + t] = s.tab === t ? 'page' : 'false';
v['pick_' + t] = () => this.setState({ tab: t });
});
['light', 'dark', 'system'].forEach((t) => {
v['th_' + t] = s.theme === t ? 'true' : 'false';
v['setTh_' + t] = () => this.setState({ theme: t });
});
return v;
}
}
</script>`;

function shell(title: string, active: string, body: string, h: number) {
  ACTIVE = active;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
${helmet.replace("</style>", extraCss + "\n</style>")}
<div style="display: flex; flex-wrap: wrap; min-height: ${h}px; font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; color: ${C.text}; background: ${C.bg}">
${sidebar()}
<div style="flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; padding: 0 16px 0 0">
<header style="display: flex; align-items: center; justify-content: center; padding: 8px">
<label class="search"><span style="display: inline-flex">${ic("search", 17)}</span><span class="sr">Search</span><input type="search" placeholder="Search tasks, clients and projects"><kbd>Ctrl K</kbd></label>
</header>
<main class="card" style="flex: 1">
${body}
</main>
</div>
</div>
</x-dc>
${script(1440, h)}
</body>
</html>
`;
}

// ---- Tasks
const tasksBody = (narrow: boolean) => `<div style="padding: 0 40px 48px">
${projectHeader()}
${list(narrow, narrow ? "DAT-145" : undefined)}
</div>
${narrow ? panel() : ""}`;

// ---- Timer
const TYPE = { Development: "#5b5bd6", Analysis: "#3db56b", Meetings: "#e3a008", Admin: "#a1a1aa" } as const;
type Run = { from: string; to: string; key?: string; title: string; type: keyof typeof TYPE; dur: string; origin: "Manual" | "Resumed"; running?: boolean };
const runs: Run[] = [
  { from: "14:05", to: "now", key: "DAT-145", title: "Replay events in daily batches", type: "Development", dur: "1:12:40", origin: "Resumed", running: true },
  { from: "12:30", to: "13:40", key: "DAT-140", title: "BigQuery cost alert over $2k a day", type: "Analysis", dur: "1 h 10", origin: "Manual" },
  { from: "11:00", to: "11:45", title: "Weekly sync with finance", type: "Meetings", dur: "45 min", origin: "Manual" },
  { from: "09:20", to: "10:50", key: "DAT-145", title: "Replay events in daily batches", type: "Development", dur: "1 h 30", origin: "Manual" },
  { from: "08:40", to: "09:10", title: "Invoices and email", type: "Admin", dur: "30 min", origin: "Manual" },
];
const toX = (t: string) => { const [h, m] = (t === "now" ? "15:18" : t).split(":").map(Number); return ((h + m / 60 - 8) / 12) * 100; };

const timerBody = () => {
  const blocks = runs.map((r) => `<span title="${r.title}, ${r.from} to ${r.to}" style="position: absolute; top: 10px; bottom: 10px; left: ${toX(r.from).toFixed(2)}%; width: ${(toX(r.to) - toX(r.from)).toFixed(2)}%; border-radius: 6px; background: ${TYPE[r.type]}${r.running ? "" : "d9"}"></span>`).join("");
  const ticks = [8, 10, 12, 14, 16, 18, 20].map((h) => `<span style="position: absolute; left: ${(((h - 8) / 12) * 100).toFixed(2)}%; transform: translateX(${h === 8 ? "0" : h === 20 ? "-100%" : "-50%"}); font-size: 12px; color: ${C.text3}" class="tnum">${String(h).padStart(2, "0")}:00</span>`).join("");
  const rows = runs.map((r) => `<tr${r.running ? ` class="sel"` : ""}><td class="tnum" style="color: ${C.text2}">${r.from} – ${r.to}</td><td class="ttl">${r.key ? `<span class="mono" style="margin-right: 10px">${r.key}</span>` : ""}<span>${r.title}</span></td><td><span style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; color: ${C.text2}"><span class="dot" style="background: ${TYPE[r.type]}"></span>${r.type}</span></td><td style="font-size: 14px; color: ${C.text2}">${r.origin}</td><td class="tnum" style="text-align: right; font-weight: ${r.running ? 600 : 400}; color: ${r.running ? C.indigoText : C.text}">${r.dur}</td><td style="text-align: right">${r.running ? "" : `<button class="ib" aria-label="Resume ${r.title}">${ic("play", 16)}</button>`}</td></tr>`).join("\n");
  const byType = [["Development", "2 h 42", 51], ["Analysis", "1 h 10", 22], ["Meetings", "45 min", 14], ["Admin", "30 min", 9]] as const;
  return `<div style="padding: 0 40px 48px">
<h1 style="margin: 32px 0 0; font-size: 30px; font-weight: 600; letter-spacing: -0.02em">Timer</h1>
<p style="margin: 8px 0 0; font-size: 17px; color: ${C.text2}">Track your time and link it to a task.</p>

<section aria-label="Running timer" style="margin-top: 28px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; padding: 16px 16px 16px 20px; border: 1px solid ${C.line}; border-radius: 12px; background: ${C.surface}">
<span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 9999px; background: ${C.indigo}; box-shadow: 0 0 0 4px rgb(91 91 214 / 16%)"></span>
<div style="flex: 1 1 280px; min-width: 0">
<label class="sr" for="doing">What are you working on?</label>
<input id="doing" value="Replay events in daily batches" style="width: 100%; border: 0; outline: 0; font: inherit; font-size: 18px; font-weight: 500; color: ${C.text}; background: none; padding: 0">
<div style="margin-top: 6px; display: flex; gap: 10px; align-items: center; font-size: 14px; color: ${C.text2}"><span class="mono">DAT-145</span>Backfill Snowflake events for Q3<span aria-hidden="true">·</span><span style="display: inline-flex; align-items: center; gap: 6px"><span class="dot" style="background: ${TYPE.Development}"></span>Development</span></div>
</div>
<span class="tnum" style="font-size: 30px; font-weight: 600; letter-spacing: -0.01em">1:12:40</span>
<button class="btn">${ic("square", 15)}Stop timer</button>
</section>

<dl style="margin: 20px 0 0; display: flex; flex-wrap: wrap; border: 1px solid ${C.line}; border-radius: 12px">
<div style="flex: 1 1 200px; padding: 16px 20px"><dt style="font-size: 14px; color: ${C.text2}">Today</dt><dd class="tnum" style="margin: 6px 0 0; font-size: 22px; font-weight: 600">5 h 07 min</dd></div>
<div style="flex: 1 1 200px; padding: 16px 20px; border-left: 1px solid ${C.line}"><dt style="font-size: 14px; color: ${C.text2}">This week</dt><dd class="tnum" style="margin: 6px 0 0; font-size: 22px; font-weight: 600">26 h 45 min</dd></div>
<div style="flex: 2 1 320px; padding: 16px 20px; border-left: 1px solid ${C.line}"><dt style="font-size: 14px; color: ${C.text2}">Task with the most hours</dt><dd style="margin: 6px 0 0; font-size: 16px; font-weight: 500; display: flex; gap: 10px; align-items: baseline"><span class="mono">DAT-145</span>Backfill Snowflake events for Q3<span class="tnum" style="margin-left: auto; color: ${C.text2}; font-weight: 400">9 h 10</span></dd></div>
</dl>

<section style="margin-top: 36px">
<div style="display: flex; align-items: center; gap: 12px">
<h2 class="sec-h">Your day</h2>
<div style="margin-left: auto; display: flex; align-items: center; gap: 4px" role="group" aria-label="Change the day">
<button class="ib" aria-label="Previous day">${ic("chevron-left", 18)}</button>
<button class="btn sec" style="height: 34px; padding: 0 12px; font-size: 14px">Today</button>
<button class="ib" aria-label="Next day" disabled style="opacity: .4; cursor: default">${ic("chevron-right", 18)}</button>
</div>
</div>
<div role="img" aria-label="Timeline of the day, 8:00 to 20:00, five sessions" style="margin-top: 14px; position: relative; height: 60px; border: 1px solid ${C.line}; border-radius: 10px; background: repeating-linear-gradient(90deg, transparent 0, transparent calc(100% / 12 - 1px), ${C.line} calc(100% / 12 - 1px), ${C.line} calc(100% / 12))">
${blocks}
<span aria-hidden="true" style="position: absolute; top: -4px; bottom: -4px; left: ${toX("now").toFixed(2)}%; width: 2px; background: ${C.text}; border-radius: 2px"></span>
</div>
<div style="position: relative; height: 18px; margin-top: 8px">${ticks}</div>
</section>

<div style="display: flex; flex-wrap: wrap; gap: 32px; margin-top: 36px; align-items: flex-start">
<section style="flex: 999 1 560px; min-width: 0">
<div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
<h2 class="sec-h" style="margin-right: auto">Sessions of the day</h2>
<label class="search" style="max-width: 260px; height: 36px"><span style="display: inline-flex">${ic("search", 16)}</span><span class="sr">Search a run</span><input type="search" placeholder="Search a run" style="font-size: 14px"></label>
<button class="pill" style="height: 36px; font-size: 14px">${ic("list-filter", 16)}Filter</button>
</div>
<table class="t" style="margin-top: 12px; font-size: 15px">
<thead><tr><th scope="col" style="width: 17%">Time</th><th scope="col" style="width: 43%">Task</th><th scope="col" style="width: 15%">Type</th><th scope="col" style="width: 10%">Origin</th><th scope="col" style="width: 9%">Duration</th><th scope="col" style="width: 6%">Resume</th></tr></thead>
<tbody>
${rows}
</tbody></table>
<p style="margin: 14px 0 0 16px; font-size: 14px; color: ${C.text2}" class="tnum">Total logged: 5 h 07 min</p>
</section>
<section style="flex: 1 1 280px; min-width: 0">
<h2 class="sec-h">Time by type</h2>
<p class="sec-p">Today</p>
<ul style="list-style: none; margin: 18px 0 0; padding: 0; display: flex; flex-direction: column; gap: 18px">
${byType.map(([n, t, p]) => `<li><div style="display: flex; align-items: center; gap: 8px; font-size: 15px"><span class="dot" style="background: ${TYPE[n]}"></span>${n}<span class="tnum" style="margin-left: auto; color: ${C.text2}">${t}</span></div><div aria-hidden="true" style="margin-top: 8px; height: 6px; border-radius: 9999px; background: #ececef; overflow: hidden"><span style="display: block; width: ${p}%; height: 100%; background: ${TYPE[n]}"></span></div></li>`).join("\n")}
</ul>
</section>
</div>
</div>`;
};

// ---- Settings
const sub = (t: string, icon: string, label: string) => `<button class="{{cls_${t}}}" aria-current="{{cur_${t}}}" onClick="{{pick_${t}}}">${ic(icon, 18)}${label}</button>`;
const head = (t: string, s: string, action = "") => `<div style="display: flex; align-items: flex-start; gap: 16px; flex-wrap: wrap"><div style="flex: 1; min-width: 240px"><h2 style="margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -0.01em">${t}</h2><p class="sec-p" style="font-size: 15px; margin-top: 6px">${s}</p></div>${action}</div>`;
const listTools = (placeholder: string, add: string) => `<div style="display: flex; gap: 10px; margin-top: 24px; flex-wrap: wrap"><label class="search" style="max-width: 320px; height: 38px"><span style="display: inline-flex">${ic("search", 16)}</span><span class="sr">${placeholder}</span><input type="search" placeholder="${placeholder}" style="font-size: 14px"></label><button class="btn" style="margin-left: auto; height: 38px">${ic("plus", 16)}${add}</button></div>`;
const info = (t: string) => `<p style="margin: 16px 0 0; display: flex; gap: 10px; font-size: 14px; color: ${C.text2}"><span style="display: inline-flex; flex: none; margin-top: 1px">${ic("info", 16)}</span>${t}</p>`;
const more = (n: string) => `<button class="ib" aria-label="More actions for ${n}" style="margin-left: 4px">${ic("more-vertical", 18)}</button>`;

const settingsBody = () => {
  const states = [["Backlog", "#a1a1aa"], ["In progress", C.indigo], ["Review", C.amber], ["Done", C.green]];
  const types = [["Development", "#5b5bd6", "Tasks, Timer"], ["Analysis", "#3db56b", "Tasks, Timer"], ["Meetings", "#e3a008", "Timer"], ["Admin", "#a1a1aa", "All modules"]];
  const cats = [["Dashboards", "Analysis"], ["Pipeline", "Development"], ["Metrics", "Analysis"], ["Infra", "Development"], ["Docs", "Admin"]];
  return `<div style="padding: 0 40px 48px">
<h1 style="margin: 32px 0 0; font-size: 30px; font-weight: 600; letter-spacing: -0.02em">Settings</h1>
<div style="display: flex; flex-wrap: wrap; gap: 48px; margin-top: 28px; align-items: flex-start">
<nav aria-label="Settings sections" style="flex: 1 1 220px; max-width: 240px; display: flex; flex-direction: column; gap: 2px">
<span style="font-size: 12px; font-weight: 500; color: ${C.text3}; padding: 0 10px 6px">Account</span>
${sub("profile", "user", "Profile")}
${sub("appearance", "palette", "Appearance")}
<span style="font-size: 12px; font-weight: 500; color: ${C.text3}; padding: 18px 10px 6px">Workspace</span>
${sub("states", "columns-3", "Task states")}
${sub("types", "tag", "Types")}
${sub("categories", "layers", "Categories")}
${sub("apps", "app-window", "Apps")}
${sub("currencies", "coins", "Currencies")}
</nav>
<div style="flex: 999 1 480px; min-width: 0; max-width: 760px">

<sc-if value="{{is_profile}}" hint-placeholder-val="{{ true }}">
${head("Profile", "Your profile and your session.")}
<section class="box" style="margin-top: 28px; padding: 24px">
<h3 class="sec-h">Personal information</h3><p class="sec-p">This comes from your account.</p>
<div style="display: flex; flex-direction: column; gap: 22px; margin-top: 22px">
<div><label class="lbl" for="s-name">Full name</label><input id="s-name" class="field" value="Sam Turner"></div>
<div><label class="lbl" for="s-mail">Email</label><input id="s-mail" class="field" value="sam@northdata.io" readonly aria-describedby="s-mail-h"><p class="hint" id="s-mail-h">It can't be changed: it is your identity.</p></div>
<div><label class="lbl" for="s-studio">Studio <span style="font-weight: 400; color: ${C.text2}">(optional)</span></label><input id="s-studio" class="field" placeholder="Your studio or brand" aria-describedby="s-studio-h"><p class="hint" id="s-studio-h">Shown on your documents and exports.</p></div>
</div>
<div style="display: flex; justify-content: flex-end; margin-top: 24px"><button class="btn">Save changes</button></div>
</section>
<section class="box" style="margin-top: 20px; padding: 20px 24px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap">
<div style="flex: 1; min-width: 220px"><h3 class="sec-h">Session</h3><p class="sec-p">Active session on this device.</p></div>
<button class="btn sec" style="color: #b42318">${ic("log-out", 16)}Log out</button>
</section>
</sc-if>

<sc-if value="{{is_appearance}}" hint-placeholder-val="{{ false }}">
${head("Appearance", "How your studio looks in the app.")}
<section class="box" style="margin-top: 28px; padding: 24px">
<h3 class="sec-h">Theme</h3>
<div class="seg" role="group" aria-label="Theme" style="margin-top: 14px">
<button aria-pressed="{{th_light}}" onClick="{{setTh_light}}">${ic("sun", 16)}Light</button>
<button aria-pressed="{{th_dark}}" onClick="{{setTh_dark}}">${ic("moon", 16)}Dark</button>
<button aria-pressed="{{th_system}}" onClick="{{setTh_system}}">${ic("monitor", 16)}System</button>
</div>
<p class="hint" style="margin-top: 14px">System follows the setting of your device. Saved as soon as you pick it.</p>
</section>
</sc-if>

<sc-if value="{{is_states}}" hint-placeholder-val="{{ false }}">
${head("Task states", "The columns of the task board.")}
${listTools("Search states", "Add state")}
<div class="box" style="margin-top: 14px">
${states.map(([n, c], i) => `<div class="row"><span style="color: ${C.text3}; display: inline-flex; cursor: grab" aria-hidden="true">${ic("grip-vertical", 16)}</span><span class="dot" style="background: ${c}; width: 10px; height: 10px"></span><span style="flex: 1; font-weight: 500">${n}</span><span style="font-size: 14px; color: ${C.text2}">Column ${i + 1}</span>${more(n)}</div>`).join("\n")}
</div>
${info("New states show up as columns on the task board right away.")}
</sc-if>

<sc-if value="{{is_types}}" hint-placeholder-val="{{ false }}">
${head("Types", "Kinds of work to classify your tasks.")}
${listTools("Search types", "Add type")}
<div class="box" style="margin-top: 14px">
${types.map(([n, c, m]) => `<div class="row"><span style="display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 5px; background: ${c}1f; color: ${C.text}; font-size: 13px; font-weight: 500; gap: 6px"><span class="dot" style="background: ${c}"></span>${n}</span><span style="flex: 1"></span><span style="font-size: 14px; color: ${C.text2}">${m}</span>${more(n)}</div>`).join("\n")}
</div>
${info("Types group your tasks by area of work and show as labels.")}
</sc-if>

<sc-if value="{{is_categories}}" hint-placeholder-val="{{ false }}">
${head("Categories", "Sort tasks and reports by topic.")}
${listTools("Search categories", "Add category")}
<div class="box" style="margin-top: 14px">
${cats.map(([n, t]) => `<div class="row"><span style="flex: 1; font-weight: 500">${n}</span><span style="font-size: 14px; color: ${C.text2}">${t}</span>${more(n)}</div>`).join("\n")}
</div>
${info("Categories help you filter tasks and build reports by topic.")}
</sc-if>

<sc-if value="{{is_apps}}" hint-placeholder-val="{{ false }}">
${head("Apps", "The modules of the product.")}
<div class="box" style="margin-top: 28px">
${[["square-check", "Tasks", "Board and list of your work"], ["timer", "Timer", "Time tracked against tasks"], ["trending-up", "Incomes", "Money in, by client"], ["trending-down", "Expenses", "Money out, by account"]].map(([i, n, d]) => `<div class="row"><span style="width: 32px; height: 32px; border-radius: 8px; background: ${C.hover}; display: inline-flex; align-items: center; justify-content: center">${ic(i, 17)}</span><span style="flex: 1"><span style="display: block; font-weight: 500">${n}</span><span style="display: block; font-size: 14px; color: ${C.text2}">${d}</span></span><span style="font-size: 13px; color: ${C.greenText}; background: ${C.greenBg}; padding: 3px 9px; border-radius: 9999px; font-weight: 500">On</span></div>`).join("\n")}
</div>
${info("Apps are the product's modules and can't be edited from your account.")}
</sc-if>

<sc-if value="{{is_currencies}}" hint-placeholder-val="{{ false }}">
${head("Currencies", "The currencies available for your accounts.")}
${listTools("Search currencies", "Add currency")}
<div class="box" style="margin-top: 14px">
${[["US Dollar", "$", 2], ["Euro", "€", 2], ["Argentine Peso", "ARS", 2], ["Bitcoin", "₿", 8]].map(([n, s, d]) => `<div class="row"><span class="mono" style="width: 44px; color: ${C.text}">${s}</span><span style="flex: 1; font-weight: 500">${n}</span><span class="tnum" style="font-size: 14px; color: ${C.text2}">${d} decimals</span>${more(String(n))}</div>`).join("\n")}
</div>
${info("Currencies are global and are used to work out the balance of your accounts.")}
</sc-if>

</div>
</div>
</div>`;
};


// ---- Create task panel
function createPanel() {
  const ph = (t: string) => `<span style="color: ${C.text3}">${t}</span>`;
  const prop = (k: string, v: string) => `<div class="prop"><span style="color: ${C.text2}">${k}</span><div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">${v}</div></div>`;
  return `<aside class="panel" aria-labelledby="new-title" style="position: absolute; top: 0; right: 0; bottom: 0; width: 620px; max-width: 100%; background: ${C.surface}; border-left: 1px solid ${C.line}; border-top-left-radius: 16px; box-shadow: -12px 0 32px rgb(0 0 0 / 8%); display: flex; flex-direction: column; overflow: hidden">
<header style="padding: 28px 24px 20px 32px; border-bottom: 1px solid ${C.line}; display: flex; gap: 8px; align-items: flex-start">
<div style="flex: 1; min-width: 0">
<p id="new-title" style="margin: 0; font-size: 14px; color: ${C.text2}">New task in Q4 data platform</p>
<label class="sr" for="n-title">Task title</label>
<input id="n-title" placeholder="Task title" autofocus style="margin-top: 8px; width: 100%; border: 0; outline: 0; padding: 0; font: inherit; font-size: 22px; font-weight: 600; letter-spacing: -0.01em; color: ${C.text}; background: none">
</div>
<button class="ib" aria-label="Open as full page">${ic("maximize-2", 17)}</button>
<button class="ib" aria-label="Close">${ic("x", 20)}</button>
</header>
<div style="flex: 1; overflow-y: auto; padding: 28px 32px 32px; font-size: 16px">
<div style="display: flex; flex-direction: column; gap: 4px">
${prop("Status", `<button class="val">${status.backlog}Backlog</button>`)}
${prop("Priority", `<button class="val">${ic("signal-high", 16, ` style="color: ${C.text3}"`)}${ph("No priority")}</button>`)}
${prop("Assignee", `<button class="val"><span aria-hidden="true" style="width: 22px; height: 22px; border-radius: 9999px; border: 1px dashed ${C.lineStrong}; display: inline-flex; align-items: center; justify-content: center; color: ${C.text3}">${ic("user", 13)}</span>${ph("Unassigned")}</button>`)}
${prop("Labels", `<button class="val"><span style="color: ${C.text3}; display: inline-flex">${ic("plus", 15)}</span>${ph("Add labels")}</button>`)}
${prop("Due date", `<button class="val"><span style="color: ${C.text3}; display: inline-flex">${ic("calendar", 16)}</span>${ph("No due date")}</button>`)}
${prop("Blocks", `<button class="val"><span style="color: ${C.text3}; display: inline-flex">${ic("link", 16)}</span>${ph("Add a blocked task")}</button>`)}
</div>
<h3 class="h3" style="margin-top: 40px"><label for="n-desc">Description</label></h3>
<textarea id="n-desc" rows="4" placeholder="What needs to happen, and how will you know it is done?" style="margin-top: 12px; width: 100%; box-sizing: border-box; border: 1px solid ${C.lineStrong}; border-radius: 5px; padding: 12px 14px; font: inherit; font-size: 15px; line-height: 1.55; color: ${C.text}; resize: vertical"></textarea>
<div style="display: flex; align-items: center; gap: 12px; margin-top: 36px"><h3 class="h3" style="margin: 0">Subtasks</h3><span style="color: ${C.text2}">0</span></div>
<div style="margin-top: 14px; border: 1px dashed ${C.lineStrong}; border-radius: 12px; background: ${C.zone}; padding: 28px 24px; display: flex; flex-direction: column; align-items: center; text-align: center">
<div aria-hidden="true" style="position: relative; width: 132px; height: 64px">
<div style="position: absolute; left: 10px; top: 4px; width: 112px; height: 22px; border-radius: 6px; background: ${C.surface}; border: 1px solid ${C.line}; display: flex; align-items: center; gap: 8px; padding: 0 8px; box-sizing: border-box"><span style="width: 10px; height: 10px; border-radius: 3px; background: ${C.text}"></span><span style="flex: 1; height: 4px; border-radius: 4px; background: #d9d9de"></span></div>
<div style="position: absolute; left: 0; top: 34px; width: 132px; height: 26px; border-radius: 6px; background: ${C.surface}; border: 1px solid ${C.lineStrong}; box-shadow: 0 2px 6px rgb(0 0 0 / 6%); display: flex; align-items: center; gap: 8px; padding: 0 8px; box-sizing: border-box"><span style="width: 11px; height: 11px; border-radius: 3px; border: 1.5px solid ${C.text3}"></span><span style="flex: 1; height: 4px; border-radius: 4px; background: #e4e4e8"></span><span style="width: 14px; height: 14px; border-radius: 9999px; background: radial-gradient(circle at 30% 30%, #c7d2fe, #6366f1)"></span></div>
</div>
<p style="margin: 16px 0 0; font-weight: 500">No subtasks yet</p>
<p style="margin: 6px 0 0; font-size: 14px; color: ${C.text2}; max-width: 36ch; line-height: 1.5">Break the task into steps you can check off. Progress shows up on the list as you go.</p>
<button class="btn sec" style="margin-top: 18px; height: 36px; font-size: 14px">${ic("plus", 16)}Add subtask</button>
</div>
</div>
<footer style="padding: 16px 32px; border-top: 1px solid ${C.line}; display: flex; justify-content: flex-end; gap: 10px; background: ${C.surface}">
<button class="btn sec">Cancel</button>
<button class="btn">Create</button>
</footer>
</aside>`;
}

const tasksBody2 = (mode: "list" | "detail" | "create") => `<div style="padding: 0 40px 48px">
${projectHeader()}
${list(mode !== "list", mode === "detail" ? "DAT-145" : undefined)}
</div>
${mode === "detail" ? panel() : mode === "create" ? createPanel() : ""}`;

// ---- Charts (dataviz reference palette: slot 1 blue, slot 2 orange)
const S1 = "#257de0", S2 = "#f47230";
const tipCss = `.bar{position:relative;display:block;border-radius:4px 4px 0 0;cursor:default}
.bar::before{content:"";position:absolute;inset:-6px -4px 0}
.bar:hover::after{content:attr(data-tip);position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);white-space:nowrap;background:${C.text};color:#fff;font-size:12px;font-weight:500;padding:5px 8px;border-radius:5px;z-index:3;pointer-events:none}
.bar:hover{filter:brightness(.92)}
.legend{display:flex;gap:16px;font-size:13px;color:${C.text2}}.legend span{display:inline-flex;align-items:center;gap:6px}
.sw{width:10px;height:10px;border-radius:3px;display:inline-block}`;
const k = (n: number) => "$" + n.toLocaleString("en-US");

function grouped(months: string[], a: number[], b: number[], max: number, h = 200) {
  const grid = [0, 5000, 10000, 15000].map((v) => `<div style="position: absolute; left: 0; right: 0; bottom: ${(v / max) * 100}%; border-top: 1px ${v ? "dashed" : "solid"} ${v ? C.line : C.lineStrong}"><span class="tnum" style="position: absolute; left: 0; top: -9px; transform: translateX(-100%); padding-right: 8px; font-size: 12px; color: ${C.text3}">${v ? v / 1000 + "k" : "0"}</span></div>`).join("");
  const cols = months.map((m, i) => `<div style="flex: 1; display: flex; flex-direction: column; align-items: center"><div style="height: ${h}px; display: flex; align-items: flex-end; gap: 2px"><span class="bar" data-tip="${m}: income ${k(a[i])}" style="width: 18px; height: ${(a[i] / max) * h}px; background: ${S1}"></span><span class="bar" data-tip="${m}: expenses ${k(b[i])}" style="width: 18px; height: ${(b[i] / max) * h}px; background: ${S2}"></span></div><span style="margin-top: 8px; font-size: 13px; color: ${i === months.length - 1 ? C.text : C.text2}">${m}</span></div>`).join("");
  return `<div style="position: relative; margin: 18px 0 0 36px"><div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 0; height: ${h}px">${grid}</div><div style="position: relative; display: flex">${cols}</div></div>`;
}
function single(labels: string[], vals: number[], max: number, fmt: (n: number) => string, color = S1, h = 160, ticks: number[] = []) {
  const grid = ticks.map((v) => `<div style="position: absolute; left: 0; right: 0; bottom: ${(v / max) * 100}%; border-top: 1px ${v ? "dashed" : "solid"} ${v ? C.line : C.lineStrong}"><span class="tnum" style="position: absolute; left: 0; top: -9px; transform: translateX(-100%); padding-right: 8px; font-size: 12px; color: ${C.text3}">${v}</span></div>`).join("");
  const cols = labels.map((l, i) => `<div style="flex: 1; display: flex; flex-direction: column; align-items: center"><div style="height: ${h}px; display: flex; align-items: flex-end"><span class="bar" data-tip="${l}: ${fmt(vals[i])}" style="width: 22px; height: ${Math.max(vals[i] ? 2 : 0, (vals[i] / max) * h)}px; background: ${color}"></span></div><span style="margin-top: 8px; font-size: 13px; color: ${i === labels.length - 1 ? C.text : C.text2}">${l}</span></div>`).join("");
  return `<div style="position: relative; margin: 18px 0 0 ${ticks.length ? 30 : 0}px"><div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 0; height: ${h}px">${grid}</div><div style="position: relative; display: flex">${cols}</div></div>`;
}

const MONTHS = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
const INC = [11200, 12900, 9800, 13600, 14800, 5600];
const EXP = [4100, 4600, 3900, 5200, 6250, 1350];
const panelBox = (title: string, sub: string, body: string, extra = "") => `<section class="box" style="padding: 20px 24px 22px; min-width: 0">
<div style="display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap"><div style="flex: 1; min-width: 180px"><h2 class="sec-h">${title}</h2><p class="sec-p">${sub}</p></div>${extra}</div>
${body}
</section>`;
const statStrip = (items: [string, string, string?][]) => `<dl style="margin: 24px 0 0; display: flex; flex-wrap: wrap; border: 1px solid ${C.line}; border-radius: 12px; box-shadow: 0 1px 2px rgb(0 0 0 / 3%)">${items.map(([a, b, c], i) => { return `<div style="flex: 1 1 200px; padding: 18px 20px;${i ? ` border-left: 1px solid ${C.line}` : ""}"><dt style="font-size: 14px; color: ${C.text2}">${a}</dt><dd class="tnum" style="margin: 6px 0 0; font-size: 22px; font-weight: 600">${b}</dd>${c ? `<dd style="margin: 4px 0 0; font-size: 13px; color: ${C.text2}">${c}</dd>` : ""}</div>`; }).join("")}</dl>`;
const pageHead = (t: string, s: string, action = "") => `<div style="display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-top: 32px"><div style="flex: 1; min-width: 240px"><h1 style="margin: 0; font-size: 30px; font-weight: 600; letter-spacing: -0.02em">${t}</h1><p style="margin: 8px 0 0; font-size: 17px; color: ${C.text2}">${s}</p></div>${action}</div>`;

const dashboardBody = () => {
  const states = [["In progress", 4, C.indigo], ["Review", 3, C.amber], ["Backlog", 6, "#a1a1aa"], ["Done", 24, C.green]] as const;
  const total = 37;
  const seg = states.map(([n, v, c]) => `<span class="bar" data-tip="${n}: ${v} tasks" style="flex: ${v}; height: 14px; border-radius: 4px; background: ${c}"></span>`).join("");
  const clients = [["Lumen Health", 9600, 70], ["Northwind Data", 19200, 152], ["Atlas Retail", 5700, 58], ["Kite Labs", 3640, 41]] as const;
  const maxRate = 140;
  const hours = [6.5, 7.2, 5.8, 4.9, 0, 1.2, 5.1];
  const days = ["Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Today"];
  const byType = [["Development", "14 h 20", 47, "#5b5bd6"], ["Analysis", "8 h 05", 26, "#3db56b"], ["Meetings", "5 h 10", 17, "#e3a008"], ["Admin", "3 h 07", 10, "#a1a1aa"]] as const;
  return `<div style="padding: 0 40px 48px">
${pageHead("Dashboard", "Your activity as of Monday, Nov 3.", `<a class="btn" href="Create.dc.html" style="text-decoration: none; color: #fff">${ic("plus", 16)}New task</a>`)}
${statStrip([["Income this month", "$5,600", "2 entries so far · October closed at $14,800"], ["Expenses this month", "$1,350", "October closed at $6,250"], ["Hours, last 7 days", "30 h 42", "5 h 07 today"], ["Open tasks", "13", "3 due this week"]])}

<section style="margin-top: 20px; display: flex; align-items: center; gap: 16px; flex-wrap: wrap; padding: 14px 16px 14px 20px; border: 1px solid ${C.line}; border-radius: 12px">
<span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 9999px; background: ${C.indigo}; box-shadow: 0 0 0 4px rgb(91 91 214 / 16%)"></span>
<div style="flex: 1 1 260px; min-width: 0"><div style="font-size: 13px; color: ${C.text2}">Timer running</div><div style="margin-top: 2px; font-weight: 500"><span class="mono" style="margin-right: 8px">DAT-145</span>Replay events in daily batches</div></div>
<span class="tnum" style="font-size: 22px; font-weight: 600">1:12:40</span>
<a class="btn sec" href="Timer.dc.html" style="text-decoration: none; height: 36px; font-size: 14px">Open timer</a>
<button class="btn" style="height: 36px; font-size: 14px">${ic("square", 14)}Stop</button>
</section>

<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 20px; margin-top: 20px">
${panelBox("Income vs expenses", "Last six months, USD. November so far.", grouped(MONTHS, INC, EXP, 15000), `<div class="legend"><span><i class="sw" style="background: ${S1}"></i>Income</span><span><i class="sw" style="background: ${S2}"></i>Expenses</span></div>`)}
${panelBox("Hours tracked", "Last 7 days, all tasks.", single(days, hours, 8, (n) => (n ? Math.floor(n) + " h " + String(Math.round((n % 1) * 60)).padStart(2, "0") : "No time"), S1, 200, [0, 4, 8]))}
${panelBox("Rate per client", "Income ÷ hours, last 90 days.", `<table class="t" style="margin-top: 12px; font-size: 15px"><thead><tr><th scope="col" style="width: 32%">Client</th><th scope="col" style="width: 30%">Rate</th><th scope="col" style="width: 16%">Hours</th><th scope="col" style="width: 22%">Income</th></tr></thead><tbody>
${clients.map(([n, inc, h]) => { const r = Math.round(inc / h); return `<tr><td style="font-weight: 500">${n}</td><td><div style="display: flex; align-items: center; gap: 10px"><span aria-hidden="true" style="flex: 1; height: 6px; border-radius: 9999px; background: #ececef; overflow: hidden"><span style="display: block; width: ${(r / maxRate) * 100}%; height: 100%; background: ${S1}"></span></span><span class="tnum" style="width: 56px; text-align: right">$${r}/h</span></div></td><td class="tnum" style="text-align: right; color: ${C.text2}">${h} h</td><td class="tnum" style="text-align: right">${k(inc)}</td></tr>`; }).join("\n")}
</tbody></table>`)}
${panelBox("Tasks by state", `${total} tasks in Q4 data platform.`, `<div role="img" aria-label="In progress 4, Review 3, Backlog 6, Done 24" style="display: flex; gap: 2px; margin-top: 22px">${seg}</div>
<ul style="list-style: none; margin: 18px 0 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px">${states.map(([n, v, c]) => `<li style="display: flex; align-items: center; gap: 8px; font-size: 15px"><i class="sw" style="background: ${c}"></i>${n}<span class="tnum" style="margin-left: auto; color: ${C.text2}">${v}</span></li>`).join("")}</ul>
<h3 style="margin: 26px 0 0; font-size: 14px; font-weight: 600">Due this week</h3>
<ul style="list-style: none; margin: 8px 0 0; padding: 0">${[["urgent", "DAT-140", "BigQuery cost alert over $2k a day", "Today"], ["high", "DAT-109", "Revenue by region report for finance", "Thu"], ["med", "DAT-118", "Rebuild churn dashboard with the new cohorts", "Sat"]].map(([p, id, t, d]) => `<li style="display: flex; align-items: center; gap: 12px; min-height: 40px; border-bottom: 1px solid ${C.line}; font-size: 15px">${prio(p as "urgent")}<span class="mono">${id}</span><span style="flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${t}</span><span style="font-size: 14px; color: ${d === "Today" ? C.orange : C.text2}">${d}</span></li>`).join("")}</ul>`)}
${panelBox("Time by type", "Last 7 days.", `<ul style="list-style: none; margin: 18px 0 0; padding: 0; display: flex; flex-direction: column; gap: 16px">${byType.map(([n, t, p, c]) => `<li><div style="display: flex; align-items: center; gap: 8px; font-size: 15px"><i class="sw" style="background: ${c}"></i>${n}<span class="tnum" style="margin-left: auto; color: ${C.text2}">${t}</span></div><div aria-hidden="true" style="margin-top: 8px; height: 6px; border-radius: 9999px; background: #ececef; overflow: hidden"><span style="display: block; width: ${p}%; height: 100%; background: ${c}"></span></div></li>`).join("")}</ul>`)}
${panelBox("Balance by account", "USD, today.", `<ul style="list-style: none; margin: 14px 0 0; padding: 0">${[["Mercury", "$24,310", "Business checking", S1], ["Wise", "$6,870", "Multi-currency", "#00b894"], ["Savings", "$12,000", "Tax reserve", "#a1a1aa"]].map(([n, v, d, c]) => `<li style="display: flex; align-items: center; gap: 12px; min-height: 52px; border-bottom: 1px solid ${C.line}"><span aria-hidden="true" style="width: 30px; height: 30px; border-radius: 7px; background: ${c}1f; color: ${c}; display: inline-flex; align-items: center; justify-content: center">${ic("wallet", 16)}</span><span style="flex: 1"><span style="display: block; font-weight: 500">${n}</span><span style="display: block; font-size: 13px; color: ${C.text2}">${d}</span></span><span class="tnum" style="font-weight: 600">${v}</span></li>`).join("")}</ul><p class="tnum" style="margin: 14px 0 0; display: flex; font-size: 15px"><span style="color: ${C.text2}">Total</span><span style="margin-left: auto; font-weight: 600">$43,180</span></p>`)}
</div>
</div>`;
};

// ---- Incomes
const incomesBody = () => {
  const rows = [
    ["Nov 2", "Invoice #1046 · Data platform retainer", "Northwind Data", "Retainer", "Mercury", S1, 3200],
    ["Nov 1", "Invoice #1045 · Churn dashboard v2", "Lumen Health", "Project", "Mercury", S1, 2400],
    ["Oct 30", "Invoice #1044 · Metrics layer, phase 1", "Northwind Data", "Project", "Mercury", S1, 4800],
    ["Oct 28", "Workshop: dbt for analysts", "Atlas Retail", "Training", "Wise", "#00b894", 1500],
    ["Oct 25", "Invoice #1043 · Monthly support", "Lumen Health", "Retainer", "Mercury", S1, 1200],
    ["Oct 21", "Invoice #1042 · BigQuery cost audit", "Atlas Retail", "Project", "Mercury", S1, 2100],
    ["Oct 15", "Software license refund", "", "Other", "Wise", "#00b894", 180],
    ["Oct 12", "Invoice #1041 · Data platform retainer", "Northwind Data", "Retainer", "Mercury", S1, 3200],
    ["Oct 5", "Invoice #1040 · Exec digest automation", "Kite Labs", "Project", "Wise", "#00b894", 1820],
  ] as const;
  const sum = rows.reduce((a, r) => a + r[6], 0);
  return `<div style="padding: 0 40px 48px">
${pageHead("Incomes", "Payments and billing of your studio.", `<button class="btn">${ic("plus", 16)}New income</button>`)}
${statStrip([["Income this month", "$5,600", "2 entries"], ["Average ticket", "$2,267", "Across your last 9 incomes"], ["Last income", "$3,200", "Nov 2 · Northwind Data"]])}
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap: 20px; margin-top: 20px">
${panelBox("Income by month", "Last six months, USD. November so far.", single(MONTHS, INC, 15000, k, S1, 150, [0, 5000, 10000, 15000]).replace(/>(5000|10000|15000)</g, (_m, v) => ">" + Number(v) / 1000 + "k<"))}
${panelBox("By client", "October, USD.", `<ul style="list-style: none; margin: 16px 0 0; padding: 0; display: flex; flex-direction: column; gap: 14px">${[["Northwind Data", 8000], ["Atlas Retail", 3600], ["Kite Labs", 1820], ["Lumen Health", 1200], ["No client", 180]].map(([n, v]) => `<li><div style="display: flex; font-size: 15px"><span>${n}</span><span class="tnum" style="margin-left: auto; color: ${C.text2}">${k(v as number)}</span></div><div aria-hidden="true" style="margin-top: 6px; height: 6px; border-radius: 9999px; background: #ececef; overflow: hidden"><span style="display: block; width: ${((v as number) / 8000) * 100}%; height: 100%; background: ${S1}"></span></div></li>`).join("")}</ul>`)}
</div>
<div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 32px; align-items: center">
<label class="search" style="max-width: 320px; height: 38px"><span style="display: inline-flex">${ic("search", 16)}</span><span class="sr">Search incomes</span><input type="search" placeholder="Search incomes" style="font-size: 14px"></label>
<button class="pill" style="height: 38px; font-size: 14px">${ic("plus", 16)}Client</button>
<button class="pill" style="height: 38px; font-size: 14px">${ic("plus", 16)}Account</button>
<button class="pill" style="height: 38px; font-size: 14px">${ic("plus", 16)}Category</button>
<button class="pill" style="height: 38px; font-size: 14px; margin-left: auto">${ic("calendar", 16)}Last 30 days</button>
</div>
<table class="t" style="margin-top: 12px; font-size: 15px">
<thead><tr><th scope="col" style="width: 10%">Date</th><th scope="col" style="width: 36%">Concept</th><th scope="col" style="width: 17%">Client</th><th scope="col" style="width: 12%">Category</th><th scope="col" style="width: 13%">Account</th><th scope="col" style="width: 12%">Amount</th></tr></thead>
<tbody>
${rows.map(([d, c, cl, cat, acc, col, amt]) => `<tr><td style="color: ${C.text2}">${d}</td><td style="font-weight: 500">${c}</td><td style="color: ${cl ? C.text : C.text3}">${cl || "No client"}</td><td><span style="display: inline-flex; align-items: center; height: 24px; padding: 0 9px; border-radius: 5px; border: 1px solid ${C.lineStrong}; font-size: 13px; font-weight: 500">${cat}</span></td><td><span style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; color: ${C.text2}"><span class="dot" style="background: ${col}"></span>${acc}</span></td><td class="tnum" style="text-align: right; font-weight: 500">${k(amt)}</td></tr>`).join("\n")}
</tbody>
<tfoot><tr><td style="font-weight: 600; border-bottom: 0">Total</td><td style="color: ${C.text2}; border-bottom: 0">9 incomes</td><td style="border-bottom: 0"><br></td><td style="border-bottom: 0"><br></td><td style="border-bottom: 0"><br></td><td class="tnum" style="text-align: right; font-weight: 600; border-bottom: 0">${k(sum)}</td></tr></tfoot>
</table>
</div>`;
};

// ---- Sign in, code and first-run setup: no sidebar, one centred card on the grey shell
const authCss = `.auth-card{width:100%;max-width:400px;box-sizing:border-box;padding:40px;background:${C.surface};border:1px solid ${C.line};border-radius:12px;box-shadow:0 1px 2px rgb(0 0 0 / 4%),0 8px 24px rgb(0 0 0 / 4%)}
.auth-card.wide{max-width:520px}
.auth-h{margin:24px 0 0;font-size:22px;font-weight:600;letter-spacing:-0.01em}
.auth-p{margin:8px 0 0;font-size:15px;line-height:1.5;color:${C.text2}}
.btn.block{width:100%;height:42px}
.otp{display:flex;gap:8px;justify-content:space-between}
.otp input{width:48px;height:56px;box-sizing:border-box;border:1px solid ${C.lineStrong};border-radius:5px;background:${C.surface};text-align:center;font:inherit;font-size:22px;font-weight:500;color:${C.text};font-variant-numeric:tabular-nums}
.otp input:focus{outline:0;border-color:${C.brand};box-shadow:0 0 0 3px rgb(79 70 229 / 15%)}
.otp .gap{width:12px;flex:none;align-self:center;height:1px;background:${C.lineStrong}}
.link{border:0;background:none;padding:0;font:inherit;font-size:14px;font-weight:500;color:${C.text};text-decoration:underline;text-decoration-color:${C.lineStrong};text-underline-offset:3px;cursor:pointer}
.link:hover{text-decoration-color:${C.text}}
.steps{display:flex;gap:6px}.steps span{height:4px;flex:1;border-radius:9999px;background:${C.line}}.steps span.on{background:${C.text}}
.authfoot{display:flex;gap:20px;justify-content:center;margin-top:24px;font-size:13px;color:${C.text3}}
.authfoot a{color:${C.text3};text-decoration:none}.authfoot a:hover{color:${C.text}}
.selectish{display:flex;align-items:center;justify-content:space-between}
.split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);min-height:100%}
.split .form{display:flex;flex-direction:column;justify-content:space-between;padding:40px 56px;background:${C.surface}}
.split .form main{width:100%;max-width:380px;margin:0 auto}
.brandside{position:relative;overflow:hidden;margin:12px;border-radius:16px;padding:56px;display:flex;flex-direction:column;justify-content:space-between;color:#fff;background:#312e81}
.brandside .w{background:#fff;color:${C.text};border-radius:12px}
.glow{background:${C.bg}}
@media (max-width:900px){.split{grid-template-columns:1fr}.brandside{display:none}.split .form{padding:32px 20px}}`;

const mark = `<div style="display: flex; align-items: center; gap: 10px">
<span style="width: 36px; height: 36px; border-radius: 9px; background: ${C.brandGrad}; color: #fff; box-shadow: 0 2px 6px rgb(0 0 0 / 14%); display: inline-flex; align-items: center; justify-content: center">${ic("layers", 19)}</span>
<span style="font-size: 16px; font-weight: 600; letter-spacing: -0.01em">CRM Home</span>
</div>`;

const authScript = (h: number) => `<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":1440,"height":${h}}}'>
class Component extends DCLogic {
constructor(props) { super(props); this.state = { theme: 'system', lang: 'en' }; }
renderVals() {
const s = this.state;
const v = {};
['light', 'dark', 'system'].forEach((t) => { v['th_' + t] = s.theme === t ? 'true' : 'false'; v['setTh_' + t] = () => this.setState({ theme: t }); });
['en', 'es'].forEach((l) => { v['lg_' + l] = s.lang === l ? 'true' : 'false'; v['setLg_' + l] = () => this.setState({ lang: l }); });
return v;
}
}
</script>`;

const brandPanel = () => {
  const rows: [string, string, string, number][] = [["Northwind Data", "42 h", "$142", 100], ["Lumen Health", "31 h", "$118", 83], ["Ruiz Studio", "28 h", "$96", 68], ["Atlas Retail", "25 h", "$74", 52]];
  return `<aside class="brandside" aria-label="About CRM Home">
<div></div>
<div style="position: relative; z-index: 1">
<h2 style="margin: 0; font-size: 40px; line-height: 1.1; font-weight: 600; letter-spacing: -0.025em; max-width: 14ch; text-wrap: balance">Tasks, time and money in one place.</h2>
<p style="margin: 16px 0 0; font-size: 17px; line-height: 1.55; color: #dcdbff; max-width: 44ch">Track the hours behind every task and see which client pays you best, without exporting a thing.</p>
<figure class="w" style="margin: 40px 0 0; max-width: 460px; padding: 20px 22px 14px; box-shadow: 0 2px 4px rgb(0 0 0 / 16%), 0 20px 40px rgb(0 0 0 / 24%)">
<figcaption style="display: flex; align-items: baseline; justify-content: space-between"><span style="font-size: 15px; font-weight: 600">Rate per client</span><span style="font-size: 13px; color: ${C.text2}">Last 90 days</span></figcaption>
<table style="width: 100%; margin-top: 10px; border-collapse: collapse; font-size: 14px">
<thead><tr><th class="sr">Client</th><th class="sr">Hours</th><th class="sr">Rate</th></tr></thead>
<tbody>${rows.map(([c, h, r, w], i) => `<tr style="${i ? `border-top: 1px solid ${C.line}` : ""}"><td style="padding: 9px 0">${c}</td><td class="tnum" style="padding: 9px 12px; color: ${C.text2}; text-align: right">${h}</td><td style="padding: 9px 0; width: 46%"><span style="display: flex; align-items: center; gap: 10px"><span style="flex: 1; height: 6px; border-radius: 9999px; background: ${C.brandSoft}"><span style="display: block; width: ${w}%; height: 100%; border-radius: 9999px; background: ${i ? "#a5b4fc" : C.brand}"></span></span><span class="tnum" style="font-weight: 600; min-width: 4ch; text-align: right">${r}</span></span></td></tr>`).join("")}</tbody>
</table>
</figure>
</div>
<p style="position: relative; z-index: 1; margin: 0; font-size: 13px; color: #dcdbff">Your data stays in your workspace.</p>
</aside>`;
};

function splitShell(title: string, body: string, h: number) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
${helmet.replace("</style>", extraCss + "\n" + authCss + "\n</style>")}
<div class="split" style="min-height: ${h}px; font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; color: ${C.text}; background: ${C.surface}">
<div class="form">
${mark}
${body}
<nav class="authfoot" aria-label="Legal" style="justify-content: flex-start; margin: 0"><span>© 2026 CRM Home</span><a href="#">Terms</a><a href="#">Privacy</a><a href="#">Help</a></nav>
</div>
${brandPanel()}
</div>
</x-dc>
${authScript(h)}
</body>
</html>
`;
}

function authShell(title: string, body: string, h: number) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
${helmet.replace("</style>", extraCss + "\n" + authCss + "\n</style>")}
<div style="min-height: ${h}px; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 48px 16px; font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; color: ${C.text}" class="glow">
${body}
<nav class="authfoot" aria-label="Legal"><a href="#">Terms</a><a href="#">Privacy</a><a href="#">Help</a></nav>
</div>
</x-dc>
${authScript(h)}
</body>
</html>
`;
}

const loginBody = () => `<main>
<h1 class="auth-h" style="font-size: 30px; letter-spacing: -0.02em; margin-top: 0">Welcome back</h1>
<p class="auth-p">Enter your email and we'll send you a 6-digit code. No password needed.</p>
<form style="margin-top: 28px" onsubmit="return false">
<label class="lbl" for="email">Email</label>
<input id="email" class="field" type="email" autocomplete="email" placeholder="you@company.com">
<button class="btn block" style="margin-top: 16px" type="submit">Continue</button>
</form>
<div style="display: flex; align-items: center; gap: 12px; margin-top: 24px; padding: 14px 16px; border-radius: 10px; background: ${C.brandSoft}; border: 1px solid ${C.brandLine}; font-size: 14px; color: ${C.brandText}"><span style="display: inline-flex">${ic("info", 16)}</span><span>New here? The same code creates your account.</span></div>
</main>`;

const otpBody = () => {
  const box = (v: string, i: number) => `<input inputmode="numeric" maxlength="1" aria-label="Digit ${i + 1} of 6" value="${v}">`;
  const vals = ["4", "8", "1", "", "", ""];
  return `<main>
<h1 class="auth-h" style="font-size: 30px; letter-spacing: -0.02em; margin-top: 0">Check your email</h1>
<p class="auth-p">We sent a 6-digit code to <strong style="color: ${C.text}; font-weight: 500">ana@studio.com</strong>. <button class="link" type="button">Change</button></p>
<form style="margin-top: 28px" onsubmit="return false">
<fieldset style="border: 0; margin: 0; padding: 0">
<legend class="lbl">Code</legend>
<div class="otp">${vals.slice(0, 3).map(box).join("")}<span class="gap" aria-hidden="true"></span>${vals.slice(3).map((v, i) => box(v, i + 3)).join("")}</div>
</fieldset>
<button class="btn block" style="margin-top: 20px" type="submit">Verify</button>
</form>
<div style="display: flex; justify-content: space-between; align-items: center; margin-top: 20px; font-size: 14px; color: ${C.text2}">
<a href="Login.dc.html" style="display: inline-flex; align-items: center; gap: 6px; color: ${C.text2}; text-decoration: none">${ic("chevron-left", 16)}Back</a>
<span class="tnum">Resend code in 0:24</span>
</div>
</main>`;
};

const setupBody = () => `<main class="auth-card wide" style="padding: 0; overflow: hidden">
<div style="padding: 28px 40px 24px; background: ${C.brandSoft}; border-bottom: 1px solid ${C.brandLine}">
${mark}
<h1 class="auth-h">Set up your workspace</h1>
<p class="auth-p">A few details to get started. You can change all of them later in Settings.</p>
</div>
<form style="padding: 8px 40px 32px; display: grid; gap: 22px" onsubmit="return false">
<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px">
<div><label class="lbl" for="name">Your name</label><input id="name" class="field" autocomplete="name" placeholder="Ana Ruiz"></div>
<div><label class="lbl" for="ws">Workspace name</label><input id="ws" class="field" placeholder="Ruiz Studio"></div>
</div>
<div><span class="lbl">Language</span>
<div class="seg" role="group" aria-label="Language"><button type="button" aria-pressed="{{lg_en}}" onClick="{{setLg_en}}">English</button><button type="button" aria-pressed="{{lg_es}}" onClick="{{setLg_es}}">Español</button></div></div>
<div><label class="lbl" for="cur">Main currency</label>
<button id="cur" type="button" class="field selectish" aria-haspopup="listbox"><span style="display: inline-flex; align-items: center; gap: 10px"><span class="mono" style="color: ${C.text}">USD</span>US dollar</span><span style="color: ${C.text3}; display: inline-flex">${ic("chevron-down", 16)}</span></button>
<p class="hint">Incomes and expenses in other currencies are converted to this one on the Dashboard.</p></div>
<div><span class="lbl">Theme</span>
<div class="seg" role="group" aria-label="Theme"><button type="button" aria-pressed="{{th_light}}" onClick="{{setTh_light}}">${ic("sun", 16)}Light</button><button type="button" aria-pressed="{{th_dark}}" onClick="{{setTh_dark}}">${ic("moon", 16)}Dark</button><button type="button" aria-pressed="{{th_system}}" onClick="{{setTh_system}}">${ic("monitor", 16)}System</button></div></div>
<div><label class="lbl" for="inv">Invite teammates <span style="font-weight: 400; color: ${C.text2}">(optional)</span></label>
<input id="inv" class="field" placeholder="name@company.com, name@company.com">
<p class="hint">They get an email to join this workspace.</p></div>
<div style="display: flex; justify-content: flex-end; gap: 10px; padding-top: 20px; border-top: 1px solid ${C.line}">
<button class="btn sec" type="button">Skip for now</button>
<button class="btn" type="submit">Go to Dashboard</button>
</div>
</form>
</main>`;

await Bun.write(OUT + "Login.dc.html", splitShell("Sign in", loginBody(), 900));
await Bun.write(OUT + "Code.dc.html", splitShell("Check your email", otpBody(), 900));
await Bun.write(OUT + "Setup.dc.html", authShell("Set up your workspace", setupBody(), 1100));

const shellX = (t: string, a: string, b: string, h: number) => shell(t, a, b, h).replace("</style>", tipCss + "\n</style>");
await Bun.write(OUT + "Main.dc.html", shell("Q4 data platform, list view", "Tasks", tasksBody2("list"), 1452));
await Bun.write(OUT + "Detail.dc.html", shell("Q4 data platform, task panel open", "Tasks", tasksBody2("detail"), 1452));
await Bun.write(OUT + "Create.dc.html", shell("Q4 data platform, new task", "Tasks", tasksBody2("create"), 1452));
await Bun.write(OUT + "Timer.dc.html", shell("Timer", "Timer", timerBody(), 1052));
await Bun.write(OUT + "Settings.dc.html", shell("Settings", "Settings", settingsBody(), 1012));
await Bun.write(OUT + "Dashboard.dc.html", shellX("Dashboard", "Dashboard", dashboardBody(), 1480));
await Bun.write(OUT + "Incomes.dc.html", shellX("Incomes", "Incomes", incomesBody(), 1340));
console.log("ok");
