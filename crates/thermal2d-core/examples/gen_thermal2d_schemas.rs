//! Genereert `schemas/v1/thermal2d-*.schema.json`.
//! Draai vanuit de workspace-root: `cargo run -p thermal2d-core --example gen_thermal2d_schemas`

fn main() {
    for (naam, inhoud) in [
        ("invoer", thermal2d_core::invoer_schema()),
        ("uitvoer", thermal2d_core::uitvoer_schema()),
    ] {
        let pad = format!("schemas/v1/thermal2d-{naam}.schema.json");
        std::fs::write(&pad, &inhoud).expect("schema schrijven");
        println!("Geschreven {pad} ({} bytes)", inhoud.len());
    }
}
