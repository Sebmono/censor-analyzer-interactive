#![allow(non_snake_case)]
//! Browser bindings for the censor palette analyser.
//!
//! `App` wraps a [`session::Session`] for JavaScript. Structured results
//! (layout, colour info, previews) cross the boundary as JSON strings.

pub mod session;

use censor_analyser::layout::Layout;
use serde_json::json;
use session::{hex, parse_hex, Session};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct App {
    session: Session,
    layout: Option<Layout>,
}

fn split_hexes(list: &str) -> Vec<String> {
    list.split(|c: char| c == ',' || c == ';' || c.is_whitespace())
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

fn err(e: String) -> JsError {
    JsError::new(&e)
}

#[wasm_bindgen]
impl App {
    /// `hexes`: colours separated by commas, semicolons or whitespace.
    #[wasm_bindgen(constructor)]
    pub fn new(hexes: &str, temperature: f32) -> Result<App, JsError> {
        let session = Session::new(&split_hexes(hexes), temperature).map_err(err)?;
        Ok(App { session, layout: None })
    }

    /// Renders the sheet; returns RGBA bytes (see `layout()` for its size).
    pub fn render(&mut self) -> Vec<u8> {
        let (rgba, layout) = self.session.render();
        self.layout = Some(layout);
        rgba
    }

    /// Layout of the last render as JSON:
    /// `{width, height, regions: [{chart, x, y, w, h}], targets: [{chart, index, x, y, w, h}]}`.
    pub fn layout(&self) -> String {
        let Some(l) = &self.layout else { return "null".into() };
        json!({
            "width": l.width,
            "height": l.height,
            "regions": l.regions.iter().map(|r| json!({
                "chart": r.chart.name(), "x": r.x, "y": r.y, "w": r.w, "h": r.h
            })).collect::<Vec<_>>(),
            "targets": l.targets.iter().map(|t| json!({
                "chart": t.chart.name(), "index": t.index, "x": t.x, "y": t.y, "w": t.w, "h": t.h
            })).collect::<Vec<_>>(),
        })
        .to_string()
    }

    pub fn hexes(&self) -> Vec<String> {
        self.session.hexes()
    }

    pub fn iss(&self) -> f32 {
        self.session.iss()
    }

    /// `{hex, r, g, b, lightness, chroma, hue}` for colour `i`.
    pub fn info(&self, i: usize) -> String {
        let c = self.session.info(i);
        json!({ "hex": c.hex, "r": c.r, "g": c.g, "b": c.b,
                "lightness": c.J, "chroma": c.C, "hue": c.h })
        .to_string()
    }

    /// `{lightness, chroma, hue}` of any `#rrggbb` colour.
    pub fn describe(&self, hex: &str) -> Result<String, JsError> {
        let j = self.session.describe(parse_hex(hex).map_err(err)?);
        Ok(json!({ "lightness": j.J, "chroma": j.C, "hue": j.h }).to_string())
    }

    /// Colour `i` with new lightness and hue: `{hex, chromaReduced}`.
    pub fn preview_li_hue(&self, i: usize, lightness: f32, hue: f32) -> String {
        let e = self.session.preview_li_hue(i, lightness, hue);
        json!({ "hex": hex(e.rgb), "chromaReduced": e.chroma_reduced }).to_string()
    }

    /// Colour `i` with new lightness and chroma: `{hex, chromaReduced}`.
    pub fn preview_li_chr(&self, i: usize, lightness: f32, chroma: f32) -> String {
        let e = self.session.preview_li_chr(i, lightness, chroma);
        json!({ "hex": hex(e.rgb), "chromaReduced": e.chroma_reduced }).to_string()
    }

    /// Sets colour `i`; false when it was already that colour.
    pub fn set_colour(&mut self, i: usize, hex: &str) -> Result<bool, JsError> {
        let rgb = parse_hex(hex).map_err(err)?;
        self.session.set_colour(i, rgb).map_err(err)
    }

    pub fn replace_palette(&mut self, hexes: &str) -> Result<(), JsError> {
        self.session.replace_palette(&split_hexes(hexes)).map_err(err)
    }

    pub fn undo(&mut self) -> bool {
        self.session.undo()
    }

    pub fn redo(&mut self) -> bool {
        self.session.redo()
    }

    pub fn can_undo(&self) -> bool {
        self.session.can_undo()
    }

    pub fn can_redo(&self) -> bool {
        self.session.can_redo()
    }

    /// Changes made so far.
    pub fn changes(&self) -> usize {
        self.session.history_position().0
    }

    pub fn temperature(&self) -> f32 {
        self.session.temperature()
    }

    pub fn set_temperature(&mut self, t: f32) {
        self.session.set_temperature(t)
    }

    pub fn export_json(&self, name: &str) -> String {
        self.session.export_json(name)
    }

    pub fn export_png(&self) -> Vec<u8> {
        self.session.export_png_32x()
    }
}
