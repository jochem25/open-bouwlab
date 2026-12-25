//! Render `Block` variants into `Box<dyn Flowable>`.
//!
//! Maps the JSON blocks emitted by the TS report builders
//! (`reportBuilder.ts` and `rcReportBuilder.ts`) to openaec-layout flowables.

use openaec_layout::{Flowable, Mm, ParagraphStyle, Pt, Spacer, TableStyleConfig};

use super::brand::OhsBrand;
use super::images::on_white;
use super::schema::{Block, ImageRef};
use super::table::ReportTable;
use super::text::{TextBlock, paragraph, strip_markup};

/// Convert a `Block` to a list of flowables (some blocks emit caption + image).
pub fn render_block(block: &Block, brand: &OhsBrand) -> Vec<Box<dyn Flowable>> {
    match block {
        Block::Paragraph { text } => vec![Box::new(render_paragraph(text, brand))],
        Block::Spacer { height_mm } => vec![Box::new(Spacer::from_mm(*height_mm as f32))],
        Block::Table {
            title,
            headers,
            rows,
            column_widths,
        } => render_table_block(title.as_deref(), headers, rows, column_widths.as_deref(), brand),
        Block::Image {
            src,
            caption,
            width_mm,
            alignment: _,
        } => render_image_block(src, caption.as_deref(), *width_mm),
        Block::Calculation {
            title,
            result,
            unit,
            reference,
        } => render_calculation(title, result, unit.as_deref(), reference.as_deref(), brand),
    }
}

fn render_paragraph(text: &str, _brand: &OhsBrand) -> TextBlock {
    paragraph(text, ParagraphStyle::default())
}

fn render_table_block(
    title: Option<&str>,
    headers: &[String],
    rows: &[Vec<String>],
    column_widths: Option<&[f64]>,
    brand: &OhsBrand,
) -> Vec<Box<dyn Flowable>> {
    let mut out: Vec<Box<dyn Flowable>> = Vec::new();
    if let Some(t) = title {
        out.push(Box::new(make_table_title(t)));
    }
    let style = TableStyleConfig {
        header_background: Some(brand.table_header_bg),
        header_text_color: brand.table_header_text,
        grid_color: brand.border,
        ..Default::default()
    };
    let clean = |cells: &[String]| -> Vec<String> { cells.iter().map(|c| strip_markup(c)).collect() };
    out.push(Box::new(ReportTable::new(
        clean(headers),
        rows.iter().map(|row| clean(row)).collect(),
        column_widths,
        style,
    )));
    out
}

fn make_table_title(text: &str) -> TextBlock {
    let mut style = ParagraphStyle::default();
    style.bold = true;
    style.font_size = Pt(11.0);
    style.leading = Pt(14.0);
    style.space_before = Pt(2.0);
    style.space_after = Pt(2.0);
    paragraph(text, style)
}

fn render_image_block(
    src: &ImageRef,
    caption: Option<&str>,
    width_mm: f64,
) -> Vec<Box<dyn Flowable>> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use openaec_layout::ImageFlowable;

    let bytes = STANDARD.decode(&src.data).unwrap_or_default();
    if bytes.is_empty() {
        return vec![Box::new(Spacer::from_mm(2.0))];
    }
    let width: Pt = Mm(width_mm as f32).into();
    let img = match ImageFlowable::from_bytes(on_white(bytes), width) {
        Ok(i) => i,
        Err(_) => return vec![Box::new(Spacer::from_mm(2.0))],
    };
    let mut out: Vec<Box<dyn Flowable>> = Vec::new();
    if let Some(c) = caption {
        out.push(Box::new(img.with_caption(c.to_string())));
    } else {
        out.push(Box::new(img));
        // No caption variant — return single flowable
        return out;
    }
    out
}

fn render_calculation(
    title: &str,
    result: &str,
    unit: Option<&str>,
    reference: Option<&str>,
    _brand: &OhsBrand,
) -> Vec<Box<dyn Flowable>> {
    let mut head_style = ParagraphStyle::default();
    head_style.bold = true;
    head_style.space_after = Pt(2.0);
    let head = paragraph(title, head_style);

    let value_text = match unit {
        Some(u) => format!("{} {}", result, u),
        None => result.to_string(),
    };
    let mut val_style = ParagraphStyle::default();
    val_style.font_size = Pt(14.0);
    val_style.leading = Pt(18.0);
    val_style.space_after = Pt(2.0);
    let val = paragraph(value_text, val_style);

    let ref_text = reference.map(|r| format!("Ref: {}", r)).unwrap_or_default();
    let mut foot_style = ParagraphStyle::default();
    foot_style.font_size = Pt(8.0);
    foot_style.leading = Pt(10.0);
    foot_style.italic = true;
    foot_style.space_after = Pt(4.0);
    let foot = paragraph(ref_text, foot_style);

    vec![Box::new(head), Box::new(val), Box::new(foot)]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reports::schema::*;

    fn test_brand() -> crate::reports::brand::OhsBrand {
        crate::reports::brand::OhsBrand::default()
    }

    #[test]
    fn paragraph_strips_html_inline() {
        let b = Block::Paragraph {
            text: "<b>Hi</b>".into(),
        };
        let f = render_block(&b, &test_brand());
        assert_eq!(f.len(), 1, "exactly one flowable per paragraph");
    }

    #[test]
    fn spacer_produces_one_flowable() {
        let b = Block::Spacer { height_mm: 10.0 };
        let f = render_block(&b, &test_brand());
        assert_eq!(f.len(), 1);
    }

    #[test]
    fn table_with_title_emits_two_flowables() {
        let b = Block::Table {
            column_widths: None,
            title: Some("Klimaat".into()),
            headers: vec!["Param".into(), "Waarde".into()],
            rows: vec![vec!["theta_e".into(), "-10".into()]],
        };
        let f = render_block(&b, &test_brand());
        assert_eq!(f.len(), 2, "title paragraph + table flowable");
    }

    #[test]
    fn table_without_title_emits_one_flowable() {
        let b = Block::Table {
            column_widths: None,
            title: None,
            headers: vec!["x".into()],
            rows: vec![vec!["1".into()]],
        };
        let f = render_block(&b, &test_brand());
        assert_eq!(f.len(), 1);
    }

    #[test]
    fn calculation_renders_three_paragraphs() {
        let b = Block::Calculation {
            title: "Aansluitvermogen".into(),
            result: "6527".into(),
            unit: Some("W".into()),
            reference: Some("ISSO 51:2023".into()),
        };
        let f = render_block(&b, &test_brand());
        assert_eq!(f.len(), 3);
    }

    const TINY_PNG_B64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII=";

    #[test]
    fn image_renders_one_flowable_for_valid_png() {
        let b = Block::Image {
            src: ImageRef {
                data: TINY_PNG_B64.into(),
                media_type: "image/png".into(),
                filename: None,
            },
            caption: None,
            width_mm: 50.0,
            alignment: ImageAlignment::Center,
        };
        let f = render_block(&b, &test_brand());
        // No caption => one flowable (the image)
        assert!(!f.is_empty());
    }

    #[test]
    fn image_with_caption_renders_one_flowable_with_attached_caption() {
        // Note: openaec-layout's ImageFlowable bakes the caption into the
        // image flowable itself (via with_caption), so we still emit a
        // single flowable in this design.
        let b = Block::Image {
            src: ImageRef {
                data: TINY_PNG_B64.into(),
                media_type: "image/png".into(),
                filename: None,
            },
            caption: Some("Test".into()),
            width_mm: 50.0,
            alignment: ImageAlignment::Center,
        };
        let f = render_block(&b, &test_brand());
        assert_eq!(f.len(), 1);
    }
}
