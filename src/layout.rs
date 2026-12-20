//! Where the interactive parts of the analysis sheet are, in sheet pixels.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Chart {
    /// The LI-HUE scatter: x is lightness, y is hue.
    LiHue,
    /// The LI/CHR bars on the right: one row per colour.
    LiChr,
}

impl Chart {
    pub fn name(self) -> &'static str {
        match self {
            Chart::LiHue => "lihue",
            Chart::LiChr => "lichr",
        }
    }
}

/// A clickable box for one palette colour inside one chart.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HitTarget {
    pub chart: Chart,
    pub index: usize,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// The whole area of an interactive chart, for hover highlighting.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChartRegion {
    pub chart: Chart,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    pub width: i32,
    pub height: i32,
    pub targets: Vec<HitTarget>,
    pub regions: Vec<ChartRegion>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analyse::render;
    use crate::cache::BigCacher;
    use crate::colour::RGB255;
    use crate::text::Font;

    fn palette() -> Vec<RGB255> {
        ["3f3f74", "cbdbfc", "ac3232", "4b692f", "5b6ee1"]
            .iter()
            .map(|h| {
                let v = u32::from_str_radix(h, 16).unwrap();
                RGB255::new((v >> 16) as u8, (v >> 8) as u8, v as u8)
            })
            .collect()
    }

    fn px(rgba: &[u8], w: i32, x: i32, y: i32) -> RGB255 {
        let i = ((y * w + x) * 4) as usize;
        RGB255::new(rgba[i], rgba[i + 1], rgba[i + 2])
    }

    #[test]
    fn one_target_per_colour_per_chart() {
        let pal = palette();
        let (_, layout) = render(&pal, 5500., false, &mut BigCacher::new(), &Font::new());
        for chart in [Chart::LiHue, Chart::LiChr] {
            let mut idx: Vec<usize> = layout.targets.iter().filter(|t| t.chart == chart).map(|t| t.index).collect();
            idx.sort();
            assert_eq!(idx, vec![0, 1, 2, 3, 4], "{:?}", chart);
        }
        assert_eq!(layout.regions.len(), 2);
        assert_eq!((layout.width, layout.height), (640, 432));
    }

    #[test]
    fn targets_sit_on_their_colour() {
        let pal = palette();
        let (graph, layout) = render(&pal, 5500., false, &mut BigCacher::new(), &Font::new());
        let rgba = graph.rgba();
        assert_eq!(rgba.len(), 640 * 432 * 4);
        for t in &layout.targets {
            let (x, y) = match t.chart {
                Chart::LiHue => (t.x + t.w / 2, t.y + t.h / 2),
                // the lightness bar grows leftwards from the middle gap; its
                // rightmost pixel is always the colour
                Chart::LiChr => (t.x + (t.w - 4) / 2 - 1, t.y),
            };
            assert_eq!(px(&rgba, 640, x, y), pal[t.index], "{:?}", t);
        }
    }

    #[test]
    fn regions_contain_their_targets() {
        let (_, layout) = render(&palette(), 5500., false, &mut BigCacher::new(), &Font::new());
        for t in &layout.targets {
            let r = layout.regions.iter().find(|r| r.chart == t.chart).unwrap();
            assert!(t.x >= r.x && t.y >= r.y && t.x + t.w <= r.x + r.w && t.y + t.h <= r.y + r.h, "{:?} outside {:?}", t, r);
        }
    }

    #[test]
    fn header_shows_internal_similarity() {
        let pal = palette();
        let font = Font::new();
        let (graph, _) = render(&pal, 5500., false, &mut BigCacher::new(), &font);
        let rgba = graph.rgba();
        let bg = px(&rgba, 640, 0, 0);
        let start = 2 + font.str_width("Unique colours in palette: 5") + 4;
        let drawn = (start..start + 60).any(|x| (2..9).any(|y| px(&rgba, 640, x, y) != bg));
        assert!(drawn, "no text right of the colour count");
    }

    fn distinct(n: usize) -> Vec<RGB255> {
        (0..n as u32)
            .map(|i| {
                let v = i.wrapping_mul(2_654_435_761u32) >> 8;
                RGB255::new((v >> 16) as u8, (v >> 8) as u8, v as u8)
            })
            .collect()
    }

    #[test]
    fn every_colour_gets_a_bar_row_in_bigger_palettes() {
        let mut cacher = BigCacher::new();
        let font = Font::new();
        for n in [33, 55, 64, 65, 100, 128, 150] {
            let pal = distinct(n);
            assert_eq!(pal.iter().collect::<std::collections::HashSet<_>>().len(), n);
            let (_, layout) = render(&pal, 6503.51, false, &mut cacher, &font);
            let rows = layout.targets.iter().filter(|t| t.chart == Chart::LiChr).count();
            assert_eq!(rows, n, "{} colours, {} rows", n, rows);
            let region = layout.regions.iter().find(|r| r.chart == Chart::LiChr).unwrap();
            for t in layout.targets.iter().filter(|t| t.chart == Chart::LiChr) {
                assert!(t.y + t.h <= region.y + region.h, "row {} spills out at n={}", t.index, n);
            }
        }
    }
}
