# Optional Wi-Fi client-mode conversion

**Read this before changing the robot.** This is not a custom firmware image or a complete firmware flash. The installer leaves stock kernel, motor control, camera software and Broadcom startup script in place. It adds a small opt-in startup hook, a WPA2 supplicant and a DHCP script, then switches the robot from its access point into Wi-Fi client mode.

The workflow is based on [CoyoteProd / Jumping-PEAP](https://github.com/CoyoteProd/Jumping-PEAP), adapted for an original Jumping Sumo with very limited RAM. The original project's advertised target is Jumping Night/Race; its unmodified installation procedure is **not recommended for the original Sumo**. Our adapted Wi-Fi method was verified on one original device; this generalized installer still needs hardware validation on other firmware revisions.

## Requirements

- Original Parrot Jumping Sumo, with working stock firmware and root Telnet on its own access point.
- A healthy correctly rated battery, charged before starting. Never use a swollen, ruptured or otherwise damaged battery. Do not disconnect power while files are being written.
- macOS or Linux computer, Git, Python **3.9–3.12** (the Python `telnetlib` module was removed in 3.13).
- A separate 2.4 GHz WPA2-Personal (AES/CCMP) network with DHCP; choose a different network subnet from the robot's original 192.168.2.0/24 AP. WPA3-only/enterprise networks are not supported by this installer.
- At least 12 MB available in the robot's media area `/data/ftp/internal_000`. Back up personal media first. Make sure the robot's AP and the target LAN are trusted; Telnet and FTP are unencrypted.

## Installation

### 1. Prepare while connected to the internet

```sh
git clone https://github.com/manuel833/parrot-sumo-ha.git
cd parrot-sumo-ha/tools/wifi
python3 --version
python3 install.py prepare
```

If your default Python is 3.13+, use an installed Python 3.12 executable for all commands below.

The preparation step checks out a specific Jumping-PEAP commit and verifies the required files exist. The binaries are downloaded locally, not shipped in this repository. Do not run the upstream `install.sh` separately.

### 2. Connect to the robot's original Wi-Fi

Power on the robot. Connect your computer to the Wi-Fi network advertised by that specific robot. Check its stock AP:

```sh
ping -c 4 192.168.2.1
nc 192.168.2.1 23
```

The expected shell is `[JS] $`. For a read-only check, enter:

```sh
id
cat /proc/cpuinfo
df -h
```

The installer verifies that the board identifies as a Jumping Sumo and that the session is root. If this check fails, stop. Exit the Telnet session or close that terminal before running the installer.

### 3. Perform the temporary connection test

Run this from your computer while still connected to the robot's original AP:

```sh
python3 install.py install
```

Enter your own target SSID followed by the WPA2 passphrase when asked. The passphrase input is hidden. You may instead supply only the SSID as an argument with `--ssid`; the password is always prompted. The script computes WPA2's PSK locally and transfers the resulting configuration to the robot. Treat this PSK as equivalent to the Wi-Fi password: it is not an anonymized value. No password is embedded in the code or written to a local credentials file.

The installer stages files in the internal media area, stores the configuration outside the FTP media directory, backs up an existing debug configuration, checks shell syntax and starts the temporary test. It does not activate persistent client mode yet. It prints the actual device MAC so you can identify the robot in your router.

### 4. Confirm the new IP

Once the installer says the test is running, reconnect your computer to the target Wi-Fi. Look up the robot's DHCP lease in the router using the MAC shown by the installer. Make sure it matches your device.

Within **10 minutes** of the test reaching DHCP:

```sh
python3 install.py confirm SUMO_LAN_IP
```

Replace `SUMO_LAN_IP` with the actual address. Confirmation creates an enable flag only after checking a prepared hook, root shell and a non-AP IPv4 lease. Wait at least 30 seconds before disconnecting power. Reserve the IP in your DHCP server so Home Assistant can reliably reconnect.

If the test does not receive a valid lease or is not confirmed, it attempts to reboot to stock AP mode. The device may require a manual power cycle if software reboot hangs.

### 5. Verify persistence

With a stationary robot, power cycle it once. The original access point should be available initially; after roughly 45 seconds the startup hook begins the transition to the target network. Allow around 90 seconds or longer for boot and DHCP. Use the actual IP in Home Assistant.

```sh
ping -c 4 SUMO_LAN_IP
nc -vz -w 3 SUMO_LAN_IP 44444
```

Do not attempt to turn or drive the robot via Telnet. Use the app's documented controls.

## Diagnostics and recovery

The available startup log may contain the SSID, MAC, IP and other network information. Review and remove these details before sharing it publicly. Never share the WPA configuration.

Connected to the robot's AP:

```sh
python3 install.py log
```

Connected to the target LAN:

```sh
python3 install.py log SUMO_LAN_IP
```

If a temporary test timed out, connect to the original AP and run:

```sh
python3 install.py retry
```

Then reconnect to your target LAN and confirm as above. If you already know the robot's reserved IP, `python3 install.py retry-auto SUMO_LAN_IP` waits for the connection and confirms automatically. Keep the two networks separate and verify the target IP belongs to your robot.

To disable permanent client mode, connect to the robot on its current IP and run:

```sh
python3 install.py rollback SUMO_LAN_IP
```

Wait for the result, then power cycle. If LAN access fails, try the factory AP during the first 45 seconds of boot and use `python3 install.py rollback`. This disables the hook without removing binaries or overwriting stock firmware files.

Emergency manual rollback from the robot's factory AP:

```sh
nc 192.168.2.1 23
```

```sh
rm -f /data/sumo-peap-enabled /data/sumo-peap-debug-ready
sync
```

Power cycle after the command completes. An inactive hook remains on the device; the original AP startup is unchanged. The WPA configuration and staged files remain on the device until removed intentionally.

## What changes on the robot?

- `/data/ftp/internal_000/sumo-peap/` — upstream binaries and client-mode scripts
- `/data/sumo-peap.conf` — device-local Wi-Fi configuration (mode 0600, password-equivalent PSK)
- `/data/sumo-peap.log` — diagnostics, potentially private
- `/etc/debug.conf` — guarded startup hook; pre-existing contents backed up if present
- `/data/sumo-peap-enabled` — flag controlling whether client mode starts
- `/data/sumo-peap-debug-ready` — staged-hook marker

The stock `/bin/broadcom_setup.sh`, motor software, camera software and firmware image are not replaced. The WPA/DHCP processes avoid daemon self-forking to reduce memory pressure; the script frees reclaimable caches at the transition. Nothing is written to the firmware update partition.

## Actual firmware recovery

If the original firmware cannot boot or the factory AP never appears, this installer is not a firmware recovery tool. Use the **exact model's official Parrot firmware and instructions**; do not install Jumping Night/Race images on an original Sumo. The upstream [Jumping-PEAP recovery notes](https://github.com/CoyoteProd/Jumping-PEAP#readme) are historical and not verified here. Stop if the model, firmware image or recovery procedure is uncertain.
