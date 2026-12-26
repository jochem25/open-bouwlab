//! WASM-schil om `thermal2d-core` met een kale C-ABI (geen wasm-bindgen).
//!
//! Protocol (zie `frontend/src/lib/thermal2d.ts`):
//! 1. `t2d_reserveer(len)` geeft een buffer; de aanroeper schrijft er UTF-8 JSON in;
//! 2. `t2d_bereken(ptr, len)` neemt die buffer over en geeft `(ptr << 32) | len`
//!    van het antwoord: `{"ok": Uitvoer}` of `{"fout": "melding"}`;
//! 3. de aanroeper leest het antwoord en geeft het vrij met `t2d_vrij(ptr, len)`.
//!
//! Alleen op wasm32: daar is een pointer 32 bits en past hij in de u64.
#![cfg(target_arch = "wasm32")]

fn antwoord(json: &[u8]) -> String {
    let resultaat = std::str::from_utf8(json)
        .map_err(|e| e.to_string())
        .and_then(|s| thermal2d_core::bereken_from_json(s).map_err(|e| e.to_string()));
    match resultaat {
        Ok(uitvoer) => format!("{{\"ok\":{uitvoer}}}"),
        Err(melding) => serde_json::json!({ "fout": melding }).to_string(),
    }
}

#[no_mangle]
pub extern "C" fn t2d_reserveer(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` en `len` komen van `t2d_reserveer` of `t2d_bereken` en worden hierna
/// niet meer gebruikt.
#[no_mangle]
pub unsafe extern "C" fn t2d_vrij(ptr: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
}

/// # Safety
/// `ptr` en `len` komen van `t2d_reserveer`; de buffer gaat over naar deze functie.
#[no_mangle]
pub unsafe extern "C" fn t2d_bereken(ptr: *mut u8, len: usize) -> u64 {
    let json = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    let uit = antwoord(&json).into_bytes().into_boxed_slice();
    let uit_len = uit.len() as u64;
    let uit_ptr = Box::into_raw(uit).cast::<u8>() as usize as u64;
    (uit_ptr << 32) | uit_len
}
