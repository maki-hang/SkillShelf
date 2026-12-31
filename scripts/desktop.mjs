import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import assert from "node:assert/strict";
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const exe = path.resolve("src-tauri/target/release/skillshelf.exe");
await fs.mkdir(".cache", { recursive: true });
const home = await fs.mkdtemp(path.resolve(".cache/check-"));
const save = path.resolve("artifacts");
await fs.mkdir(save, { recursive: true });
async function skill(dir, name, desc, body = "") {
  const folder = path.join(home, dir, name);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(
    path.join(folder, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${desc}\n---\n${body}`,
  );
  return folder;
}
const commands =
  "| Command | Description |\n|---|---|\n| `audit` | Check accessibility |\n| `polish` | Refine the UI |\n| `critique` | Review a design |";
const global = ".agents/skills";
const fixture = await skill(global, "impeccable", "Improve design", commands);
await fs.writeFile(path.join(fixture, "asset.txt"), "original");
await skill(".claude/skills", "impeccable", "Improve design", commands);
await skill("AppData/Local/hermes/skills", "hidden-test", "NEVER-INDEX");
await skill(".codex/skills", "git-commit", "提交代码");
for (const [name, desc] of [
  ["grilling", "Clarify a plan"],
  ["to-spec", "Draft specifications"],
  ["pdf", "Read and create PDFs"],
  ["to-tickets", "Create issues"],
  ["find-skills", "Find a useful skill"],
])
  await skill(global, name, desc);
let child, browser, p, start;
const errors = [];
const requests = [];
const model = http.createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  const messages = JSON.parse(body).messages;
  requests.push(messages);
  const content =
    messages[1].content === "Test"
      ? "OK"
      : JSON.stringify({
          "": {
            title: "模拟需求访谈",
            desc: "测试中文解释",
            scene: "帮助分析项目",
            tags: "验收标签",
            example: "请梳理这个需求",
          },
        });
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
});
await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
const launch = async () => {
  const port = await new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  start = performance.now();
  child = spawn(exe, [], {
    windowsHide: true,
    env: {
      ...process.env,
      SKILLSHELF_TEST_HOME: home,
      WEBVIEW2_USER_DATA_FOLDER: path.join(home, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  child.stderr.on("data", (d) => console.error(d.toString()));
  for (let i = 0; i < 120; i++) {
    if (child.exitCode != null) throw Error("Exited " + child.exitCode);
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 500,
      });
      break;
    } catch {
      await sleep(75);
    }
  }
  assert.ok(browser, "WebView2 connection");
  for (let i = 0; i < 100; i++) {
    p = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((x) => x.url().includes("tauri.localhost"));
    if (p) break;
    await sleep(80);
  }
  assert.ok(p, "main window");
  p.setDefaultTimeout(6500);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") console.log("webview:", m.text().slice(0, 200));
  });
  p.on("dialog", (d) => d.accept());
};
async function stop() {
  await browser?.close().catch(() => {});
  browser = null;
  if (child && child.exitCode === null) {
    child.kill();
    await sleep(500);
  }
}
const act = (a, scope = p) => scope.locator(`[data-a="${a}"]`).first().click();
const shot = async (name) => {
  await sleep(300);
  await p.screenshot({ path: path.join(save, name + ".png") });
};
const tab = async (k) => p.locator(`[data-a="tab"][data-k="${k}"]`).click();
const search = async (q) => {
  await p.locator("#search").fill(q);
  await sleep(180);
};
try {
  await launch();
  await p.locator("#setupSources").waitFor();
  await shot("setup");
  await p.locator('[data-source="Hermes"]').uncheck();
  await act("begin");
  await p.locator(".item").first().waitFor();
  await search("优化界面");
  await p.locator(".cmd").first().waitFor();
  assert.ok((await p.locator("article").innerText()).includes("polish"));
  await shot("library");
  await p
    .locator("[data-a=source][data-k]")
    .filter({ hasText: "全局" })
    .first()
    .click();
  await p.locator("#host").selectOption("Codex");
  await sleep(300);
  const audit = p.locator("section.cmd").filter({ hasText: "audit" }).first();
  assert.match(await audit.innerText(), /\$impeccable audit/);
  await act("copy", audit);
  await search("");
  await p.locator("#search").press("Control+v");
  assert.equal(await p.locator("#search").inputValue(), "$impeccable audit");
  await search("优化界面");
  await p.locator("#host").selectOption("Claude Code");
  await sleep(300);
  assert.match(await audit.innerText(), /\/impeccable audit/);
  await act("copy", audit);
  await search("");
  await p.locator("#search").press("Control+v");
  assert.equal(await p.locator("#search").inputValue(), "/impeccable audit");
  console.log("PASS offline search and cross-agent clipboard");
  await search("hidden-test");
  assert.equal(await p.locator(".item").count(), 0);
  await search("需求不明确");
  await p.locator(".cmd").first().waitFor();
  await act("star", p.locator(".cmd").first());
  await tab("notes");
  await p.fill("#memo", "项目启动前必看");
  await act("saveNote");
  await sleep(200);
  await search("项目启动前必看");
  assert.match(await p.locator("article").innerText(), /grilling/);
  await act("quick");
  await sleep(1000);
  const quick = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((w) => w.url().includes("quick"));
  if (quick) {
    await quick.fill("#search", "polish");
    await quick.waitForSelector(".qrow");
    await quick.screenshot({ path: path.join(save, "quick.png") });
    await quick.keyboard.press("Escape");
  }
  console.log(
    "PASS exclusions, notes, favorites. Quick window verified:",
    !!quick,
  );
  await search("impeccable");
  await p.locator("[data-a=source]").filter({ hasText: "全局" }).click();
  await tab("versions");
  await act("snapshot");
  await p.fill("#label", "快照 A");
  await act("make");
  await p.locator(".version").first().waitFor();
  await fs.writeFile(path.join(fixture, "asset.txt"), "modified");
  await act("snapshot");
  await p.fill("#label", "快照 B");
  await act("make");
  await p.locator(".version").nth(1).waitFor();
  await act("switch", p.locator(".version").filter({ hasText: "快照 B" }));
  await p.click("#confirmDialog [value=no]");
  await sleep(250);
  assert.equal(
    await fs.readFile(path.join(fixture, "asset.txt"), "utf8"),
    "modified",
  );
  assert.ok(
    (
      await p.locator(".version").filter({ hasText: "快照 A" }).innerText()
    ).includes("使用中"),
  );
  console.log("PASS cancelled switch did not touch files");
  await act("switch", p.locator(".version").filter({ hasText: "快照 B" }));
  await p.click("#confirmDialog [value=yes]");
  await sleep(900);
  await act("switch", p.locator(".version").filter({ hasText: "快照 A" }));
  await p.click("#confirmDialog [value=yes]");
  await sleep(1000);
  assert.equal(
    await fs.readFile(path.join(fixture, "asset.txt"), "utf8"),
    "original",
  );
  await act("switch", p.locator(".version").filter({ hasText: "快照 B" }));
  await p.click("#confirmDialog [value=yes]");
  await sleep(800);
  assert.equal(
    await fs.readFile(path.join(fixture, "asset.txt"), "utf8"),
    "modified",
  );
  console.log("PASS whole directory switch");
  await shot("versions");
  await stop();
  await launch();
  await p.locator(".item").first().waitFor();
  console.log(
    "Restart (CDP attached incl. harness overhead)",
    Math.round(performance.now() - start),
    "ms",
  );
  await act("scan");
  await sleep(1300);
  await search("hidden-test");
  assert.equal(await p.locator(".item").count(), 0);
  await search("项目启动前必看");
  assert.match(await p.locator("article").innerText(), /grilling/);
  await search("");
  await shot("main");
  console.log("PASS persistence and rescan");
  await act("ai");
  await p.fill("#profileName", "Local fixture");
  await p.fill("#base", "http://127.0.0.1:" + model.address().port + "/v1");
  await p.fill("#model", "offline");
  await p.fill("#key", "test-only-synthetic");
  await act("saveProfile");
  await p.waitForSelector("#modal", { state: "hidden" });
  await search("grilling");
  await act("analyze");
  await p.click("#confirmDialog [value=no]");
  assert.equal(requests.length, 0);
  await act("analyze");
  await p.click("#confirmDialog [value=yes]");
  await p.getByText("模拟需求访谈", { exact: true }).first().waitFor();
  assert.equal(requests.length, 1);
  assert.ok(!JSON.stringify(requests).includes("项目启动前必看"));
  await act("ai");
  await act("removeProfile");
  await p.click("#confirmDialog [value=yes]");
  await p.waitForSelector("[data-a=removeProfile]", { state: "detached" });
  await act("close");
  console.log("PASS AI credentials, cancellation, local mock, notes excluded");
  await skill(global, "watch-new", "变化监听");
  await sleep(1600);
  await search("watch-new");
  await p.locator(".item").first().waitFor();
  assert.match(await p.locator("article").innerText(), /watch-new/);
  console.log("PASS live indexing");
  await search("impeccable");
  await p.locator("[data-a=source]").filter({ hasText: "全局" }).click();
  await tab("versions");
  await act("uninstall");
  await p.click("#confirmDialog [value=yes]");
  await sleep(1000);
  await assert.rejects(fs.stat(fixture));
  await act("updates");
  await act("recover");
  await p.click("#confirmDialog [value=yes]");
  await sleep(1000);
  assert.equal(
    await fs.readFile(path.join(fixture, "asset.txt"), "utf8"),
    "modified",
  );
  console.log("PASS isolated uninstall and restore");
  if (process.env.SKILLSHELF_GITHUB_TEST === "1") {
    await act("install");
    await p.fill(
      "#repo",
      "https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling",
    );
    await act("fetchRepo");
    await Promise.race([
      p.locator("#entry0").waitFor({ timeout: 80000 }),
      p
        .locator("#toast.error")
        .waitFor({ timeout: 80000 })
        .then(async () => {
          throw Error(await p.locator("#toast").innerText());
        }),
    ]);
    await p.locator(".target").first().uncheck();
    await p.locator('.target[value="Codex"]').check();
    await act("installNow");
    await p.click("#confirmDialog [value=yes]");
    await p.getByText("安装结果", { exact: true }).waitFor();
    const md = await fs.readFile(
      path.join(home, ".codex", "skills", "grilling", "SKILL.md"),
      "utf8",
    );
    assert.match(md, /grilling/);
    console.log("PASS public GitHub install into isolated Codex directory");
  }
  assert.deepEqual(errors, []);
} catch (x) {
  if (p && !p.isClosed()) {
    console.log((await p.locator("body").innerText()).slice(-450));
    await shot("failure").catch(() => {});
  }
  console.error(errors);
  throw x;
} finally {
  model.close();
  await stop();
}
