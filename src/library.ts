import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  LibraryBig,
  Star,
  History,
  SquareTerminal,
  Plus,
  SlidersHorizontal,
  Settings2,
  Layers3,
  Box,
  Copy,
  Check,
  ChevronsUpDown,
  PanelLeft,
  ArrowUpRight,
  ArrowRight,
  ArrowDownToLine,
  Download,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Command,
  RefreshCw,
  X,
  Globe2,
  Folder,
  FolderPlus,
  Sparkles,
  FileText,
  Trash2,
  NotebookPen,
  PenLine,
  Tag,
  GitBranch,
  Archive,
  RotateCcw,
  CircleAlert,
  ScrollText,
  Braces,
  CodeXml,
  Palette,
  Workflow,
  Database,
  Monitor,
  Clock3,
  BookOpen,
  Keyboard,
  Clipboard,
  ExternalLink,
  CloudDownload,
  SunMoon,
  ArrowUpDown,
  Info,
  FileSearch,
  PlusCircle,
  Terminal,
  Code2,
  ListFilter,
  FolderOpen,
} from "lucide";
export const icons = {
  Search,
  LibraryBig,
  Star,
  History,
  SquareTerminal,
  Plus,
  SlidersHorizontal,
  Settings2,
  Layers3,
  Box,
  Copy,
  Check,
  ChevronsUpDown,
  PanelLeft,
  ArrowUpRight,
  ArrowRight,
  ArrowDownToLine,
  Download,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Command,
  RefreshCw,
  X,
  Globe2,
  Folder,
  FolderPlus,
  Sparkles,
  FileText,
  Trash2,
  NotebookPen,
  PenLine,
  Tag,
  GitBranch,
  Archive,
  RotateCcw,
  ScrollText,
  Braces,
  CodeXml,
  Palette,
  Workflow,
  Database,
  Monitor,
  Clock3,
  BookOpen,
  Keyboard,
  Clipboard,
  ExternalLink,
  CloudDownload,
  SunMoon,
  ArrowUpDown,
  Info,
  FileSearch,
  PlusCircle,
  Terminal,
  Code2,
  ListFilter,
  FolderOpen,
  CircleAlert,
};
export const icon = (name: string, n = 16) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${(
    icons[name as keyof typeof icons] || Box
  )
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${v}"`)
          .join(" ")}/>`,
    )
    .join("")}</svg>`;
export const e = (x: any = "") =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const rpc = (op: string, p: any = {}) => invoke<any>("call", { op, p });
export type Data = Record<string, any>;
export type Cmd = {
  call: string;
  desc: string;
  sub: string;
  verified: boolean;
  line: number;
  ref: string;
  hint: string;
};
export type Item = {
  status?: string;
  id: string;
  name: string;
  desc: string;
  path: string;
  commands: Cmd[];
  entry: Cmd;
  kind: string;
  agent: string;
  hash: string;
  py: string;
  technical: string[];
  version: string;
  origin: Data;
  direct: boolean;
};
export type Row = {
  item: Item;
  c: Cmd;
  key: string;
  title: string;
  desc: string;
  tags: string;
  scene: string;
  example: string;
  source: string;
  call: string;
  full: string;
  score: number;
};
const words: Record<string, string> = {
  impeccable:
    "界面设计与优化|设计评审、界面检查、排版和交互优化|UI UX 前端 设计 界面不好看怎么办",
  grilling:
    "需求深度访谈|逐轮追问方案中的关键决策，澄清需求并找出遗漏。|需求不明确 需求分析 产品设计 访谈",
  "git-commit":
    "提交代码|根据代码变更组织 Git 提交信息。|开发 编程 Git 版本管理",
  "to-spec":
    "撰写规格说明|把已讨论的需求整理为可以交付的产品规格。|需求分析 产品 文档",
  "to-tickets": "拆分任务|将需求分解成独立的开发任务。|需求分析 工程",
  "find-skills": "发现技能|根据任务查找适合的技能。|工具 安装 搜索",
  pdf: "PDF 文档|读取、创建和检查 PDF 文件。|文档",
  documents: "文档处理|创建与编辑文档。|Word 写作",
  polish:
    "界面精修|打磨间距、对齐和视觉细节，让界面整体更协调。|优化界面 界面不好看 美化 登录页 jingxiu jm jiemian",
  audit:
    "界面检查|检查无障碍、性能、响应式布局和主题适配。|检查设计 优化界面 界面质量 审查 jiemian jm",
  critique:
    "设计评审|从视觉层次与用户体验的角度评审页面。|优化界面 设计 检查设计 界面不好看",
  craft: "兼容旧用法|沿用旧版入口，建议查看最新的设计流程。|弃用",
  shape: "梳理设计方案",
  init: "初始化设计上下文|创建项目和设计上下文。|teach",
  document: "记录设计系统",
  extract: "提取复用组件",
  bolder: "增强视觉表现",
  quieter: "减弱视觉干扰",
  distill: "精简界面",
  harden: "完善异常与边界状态",
  onboard: "优化首次使用体验",
  animate: "添加交互动效",
  colorize: "调整界面用色",
  typeset: "改善文字排版",
  layout: "调整布局和间距",
  delight: "增加交互细节",
  overdrive: "强化视觉效果",
  clarify: "优化界面文案",
  adapt: "适配不同屏幕",
  optimize: "优化前端性能",
  live: "打开可视化编辑",
  generate: "生成设计变体",
};
export function badge(name: string) {
  const t = name.toLowerCase();
  const [i, color] = /impeccable|design|figma/.test(t)
    ? ["Palette", "purple"]
    : /git|dev|code/.test(t)
      ? ["GitBranch", "blue"]
      : /data|sql/.test(t)
        ? ["Database", "teal"]
        : /doc|spec|pdf|write/.test(t)
          ? ["FileText", "orange"]
          : /grill|ai|image/.test(t)
            ? ["Sparkles", "pink"]
            : ["Box", "gray"];
  return `<span class="badge ${color}">${icon(i, 19)}</span>`;
}
export function row(item: Item, c: Cmd, user: Data, host: string): Row {
  const key = item.id + ":" + c.sub;
  const manual = user["edit" + key],
    ai = user["ai" + item.id]?.[c.sub];
  const [name, d, tag] = (
    words[c.sub ? (item.name === "impeccable" ? c.sub : "") : item.name] || ""
  ).split("|");
  const title = manual?.title || ai?.title || name || c.sub || item.name;
  const desc = manual?.desc || ai?.desc || d || c.desc || item.desc;
  const tags = [user["tags" + item.id], manual?.tags, ai?.tags, tag]
    .filter(Boolean)
    .join(" ");
  const scene = manual?.scene || ai?.scene || "";
  const example =
    manual?.example ||
    ai?.example ||
    (c.sub === "polish"
      ? "帮我优化登录页的视觉细节"
      : c.sub === "audit"
        ? "请重点检查登录页的键盘操作"
        : item.name === "grilling"
          ? "帮我逐轮梳理这个方案，找出未确定的需求"
          : "");
  const call =
    item.agent === "全局" &&
    ["Claude Code", "Cursor", "Gemini"].includes(host) &&
    item.name === "impeccable"
      ? c.call.replace(/^\$/, "/")
      : c.call;
  const source = manual
    ? "手动编辑"
    : ai
      ? "AI 解析"
      : name
        ? "本地释义"
        : "原文";
  const full = [
    item.name,
    c.sub,
    call,
    title,
    desc,
    scene,
    tags,
    item.py,
    user["note" + item.id],
    user["note" + key],
    item.desc,
    c.desc,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return {
    item,
    c,
    key,
    title,
    desc,
    tags,
    scene,
    example,
    source,
    call,
    full,
    score: 0,
  };
}
export function score(r: Row, q: string) {
  if (!q) return 1;
  const { item, c, full } = r;
  if ([c.sub, r.call, item.name].some((x) => x.toLowerCase() === q)) return 100;
  if ([c.sub, r.call, item.name].some((x) => x.toLowerCase().startsWith(q)))
    return 80;
  if (full.includes(q)) return 60;
  if (q.split(/\s+/).every((w) => full.includes(w))) return 40;
  if (/[\u4e00-\u9fff]/.test(q) && q.length > 2) {
    let n = 0;
    for (let i = 1; i < q.length; i++)
      if (full.includes(q.slice(i - 1, i + 1))) n++;
    if (n >= Math.max(1, Math.floor(q.length / 3))) return n + 15;
  }
  if (q.length >= 3 && /^[a-z0-9-]+$/.test(q)) {
    let i = 0;
    for (const ch of (item.name + " " + c.sub).toLowerCase()) {
      if (ch === q[i]) i++;
    }
    if (i === q.length) return 10;
  }
  return 0;
}
export function template(k: string, t: Data): Item {
  const c = {
    call: t.call,
    desc: t.desc,
    sub: "",
    verified: true,
    line: 0,
    ref: "",
    hint: "",
  };
  return {
    id: k,
    name: t.name,
    agent: "我的命令",
    commands: [c],
    entry: c,
    technical: [],
    desc: c.desc,
    kind: "template",
    path: "",
    version: "",
    origin: {},
    direct: false,
    hash: "",
    py: t.tags,
  };
}
