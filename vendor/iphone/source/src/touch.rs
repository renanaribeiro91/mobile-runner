use std::time::Duration;

use idevice::{
    ReadWrite,
    core_device::{TOUCHSCREEN_STATE_CONTACT, TOUCHSCREEN_STATE_RELEASE, UniversalHidServiceClient},
};
use tokio::time::{sleep, timeout};

use crate::{Outcome, said, tunnel::Tunnel, turn::Turn};

const LISTED: Duration = Duration::from_secs(3);
/// The phone loses the first touch of a connection that has just been made.
const SETTLED: Duration = Duration::from_millis(300);

/// The finger on the phone's screen.
pub struct Finger {
    screen: UniversalHidServiceClient<Box<dyn ReadWrite>>,
    pub turn: Turn,
}

impl Finger {
    pub async fn open(mut tunnel: Tunnel) -> Outcome<Self> {
        let mut screen: UniversalHidServiceClient<Box<dyn ReadWrite>> = tunnel.connect().await?;
        timeout(LISTED, screen.list_connected_services()).await.map_err(said)?.map_err(said)?;
        let mut finger = Self { screen, turn: Turn::default() };
        for _ in 0..2 {
            finger.send(TOUCHSCREEN_STATE_RELEASE, 1.0, 1.0).await?;
            sleep(SETTLED / 2).await;
        }
        Ok(finger)
    }

    /// `down 0.5 0.25`, `move …` or `up …`: where the finger is, as shares of the screen.
    pub async fn play(&mut self, line: &str) -> Outcome<()> {
        let mut words = line.split_whitespace();
        let state = match words.next() {
            Some("down" | "move") => TOUCHSCREEN_STATE_CONTACT,
            Some("up") => TOUCHSCREEN_STATE_RELEASE,
            _ => return Ok(()),
        };
        let mut share = || words.next().and_then(|word| word.parse::<f64>().ok()).filter(|share| share.is_finite());
        let (Some(x), Some(y)) = (share(), share()) else { return Ok(()) };
        let (x, y) = self.turn.on_panel(x, y);
        self.send(state, x, y).await
    }

    async fn send(&mut self, state: u8, x: f64, y: f64) -> Outcome<()> {
        let unit = |share: f64| (share.clamp(0.0, 1.0) * f64::from(u16::MAX)).round() as u16;
        self.screen.send_touchscreen(state, unit(x), unit(y), None).await.map_err(said)
    }
}
