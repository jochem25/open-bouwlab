//! WASM-schil om `thermal3d-core` met een kale C-ABI (geen wasm-bindgen),
//! zelfde protocol als `thermal2d-wasm` plus binaire buffers voor het veld.
//!
//! Protocol (zie `frontend/src/lib/thermal3dKern.ts`):
//! 1. `t3d_reserveer(len)` geeft een buffer; de aanroeper schrijft er UTF-8 JSON in;
//! 2. `t3d_bereken(ptr, len)` neemt die buffer over en geeft `(ptr << 32) | len`
//!    van het antwoord: `{"ok": Uitvoer}` of `{"fout": "melding"}`;
//! 3. na een geslaagde berekening geven `t3d_veld_t()`, `t3d_veld_lambda()` en
//!    `t3d_vlakken()` `(ptr << 32) | len_in_bytes` van f32-buffers die de schil
//!    vasthoudt tot de volgende berekening of `t3d_wis()`:
//!    - t: temperatuur per cel (NaN = leeg), lambda: per cel (0 = leeg),
//!      index (k * ny + j) * nx + i;
//!    - vlakken: 8 f32 per omtrekvlakje: rand (-1 = adiabatisch), x0, y0, z0,
//!      x1, y1, z1, t;
//! 4. de aanroeper leest het JSON-antwoord en geeft het vrij met `t3d_vrij(ptr, len)`.
//!
//! Het IFC-pad (rooster uit driehoeken, randklassen) staat in `ifc.rs`.
//!
//! Alleen op wasm32: daar is een pointer 32 bits en past hij in de u64.
#![cfg(target_arch = "wasm32")]

mod ifc;

use std::cell::RefCell;

use thermal3d_core::Veld;

thread_local! {
    static VELD: RefCell<Option<Buffers>> = const { RefCell::new(None) };
}

struct Buffers {
    t: Vec<f32>,
    lambda: Vec<f32>,
    vlakken: Vec<f32>,
}

impl From<Veld> for Buffers {
    fn from(v: Veld) -> Self {
        let mut vlakken = Vec::with_capacity(v.vlakken.len() * 8);
        for f in &v.vlakken {
            vlakken.extend_from_slice(&[
                f.rand.map_or(-1.0, |r| r as f32),
                f.x0,
                f.y0,
                f.z0,
                f.x1,
                f.y1,
                f.z1,
                f.t,
            ]);
        }
        Self {
            t: v.t_cel,
            lambda: v.lambda,
            vlakken,
        }
    }
}

/// Houdt het veld van een berekening vast voor `t3d_veld_*` en `t3d_vlakken`.
pub(crate) fn zet_veld(veld: Veld) {
    VELD.with(|v| *v.borrow_mut() = Some(veld.into()));
}

fn antwoord(json: &[u8]) -> String {
    let resultaat = std::str::from_utf8(json)
        .map_err(|e| e.to_string())
        .and_then(|s| serde_json::from_str::<thermal3d_core::Invoer>(s).map_err(|e| e.to_string()))
        .and_then(|invoer| thermal3d_core::bereken(&invoer).map_err(|e| e.to_string()));
    match resultaat {
        Ok(res) => {
            zet_veld(res.veld);
            match serde_json::to_string(&res.uitvoer) {
                Ok(u) => format!("{{\"ok\":{u}}}"),
                Err(e) => serde_json::json!({ "fout": e.to_string() }).to_string(),
            }
        }
        Err(melding) => {
            VELD.with(|v| *v.borrow_mut() = None);
            serde_json::json!({ "fout": melding }).to_string()
        }
    }
}

fn pak(v: &[f32]) -> u64 {
    ((v.as_ptr() as usize as u64) << 32) | (std::mem::size_of_val(v) as u64)
}

#[no_mangle]
pub extern "C" fn t3d_reserveer(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` en `len` komen van `t3d_reserveer` of `t3d_bereken` en worden hierna
/// niet meer gebruikt.
#[no_mangle]
pub unsafe extern "C" fn t3d_vrij(ptr: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
}

/// # Safety
/// `ptr` en `len` komen van `t3d_reserveer`; de buffer gaat over naar deze functie.
#[no_mangle]
pub unsafe extern "C" fn t3d_bereken(ptr: *mut u8, len: usize) -> u64 {
    let json = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    let uit = antwoord(&json).into_bytes().into_boxed_slice();
    let uit_len = uit.len() as u64;
    let uit_ptr = Box::into_raw(uit).cast::<u8>() as usize as u64;
    (uit_ptr << 32) | uit_len
}

#[no_mangle]
pub extern "C" fn t3d_veld_t() -> u64 {
    VELD.with(|v| v.borrow().as_ref().map_or(0, |b| pak(&b.t)))
}

#[no_mangle]
pub extern "C" fn t3d_veld_lambda() -> u64 {
    VELD.with(|v| v.borrow().as_ref().map_or(0, |b| pak(&b.lambda)))
}

#[no_mangle]
pub extern "C" fn t3d_vlakken() -> u64 {
    VELD.with(|v| v.borrow().as_ref().map_or(0, |b| pak(&b.vlakken)))
}

/// Geeft het vastgehouden veld vrij.
#[no_mangle]
pub extern "C" fn t3d_wis() {
    VELD.with(|v| *v.borrow_mut() = None);
}
