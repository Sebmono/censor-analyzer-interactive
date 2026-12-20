# Censor Analyzer Interactive

Edit a pixel-art palette directly on [censor](https://github.com/Quickmarble/censor)'s palette analysis sheet, in your browser. Click a colour in the **LI-HUE** plot or the **LI/CHR** bars, adjust it, and the whole analysis redraws around the change.

**Open it:** https://sebmono.github.io/censor-analyzer-interactive/

![The analysis sheet with the LI-HUE plot highlighted and a colour being edited](docs/screenshot.png)

## What it does

The page shows censor's full analysis sheet for your palette: close colours, internal similarity, lightness and hue plots, spectral and temperature distributions, useful mixes, complementaries and the rest. You can edit colours in three places:

- **LI-HUE plot** (lightness across, hue up the side): click a colour to change its **lightness** and **hue**. Its chroma stays the same.
- **LI/CHR bars** (one row per colour, lightness on the left, chroma on the right): click a colour to change its **lightness** and **chroma (saturation)**. Its hue stays the same.
- **Current palette** strip, right under the sheet: click a colour to type exact **R, G, B** or **hex** values.

Hover either chart and it lights up with a moving dashed outline, and the colour under the cursor gets a ring and its hex code, so you can see what you're about to click. While you edit a colour, it stays outlined in the chart you picked it from and in the palette strip.

The **internal similarity** score is printed in the sheet's header, next to the colour count. Lower means the colours are spread more evenly; censor's author found typical Lospec palettes score between 0.4 and 1.9.

## How to use it

1. **Load a palette** from the panel beside the sheet (below it on a phone): paste hex codes, type a Lospec palette name (such as `dawnbringer-32`) or its URL, or pick an image (every opaque pixel colour becomes a palette entry, up to 256). The page opens with DawnBringer 32.
2. **Hover** the LI-HUE plot or the LI/CHR bars and **click** a colour, or click a colour in the **Current palette** strip.
3. Drag the sliders or type values. The two swatches at the top of the editor show the current and the new colour. On a computer, the chart editors open beside the colour you clicked and the RGB editor opens under the palette strip; on a phone, every editor opens below the sheet so it doesn't cover the charts.
4. Press **Enter** or **Apply** to make the change; **Esc** or **Cancel** to leave it.
5. **Ctrl+Z** (Cmd+Z on a Mac) undoes the last change and **Ctrl+Y** (Cmd+Y, or Cmd+Shift+Z) redoes it. The **Undo** and **Redo** buttons do the same. Every change since the page opened is kept, so you can undo all the way back to where you started. Loading a new palette is a change too.
6. **Save** with **Save PNG (32x)**, a row of 32×32 swatches, or **Save JSON**, in Lospec's format: `{"name": "...", "author": "", "colors": ["rrggbb", ...]}`. The file is named after **Palette name**.

### Things to know

- Lightness, chroma and hue are measured the way censor measures them: CAM16-UCS, under the chosen white point. They are not HSL or HSB values, so they won't match the numbers in Aseprite or Photoshop.
- If a lightness, hue or chroma change asks for a colour outside sRGB, the app keeps the lightness and hue you asked for and lowers chroma until the colour fits, and the editor tells you.
- The app analyses under a **D65** white point, the white a monitor shows. censor itself defaults to 5500 K, which is a little warmer, so colours that look neutral on screen read slightly blue there. You can switch between D65, 5500 K and D50 under **White point**. Changing it doesn't change your colours and isn't part of the undo history.
- The Current palette strip keeps every colour on one row while each swatch can stay at least as wide as DawnBringer 32's swatches on a 412px-wide phone (about 12px). Longer palettes, or narrower screens, wrap onto more rows instead of shrinking the swatches further.
- The LI/CHR bars have room for 199 colours. In a bigger palette the remaining colours don't get a bar, but you can still edit them from the LI-HUE plot or the palette strip.
- A palette can't contain the same colour twice, so an edit that would duplicate another colour is refused.
- Everything runs in your browser and nothing you load or edit is uploaded. The page fetches its fonts from Google Fonts, and palettes from Lospec when you ask it to.

## Credit

The analysis, its widgets and its colour maths are **censor**, by [Quickmarble](https://github.com/Quickmarble), released under the MIT licence: https://github.com/Quickmarble/censor. censor was inspired by DawnBringer's Palette Analyser for GrafX2. This repository starts from censor's full git history, so every upstream commit is here with its original author.

What this project adds:

- A browser build of censor using [wasm-bindgen](https://github.com/wasm-bindgen/wasm-bindgen), replacing the old `stdweb` web build, which censor's README listed as broken.
- An inverse of censor's CAM16-UCS conversion, so values read off the charts can be turned back into colours (`src/edit.rs`).
- A record of where each colour is drawn in the LI-HUE plot and LI/CHR bars, for clicking (`src/layout.rs`).
- The internal similarity score in the sheet header.
- A fix to the LI/CHR bars: censor sized each row without its 1px gap, so palettes of about 47 colours or more lost their last colours from the chart.
- The editing session with full undo and redo, and the exports (`web/src/session.rs`).
- The web page (`www/`).

censor's command-line tool still builds from this repository and works as before; its original documentation is in [docs/censor-cli.md](docs/censor-cli.md).

## Build it yourself

You need Rust (with the `wasm32-unknown-unknown` target), wasm-bindgen's CLI at the exact version the project pins, and Node.js for the tests.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
bash scripts/build-web.sh     # builds www/pkg
node scripts/serve.mjs        # serves www/ at http://127.0.0.1:4517
```

Tests:

```sh
cargo test --workspace              # colour maths, layout, session
node tests/smoke/wasm-smoke.mjs     # the built module loads and renders
npm ci && npx playwright test       # the page, in a real browser
```

On Windows, `PW_CHANNEL=msedge npx playwright test` runs the browser tests in your installed Edge instead of downloading Chromium. On Windows with the GNU Rust toolchain, a C compiler (such as MSYS2's `mingw-w64-x86_64-gcc`) must be on `PATH` to build censor's command-line tool.

`node scripts/screenshot.mjs msedge` regenerates `docs/screenshot.png` from the built app.

Pushing to `main` runs the tests and publishes `www/` to GitHub Pages (`.github/workflows/pages.yml`).

## Licence

MIT, as censor. See [LICENSE](LICENSE).
