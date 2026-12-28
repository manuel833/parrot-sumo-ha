## 0.1.1
- Discovery compatibility: numeric port with NUL (SumoPy), string port without NUL (node-sumo), and legacy string with NUL.
- Log actual discovery replies or the number of bytes received on connection close.
- Treat c2d_port=0 as an occupied session, not a successful handshake.
- Send neutral/command PCMD at 40 Hz.
- Added fallback regression test. Hardware validation pending.
