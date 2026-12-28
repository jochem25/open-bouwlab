/** Hash van de Rust-bronnen van de 3D-rekenkern, los van CRLF/LF (zelfde opzet als thermal2d-bronhash.mjs). */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function bronHash3d(root) {
  const hash = createHash("sha256");
  // thermal2d-core hoort erbij: de 2D-snede (bereken_rooster) zit in de 3D-wasm.
  for (const crate of ["crates/thermal2d-core", "crates/thermal3d-core", "crates/thermal3d-wasm"]) {
    const bronnen = readdirSync(resolve(root, crate, "src"))
      .sort()
      .map((naam) => `${crate}/src/${naam}`);
    for (const pad of [`${crate}/Cargo.toml`, ...bronnen]) {
      hash.update(`${pad}\n`);
      hash.update(readFileSync(resolve(root, pad), "utf8").replaceAll("\r\n", "\n"));
    }
  }
  return hash.digest("hex");
}
