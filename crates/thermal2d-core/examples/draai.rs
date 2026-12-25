//! Rekent een invoerbestand door en schrijft de uitvoer als JSON naar stdout.
//!
//! Gebruik: `cargo run -p thermal2d-core --release --example draai -- pad/naar/input.json`
use std::{env, fs, process::ExitCode};

fn main() -> ExitCode {
    let Some(pad) = env::args().nth(1) else {
        eprintln!("gebruik: draai <input.json>");
        return ExitCode::FAILURE;
    };
    let tekst = match fs::read_to_string(&pad) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("{pad}: {e}");
            return ExitCode::FAILURE;
        }
    };
    let invoer: thermal2d_core::Invoer = match serde_json::from_str(&tekst) {
        Ok(i) => i,
        Err(e) => {
            eprintln!("{pad}: ongeldige invoer: {e}");
            return ExitCode::FAILURE;
        }
    };
    match thermal2d_core::bereken(&invoer) {
        Ok(uit) => {
            println!("{}", serde_json::to_string_pretty(&uit).expect("uitvoer serialiseert"));
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("fout: {e}");
            ExitCode::FAILURE
        }
    }
}
