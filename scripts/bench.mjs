// The same release build as the user, with an isolated library of 10,000 commands.
import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import net from "node:net";
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const root = await fs.mkdtemp(path.resolve(".cache/bench-"));
const exe = path.resolve("src-tauri/target/release/skillshelf.exe");
const lib = path.join(root, ".agents", "skills");
for (let n = 0; n < 100; n++) {
  const name = "demo-" + String(n).padStart(3, "0"),
    folder = path.join(lib, name);
  const data = Array.from(
    { length: 100 },
    (_, i) => "| cmd-" + n + "-" + i + " | 设计工具 " + n + " " + i + " |",
  ).join("\n");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(
    path.join(folder, "SKILL.md"),
    "---\nname: " +
      name +
      "\ndescription: 界面检查工具\n---\n| Command | Description |\n|---|---|\n" +
      data,
  );
}
const port = await new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, "127.0.0.1", () => {
    const p = s.address().port;
    s.close(() => resolve(p));
  });
});
const env = {
  ...process.env,
  SKILLSHELF_TEST_HOME: root,
  WEBVIEW2_USER_DATA_FOLDER: path.join(root, "webview"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
};
let child, browser, page;
const metrics = {};
const start = async () => {
  const t = performance.now();
  child = spawn(exe, [], { env, windowsHide: true });
  for (let i = 0; i < 120; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 400,
      });
      break;
    } catch {
      await sleep(40);
    }
  }
  for (let i = 0; i < 120; i++) {
    page = browser.contexts().flatMap((c) => c.pages())[0];
    if (page) break;
    await sleep(40);
  }
  page.setDefaultTimeout(20000);
  return t;
};
function usage() {
  const cmd = `$procs=Get-CimInstance Win32_Process; $ids=@(${child.pid}); for($i=0;$i -lt 5;$i++){$ids+=@($procs | Where-Object { $ids -contains $_.ParentProcessId } | Select-Object -ExpandProperty ProcessId)}; $stats=Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess }; [pscustomobject]@{mb=[math]::Round(($stats | Measure-Object -Property WorkingSetPrivate -Sum).Sum/1MB,1);processes=@($stats).Count;cpu=(Get-Process -Id ${child.pid}).CPU;cores=[Environment]::ProcessorCount} | ConvertTo-Json -Compress`;
  return JSON.parse(
    execFileSync("powershell.exe", ["-NoProfile", "-Command", cmd], {
      encoding: "utf8",
      windowsHide: true,
    }),
  );
}
async function stop() {
  await browser?.close().catch(() => {});
  browser = null;
  child?.kill();
  await sleep(600);
}
try {
  await start();
  await page.waitForSelector("#setupSources");
  const t = performance.now();
  await page.locator("[data-a=begin]").click();
  await page.waitForSelector(".item");
  metrics.firstIndex = Math.round(performance.now() - t);
  await stop();
  const t1 = await start();
  await page.waitForSelector(".item");
  metrics.startWithHarness = Math.round(performance.now() - t1);
  await sleep(1400);
  metrics.main = usage();
  await page.locator("[data-a=quick]").click();
  for (
    let i = 0;
    i < 60 &&
    !browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((w) => w.url().includes("quick"));
    i++
  )
    await sleep(50);
  const panel = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((w) => w.url().includes("quick"));
  await panel.waitForSelector(".qrow");
  metrics.search = await panel.evaluate(async () => {
    const el = document.querySelector("#search");
    const times = [];
    for (let i = 0; i < 5; i++)
      for (const q of ["cmd-27-1", "界面", "jm", "dm04", "cmd"]) {
        const now = performance.now();
        el.value = q;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        const n = document.querySelectorAll(".qrow").length;
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        if (!n) throw Error("Missing result for " + q);
        times.push([q, Math.round(performance.now() - now), n]);
      }
    return times;
  });
  await panel.keyboard.press("Escape");
  await sleep(300);
  metrics.hot = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    await page.evaluate(() => document.querySelector("[data-a=quick]").click());
    await panel.waitForFunction(
      () => document.hasFocus() && document.activeElement.id === "search",
      null,
      { timeout: 3000 },
    );
    metrics.hot.push(Math.round(performance.now() - t));
    await panel.keyboard.press("Escape");
    await sleep(250);
  }
  console.log(JSON.stringify(metrics));
  await page.locator("[data-a=settings]").click();
  await page.selectOption("#resource", "low");
  await page.locator("[data-a=prefs]").click();
  await sleep(500);
  await page.locator("[data-a=quick]").click();
  await sleep(400);
  await panel.keyboard.press("Escape");
  await sleep(600);
  await page.close({ runBeforeUnload: true });
  await sleep(4200);
  metrics.tray = usage();
  console.log("tray private working set", metrics.tray);
  await sleep(60000);
  const after = usage();
  metrics.cpu = ((after.cpu - metrics.tray.cpu) * 100) / 60 / after.cores;
  console.log("idle CPU", metrics.cpu);
} finally {
  await fs.writeFile(
    "artifacts/benchmark.json",
    JSON.stringify(metrics, null, 2),
  );
  await stop();
}
