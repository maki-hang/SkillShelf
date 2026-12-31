const fs = require("fs"),
  path = require("path"),
  cp = require("child_process");
const root = path.resolve(__dirname, "..");
const env = Object.fromEntries(
  Object.entries(process.env).map(([k, v]) => [k.toUpperCase(), v]),
);
const local = env.SKILLSHELF_TOOLS || path.resolve(root, "../deskmate/.cache");
const has = (name) => fs.existsSync(path.join(local, name));
if (has("cargo/bin/cargo.exe") && has("rustup/toolchains")) {
  env.RUSTUP_HOME = path.join(local, "rustup");
  env.CARGO_HOME = path.join(root, ".cache/cargo");
  env.PATH = path.join(local, "cargo/bin") + ";" + env.PATH;
}
const vc = "buildtools/VC/Auxiliary/Build/vcvars64.bat";
if (has(vc)) {
  const lines = cp.execFileSync(
    env.COMSPEC,
    ["/d", "/s", "/c", 'call "' + path.join(local, vc) + '" >nul && set'],
    {
      encoding: "utf8",
      windowsHide: true,
      windowsVerbatimArguments: true,
      env,
    },
  );
  for (const line of lines.split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0) env[line.slice(0, i).toUpperCase()] = line.slice(i + 1);
  }
}
env.TEMP = env.TMP = path.join(root, ".cache/tmp");
fs.mkdirSync(env.TEMP, { recursive: true });
const [mode, ...args] = process.argv.slice(2);
const cli = ["build", "dev", "bundle"].includes(mode);
const result = cp.spawnSync(
  cli ? process.execPath : "cargo.exe",
  cli
    ? [require.resolve("@tauri-apps/cli/tauri.js"), mode, ...args]
    : [mode, ...args],
  {
    env,
    cwd: cli ? root : path.join(root, "src-tauri"),
    windowsHide: true,
    stdio: "inherit",
  },
);
if (result.error) console.error(result.error);
process.exitCode = result.status ?? 1;
