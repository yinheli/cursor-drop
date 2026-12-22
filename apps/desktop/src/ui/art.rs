use cpui::{Color, Painter, Rect};

use super::theme::Palette;

#[inline]
pub fn fill_circle(p: &mut Painter<'_>, cx: f32, cy: f32, r: f32, color: Color) {
    p.rounded(Rect::new(cx - r, cy - r, r * 2.0, r * 2.0), r, color);
}

/// Draws the shared CursorDrop "landed cursor" mark within `rect`, keeping aspect.
/// Coordinates follow the 32-unit grid mirrored by the website header and icon generator.
pub fn draw_mark(p: &mut Painter<'_>, rect: Rect, beam: Color, dot: Color) {
    let s = rect.w.min(rect.h) / 32.0;
    let ox = rect.x + (rect.w - 32.0 * s) / 2.0;
    let oy = rect.y + (rect.h - 32.0 * s) / 2.0;
    let px = |x: f32| ox + x * s;
    let py = |y: f32| oy + y * s;
    let stroke = 2.65 * s;
    p.line((px(9.4), py(6.6)), (px(17.6), py(6.6)), stroke, beam);
    p.line((px(13.5), py(6.6)), (px(13.5), py(25.4)), stroke, beam);
    p.line((px(9.4), py(25.4)), (px(17.6), py(25.4)), stroke, beam);
    fill_circle(p, px(23.9), py(22.3), 3.2 * s, dot);
}

pub fn draw_sliders(p: &mut Painter<'_>, rect: Rect, color: Color) {
    let s = rect.w.min(rect.h) / 18.0;
    let ox = rect.x + (rect.w - 18.0 * s) / 2.0;
    let oy = rect.y + (rect.h - 18.0 * s) / 2.0;
    let px = |x: f32| ox + x * s;
    let py = |y: f32| oy + y * s;
    let stroke = 1.5 * s;
    let rows: [(f32, f32, f32, f32, f32, f32); 3] = [
        (5.2, 3.0, 4.3, 7.7, 15.0, 6.2),
        (9.0, 3.0, 9.9, 13.7, 15.0, 11.9),
        (12.8, 3.0, 5.5, 9.9, 15.0, 8.2),
    ];
    for (y, a1, b1, a2, b2, knob_x) in rows {
        p.line((px(a1), py(y)), (px(b1), py(y)), stroke, color);
        p.line((px(a2), py(y)), (px(b2), py(y)), stroke, color);
        p.circle((px(knob_x), py(y)), 1.7 * s, stroke, color);
    }
}

pub fn draw_chevron_left(p: &mut Painter<'_>, rect: Rect, color: Color) {
    let s = rect.w.min(rect.h) / 18.0;
    let ox = rect.x + (rect.w - 18.0 * s) / 2.0;
    let oy = rect.y + (rect.h - 18.0 * s) / 2.0;
    let stroke = 1.6 * s;
    p.line(
        (ox + 11.0 * s, oy + 4.2 * s),
        (ox + 6.2 * s, oy + 9.0 * s),
        stroke,
        color,
    );
    p.line(
        (ox + 6.2 * s, oy + 9.0 * s),
        (ox + 11.0 * s, oy + 13.8 * s),
        stroke,
        color,
    );
}

pub fn draw_chevron_right(p: &mut Painter<'_>, rect: Rect, color: Color) {
    let s = rect.w.min(rect.h) / 16.0;
    let ox = rect.x + (rect.w - 16.0 * s) / 2.0;
    let oy = rect.y + (rect.h - 16.0 * s) / 2.0;
    let stroke = 1.5 * s;
    p.line(
        (ox + 6.0 * s, oy + 3.5 * s),
        (ox + 10.5 * s, oy + 8.0 * s),
        stroke,
        color,
    );
    p.line(
        (ox + 10.5 * s, oy + 8.0 * s),
        (ox + 6.0 * s, oy + 12.5 * s),
        stroke,
        color,
    );
}

pub fn draw_check(p: &mut Painter<'_>, rect: Rect, color: Color) {
    let s = rect.w.min(rect.h) / 16.0;
    let ox = rect.x + (rect.w - 16.0 * s) / 2.0;
    let oy = rect.y + (rect.h - 16.0 * s) / 2.0;
    let stroke = 1.8 * s;
    p.line(
        (ox + 3.4 * s, oy + 8.4 * s),
        (ox + 6.4 * s, oy + 11.4 * s),
        stroke,
        color,
    );
    p.line(
        (ox + 6.4 * s, oy + 11.4 * s),
        (ox + 12.6 * s, oy + 4.6 * s),
        stroke,
        color,
    );
}

fn rr(p: &mut Painter<'_>, x: f32, y: f32, w: f32, h: f32, r: f32, color: Color) {
    p.rounded(Rect::new(x, y, w, h), r, color);
}

pub fn paint_theme_swatch(p: &mut Painter<'_>, theme_id: &str, rect: Rect) {
    let sx = rect.w / 40.0;
    let sy = rect.h / 27.0;
    let r = |x: f32, y: f32, w: f32, h: f32| {
        Rect::new(rect.x + x * sx, rect.y + y * sy, w * sx, h * sy)
    };
    let rad = |v: f32| (v * sx).min(v * sy);
    let white_a = |alpha: f32| Color::hex(0xffffff).alpha(alpha);
    let col_a = |hex: u32, alpha: f32| Color::hex(hex).alpha(alpha);

    match theme_id {
        "jian" => {
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, Color::hex(0xf4ecdc));
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, col_a(0x3c2814, 0.16));
            p.rounded(r(1.2, 1.7, 37.6, 23.6), 4.4 * sx, Color::hex(0xf4ecdc));
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 8.0 * sy,
                16.0 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x2b241c, 0.70),
            );
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 12.5 * sy,
                10.0 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x2b241c, 0.36),
            );
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 17.0 * sy,
                13.0 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x2b241c, 0.22),
            );
            fill_circle(
                p,
                rect.x + 30.5 * sx,
                rect.y + 18.0 * sy,
                3.1 * sx.min(sy),
                Color::hex(0xb23a27),
            );
        }
        "yehang" => {
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, Color::hex(0x131a1c));
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, white_a(0.12));
            p.rounded(r(1.2, 1.7, 37.6, 23.6), 4.4 * sx, Color::hex(0x131a1c));
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 9.0 * sy,
                11.0 * sx,
                2.0 * sy,
                rad(1.0),
                Color::hex(0x3a4c4e),
            );
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 16.0 * sy,
                19.0 * sx,
                2.0 * sy,
                rad(1.0),
                Color::hex(0x8fdc9f),
            );
            fill_circle(
                p,
                rect.x + 30.5 * sx,
                rect.y + 17.0 * sy,
                2.7 * sx.min(sy),
                Color::hex(0xffc46b),
            );
        }
        "sudi" => {
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, Color::hex(0xf1d688));
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, col_a(0x503c0a, 0.18));
            p.rounded(r(1.2, 1.7, 37.6, 23.6), 4.4 * sx, Color::hex(0xf1d688));
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 7.0 * sy,
                16.0 * sx,
                5.0 * sy,
                rad(1.4),
                Color::hex(0x2748c7),
            );
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 15.5 * sy,
                10.0 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x3a3323, 0.72),
            );
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 19.0 * sy,
                6.5 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x3a3323, 0.42),
            );
            fill_circle(
                p,
                rect.x + 30.5 * sx,
                rect.y + 18.0 * sy,
                3.0 * sx.min(sy),
                Color::hex(0xe04b32),
            );
        }
        "liuxian" => {
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, Color::hex(0xe3ebe6));
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, col_a(0x1e3c2d, 0.14));
            p.rounded(r(1.2, 1.7, 37.6, 23.6), 4.4 * sx, Color::hex(0xe3ebe6));
            p.rounded(
                r(20.0, 6.0, 14.0, 7.0),
                3.5 * sx.min(sy),
                Color::hex(0xef8a70),
            );
            p.rounded(
                r(6.0, 14.5, 16.0, 7.5),
                3.75 * sx.min(sy),
                col_a(0x1e3c2d, 0.16),
            );
            p.rounded(
                r(6.6, 15.1, 14.8, 6.3),
                3.15 * sx.min(sy),
                Color::hex(0xfbfaf7),
            );
            for dx in [10.5f32, 14.5, 18.5] {
                fill_circle(
                    p,
                    rect.x + dx * sx,
                    rect.y + 18.3 * sy,
                    0.9 * sx.min(sy),
                    Color::hex(0x6c8577),
                );
            }
        }
        "luozitai" => {
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, Color::hex(0xd5d0c4));
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, col_a(0x282319, 0.16));
            p.rounded(r(1.2, 1.7, 37.6, 23.6), 4.4 * sx, Color::hex(0xd5d0c4));
            rr(
                p,
                rect.x + 6.0 * sx,
                rect.y + 5.5 * sy,
                20.0 * sx,
                11.5 * sy,
                rad(2.3),
                Color::hex(0x22241f),
            );
            rr(
                p,
                rect.x + 9.0 * sx,
                rect.y + 9.0 * sy,
                9.0 * sx,
                1.7 * sy,
                rad(0.85),
                col_a(0xf0ece0, 0.85),
            );
            rr(
                p,
                rect.x + 9.0 * sx,
                rect.y + 12.2 * sy,
                5.0 * sx,
                1.7 * sy,
                rad(0.85),
                Color::hex(0xff9a72),
            );
            rr(
                p,
                rect.x + 29.0 * sx,
                rect.y + 14.5 * sy,
                6.0 * sx,
                6.0 * sy,
                rad(1.6),
                Color::hex(0xff6a3d),
            );
            fill_circle(
                p,
                rect.x + 33.5 * sx,
                rect.y + 8.0 * sy,
                1.2 * sx.min(sy),
                col_a(0x22241f, 0.45),
            );
        }
        _ => {
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, Color::hex(0xdcd7cc));
            p.rounded(r(0.5, 1.0, 39.0, 25.0), 5.0 * sx, col_a(0x282319, 0.16));
            p.rounded(r(1.2, 1.7, 37.6, 23.6), 4.4 * sx, Color::hex(0xdcd7cc));
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 8.0 * sy,
                15.0 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x282319, 0.62),
            );
            rr(
                p,
                rect.x + 7.0 * sx,
                rect.y + 13.0 * sy,
                10.0 * sx,
                2.0 * sy,
                rad(1.0),
                col_a(0x282319, 0.35),
            );
            fill_circle(
                p,
                rect.x + 30.5 * sx,
                rect.y + 17.5 * sy,
                3.0 * sx.min(sy),
                Color::hex(0xd0784e),
            );
        }
    }
}

/// Encoding (version selection, ECL/M error correction, masking, Reed–Solomon) is done by the
/// `fast_qr` library; this struct only flattens its matrix into bools for CPUI canvas painting.
#[derive(Clone, Debug)]
pub struct QrMatrix {
    pub size: usize,
    pub cells: Vec<bool>,
}

impl QrMatrix {
    pub fn encode(data: &str) -> Option<Self> {
        let mut builder = fast_qr::QRBuilder::new(data.as_bytes().to_vec());
        builder.ecl(fast_qr::ECL::M);
        let code = builder.build().ok()?;
        let size = code.size;
        let mut cells = Vec::with_capacity(size * size);
        for row in 0..size {
            for module in &code[row] {
                cells.push(module.value());
            }
        }
        Some(Self { size, cells })
    }

    pub fn is_dark(&self, row: usize, col: usize) -> bool {
        self.cells
            .get(row * self.size + col)
            .copied()
            .unwrap_or(false)
    }
}

pub fn paint_qr(p: &mut Painter<'_>, qr: Option<&QrMatrix>, _pal: &Palette) {
    let (w, h) = p.size();
    // Card with a white background so it scans in both light and dark panels.
    p.rounded(
        Rect::new(0.0, 0.0, w, h),
        10.0,
        Color::hex(0x201e1a).alpha(0.12),
    );
    p.rounded(
        Rect::new(1.0, 1.0, w - 2.0, h - 2.0),
        9.0,
        Color::hex(0xffffff),
    );
    let Some(qr) = qr else {
        p.text(
            cpui::Font::ui(11.0).weight(cpui::FontWeight(500)),
            (20.0, h / 2.0 - 6.0),
            "QR error",
            Color::hex(0xb02a20),
        );
        return;
    };
    let inner = (w.min(h) - 28.0).max(10.0);
    let x0 = (w - inner) / 2.0;
    let y0 = (h - inner) / 2.0;
    let m = inner / qr.size as f32;
    let dark = Color::hex(0x17150f);
    for row in 0..qr.size {
        for col in 0..qr.size {
            if qr.is_dark(row, col) {
                p.rect(
                    Rect::new(x0 + col as f32 * m, y0 + row as f32 * m, m + 0.02, m + 0.02),
                    dark,
                );
            }
        }
    }
}
