/// How the phone is held. Its video and its touch stay as the panel is built, standing; the person sees the picture turned.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Turn {
    #[default]
    None,
    Quarter,
    Half,
    ThreeQuarters,
}

impl Turn {
    pub fn named(name: &str) -> Self {
        match name {
            "rot90" => Self::Quarter,
            "rot180" => Self::Half,
            "rot270" => Self::ThreeQuarters,
            _ => Self::None,
        }
    }

    pub fn degrees(self) -> u16 {
        self as u16 * 90
    }

    /// A point of the picture as it is seen, on the panel.
    pub fn on_panel(self, x: f64, y: f64) -> (f64, f64) {
        match self {
            Self::None => (x, y),
            Self::Quarter => (y, 1.0 - x),
            Self::Half => (1.0 - x, 1.0 - y),
            Self::ThreeQuarters => (1.0 - y, x),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Turn;

    #[test]
    fn the_corner_seen_is_the_corner_touched() {
        for (name, degrees, corner) in [("rot0", 0, (0.0, 0.0)), ("rot90", 90, (0.0, 1.0)), ("rot180", 180, (1.0, 1.0)), ("rot270", 270, (1.0, 0.0))] {
            let turn = Turn::named(name);
            assert_eq!((turn.degrees(), turn.on_panel(0.0, 0.0)), (degrees, corner));
        }
    }
}
