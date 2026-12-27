#!/usr/bin/env node
/**
 * Bouwt crates/thermal3d-wasm naar frontend/src/wasm/thermal3d.wasm.
 *
 * Zelfde opzet als build-thermal2d-wasm.mjs: de .wasm staat in git, zodat de
 * Docker-, installer- en frontendbouw geen Rust-wasm-toolchain nodig hebben.
 * `thermal3d.bron.json` bewaart de hash van de Rust-bronnen;
 * `src/lib/thermal3d.test.ts` faalt als die niet meer klopt.
 *
 * Nodig: `rustup target add wasm32-unknown-unknown`.
 * Gebruik: npm run build:thermal3d
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { bronHash3d } from "./thermal3d-bronhash.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const doel = resolve(root, "frontend/src/wasm");
const targetDir = process.env.CARGO_TARGET_DIR ?? resolve(root, "target");

execFileSync(
  "cargo",
  ["build", "--release", "-p", "thermal3d-wasm", "--target", "wasm32-unknown-unknown", "--target-dir", targetDir],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      CARGO_PROFILE_RELEASE_LTO: "true",
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "1",
      CARGO_PROFILE_RELEASE_PANIC: "abort",
      CARGO_PROFILE_RELEASE_STRIP: "true",
      // Geen lokale paden (gebruikersnaam) in de binary van een publieke repo.
      RUSTFLAGS: `--remap-path-prefix=${root}=. --remap-path-prefix=${process.env.CARGO_HOME ?? resolve(process.env.USERPROFILE ?? process.env.HOME ?? "", ".cargo")}=cargo`,
    },
  },
);

mkdirSync(doel, { recursive: true });
const wasm = resolve(doel, "thermal3d.wasm");
copyFileSync(resolve(targetDir, "wasm32-unknown-unknown/release/thermal3d_wasm.wasm"), wasm);
writeFileSync(resolve(doel, "thermal3d.bron.json"), `${JSON.stringify({ sha256: bronHash3d(root) }, null, 2)}\n`);
console.log(`Geschreven ${wasm} (${statSync(wasm).size} bytes)`);
