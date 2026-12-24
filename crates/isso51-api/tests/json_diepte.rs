//! Regressie: diep geneste JSON mag de server niet laten omvallen (RUSTSEC-2026-0650,
//! serde_json < 1.0.157). Route: `POST /import/beng` leest de body als `Value`.
use serde_json::Value;

fn nested(depth: usize) -> String {
    let mut s = String::with_capacity(depth * 2);
    for _ in 0..depth { s.push('['); }
    for _ in 0..depth { s.push(']'); }
    s
}

#[test]
fn value_from_str_diepte_1000() {
    let r = serde_json::from_str::<Value>(&nested(1000));
    eprintln!("diepte 1000: {:?}", r.as_ref().err().map(|e| e.to_string()));
    assert!(r.is_err(), "verwacht RecursionLimitExceeded bij 1000 (limiet 128)");
}

#[test]
fn value_from_str_diepte_1_000_000_in_2mb_thread() {
    // Tokio blocking threads en de testrunner hebben ~2 MB stack.
    let h = std::thread::Builder::new()
        .stack_size(2 * 1024 * 1024)
        .spawn(|| serde_json::from_str::<Value>(&nested(1_000_000)).is_err())
        .unwrap();
    let ok = h.join().expect("thread paniekte of overflowde");
    assert!(ok);
}

#[test]
fn value_from_slice_objecten_diepte_100_000() {
    let depth = 100_000usize;
    let mut s = String::new();
    for _ in 0..depth { s.push_str("{\"a\":"); }
    s.push('1');
    for _ in 0..depth { s.push('}'); }
    let h = std::thread::Builder::new()
        .stack_size(2 * 1024 * 1024)
        .spawn(move || serde_json::from_slice::<Value>(s.as_bytes()).is_err())
        .unwrap();
    assert!(h.join().expect("overflow"));
}

fn rawvalue_payload(layers: usize) -> String {
    let mut nested = "1".to_string();
    for _ in 0..layers {
        let text = format!("{}{nested}{}", "[".repeat(120), "]".repeat(120))
            .replace('\\', "\\u005c")
            .replace('"', "\\u0022");
        nested = format!(r#"{{"$serde_json::private::RawValue":"{text}"}}"#);
    }
    nested
}

#[test]
fn rawvalue_advisory_payload_400_lagen_2mb_thread() {
    let h = std::thread::Builder::new()
        .stack_size(2 * 1024 * 1024)
        .spawn(|| serde_json::from_str::<Value>(&rawvalue_payload(400)).is_err())
        .unwrap();
    let r = h.join();
    eprintln!("rawvalue 400 lagen: join={:?}", r.as_ref().map(|b| *b));
    assert!(r.is_ok());
}
