//! PDF verkleinen na het opbouwen.
//!
//! printpdf zet een logo op elke pagina opnieuw in het bestand, ruw en zonder
//! compressie, en neemt een font dubbel op als het twee namen heeft. Hier
//! houden gelijke streams een exemplaar en worden alle streams gecomprimeerd.

use std::collections::HashMap;

use lopdf::{Document, Object, ObjectId};

/// Geeft de oorspronkelijke bytes terug als verkleinen niet lukt.
pub fn compact(bytes: Vec<u8>) -> Vec<u8> {
    match try_compact(&bytes) {
        Ok(smaller) if smaller.len() < bytes.len() => smaller,
        Ok(_) => bytes,
        Err(e) => {
            eprintln!("[reports] PDF verkleinen mislukt: {e}");
            bytes
        }
    }
}

fn try_compact(bytes: &[u8]) -> Result<Vec<u8>, lopdf::Error> {
    let mut doc = Document::load_mem(bytes)?;

    let mut first_with: HashMap<(String, &[u8]), ObjectId> = HashMap::new();
    let mut replace: HashMap<ObjectId, ObjectId> = HashMap::new();
    for (id, object) in &doc.objects {
        if let Object::Stream(stream) = object {
            let key = (format!("{:?}", stream.dict), stream.content.as_slice());
            match first_with.get(&key) {
                Some(first) => {
                    replace.insert(*id, *first);
                }
                None => {
                    first_with.insert(key, *id);
                }
            }
        }
    }
    drop(first_with);

    for object in doc.objects.values_mut() {
        redirect(object, &replace);
    }
    for id in replace.keys() {
        doc.objects.remove(id);
    }

    doc.compress();
    let mut out = Vec::new();
    doc.save_to(&mut out)?;
    Ok(out)
}

fn redirect(object: &mut Object, replace: &HashMap<ObjectId, ObjectId>) {
    match object {
        Object::Reference(id) => {
            if let Some(first) = replace.get(id) {
                *id = *first;
            }
        }
        Object::Array(items) => items.iter_mut().for_each(|o| redirect(o, replace)),
        Object::Dictionary(dict) => dict.iter_mut().for_each(|(_, o)| redirect(o, replace)),
        Object::Stream(stream) => stream.dict.iter_mut().for_each(|(_, o)| redirect(o, replace)),
        _ => {}
    }
}
