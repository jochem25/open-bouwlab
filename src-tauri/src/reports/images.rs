//! Afbeeldingen voorbereiden voor het rapport.

use std::io::Cursor;

/// Leg een afbeelding met transparantie op wit.
///
/// openaec-layout mengt alfa met de laatst gebruikte vulkleur, meestal de
/// zwarte tekstkleur. Zonder transparantie, of als de bytes niet te lezen
/// zijn, komen ze ongewijzigd terug.
pub fn on_white(bytes: Vec<u8>) -> Vec<u8> {
    let Ok(img) = image::load_from_memory(&bytes) else {
        return bytes;
    };
    if !img.color().has_alpha() {
        return bytes;
    }
    let rgba = img.to_rgba8();
    let flat = image::RgbImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        let [r, g, b, a] = rgba.get_pixel(x, y).0;
        let mix = |c: u8| ((u32::from(c) * u32::from(a) + 255 * (255 - u32::from(a)) + 127) / 255) as u8;
        image::Rgb([mix(r), mix(g), mix(b)])
    });
    let mut out = Cursor::new(Vec::new());
    match image::DynamicImage::ImageRgb8(flat).write_to(&mut out, image::ImageFormat::Png) {
        Ok(()) => out.into_inner(),
        Err(_) => bytes,
    }
}
