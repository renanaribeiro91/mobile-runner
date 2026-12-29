use idevice::{
    mobile_image_mounter::ImageMounter,
    services::cryptexd::{Cryptex1Assets, install_ddi, installed_ddi},
};

use crate::{Outcome, said, tunnel::Tunnel};

const MOUNTED_AT: &str = "/System/Developer";

/// Takes off the developer image of an older Xcode: the phone holds one at a time. The phone closes the tunnel when it goes.
pub async fn unmount(mut tunnel: Tunnel) -> Outcome<()> {
    let mut mounter: ImageMounter = tunnel.connect().await?;
    mounter.unmount_image(MOUNTED_AT).await.map_err(said)
}

/// Puts Apple's developer image on the phone, signed by Apple for this one phone.
pub async fn install(mut tunnel: Tunnel, folder: &str) -> Outcome<()> {
    let Tunnel { road, services } = &mut tunnel;
    if installed_ddi(road, services).await.map_err(said)?.is_some() {
        return Ok(());
    }
    let image = Cryptex1Assets::load(folder).await.map_err(said)?;
    match install_ddi(road, services, &image).await {
        Ok(_) => Ok(()),
        Err(error) if said(&error).contains("File exists") => Err("old-image".into()),
        Err(error) => Err(said(error)),
    }
}
