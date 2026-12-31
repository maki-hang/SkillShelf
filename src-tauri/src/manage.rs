use super::*;
use catalog::{file, hex, linked, norm};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
fn now() -> u64 {
    std::time::UNIX_EPOCH.elapsed().unwrap().as_secs()
}
fn safe(v: &str) -> Res<&str> {
    if v.len() > 180
        || v.is_empty()
        || v.ends_with([' ', '.'])
        || v.contains(['<', '>', ':', '"', '/', '\\', '|', '?', '*', '\0'])
        || v.chars().any(char::is_control)
    {
        return Err("非法文件名".into());
    }
    let root = v.split('.').next().unwrap().trim().to_ascii_uppercase();
    if matches!(&*root, "CON" | "PRN" | "NUL" | "AUX")
        || ((root.starts_with("COM") || root.starts_with("LPT")) && root.len() == 4)
    {
        return Err("系统保留文件名".into());
    }
    Ok(v)
}
fn uid(v: &str) -> Res<&str> {
    uuid::Uuid::parse_str(v).map_err(err)?;
    Ok(v)
}
fn fields(p: &Path) -> Res<BTreeMap<String, String>> {
    if linked(p) {
        return Err("不操作文件链接或目录联接".into());
    }
    let mut rows = BTreeMap::new();
    let mut size = 0;
    for f in WalkDir::new(p) {
        let e = f.map_err(err)?;
        if catalog::reparse(e.path()) {
            return Err("技能中包含文件链接".into());
        }
        if !e.file_type().is_file() {
            continue;
        }
        size += e.metadata().map_err(err)?.len();
        if size > 256_000_000 || rows.len() > 10000 {
            return Err("技能体积或文件数超过限制".into());
        }
        let name = e
            .path()
            .strip_prefix(p)
            .map_err(err)?
            .to_str()
            .ok_or("文件名无法识别")?
            .replace('\\', "/");
        let mut sha = Sha256::new();
        std::io::copy(&mut fs::File::open(e.path()).map_err(err)?, &mut sha).map_err(err)?;
        rows.insert(name, format!("{:x}", sha.finalize()));
    }
    Ok(rows)
}
fn digest(p: &Path) -> Res<String> {
    Ok(hex(serde_json::to_vec(&fields(p)?).map_err(err)?))
}
fn clone_dir(from: &Path, to: &Path) -> Res<()> {
    let list = fields(from)?;
    if !list.contains_key("SKILL.md") {
        return Err("目录缺少 SKILL.md".into());
    }
    fs::create_dir_all(to).map_err(err)?;
    for name in list.keys() {
        let dest = to.join(name);
        fs::create_dir_all(dest.parent().unwrap()).map_err(err)?;
        fs::copy(from.join(name), dest).map_err(err)?;
    }
    if list != fields(to)? {
        return Err("复制后校验失败，已中止操作".into());
    }
    Ok(())
}
fn unpack(data: &[u8], to: &Path) -> Res<()> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(data)).map_err(err)?;
    if zip.len() > 15000 {
        return Err("压缩包文件过多".into());
    }
    let mut remaining = 300_000_000u64;
    for i in 0..zip.len() {
        let f = zip.by_index(i).map_err(err)?;
        if f.is_symlink() || f.enclosed_name().is_none() || f.name().contains('\\') {
            return Err("拒绝解压不安全的路径".into());
        }
        let mut path = to.to_owned();
        for part in f.name().trim_end_matches('/').split('/') {
            path.push(safe(part)?);
        }
        if f.is_dir() {
            continue;
        }
        fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
        let mut out = fs::File::create_new(&path).map_err(err)?;
        let count = std::io::copy(&mut f.take(remaining + 1), &mut out).map_err(err)?;
        remaining = remaining.checked_sub(count).ok_or("解压超过限制")?;
    }
    Ok(())
}
pub fn stage(app: &AppHandle, data: &[u8], origin: Value, sub: &str) -> Res<Value> {
    let s = app.state::<Store>();
    let token = id();
    let dir = s.root.join("staging").join(&token);
    fs::create_dir_all(&dir).map_err(err)?;
    let unpacked = dir.join("source");
    unpack(data, &unpacked)?;
    let base = fs::read_dir(&unpacked)
        .map_err(err)?
        .next()
        .ok_or("仓库为空")?
        .map_err(err)?
        .path();
    let mut entries = vec![];
    for e in WalkDir::new(&base).max_depth(14).into_iter().flatten() {
        if e.file_name() != "SKILL.md" {
            continue;
        }
        let folder = e.path().parent().unwrap();
        let path = folder
            .strip_prefix(&base)
            .map_err(err)?
            .to_string_lossy()
            .replace('\\', "/");
        if !sub.is_empty() && path != sub && !path.starts_with(&format!("{sub}/")) {
            continue;
        }
        let item = catalog::parse(&file(e.path()), folder, "全局");
        let name = if path.is_empty() {
            txt(&item, "name")
        } else {
            path.split('/').next_back().unwrap()
        };
        if safe(name).is_err() || name.starts_with('.') {
            continue;
        }
        entries.push(json!({"name":name,"desc":item["desc"],"path":path,"dir":folder}));
    }
    if entries.is_empty() {
        return Err("未找到可安装的技能".into());
    }
    let info = json!({"token":token,"origin":origin,"entries":entries});
    fs::write(dir.join("meta.json"), info.to_string()).map_err(err)?;
    Ok(info)
}
fn save_snapshot(
    s: &Store,
    key: &str,
    obj: &mut Value,
    from: &Path,
    personal: bool,
    label: &str,
    origin: Value,
) -> Res<String> {
    let token = id();
    let dest = s.root.join("versions").join(key).join(&token);
    clone_dir(from, &dest)?;
    let v = json!({"id":token,"personal":personal,"label":label,"note":"","hash":digest(&dest)?,"time":now(),"origin":origin});
    if !obj["versions"].is_array() {
        obj["versions"] = json!([])
    }
    obj["versions"].as_array_mut().unwrap().insert(0, v);
    Ok(token)
}
fn snapshot(s: &Store, key: &str, v: &Value) -> Res<PathBuf> {
    Ok(s.root.join("versions").join(key).join(uid(txt(v, "id"))?))
}
fn preserve(s: &Store, key: &str, o: &mut Value, to: &Path) -> Res<bool> {
    let hash = digest(to)?;
    let active = txt(o, "active").to_owned();
    let current = o["versions"]
        .as_array()
        .and_then(|a| a.iter().find(|v| v["id"] == active))
        .cloned()
        .unwrap_or_default();
    if current["hash"] == hash {
        return Ok(current["personal"] == true);
    }
    let personal = o["baseline"] != hash || current["personal"] == true;
    let origin = o["origin"].clone();
    let token = save_snapshot(
        s,
        key,
        o,
        to,
        personal,
        if personal {
            "我的修改版"
        } else {
            "原始版本"
        },
        origin,
    )?;
    o["active"] = json!(token);
    Ok(personal)
}
fn switch(s: &Store, key: &str, o: &mut Value, token: &str, to: &Path) -> Res<()> {
    let v = o["versions"]
        .as_array()
        .and_then(|a| a.iter().find(|v| v["id"] == token))
        .cloned()
        .ok_or("版本已失效")?;
    let from = snapshot(s, key, &v)?;
    let root = to.parent().ok_or("目标无效")?;
    if linked(to) || to.is_file() {
        return Err("目标目录不可替换".into());
    }
    fs::create_dir_all(root).map_err(err)?;
    let stage = tempfile::Builder::new()
        .prefix(".shelf-new-")
        .tempdir_in(root)
        .map_err(err)?;
    let new = stage.path().join("incoming");
    clone_dir(&from, &new)?;
    let hash = digest(&new)?;
    let previous = stage.path().join("old");
    let exists = to.exists();
    if exists {
        let check = o["versions"]
            .as_array()
            .and_then(|a| a.iter().find(|v| v["id"] == o["active"]))
            .ok_or("缺少当前版本备份")?;
        if digest(to)? != check["hash"] {
            return Err("文件有新改动，请重新确认".into());
        }
        fs::rename(to, &previous).map_err(err)?;
    }
    let moved = fs::rename(&new, to);
    if let Err(e) = moved {
        if exists && fs::rename(&previous, to).is_err() {
            let backup = stage.keep();
            return Err(format!("目标被占用，已保留原目录 {}", backup.display()));
        }
        return Err(err(e));
    }
    if digest(to).as_deref() != Ok(hash.as_str()) {
        let dir = stage.keep();
        if fs::rename(to, dir.join("failed")).is_ok() && exists {
            let _ = fs::rename(&previous, to);
        }
        return Err(format!("切换校验失败，备份位于 {}", dir.display()));
    }
    if exists
        && digest(&previous).ok()
            != o["versions"]
                .as_array()
                .and_then(|a| a.iter().find(|v| v["id"] == o["active"]))
                .map(|v| txt(v, "hash").to_owned())
    {
        let _ = stage.keep();
    }
    o["active"] = json!(token);
    o["removed"] = json!(false);
    if v["personal"] != true {
        o["baseline"] = json!(hash);
        o["origin"] = v["origin"].clone();
    }
    Ok(())
}
fn diff(a: &Path, b: &Path) -> Res<String> {
    let old = fields(a)?;
    let new = fields(b)?;
    let mut out = String::new();
    let ca = catalog::parse(&file(&a.join("SKILL.md")), a, "全局");
    let cb = catalog::parse(&file(&b.join("SKILL.md")), b, "全局");
    for (cmd, opposite, sign) in [(&ca, &cb, "−"), (&cb, &ca, "+")] {
        for c in cmd["commands"].as_array().unwrap() {
            if let Some(other) = opposite["commands"]
                .as_array()
                .unwrap()
                .iter()
                .find(|x| x["sub"] == c["sub"])
            {
                if sign == "+" && (other["desc"] != c["desc"] || other["hint"] != c["hint"]) {
                    out += &format!("~ 命令 {}\n", txt(c, "call"))
                }
            } else {
                out += &format!("{} 命令 {}\n", sign, txt(c, "call"))
            }
        }
    }
    for (n, h) in &new {
        if old.get(n) != Some(h) {
            out += &format!("{} {}\n", if old.contains_key(n) { "~" } else { "+" }, n);
        }
    }
    for n in old.keys() {
        if !new.contains_key(n) {
            out += &format!("− {n}\n")
        }
    }
    if out.is_empty() {
        return Ok("内容一致".into());
    }
    let patch =
        similar::TextDiff::from_lines(&file(&a.join("SKILL.md")), &file(&b.join("SKILL.md")))
            .unified_diff()
            .context_radius(2)
            .header("当前版本", "目标版本")
            .to_string();
    Ok(format!("{out}\n{patch}"))
}
fn restrict(s: &Store, agent: &str, to: &Path) -> Res<()> {
    let cfg = s.config();
    let roots = catalog::roots(&s.home, &cfg["custom"]);
    if linked(to)
        || !roots.iter().any(|r| {
            r.agent == agent
                && catalog::approved(r, &cfg)
                && matches!(&*r.kind, "local" | "shared" | "custom")
                && Some(r.path.as_path()) == to.parent()
        })
        || roots.iter().any(|r| {
            r.path.starts_with(to)
                || (!catalog::approved(r, &cfg) && Path::new(&norm(to)).starts_with(norm(&r.path)))
        })
        || to
            .file_name()
            .is_some_and(|v| v.to_string_lossy().starts_with('.'))
        || to.starts_with(&s.root)
        || s.root.starts_with(to)
    {
        return Err("仅可操作已启用目录的独立技能".into());
    }
    safe(to.file_name().and_then(|n| n.to_str()).ok_or("路径无效")?)?;
    Ok(())
}
pub fn action(app: &AppHandle, op: &str, p: &Value) -> Res<Value> {
    let s = app.state::<Store>();
    if matches!(op, "export" | "preview" | "restore") {
        return backup(app, op, p);
    }
    let mut sys = s.get("system");
    let cfg = s.config();
    let mut origin = json!({});
    let mut incoming = PathBuf::new();
    let (key, to, agent) = if op == "install" {
        let folder = s.root.join("staging").join(uid(txt(p, "token"))?);
        let info = catalog::read_json(&folder.join("meta.json"));
        let source = &info["entries"][p["index"].as_u64().ok_or("请选择技能")? as usize];
        incoming = PathBuf::from(txt(source, "dir"));
        if !incoming.starts_with(&folder) {
            return Err("安装文件失效".into());
        }
        origin = info["origin"].clone();
        origin["path"] = source["path"].clone();
        let root = catalog::roots(&s.home, &cfg["custom"])
            .into_iter()
            .find(|r| p["agent"] == r.agent && r.kind != "plugin" && r.kind != "builtin")
            .ok_or("请选择目标")?;
        let to = root.path.join(safe(txt(source, "name"))?);
        (hex(norm(&to)), to, root.agent)
    } else {
        let k = txt(p, "id");
        let item = s.item(k).unwrap_or_else(|_| sys[k].clone());
        (
            k.to_owned(),
            PathBuf::from(txt(&item, "path")),
            txt(&item, "agent").to_owned(),
        )
    };
    if hex(norm(&to)) != key {
        return Err("无效的安装位置".into());
    }
    restrict(&s, &agent, &to)?;
    let mut o = sys[&key].clone();
    if !o.is_object() {
        o = json!({"path":to,"agent":agent,"versions":[],"origin":s.item(&key).unwrap_or_default()["origin"]});
    }
    let mut note = "完成";
    let target = txt(p, "version");
    let sel = o["versions"]
        .as_array()
        .and_then(|v| v.iter().find(|v| v["id"] == target))
        .cloned()
        .unwrap_or_default();
    match op {
        "install" => {
            let exists = to.exists();
            if exists && p["replace"] != true {
                return Err("已有同名目录，未写入。请先核对来源。".into());
            }
            if exists
                && (txt(&o["origin"], "repo") != txt(&origin, "repo")
                    || txt(&origin, "repo").is_empty()
                    || txt(&o["origin"], "path").trim_end_matches("/SKILL.md")
                        != txt(&origin, "path"))
            {
                return Err("现有来源不匹配或未知，已跳过".into());
            }
            let modified = exists && preserve(&s, &key, &mut o, &to)?;
            if exists {
                sys[&key] = o.clone();
                s.put("system", &sys)?
            }
            let label = format!(
                "上游 {}",
                txt(&origin, "commit").chars().take(8).collect::<String>()
            );
            let token = save_snapshot(&s, &key, &mut o, &incoming, false, &label, origin.clone())?;
            o["latest"] = origin["commit"].clone();
            if modified {
                note = "上游版本已保存，继续使用个人版"
            } else {
                switch(&s, &key, &mut o, &token, &to)?
            }
        }
        "snapshot" => {
            let or = o["origin"].clone();
            let t = save_snapshot(&s, &key, &mut o, &to, true, txt(p, "label"), or)?;
            if o["active"].is_null() {
                o["active"] = json!(t)
            }
        }
        "switch" => {
            if to.exists() {
                if o["removed"] == true {
                    return Err("位置已有其他内容，请先核对".into());
                }
                preserve(&s, &key, &mut o, &to)?;
                sys[&key] = o.clone();
                s.put("system", &sys)?;
            }
            switch(&s, &key, &mut o, target, &to)?;
            note = "已切换，请重新加载对应 Agent";
        }
        "uninstall" => {
            preserve(&s, &key, &mut o, &to)?;
            sys[&key] = o.clone();
            s.put("system", &sys)?;
            let archived = s.root.join("removed").join(id());
            fs::create_dir_all(archived.parent().unwrap()).map_err(err)?;
            fs::rename(&to, archived).map_err(err)?;
            o["removed"] = json!(true);
            note = "已备份并卸载";
        }
        "diff" => return Ok(json!(diff(&to, &snapshot(&s, &key, &sel)?)?)),
        "rename" => {
            for v in o["versions"].as_array_mut().ok_or("无版本")? {
                if v["id"] == target {
                    v["label"] = p["label"].clone();
                    v["note"] = p["note"].clone()
                }
            }
        }
        "delete" => {
            if target == o["active"] {
                return Err("不能删除当前版本".into());
            }
            let path = snapshot(&s, &key, &sel)?;
            fs::remove_dir_all(path).map_err(err)?;
            o["versions"]
                .as_array_mut()
                .unwrap()
                .retain(|v| v["id"] != target);
        }
        "explore" => {
            let loc = if target.is_empty() {
                to
            } else if sel["personal"] == true {
                snapshot(&s, &key, &sel)?
            } else {
                return Err("请先创建个人副本".into());
            };
            std::process::Command::new("explorer.exe")
                .arg(loc)
                .spawn()
                .map_err(err)?;
            return Ok(Value::Null);
        }
        _ => return Err("未知操作".into()),
    }
    let mut count = 0;
    let active = o["active"].clone();
    let limit = cfg["keep"].as_u64().unwrap_or(5).max(1);
    if let Some(vs) = o["versions"].as_array_mut() {
        vs.retain(|v| {
            if v["personal"] == true || v["id"] == active {
                return true;
            }
            count += 1;
            if count <= limit {
                return true;
            }
            if let Ok(path) = snapshot(&s, &key, v) {
                return fs::remove_dir_all(path).is_err();
            }
            true
        })
    }
    sys[&key] = o;
    s.put("system", &sys)?;
    if ["install", "uninstall", "switch"].contains(&op) {
        catalog::scan(app, false)?;
    }
    Ok(json!(note))
}
fn add_tree(zip: &mut zip::ZipWriter<fs::File>, base: &Path, prefix: &str) -> Res<()> {
    for n in fields(base)?.keys() {
        zip.start_file(format!("{prefix}/{n}"), SimpleFileOptions::default())
            .map_err(err)?;
        std::io::copy(&mut fs::File::open(base.join(n)).map_err(err)?, zip).map_err(err)?;
    }
    Ok(())
}
fn backup(app: &AppHandle, op: &str, p: &Value) -> Res<Value> {
    let s = app.state::<Store>();
    if op == "export" {
        let Some(f) = app
            .dialog()
            .file()
            .set_file_name("SkillShelf.zip")
            .add_filter("ZIP", &["zip"])
            .blocking_save_file()
        else {
            return Ok(Value::Null);
        };
        let path = f.into_path().map_err(err)?;
        let mut cfg = s.config();
        cfg["consent"] = Value::Null;
        let tmp =
            tempfile::NamedTempFile::new_in(path.parent().ok_or("无效的备份路径")?).map_err(err)?;
        let mut zip = zip::ZipWriter::new(tmp.reopen().map_err(err)?);
        let full = p["files"] == true;
        let items = catalog::load(&s.db.lock().unwrap())?;
        let mut sources = json!({});
        for item in items {
            let key = txt(&item, "id");
            sources[key] = json!({"agent":item["agent"],"name":item["name"],"origin":item["origin"],"path":item["path"]});
            if full {
                add_tree(
                    &mut zip,
                    Path::new(txt(&item, "path")),
                    &format!("originals/{key}"),
                )?;
            }
        }
        if full && s.root.join("versions").is_dir() {
            add_tree(&mut zip, &s.root.join("versions"), "versions")?;
        }
        let package = json!({"format":1,"sources":sources,"cfg":cfg,"user":s.get("user"),"history":s.get("system"),"files":full});
        zip.start_file("shelf.json", SimpleFileOptions::default())
            .map_err(err)?;
        zip.write_all(package.to_string().as_bytes()).map_err(err)?;
        zip.finish().map_err(err)?;
        tmp.persist_noclobber(&path).map_err(err)?;
        return Ok(json!(path));
    }
    if op == "preview" {
        let Some(f) = app
            .dialog()
            .file()
            .add_filter("ZIP", &["zip"])
            .blocking_pick_file()
        else {
            return Ok(Value::Null);
        };
        let path = f.into_path().map_err(err)?;
        if fs::metadata(&path).map_err(err)?.len() > 300_000_000 {
            return Err("备份过大".into());
        }
        let token = id();
        let dest = s.root.join("imports").join(&token);
        unpack(&fs::read(path).map_err(err)?, &dest)?;
        let doc: Value =
            serde_json::from_reader(fs::File::open(dest.join("shelf.json")).map_err(err)?)
                .map_err(err)?;
        if doc["format"] != 1 || !doc["user"].is_object() {
            return Err("无法识别备份".into());
        }
        return Ok(
            json!({"token":token,"count":doc["user"].as_object().unwrap().len(),"files":doc["files"],"custom":doc["cfg"]["custom"],"sources":doc["sources"]}),
        );
    }
    let path = s.root.join("imports").join(uid(txt(p, "token"))?);
    let data: Value =
        serde_json::from_reader(fs::File::open(path.join("shelf.json")).map_err(err)?)
            .map_err(err)?;
    if data["format"] != 1 {
        return Err("无法识别备份".into());
    }
    let mut cfg = s.config();
    let mut user = s.get("user");
    let current = catalog::load(&s.db.lock().unwrap())?;
    let mut mapping = BTreeMap::new();
    for (k, v) in data["sources"].as_object().ok_or("缺少来源")? {
        let matches: Vec<_> = current
            .iter()
            .filter(|i| i["name"] == v["name"] && i["agent"] == v["agent"])
            .collect();
        if matches.len() == 1 {
            mapping.insert(k.to_owned(), txt(matches[0], "id").to_owned());
        }
    }
    for (k, v) in data["user"].as_object().ok_or("个人数据不完整")? {
        let mut to = k.clone();
        for (old, new) in &mapping {
            if old.len() == 64 {
                to = to.replace(old, new)
            }
        }
        if !matches!(&*to, "__proto__" | "constructor" | "prototype")
            && (user[&to].is_null() || p["overwrite"] == true)
        {
            user[&to] = v.clone()
        }
    }
    for k in ["theme", "keep", "resource", "keys", "widths"] {
        if data["cfg"].get(k).is_some() {
            cfg[k] = data["cfg"][k].clone()
        }
    }
    cfg["aiMode"] = json!("manual");
    cfg["consent"] = Value::Null;
    let mut profiles = cfg["profiles"].as_array().cloned().unwrap_or_default();
    if let Some(imported) = data["cfg"]["profiles"].as_array() {
        for pr in imported {
            if !pr.is_object()
                || profiles
                    .iter()
                    .any(|v| v["url"] == pr["url"] && v["model"] == pr["model"])
            {
                continue;
            }
            profiles.push(json!({"name":txt(pr,"name"),"url":txt(pr,"url"),"model":txt(pr,"model"),"id":id()}))
        }
    }
    cfg["profiles"] = json!(profiles);
    s.put("cfg", &cfg)?;
    s.put("user", &user)?;
    Ok(json!({"matched":mapping.len(),"folder":path}))
}
