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
