//! IFC-pad van de WASM-schil: rooster uit driehoeken, berekening met randklassen
//! en celvelden voor het scherm (O-2026-12-28-02).
//!
//! Protocol (zie `frontend/src/lib/thermal3dKern.ts`):
//! 1. `t3d_ifc_rooster(ptr, len)`: UTF-8 JSON van `thermal3d_core::ifc::IfcInvoer`
//!    (buffer van `t3d_reserveer`, gaat over) -> `(ptr << 32) | len` van
//!    `{"ok": IfcVerslag}` of `{"fout": "..."}`; het rooster blijft in de schil;
//! 2. `t3d_ifc_cel_materiaal()`, `t3d_ifc_cel_element()` (i32 per cel, -1 = geen)
//!    en `t3d_ifc_cel_lucht()` (u8 per cel) geven `(ptr << 32) | len_in_bytes`;
//! 3. `t3d_ifc_bereken(ptr, len)`: JSON van `thermal3d_core::Invoer` met per
//!    randklasse een rand (volgorde `RAND_NAMEN`) -> `{"ok": Uitvoer}`; daarna
//!    gelden `t3d_veld_t`, `t3d_veld_lambda` en `t3d_vlakken` zoals bij `t3d_bereken`;
//! 4. `t3d_ifc_wis()` geeft het rooster vrij.

use std::cell::RefCell;

use thermal3d_core::ifc::{rooster_uit_ifc, IfcInvoer, IfcRooster};

thread_local! {
    static ROOSTER: RefCell<Option<IfcRooster>> = const { RefCell::new(None) };
}

fn pak_bytes(v: &[u8]) -> u64 {
    ((v.as_ptr() as usize as u64) << 32) | (v.len() as u64)
}

fn pak_i32(v: &[i32]) -> u64 {
    ((v.as_ptr() as usize as u64) << 32) | (std::mem::size_of_val(v) as u64)
}

fn uit(json: String) -> u64 {
    let uit = json.into_bytes().into_boxed_slice();
    let uit_len = uit.len() as u64;
    let uit_ptr = Box::into_raw(uit).cast::<u8>() as usize as u64;
    (uit_ptr << 32) | uit_len
}

fn fout(melding: String) -> String {
    serde_json::json!({ "fout": melding }).to_string()
}

fn antwoord_rooster(json: &[u8]) -> String {
    let res = std::str::from_utf8(json)
        .map_err(|e| e.to_string())
        .and_then(|s| serde_json::from_str::<IfcInvoer>(s).map_err(|e| e.to_string()))
        .and_then(|inv| rooster_uit_ifc(&inv).map_err(|e| e.to_string()));
    match res {
        Ok(r) => {
            let verslag = r.verslag();
            ROOSTER.with(|v| *v.borrow_mut() = Some(r));
            match serde_json::to_string(&verslag) {
                Ok(u) => format!("{{\"ok\":{u}}}"),
                Err(e) => fout(e.to_string()),
            }
        }
        Err(melding) => {
            ROOSTER.with(|v| *v.borrow_mut() = None);
            fout(melding)
        }
    }
}

fn antwoord_bereken(json: &[u8]) -> String {
    let invoer = match std::str::from_utf8(json)
        .map_err(|e| e.to_string())
        .and_then(|s| serde_json::from_str::<thermal3d_core::Invoer>(s).map_err(|e| e.to_string()))
    {
        Ok(i) => i,
        Err(e) => return fout(e),
    };
    let res = ROOSTER.with(|v| {
        let r = v.borrow();
        let Some(r) = r.as_ref() else {
            return Err("geen rooster: roep eerst t3d_ifc_rooster aan".to_string());
        };
        if r.blokkerend() {
            return Err("het rooster heeft blokkerende bevindingen; los die eerst op".to_string());
        }
        thermal3d_core::bereken_rooster_vlakken(&invoer, r.rooster.clone(), &r.vlakken).map_err(|e| e.to_string())
    });
    match res {
        Ok(res) => {
            crate::zet_veld(res.veld);
            match serde_json::to_string(&res.uitvoer) {
                Ok(u) => format!("{{\"ok\":{u}}}"),
                Err(e) => fout(e.to_string()),
            }
        }
        Err(melding) => {
            crate::t3d_wis();
            fout(melding)
        }
    }
}

/// # Safety
/// `ptr` en `len` komen van `t3d_reserveer`; de buffer gaat over naar deze functie.
#[no_mangle]
pub unsafe extern "C" fn t3d_ifc_rooster(ptr: *mut u8, len: usize) -> u64 {
    let json = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    uit(antwoord_rooster(&json))
}

/// # Safety
/// `ptr` en `len` komen van `t3d_reserveer`; de buffer gaat over naar deze functie.
#[no_mangle]
pub unsafe extern "C" fn t3d_ifc_bereken(ptr: *mut u8, len: usize) -> u64 {
    let json = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    uit(antwoord_bereken(&json))
}

#[no_mangle]
pub extern "C" fn t3d_ifc_cel_materiaal() -> u64 {
    ROOSTER.with(|v| v.borrow().as_ref().map_or(0, |r| pak_i32(&r.cel_materiaal)))
}

#[no_mangle]
pub extern "C" fn t3d_ifc_cel_element() -> u64 {
    ROOSTER.with(|v| v.borrow().as_ref().map_or(0, |r| pak_i32(&r.cel_element)))
}

#[no_mangle]
pub extern "C" fn t3d_ifc_cel_lucht() -> u64 {
    ROOSTER.with(|v| v.borrow().as_ref().map_or(0, |r| pak_bytes(&r.cel_lucht)))
}

/// Geeft het IFC-rooster vrij (het veld van de laatste berekening blijft).
#[no_mangle]
pub extern "C" fn t3d_ifc_wis() {
    ROOSTER.with(|v| *v.borrow_mut() = None);
}
