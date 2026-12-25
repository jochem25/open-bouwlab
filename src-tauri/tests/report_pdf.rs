//! Rapport-PDF op inhoud: tekst, paginanummers, afbeeldingen en grootte.
//! Herkomst: review O-2026-12-24-01 deel B.
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use isso51_desktop_lib::reports::{generator, schema::*};
use lopdf::{Document, Object};

fn base_report(sections: Vec<Section>) -> ReportData {
    ReportData {
        template: "standaard_rapport".into(),
        format: PaperFormat::A4,
        orientation: Orientation::Portrait,
        project: "Review B".into(),
        project_number: None,
        client: None,
        author: "tester".into(),
        date: Some("2026-12-24".into()),
        version: "1.0".into(),
        status: ReportStatus::CONCEPT,
        cover: None,
        colofon: None,
        toc: None,
        sections,
        backcover: None,
        footer: None,
        header: None,
        style: None,
    }
}

fn section(title: &str, level: u32, content: Vec<Block>) -> Section {
    Section { title: title.into(), level, content }
}

fn png_b64(w: u32, h: u32, rgba: [u8; 4]) -> String {
    let img = image::RgbaImage::from_pixel(w, h, image::Rgba(rgba));
    let mut buf = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(img)
        .write_to(&mut buf, image::ImageFormat::Png)
        .unwrap();
    B64.encode(buf.into_inner())
}

fn noise_png_b64(w: u32, h: u32) -> String {
    let img = image::RgbImage::from_fn(w, h, |x, y| {
        image::Rgb([(x * 7 % 256) as u8, (y * 13 % 256) as u8, ((x ^ y) % 256) as u8])
    });
    let mut buf = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img)
        .write_to(&mut buf, image::ImageFormat::Png)
        .unwrap();
    B64.encode(buf.into_inner())
}

fn image_ref(data: String) -> ImageRef {
    ImageRef { data, media_type: "image/png".into(), filename: None }
}

/// Alle image-XObject streams: (filter, decompressed bytes, width, height)
fn image_streams(doc: &Document) -> Vec<(Option<String>, Vec<u8>, i64, i64)> {
    let mut out = Vec::new();
    for (_, obj) in doc.objects.iter() {
        if let Object::Stream(s) = obj {
            let is_img = s
                .dict
                .get(b"Subtype")
                .ok()
                .and_then(|o| o.as_name().ok())
                .map(|n| n == b"Image")
                .unwrap_or(false);
            if !is_img {
                continue;
            }
            let filter = s
                .dict
                .get(b"Filter")
                .ok()
                .and_then(|o| o.as_name().ok())
                .map(|n| String::from_utf8_lossy(n).to_string());
            let w = s.dict.get(b"Width").ok().and_then(|o| o.as_i64().ok()).unwrap_or(-1);
            let h = s.dict.get(b"Height").ok().and_then(|o| o.as_i64().ok()).unwrap_or(-1);
            let data = s.decompressed_content().unwrap_or_else(|_| s.content.clone());
            out.push((filter, data, w, h));
        }
    }
    out
}

fn page_texts(doc: &Document) -> Vec<String> {
    let n = doc.get_pages().len() as u32;
    (1..=n)
        .map(|p| doc.extract_text(&[p]).unwrap_or_else(|e| format!("<extract failed: {e}>")))
        .collect()
}

// ---------------------------------------------------------------------------
// tabelcel met multibyte tekens die moet afbreken -> panic?
// ---------------------------------------------------------------------------
#[test]
fn table_cell_multibyte_wrap_does_not_panic() {
    // 8 kolommen zoals "Samenvatting per vertrek" in reportBuilder.ts
    let headers: Vec<String> = ["Vertrek", "θ_i [°C]", "Φ_T [W]", "Φ_i [W]", "Φ_v [W]", "Φ_hu [W]", "Φ_sys [W]", "Φ_totaal [W]"]
        .iter().map(|s| s.to_string()).collect();
    let row: Vec<String> = ["Badkamer één", "22.00", "350", "40", "120", "80", "0", "590"]
        .iter().map(|s| s.to_string()).collect();
    let data = base_report(vec![section("Vertrekken", 1, vec![Block::Table {
        column_widths: None,
        title: Some("Samenvatting per vertrek".into()),
        headers,
        rows: vec![row],
    }])]);
    let res = std::panic::catch_unwind(|| generator::generate_pdf(&data));
    match &res {
        Ok(Ok(b)) => println!("T1: OK, {} bytes", b.len()),
        Ok(Err(e)) => println!("T1: Err {e}"),
        Err(p) => println!("T1: PANIC: {:?}", p.downcast_ref::<String>().cloned().or_else(|| p.downcast_ref::<&str>().map(|s| s.to_string()))),
    }
    assert!(matches!(res, Ok(Ok(_))), "generate_pdf moet niet panicken op multibyte celtekst");
}

// ---------------------------------------------------------------------------
// '<' in gewone tekst / '<br>' -> tekstverlies?
// ---------------------------------------------------------------------------
#[test]
fn less_than_and_br_in_text_survive() {
    let data = base_report(vec![section("Tekst", 1, vec![
        Block::Paragraph { text: "AAA U-waarde < 0,3 W/m2K en Rc > 4 BBB".into() },
        Block::Paragraph { text: "regel1<br>regel2".into() },
        Block::Table {
            title: None,
            column_widths: None,
            headers: vec!["Grootheid".into(), "Waarde".into()],
            rows: vec![vec!["CCC".into(), "< 0,01 DDD".into()]],
        },
    ])]);
    let bytes = generator::generate_pdf(&data).expect("generate");
    let doc = Document::load_mem(&bytes).expect("lopdf");
    let txt = page_texts(&doc).join("\n");
    println!("T2 extracted text:\n{txt}");
    assert!(txt.contains("0,3"), "tekst na '<' in paragraaf verdwenen");
    assert!(txt.contains("DDD"), "tekst na '<' in tabelcel verdwenen");
    assert!(txt.contains("U-waarde < 0,3 W/m2K en Rc > 4"), "vergelijkingstekens verdwenen");
    assert!(!txt.contains("regel1regel2"), "<br> hoort een nieuwe regel te geven");
}

// ---------------------------------------------------------------------------
// transparante PNG als header-image en als content-image: achtergrondkleur?
// ---------------------------------------------------------------------------
#[test]
fn transparent_png_composited_on_white() {
    let transparent = png_b64(2, 2, [0, 0, 0, 0]);
    let mut data = base_report(vec![section("Tekst", 1, vec![
        Block::Paragraph { text: "Een paragraaf voor de afbeelding.".into() },
        Block::Image { src: image_ref(transparent.clone()), caption: None, width_mm: 50.0, alignment: ImageAlignment::Center },
    ])]);
    data.header = Some(Header { image: Some(image_ref(transparent)) });
    let bytes = generator::generate_pdf(&data).expect("generate");
    let doc = Document::load_mem(&bytes).expect("lopdf");
    let imgs = image_streams(&doc);
    assert!(!imgs.is_empty(), "geen image XObjects gevonden");
    let mut all_white = true;
    for (f, d, w, h) in &imgs {
        let px: Vec<u8> = d.iter().take(3).copied().collect();
        println!("T3 image {w}x{h} filter={f:?} first pixel RGB={px:?}");
        if px != vec![255, 255, 255] {
            all_white = false;
        }
    }
    assert!(all_white, "transparante pixels horen op wit te landen, niet op de laatste vulkleur");
}

// ---------------------------------------------------------------------------
// TOC-paginanummers versus werkelijke pagina van de kop
// ---------------------------------------------------------------------------
#[test]
fn toc_page_numbers_match_real_pages() {
    let long = "Dit is een lange alinea die over meerdere regels loopt. ".repeat(12);
    let mut sections = Vec::new();
    for i in 1..=6 {
        let mut content = Vec::new();
        for _ in 0..8 {
            content.push(Block::Paragraph { text: long.clone() });
        }
        sections.push(section(&format!("HOOFDSTUKNR{i}"), 1, content));
    }
    let mut data = base_report(sections);
    data.toc = Some(TocConfig { enabled: true, title: "Inhoudsopgave".into(), max_depth: 2 });
    let bytes = generator::generate_pdf(&data).expect("generate");
    let doc = Document::load_mem(&bytes).expect("lopdf");
    let pages = page_texts(&doc);
    println!("T4 pages: {}", pages.len());
    let toc_text = &pages[0];
    println!("T4 TOC page text:\n{toc_text}");
    let mut mismatches = Vec::new();
    for i in 1..=6 {
        let key = format!("HOOFDSTUKNR{i}");
        // werkelijke pagina (1-based) waar de kop staat, TOC-pagina overslaan
        let real = pages.iter().enumerate().skip(1).find(|(_, t)| t.contains(&key)).map(|(p, _)| p + 1);
        // TOC-regel: "<n> HOOFDSTUKNRi .... <page>"
        let toc_page = toc_text
            .lines()
            .find(|l| l.contains(&key))
            .and_then(|l| l.rsplit(|c: char| c == '.' || c == ' ').find(|s| !s.is_empty()).and_then(|s| s.trim().parse::<usize>().ok()));
        println!("T4 {key}: toc={toc_page:?} real={real:?}");
        if toc_page != real {
            mismatches.push((key, toc_page, real));
        }
    }
    assert!(mismatches.is_empty(), "TOC wijkt af van werkelijke pagina's: {mismatches:?}");
}

// ---------------------------------------------------------------------------
// accent_color_hex met multibyte tekens -> panic?
// ---------------------------------------------------------------------------
#[test]
fn accent_color_hex_multibyte_does_not_panic() {
    let mut data = base_report(vec![section("A", 1, vec![Block::Paragraph { text: "x".into() }])]);
    data.style = Some(Style { accent_color_hex: Some("éaéa".into()), ..Default::default() });
    let res = std::panic::catch_unwind(|| generator::generate_pdf(&data));
    if let Err(p) = &res {
        println!("T5 PANIC: {:?}", p.downcast_ref::<String>().cloned().or_else(|| p.downcast_ref::<&str>().map(|s| s.to_string())));
    }
    assert!(matches!(res, Ok(Ok(_))), "ongeldige hex-kleur moet stil terugvallen, niet panicken");
}

// ---------------------------------------------------------------------------
// header-image per pagina ingebed? compressie van image streams? bestandsgrootte
// ---------------------------------------------------------------------------
#[test]
fn image_embedding_size_and_filter() {
    let logo = noise_png_b64(600, 200);
    let mut sections = Vec::new();
    for i in 1..=10 {
        sections.push(section(&format!("Hoofdstuk {i}"), 1, vec![Block::Paragraph { text: "x".into() }]));
    }
    let mut data = base_report(sections);
    data.header = Some(Header { image: Some(image_ref(logo.clone())) });
    let bytes = generator::generate_pdf(&data).expect("generate");
    let doc = Document::load_mem(&bytes).expect("lopdf");
    let pages = doc.get_pages().len();
    let imgs = image_streams(&doc);
    let filters: Vec<_> = imgs.iter().map(|(f, _, _, _)| f.clone()).collect();
    let raw_total: usize = imgs.iter().map(|(_, d, _, _)| d.len()).sum();
    println!(
        "T6/T7 pages={pages} image_xobjects={} filters={:?} pdf_bytes={} png_b64_len={} raw_pixel_bytes_total={raw_total}",
        imgs.len(), filters, bytes.len(), logo.len()
    );
    assert_eq!(pages, 10);
    assert!(filters.iter().all(Option::is_some), "afbeelding hoort gecomprimeerd te zijn");
    assert!(bytes.len() < 2_000_000, "PDF is {} bytes", bytes.len());
    assert_eq!(imgs.len(), 1, "een header-image hoort een keer ingebed te zijn, niet per pagina");
}

// ---------------------------------------------------------------------------
// hoge tabel (300 rijen) -> splitst over pagina's zonder rijverlies?
// ---------------------------------------------------------------------------
#[test]
fn tall_table_splits_without_losing_rows() {
    let rows: Vec<Vec<String>> = (0..300).map(|i| vec![format!("RIJ{i:03}"), format!("{i}")]).collect();
    let data = base_report(vec![section("Tabel", 1, vec![Block::Table {
        column_widths: None,
        title: Some("Lang".into()),
        headers: vec!["Naam".into(), "Waarde".into()],
        rows,
    }])]);
    let bytes = generator::generate_pdf(&data).expect("generate");
    let doc = Document::load_mem(&bytes).expect("lopdf");
    let pages = page_texts(&doc);
    let all = pages.join("\n");
    let found = (0..300).filter(|i| all.contains(&format!("RIJ{i:03}"))).count();
    println!("T8 pages={} rows_found={found}/300", pages.len());
    assert!(pages.len() > 1);
    assert_eq!(found, 300);
}

// ---------------------------------------------------------------------------
// lege en 'ragged' tabellen -> geen panic
// ---------------------------------------------------------------------------
#[test]
fn empty_and_ragged_tables_do_not_panic() {
    let data = base_report(vec![section("Tabellen", 1, vec![
        Block::Table { column_widths: None, title: None, headers: vec![], rows: vec![] },
        Block::Table { column_widths: None, title: None, headers: vec!["a".into()], rows: vec![vec!["1".into(), "2".into(), "3".into()]] },
        Block::Table { column_widths: None, title: None, headers: vec!["a".into(), "b".into()], rows: vec![vec![]] },
        Block::Image { src: image_ref("niet-base64!!".into()), caption: Some("kapot".into()), width_mm: 100.0, alignment: ImageAlignment::Left },
        Block::Image { src: image_ref(B64.encode(b"geen afbeelding")), caption: None, width_mm: 100.0, alignment: ImageAlignment::Left },
        Block::Spacer { height_mm: -5.0 },
        Block::Spacer { height_mm: 5000.0 },
    ])]);
    let res = std::panic::catch_unwind(|| generator::generate_pdf(&data));
    if let Err(p) = &res {
        println!("T9 PANIC: {:?}", p.downcast_ref::<String>().cloned().or_else(|| p.downcast_ref::<&str>().map(|s| s.to_string())));
    }
    assert!(matches!(res, Ok(Ok(_))));
}

// ---------------------------------------------------------------------------
// hoge footer-afbeelding -> de inhoud schuift op, valt er niet overheen
// ---------------------------------------------------------------------------
#[test]
fn footer_image_reserves_space() {
    use isso51_desktop_lib::reports::brand::{FooterImageData, OhsBrand};
    use openaec_layout::{DrawList, DrawOp, Mm, PageCallback, Pt, Size};
    let size = Size { width: Mm(210.0).into(), height: Mm(297.0).into() };
    for (width_px, height_px) in [(400, 400), (2100, 300), (4000, 200)] {
        let footer = FooterImageData { bytes: vec![1, 2, 3], width_px, height_px };
        let reserved: Pt = Mm(footer.reserved_height_mm(size.width)).into();
        let cb = OhsBrand::default().page_callback("P", "T", false, Some(footer), None);
        let mut dl = DrawList::new();
        cb.on_page(&mut dl, 1, 3, size);
        let image_top = dl.ops.iter().find_map(|op| match op {
            DrawOp::DrawImage { y, .. } => Some(y.0),
            _ => None,
        });
        let frame_bottom = size.height.0 - reserved.0;
        assert!(image_top.unwrap() > frame_bottom, "{width_px}x{height_px}");
    }

    // En het rapport gebruikt die ruimte: dezelfde tekst heeft meer pagina's nodig
    let text = "Een alinea met tekst over het vertrek. ".repeat(20);
    let content = (0..40).map(|_| Block::Paragraph { text: text.clone() }).collect();
    let mut data = base_report(vec![section("A", 1, content)]);
    let pages = |d: &ReportData| Document::load_mem(&generator::generate_pdf(d).unwrap()).unwrap().get_pages().len();
    let without = pages(&data);
    data.footer = Some(Footer { image: Some(image_ref(noise_png_b64(400, 400))) });
    assert!(pages(&data) > without, "footer-afbeelding krijgt geen ruimte");
}

// ---------------------------------------------------------------------------
// header-image + tekst op 5 mm: overlapt de rapporttitel (rechts) het logo (rechts)?
// ---------------------------------------------------------------------------
#[test]
fn header_image_and_title_overlap() {
    use isso51_desktop_lib::reports::brand::{HeaderImageData, OhsBrand};
    use openaec_layout::{DrawList, DrawOp, Mm, PageCallback, Size};
    let brand = OhsBrand::default();
    let cb = brand.page_callback("P", "Warmteverliesberekening", false, None, Some(HeaderImageData { bytes: vec![1], width_px: 1000, height_px: 250 }));
    let mut dl = DrawList::new();
    let size = Size { width: Mm(210.0).into(), height: Mm(297.0).into() };
    cb.on_page(&mut dl, 1, 3, size);
    let img = dl.ops.iter().find_map(|op| match op {
        DrawOp::DrawImage { x, y, width, height, .. } => { let x: Mm = (*x).into(); let y: Mm = (*y).into(); let w: Mm = (*width).into(); let h: Mm = (*height).into(); Some((x.0, y.0, w.0, h.0)) }
        _ => None,
    }).expect("header image op");
    let (left, right, title_y) = dl.ops.iter().find_map(|op| {
        let mm = |v: openaec_layout::Pt| { let m: Mm = v.into(); m.0 };
        match op {
            DrawOp::DrawTextRight { x, y, text } if text == "Warmteverliesberekening" => Some((0.0, mm(*x), mm(*y))),
            // 8 pt: hoogstens 2 mm per teken
            DrawOp::DrawText { x, y, text } if text == "Warmteverliesberekening" => Some((mm(*x), mm(*x) + 2.0 * text.len() as f32, mm(*y))),
            _ => None,
        }
    }).expect("title op");
    let overlaps = right > img.0 && left < img.0 + img.2 && title_y >= img.1 && title_y <= img.1 + img.3;
    assert!(!overlaps, "rapporttitel wordt over het header-logo heen getekend");
}
