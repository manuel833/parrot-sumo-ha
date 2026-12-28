# Parrot Jumping Sumo

Bring your original Parrot Jumping Sumo into Home Assistant — completely local, without a Parrot account or cloud service.

- MQTT discovery for robot status, battery, posture and controls
- Hold-to-drive controller with adjustable speed and emergency stop
- Native Balance, Jumper and Kicker postures plus nine built-in tricks
- Live MJPEG camera support via MQTT snapshots or optional HTTP stream
- Automatic reconnection after the robot is turned off or restarted
- Optional reversible Wi-Fi client mode on supported original firmware

Start with movement, tricks and camera disabled, configure the robot's reachable IP, then enable features individually after checking telemetry and battery condition.

For installation, configuration, dashboard setup, safe operation and troubleshooting, open the **Documentation** tab.

Independent experimental community project. Original Jumping Sumo is the target hardware; other Parrot models are not verified.

## Support and credits

[☕ Buy Manuel833 a coffee](https://buymeacoffee.com/manuel833) to support this independent Home Assistant app and controller. Donations are entirely optional.

The optional Wi-Fi conversion is adapted from [CoyoteProd/Jumping-PEAP](https://github.com/CoyoteProd/Jumping-PEAP) (AGPL-3.0); ARSDK packet layouts are adapted from [node-sumo](https://github.com/alronz/node-sumo) (MIT). See the [third-party notices](https://github.com/manuel833/parrot-sumo-ha/blob/main/THIRD_PARTY.md).
