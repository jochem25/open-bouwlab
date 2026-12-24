//! Tekst uit de rapport-JSON naar flowables, zonder tekstverlies.
//!
//! De TS-builders sturen beperkte opmaak mee (`<b>`, `<i>`, `<br>`).
//! `openaec_layout::Paragraph` gooit alles tussen "<" en ">" weg, dus ook
//! "< 0,3 W/m²K en Rc >". Hier worden alleen bekende tags herkend; een los
//! "<" of ">" reist als plaatshouder door de bibliotheek en wordt bij het
//! tekenen teruggezet.

use openaec_layout::{
    DrawList, DrawOp, Flowable, LayoutContext, Paragraph, ParagraphStyle, Pt, Size, SplitResult,
};

const TAGS: [&str; 7] = ["b", "i", "u", "strong", "em", "sup", "sub"];

/// Private-use tekens: komen in gewone tekst niet voor.
const LT: char = '\u{E000}';
const GT: char = '\u{E001}';

/// Verwijder bekende opmaaktags en zet `<br>` om in een regeleinde. Alle
/// andere tekst blijft letterlijk staan, ook "<" en ">".
pub fn strip_markup(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let tail = &rest[start..];
        let tag = tail
            .find('>')
            .map(|end| (tail[1..end].trim_start_matches('/').trim_end_matches('/').trim_end().to_ascii_lowercase(), end));
        match tag {
            Some((name, end)) if name == "br" => {
                out.push('\n');
                rest = &tail[end + 1..];
            }
            Some((name, end)) if TAGS.contains(&name.as_str()) => rest = &tail[end + 1..],
            _ => {
                out.push('<');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Alinea waarin "<" en ">" blijven staan.
pub fn paragraph(text: impl AsRef<str>, style: ParagraphStyle) -> TextBlock {
    let safe = strip_markup(text.as_ref()).replace('<', &LT.to_string()).replace('>', &GT.to_string());
    TextBlock(Box::new(Paragraph::new(safe, style)))
}

#[derive(Debug)]
pub struct TextBlock(Box<dyn Flowable>);

impl Flowable for TextBlock {
    fn wrap(&mut self, width: Pt, height: Pt, ctx: &LayoutContext) -> Size {
        self.0.wrap(width, height, ctx)
    }

    fn draw(&self, x: Pt, y: Pt, draw_list: &mut DrawList) {
        let first_new = draw_list.ops.len();
        self.0.draw(x, y, draw_list);
        for op in &mut draw_list.ops[first_new..] {
            if let DrawOp::DrawText { text, .. }
            | DrawOp::DrawTextRight { text, .. }
            | DrawOp::DrawTextCenter { text, .. } = op
            {
                if text.contains([LT, GT]) {
                    *text = text.replace(LT, "<").replace(GT, ">");
                }
            }
        }
    }

    fn split(&self, width: Pt, height: Pt, ctx: &LayoutContext) -> SplitResult {
        match self.0.split(width, height, ctx) {
            SplitResult::Split(first, second) => SplitResult::Split(
                Box::new(TextBlock(first)),
                Box::new(TextBlock(second)),
            ),
            other => other,
        }
    }

    fn height(&self) -> Pt {
        self.0.height()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_tags_are_removed() {
        assert_eq!(strip_markup("<b>136 W</b>"), "136 W");
        assert_eq!(strip_markup("<i>x</i> <B>y</B>"), "x y");
        assert_eq!(strip_markup("regel1<br>regel2<br/>regel3"), "regel1\nregel2\nregel3");
        assert_eq!(strip_markup("a<br />b"), "a\nb");
        assert_eq!(strip_markup("A < B > C"), "A < B > C");
        assert_eq!(strip_markup("U < 0,3 en Rc > 4"), "U < 0,3 en Rc > 4");
        assert_eq!(strip_markup("a <b>< 1,5</b> é<"), "a < 1,5 é<");
    }
}
