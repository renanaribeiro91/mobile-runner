use std::{net::IpAddr, time::Duration};

use idevice::{IdeviceError, ReadWrite, RsdService, provider::RsdProvider, rsd::RsdHandshake};
use tokio::{
    net::{TcpSocket, TcpStream},
    task::JoinSet,
    time::{sleep, timeout},
};

use crate::{Outcome, said};

const ANSWER: Duration = Duration::from_secs(2);
/// A tunnel that has just been made takes a moment to answer.
const TRIES: u32 = 5;
const BETWEEN: Duration = Duration::from_millis(300);

/// The way to the phone: a connection leaves from the Mac's own end of the tunnel, or a VPN takes it.
#[derive(Clone, Copy, Debug)]
pub struct Road {
    pub phone: IpAddr,
    pub mac: IpAddr,
}

impl Road {
    async fn to(&self, port: u16) -> std::io::Result<TcpStream> {
        let socket = if self.phone.is_ipv6() { TcpSocket::new_v6() } else { TcpSocket::new_v4() }?;
        socket.bind((self.mac, 0).into())?;
        let link = socket.connect((self.phone, port).into()).await?;
        link.set_nodelay(true)?;
        Ok(link)
    }
}

impl RsdProvider for Road {
    async fn connect_to_service_port(&mut self, port: u16) -> Result<Box<dyn ReadWrite>, IdeviceError> {
        Ok(Box::new(self.to(port).await?))
    }
}

/// The first answer of all, asked at once: a port that takes the call and never answers is common while something else talks to the phone.
async fn first<T: Send + 'static>(asked: impl Iterator<Item = impl Future<Output = Option<T>> + Send + 'static>) -> Option<T> {
    let mut waiting = JoinSet::new();
    for one in asked {
        waiting.spawn(timeout(ANSWER, one));
    }
    while let Some(answer) = waiting.join_next().await {
        if let Ok(Ok(Some(found))) = answer {
            return Some(found);
        }
    }
    None
}

/// The tunnel macOS keeps to the phone, and what the phone offers in it.
#[derive(Clone)]
pub struct Tunnel {
    pub road: Road,
    pub services: RsdHandshake,
}

impl Tunnel {
    /// iOS 27.2 closes every service of a tunnel when a second identity shows up in it, so the one macOS gave is given again.
    pub async fn open(phone: &str, mac: &str, identity: &str, ports: &str) -> Outcome<Self> {
        let road = Road { phone: phone.parse().map_err(said)?, mac: mac.parse().map_err(said)? };
        idevice::xpc::set_default_handshake_uuid(identity.parse().map_err(said)?).ok();
        let ports: Vec<u16> = ports.split(',').filter_map(|port| port.parse().ok()).collect();
        for _ in 0..TRIES {
            let asked = ports.iter().copied().map(|port| async move { RsdHandshake::new(road.to(port).await.ok()?).await.ok() });
            if let Some(services) = first(asked).await {
                return Ok(Self { road, services });
            }
            sleep(BETWEEN).await;
        }
        Err("tunnel".into())
    }

    pub fn offers(&self, service: &str) -> bool {
        self.services.services.contains_key(service)
    }

    pub async fn connect<S: RsdService>(&mut self) -> Outcome<S> {
        S::connect_rsd(&mut self.road, &mut self.services).await.map_err(said)
    }
}

#[cfg(test)]
mod tests {
    use std::{future::pending, pin::Pin, time::Instant};

    use super::{ANSWER, first};

    type Asked = Pin<Box<dyn Future<Output = Option<u16>> + Send>>;

    #[tokio::test]
    async fn a_port_that_never_answers_does_not_hold_the_one_that_does() {
        let asked: Vec<Asked> = vec![Box::pin(pending()), Box::pin(async { None }), Box::pin(async { Some(3) })];
        let started = Instant::now();
        assert_eq!(first(asked.into_iter()).await, Some(3));
        assert!(started.elapsed() < ANSWER / 4);
    }
}
