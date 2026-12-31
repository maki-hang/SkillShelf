use super::*;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use pinyin::ToPinyin;
use regex::Regex;
use rusqlite::params;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::os::windows::fs::MetadataExt;
use walkdir::WalkDir;

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct Source {
    pub agent: String,
    pub path: PathBuf,
    pub kind: String,
}
pub fn roots(home: &Path, custom: &Value) -> Vec<Source> {
    let mut all = vec![];
    for (a, p, k) in [
        ("全局", ".agents/skills", "shared"),
        ("Codex", ".codex/skills", "local"),
        ("Codex", ".codex/plugins/cache", "plugin"),
        ("Claude Code", ".claude/skills", "local"),
        ("Claude Code", ".claude/plugins/cache", "plugin"),
        ("Cursor", ".cursor/skills", "local"),
        ("Gemini", ".gemini/skills", "local"),
        ("DSH", ".dsh/skills", "local"),
        ("Pi", ".pi/agent/skills", "local"),
        ("Hermes", "AppData/Local/hermes/skills", "local"),
        ("Hermes", ".hermes/skills", "local"),
        ("QoderWork", ".qoderworkcn/skills", "local"),
        ("QwenWork", ".qwenworkcn/skills", "local"),
        ("Trae CN", ".trae-cn/builtin_skills", "builtin"),
        ("Trae CN", ".trae-cn/skills", "local"),
        ("Continue", ".continue/skills", "local"),
        ("OpenCode", ".config/opencode/skills", "local"),
        ("Windsurf", ".codeium/windsurf/skills", "local"),
    ] {
        let path = home.join(p.replace('/', "\\"));
        if path.is_dir()
            || k == "shared"
            || (k == "local" && path.parent().is_some_and(Path::is_dir))
        {
            all.push(Source {
                agent: a.into(),
                path,
                kind: k.into(),
            })
        }
    }
    if let Some(lst) = custom.as_array() {
        for p in lst.iter().filter_map(Value::as_str) {
            let path = PathBuf::from(p);
            if path.is_absolute() && !all.iter().any(|s| norm(&s.path) == norm(&path)) {
                all.push(Source {
                    agent: p.to_owned(),
                    path,
                    kind: "custom".into(),
                })
            }
        }
    }
    all
}
pub fn norm(p: &Path) -> String {
    p.to_string_lossy()
        .to_lowercase()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_owned()
}
pub fn reparse(p: &Path) -> bool {
    fs::symlink_metadata(p)
        .map(|m| m.file_attributes() & 1024 != 0)
        .unwrap_or(false)
}
pub fn linked(p: &Path) -> bool {
    p.ancestors().any(reparse)
}
pub fn hex(bytes: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(bytes.as_ref()))
}
pub fn file(p: &Path) -> String {
    if linked(p) || !fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() < 2_000_000) {
        return String::new();
    }
    fs::read_to_string(p).unwrap_or_default()
}
pub fn read_json(p: &Path) -> Value {
    serde_json::from_str(&file(p)).unwrap_or_default()
}
pub fn initials(s: &str) -> String {
    let mut full = String::new();
    let mut head = String::new();
    for py in s.to_pinyin().flatten() {
        full.push_str(py.plain());
        head.push_str(&py.plain()[..1])
    }
    format!("{} {}", full, head)
}
fn clean(s: &str) -> String {
    s.trim().trim_matches(['*', '\u{60}']).trim().to_owned()
}
pub fn parse(raw: &str, dir: &Path, agent: &str) -> Value {
    let raw = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let (meta, body) = raw
        .strip_prefix("---\n")
        .and_then(|x| x.split_once("\n---"))
        .map(|(y, b)| (serde_yaml::from_str::<Value>(y).unwrap_or_default(), b))
        .unwrap_or((Value::Null, raw.as_str()));
    let fallback = dir.file_name().unwrap_or_default().to_string_lossy();
    let name = meta["name"].as_str().unwrap_or(&fallback).trim().to_owned();
    let desc = meta["description"]
        .as_str()
        .unwrap_or_else(|| {
            body.lines()
                .map(str::trim)
                .find(|s| !s.is_empty() && !s.starts_with('#'))
                .unwrap_or("")
        })
        .trim();
    let metadata = read_json(&dir.join("scripts/command-metadata.json"));
    let mut cmds = vec![];
    let mut table = false;
    let mut tech = vec![];
    let mut seen = HashSet::new();
    let mut docs = vec![json!({"file":"SKILL.md","text":raw})];
    let link = Regex::new(r"\]\(([\w./-]+\.md)\)").unwrap();
    let mut total = raw.len();
    let base = match agent {
        "全局" | "Codex" => "$",
        "Claude Code" | "Cursor" | "Gemini" => "/",
        _ => "",
    };
    let entry = format!("{base}{name}");
    let mut block = false;
    let head = Regex::new(
        r"(?i)^(?:#{2,5}\s+)?[\x60*]*([$/][\w-]+)(?:\s+([\w-]+))?[\x60*]*(?:\s+[-—:]|$)",
    )
    .unwrap();
    let arg = Regex::new(r"([<\[].*?[>\]])").unwrap();
    for (i, line) in raw.lines().enumerate() {
        let s = line.trim();
        if s.starts_with("\u{60}\u{60}\u{60}") {
            block = !block;
            continue;
        }
        if block {
            if [
                "git ", "npm ", "python ", "npx ", "bash ", "scripts/", "node ",
            ]
            .iter()
            .any(|prefix| s.starts_with(*prefix))
                && tech.len() < 40
            {
                tech.push(s.to_owned());
            }
            continue;
        }
        let mut detail = String::new();
        let mut key = String::new();
        if s.starts_with('|') {
            let cols: Vec<_> = s.trim_matches('|').split('|').map(clean).collect();
            if cols.len() < 2 {
                continue;
            }
            if [
                "command",
                "commands",
                "subcommand",
                "命令",
                "子命令",
                "指令",
                "slash command",
            ]
            .contains(&cols[0].to_lowercase().as_str())
            {
                table = true;
                continue;
            }
            if !table || cols[0].starts_with(['-', ':']) {
                continue;
            }
            key = cols[0].clone();
            detail = cols[1].clone();
        } else {
            table = false;
            if let Some(cap) = head.captures(s) {
                if cap[1].get(1..) != Some(name.as_str()) {
                    continue;
                }
                key = cap
                    .get(2)
                    .map(|m| m.as_str().to_string())
                    .unwrap_or_default();
                detail = s.to_string();
            }
        }
        if key.is_empty() || key.starts_with("scripts/") {
            continue;
        }
        let token = key.trim_start_matches(['$', '/', '@']);
        let sub = token
            .strip_prefix(&format!("{name} "))
            .unwrap_or(token)
            .split_whitespace()
            .next()
            .unwrap_or("")
            .trim_matches('\u{60}');
        if sub.is_empty()
            || sub == name
            || sub.len() > 60
            || !sub
                .chars()
                .all(|c| c.is_alphanumeric() || c == '-' || c == '_')
            || !seen.insert(sub.to_owned())
        {
            continue;
        }
        let mut reference = String::new();
        if let Some(cap) = link.captures(&detail) {
            let f = Path::new(&cap[1]);
            if total < 2_000_000
                && f.components()
                    .all(|c| matches!(c, std::path::Component::Normal(_)))
            {
                let content = file(&dir.join(f));
                if !content.is_empty() {
                    total += content.len();
                    reference = cap[1].to_owned();
                    docs.push(json!({"file":reference,"text":content}));
                }
            }
            detail = detail
                .replace('[', "")
                .split("](")
                .next()
                .unwrap_or("")
                .to_string()
        }
        let hint = metadata[sub]["argumentHint"]
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| {
                arg.find_iter(&key)
                    .map(|m| m.as_str())
                    .collect::<Vec<_>>()
                    .join(" ")
            });
        let literal = key.starts_with(['$', '/', '@']);
        let call = if literal {
            key.split(['<', '['])
                .next()
                .unwrap_or("")
                .trim()
                .to_string()
        } else {
            format!("{entry} {sub}")
        };
        cmds.push(json!({"sub":sub,"call":call,"hint":hint,"desc":detail,"line":i+1,"ref":reference,"verified":literal||!base.is_empty()}));
    }
    // Prefer a conventional, explicitly documented trigger over a guessed prefix.
    let mut entry = entry;
    if base.is_empty() {
        for marker in ["@", "/", "$"] {
            let candidate = format!("{marker}{name}");
            if body
                .split_whitespace()
                .any(|w| w.trim_matches(['\u{60}', '*', ',', '.']) == candidate)
            {
                entry = candidate;
                break;
            }
        }
    }
    let first = json!({"sub":"","call":entry,"hint":meta["argument-hint"].as_str().unwrap_or(""),"desc":desc,"line":1,"ref":"","verified":!base.is_empty()||entry!=name});
    if cmds.is_empty() {
        cmds.push(first.clone())
    }
    let mut digest = Sha256::new();
    for doc in &docs {
        digest.update(txt(doc, "text").as_bytes())
    }
    digest.update(metadata.to_string());
    json!({"name":name,"desc":desc,"entry":first,"commands":cmds,"docs":docs,"technical":tech,"version":meta["metadata"]["version"].as_str().or(meta["version"].as_str()).unwrap_or(""),"hash":format!("{:x}",digest.finalize())})
}

pub fn schema(db: &Connection) -> Res<()> {
    db.execute_batch(
        "PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;PRAGMA cache_size=-2000;
 CREATE TABLE IF NOT EXISTS config(k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,stamp TEXT,item TEXT,docs TEXT);
 CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(id UNINDEXED,words,tokenize='unicode61');",
    )
    .map_err(err)
}
pub fn load(db: &Connection) -> Res<Vec<Value>> {
    let mut q = db
        .prepare("SELECT item FROM library ORDER BY json_extract(item,'$.name') COLLATE NOCASE")
        .map_err(err)?;
    let rows = q.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
    Ok(rows
        .flatten()
        .filter_map(|s| serde_json::from_str(&s).ok())
        .collect())
}
pub fn search(db: &Connection, s: &str) -> Res<Vec<String>> {
    let term = s.trim().replace('"', "");
    if term.is_empty() {
        return Ok(vec![]);
    }
    let mut stmt=db.prepare("SELECT id FROM terms WHERE terms MATCH ?1 UNION SELECT id FROM terms WHERE instr(words,lower(?2))>0").map_err(err)?;
    let r = stmt
        .query_map(params![format!("\"{term}\"*"), term], |r| r.get(0))
        .map_err(err)?;
    Ok(r.flatten().collect())
}
fn ignored(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | ".svn"
            | "node_modules"
            | "target"
            | "dist"
            | ".cache"
            | "__pycache__"
            | "archive"
            | "archives"
            | ".archive"
            | "backup"
            | "backups"
            | ".backup"
            | ".backups"
            | "archived"
            | ".archived"
            | ".hub"
            | ".venv"
    ) || name.starts_with(".shelf-")
}
fn timestamp(path: &Path) -> String {
    let mut out = String::new();
    for e in WalkDir::new(path)
        .max_depth(8)
        .into_iter()
        .filter_entry(|e| {
            !reparse(e.path()) && !ignored(&e.file_name().to_string_lossy().to_lowercase())
        })
        .flatten()
    {
        if e.file_type().is_file()
            && (e.path().extension().is_some_and(|x| x == "md")
                || e.file_name() == "command-metadata.json")
        {
            if let Ok(m) = e.metadata() {
                out += &format!(
                    "{}:{}:{};",
                    e.path().display(),
                    m.len(),
                    m.last_write_time()
                )
            }
        }
    }
    hex(out)
}
pub fn approved(s: &Source, cfg: &Value) -> bool {
    cfg["enabled"]
        .as_array()
        .is_some_and(|a| a.iter().any(|v| v == &s.agent))
}
pub fn scan(app: &tauri::AppHandle, force: bool) -> Res<Value> {
    let st = app.state::<Store>();
    let _guard = st.scanning.lock().map_err(err)?;
    let generation = st.epoch.load(Ordering::SeqCst);
    let cfg = st.config();
    let all = roots(&st.home, &cfg["custom"]);
    let mut deny: Vec<PathBuf> = all
        .iter()
        .filter(|s| !approved(s, &cfg))
        .map(|s| PathBuf::from(norm(&s.path)))
        .collect();
    deny.push(PathBuf::from(norm(&st.root)));
    let allowed = |p: &Path| {
        let n = PathBuf::from(norm(p));
        !deny.iter().any(|d| n.starts_with(d))
    };
    let old: HashMap<String, String> = {
        let db = st.db.lock().unwrap();
        let mut q = db.prepare("SELECT id,stamp FROM library").map_err(err)?;
        let rows = q
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?;
        rows.flatten().collect()
    };
    let (mut kept, mut changed, mut failures, mut skipped) = (HashSet::new(), vec![], vec![], 0);
    let mut watch = HashSet::new();
    let mut plugin_copies = HashSet::new();
    for src in all.iter().filter(|s| approved(s, &cfg)) {
        if !allowed(&src.path) || linked(&src.path) || !src.path.is_dir() {
            continue;
        }
        let lock = if src.kind == "shared" {
            read_json(&src.path.parent().unwrap().join(".skill-lock.json"))
        } else {
            Value::Null
        };
        let mut todo = vec![(src.path.clone(), 0)];
        let installed = if src.kind == "plugin" && src.agent == "Claude Code" {
            read_json(&st.home.join(".claude/plugins/installed_plugins.json"))
        } else {
            Value::Null
        };
        let settings = if src.agent == "Claude Code" {
            read_json(&st.home.join(".claude/settings.json"))["enabledPlugins"].clone()
        } else {
            Value::Null
        };
        while let Some((path, depth)) = todo.pop() {
            if generation != st.epoch.load(Ordering::SeqCst) {
                return Err("扫描范围已更新".into());
            }
            let p = path.as_path();
            if !allowed(p)
                || reparse(p)
                || ignored(
                    &p.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_lowercase(),
                )
            {
                skipped += 1;
                continue;
            }
            // Test exclusion before reading the directory, including nested custom roots.
            let safe_watch = !deny.iter().any(|d| d.starts_with(PathBuf::from(norm(p))));
            if safe_watch && !watch.iter().any(|parent: &PathBuf| p.starts_with(parent)) {
                watch.insert(p.to_owned());
            }
            let md = p.join("SKILL.md");
            if !md.is_file() {
                if depth >= 12 {
                    continue;
                }
                let rd = match fs::read_dir(p) {
                    Ok(entries) => entries,
                    Err(e) => {
                        failures.push(format!("{} · {e}", p.display()));
                        continue;
                    }
                };
                let mut children = Vec::new();
                for f in rd.flatten() {
                    if !allowed(&f.path()) {
                        skipped += 1;
                        continue;
                    }
                    if f.file_type().is_ok_and(|t| t.is_dir()) {
                        children.push(f.path())
                    }
                }
                children.sort();
                for child in children.into_iter().rev() {
                    todo.push((child, depth + 1))
                }
                continue;
            }
            if !safe_watch || reparse(&md) {
                skipped += 1;
                continue;
            }
            let id = hex(norm(p));
            if kept.contains(&id) {
                continue;
            }
            let stamp = timestamp(p);
            if src.kind == "plugin" {
                let key = (
                    src.agent.clone(),
                    p.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string(),
                    hex(file(&md)),
                );
                if !plugin_copies.insert(key) {
                    skipped += 1;
                    continue;
                }
            }
            kept.insert(id.clone());
            if !force && old.get(&id) == Some(&stamp) {
                continue;
            }
            let raw = file(&md);
            if raw.is_empty() {
                failures.push(format!("无法读取或文件过大 · {}", md.display()));
                kept.remove(&id);
                continue;
            }
            let mut item = parse(&raw, p, &src.agent);
            let kind = if p
                .strip_prefix(&src.path)
                .unwrap()
                .components()
                .any(|x| x.as_os_str() == ".system")
            {
                "builtin"
            } else {
                &src.kind
            };
            if let Some(plugins) = installed["plugins"].as_object() {
                for (slug, entries) in plugins {
                    if entries.as_array().is_some_and(|a| {
                        a.iter().any(|v| {
                            let path = txt(v, "installPath");
                            !path.is_empty() && p.starts_with(path)
                        })
                    }) {
                        item["status"] = json!(match settings[slug].as_bool() {
                            Some(true) => "已启用",
                            Some(false) => "已禁用",
                            None => "已安装 · 启用状态未知",
                        });
                    }
                }
            }
            if kind == "plugin" && src.agent == "Codex" {
                let bits: Vec<_> = p.strip_prefix(&src.path).unwrap().components().collect();
                if bits.len() > 3 {
                    let prefix = bits[1].as_os_str().to_string_lossy();
                    if let Some(commands) = item["commands"].as_array_mut() {
                        for c in commands {
                            if let Some(name) = txt(c, "call").strip_prefix('$') {
                                c["call"] = json!(format!("${prefix}:{name}"))
                            }
                        }
                    }
                }
            }
            let docs = item["docs"].take();
            let words = docs
                .as_array()
                .unwrap()
                .iter()
                .map(|d| txt(d, "text"))
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase();
            let py = initials(&format!("{} {}", item["name"], item["desc"]));
            let origin = &lock["skills"][txt(&item, "name")];
            item["origin"] = json!({"repo":origin["source"],"path":origin["skillPath"],"commit":origin["commit"],"branch":origin["ref"]});
            item["agent"] = json!(src.agent);
            item["kind"] = json!(kind);
            item["id"] = json!(id);
            item["path"] = json!(p);
            item["py"] = json!(py);
            item["direct"] = json!(p.parent() == Some(src.path.as_path()));
            changed.push((
                id,
                stamp,
                item.to_string(),
                docs.to_string(),
                format!("{words} {py}"),
            ));
        }
    }
    let mut db = st.db.lock().unwrap();
    if generation != st.epoch.load(Ordering::SeqCst) {
        return Err("扫描范围已更新".into());
    }
    let tx = db.transaction().map_err(err)?;
    for id in old.keys().filter(|id| !kept.contains(*id)) {
        tx.execute("DELETE FROM library WHERE id=?1", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM terms WHERE id=?1", [id])
            .map_err(err)?;
    }
    for (id, stamp, item, docs, words) in &changed {
        tx.execute(
            "INSERT OR REPLACE INTO library VALUES(?1,?2,?3,?4)",
            params![id, stamp, item, docs],
        )
        .map_err(err)?;
        tx.execute("DELETE FROM terms WHERE id=?1", [id])
            .map_err(err)?;
        tx.execute("INSERT INTO terms VALUES(?1,?2)", params![id, words])
            .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    drop(db);
    let a = app.clone();
    let monitored = watch.clone();
    let mut watcher: RecommendedWatcher =
        notify::recommended_watcher(move |evt: notify::Result<notify::Event>| {
            if let Ok(event) = evt {
                if !event.kind.is_access()
                    && !event.paths.iter().any(|path| {
                        let relative = monitored
                            .iter()
                            .find_map(|root| path.strip_prefix(root).ok())
                            .unwrap_or(path.as_path());
                        relative
                            .components()
                            .any(|p| ignored(&p.as_os_str().to_string_lossy().to_lowercase()))
                    })
                {
                    let s = a.state::<Store>();
                    if !s.pending.swap(true, Ordering::SeqCst) {
                        let app = a.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(600));
                            app.state::<Store>().pending.store(false, Ordering::SeqCst);
                            let _ = scan(&app, false);
                        });
                    }
                }
            }
        })
        .map_err(err)?;
    for p in &watch {
        if let Err(e) = watcher.watch(p, RecursiveMode::Recursive) {
            failures.push(e.to_string())
        }
    }
    if generation == st.epoch.load(Ordering::SeqCst) {
        *st.watcher.lock().unwrap() = Some(watcher);
    }
    let report =
        json!({"total":kept.len(),"changed":changed.len(),"skipped":skipped,"errors":failures});
    let _ = app.emit("indexed", &report);
    Ok(report)
}
