//! Editing colours by their CAM16-UCS lightness, chroma and hue: the
//! inverse of `CAM16UCS::of`, plus mapping back into the sRGB gamut.

use crate::colour::*;

/// A colour as censor's charts show it: `J` is censor's lightness (J′, 0–100),
/// `C` its chroma, `h` the hue angle of (a′, b′) in degrees, 0–360.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Jch {
    pub J: f32,
    pub C: f32,
    pub h: f32,
}

/// The sRGB colour an edit produces, and whether chroma had to be lowered
/// to bring it inside sRGB.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Edited {
    pub rgb: RGB255,
    pub chroma_reduced: bool,
}

pub fn jch_of(rgb: RGB255, ill: &CAT16Illuminant) -> Jch {
    let c = CAM16UCS::of(CIEXYZ::from(rgb), ill);
    let h = c.b.atan2(c.a).to_degrees().rem_euclid(360.);
    Jch { J: c.J, C: c.C, h }
}

/// The sRGB colour with lightness `J` and hue `h` closest to chroma `C`:
/// exactly `C` when it fits in sRGB, otherwise the largest chroma that does.
pub fn from_jch(target: Jch, ill: &CAT16Illuminant) -> Edited {
    let J = (target.J as f64).clamp(0., 100.);
    let C = (target.C as f64).max(0.);
    let h = (target.h as f64).rem_euclid(360.);
    let exact = linear_rgb(J, C, h, ill);
    if in_gamut(exact) {
        return Edited { rgb: encode(exact), chroma_reduced: false };
    }
    let grey = linear_rgb(J, 0., h, ill);
    if !in_gamut(grey) {
        return Edited { rgb: encode(grey), chroma_reduced: true };
    }
    let (mut lo, mut hi) = (0., C);
    for _ in 0..30 {
        let mid = (lo + hi) / 2.;
        if in_gamut(linear_rgb(J, mid, h, ill)) { lo = mid } else { hi = mid }
    }
    Edited { rgb: encode(linear_rgb(J, lo, h, ill)), chroma_reduced: true }
}

const EPS: f64 = 1e-4;

fn in_gamut(c: [f64; 3]) -> bool {
    c.iter().all(|&x| x.is_finite() && x >= -EPS && x <= 1. + EPS)
}

/// Linear sRGB (0–1) of censor's (J′, C, h). Inverse of `CAM16UCS::of`.
fn linear_rgb(Jp: f64, C: f64, h_deg: f64, ill: &CAT16Illuminant) -> [f64; 3] {
    let n = ill.n as f64;
    let J = Jp / (1.7 - 0.007 * Jp);
    if J <= 0. {
        return [0., 0., 0.];
    }
    let hr = h_deg.to_radians();
    let t = (C / ((J / 100.).sqrt() * (1.64 - 0.29f64.powf(n)).powf(0.73))).powf(1. / 0.9);
    let A = ill.A_w as f64 * (J / 100.).powf(1. / (ill.Sc as f64 * ill.z as f64));
    let e_t = 0.25 * ((hr + 2.).cos() + 3.8);
    let p2 = A / ill.N_bb as f64 + 0.305;
    let p3 = 21. / 20.;
    let (a, b) = if t == 0. {
        (0., 0.)
    } else {
        let p1 = (50000. / 13.) * ill.SN_c as f64 * ill.N_cb as f64 * e_t / t;
        let (s, c) = hr.sin_cos();
        if s.abs() >= c.abs() {
            let p4 = p1 / s;
            let b = p2 * (2. + p3) * (460. / 1403.)
                / (p4 + (2. + p3) * (220. / 1403.) * (c / s) - 27. / 1403. + p3 * (6300. / 1403.));
            (b * c / s, b)
        } else {
            let p5 = p1 / c;
            let a = p2 * (2. + p3) * (460. / 1403.)
                / (p5 + (2. + p3) * (220. / 1403.) - (27. / 1403. - p3 * (6300. / 1403.)) * (s / c));
            (a, a * s / c)
        }
    };
    let Ra = (460. * p2 + 451. * a + 288. * b) / 1403.;
    let Ga = (460. * p2 - 891. * a - 261. * b) / 1403.;
    let Ba = (460. * p2 - 220. * a - 6300. * b) / 1403.;
    let F_L = ill.F_L as f64;
    let unadapt = |x: f64| {
        let y = (x - 0.1).abs();
        (x - 0.1).signum() * (100. / F_L) * (27.13 * y / (400. - y)).powf(1. / 0.42)
    };
    let rgb_c = [
        unadapt(Ra) / ill.D_R as f64,
        unadapt(Ga) / ill.D_G as f64,
        unadapt(Ba) / ill.D_B as f64,
    ];
    let xyz = mul(&inverse(&M16), rgb_c);
    mul(&inverse(&SRGB_TO_XYZ), [xyz[0] / 100., xyz[1] / 100., xyz[2] / 100.])
}

/// The matrices `CAM16UCS::of` and `CIEXYZ::from(RGB1)` use.
const M16: [[f64; 3]; 3] = [
    [0.401288, 0.650173, -0.051461],
    [-0.250268, 1.204414, 0.045854],
    [-0.002079, 0.048952, 0.953127],
];
const SRGB_TO_XYZ: [[f64; 3]; 3] = [
    [0.4124, 0.3576, 0.1805],
    [0.2126, 0.7152, 0.0722],
    [0.0193, 0.1192, 0.9505],
];

fn mul(m: &[[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2])
}

fn inverse(m: &[[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let [[a, b, c], [d, e, f], [g, h, i]] = *m;
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    [
        [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
        [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
        [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
    ]
}

/// Linear sRGB to 8-bit, inverting censor's `ungamma` exactly.
fn encode(c: [f64; 3]) -> RGB255 {
    let g = |x: f64| {
        let x = x.clamp(0., 1.);
        let v = if x <= 0.04045 * 25. / 323. {
            x * 323. / 25.
        } else {
            (211. * x.powf(5. / 12.) - 11.) / 200.
        };
        (v * 255.).round().clamp(0., 255.) as u8
    };
    RGB255::new(g(c[0]), g(c[1]), g(c[2]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ill() -> CAT16Illuminant {
        CAT16Illuminant::new(CIExy::from_T(5500.))
    }

    #[test]
    fn round_trip_rgb_grid() {
        for ill in [ill(), CAT16Illuminant::new(CIExy::from_T(6503.51))] {
            for r in (0..=255).step_by(17) {
                for g in (0..=255).step_by(17) {
                    for b in (0..=255).step_by(17) {
                        let c = RGB255::new(r as u8, g as u8, b as u8);
                        let e = from_jch(jch_of(c, &ill), &ill);
                        assert!(!e.chroma_reduced, "{:?} flagged out of gamut", c);
                        assert_eq!(e.rgb, c, "round trip failed for {:?}", c);
                    }
                }
            }
        }
    }

    #[test]
    fn readout_matches_censor_cam16() {
        let ill = ill();
        let c = RGB255::new(0xac, 0x32, 0x32);
        let cam = CAM16UCS::of(CIEXYZ::from(c), &ill);
        let j = jch_of(c, &ill);
        assert_eq!(j.J, cam.J);
        assert_eq!(j.C, cam.C);
        let h = cam.b.atan2(cam.a).to_degrees().rem_euclid(360.);
        assert!((j.h - h).abs() < 1e-3);
    }

    #[test]
    fn out_of_gamut_lowers_chroma_keeps_lightness_and_hue() {
        let ill = ill();
        let e = from_jch(Jch { J: 90., C: 120., h: 270. }, &ill);
        assert!(e.chroma_reduced);
        let back = jch_of(e.rgb, &ill);
        assert!((back.J - 90.).abs() < 1.5, "lightness drifted: {}", back.J);
        let d = (back.h - 270.).abs();
        assert!(d.min(360. - d) < 4., "hue drifted: {}", back.h);
        assert!(back.C < 120.);
    }

    #[test]
    fn lightness_edit_keeps_hue() {
        let ill = ill();
        let start = jch_of(RGB255::new(0x45, 0x28, 0x3c), &ill);
        let e = from_jch(Jch { J: start.J + 15., ..start }, &ill);
        let back = jch_of(e.rgb, &ill);
        assert!((back.J - (start.J + 15.)).abs() < 1.0);
        let d = (back.h - start.h).abs();
        assert!(d.min(360. - d) < 3., "hue drifted {} -> {}", start.h, back.h);
    }
}
