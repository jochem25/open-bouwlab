//! Genereert `schemas/v1/thermal3d-*.schema.json`.
//! Draai vanuit de workspace-root: `cargo run -p thermal3d-core --example gen_thermal3d_schemas`

fn main() {
    for (naam, inhoud) in [
        ("invoer", thermal3d_core::invoer_schema()),
        ("uitvoer", thermal3d_core::uitvoer_schema()),
    ] {
        let pad = format!("schemas/v1/thermal3d-{naam}.schema.json");
        std::fs::write(&pad, &inhoud).expect("schema schrijven");
        println!("Geschreven {pad} ({} bytes)", inhoud.len());
    }
}
