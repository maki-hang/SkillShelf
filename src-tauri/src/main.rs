#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
mod catalog;
mod manage;
mod online;
type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn txt<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
struct Store {
    home: PathBuf,
    root: PathBuf,
    db: Mutex<Connection>,
    scanning: Mutex<()>,
    ops: Mutex<()>,
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
    pending: AtomicBool,
    epoch: AtomicU64,
    quick: AtomicU64,
    shortcut: Mutex<String>,
    testing: bool,
}
impl Store {
    fn get(&self, k: &str) -> Value {
        let db = self.db.lock().unwrap();
        db.query_row("SELECT v FROM config WHERE k=?1", [k], |r| {
            r.get::<_, String>(0)
        })
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}))
    }
    fn config(&self) -> Value {
        self.get("cfg")
    }
    fn put(&self, key: &str, val: &Value) -> Res<()> {
        self.db
            .lock()
            .unwrap()
            .execute(
                "INSERT OR REPLACE INTO config VALUES(?1,?2)",
                [key, &val.to_string()],
            )
            .map_err(err)?;
        Ok(())
    }
    fn item(&self, key: &str) -> Res<Value> {
        let raw: String = self
            .db
            .lock()
            .unwrap()
            .query_row("SELECT item FROM library WHERE id=?1", [key], |r| r.get(0))
            .map_err(|_| "技能已失效，请重新扫描")?;
        serde_json::from_str(&raw).map_err(err)
    }
}
fn open(app: &AppHandle, quick: bool) -> Res<()> {
    let s = app.state::<Store>();
    let cfg = s.config();
    let quick = quick && cfg["enabled"].is_array();
    let label = if quick { "quick" } else { "main" };
    if quick {
        s.quick.fetch_add(1, Ordering::SeqCst);
    }
    if let Some(w) = app.get_webview_window(label) {
        w.show().map_err(err)?;
        let _ = w.unminimize();
        w.set_focus().map_err(err)?;
        let _ = w.emit("focus-input", ());
        return Ok(());
    }
    let url = if quick {
        "index.html?quick"
    } else {
        "index.html"
    };
    let mut b = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .title(if quick {
            "SkillShelf 快捷搜索"
        } else {
            "SkillShelf · 技能书架"
        })
        .visible(false)
        .center();
    if quick {
        b = b
            .inner_size(694., 460.)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .decorations(false);
    } else {
        b = b.inner_size(1180., 778.).min_inner_size(940., 610.);
    }
    let w = b.build().map_err(err)?;
    if !quick {
        let pos = s.get("bounds");
        if let (Some(x), Some(y), Some(width), Some(height)) = (
            pos["x"].as_i64(),
            pos["y"].as_i64(),
            pos["w"].as_u64(),
            pos["h"].as_u64(),
        ) {
            if w.available_monitors().unwrap_or_default().iter().any(|m| {
                let (a, b) = (m.position(), m.size());
                x >= a.x as i64 - 80
                    && y >= a.y as i64 - 10
                    && x + 150 < (a.x as i64 + b.width as i64)
                    && y + 80 < (a.y as i64 + b.height as i64)
            }) {
                let _ = w.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
                let _ = w.set_size(tauri::PhysicalSize::new(width as u32, height as u32));
            }
        }
    }
    let win = w.clone();
    w.on_window_event(move |evt| {
        if let tauri::WindowEvent::CloseRequested { .. } = evt {
            if !quick
                && !win.is_maximized().unwrap_or(false)
                && !win.is_minimized().unwrap_or(false)
            {
                if let (Ok(p), Ok(d)) = (win.outer_position(), win.inner_size()) {
                    let _ = win
                        .state::<Store>()
                        .put("bounds", &json!({"x":p.x,"y":p.y,"w":d.width,"h":d.height}));
                }
            }
        }
    });
    w.show().map_err(err)?;
    let _ = w.set_focus();
    Ok(())
}
fn hide(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("quick") {
        let _ = w.hide();
        let s = app.state::<Store>();
        let n = s.quick.fetch_add(1, Ordering::SeqCst) + 1;
        let mode = s.config()["resource"].as_str().unwrap_or("auto").to_owned();
        if mode == "fast" {
            return;
        }
        let a = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(if mode == "low" {
                100
            } else {
                300000
            }));
            if a.state::<Store>().quick.load(Ordering::SeqCst) == n
                && !w.is_visible().unwrap_or(false)
            {
                let _ = w.destroy();
            }
        });
    }
}
fn hotkey(app: &AppHandle, key: &str) -> Res<()> {
    let s = app.state::<Store>();
    let mut prev = s.shortcut.lock().unwrap();
    if *prev == key {
        return Ok(());
    }
    app.global_shortcut()
        .register(key)
        .map_err(|e| format!("快捷键不可用，请修改组合键 · {e}"))?;
    if !prev.is_empty() {
        let _ = app.global_shortcut().unregister(prev.as_str());
    }
    *prev = key.to_string();
    Ok(())
}
fn update_cfg(app: &AppHandle, patch: &Value) -> Res<Value> {
    let s = app.state::<Store>();
    let mut cfg = s.config();
    let scope = patch.get("enabled").is_some() || patch.get("custom").is_some();
    if let Some(k) = patch["shortcut"].as_str() {
        hotkey(app, k)?
    }
    if let Some(on) = patch["autostart"].as_bool() {
        if !s.testing {
            let a = app.autolaunch();
            if on { a.enable() } else { a.disable() }.map_err(err)?
        }
    }
    if scope {
        s.epoch.fetch_add(1, Ordering::SeqCst);
    }
    let _guard = if scope {
        Some(s.scanning.lock().map_err(err)?)
    } else {
        None
    };
    if scope {
        s.watcher.lock().unwrap().take();
    }
    for (k, v) in patch.as_object().ok_or("配置无效")? {
        cfg[k] = v.clone()
    }
    s.put("cfg", &cfg)?;
    if scope {
        s.db.lock()
            .unwrap()
            .execute_batch("BEGIN;DELETE FROM library;DELETE FROM terms;COMMIT;")
            .map_err(err)?;
    }
    let _ = app.emit("refresh", ());
    Ok(cfg)
}
fn local(app: &AppHandle, op: &str, p: &Value) -> Res<Value> {
    let s = app.state::<Store>();
    let key = txt(p, "id");
    Ok(match op {
        "state" => {
            let cfg = s.config();
            let sources = catalog::roots(&s.home, &cfg["custom"]);
            let items = if cfg["enabled"].is_array() {
                catalog::load(&s.db.lock().unwrap())?
            } else {
                vec![]
            };
            json!({"cfg":cfg,"items":items,"sources":sources,"user":s.get("user"),"shortcut":*s.shortcut.lock().unwrap(),"system":s.get("system")})
        }
        "scan" => catalog::scan(app, p["force"] == true)?,
        "docs" => {
            let docs: String =
                s.db.lock()
                    .unwrap()
                    .query_row("SELECT docs FROM library WHERE id=?1", [key], |r| r.get(0))
                    .map_err(err)?;
            serde_json::from_str(&docs).map_err(err)?
        }
        "search" => json!(catalog::search(&s.db.lock().unwrap(), txt(p, "q"))?),
        "copy" => {
            app.clipboard().write_text(txt(p, "text")).map_err(err)?;
            json!(true)
        }
        "user" => {
            let _guard = s.ops.lock().map_err(err)?;
            let mut u = s.get("user");
            for (k, v) in p.as_object().ok_or("无效数据")? {
                if v.is_null() {
                    u.as_object_mut().unwrap().remove(k);
                } else {
                    u[k] = v.clone()
                }
            }
            s.put("user", &u)?;
            let _ = app.emit("personal", &u);
            u
        }
        "config" => update_cfg(app, p)?,
        "folder" => {
            let f = app.dialog().file().blocking_pick_folder();
            json!(f.and_then(|p| p.into_path().ok()))
        }
        "hide" => {
            hide(app);
            Value::Null
        }
        "open" => {
            if !key.is_empty() {
                s.put("focus", &json!(key))?;
            }
            open(app, p["quick"] == true)?;
            if !key.is_empty() {
                let _ = app.emit_to("main", "locate", key);
            }
            Value::Null
        }
        "focus" => {
            let v = s.get("focus");
            s.put("focus", &Value::Null)?;
            v
        }
        "exit" => {
            app.exit(0);
            Value::Null
        }
        "credential" => online::credential(p)?,
        _ => {
            let _lock = s.ops.lock().map_err(err)?;
            manage::action(app, op, p)?
        }
    })
}
#[tauri::command]
async fn call(app: AppHandle, op: String, p: Value) -> Res<Value> {
    if ["ai", "github", "updates"].contains(&op.as_str()) {
        return online::remote(&app, &op, &p).await;
    }
    tauri::async_runtime::spawn_blocking(move || local(&app, &op, &p))
        .await
        .map_err(err)?
}
fn main() {
    let test = std::env::var_os("SKILLSHELF_TEST_HOME").map(PathBuf::from);
    let mut b = tauri::Builder::default();
    if test.is_none() {
        b = b.plugin(tauri_plugin_single_instance::init(|a, _, _| {
            let _ = open(a, false);
        }));
    }
    b.plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--tray"])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        if app
                            .get_webview_window("quick")
                            .is_some_and(|w| w.is_visible().unwrap_or(false))
                        {
                            hide(app)
                        } else {
                            let _ = open(app, true);
                        }
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![call])
        .setup(move |app| {
            let home = test.clone().or_else(dirs::home_dir).ok_or("home")?;
            let root = if test.is_some() {
                home.join("data")
            } else {
                app.path().app_local_data_dir()?
            };
            fs::create_dir_all(&root)?;
            let db = Connection::open(root.join("shelf.sqlite3"))?;
            catalog::schema(&db)?;
            app.manage(Store {
                home,
                root,
                db: Mutex::new(db),
                scanning: Mutex::new(()),
                ops: Mutex::new(()),
                watcher: Mutex::new(None),
                pending: AtomicBool::new(false),
                epoch: AtomicU64::new(0),
                quick: AtomicU64::new(0),
                shortcut: Mutex::new(String::new()),
                testing: test.is_some(),
            });
            let cfg = app.state::<Store>().config();
            let _ = hotkey(
                app.handle(),
                cfg["shortcut"].as_str().unwrap_or("Alt+Space"),
            );
            let mut entries = Vec::new();
            for (id, text) in [
                ("quick", "快捷搜索"),
                ("main", "管理技能"),
                ("scan", "重新扫描"),
                ("exit", "退出 SkillShelf"),
            ] {
                entries.push(MenuItem::with_id(app, id, text, true, None::<&str>)?)
            }
            let menu = Menu::new(app)?;
            for item in &entries {
                menu.append(item)?
            }
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("SkillShelf · 技能书架")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|a, e| match e.id.as_ref() {
                    "exit" => a.exit(0),
                    "scan" => {
                        let app = a.clone();
                        std::thread::spawn(move || {
                            let _ = catalog::scan(&app, true);
                        });
                    }
                    other => {
                        let _ = open(a, other == "quick");
                    }
                })
                .on_tray_icon_event(|t, e| {
                    if matches!(
                        e,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        let _ = open(t.app_handle(), false);
                    }
                })
                .build(app)?;
            if !std::env::args().any(|x| x == "--tray") || !cfg["enabled"].is_array() {
                open(app.handle(), false)?
            }
            if cfg["enabled"].is_array() {
                let a = app.handle().clone();
                std::thread::spawn(move || {
                    let _ = catalog::scan(&a, false);
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("SkillShelf")
        .run(|_, event| {
            if let tauri::RunEvent::ExitRequested {
                api, code: None, ..
            } = event
            {
                api.prevent_exit()
            }
        });
}
