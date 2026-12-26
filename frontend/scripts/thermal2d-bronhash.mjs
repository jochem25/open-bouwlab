/** Hash van de Rust-bronnen van de 2D-rekenkern, los van CRLF/LF. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function bronHash(root) {
  const hash = createHash("sha256");
  for (const crate of ["crates/thermal2d-core", "crates/thermal2d-wasm"]) {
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
