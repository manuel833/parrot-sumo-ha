# Parrot Jumping Sumo — documentation

A local ARSDK 3 to MQTT bridge for the original Jumping Sumo. It runs in Home Assistant OS/Supervised, not on the robot. No firmware flash is required to use the app.

## Getting started

1. Ensure the robot is powered by a suitable, undamaged battery.
2. Make the robot reachable from Home Assistant's network. The stock AP address is `192.168.2.1`. For LAN client mode see the [optional Wi-Fi conversion guide](https://github.com/manuel833/parrot-sumo-ha/blob/main/docs/WIFI_SETUP.md).
3. Set `sumo_ip` to the actual IPv4 address. A DHCP reservation is recommended.
4. If using the Supervisor-managed Mosquitto app, keep MQTT host/user/password blank. Otherwise configure your own broker below.
5. Start and open the logs; successful messages include `MQTT verbunden`, `Discovery OK` and `Sumo ARSDK verbunden`.
6. Open Settings → Devices & Services → MQTT → Devices → Parrot Sumo. MQTT discovery should be enabled.

## Configuration

| Option | Default | Description |
|---|---|---|
| `sumo_ip` | `192.168.2.1` | Robot's actual IPv4 address |
| `enable_drive` | `false` | Allow movement |
| `enable_tricks` | `false` | Allow posture and native animation commands |
| `enable_maintenance` | `false` | Allow manual updates of the existing Wi-Fi startup scripts over root Telnet/FTP |
| `enable_jump` | `false` | Additional opt-in for jumping; requires suitable power, Jumper posture and battery guard |
| `camera_enabled` | `false` | Enable video reception |
| `drive_ms` | `450` | Duration of each movement pulse (100–700 ms) |
| `mjpeg_port` | `0` | Optional standalone HTTP stream; 0 disables it |
| `mqtt_host` | empty | Supervisor-managed Mosquitto, or custom broker |
| `mqtt_port` | `1883` | Custom MQTT port |
| `mqtt_tls` | `false` | TLS for custom MQTT broker |
| `mqtt_user` / `mqtt_password` | empty | Optional custom broker login |

After changing app settings, restart the app. Do not publish your options file, broker credentials or robot network details.

## Entities

Default entity IDs (Home Assistant may assign suffixes if IDs already exist):

- `binary_sensor.parrot_sumo_online`
- `sensor.parrot_sumo_battery`, `sensor.parrot_sumo_posture`
- `camera.parrot_sumo_camera`
- `number.parrot_sumo_speed` (10–40%)
- `text.parrot_sumo_joystick` (short-lived proportional drive commands; used by the controller)
- `update.parrot_sumo_wifi_scripts`, `button.parrot_sumo_wifi_check`, `sensor.parrot_sumo_wifi_update_status` (opt-in maintenance); the old update button remains compatible.
- `button.parrot_sumo_forward`, `backward`, `left`, `right`, `stop`
- `button.parrot_sumo_posture_standing`, `posture_jumper`, `posture_kicker`
- `button.parrot_sumo_jump_high`, `jump_long`
- `button.parrot_sumo_trick_spin`, `trick_tap`, `trick_slow_shake`, `trick_metronome`, `trick_ondulation`, `trick_spin_jump`, `trick_spin_posture`, `trick_spiral`, `trick_slalom`

All abbreviated buttons use the same `button.parrot_sumo_` prefix. Unavailable buttons mean a feature or connectivity guard is not satisfied. An MQTT button that has never been pressed may show `unknown`; that alone does not mean the button is blocked.

### Controller dashboard

**Option A — built-in cards:** copy [dashboard.yaml](https://github.com/manuel833/parrot-sumo-ha/blob/main/parrot_sumo/dashboard.yaml) into a manual Lovelace card.

**Option B — custom controller (app 0.2.1+):**

1. Start the updated app. It automatically copies its dashboard module into the Home Assistant configuration folder at `www/parrot-sumo/controller.js`. It does not modify dashboards or internal storage.
2. Register `/local/parrot-sumo/controller.js?v=0.2.3` as a JavaScript module in Settings → Dashboards → Resources (advanced mode may be necessary). If you registered an older version, update its existing URL instead of creating a duplicate. In YAML mode use your existing Lovelace resource configuration.
3. Edit a dashboard → Add card → **Parrot Sumo Controller** and select the Sumo connection entity. Or use a manual card:

```yaml
type: custom:parrot-sumo-controller
entity: binary_sensor.parrot_sumo_online
```

The card discovers other entities on the same MQTT device from the entity registry (including renamed siblings when registry data is available). The default entity IDs also work on restricted/older frontends. It overlays two independent proportional joysticks on the MQTT camera feed: left for motion, right for steering; both can be held together. Release, blur, hidden tab or STOP requests neutral movement; a firmware-side short command pulse also expires if control is interrupted. Use arrows/WASD while the camera area is focused. MQTT JPEGs are published at up to eight frames per second; slow connections skip frames instead of accumulating them. The controller requests only one fresh snapshot at a time and shows the bridge’s accepted/rejected drive status. Keep the browser and HA clocks synchronized; a small round-trip clock correction is attempted if timestamps differ. Use the collapsible Direction buttons to test bounded native drive independently of the joysticks.

If the resource copy fails, download [controller.js](controller.js) manually to `www/parrot-sumo/controller.js`. Clear the frontend cache after updating. No extra HACS repository is required.

## Update the Sumo's Wi-Fi scripts from Home Assistant

For an **existing, enabled Wi-Fi conversion** only (not the initial setup or a full firmware flash):

1. In app configuration enable `enable_maintenance`, then restart the app.
2. With the robot stationary, reachable and reliably powered, use the visible **Sumo WLAN-Update** panel. Press **Prüfen** to compare the actual installed script checksums. If an update is available, press **Update installieren** (or use the native Home Assistant update entity).
3. Wait for the update progress to finish and the verified version to appear. If it fails, the panel and app log show the error. A missing activation flag requires the AP-based retry procedure; it is never blindly re-enabled. Movement is blocked during the update. The fixed, bundled installer uses the configured `sumo_ip`, verifies the existing installation, backs up and stages small scripts through the existing Telnet session, without requiring FTP, and leaves the saved Wi-Fi credentials untouched.
4. Only after success, manually restart the robot. Disable `enable_maintenance` again when finished. Do not disconnect power or restart the app during the update.

Manual CLI upgrade and recovery instructions remain in the [Wi-Fi guide](../docs/WIFI_SETUP.md). This operation has been tested with mocked transports, not on physical hardware from the app yet.

## Tricks and jumping

Native posture and animation commands use the original firmware, not programmed driving patterns. Enable tricks only with a healthy supply and enough unobstructed space. Jumping uses a separate permission and additionally requires Jumper posture, sufficient reported battery and no battery warning. Spin Jump requires both trick and jump permission. Ordinary drive release does not issue emergency jump commands.

STOP requests cancellation of an active animation or jump; it is not a guaranteed physical emergency stop if network or power is lost. Keep the robot in sight, stay clear of wheels and jump mechanism, and begin with wheels safely supported. Never jump with a damaged battery or unsuitable temporary power supply. The firmware's reported battery percentage is not proof of a healthy battery.

## Camera

Set `camera_enabled: true`, then restart the app. The bridge observes the negotiated ARStream ACK policy and publishes complete JPEG frames to MQTT at a limited rate. MQTT camera updates may be slower than the original camera frame rate.

For a faster compatible client, set `mjpeg_port` to a free port, e.g. 8098. The app provides:

- `http://HA_IP:8098/stream.mjpg`
- `http://HA_IP:8098/snapshot.jpg`

Replace `HA_IP` with your own Home Assistant host address. Configure the **MJPEG IP Camera** integration with these URLs, or use a compatible local stream client. The endpoint has no authentication; keep it on a trusted isolated network and never port-forward it.

After a normal robot power cycle the camera reconnects. Two consecutive early connection losses without a valid JPEG may temporarily disable camera streaming until the app restarts, to avoid repeatedly crashing legacy firmware.

## Troubleshooting

| Symptom | Check |
|---|---|
| Sumo offline / EHOSTUNREACH | Is it powered, booted and reachable from the HA host? Boot and DHCP can take several seconds; check the current robot IP and allow time for its own connection attempts. |
| TCP discovery refused | Verify the actual address and ensure no other controller is connected; robot's `dragon-prog` must listen on TCP 44444. |
| No UDP telemetry | Permit local UDP from/to the robot, including controller receive port 43210 and negotiated robot destination port (normally 54321). No WAN forwarding. |
| No entities | Enable MQTT discovery and ensure broker ACLs permit `homeassistant/#` and `parrot_sumo/#`. |
| Buttons disabled | Check app permissions, connection, battery, posture and alerts. For a recently updated custom card, hard-refresh the browser. |
| Camera unavailable | Enable it, check `Kamera Diagnose` and look for valid JPEG frames. If the device advertises USB video but no frames, the physical camera connector may be loose; inspect only with power disconnected. |
| Repeated errors when off | App targets a 3-second reconnect cycle including the TCP attempt, with repeated offline logs limited to roughly once per minute. A reachable but nonresponsive robot may take longer. |
| Limited RAM | Old Sumo hardware has about 28 MB usable RAM. Do not delete system files or replace firmware binaries. Advanced users may inspect with `free` and `netstat -lntp` on their own robot. |

## Privacy, security, and removal

This app does not require a cloud account. The robot's stock operating system is old and exposes unauthenticated root Telnet and FTP. Use a dedicated trusted IoT network with appropriate firewall rules; never expose the robot or the optional MJPEG endpoint to the internet. Redact network details, device identifiers, passwords and logs before attaching them to a public issue.

Stopping or removing the Home Assistant app does not change the robot. If you used the optional Wi-Fi conversion tool, follow its separate rollback procedure to disable the startup hook. MQTT discovery is retained: remove the device/entities through Home Assistant or clear only the corresponding retained discovery entries from your broker if desired.

## Compatibility and attribution

Experimental community software. Verified on one original Sumo; other variants and all physical trick combinations are not yet verified. See the [README](https://github.com/manuel833/parrot-sumo-ha), [German guide](https://github.com/manuel833/parrot-sumo-ha/blob/main/docs/DE.md), and [third-party notices](https://github.com/manuel833/parrot-sumo-ha/blob/main/THIRD_PARTY.md). ARSDK packet layout adapted from node-sumo (MIT, Acision/The Hybrid Group); its license is included.
