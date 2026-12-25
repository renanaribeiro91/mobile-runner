// @ts-check
// Names of links a phone on the Wi-Fi cannot reach: VPN, bridges, containers, VMs and their virtual switches, on macOS, Windows and Linux.
export const VIRTUAL_INTERFACE = /^(?:utun|ipsec|ppp|bridge|vmnet|awdl|llw|docker|br-|veth|virbr|tun|tap|wg|tailscale|zt)|vethernet|virtualbox|vmware|hyper-v|wsl|docker|npcap|openvpn|wireguard|zerotier|tailscale|anyconnect|globalprotect|fortinet|forticlient|pulse secure|nordlynx|loopback/i;
