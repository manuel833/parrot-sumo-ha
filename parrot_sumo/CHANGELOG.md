## 0.2.3
- Lower-latency camera: up to 8 new MQTT JPEGs per second, no video backlog, a single bounded snapshot request and stale fragment rejection.
- Confirm accepted or rejected joystick commands, show the bridge response and clock/latency errors. Correct client clock skew only with a fresh round trip, keep bounded deadman stop and reject pre-STOP commands.
- Add native directional buttons as a diagnostic and fallback for driving.

## 0.2.2
- AP recovery no longer uses `mv`: verifies and copies staged scripts while the startup hook is disabled. Resumes partial transfers and preserves the first backup.
- Enabled Wi-Fi upgrades use noninteractive BusyBox rename and reclaim cache before activation. Wi-Fi script version remains 0.2.1.

## 0.2.1
- Mobile-first controller layout, larger touch controls, expanded camera/fullscreen mode and collapsible tricks.
- Visible WLAN maintenance panel with actual installed/available script versions, check action, progress and meaningful error messages.
- Native MQTT update entity and opt-in installation, verified through on-device script checksums.
- Replace FTP transfers of small scripts during retry/upgrade with bounded Telnet chunks, staged validation, backup and post-install verification. Initial binary setup still uses FTP.
- Distinguish missing activation/configuration from connection errors; new read-only CLI status action.

## 0.2.0
- New camera-overlay controller with dual proportional joysticks, keyboard control, STOP and device-based entity discovery from one selected entity.
- App automatically installs the frontend resource into its own Home Assistant www subfolder; register it once as a dashboard module.
- Opt-in Wi-Fi startup-script upgrade from Home Assistant using the configured robot IP; shares the CLI installer, retains credentials and requires a manual restart after success.
- Add short-lived validated joystick commands and close the ARSDK session during Wi-Fi maintenance.

## 0.1.8
- Faster reconnect: target a 3-second cycle including TCP attempt time, with a shorter connect timeout and remembered discovery format.
- Optional Wi-Fi installer now starts client mode promptly, attempts association/DHCP up to three times, and falls back to one stock AP boot if unsuccessful.
- Add an upgrade action for existing Wi-Fi installations without changing the saved credentials.

## 0.1.7
- Add original app icon and logo, improve repository and store presentation.
- Publish a generalized optional Wi-Fi client-mode installer and bilingual setup/recovery documentation.
- No changes to the previously tested robot-control protocol.

## 0.1.6
- Use adaptive reconnect delay (3, 6, 12, 15 seconds) and log repeated offline status only once per minute.
- Do not retry alternate discovery formats when TCP could not connect at all.
- Keep camera enabled across ordinary power cycles after successful streaming; disable only after two consecutive early failures without JPEG.
- Fix controller button availability before first press.

## 0.1.5
- Add native firmware posture commands (standing, jumper, kicker) and nine animation commands.
- Expose MQTT buttons and add controller sections for positions and tricks.
- Opt-in enable_tricks; spin jump additionally requires enabled jumping, jumper posture and battery guard.
- Neutral PCMD during animations relinquishes manual input; STOP or manual driving cancels active animations, with timeout.

## 0.1.4
- Honor the negotiated ARStream ACK interval: negative or missing means no video ACKs; JPEG assembly still works.
- Start experimental video once after control telemetry is established; no repeated camera-enable commands.
- Camera is opt-in by default and disabled for subsequent reconnects after a connection loss with video active.
- Add regression test for no-ACK streaming (Parrot ARSDK Protocols §5.3).

## 0.1.3
- Separate normal driving stop from emergency jump motor stop; normal release sends zero speed and turn only.
- Cancel an active jump only on intentional stop or connection loss.
- Log new drive commands and alert-state changes for diagnosis.

## 0.1.2
- Request video on reliable ARNETWORK channel 11, matching SumoPy.
- Add camera packet/ACK/frame diagnostics and trim JPEG padding.
- Neutral PCMD uses flag 1 with zero speed and turn.
- Increase UDP receive buffer where supported.
- Include a custom HA dashboard controller (controller.js, controller.yaml).

## 0.1.1
- Discovery compatibility: numeric port with NUL (SumoPy), string port without NUL (node-sumo), and legacy string with NUL.
- Log actual discovery replies or the number of bytes received on connection close.
- Treat c2d_port=0 as an occupied session, not a successful handshake.
- Send neutral/command PCMD at 40 Hz.
- Added fallback regression test. Hardware validation pending.
