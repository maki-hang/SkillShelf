import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  rpc,
  icon,
  e,
  badge,
  row,
  score,
  template,
  type Row,
  type Data,
  type Item,
} from "./library";
import "./style.css";
const $ = <T extends HTMLElement = HTMLElement>(q: string) =>
  document.querySelector<T>(q)!;
const all = (q: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(q));
const val = (k: string) => $<HTMLInputElement>("#" + k)?.value?.trim() || "";
const checked = (k: string) => !!$<HTMLInputElement>("#" + k)?.checked;
const quick = location.search.includes("quick"),
  app = $("#app"),
  dialog = $<HTMLDialogElement>("#modal");
const logo = `<div class="brand"><img src="./mark.svg" width="30" alt="">SkillShelf</div>`;
const btn = (a: string, i = "", text = "", cl = "", title = "", k = "") =>
  `<button type="button" data-a="${a}" data-k="${e(k)}" class="${cl} ${text ? "" : "icon"}" title="${e(title || text)}" aria-label="${e(title || text)}">${i ? icon(i) : ""}${e(text)}</button>`;
const input = (k: string, v = "", ph = "", type = "text") =>
  `<input id="${k}" type="${type}" value="${e(v)}" placeholder="${e(ph)}" autocomplete="off">`;
const area = (id: string, v = "", ph = "", n = 3) =>
  `<textarea id="${id}" rows="${n}" placeholder="${e(ph)}">${e(v)}</textarea>`;
const select = (id: string, items: string[][], v: string) =>
  `<select id="${id}">${items.map(([k, n]) => `<option value="${e(k)}" ${v === k ? "selected" : ""}>${e(n)}</option>`).join("")}</select>`;
const field = (s: string, body: string) =>
  `<label class="field"><span>${e(s)}</span>${body}</label>`;
const check = (k: string, n: string, on = false) =>
  `<label class="check"><input id="${k}" type="checkbox" ${on ? "checked" : ""}>${e(n)}</label>`;
const empty = (title: string, body = "", action = "") =>
  `<div class="empty">${icon("FileSearch", 30)}<strong>${e(title)}</strong><small>${e(body)}</small>${action}</div>`;
const unique = (a: string[]) => [...new Set(a)];
const date = (t: number) =>
  new Date(t * 1000).toLocaleString("zh-CN", { hour12: false });
function ask(message: string): Promise<boolean> {
  const box = document.createElement("dialog");
  box.id = "confirmDialog";
  box.innerHTML =
    '<header><h2>确认操作</h2></header><div class="form"><p style="white-space:pre-wrap">' +
    e(message) +
    '</p></div><form method="dialog"><footer><button type="submit" value="no" autofocus class="border">取消</button><button type="submit" value="yes" class="primary">确认</button></footer></form>';
  document.body.append(box);
  return new Promise((resolve) => {
    box.onclose = () => {
      box.remove();
      resolve(box.returnValue === "yes");
    };
    box.showModal();
  });
}
const notice = $("#toast");
function modal(title: string, body: string, buttons = "", wide = false) {
  if (dialog.contains(notice)) {
    notice.className = "";
    document.body.append(notice);
  }
  dialog.className = wide ? "wide" : "";
  dialog.innerHTML = `<header><h2>${e(title)}</h2>${btn("close", "X", "", "", "关闭")}</header><div class="scroll form">${body}</div>${buttons ? `<footer>${buttons}</footer>` : ""}`;
  if (!dialog.open) dialog.showModal();
}
const saveBtns = (op: string, label = "保存") =>
  btn("close", "", "取消", "border") + btn(op, "", label, "primary");
let timer = 0;
function toast(msg: any, bad = false) {
  clearTimeout(timer);
  const node = notice;
  node.textContent = String(msg);
  node.className = bad ? "error" : "ok";
  if (dialog.open) dialog.append(node);
  else document.body.append(node);
  timer = window.setTimeout(
    () => {
      node.className = "";
      document.body.append(node);
    },
    bad ? 5600 : 2300,
  );
}
function error(ex: unknown) {
  console.error(ex);
  toast(ex, true);
}
let cfg: Data = {},
  user: Data = {},
  sys: Data = {},
  sources: Data[] = [],
  items: Item[] = [],
  pool: Item[] = [],
  rows: Row[] = [],
  shown: Row[] = [],
  list: Row[] = [],
  current: Item | undefined;
let pane = "all",
  q = "",
  chosen = "",
  host = "",
  tab = "commands",
  filterTag = "",
  group = "",
  sort = "name",
  expanded = "",
  selected = 0,
  collapsed = false,
  agentFilter = "",
  hotkey = "",
  report: Data = {},
  docs: Data[] = [];
let fullMatches = new Set<string>(),
  searchTimer = 0,
  request = 0,
  scanning = false,
  busy = false,
  refreshLater = 0;
const names = () => unique(sources.map((s) => s.agent));
const display = (a: string) =>
  a.includes("\\") ? a.split("\\").at(-1) || a : a;
const targets = () =>
  unique([
    "全局",
    ...(cfg.enabled || []).filter((x: string) => !x.includes("\\")),
    "Codex",
    "Claude Code",
    "Cursor",
    "Gemini",
  ]);
const selectedItem = () => current as Item;
const meta = (it: Item) => sys[it.id] || {};
const versions = (it: Item): Data[] => meta(it).versions || [];
const origin = (it: Item) => meta(it).origin || it.origin || {};
const active = (it: Item) => versions(it).find((v) => v.id === meta(it).active);
const canManage = (it: Item) =>
  it.direct && ["shared", "local", "custom"].includes(it.kind);
const userSave = async (changes: Data) => {
  user = await rpc("user", changes);
  index();
};
const config = async (changes: Data) => {
  cfg = await rpc("config", changes);
  theme();
};
function theme() {
  document.documentElement.dataset.theme =
    cfg.theme === "dark" ||
    ((!cfg.theme || cfg.theme === "system") &&
      matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark"
      : "light";
  document.documentElement.style.setProperty(
    "--side",
    (collapsed ? 62 : cfg.widths?.side || 196) + "px",
  );
  document.documentElement.style.setProperty(
    "--middle",
    (cfg.widths?.middle || 308) + "px",
  );
}
function index() {
  pool = [
    ...items,
    ...Object.keys(user)
      .filter((k) => k.startsWith("template:"))
      .map((k) => template(k, user[k])),
  ];
  rows = pool.flatMap((it) => it.commands.map((c) => row(it, c, user, host)));
}
async function fetchState() {
  const data = await rpc("state");
  ({ cfg, user, sources, items, shortcut: hotkey, system: sys } = data);
  host = cfg.host || "";
  theme();
  index();
}
async function refresh() {
  await fetchState();
  if (!cfg.enabled) {
    onboard();
    return;
  }
  if (!$("#search")) shell();
  else {
    nav();
    results();
  }
  if (
    !quick &&
    cfg.aiMode === "auto" &&
    cfg.consent &&
    cfg.consent === cfg.profile &&
    !queue.running
  ) {
    const tasks = items
      .filter((it) => !user["ai" + it.id] || user["hash" + it.id] !== it.hash)
      .filter((it) => !attempted.has(it.id + it.hash));
    if (tasks.length) void batch(tasks, true);
  }
}
function scheduled() {
  clearTimeout(refreshLater);
  refreshLater = window.setTimeout(() => refresh().catch(error), 90);
}
async function scan(force = true) {
  if (scanning) return;
  scanning = true;
  nav();
  try {
    report = await rpc("scan", { force });
    await refresh();
    toast(
      `已索引 ${report.total} 项 · 更新 ${report.changed} · 跳过 ${report.skipped} · 失败 ${report.errors.length}`,
      !!report.errors.length,
    );
  } finally {
    scanning = false;
    nav();
  }
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);
let enabled: string[] = [],
  custom: string[] = [];
function sourceList() {
  return `<div class="sources">${names()
    .map((a, i) => {
      const src = sources.filter((s) => s.agent === a);
      return `<label class="source" title="${e(src.map((x) => x.path).join("\n"))}"><span class="agentIcon a${i % 6}">${icon(a === "全局" ? "Globe2" : a.includes("\\") ? "Folder" : "Box", 17)}</span><div class="grow"><b>${e(display(a))}</b><small>${e(a === "全局" ? "多个 Agent 共用，单独控制" : src.map((s) => s.path.split("\\").slice(-2).join(" / ")).join(" · "))}</small></div><input type="checkbox" role="switch" class="toggle" data-source="${e(a)}" ${enabled.includes(a) ? "checked" : ""}></label>`;
    })
    .join("")}</div>`;
}
function onboardingList() {
  return `<div class="row spread"><strong>扫描来源 <span id="num">${enabled.length} / ${names().length}</span></strong>${btn("allSources", "", enabled.length === names().length ? "取消全选" : "全部选择", "link")}</div>${sourceList()}${btn("folder", "FolderPlus", "添加自定义目录", "link")}`;
}
function onboard() {
  enabled = [...names()];
  custom = [];
  app.innerHTML = `<main class="onboard"><section class="cover">${logo}<div><h1>记得用途，<br>就能找到命令。</h1><p>用中文、拼音或命令片段，查找散落在不同 Agent 里的技能。</p></div>
 <div class="art" aria-hidden="true"><svg viewBox="0 0 360 275"><defs><linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="#d4e2ff"/></linearGradient></defs>
 ${[88, 45, 0].map((dy, i) => `<g transform="translate(0 ${dy})"><path d="M41 95 175 28 319 95 319 105Q319 109 312 113L190 176Q180 181 170 176L48 113Q41 109 41 105Z" fill="#618cff" stroke="#abc9ff"/><path d="M45 89 171 25Q180 20 189 25L315 89Q324 94 315 99L189 163Q180 168 171 163L45 99Q36 94 45 89" fill="${["#90afff", "#b9ccff", "url(#paper)"][i]}" stroke="white"/></g>`).join("")}
 <g stroke="#305fd4" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M157 73 123 89 157 105M209 80 244 97 209 114M186 69 178 117"/></g></svg></div>
 <small>${icon("Database", 14)} 数据保存在本机</small></section><section class="start"><h2>选择要读取的技能来源</h2><p>只探测了目录位置。关闭的来源不会读取具体技能。</p><div id="setupSources">${onboardingList()}</div><div class="startFoot"><small>可在设置中随时更改，AI 解析默认关闭。</small>${btn("begin", "ArrowRight", "开始扫描", "primary")}</div></section></main>`;
}
function scope() {
  enabled = [...(cfg.enabled || [])];
  custom = [...(cfg.custom || [])];
  modal(
    "扫描来源",
    `<p>取消勾选后，停止读取及监听该来源，保留收藏、备注和缓存。全局技能独立控制。</p><div id="setupSources">${onboardingList()}</div>`,
    saveBtns("begin", "保存并重新扫描"),
  );
}
const hostSelect = () =>
  select(
    "host",
    [
      ["", "按来源"],
      ...targets()
        .filter((a) => a !== "全局")
        .map((a) => [a, a]),
    ],
    host,
  );
function shell() {
  const bar = `<div class="searchBox">${icon("Search", quick ? 22 : 17)}<input id="search" placeholder="搜索技能、命令或用途…" value="${e(q)}" spellcheck="false" autocomplete="off">${btn("clear", "X", "", "", "清空搜索")}${quick ? "" : "<kbd>Ctrl K</kbd>"}</div>`;
  if (quick) {
    app.innerHTML = `<main class="quick"><header data-tauri-drag-region>${bar}${hostSelect()}${btn("hide", "X", "", "", "关闭")}</header><section id="matches"></section><footer><span>↑ ↓ 选择</span><span>Tab 详情</span><span>Shift + Enter 复制示例</span><b>↵ 复制命令</b></footer></main>`;
  } else {
    app.innerHTML = `<header class="top"><div>${logo}${btn("collapse", "PanelLeft", "", "", "折叠导航")}</div>${bar}<div>${btn("quick", "Keyboard", hotkey || "快捷搜索", "ghost", "打开快捷搜索")}${btn("install", "Plus", "安装技能", "primary")}</div></header>
 <main class="work"><aside></aside><div class="grip" data-width="side"></div><section class="library"><div id="filters"></div><div id="list"></div></section><div class="grip" data-width="middle"></div><article></article></main>`;
    nav();
  }
  results();
  $("#search").focus();
}
const pages: Record<string, string> = {
  all: "全部技能",
  fav: "我的收藏",
  recent: "最近使用",
  templates: "我的命令",
  agent: "来源",
};
function nav() {
  if (quick || !$("aside")) return;
  const navBtn = (id: string, i: string, t: string, n: any = "", k = "") =>
    `<button title="${e(t)}" data-a="${id}" data-k="${e(k)}" class="nav ${pane === id && (id !== "agent" || k === agentFilter) ? "active" : ""}">${icon(i, 17)}<span>${e(t)}</span><small>${n}</small></button>`;
  $("aside").innerHTML =
    `<div>${navBtn("all", "LibraryBig", "全部技能", unique(items.map((x) => x.name)).length)}${navBtn("fav", "Star", "我的收藏")}${navBtn("recent", "Clock3", "最近使用")}${navBtn("templates", "SquareTerminal", "我的命令")}</div>
 <div class="agentNav"><div class="heading">技能来源${btn("scope", "SlidersHorizontal", "", "", "管理扫描来源")}</div>${(cfg.enabled || []).map((a: string) => navBtn("agent", a === "全局" ? "Globe2" : a.includes("\\") ? "Folder" : "Box", display(a), items.filter((x) => x.agent === a).length, a)).join("")}</div>
 <div class="bottom">${navBtn("updates", "CloudDownload", "更新管理")}${navBtn("ai", "Sparkles", queue.running ? "AI 解析中" : "AI 中心")}${navBtn("settings", "Settings2", "设置")}${navBtn("scan", "RefreshCw", scanning ? "扫描中…" : "重新扫描")}</div>`;
  $("aside").classList.toggle("compact", collapsed);
}
const isFav = (k: string) => !!user["fav" + k];
const count = (k: string) => user["use" + k]?.n || 0;
const last = (k: string) => user["use" + k]?.t || 0;
function shortlist() {
  const term = q.trim().toLowerCase();
  const hits: Row[] = [];
  for (const r of rows) {
    const it = r.item;
    if (pane === "agent" && it.agent !== agentFilter) continue;
    if (
      pane === "fav" &&
      ![r.key, it.id].some(
        (k) => isFav(k) && (!group || user["fav" + k] === group),
      )
    )
      continue;
    if (pane === "recent" && !last(r.key)) continue;
    if (pane === "templates" && it.kind !== "template") continue;
    if (pane === "all" && !term && !quick && it.kind === "template") continue;
    if (filterTag && !r.tags.split(/[,，\s]+/).includes(filterTag)) continue;
    let n = score(r, term);
    if (!n && fullMatches.has(it.id)) n = 1;
    if (!n) continue;
    r.score =
      n +
      (isFav(r.key) ? 2 : 0) +
      Math.min(1, count(r.key) / 10) +
      (host && it.agent === host ? 5 : 0);
    hits.push(r);
  }
  if (pane === "recent") hits.sort((a, b) => last(b.key) - last(a.key));
  else if (term || quick || sort === "used")
    hits.sort((a, b) =>
      sort === "used" && !term
        ? count(b.key) - count(a.key)
        : b.score - a.score,
    );
  else if (sort === "commands")
    hits.sort((a, b) => b.item.commands.length - a.item.commands.length);
  shown = hits;
}
let start = 0;
function results() {
  if (!$("#search")) return;
  $(".searchBox").classList.toggle("typing", !!q);
  shortlist();
  if (quick) {
    quickResults();
    return;
  }
  const m = new Map<string, Row>();
  for (const r of shown) if (!m.has(r.item.name)) m.set(r.item.name, r);
  list = [...m.values()];
  const prev = current?.id;
  const same = shown.find((r) => r.item.id === chosen);
  current = same?.item || list[0]?.item;
  if (current?.id !== prev) {
    expanded = "";
    tab = "commands";
    docs = [];
  }
  const isFavPage = pane === "fav";
  const options = unique(
    isFavPage
      ? Object.keys(user)
          .filter((k) => k.startsWith("fav"))
          .map((k) => String(user[k]))
      : rows.flatMap((r) => r.tags.split(/[,，\s]+/)),
  )
    .filter(Boolean)
    .sort();
  const topAction =
    pane === "templates"
      ? btn("newTemplate", "Plus", "", "", "新建模板")
      : pane === "recent"
        ? btn("clearHistory", "Trash2", "", "", "清空最近使用")
        : btn("tags", "Tag", "", "", "批量设置标签");
  $("#filters").innerHTML =
    `<div class="row spread"><h2>${e(pane === "agent" ? display(agentFilter) : pages[pane])}<small>${list.length}</small></h2><div class="row">${q ? btn("intent", "Sparkles", "", "", "智能搜索") : ""}${topAction}</div></div><div class="row">${select("filter", [["", isFavPage ? "全部分组" : "全部标签"], ...options.map((x) => [x, x])], isFavPage ? group : filterTag)}${select(
      "sort",
      [
        ["name", "按名称"],
        ["commands", "按命令数"],
        ["used", "按使用次数"],
      ],
      sort,
    )}</div>`;
  const el = $("#list");
  const scroll = el.scrollTop;
  start = -1;
  if (!list.length) {
    el.innerHTML = empty(
      "没有匹配的技能",
      "",
      pane === "templates"
        ? btn("newTemplate", "Plus", "新建模板", "link")
        : btn("clear", "", "清除筛选", "link"),
    );
  } else {
    el.innerHTML = `<div class="spacer" style="height:${list.length * 72}px"></div>`;
    el.scrollTop = scroll;
    el.onscroll = paintList;
    paintList();
  }
  details();
}
function paintList() {
  const el = $("#list");
  if (!el || !list.length) return;
  const pos = Math.max(0, Math.floor(el.scrollTop / 72) - 3);
  if (pos === start) return;
  start = pos;
  const range = list.slice(pos, pos + Math.ceil(el.clientHeight / 72) + 8);
  el.firstElementChild!.innerHTML = range
    .map((r, i) => {
      const it = r.item;
      return `<button class="item ${current?.name === it.name ? "sel" : ""}" data-a="choose" data-k="${pos + i}" style="top:${(pos + i) * 72}px">${badge(it.name)}<div class="grow"><b>${e(it.name)}</b><small>${e(q ? r.call : wordsFor(it))}</small></div>${isFav(it.id) ? icon("Star", 14) : ""}<span class="cnt">${it.commands.length}</span></button>`;
    })
    .join("");
}
function wordsFor(it: Item) {
  const r = row(it, it.entry, user, host);
  return r.title === it.name ? it.desc || display(it.agent) : r.title;
}
function favButton(k: string) {
  return btn(
    "star",
    "Star",
    "",
    isFav(k) ? "gold" : "",
    isFav(k) ? "取消收藏" : "收藏",
    k,
  );
}
function quickResults() {
  const seen = new Set<string>();
  shown = shown.filter((r) => {
    const k = r.item.name + "|" + r.call + "|" + r.desc;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const root = $("#matches");
  if (!shown.length) {
    root.innerHTML = empty(
      "没有匹配的命令",
      "尝试别的关键词，或查看扫描来源。",
      btn("open", "LibraryBig", "打开技能库", "link"),
    );
    return;
  }
  selected = Math.min(Math.max(0, selected), shown.length - 1);
  const pos = Math.max(0, selected - 4);
  root.innerHTML = shown
    .slice(pos, pos + 16)
    .map(
      (r, i) =>
        `<div data-a="qcopy" data-k="${pos + i}" class="qrow ${pos + i === selected ? "sel" : ""}">${badge(r.item.name)}<div class="grow"><b>${e(r.title)} <code>${e(r.call)}</code></b><small>${e(r.desc)}</small>${expanded === r.key ? `<p>${e(r.scene || r.c.desc)}<br>${e(r.example)}</p>` : ""}</div><small>${e(display(r.item.agent))}</small>${favButton(r.key)}</div>`,
    )
    .join("");
  $(".qrow.sel")?.scrollIntoView({ block: "nearest" });
}
function openRow(r: Row) {
  chosen = r.item.id;
  current = r.item;
  expanded = r.key;
  tab = "commands";
  details();
  start = -1;
  paintList();
}
function displayCmd(r: Row) {
  const exp = expanded === r.key,
    c = r.c;
  const hints = c.hint.match(/<[^>]+>|\[[^\]]+\]/g) || (c.hint ? [c.hint] : []);
  const ops =
    btn("note", "NotebookPen", "", "", "备注", r.key) +
    favButton(r.key) +
    btn("copy", "Copy", "复制", "border", "复制命令", r.key);
  return `<section class="cmd ${exp ? "exp" : ""}"><div class="row spread"><button class="cmdhead" data-a="expand" data-k="${e(r.key)}">${icon(exp ? "ChevronDown" : "ChevronRight", 15)}<code>${e(r.call)}</code></button><div class="row controls">${ops}</div></div>
 <div class="cmdtext" data-a="expand" data-k="${e(r.key)}">${r.title !== c.sub && r.title !== r.item.name ? `<b>${e(r.title)}</b>` : ""}${e(r.desc)}</div>
 ${
   exp
     ? `<div class="extra"><div class="row spread"><small>${e(r.source)} · ${c.verified ? "宿主写法" : "写法待核实"}${c.line ? " · SKILL.md L" + c.line : ""}</small><div class="row">${btn("edit", "PenLine", "编辑解释", "link", "", r.key)}${btn("original", "FileText", "原文", "link", "", r.c.ref)}</div></div>
 ${r.scene ? field("使用场景", e(r.scene)) : ""}${user["note" + r.key] ? field("备注", e(user["note" + r.key])) : ""}
 ${hints.map((t, i) => field(t, input("arg" + i, "", t.startsWith("<") ? "必填" : "选填"))).join("")}
 ${field("补充要求", area("extra", "", "可选，输入目标或补充说明", 2))}<pre id="preview">${e(r.call)}</pre>
 <div class="row">${btn("filled", "Clipboard", "复制完整命令", "primary", "", r.key)}${r.example ? btn("example", "Copy", "复制示例", "border", "", r.key) : ""}${isFav(r.key) ? btn("favgroup", "Folder", "分组", "link", "", r.key) : ""}</div>
 ${r.example ? `<p>示例提问 · ${e(r.example)}</p>` : ""}</div>`
     : ""
 }</section>`;
}
function details() {
  if (quick) return;
  const it = current,
    article = $("article");
  if (!it) {
    article.innerHTML = empty(
      scanning ? "正在建立本地索引…" : "从技能库开始查找",
      "可以更改扫描范围，或根据用途搜索。",
      btn("scope", "SlidersHorizontal", "扫描来源", "border") +
        btn("intent", "Sparkles", "智能搜索", "link"),
    );
    return;
  }
  const copies = pool.filter((i) => i.name === it.name);
  const t = it.kind === "template";
  const status =
    it.status ||
    (t
      ? "个人模板"
      : it.kind === "builtin"
        ? "内置 · 只读"
        : it.kind === "plugin"
          ? "插件缓存 · 启用状态未知"
          : active(it)?.label || it.version || "本机发现");
  const tabs = [
    ["commands", "命令"],
    ["notes", "备注"],
    ...(t
      ? []
      : [
          ["docs", "原文"],
          ["versions", "版本历史"],
        ]),
  ];
  const subset = shown.filter((r) => r.item.id === it.id);
  const cmds = subset.length
    ? subset
    : it.commands.map((c) => row(it, c, user, host));
  const tag = user["tags" + it.id] || "";
  article.innerHTML =
    `<div class="detailTop"><div class="row spread"><div class="row title">${badge(it.name)}<h1>${e(it.name)}</h1>${favButton(it.id)}</div>${t ? btn("newTemplate", "PenLine", "编辑", "border", "", it.id) : btn("analyze", "Sparkles", "AI 解析", "border")}</div>
 <p class="desc" title="${e(it.desc)}">${e(wordsFor(it))}</p>
 <div class="row agents">${copies.map((i) => btn("source", i.agent === "全局" ? "Globe2" : "Box", display(i.agent), i.id === it.id ? "chip on" : "chip", i.path, i.id)).join("")}<small title="${e(it.path)}">${e(status)}</small>${tag ? `<small>${e(tag)}</small>` : ""}${btn("tag", "Tag", "", "", "设置标签", it.id)}</div>
 ${user["hash" + it.id] && user["hash" + it.id] !== it.hash ? "<p>原文已变化，建议比对原文并重新解析。手动编辑将保留。</p>" : ""}${!hotkey ? btn("settings", "CircleAlert", "快捷键注册失败，点击更改", "warn") : ""}
 </div><div class="tabs">${tabs.map(([k, n]) => btn("tab", "", n + (k === "commands" ? "  " + cmds.length : ""), tab === k ? "on" : "", n, k)).join("")}</div>
 <div id="detail">` +
    (tab === "commands"
      ? `<div class="row spread subline">${t ? btn("removeTemplate", "Trash2", "删除模板", "warn") : `<span>调用环境</span>${hostSelect()}`}</div>
 ${cmds.map(displayCmd).join("")}
 ${it.technical?.length ? `<details><summary>技术细节 · 内部命令</summary><pre>${e(it.technical.join("\n"))}</pre></details>` : ""}`
      : tab === "notes"
        ? `<h3>技能备注</h3>${area("memo", user["note" + it.id], "添加能帮助你回忆用法的关键词…", 5)}<div class="row">${btn("saveNote", "Check", "保存备注", "primary", "", it.id)}${isFav(it.id) ? btn("favgroup", "Folder", "收藏分组", "border", "", it.id) : ""}</div>${it.commands
            .map((c) => {
              const r = row(it, c, user, host);
              return user["note" + r.key]
                ? `<h3>${e(r.call)}</h3><p>${e(user["note" + r.key])}</p>${btn("note", "PenLine", "编辑备注", "link", "", r.key)}`
                : "";
            })
            .join("")}`
        : tab === "versions"
          ? historyHTML(it)
          : "<p>正在读取原文…</p>") +
    "</div>";
  if (tab === "docs") void showDocs(it).catch(error);
}
let docRef = "";
async function showDocs(it: Item) {
  docs = await rpc("docs", { id: it.id });
  if (tab !== "docs" || current?.id !== it.id) return;
  $("#detail").innerHTML = `<div class="row">${select(
    "doc",
    docs.map((d) => [d.file, d.file]),
    docRef,
  )}</div><pre id="raw"></pre>`;
  $("#raw").textContent = (docs.find((d) => d.file === docRef) || docs[0]).text;
  docRef = "";
}
function historyHTML(it: Item) {
  if (!canManage(it)) {
    const plug = it.kind === "plugin";
    const prefix = it.path.split("\\skills\\").slice(0, -1).join("\\skills\\");
    const related = items
      .filter((i) => i.kind === "plugin" && i.path.startsWith(prefix + "\\"))
      .map((i) => i.name);
    return `<h3>${plug ? "由宿主管理的插件" : "只读来源"}</h3><p>${plug ? "插件内的技能共用版本。请通过对应 Agent 管理整个插件。" : "该来源不支持独立目录切换。"}</p><pre>${e(it.path)}</pre>${plug ? field("同一来源", e(related.join(" · "))) : ""}`;
  }
  return `<div class="row spread"><h3>当前安装</h3>${btn("snapshot", "Plus", "创建个人副本", "border")}</div><pre>${e(it.path)}\n${e(origin(it).repo || "上游来源未知")}</pre>
 <div class="row">${btn("explore", "FolderOpen", "打开目录", "link")}${btn("uninstall", "Trash2", "卸载此副本", "warn")}</div>
 <h3>个人版与上游版本</h3>${
   versions(it)
     .map(
       (
         v,
       ) => `<section class="version"><b>${e(v.label)}</b> ${v.id === meta(it).active ? '<span class="pill">使用中</span>' : ""}<small>${v.personal ? "个人副本" : "上游"} · ${date(v.time)} ${e(v.note)}</small><div class="row">
 ${btn("diff", "GitBranch", "查看差异", "link", "", v.id)}
 ${btn("rename", "PenLine", "", "", "编辑版本信息", v.id)}${v.personal ? btn("explore", "FolderOpen", "", "", "打开副本", v.id) : ""}
 ${v.id !== meta(it).active ? btn("delete", "Trash2", "", "", "删除版本", v.id) + btn("switch", "RotateCcw", "切换使用", "border", "", v.id) : ""}</div></section>`,
     )
     .join("") || "<p>尚无历史版本。切换或更新时会保留完整目录。</p>"
 }`;
}
const impact = (it: Item) =>
  it.agent === "全局"
    ? "这是全局共享目录，所有读取此目录的 Agent 都会受到影响。"
    : `仅操作 ${display(it.agent)} 下的独立副本。`;
let stage: Data = {},
  backupInfo: Data = {},
  updates: Data[] = [];
function install() {
  modal(
    "从 GitHub 安装技能",
    field(
      "公开仓库或子目录",
      input("repo", "", "mattpocock/skills 或 GitHub 链接"),
    ) + "<p>下载后可以选择技能和安装位置，确认前不会写入 Agent 目录。</p>",
    saveBtns("fetchRepo", "读取仓库"),
  );
}
async function getRepo() {
  if (!val("repo")) throw "请填写公开仓库地址";
  toast("正在读取 GitHub…");
  stage = await rpc("github", { repo: val("repo") });
  const agents = unique(
    sources
      .filter(
        (s) =>
          cfg.enabled.includes(s.agent) &&
          !["plugin", "builtin"].includes(s.kind),
      )
      .map((s) => s.agent),
  );
  modal(
    "选择技能与安装目标",
    `<p>${e(stage.origin.repo)} · ${e(stage.origin.branch)} · ${e(stage.origin.commit.slice(0, 8))}</p><div class="pick">${stage.entries.map((it: Data, i: number) => `<div>${check("entry" + i, it.name, stage.entries.length === 1)}<small>${e(it.desc.slice(0, 120))}</small></div>`).join("")}</div><h3>安装位置</h3>${agents.map((a, i) => `<label class="check"><input class="target" type="checkbox" value="${e(a)}" ${!i ? "checked" : ""}>${e(a)} <small>${e(sources.find((s) => s.agent === a)?.path)}</small></label>`).join("")}<p>全局目录可能影响多个 Agent。已存在的同名目录将跳过。</p>`,
    saveBtns("installNow", "核对并安装"),
    true,
  );
}
async function installNow() {
  const jobs: Data[] = [];
  for (const el of all(".target:checked") as HTMLInputElement[]) {
    stage.entries.forEach((it: Data, i: number) => {
      if (checked("entry" + i))
        jobs.push({
          index: i,
          agent: el.value,
          token: stage.token,
          name: it.name,
        });
    });
  }
  if (!jobs.length) throw "请至少选一个技能和一个目标";
  const paths = jobs.map(
    (j) => sources.find((s) => s.agent === j.agent)?.path + "\\" + j.name,
  );
  if (
    !(await ask("确认写入以下位置？已有同名目录将跳过。\n" + paths.join("\n")))
  )
    return;
  const out = [];
  for (const j of jobs) {
    try {
      out.push(`${j.name} · ${j.agent} · ${await rpc("install", j)}`);
    } catch (x) {
      out.push(`${j.name} · ${j.agent} · ${x}`);
    }
  }
  modal(
    "安装结果",
    `<pre>${e(out.join("\n"))}</pre><p>可在「更新管理」中查看恢复入口，必要时重新加载 Agent。</p>`,
    btn("close", "", "完成", "primary"),
  );
  await refresh();
}
function updatePanel() {
  const gone = Object.entries(sys).filter(
    ([_, v]) => v.removed && cfg.enabled.includes(v.agent),
  );
  const allowed = items.filter((i) => canManage(i) && origin(i).repo);
  modal(
    "更新管理",
    `<div class="row spread"><h3>可追踪来源 · ${allowed.length}</h3>${btn("checkUpdates", "RefreshCw", "检查更新", "border")}</div>
 <p>仅检查有公开 GitHub 来源的独立技能。更新前保存修改，个人版始终保持启用。</p><div id="patches">${allowed.map((i) => `<div class="rowline"><b>${e(i.name)}</b><small>${e(origin(i).repo)} · ${e(display(i.agent))}</small></div>`).join("") || empty("尚无可追踪来源")}</div>
 ${gone.length ? `<h3>已卸载 · 可恢复</h3>${gone.map(([k, v]) => `<div class="row spread"><small>${e(v.path)}</small>${btn("recover", "RotateCcw", "恢复", "border", "", k)}</div>`).join("")}` : ""}`,
  );
}
async function checkUpdates() {
  const found = new Map<string, Data>();
  updates = [];
  for (const it of items.filter((i) => canManage(i) && origin(i).repo)) {
    const o = origin(it),
      key = o.repo + "#" + (o.branch || "");
    try {
      if (!found.has(key))
        found.set(
          key,
          await rpc("updates", { repo: o.repo, branch: o.branch }),
        );
      const v = found.get(key)!;
      updates.push({
        it,
        v,
        update: v.commit !== (meta(it).latest || o.commit),
      });
    } catch (x) {
      updates.push({ it, error: String(x) });
    }
  }
  if ($("#patches"))
    $("#patches").innerHTML =
      updates
        .map(
          ({ it, error, v, update }, i) =>
            `<div class="rowline"><div>${update ? check("up" + i, it.name) : e(it.name)}<small>${e(it.agent)} · ${e(error || (update ? "可获取 " + v.commit.slice(0, 8) : "已是最新"))}</small></div>${update ? btn("patch", "", "更新", "border", "", String(i)) : ""}</div>`,
        )
        .join("") + btn("bulk", "", "更新所选", "primary");
}
async function patch(indices: number[]) {
  if (!indices.length) throw "请先选择更新项";
  if (
    !(await ask(
      "确认备份并更新？\n" +
        indices
          .map((i) => updates[i].it.name + " · " + impact(updates[i].it))
          .join("\n"),
    ))
  )
    return;
  const notes = [];
  for (const i of indices) {
    const { it, v } = updates[i],
      o = origin(it);
    try {
      const pack = await rpc("github", {
        repo: o.repo,
        branch: v.branch,
        expected: v.commit,
      });
      const index = pack.entries.findIndex(
        (f: Data) =>
          f.path === String(o.path || "").replace(/\/?SKILL\.md$/, ""),
      );
      if (
        index < 0 ||
        !it.path
          .toLowerCase()
          .endsWith("\\" + pack.entries[index].name.toLowerCase())
      )
        throw "来源目录已变化，跳过更新";
      notes.push(
        it.name +
          " · " +
          (await rpc("install", {
            token: pack.token,
            agent: it.agent,
            replace: true,
            index,
          })),
      );
    } catch (x) {
      notes.push(it.name + " · " + x);
    }
  }
  modal("更新结果", "<pre>" + e(notes.join("\n")) + "</pre>");
  await refresh();
}
const profiles = () => cfg.profiles || [];
let profile: Data = {};
const queue: {
  running: boolean;
  paused: boolean;
  cancelled: boolean;
  failed: Item[];
  done: number;
  total: number;
} = {
  running: false,
  paused: false,
  cancelled: false,
  failed: [],
  done: 0,
  total: 0,
};
const attempted = new Set<string>();
function queuePanel() {
  const el = $("#queue");
  if (!el) return;
  el.innerHTML = `<div class="row spread"><small>已处理 ${queue.done} / ${queue.total} · 失败 ${queue.failed.length}</small>${queue.running ? btn("pause", "", queue.paused ? "继续" : "暂停", "border") + btn("cancelAI", "", "取消", "link") : btn("batch", "Sparkles", "批量解析", "border") + (queue.failed.length ? btn("retry", "", "重试失败项", "link") : "")}</div>`;
}
function aiPanel(k = cfg.profile) {
  profile = profiles().find((v: Data) => v.id === k) || {};
  modal(
    "AI 中心",
    `<div class="row">${select("profiles", [["", "新建配置"], ...profiles().map((v: Data) => [v.id, v.name])], profile.id)}${btn("newProfile", "Plus", "新增", "border")}</div>
 ${field("配置名", input("profileName", profile.name, "我的模型"))}${field("OpenAI 兼容 Base URL", input("base", profile.url, "https://…/v1"))}
 ${field("模型名称", input("model", profile.model, "模型 ID"))}${field("API Key · Windows 凭据管理器", input("key", "", profile.id ? "留空保留原密钥" : "输入密钥", "password"))}
 ${field(
   "解析方式",
   select(
     "mode",
     [
       ["demand", "按需解析"],
       ["manual", "手动批量"],
       ["auto", "自动解析已启用来源"],
     ],
     cfg.aiMode || "demand",
   ),
 )}
 <p>解析只发送技能名和提取的命令说明、参数等信息，智能搜索只发送本次查询。手动解释会优先保留。</p>
 <div id="queue"></div>`,
    (profile.id
      ? btn("removeProfile", "Trash2", "", "warn", "删除配置") +
        btn("test", "", "测试已保存配置", "border")
      : "") + btn("saveProfile", "", "保存并设为默认", "primary"),
  );
  queuePanel();
}
async function consent(pr: Data, action: string) {
  return await ask(
    `${action}\n接收方：${pr.url}\n模型：${pr.model}\n是否允许发送？`,
  );
}
async function saveProfile() {
  const name = val("profileName"),
    model = val("model"),
    url = val("base"),
    key = val("key"),
    mode = val("mode");
  if (!name || !model || !url || (!profile.id && !key))
    throw "请完整填写模型配置";
  if (url !== profile.url && profile.id && !key)
    throw "更改地址时需重新填写 API Key";
  const parsed = new URL(url);
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.protocol !== "https:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))
  )
    throw "请使用 HTTPS 或本机服务地址，不要在地址中填写密钥";
  const id = profile.id || crypto.randomUUID(),
    pr = { id, name, url, model };
  if (
    mode === "auto" &&
    !(await consent(
      pr,
      "自动发送已启用来源的技能名称和命令说明，可能产生费用。",
    ))
  )
    return;
  if (key) await rpc("credential", { id, key });
  await config({
    profile: id,
    profiles: [...profiles().filter((v: Data) => v.id !== id), pr],
    aiMode: mode,
    consent: mode === "auto" ? id : null,
  });
  dialog.close();
  toast("模型配置已保存");
  await refresh();
}
function defaultProfile() {
  const pr = profiles().find((p: Data) => p.id === cfg.profile);
  if (!pr) {
    aiPanel();
    throw "请先配置模型服务";
  }
  return pr;
}
async function batch(tasks: Item[], auto = false) {
  if (queue.running || !tasks.length) return;
  const pr = defaultProfile();
  if (
    !auto &&
    !(await consent(
      pr,
      `本次发送 ${tasks.length} 项技能的名称、命令说明及参数。${tasks.length === 1 ? "\n" + tasks[0].name : ""}`,
    ))
  )
    return;
  Object.assign(queue, {
    running: true,
    cancelled: false,
    paused: false,
    total: tasks.length,
    done: 0,
    failed: [],
  });
  nav();
  queuePanel();
  for (const it of tasks) {
    while (queue.paused && !queue.cancelled)
      await new Promise((resolve) => setTimeout(resolve, 250));
    if (queue.cancelled) break;
    if (!items.some((i) => i.id === it.id && i.hash === it.hash)) continue;
    attempted.add(it.id + it.hash);
    try {
      const parsed = await rpc("ai", {
        profile: pr.id,
        mode: "parse",
        id: it.id,
        hash: it.hash,
        confirmed: !auto,
      });
      if (!queue.cancelled)
        await userSave({ ["ai" + it.id]: parsed, ["hash" + it.id]: it.hash });
    } catch (x) {
      queue.failed.push(it);
      if (tasks.length === 1) toast(x, true);
    }
    queue.done++;
    queuePanel();
  }
  queue.running = false;
  queuePanel();
  nav();
  results();
  if (!queue.failed.length)
    toast(queue.cancelled ? "解析已取消" : "中文解析已保存");
}
const keys: Data = {
  up: "ArrowUp",
  down: "ArrowDown",
  copy: "Enter",
  example: "Shift+Enter",
  details: "Tab",
  favorite: "Ctrl+D",
  main: "Ctrl+Enter",
  close: "Escape",
};
function settings() {
  modal(
    "设置",
    `<div class="row spread"><h3>技能来源</h3>${btn("scope", "SlidersHorizontal", "管理扫描范围", "border")}</div>
 <p>已开启 ${cfg.enabled.length} 个来源 · 索引 ${items.length} 项技能</p>
 ${report.errors?.length ? `<details><summary>扫描异常 · ${report.errors.length}</summary><pre>${e(report.errors.join("\n"))}</pre></details>` : ""}
 <div class="dual">${field(
   "外观",
   select(
     "theme",
     [
       ["system", "跟随系统"],
       ["light", "浅色"],
       ["dark", "深色"],
     ],
     cfg.theme,
   ),
 )}
 ${field(
   "资源使用",
   select(
     "resource",
     [
       ["auto", "智能释放 · 5 分钟"],
       ["low", "极致省内存"],
       ["fast", "极速响应"],
     ],
     cfg.resource,
   ),
 )}</div>
 <div class="dual">${field("全局搜索快捷键", input("shortcut", cfg.shortcut || "Alt+Space"))}${field("保留普通历史版本数", input("keep", cfg.keep || 5, "", "number"))}</div>
 ${check("auto", "开机自启并最小化到托盘", cfg.autostart)}
 <details><summary>快捷窗口按键</summary><div class="dual">${Object.keys(keys)
   .map((k, i) =>
     field(
       [
         "上一项",
         "下一项",
         "复制命令",
         "复制示例",
         "展开详情",
         "收藏",
         "主窗口定位",
         "隐藏",
       ][i],
       input("key" + k, cfg.keys?.[k] || keys[k]),
     ),
   )
   .join("")}</div></details>
 <h3>备份与恢复</h3>${check("files", "包含原始技能与版本文件（可能包含个人数据）")}<p>默认仅导出个人数据、设置和来源信息，始终排除 API Key。</p>
 <div class="row">${btn("export", "Download", "导出 ZIP", "border")}${btn("preview", "Archive", "从备份恢复", "border")}</div>`,
    btn("exit", "", "退出软件", "warn") + saveBtns("prefs"),
  );
}
async function copy(r: Row, mode = "copy"): Promise<void> {
  if (!r) return;
  if (
    !host &&
    rows.some(
      (v) =>
        v.item.name === r.item.name &&
        v.c.sub === r.c.sub &&
        v.call !== r.call &&
        v.c.verified,
    )
  ) {
    const pick = $<HTMLSelectElement>("#host");
    if (pick) {
      pick.focus();
      toast("该命令有多种写法，请先选择调用环境");
      return;
    }
  }
  if (
    !r.c.verified &&
    r.item.kind !== "template" &&
    !(await ask("未能核实该 Agent 的调用写法。是否复制为参考文本？"))
  )
    return;
  if (
    host &&
    r.item.kind !== "template" &&
    r.item.agent !== host &&
    !(
      r.item.agent === "全局" &&
      (host === "Codex" ||
        (r.item.name === "impeccable" &&
          ["Claude Code", "Cursor", "Gemini"].includes(host)))
    )
  ) {
    const other = rows.find(
      (x) =>
        x.item.agent === host &&
        x.item.name === r.item.name &&
        x.c.sub === r.c.sub,
    );
    if (other && other.call !== r.call) {
      if (
        !(await ask(
          "当前命令来自 " +
            display(r.item.agent) +
            "，目标为 " +
            host +
            "。是否切换并复制 " +
            other.call +
            "？",
        ))
      )
        return;
      if (mode === "filled") {
        if ($("#preview")?.textContent)
          $("#preview").textContent = ($("#preview").textContent || "").replace(
            r.call,
            () => other.call,
          );
      }
      return copy(other, mode);
    }
    if (
      !other &&
      r.c.verified &&
      !(await ask("无法确认 " + host + " 支持此来源的写法。是否按原样复制？"))
    )
      return;
  }
  if (
    mode === "filled" &&
    all('#detail input[placeholder="必填"]').some(
      (i) => !(i as HTMLInputElement).value.trim(),
    )
  )
    throw "请先填写必填参数";
  const text =
    mode === "filled"
      ? $("#preview").textContent
      : mode === "example"
        ? [r.call, r.example].filter(Boolean).join(" ")
        : r.call;
  await rpc("copy", { text });
  await userSave({ ["use" + r.key]: { n: count(r.key) + 1, t: Date.now() } });
  if (quick) await rpc("hide");
  else toast("已复制到剪贴板");
}
async function star(k: string) {
  const on = !isFav(k);
  await userSave({ ["fav" + k]: on ? "默认分组" : null });
  toast(on ? "已收藏" : "已取消收藏");
  results();
}
function goto(page: string, a = "") {
  pane = page;
  agentFilter = a;
  group = "";
  filterTag = "";
  tab = "commands";
  q = "";
  fullMatches.clear();
  chosen = "";
  expanded = "";
  shell();
}
function search() {
  q = $<HTMLInputElement>("#search").value;
  selected = 0;
  fullMatches.clear();
  request++;
  const n = request;
  if (!quick) {
    $("#list").scrollTop = 0;
    $("#detail")?.scrollTo(0, 0);
  }
  results();
  clearTimeout(searchTimer);
  if (q.trim() && !shown.length)
    searchTimer = window.setTimeout(async () => {
      const ids = await rpc("search", { q });
      if (n === request) {
        fullMatches = new Set(ids);
        results();
      }
    }, 70);
}
function locate(k: string) {
  if (!k || quick) return;
  goto(k.startsWith("template:") ? "templates" : "all");
  const r = rows.find((r) => r.key === k);
  if (r) {
    openRow(r);
    $("#list").scrollTop = Math.max(
      0,
      list.findIndex((x) => x.item.name === r.item.name) * 72 - 56,
    );
  }
}
let editKey = "",
  editing: Item[] = [];
async function action(a: string, k: string) {
  const it = selectedItem(),
    r = rows.find((r) => r.key === k)!;
  if (pages[a]) {
    goto(a, k);
    return;
  }
  switch (a) {
    case "close":
      dialog.close();
      return;
    case "begin":
      if (!enabled.length) throw "请至少选择一个来源";
      dialog.close();
      await config({ enabled, custom });
      await fetchState();
      shell();
      await scan();
      return;
    case "allSources":
      enabled = enabled.length === names().length ? [] : [...names()];
      $("#setupSources").innerHTML = onboardingList();
      return;
    case "folder": {
      const path = await rpc("folder");
      if (path && !sources.find((s) => s.path === path)) {
        sources.push({ agent: path, path, kind: "custom" });
        enabled.push(path);
        custom.push(path);
        $("#setupSources").innerHTML = onboardingList();
      }
      return;
    }
    case "scope":
      scope();
      return;
    case "scan":
      await scan();
      return;
    case "collapse":
      collapsed = !collapsed;
      theme();
      nav();
      return;
    case "clear":
      $("#search") && ($<HTMLInputElement>("#search").value = "");
      filterTag = "";
      group = "";
      search();
      $("#search").focus();
      return;
    case "quick":
      await rpc("open", { quick: true });
      return;
    case "open":
      await rpc("open", { id: shown[selected]?.key });
      if (quick) await rpc("hide");
      return;
    case "hide":
    case "exit":
      await rpc(a);
      return;
    case "choose": {
      const entry = list[Number(k)];
      if (q) {
        openRow(entry);
      } else {
        chosen = entry.item.id;
        tab = "commands";
        expanded = "";
        results();
      }
      return;
    }
    case "source":
      current = pool.find((i) => i.id === k);
      chosen = k;
      tab = "commands";
      expanded = "";
      details();
      return;
    case "tab":
      tab = k;
      details();
      return;
    case "original":
      docRef = k;
      tab = "docs";
      details();
      return;
    case "expand": {
      const prev = $("#detail").scrollTop;
      expanded = expanded === k ? "" : k;
      details();
      $("#detail").scrollTop = prev;
      if (expanded)
        document.querySelector(".exp")?.scrollIntoView({ block: "nearest" });
      return;
    }
    case "qcopy":
      selected = +k;
      await copy(shown[selected]);
      return;
    case "copy":
    case "example":
    case "filled":
      await copy(r, a);
      return;
    case "star":
      await star(k);
      return;
    case "favgroup":
      modal(
        "收藏分组",
        field(
          "选择已有分组或输入新名称",
          input("groupName", user["fav" + k]).replace(
            "<input",
            '<input list="groups"',
          ) +
            `<datalist id="groups">${unique(
              Object.keys(user)
                .filter((k) => k.startsWith("fav"))
                .map((k) => user[k]),
            )
              .map((n) => `<option value="${e(n)}">`)
              .join("")}</datalist>`,
        ),
        btn("saveGroup", "", "保存", "primary", "", k),
      );
      return;
    case "saveGroup":
      await userSave({ ["fav" + k]: val("groupName") || "默认分组" });
      break;
    case "note":
      modal(
        "命令备注",
        `<pre>${e(r.call)}</pre>` +
          area("memo", user["note" + k], "输入备注或关键词", 5),
        btn("saveNote", "", "保存", "primary", "", k),
      );
      return;
    case "saveNote":
      await userSave({ ["note" + k]: val("memo") });
      break;
    case "clearHistory":
      if (await ask("清空全部使用次数和最近使用记录？"))
        await userSave(
          Object.fromEntries(
            Object.keys(user)
              .filter((k) => k.startsWith("use"))
              .map((k) => [k, null]),
          ),
        );
      break;
    case "tag":
    case "tags":
      editing = a === "tag" ? [it] : list.map((r) => r.item);
      modal(
        "设置标签",
        field(
          "以空格或逗号分隔",
          input(
            "tags",
            a === "tag" ? user["tags" + it.id] : "",
            "如 前端 设计",
          ),
        ) +
          (a === "tags"
            ? `<div class="pick">${editing.map((i, n) => check("pick" + n, i.name, false)).join("")}</div>`
            : ""),
        saveBtns("saveTags"),
      );
      return;
    case "saveTags":
      await userSave(
        Object.fromEntries(
          editing.flatMap((i, n) =>
            $("#pick" + n) && !checked("pick" + n)
              ? []
              : [["tags" + i.id, val("tags")]],
          ),
        ),
      );
      break;
    case "edit":
      modal(
        "编辑中文解释",
        field("名称", input("title", r.title)) +
          field("作用", area("desc", r.desc)) +
          field("使用场景", area("scene", r.scene, "", 2)) +
          field("示例提问", area("example", r.example, "", 2)) +
          field("关键词", input("tags", r.tags)),
        btn("saveEdit", "", "保存", "primary", "", k),
      );
      return;
    case "saveEdit":
      await userSave({
        ["edit" + k]: Object.fromEntries(
          ["title", "desc", "scene", "example", "tags"].map((x) => [x, val(x)]),
        ),
      });
      break;
    case "newTemplate": {
      editKey = k || "template:" + crypto.randomUUID();
      const v = user[editKey] || {};
      modal(
        "我的命令",
        field("模板名称", input("title", v.name)) +
          field("命令或提示词", area("call", v.call, "", 6)) +
          field("说明", area("desc", v.desc, "", 2)) +
          field("标签", input("tags", v.tags)),
        saveBtns("saveTemplate"),
      );
      return;
    }
    case "saveTemplate":
      if (!val("title") || !val("call")) throw "请填写模板名称和内容";
      await userSave({
        [editKey]: {
          name: val("title"),
          call: val("call"),
          desc: val("desc"),
          tags: val("tags"),
        },
        ["tags" + editKey]: val("tags"),
      });
      chosen = editKey;
      break;
    case "removeTemplate":
      if (await ask("删除这个命令模板？")) await userSave({ [it.id]: null });
      break;
    case "settings":
      settings();
      return;
    case "prefs": {
      const mapping = Object.fromEntries(
        Object.keys(keys).map((k) => [k, val("key" + k)]),
      );
      if (
        unique(Object.values(mapping).map((x) => x.toLowerCase())).length !==
          Object.keys(keys).length ||
        Object.values(mapping).includes("")
      )
        throw "快捷键不可为空或重复";
      await config({
        theme: val("theme"),
        resource: val("resource"),
        keep: Math.max(1, Math.round(+val("keep") || 5)),
        autostart: checked("auto"),
        keys: mapping,
        shortcut: val("shortcut"),
      });
      dialog.close();
      await fetchState();
      shell();
      return;
    }
    case "export": {
      const path = await rpc("export", { files: checked("files") });
      if (path) toast("已导出 " + path);
      return;
    }
    case "preview":
      backupInfo = await rpc("preview");
      if (backupInfo)
        modal(
          "恢复预览",
          `<p>包含 ${backupInfo.count} 项个人数据。按技能名称和 Agent 匹配现有安装，保留当前扫描授权，模型需重新授权。</p><pre>${e(
            Object.values<Data>(backupInfo.sources)
              .map((v) => v.agent + " · " + v.name)
              .join("\n"),
          )}</pre>${check("overwrite", "以备份覆盖同名个人数据")}<p>${backupInfo.files ? "技能及历史文件解压到独立目录，需自行核对后添加。" : "此备份未包含原始技能文件。"}</p>`,
          saveBtns("restore", "确认恢复"),
        );
      return;
    case "restore": {
      const x = await rpc("restore", {
        token: backupInfo.token,
        overwrite: checked("overwrite"),
      });
      modal(
        "恢复结果",
        `<p>成功匹配 ${x.matched} 项技能。导入文件存放在</p><pre>${e(x.folder)}</pre>`,
      );
      await refresh();
      return;
    }
    case "install":
      install();
      return;
    case "fetchRepo":
      await getRepo();
      return;
    case "installNow":
      await installNow();
      return;
    case "updates":
      updatePanel();
      return;
    case "checkUpdates":
      await checkUpdates();
      return;
    case "patch":
    case "bulk":
      await patch(
        a === "patch"
          ? [+k]
          : updates.flatMap((_, i) => (checked("up" + i) ? [i] : [])),
      );
      return;
    case "recover":
      if (await ask("恢复至原位置？\n" + sys[k].path)) {
        toast(await rpc("switch", { id: k, version: sys[k].active }));
        dialog.close();
        await refresh();
      }
      return;
    case "snapshot":
      modal(
        "创建个人副本",
        field("名称", input("label", "我的版本")),
        saveBtns("make"),
      );
      return;
    case "make":
      await rpc("snapshot", { id: it.id, label: val("label") || "我的副本" });
      break;
    case "rename": {
      const v = versions(it).find((x) => x.id === k)!;
      modal(
        "编辑版本",
        field("版本名", input("label", v.label)) +
          field("备注", area("versionNote", v.note)),
        btn("saveVersion", "", "保存", "primary", "", k),
      );
      return;
    }
    case "saveVersion":
      await rpc("rename", {
        id: it.id,
        version: k,
        label: val("label"),
        note: val("versionNote"),
      });
      break;
    case "explore":
      await rpc(a, { id: it.id, version: k });
      return;
    case "diff":
      modal(
        "与当前版本比较",
        `<pre>${e(await rpc(a, { id: it.id, version: k }))}</pre>`,
        "",
        true,
      );
      return;
    case "switch":
    case "uninstall":
    case "delete":
      if (
        await ask(
          {
            switch: "保存未保留的修改并切换版本？",
            uninstall: "备份并卸载此技能？",
            delete: "永久删除这个历史副本？",
          }[a] +
            "\n" +
            it.path +
            "\n" +
            impact(it),
        )
      ) {
        toast(await rpc(a, { id: it.id, version: k }));
        await refresh();
      }
      return;
    case "ai":
      aiPanel();
      return;
    case "newProfile":
      aiPanel("");
      return;
    case "saveProfile":
      await saveProfile();
      return;
    case "removeProfile":
      if (await ask("删除此模型配置及其凭据？")) {
        await rpc("credential", { id: profile.id, remove: true });
        await config({
          profiles: profiles().filter((v: Data) => v.id !== profile.id),
          profile: null,
          consent: null,
          aiMode: "manual",
        });
        aiPanel("");
      }
      return;
    case "test":
      if (await consent(profile, "发送一条不含本机资料的测试请求。")) {
        await rpc("ai", { mode: "test", profile: profile.id, confirmed: true });
        toast("连接成功");
      }
      return;
    case "batch":
    case "retry":
    case "analyze":
      void batch(
        a === "batch" ? items : a === "retry" ? queue.failed : [it],
      ).catch(error);
      return;
    case "pause":
      queue.paused = !queue.paused;
      queuePanel();
      return;
    case "cancelAI":
      queue.cancelled = true;
      return;
    case "intent": {
      const pr = defaultProfile();
      if (!q) throw "请先输入需求";
      if (await consent(pr, "仅发送本次查询：" + q)) {
        const words = await rpc("ai", {
          mode: "intent",
          profile: pr.id,
          query: q,
          confirmed: true,
        });
        const keys = words
          .toLowerCase()
          .split(/[\s,，]+/)
          .filter(Boolean);
        fullMatches = new Set(
          rows
            .filter((r) => keys.some((k: string) => r.full.includes(k)))
            .map((r) => r.item.id),
        );
        results();
      }
      return;
    }
    default:
      return;
  }
  dialog.close();
  toast("已保存");
  await refresh();
}

document.addEventListener("click", async (ev) => {
  const el = (ev.target as Element).closest<HTMLElement>("[data-a]");
  if (!el) return;
  const a = el.dataset.a!,
    k = el.dataset.k!;
  if (busy && !["close", "cancelAI", "pause"].includes(a)) return;
  const lock = [
    "installNow",
    "fetchRepo",
    "checkUpdates",
    "patch",
    "bulk",
    "switch",
    "uninstall",
    "saveProfile",
    "begin",
    "export",
    "restore",
    "test",
    "preview",
  ].includes(a);
  if (lock) {
    busy = true;
    el.classList.add("loading");
  }
  try {
    await action(a, k);
  } catch (x) {
    error(x);
  } finally {
    if (lock) {
      busy = false;
      el.classList.remove("loading");
    }
  }
});
document.addEventListener("input", (ev) => {
  const el = ev.target as HTMLInputElement;
  if (el.id === "search") search();
  if (el.closest(".extra")) {
    const r = rows.find((r) => r.key === expanded);
    if (r)
      $("#preview").textContent = [
        r.call,
        ...all(".extra input").map((x) => (x as HTMLInputElement).value),
        val("extra"),
      ]
        .filter(Boolean)
        .join(" ");
  }
});
document.addEventListener("change", async (ev) => {
  try {
    const el = ev.target as HTMLInputElement;
    if (el.dataset.source) {
      const s = el.dataset.source;
      enabled = enabled.filter((x) => x !== s);
      if (el.checked) enabled.push(s);
      $("#num").textContent = enabled.length + " / " + names().length;
    }
    switch (el.id) {
      case "filter":
        if (pane === "fav") group = el.value;
        else filterTag = el.value;
        results();
        break;
      case "sort":
        sort = el.value;
        results();
        break;
      case "host":
        host = el.value;
        index();
        results();
        await config({ host });
        break;
      case "doc":
        $("#raw").textContent = docs.find((d) => d.file === el.value)?.text;
        break;
      case "profiles":
        aiPanel(el.value);
        break;
    }
  } catch (x) {
    error(x);
  }
});
document.addEventListener("keydown", (ev) => {
  if (
    ev.isComposing ||
    ev.keyCode === 229 ||
    dialog.open ||
    !!$("#confirmDialog")
  )
    return;
  if (ev.ctrlKey && ev.key.toLowerCase() === "k") {
    $("#search")?.focus();
    ev.preventDefault();
    return;
  }
  if (!quick || !$("#search") || ev.target instanceof HTMLSelectElement) return;
  const combo = [
    ev.ctrlKey ? "ctrl" : "",
    ev.altKey ? "alt" : "",
    ev.shiftKey ? "shift" : "",
    ev.key.toLowerCase(),
  ]
    .filter(Boolean)
    .join("+");
  const key = Object.keys(keys).find(
    (k) => (cfg.keys?.[k] || keys[k]).toLowerCase() === combo,
  );
  if (!key) return;
  ev.preventDefault();
  if (key === "close") {
    void rpc("hide");
    return;
  }
  const r = shown[selected];
  if (!r) return;
  switch (key) {
    case "up":
    case "down":
      selected += key === "up" ? -1 : 1;
      expanded = "";
      quickResults();
      break;
    case "details":
      expanded = expanded ? "" : r.key;
      quickResults();
      break;
    case "favorite":
      void star(r.key).catch(error);
      break;
    case "main":
      void action("open", "").catch(error);
      break;
    case "copy":
    case "example":
      void copy(r, key).catch(error);
      break;
  }
});
document.addEventListener("pointerdown", (ev) => {
  const el = ev.target as HTMLElement;
  const w = el.dataset.width;
  if (!w || (collapsed && w === "side")) return;
  const orig =
    w === "side" ? $("aside").offsetWidth : $(".library").offsetWidth;
  el.setPointerCapture(ev.pointerId);
  el.onpointermove = (x) => {
    const size = Math.round(
      Math.max(
        w === "side" ? 154 : 222,
        Math.min(w === "side" ? 265 : 430, orig + x.clientX - ev.clientX),
      ),
    );
    document.documentElement.style.setProperty("--" + w, size + "px");
    cfg.widths = { ...cfg.widths, [w]: size };
  };
  el.onpointerup = () => {
    el.onpointermove = null;
    void config({ widths: cfg.widths }).catch(error);
  };
});
window.addEventListener("resize", () => {
  if (!quick && $("#list")) {
    start = -1;
    paintList();
  }
});
window.addEventListener("unhandledrejection", (event) => error(event.reason));
async function boot() {
  await listen<Data>("indexed", (ev) => {
    report = ev.payload;
    scheduled();
  });
  await listen("refresh", scheduled);
  await listen<Data>("personal", (ev) => {
    user = ev.payload;
    index();
    if (quick && $("#search")) results();
    else if (pane === "recent" || pane === "fav") results();
  });
  await listen("focus-input", () => {
    if (quick) {
      void refresh();
      $<HTMLInputElement>("#search")?.select();
    }
  });
  await listen<string>("locate", (ev) => {
    if (!quick) {
      locate(ev.payload);
      void rpc("focus");
    }
  });
  await refresh();
  if (!quick && cfg.enabled) {
    const k = await rpc("focus");
    if (typeof k === "string") locate(k);
  }
  if (quick) await getCurrentWindow().setFocus();
}
boot().catch(error);
