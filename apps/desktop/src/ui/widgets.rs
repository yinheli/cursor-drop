use cpui::accesskit::Role;
use cpui::{CursorIcon, Font, FontWeight, Key, Rect, Response, Sizing, Ui};

use super::art::{self, QrMatrix};
use super::theme::Palette;

fn activated(ui: &mut Ui<'_>, response: &Response) -> bool {
    response.clicked()
        || ui.key_pressed_on(response, Key::Enter)
        || ui.key_pressed_on(response, Key::Space)
}

/// The 32×32 brand mark in the header: same bare landed-cursor mark as the website
/// (paper beam + mint dot on dark; dark ink + green dot on the light panel).
pub fn brand_mark(ui: &mut Ui<'_>, pal: Palette) {
    let beam = if pal.dark {
        cpui::Color::hex(0xf6f3ea)
    } else {
        pal.ink
    };
    let dot = if pal.dark {
        cpui::Color::hex(0xb8f56a)
    } else {
        pal.ok
    };
    let _ = ui.canvas(32, 32).pointer_events_none().paint(|p| {
        art::draw_mark(p, Rect::new(0.0, 0.0, 32.0, 32.0), beam, dot);
    });
}

/// Square 36×36 app-icon mark used in the About sheet, matching the site favicon tile.
pub fn about_mark(ui: &mut Ui<'_>, _pal: Palette) {
    let _ = ui.canvas(36, 36).pointer_events_none().paint(|p| {
        let (w, h) = p.size();
        p.rounded(Rect::new(0.0, 0.0, w, h), 8.4, cpui::Color::hex(0x0b110f));
        art::draw_mark(
            p,
            Rect::new(1.8, 1.8, 32.4, 32.4),
            cpui::Color::hex(0xf6f3ea),
            cpui::Color::hex(0xb8f56a),
        );
    });
}

pub fn icon_button(
    ui: &mut Ui<'_>,
    kind: IconButton,
    label: &str,
    tooltip: &str,
    pal: Palette,
    focus: bool,
) -> bool {
    let response = ui
        .canvas(32, 32)
        .focusable()
        .keys(&[Key::Enter, Key::Space])
        .rounded(8)
        .aria_role(Role::Button)
        .aria_label(label)
        .paint(|p| {
            let state = p.response();
            let (w, h) = p.size();
            if state.pressed() {
                p.rounded(Rect::new(0.0, 0.0, w, h), 8.0, pal.panel2.alpha(0.70));
            } else if state.hovered() {
                p.rounded(Rect::new(0.0, 0.0, w, h), 8.0, pal.panel2);
            }
            let icon_color = if state.hovered() { pal.ink } else { pal.muted };
            let rect = Rect::new(7.5, 7.5, 17.0, 17.0);
            match kind {
                IconButton::Sliders => art::draw_sliders(p, rect, icon_color),
                IconButton::Back => art::draw_chevron_left(p, rect, icon_color),
                IconButton::Close => {
                    p.line((8.5, 8.5), (23.5, 23.5), 1.6, icon_color);
                    p.line((23.5, 8.5), (8.5, 23.5), 1.6, icon_color);
                }
            }
        });
    ui.tooltip(&response, tooltip);
    if focus {
        ui.focus(&response);
    }
    if response.hovered() {
        ui.set_cursor(CursorIcon::Pointer);
    }
    activated(ui, &response)
}

#[derive(Clone, Copy, Debug)]
pub enum IconButton {
    Sliders,
    Back,
    Close,
}

pub fn status_dot(ui: &mut Ui<'_>, color: cpui::Color, label: &str) {
    let response = ui
        .canvas(8, 8)
        .pointer_events_none()
        .aria_role(Role::Image)
        .aria_label(label)
        .paint(|p| {
            let (w, h) = p.size();
            art::fill_circle(p, w / 2.0, h / 2.0, 3.2, color);
        });
    ui.tooltip(&response, label);
}

pub fn dot(ui: &mut Ui<'_>, color: cpui::Color, diameter: f32) {
    let size = diameter + 2.0;
    let _ = ui.canvas(size, size).pointer_events_none().paint(|p| {
        let (w, h) = p.size();
        art::fill_circle(p, w / 2.0, h / 2.0, diameter / 2.0, color);
    });
}

pub fn text_action(ui: &mut Ui<'_>, label: &str, width: f32, pal: Palette) -> bool {
    text_action_named(ui, label, label, width, pal, false)
}

pub fn text_action_named(
    ui: &mut Ui<'_>,
    label: &str,
    aria: &str,
    width: f32,
    pal: Palette,
    focus: bool,
) -> bool {
    let response = ui
        .canvas(width, 32)
        .focusable()
        .keys(&[Key::Enter, Key::Space])
        .rounded(4)
        .aria_role(Role::Button)
        .aria_label(aria)
        .paint(|p| {
            let state = p.response();
            let (w, h) = p.size();
            let hover = state.hovered() || state.focused();
            let color = if hover { pal.ink } else { pal.muted };
            let font = Font::ui(12.0).weight(FontWeight(500));
            let tw = p.measure(font, label);
            let x = (w - tw - 2.0).max(2.0);
            let y = (h - 16.0) / 2.0 + 0.5;
            p.text(font, (x, y), label, color);
            let underline = if hover { pal.ink } else { pal.line_strong };
            p.line((x, y + 15.5), (x + tw, y + 15.5), 1.0, underline);
        });
    if focus {
        ui.focus(&response);
    }
    if response.hovered() {
        ui.set_cursor(CursorIcon::Pointer);
    }
    activated(ui, &response)
}

pub fn row_button(
    ui: &mut Ui<'_>,
    title: &str,
    desc: &str,
    chevron: bool,
    aria: &str,
    pal: Palette,
    focus: bool,
) -> bool {
    let response = ui
        .canvas(Sizing::FILL, 54)
        .focusable()
        .keys(&[Key::Enter, Key::Space])
        .rounded(10)
        .aria_role(Role::Button)
        .aria_label(aria)
        .aria_description(desc)
        .paint(|p| {
            let state = p.response();
            let (w, h) = p.size();
            let bg = if state.hovered() || state.pressed() {
                pal.panel2
            } else {
                pal.panel
            };
            p.rounded(Rect::new(0.0, 0.0, w, h), 10.0, pal.line);
            p.rounded(Rect::new(1.0, 1.0, w - 2.0, h - 2.0), 9.0, bg);

            let title_font = Font::ui(13.0).weight(FontWeight(550));
            let desc_font = Font::ui(11.5).weight(FontWeight(400));
            p.text(title_font, (12.0, 8.0), title, pal.ink);
            p.text(desc_font, (12.0, 28.0), desc, pal.muted);
            if chevron {
                art::draw_chevron_right(
                    p,
                    Rect::new(w - 27.0, (h - 15.0) / 2.0, 15.0, 15.0),
                    pal.faint,
                );
            }
        });
    if focus {
        ui.focus(&response);
    }
    if response.hovered() {
        ui.set_cursor(CursorIcon::Pointer);
    }
    activated(ui, &response)
}

pub fn theme_tile(
    ui: &mut Ui<'_>,
    id: &str,
    name: &str,
    selected: bool,
    pal: Palette,
    lang: crate::core::Lang,
) -> bool {
    let value = match (lang, selected) {
        (crate::core::Lang::Zh, true) => "已选中",
        (crate::core::Lang::Zh, false) => "未选中",
        (crate::core::Lang::En, true) => "Selected",
        (crate::core::Lang::En, false) => "Not selected",
    };
    let response = ui
        .canvas(Sizing::FILL, 39)
        .focusable()
        .keys(&[Key::Enter, Key::Space])
        .rounded(9)
        .aria_role(Role::RadioButton)
        .aria_label(name)
        .aria_value(value)
        .paint(|p| {
            let state = p.response();
            let (w, h) = p.size();
            let hovered = state.hovered();
            let border = if selected {
                pal.ink
            } else if hovered {
                pal.line_strong
            } else {
                pal.line
            };
            let fill = if selected || hovered {
                pal.panel2
            } else {
                pal.panel
            };
            p.rounded(Rect::new(0.0, 0.0, w, h), 9.0, border);
            let inset = if selected { 2.0 } else { 1.0 };
            p.rounded(
                Rect::new(inset, inset, w - inset * 2.0, h - inset * 2.0),
                (9.0 - inset).max(0.0),
                fill,
            );

            art::paint_theme_swatch(p, id, Rect::new(7.0, (h - 27.0) / 2.0, 40.0, 27.0));

            let font = Font::ui(12.5).weight(FontWeight(500));
            let text_x = 54.0;
            let ty = (h - 17.0) / 2.0 + 0.5;
            p.text(font, (text_x, ty), name, pal.ink);
            if selected {
                art::draw_check(
                    p,
                    Rect::new(w - 21.0, (h - 14.0) / 2.0, 14.0, 14.0),
                    pal.ink,
                );
            }
        });
    if response.hovered() {
        ui.set_cursor(CursorIcon::Pointer);
    }
    activated(ui, &response)
}

pub fn language_switch(
    ui: &mut Ui<'_>,
    lang: &mut crate::core::Lang,
    aria_label: &str,
    pal: Palette,
) -> bool {
    use crate::core::Lang;
    let current = *lang;
    let (w, h) = (136.0, 32.0);
    let (pad, gap, zh_w) = (2.0, 2.0, 70.0);
    let response = ui
        .canvas(w, h)
        .focusable()
        .keys(&[Key::Left, Key::Right, Key::Home, Key::End])
        .rounded(8)
        .aria_role(Role::RadioGroup)
        .aria_label(aria_label)
        .aria_value(match current {
            Lang::Zh => "简体中文",
            Lang::En => "English",
        })
        .paint(|p| {
            let (cw, ch) = p.size();
            p.rounded(Rect::new(0.0, 0.0, cw, ch), 8.0, pal.line);
            p.rounded(Rect::new(1.0, 1.0, cw - 2.0, ch - 2.0), 7.0, pal.panel);
            let zh = Rect::new(pad + 1.0, pad + 1.0, zh_w, ch - (pad + 1.0) * 2.0);
            let en = Rect::new(
                zh.right() + gap,
                pad + 1.0,
                cw - (zh.right() + gap) - (pad + 1.0),
                ch - (pad + 1.0) * 2.0,
            );
            for (rect, label, value) in [(zh, "简体中文", Lang::Zh), (en, "English", Lang::En)]
            {
                let selected = value == current;
                if selected {
                    p.rounded(rect, 6.0, pal.ink);
                }
                let color = if selected { pal.panel } else { pal.muted };
                let font = Font::ui(12.0).weight(FontWeight(if selected { 550 } else { 400 }));
                let tw = p.measure(font, label);
                p.text(
                    font,
                    (
                        rect.x + (rect.w - tw) / 2.0,
                        rect.y + (rect.h - 16.0) / 2.0 + 0.5,
                    ),
                    label,
                    color,
                );
            }
        });
    if response.hovered() {
        ui.set_cursor(CursorIcon::Pointer);
    }
    let mut next = current;
    if response.clicked()
        && let Some((x, _)) = ui.pointer()
    {
        let rel = x - response.rect().x;
        next = if rel < pad + zh_w + gap / 2.0 + 1.0 {
            Lang::Zh
        } else {
            Lang::En
        };
    }
    if ui.key_pressed_on(&response, Key::Home) || ui.key_pressed_on(&response, Key::Left) {
        next = Lang::Zh;
    }
    if ui.key_pressed_on(&response, Key::End) || ui.key_pressed_on(&response, Key::Right) {
        next = Lang::En;
    }
    if next != current {
        *lang = next;
        true
    } else {
        false
    }
}

pub fn switch(ui: &mut Ui<'_>, value: &mut bool, aria_label: &str) -> bool {
    ui.switch(value, "")
        .min_w(38)
        .min_h(22)
        .aria_label(aria_label)
        .changed()
}

pub fn qr_card(ui: &mut Ui<'_>, qr: Option<&QrMatrix>, aria: &str, pal: Palette) {
    let _ = ui
        .canvas(112, 112)
        .pointer_events_none()
        .aria_role(Role::Image)
        .aria_label(aria)
        .paint(|p| art::paint_qr(p, qr, &pal));
}

pub fn qr_placeholder(ui: &mut Ui<'_>, label: &str, pal: Palette) {
    let response = ui
        .canvas(112, 112)
        .pointer_events_none()
        .aria_role(Role::Image)
        .aria_label(label)
        .paint(|p| {
            let (w, h) = p.size();
            p.rounded(Rect::new(0.0, 0.0, w, h), 10.0, pal.line_strong);
            p.rounded(Rect::new(1.0, 1.0, w - 2.0, h - 2.0), 9.0, pal.panel2);
            art::fill_circle(p, w / 2.0, h / 2.0 - 16.0, 2.6, pal.faint);
            p.line(
                (w / 2.0 - 16.0, h / 2.0 - 4.0),
                (w / 2.0 + 16.0, h / 2.0 - 4.0),
                1.5,
                pal.muted,
            );
            let font = Font::ui(11.5).weight(FontWeight(500));
            let tw = p.measure(font, label);
            p.text(font, ((w - tw) / 2.0, h / 2.0 + 10.0), label, pal.muted);
        });
    ui.tooltip(&response, label);
}
