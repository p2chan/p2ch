import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = import.meta.dirname;
const cargoHome = process.env.CARGO_HOME || join(homedir(), ".cargo");
const rustupHome = process.env.RUSTUP_HOME || join(homedir(), ".rustup");
const remap = [[cargoHome, "/cargo"], [rustupHome, "/rustup"], [root, "/build"]];

execFileSync(join(cargoHome, "bin", "cargo"), ["build", "--release", "--locked", "--target", "wasm32-unknown-unknown"], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    CARGO_ENCODED_RUSTFLAGS: remap.map(([from, to]) => `--remap-path-prefix=${from}=${to}`).join("\x1f"),
  },
});

const wasm = join(root, "target/wasm32-unknown-unknown/release/p2ch_contract.wasm");
if (readFileSync(wasm).includes(homedir())) throw new Error("В wasm попал путь к домашней папке, адрес контракта будет зависеть от машины");
copyFileSync(wasm, join(root, "../web/src/contract.wasm"));
