use cpui::{Color, Theme};

#[derive(Clone, Copy, Debug)]
pub struct Palette {
    pub panel: Color,
    pub panel2: Color,
    pub ink: Color,
    pub muted: Color,
    pub faint: Color,
    pub line: Color,
    pub line_strong: Color,
    pub ok: Color,
    pub warn: Color,
    pub err: Color,
    pub dot_warn: Color,
    pub focus: Color,
    pub switch_off: Color,
    pub switch_thumb: Color,
    pub req_line: Color,
    pub scrim: Color,
    pub shadow: Color,
    pub white: Color,
    pub dark: bool,
}

impl Palette {
    pub fn light() -> Self {
        let ink = Color::hex(0x201e1a);
        Self {
            panel: Color::hex(0xfbfaf7),
            panel2: Color::hex(0xf1efe9),
            ink,
            muted: Color::hex(0x6b665c),
            faint: Color::hex(0x8b8579),
            line: ink.alpha(0.11),
            line_strong: ink.alpha(0.19),
            ok: Color::hex(0x2b6e49),
            warn: Color::hex(0x96560f),
            err: Color::hex(0xb02a20),
            dot_warn: Color::hex(0xc07a2b),
            focus: ink,
            switch_off: ink.alpha(0.18),
            switch_thumb: Color::hex(0xffffff),
            req_line: Color::hex(0x96560f).alpha(0.26),
            scrim: Color::hex(0x181612).alpha(0.38),
            shadow: Color::hex(0x282216).alpha(0.30),
            white: Color::hex(0xffffff),
            dark: false,
        }
    }

    pub fn dark() -> Self {
        let ink = Color::hex(0xf1ede4);
        Self {
            panel: Color::hex(0x22231f),
            panel2: Color::hex(0x2a2b26),
            ink,
            muted: Color::hex(0xa9a396),
            faint: Color::hex(0x827d72),
            line: ink.alpha(0.10),
            line_strong: ink.alpha(0.22),
            ok: Color::hex(0x84d0a2),
            warn: Color::hex(0xf0b45c),
            err: Color::hex(0xff9b8a),
            dot_warn: Color::hex(0xe0a04a),
            focus: ink,
            switch_off: ink.alpha(0.22),
            switch_thumb: Color::hex(0xf4f0e7),
            req_line: Color::hex(0xf0b45c).alpha(0.30),
            scrim: Color::hex(0x000000).alpha(0.50),
            shadow: Color::hex(0x000000).alpha(0.55),
            white: Color::hex(0xffffff),
            dark: true,
        }
    }

    pub fn for_theme(theme: &Theme) -> Self {
        if theme.is_dark() {
            Self::dark()
        } else {
            Self::light()
        }
    }
}

fn tune(base: Theme, p: Palette) -> Theme {
    Theme {
        background: p.panel,
        foreground: p.ink,
        surface: p.panel,
        muted: p.panel2,
        muted_foreground: p.muted,
        border: p.line_strong,
        border_strong: p.line_strong,
        accent: p.ink,
        accent_hover: p.ink.mix(p.panel, 0.12),
        accent_active: p.ink.mix(p.panel, 0.22),
        accent_foreground: p.panel,
        switch_thumb_off: p.switch_thumb,
        secondary: p.panel2,
        secondary_foreground: p.ink,
        danger: p.err,
        danger_hover: p.err.mix(p.panel, 0.12),
        danger_active: p.err.mix(p.panel, 0.22),
        danger_foreground: p.panel,
        success: p.ok,
        success_foreground: p.panel,
        warning: p.warn,
        warning_foreground: p.panel,
        ring: p.focus.alpha(if p.dark { 0.65 } else { 0.55 }),
        shadow: p.shadow,
        scrim: p.scrim,
        tooltip: p.ink,
        tooltip_foreground: p.panel,
        selection: p.ink.alpha(0.18),
        font_size: 13.0,
        font_size_sm: 12.0,
        font_size_heading: 15.0,
        font_size_title: 18.0,
        radius_sm: 6.0,
        radius: 7.0,
        radius_lg: 12.0,
        control_height_sm: 28.0,
        control_height: 32.0,
        control_height_lg: 40.0,
        row_height: 30.0,
        spacing: 6.5,
        motion: 0.14,
        ..base
    }
}

pub fn light() -> Theme {
    tune(Theme::light(), Palette::light())
}

pub fn dark() -> Theme {
    tune(Theme::dark(), Palette::dark())
}
