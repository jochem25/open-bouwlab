//! Tabel met regelafbreking op echte tekenbreedten.
//!
//! Vervangt `openaec_layout::Table`: die knipt celtekst op bytes (paniek bij
//! "één" of "Φ" op de grens), schat elk teken op 0,5 x de fontgrootte en kent
//! alleen vaste kolombreedten.

use std::collections::HashMap;

use openaec_layout::{
    Color, DrawList, Flowable, LayoutContext, Pt, Size, SplitResult, TableStyleConfig,
};

#[derive(Debug, Clone)]
struct Row {
    cells: Vec<String>,
    /// Regels per cel, gevuld door `wrap`.
    lines: Vec<Vec<String>>,
    height: f32,
}

#[derive(Debug)]
pub struct ReportTable {
    header: Option<Row>,
    rows: Vec<Row>,
    /// Verhouding van de kolombreedten; leeg = gelijk verdeeld.
    weights: Vec<f64>,
    style: TableStyleConfig,
    col_widths: Vec<f32>,
    height: f32,
}

impl Row {
    fn new(cells: Vec<String>) -> Self {
        Self { cells, lines: Vec::new(), height: 0.0 }
    }
}

impl ReportTable {
    pub fn new(
        headers: Vec<String>,
        rows: Vec<Vec<String>>,
        weights: Option<&[f64]>,
        style: TableStyleConfig,
    ) -> Self {
        let cols = headers.len().max(rows.iter().map(Vec::len).max().unwrap_or(0));
        let row = |mut cells: Vec<String>| {
            cells.resize(cols, String::new());
            Row::new(cells)
        };
        let weights = weights
            .filter(|w| w.len() == cols && w.iter().all(|v| v.is_finite() && *v > 0.0))
            .map(<[f64]>::to_vec)
            .unwrap_or_else(|| vec![1.0; cols]);
        Self {
            header: (!headers.is_empty()).then(|| row(headers)),
            rows: rows.into_iter().map(row).collect(),
            weights,
            style,
            col_widths: Vec::new(),
            height: 0.0,
        }
    }

    fn total_width(&self) -> f32 {
        self.col_widths.iter().sum()
    }

    fn draw_row(&self, row: &Row, background: Option<Color>, is_header: bool, x: f32, y: f32, draw: &mut DrawList) {
        let style = &self.style;
        if let Some(bg) = background {
            draw.set_fill_color(bg);
            draw.draw_rect(Pt(x), Pt(y), Pt(self.total_width()), Pt(row.height), true, false);
        }

        let (font, size, color) = if is_header {
            (&style.header_font_name, style.header_font_size, style.header_text_color)
        } else {
            (&style.font_name, style.font_size, Color::BLACK)
        };
        draw.set_font(font, size);
        draw.set_fill_color(color);
        let baseline = y + style.cell_padding.top.0 + size.0 * 0.8;
        let mut cell_x = x;
        for (lines, width) in row.lines.iter().zip(&self.col_widths) {
            for (i, line) in lines.iter().enumerate() {
                draw.draw_text(
                    Pt(cell_x + style.cell_padding.left.0),
                    Pt(baseline + i as f32 * size.0 * LEADING),
                    line,
                );
            }
            cell_x += width;
        }

        draw.set_stroke_color(style.grid_color);
        draw.set_line_width(style.grid_width);
        let bottom = Pt(y + row.height);
        draw.draw_line(Pt(x), bottom, Pt(x + self.total_width()), bottom);
        let mut line_x = x;
        draw.draw_line(Pt(line_x), Pt(y), Pt(line_x), bottom);
        for width in &self.col_widths {
            line_x += width;
            draw.draw_line(Pt(line_x), Pt(y), Pt(line_x), bottom);
        }
    }
}

const LEADING: f32 = 1.2;

/// Meet tekst; onthoudt per teken, want elke meting in de registry kopieert
/// het hele fontbestand.
struct Measure<'a> {
    ctx: &'a LayoutContext,
    font: &'a str,
    size: Pt,
    cache: HashMap<char, f32>,
}

impl Measure<'_> {
    fn char(&mut self, ch: char) -> f32 {
        if let Some(width) = self.cache.get(&ch) {
            return *width;
        }
        let measured = self.ctx.fonts.lock().ok().and_then(|mut fonts| {
            let id = fonts.get(self.font)?;
            Some(fonts.char_width(id, ch, self.size).0)
        });
        let width = measured.unwrap_or(self.size.0 * 0.6);
        self.cache.insert(ch, width);
        width
    }

    fn text(&mut self, text: &str) -> f32 {
        text.chars().map(|ch| self.char(ch)).sum()
    }

    /// Breek af op spaties; een woord dat niet past wordt op tekens geknipt.
    fn wrap(&mut self, text: &str, max: f32) -> Vec<String> {
        let mut lines = Vec::new();
        for part in text.split('\n') {
            let mut line = String::new();
            let mut used = 0.0;
            for word in part.split_whitespace() {
                let space = if line.is_empty() { 0.0 } else { self.char(' ') };
                let width = self.text(word);
                if used + space + width <= max {
                    if !line.is_empty() {
                        line.push(' ');
                    }
                    line.push_str(word);
                    used += space + width;
                    continue;
                }
                if !line.is_empty() {
                    lines.push(std::mem::take(&mut line));
                }
                used = 0.0;
                for ch in word.chars() {
                    let char_width = self.char(ch);
                    if !line.is_empty() && used + char_width > max {
                        lines.push(std::mem::take(&mut line));
                        used = 0.0;
                    }
                    line.push(ch);
                    used += char_width;
                }
            }
            lines.push(line);
        }
        lines
    }
}

impl Flowable for ReportTable {
    fn wrap(&mut self, available_width: Pt, _available_height: Pt, ctx: &LayoutContext) -> Size {
        let total: f64 = self.weights.iter().sum();
        self.col_widths = self
            .weights
            .iter()
            .map(|w| (f64::from(available_width.0) * w / total) as f32)
            .collect();

        let style = &self.style;
        let padding = &style.cell_padding;
        let horizontal = padding.left.0 + padding.right.0;
        let vertical = padding.top.0 + padding.bottom.0 + 2.0;
        let widths = &self.col_widths;
        let layout = |row: &mut Row, measure: &mut Measure| {
            row.lines = row
                .cells
                .iter()
                .zip(widths)
                .map(|(cell, width)| measure.wrap(cell, (width - horizontal).max(1.0)))
                .collect();
            let lines = row.lines.iter().map(Vec::len).max().unwrap_or(1).max(1);
            row.height = lines as f32 * measure.size.0 * LEADING + vertical;
        };

        if let Some(header) = &mut self.header {
            let mut measure = Measure {
                ctx,
                font: &style.header_font_name,
                size: style.header_font_size,
                cache: HashMap::new(),
            };
            layout(header, &mut measure);
        }
        let mut measure = Measure {
            ctx,
            font: &style.font_name,
            size: style.font_size,
            cache: HashMap::new(),
        };
        for row in &mut self.rows {
            layout(row, &mut measure);
        }

        self.height = self.header.iter().chain(&self.rows).map(|r| r.height).sum();
        Size::new(available_width, Pt(self.height))
    }

    fn draw(&self, x: Pt, y: Pt, draw_list: &mut DrawList) {
        draw_list.set_stroke_color(self.style.grid_color);
        draw_list.set_line_width(self.style.grid_width);
        draw_list.draw_line(x, y, Pt(x.0 + self.total_width()), y);

        let mut cursor = y.0;
        if let Some(header) = &self.header {
            self.draw_row(header, self.style.header_background, true, x.0, cursor, draw_list);
            cursor += header.height;
        }
        let stripes = &self.style.row_backgrounds;
        for (i, row) in self.rows.iter().enumerate() {
            let background = stripes.get(i % stripes.len().max(1)).copied().flatten();
            self.draw_row(row, background, false, x.0, cursor, draw_list);
            cursor += row.height;
        }
    }

    fn split(&self, available_width: Pt, available_height: Pt, ctx: &LayoutContext) -> SplitResult {
        if self.height <= available_height.0 {
            return SplitResult::Fits;
        }
        let mut used = self.header.as_ref().map_or(0.0, |h| h.height);
        let fitting = self
            .rows
            .iter()
            .take_while(|row| {
                used += row.height;
                used <= available_height.0
            })
            .count();
        if fitting == 0 || fitting == self.rows.len() {
            return SplitResult::CannotSplit;
        }
        let part = |rows: &[Row]| {
            let mut table = ReportTable {
                header: self.header.clone(),
                rows: rows.to_vec(),
                weights: self.weights.clone(),
                style: self.style.clone(),
                col_widths: Vec::new(),
                height: 0.0,
            };
            table.wrap(available_width, Pt(f32::MAX), ctx);
            Box::new(table)
        };
        SplitResult::Split(part(&self.rows[..fitting]), part(&self.rows[fitting..]))
    }

    fn height(&self) -> Pt {
        Pt(self.height)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn context() -> LayoutContext {
        let fonts = openaec_layout::shared_font_registry();
        crate::reports::fonts::register(&mut fonts.lock().unwrap()).unwrap();
        LayoutContext { fonts }
    }

    fn table(text: &str, weights: Option<&[f64]>) -> ReportTable {
        ReportTable::new(
            vec!["Φ_totaal [W]".into(), "b".into()],
            vec![vec![text.into(), "1".into()]],
            weights,
            TableStyleConfig::default(),
        )
    }

    #[test]
    fn wrapped_text_keeps_every_character_and_fits() {
        let ctx = context();
        for text in ["Badkamer één met ligbad", "Überhöhungsmaßnahmeθθθθθθθθ", "< 0,3 – 4²"] {
            let mut t = table(text, None);
            t.wrap(Pt(110.0), Pt(1000.0), &ctx);
            let lines = &t.rows[0].lines[0];
            let compact = |s: &str| s.replace(' ', "");
            assert_eq!(compact(&lines.concat()), compact(text));
            let mut m = Measure {
                ctx: &ctx,
                font: "LiberationSans",
                size: Pt(9.0),
                cache: HashMap::new(),
            };
            assert!(lines.iter().all(|l| m.text(l) <= 55.0 - 8.0 + 0.01), "{lines:?}");
        }
    }

    #[test]
    fn weights_scale_to_the_available_width() {
        let ctx = context();
        let mut t = table("x", Some(&[30.0, 10.0]));
        t.wrap(Pt(200.0), Pt(1000.0), &ctx);
        assert!((t.col_widths[0] - 150.0).abs() < 0.01);
        assert!((t.col_widths[1] - 50.0).abs() < 0.01);
        // Een lijst van verkeerde lengte telt niet
        let mut t = table("x", Some(&[30.0]));
        t.wrap(Pt(200.0), Pt(1000.0), &ctx);
        assert!((t.col_widths[0] - 100.0).abs() < 0.01);
    }
}
