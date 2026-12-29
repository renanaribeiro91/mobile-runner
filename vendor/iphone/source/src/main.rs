//! The screen of an iPhone (iOS 27 and later) and the finger on it, through the services Xcode's own device window uses, over the tunnel macOS keeps to the phone (cable or Wi-Fi alike).
//! Nothing is installed or opened on the phone but Apple's developer image, which `install` puts there and the phone forgets when it restarts.
//!
//! `show <phone> <mac> <identity> <ports>`, `unmount …` and `install … <folder>`: the addresses of the phone and of this Mac in the tunnel, the identity macOS gives itself there
//! and the ports that may be the phone's list of services. The last line on stderr says why it ended: `image` (the developer image is missing), `old-image` (another one is in its place) or the cause.
mod image;
mod picture;
mod show;
mod touch;
mod tunnel;
mod turn;

pub type Outcome<T> = Result<T, String>;

pub fn said(error: impl std::fmt::Debug) -> String {
    format!("{error:?}")
}

async fn run(arguments: Vec<String>) -> Outcome<()> {
    let [command, phone, mac, identity, ports, rest @ ..] = arguments.as_slice() else { return Err("usage".into()) };
    let tunnel = tunnel::Tunnel::open(phone, mac, identity, ports).await?;
    match (command.as_str(), rest) {
        ("show", []) => show::show(tunnel).await,
        ("unmount", []) => image::unmount(tunnel).await,
        ("install", [folder]) => image::install(tunnel, folder).await,
        _ => Err("usage".into()),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    if let Err(reason) = run(std::env::args().skip(1).collect()).await {
        eprintln!("{reason}");
        std::process::exit(2);
    }
}
