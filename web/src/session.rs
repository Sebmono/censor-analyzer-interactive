//! One editing session: the palette, its full undo/redo history, colour
//! edits made through the charts, and exports. Plain Rust, so it is tested
//! natively; `lib.rs` exposes it to JavaScript.

use censor_analyser::cache::BigCacher;
use censor_analyser::colour::{CAT16Illuminant, CIExy, RGB255};
use censor_analyser::edit::{from_jch, jch_of, Edited, Jch};
use censor_analyser::layout::Layout;
use censor_analyser::loader::check_palette;
use censor_analyser::palette::Palette;
use censor_analyser::text::Font;

#[derive(Clone, Debug, PartialEq)]
pub struct ColourInfo {
    pub hex: String,
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub J: f32,
    pub C: f32,
    pub h: f32,
}

pub struct Session {
    history: Vec<Vec<RGB255>>,
    cursor: usize,
    T: f32,
    cacher: BigCacher,
    font: Font,
}

pub fn hex(c: RGB255) -> String {
    format!("{:02x}{:02x}{:02x}", c.r, c.g, c.b)
}

/// Parses `rrggbb` or `#rrggbb`, ignoring surrounding whitespace.
pub fn parse_hex(s: &str) -> Result<RGB255, String> {
    let d = s.trim().trim_start_matches('#');
    if d.len() != 6 || !d.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!("\"{}\" is not a 6-digit hex colour", s.trim()));
    }
    let v = u32::from_str_radix(d, 16).map_err(|e| e.to_string())?;
    Ok(RGB255::new((v >> 16) as u8, (v >> 8) as u8, v as u8))
}

fn parse_palette(hexes: &[String]) -> Result<Vec<RGB255>, String> {
    let colours = hexes.iter().map(|h| parse_hex(h)).collect::<Result<Vec<_>, _>>()?;
    check_palette(&colours).map_err(|e| e.to_string())?;
    Ok(colours)
}

impl Session {
    pub fn new(hexes: &[String], T: f32) -> Result<Self, String> {
        Ok(Self {
            history: vec![parse_palette(hexes)?],
            cursor: 0,
            T,
            cacher: BigCacher::new(),
            font: Font::new(),
        })
    }

    pub fn colours(&self) -> &[RGB255] {
        &self.history[self.cursor]
    }

    pub fn hexes(&self) -> Vec<String> {
        self.colours().iter().map(|&c| hex(c)).collect()
    }

    pub fn temperature(&self) -> f32 {
        self.T
    }

    fn ill(&self) -> CAT16Illuminant {
        CAT16Illuminant::new(CIExy::from_T(self.T))
    }

    pub fn render(&mut self) -> (Vec<u8>, Layout) {
        let colours = self.history[self.cursor].clone();
        let (graph, layout) = censor_analyser::analyse::render(&colours, self.T, false, &mut self.cacher, &self.font);
        (graph.rgba(), layout)
    }

    pub fn iss(&self) -> f32 {
        Palette::new(self.colours().to_vec(), &self.ill(), false).internal_similarity()
    }

    pub fn info(&self, i: usize) -> ColourInfo {
        let c = self.colours()[i];
        let j = jch_of(c, &self.ill());
        ColourInfo { hex: hex(c), r: c.r, g: c.g, b: c.b, J: j.J, C: j.C, h: j.h }
    }

    /// Lightness, chroma and hue of any colour, as the charts measure them.
    pub fn describe(&self, rgb: RGB255) -> Jch {
        jch_of(rgb, &self.ill())
    }

    /// Colour `i` with new lightness and hue, keeping its chroma.
    pub fn preview_li_hue(&self, i: usize, J: f32, h: f32) -> Edited {
        let C = self.info(i).C;
        from_jch(Jch { J, C, h }, &self.ill())
    }

    /// Colour `i` with new lightness and chroma, keeping its hue.
    pub fn preview_li_chr(&self, i: usize, J: f32, C: f32) -> Edited {
        let h = self.info(i).h;
        from_jch(Jch { J, C, h }, &self.ill())
    }

    /// Replaces colour `i`. `Ok(false)` when nothing changes; an error when
    /// the colour is already elsewhere in the palette.
    pub fn set_colour(&mut self, i: usize, rgb: RGB255) -> Result<bool, String> {
        let current = self.colours();
        if i >= current.len() {
            return Err(format!("there is no colour {}", i));
        }
        if current[i] == rgb {
            return Ok(false);
        }
        if let Some(j) = current.iter().position(|&c| c == rgb) {
            return Err(format!("#{} is already colour {} of the palette", hex(rgb), j + 1));
        }
        let mut next = current.to_vec();
        next[i] = rgb;
        self.push(next);
        Ok(true)
    }

    pub fn replace_palette(&mut self, hexes: &[String]) -> Result<(), String> {
        let next = parse_palette(hexes)?;
        if next != self.colours() {
            self.push(next);
        }
        Ok(())
    }

    fn push(&mut self, next: Vec<RGB255>) {
        self.history.truncate(self.cursor + 1);
        self.history.push(next);
        self.cursor += 1;
    }

    pub fn can_undo(&self) -> bool {
        self.cursor > 0
    }

    pub fn can_redo(&self) -> bool {
        self.cursor + 1 < self.history.len()
    }

    pub fn undo(&mut self) -> bool {
        let ok = self.can_undo();
        if ok { self.cursor -= 1; }
        ok
    }

    pub fn redo(&mut self) -> bool {
        let ok = self.can_redo();
        if ok { self.cursor += 1; }
        ok
    }

    /// Changes made so far and the number of steps that can be redone.
    pub fn history_position(&self) -> (usize, usize) {
        (self.cursor, self.history.len() - 1 - self.cursor)
    }

    /// Changes the white point the analysis uses. Not an edit of the palette,
    /// so it is not part of the undo history.
    pub fn set_temperature(&mut self, T: f32) {
        self.T = T;
    }

    /// The palette in Lospec's JSON format.
    pub fn export_json(&self, name: &str) -> String {
        serde_json::to_string_pretty(&serde_json::json!({
            "name": name,
            "author": "",
            "colors": self.hexes(),
        }))
        .unwrap()
    }

    /// One row of 32×32 swatches, in palette order.
    pub fn export_png_32x(&self) -> Vec<u8> {
        let colours = self.colours();
        let mut img = image::RgbImage::new(32 * colours.len() as u32, 32);
        for (x, _, p) in img.enumerate_pixels_mut() {
            let c = colours[(x / 32) as usize];
            *p = image::Rgb([c.r, c.g, c.b]);
        }
        let mut out = vec![];
        image::codecs::png::PngEncoder::new(&mut out)
            .encode(img.as_raw(), img.width(), img.height(), image::ColorType::Rgb8)
            .unwrap();
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hexes(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    fn start() -> Session {
        Session::new(&hexes(&["3f3f74", "cbdbfc", "ac3232", "4b692f", "5b6ee1"]), 5500.).unwrap()
    }

    #[test]
    fn parses_hex_with_or_without_hash() {
        assert_eq!(parse_hex(" #AC3232 ").unwrap(), RGB255::new(0xac, 0x32, 0x32));
        assert_eq!(parse_hex("ac3232").unwrap(), RGB255::new(0xac, 0x32, 0x32));
        assert!(parse_hex("#ac323").is_err());
        assert!(parse_hex("zz3232").is_err());
    }

    #[test]
    fn rejects_bad_palettes() {
        assert!(Session::new(&hexes(&["3f3f74"]), 5500.).is_err());
        assert!(Session::new(&hexes(&["3f3f74", "3F3F74"]), 5500.).is_err());
        assert!(Session::new(&hexes(&["3f3f74", "nope"]), 5500.).is_err());
    }

    #[test]
    fn undo_and_redo_walk_the_whole_history() {
        let mut s = start();
        let original = s.hexes();
        for i in 0..5u8 {
            s.set_colour(2, RGB255::new(200, 60 + i, 40)).unwrap();
        }
        let last = s.hexes();
        assert!(!s.can_redo());
        for _ in 0..5 { assert!(s.undo()); }
        assert_eq!(s.hexes(), original);
        assert!(!s.can_undo());
        assert!(!s.undo());
        for _ in 0..5 { assert!(s.redo()); }
        assert_eq!(s.hexes(), last);
        assert!(!s.redo());
    }

    #[test]
    fn a_new_edit_after_undo_drops_the_redo_branch() {
        let mut s = start();
        s.set_colour(0, RGB255::new(1, 2, 3)).unwrap();
        s.undo();
        s.set_colour(0, RGB255::new(4, 5, 6)).unwrap();
        assert!(!s.can_redo());
        assert_eq!(s.hexes()[0], "040506");
        s.undo();
        assert_eq!(s.hexes()[0], "3f3f74");
    }

    #[test]
    fn duplicate_and_unchanged_edits_are_refused_without_history() {
        let mut s = start();
        assert!(s.set_colour(0, RGB255::new(0xcb, 0xdb, 0xfc)).is_err());
        assert_eq!(s.set_colour(0, RGB255::new(0x3f, 0x3f, 0x74)), Ok(false));
        assert!(!s.can_undo());
    }

    #[test]
    fn replacing_the_palette_is_undoable() {
        let mut s = start();
        s.replace_palette(&hexes(&["000000", "ffffff"])).unwrap();
        assert_eq!(s.hexes(), vec!["000000", "ffffff"]);
        s.undo();
        assert_eq!(s.hexes().len(), 5);
    }

    #[test]
    fn previews_keep_the_other_coordinate() {
        let s = start();
        let before = s.info(2);
        let e = s.preview_li_hue(2, before.J + 10., before.h);
        let after = jch_of(e.rgb, &CAT16Illuminant::new(CIExy::from_T(5500.)));
        assert!((after.J - (before.J + 10.)).abs() < 1.);
        let e = s.preview_li_chr(4, s.info(4).J, 5.);
        let after = jch_of(e.rgb, &CAT16Illuminant::new(CIExy::from_T(5500.)));
        assert!((after.C - 5.).abs() < 1.5, "chroma {}", after.C);
    }

    #[test]
    fn info_reports_censor_values() {
        let s = start();
        let i = s.info(2);
        assert_eq!((i.hex.as_str(), i.r, i.g, i.b), ("ac3232", 0xac, 0x32, 0x32));
        let j = jch_of(RGB255::new(0xac, 0x32, 0x32), &CAT16Illuminant::new(CIExy::from_T(5500.)));
        assert_eq!((i.J, i.C, i.h), (j.J, j.C, j.h));
    }

    #[test]
    fn json_export_matches_lospec() {
        let s = start();
        let v: serde_json::Value = serde_json::from_str(&s.export_json("My \"pal\"")).unwrap();
        assert_eq!(v["name"], "My \"pal\"");
        assert_eq!(v["author"], "");
        assert_eq!(v["colors"], serde_json::json!(["3f3f74", "cbdbfc", "ac3232", "4b692f", "5b6ee1"]));
    }

    #[test]
    fn png_export_is_32x_swatches_in_order() {
        let s = start();
        let img = image::load_from_memory(&s.export_png_32x()).unwrap().to_rgb8();
        assert_eq!(img.dimensions(), (160, 32));
        for (i, c) in s.colours().iter().enumerate() {
            for (x, y) in [(32 * i as u32, 0), (32 * i as u32 + 31, 31)] {
                assert_eq!(img.get_pixel(x, y).0, [c.r, c.g, c.b]);
            }
        }
    }

    #[test]
    fn render_reports_layout_and_reuses_the_cache() {
        let mut s = start();
        let t0 = std::time::Instant::now();
        let (rgba, layout) = s.render();
        let first = t0.elapsed();
        assert_eq!(rgba.len(), 640 * 432 * 4);
        assert_eq!(layout.targets.len(), 10);
        s.set_colour(2, RGB255::new(10, 200, 30)).unwrap();
        let t1 = std::time::Instant::now();
        s.render();
        assert!(t1.elapsed() < first, "second render {:?} not faster than first {:?}", t1.elapsed(), first);
    }

    #[test]
    fn temperature_changes_are_not_history() {
        let mut s = start();
        s.set_temperature(6503.51);
        assert!(!s.can_undo());
        assert!((s.iss() - Palette::new(s.colours().to_vec(), &CAT16Illuminant::new(CIExy::from_T(6503.51)), false).internal_similarity()).abs() < 1e-6);
    }

    #[test]
    fn describe_reads_any_colour() {
        let s = start();
        let d = s.describe(RGB255::new(0xac, 0x32, 0x32));
        assert_eq!(d, jch_of(RGB255::new(0xac, 0x32, 0x32), &CAT16Illuminant::new(CIExy::from_T(5500.))));
    }
}
