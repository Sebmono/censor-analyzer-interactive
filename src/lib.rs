#![allow(non_snake_case)]
//! censor as a library: the palette analysis sheet, its colour maths and
//! (on native targets) the CLI helpers. Original work by Quickmarble:
//! https://github.com/Quickmarble/censor

pub mod util;
pub mod colour;
pub mod edit;
pub mod palette;
pub mod text;
pub mod cache;
pub mod graph;
pub mod widget;
pub mod analyse;
pub mod layout;
pub mod loader;
pub mod metadata;
#[cfg(not(target_arch = "wasm32"))]
pub mod daemon;
#[cfg(not(target_arch = "wasm32"))]
pub mod dither;
