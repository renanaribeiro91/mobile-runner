use std::{
    borrow::Cow,
    io::Write,
    time::{Duration, Instant},
};

use idevice::{
    IdeviceError, ReadWrite, RsdService,
    core_device::{
        CallInfoBlob, CoreDeviceServiceClient, ReportBlock, RtpPacket, build_keyframe_request, build_liveness, build_rctl, build_screen_video_offer,
        build_start_video_parameters, is_rtcp,
    },
    xpc::{Dictionary, XPCObject},
};
use tokio::{
    io::{AsyncBufReadExt, BufReader, stdin},
    net::UdpSocket,
    sync::watch,
    time::{interval, sleep, timeout},
};

use crate::{Outcome, picture::Pictures, said, touch::Finger, tunnel::Tunnel, turn::Turn};

const SCREEN: &str = "com.apple.coredevice.displayservice";
const START: &str = "com.apple.coredevice.feature.startmediastream";
const STOP: &str = "com.apple.coredevice.feature.stopmediastream";
const ABOUT_SCREENS: &str = "com.apple.coredevice.feature.getdisplayinfo";
const NAME: &str = "mobile-runner";
/// What Xcode's device window says it supports.
const SUPPORTED: u64 = 140;
const SENDER_PORT: u16 = 50001;
const MAIN_SCREEN: i64 = 1;
/// The phone ends a video by itself when nobody has answered it for this long, so a program that died leaves nothing running on it.
const LEFT_ALONE_SECS: u64 = 10;
const FEEDBACK: Duration = Duration::from_millis(50);
const ALIVE: Duration = Duration::from_secs(1);
const ASK_AGAIN: Duration = Duration::from_millis(250);
const LOOK_AGAIN: Duration = Duration::from_millis(500);
const SILENT: Duration = Duration::from_secs(4);
const ANSWER: Duration = Duration::from_secs(5);
const LARGEST_PACKET: usize = 65536;

const SIZE: u8 = 1;
const COMPLETE: u8 = 2;
const CHANGE: u8 = 3;

struct Screen(CoreDeviceServiceClient<Box<dyn ReadWrite>>);
struct About(CoreDeviceServiceClient<Box<dyn ReadWrite>>);

impl RsdService for Screen {
    fn rsd_service_name() -> Cow<'static, str> {
        SCREEN.into()
    }
    async fn from_stream(stream: Box<dyn ReadWrite>) -> Result<Self, IdeviceError> {
        CoreDeviceServiceClient::new(stream).await.map(Self)
    }
}

impl RsdService for About {
    fn rsd_service_name() -> Cow<'static, str> {
        "com.apple.coredevice.deviceinfo".into()
    }
    async fn from_stream(stream: Box<dyn ReadWrite>) -> Result<Self, IdeviceError> {
        CoreDeviceServiceClient::new(stream).await.map(Self)
    }
}

/// A port of the Mac that nobody uses, left closed.
async fn free_port(tunnel: &Tunnel) -> Outcome<u16> {
    let socket = UdpSocket::bind((tunnel.road.mac, 0)).await.map_err(said)?;
    Ok(socket.local_addr().map_err(said)?.port())
}

/// One video of the phone's screen, and the socket it comes by.
struct Video {
    socket: UdpSocket,
    ours: u32,
    theirs: u32,
    asked: u8,
    size: (u64, u64),
}

impl Video {
    async fn start(tunnel: &Tunnel, screen: &mut Screen) -> Outcome<Self> {
        let ours = uuid::Uuid::new_v4().as_u128() as u32;
        let about = CallInfoBlob {
            call_id: 0,
            client_version: 1,
            device_type: "Mac17,7".into(),
            framework_version: "2205.3.1".into(),
            os_version: "25F71".into(),
            device_name: None,
            audio_device_uid: None,
        };
        let offer = build_screen_video_offer(&uuid::Uuid::new_v4().to_string().to_uppercase(), &about, ours).map_err(said)?;
        let port = free_port(tunnel).await?;
        let mut wanted = build_start_video_parameters(
            &tunnel.road.mac.to_string(),
            port,
            &tunnel.road.phone.to_string(),
            SENDER_PORT,
            offer,
            SUPPORTED,
            MAIN_SCREEN,
            uuid::Uuid::new_v4(),
        );
        wanted.insert("timeout".into(), XPCObject::UInt64(LEFT_ALONE_SECS));
        let answer = timeout(ANSWER, screen.0.invoke(START, Some(wanted))).await.map_err(said)?.map_err(said)?;
        let number = |name: &str| {
            let config = answer.as_dictionary()?.get("connection")?.as_dictionary()?.get("streamConfig")?.as_dictionary()?;
            config.get(name)?.as_unsigned_integer()
        };
        let all = (number("SourcePort"), number("RemoteSSRC"), number("CustomWidth"), number("CustomHeight"));
        let (Some(from), Some(theirs), Some(width), Some(height)) = all else { return Err("video".into()) };
        // A packet that reaches an open port before it is tied to the phone makes the Mac's firewall ask the person and hold this program: the port only opens now, already tied.
        let socket = UdpSocket::bind((tunnel.road.mac, port)).await.map_err(said)?;
        socket.connect((tunnel.road.phone, from as u16)).await.map_err(said)?;
        Ok(Self { socket, ours, theirs: theirs as u32, asked: 0, size: (width, height) })
    }

    fn received(&self, newest: u16) -> [ReportBlock; 1] {
        [ReportBlock { source_ssrc: self.theirs, highest_seq: newest.into(), ..Default::default() }]
    }

    /// A packet of feedback that is lost is told again by the next one.
    async fn tell(&self, message: &[u8]) {
        let _ = self.socket.send(message).await;
    }

    async fn ask_complete(&mut self, newest: u16) {
        self.asked = self.asked.wrapping_add(1);
        self.tell(&build_keyframe_request(self.ours, NAME, self.theirs, &self.received(newest), self.asked)).await;
    }

    /// Ends this video and no other: another window may be showing the same phone.
    async fn stop(&self, screen: &mut Screen) {
        let mut named = Dictionary::new();
        named.insert("stopAll".into(), XPCObject::Bool(false));
        named.insert("identifiers".into(), XPCObject::Array(vec![XPCObject::UInt64(self.theirs.into())]));
        let _ = timeout(ANSWER, screen.0.invoke(STOP, Some(named))).await;
    }
}

/// The size of the picture inside the video, whose sides are rounded up to what the phone's encoder takes.
fn picture_size(panel: Option<(f64, f64)>, video: (u64, u64)) -> (u64, u64) {
    let Some((width, height)) = panel.filter(|panel| panel.0 >= 1.0 && panel.1 >= 1.0) else { return video };
    let share = (video.0 as f64 / width).min(video.1 as f64 / height).min(1.0);
    ((width * share).round() as u64, (height * share).round() as u64)
}

/// The phone's own screen: its size and how it is held.
#[derive(Clone, Copy, Default, PartialEq)]
struct Panel {
    size: Option<(f64, f64)>,
    turn: Turn,
}

async fn panel(about: &mut About) -> Option<Panel> {
    let answer = timeout(ANSWER, about.0.invoke(ABOUT_SCREENS, None)).await.ok()?.ok()?;
    let number = |value: &plist::Value| value.as_real().or_else(|| value.as_signed_integer().map(|whole| whole as f64));
    answer.as_dictionary()?.get("displays")?.as_array()?.iter().find_map(|display| {
        let display = display.as_dictionary()?;
        let corner = display.get("bounds")?.as_array()?.get(1)?.as_array()?;
        let size = (number(corner.first()?)?, number(corner.get(1)?)?);
        let turn = display.get("currentOrientation").and_then(|name| name.as_string()).map(Turn::named).unwrap_or_default();
        (size.0 > 0.0).then_some(Panel { size: Some(size), turn })
    })
}

/// Follows how the phone is held, apart from the video: neither waits for the other.
async fn follow_panel(mut tunnel: Tunnel, told: watch::Sender<Option<Panel>>) {
    let mut about = tunnel.connect::<About>().await.ok();
    loop {
        let seen = match about.as_mut() {
            Some(about) => panel(about).await,
            None => None,
        };
        let known = *told.borrow();
        let now = seen.or(known).unwrap_or_default();
        if known != Some(now) && told.send(Some(now)).is_err() || told.is_closed() || about.is_none() {
            return;
        }
        sleep(LOOK_AGAIN).await;
    }
}

fn write(kind: u8, data: &[u8]) -> Outcome<()> {
    let mut out = std::io::stdout().lock();
    out.write_all(&(data.len() as u32).to_be_bytes()).and_then(|()| out.write_all(&[kind])).and_then(|()| out.write_all(data)).and_then(|()| out.flush()).map_err(said)
}

/// Writes the screen to stdout, each part as its length (4 bytes), its kind (`SIZE`, a complete picture or a change) and its bytes, and plays on the phone the finger that comes by stdin, until stdin closes.
pub async fn show(mut tunnel: Tunnel) -> Outcome<()> {
    if !tunnel.offers(SCREEN) {
        return Err("image".into());
    }
    // Each service is its own trip to the phone: they are opened at the same time.
    let around = tunnel.clone();
    let (told, mut held) = watch::channel(None);
    tokio::spawn(follow_panel(tunnel.clone(), told));
    let opened = async {
        let mut screen: Screen = tunnel.connect().await?;
        let mut video = Video::start(&tunnel, &mut screen).await?;
        video.ask_complete(0).await;
        Ok::<_, String>((screen, video))
    };
    let (opened, finger) = tokio::join!(opened, Finger::open(around));
    let (mut screen, mut video) = opened?;
    let mut finger = match finger {
        Ok(finger) => finger,
        Err(reason) => {
            video.stop(&mut screen).await;
            return Err(reason);
        }
    };
    let _ = timeout(ANSWER, held.wait_for(Option::is_some)).await;
    let outcome = follow(&mut video, &mut finger, held).await;
    video.stop(&mut screen).await;
    outcome
}

fn tell_size(video: &Video, finger: &mut Finger, held: &mut watch::Receiver<Option<Panel>>) -> Outcome<()> {
    let panel = held.borrow_and_update().unwrap_or_default();
    let (width, height) = picture_size(panel.size, video.size);
    finger.turn = panel.turn;
    write(SIZE, format!("{{\"width\":{width},\"height\":{height},\"turn\":{}}}", panel.turn.degrees()).as_bytes())
}

async fn follow(video: &mut Video, finger: &mut Finger, mut held: watch::Receiver<Option<Panel>>) -> Outcome<()> {
    let started = Instant::now();
    tell_size(video, finger, &mut held)?;
    let mut pictures = Pictures::new();
    let mut lines = BufReader::new(stdin()).lines();
    let (mut feedback, mut alive, mut ask) = (interval(FEEDBACK), interval(ALIVE), interval(ASK_AGAIN));
    let mut heard = Instant::now();
    let mut packet = vec![0u8; LARGEST_PACKET];
    loop {
        tokio::select! {
            biased;
            line = lines.next_line() => match line {
                Ok(Some(line)) => finger.play(&line).await?,
                _ => return Ok(()),
            },
            read = video.socket.recv(&mut packet) => {
                let Ok(length) = read else { return Err("gone".into()) };
                heard = Instant::now();
                if is_rtcp(&packet[..length]) { continue }
                let Some(part) = RtpPacket::parse(&packet[..length]) else { continue };
                let whole = !pictures.broken();
                if let Some(picture) = pictures.push(&part) {
                    write(if picture.complete { COMPLETE } else { CHANGE }, &picture.data)?;
                }
                if whole && pictures.broken() { video.ask_complete(pictures.newest).await; }
            }
            Ok(()) = held.changed() => tell_size(video, finger, &mut held)?,
            _ = feedback.tick() => video.tell(&build_rctl(video.ours, started.elapsed().as_millis() as u16, pictures.frames, pictures.newest)).await,
            _ = ask.tick() => if pictures.broken() { video.ask_complete(pictures.newest).await },
            _ = alive.tick() => {
                if heard.elapsed() > SILENT { return Err("gone".into()) }
                video.tell(&build_liveness(video.ours, NAME, &video.received(pictures.newest))).await;
                eprintln!();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::picture_size;

    #[test]
    fn the_picture_is_the_panel_inside_the_rounded_video() {
        assert_eq!(picture_size(Some((1170.0, 2532.0)), (1184, 2544)), (1170, 2532));
        assert_eq!(picture_size(Some((2000.0, 4000.0)), (1000, 2000)), (1000, 2000));
        assert_eq!(picture_size(None, (1184, 2544)), (1184, 2544));
    }
}
