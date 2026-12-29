use idevice::core_device::{HevcDepacketizer, RtpPacket};

const FIRST_COMPLETE: u8 = 16;
const LAST_COMPLETE: u8 = 23;
/// What the window needs to open the first picture: its size and how it was packed.
const DESCRIPTION: u8 = 33;

pub struct Picture {
    pub complete: bool,
    pub data: Vec<u8>,
}

/// Puts the pictures together from the packets. The tunnel keeps their order, so one that is missing is lost: the pictures after it are left out until the next complete one.
pub struct Pictures {
    parts: HevcDepacketizer,
    next: Option<u16>,
    whole: bool,
    /// The picture being put together lost a part: what is left of it is no picture, even when it looks like a complete one.
    damaged: bool,
    described: bool,
    pub frames: u16,
    pub newest: u16,
}

impl Pictures {
    pub fn new() -> Self {
        Self { parts: HevcDepacketizer::new(), next: None, whole: false, damaged: false, described: false, frames: 0, newest: 0 }
    }

    pub fn broken(&self) -> bool {
        !self.whole
    }

    pub fn push(&mut self, packet: &RtpPacket<'_>) -> Option<Picture> {
        if self.next.is_some_and(|next| next != packet.sequence_number) {
            self.parts = HevcDepacketizer::new();
            self.whole = false;
            self.damaged = true;
        }
        self.next = Some(packet.sequence_number.wrapping_add(1));
        self.newest = packet.sequence_number;
        self.parts.push(packet.sequence_number, packet.timestamp, packet.payload);
        if !packet.marker {
            return None;
        }
        self.frames = self.frames.wrapping_add(1);
        let data = self.parts.take_output();
        self.described |= has(&data, DESCRIPTION..=DESCRIPTION);
        let complete = !std::mem::take(&mut self.damaged) && self.described && has(&data, FIRST_COMPLETE..=LAST_COMPLETE);
        self.whole |= complete;
        (self.whole && !data.is_empty()).then_some(Picture { complete, data })
    }
}

fn has(data: &[u8], kinds: std::ops::RangeInclusive<u8>) -> bool {
    data.windows(4).any(|part| part[..3] == [0, 0, 1] && kinds.contains(&((part[3] >> 1) & 0x3f)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn packet(number: u16, marker: bool, payload: &[u8]) -> RtpPacket<'_> {
        let mut raw = Vec::from([0x80, if marker { 0xe4 } else { 0x64 }]);
        raw.extend(number.to_be_bytes());
        raw.extend(u32::from(number).to_be_bytes());
        raw.extend(7u32.to_be_bytes());
        raw.extend(payload);
        RtpPacket::parse(raw.leak()).unwrap()
    }

    /// As the iPhone sends it: the description and the picture in one packet.
    const COMPLETE: [u8; 12] = [48 << 1, 1, 0, 3, 33 << 1, 1, 9, 0, 3, 19 << 1, 1, 9];
    const REST: [u8; 3] = [19 << 1, 1, 9];
    const CHANGE: [u8; 3] = [1 << 1, 1, 9];

    #[test]
    fn nothing_is_shown_before_the_first_complete_picture_nor_after_a_loss_until_the_next() {
        let mut pictures = Pictures::new();
        assert!(pictures.push(&packet(1, true, &CHANGE)).is_none());
        assert!(pictures.push(&packet(2, true, &COMPLETE)).unwrap().complete);
        assert!(!pictures.push(&packet(3, true, &CHANGE)).unwrap().complete);
        assert!(pictures.push(&packet(5, true, &CHANGE)).is_none());
        assert!(pictures.broken());
        assert!(pictures.push(&packet(6, true, &COMPLETE)).unwrap().complete);
    }

    #[test]
    fn what_is_left_of_a_complete_picture_that_lost_a_part_is_not_complete() {
        let mut pictures = Pictures::new();
        assert!(pictures.push(&packet(1, false, &COMPLETE)).is_none());
        assert!(pictures.push(&packet(3, true, &REST)).is_none());
        assert!(pictures.broken());
        assert!(pictures.push(&packet(4, true, &COMPLETE)).unwrap().complete);
    }

    #[test]
    fn a_first_picture_that_came_without_its_description_is_asked_again() {
        let mut pictures = Pictures::new();
        assert!(pictures.push(&packet(2, true, &REST)).is_none());
        assert!(pictures.broken());
        assert!(pictures.push(&packet(3, true, &COMPLETE)).unwrap().complete);
    }

    #[test]
    fn a_picture_leaves_with_its_last_packet_and_the_count_goes_round() {
        let mut pictures = Pictures::new();
        assert!(pictures.push(&packet(u16::MAX, false, &COMPLETE)).is_none());
        assert!(pictures.push(&packet(0, true, &COMPLETE)).is_some());
    }
}
