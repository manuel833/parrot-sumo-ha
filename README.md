<div align="center">

<img src="parrot_sumo/logo.png" alt="Parrot Sumo — Home Assistant local robot bridge" width="250">

# Parrot Jumping Sumo for Home Assistant

**Bring your original Jumping Sumo back to life with local control, live video and its built-in tricks.**

![Home Assistant OS](https://img.shields.io/badge/Home%20Assistant-OS%20%2F%20Supervised-18BCF2)
![Local MQTT](https://img.shields.io/badge/MQTT-local-149B86)
![Status](https://img.shields.io/badge/status-experimental-E7A635)

[![Add app repository](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fmanuel833%2Fparrot-sumo-ha)

[Deutsch](docs/DE.md) · [Wi-Fi conversion guide](docs/WIFI_SETUP.md) · [Configuration](parrot_sumo/DOCS.md) · [Changelog](parrot_sumo/CHANGELOG.md)

</div>

## Features

| Feature | What it does |
|---|---|
| Local control | Forward, reverse, turn, stop and adjustable speed |
| Controller dashboard | Two proportional joysticks over the camera, STOP, keyboard control and automatic device-entity discovery |
| Native movements | Balance, Jumper and Kicker posture; nine firmware animations |
| Camera | MQTT JPEG snapshots; optional MJPEG endpoint for compatible clients |
| Telemetry | Battery, posture and connection status via MQTT discovery |
| Reconnect | Automatic recovery after robot power-off with bounded retry intervals |
| Wi-Fi maintenance | Native update entity with verified versions, progress and opt-in script installation |
| Privacy | No cloud service or Parrot account required |

## 1. Install the Home Assistant app

Requires Home Assistant OS or Supervised on amd64/aarch64, a reachable MQTT broker and a supported Sumo reachable over IP.

Open **Settings → Apps → Install app → ⋮ → Repositories** and add:

```text
https://github.com/manuel833/parrot-sumo-ha
```

Install **Parrot Jumping Sumo**. This is an app (formerly add-on), not a Marketplace/HACS integration. The app creates MQTT entities automatically; no manual MQTT entity YAML is necessary.

## 2. Connect your robot

The original robot normally creates its own Wi-Fi access point at `192.168.2.1`. The app can connect directly if your Home Assistant host has a route to that network.

For permanent LAN access, use the optional [Wi-Fi conversion guide](docs/WIFI_SETUP.md). It documents a reversible client-mode modification on the original Jumping Sumo with internal Linux/BusyBox firmware. **A complete firmware flash is not required.**

## 3. Configure and start

In the app configuration, set `sumo_ip` to the robot's actual IP address (prefer a DHCP reservation). Leave MQTT fields empty when using the Supervisor-managed Mosquitto app.

The robot must have an intact, suitable battery and a safe test area before enabling movement. Camera, driving, tricks and jumping are separate opt-in features. Start with all of them off, verify telemetry and then enable one feature at a time.

## 4. Add the controller dashboard

The app installs the custom controller module automatically. Register `/local/parrot-sumo/controller.js?v=0.2.1` once as a dashboard JavaScript module, then add the controller from the card picker or use:

```yaml
type: custom:parrot-sumo-controller
entity: binary_sensor.parrot_sumo_online
```

Select just the connection entity: the controller finds its camera, telemetry, controls and maintenance entities on the same device. The [built-in cards](parrot_sumo/dashboard.yaml) remain available. See [dashboard installation](parrot_sumo/DOCS.md#controller-dashboard) and [Wi-Fi maintenance](parrot_sumo/DOCS.md#update-the-sumos-wi-fi-scripts-from-home-assistant).

## Support this project

If you find the Home Assistant app, controller or ongoing maintenance useful, you can optionally [☕ buy Manuel833 a coffee](https://buymeacoffee.com/manuel833). Donations support this project's development and are not required to use it.

### Credits

The optional Wi-Fi conversion is adapted from [CoyoteProd/Jumping-PEAP](https://github.com/CoyoteProd/Jumping-PEAP), whose WPA supplicant and libraries are downloaded from the pinned upstream revision. The adapted installer is published under AGPL-3.0-only. ARSDK packet handling also draws on [node-sumo](https://github.com/alronz/node-sumo) (MIT). Thanks to the original developers for making this project possible. Donations here support the Home Assistant bridge, dashboard, documentation and maintenance, not the upstream projects. See [third-party notices](THIRD_PARTY.md) for attribution and licenses.

## Compatibility and status

- Target: original Parrot Jumping Sumo (ARSDK 3, Linux/ARMv5).
- Jumping Night/Race and other Parrot robots are not verified.
- Successfully tested on one original Jumping Sumo: Wi-Fi client mode, MQTT, driving, telemetry and camera after repairing its physical camera connection.
- Automated protocol tests simulate discovery, packet handling, motion safety behavior and camera reassembly. Not every hardware trick has been verified.
- The robot has unauthenticated root Telnet/FTP and outdated firmware. Use an isolated, trusted IoT network and do not expose its services to the internet.
- See [safety, limitations and troubleshooting](parrot_sumo/DOCS.md).

## Development

```sh
cd parrot_sumo
npm test
```

The optional Wi-Fi tool is separately attributed and licensed under AGPL-3.0; it downloads a pinned upstream revision rather than redistributing binaries. See [third-party notices](THIRD_PARTY.md).

Independent community project by Manuel833. Not affiliated with or endorsed by Parrot or Home Assistant.
