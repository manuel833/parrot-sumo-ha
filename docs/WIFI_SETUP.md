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

With a stationary robot, power cycle it once. Version 0.1.8 starts client mode shortly after the original network initialization, rather than waiting 45 seconds. WPA and DHCP run in overlapping stages, and a connection can succeed on the first attempt. If all three attempts fail, the device attempts a reboot and stays in the stock AP for that boot. The next normal power cycle tries client mode again. Actual boot/DHCP time varies; an unsuccessful attempt can take up to about 20 seconds plus cleanup. Use the actual IP in Home Assistant.

### Upgrading an existing Wi-Fi conversion

**Home Assistant app 0.2.1+:** For an already reachable Sumo with the existing enabled conversion, turn on `enable_maintenance` in the app, restart the app, then use the controller’s visible **Sumo WLAN-Update → Prüfen → Update installieren** actions. It uses the configured Sumo IP and the same installer below. Keep the robot powered and stationary; wait for success before manually restarting it. See [app maintenance guide](../parrot_sumo/DOCS.md#update-the-sumos-wi-fi-scripts-from-home-assistant). The manual CLI below is an alternative and recovery path.

With the robot currently reachable on its LAN address, update the local repository and run:

```sh
git pull
cd tools/wifi
python3 install.py upgrade SUMO_LAN_IP
```

**Direct Sumo AP:** If the robot already has an enabled Wi-Fi conversion and is now staying in its stock AP fallback mode, update your local checkout **before** switching Wi-Fi, then connect to the robot's AP and run from the repository root:

```sh
python3 tools/wifi/install.py upgrade 192.168.2.1
```

Do not attempt the upgrade during a short temporary AP boot window: switching to LAN can interrupt script replacement. Wait for a stable AP fallback, or use the reachable LAN address instead. The direct AP command is only for an existing, activated conversion; for an unmodified robot use the initial installation procedure.

If already in the `tools/wifi` directory, omit the `cd` command. The upgrade verifies and backs up the previous scripts as `.previous` files, stages and checks the new scripts, and leaves the saved SSID and PSK untouched. App/installer 0.2.2 can resume an interrupted AP retry without using `mv`, reusing verified staging files and preserving earlier backups. Enabled LAN upgrades use noninteractive BusyBox renames. The Wi-Fi script version stays 0.2.1 because the startup scripts themselves are unchanged. Since 0.2.1 the small scripts are transferred as bounded base64 chunks over Telnet (no FTP for retry/upgrade), checked before and after installation, and reported with a verified version. Use `python3 tools/wifi/install.py status ROBOT_IP` for a read-only check. If the activation flag is missing, use the AP retry flow rather than upgrade. Power cycle only after the command completes successfully. The earlier 45-second AP window is replaced by three quick connection attempts and one automatic AP fallback boot.

If the target network is unusable, let all three attempts fail and wait for the AP fallback. If software reboot hangs, manually power cycle; the persisted recovery marker tells the next boot to stay in AP mode once. If client mode gets a lease but the network isolates the robot, temporarily make the target SSID unavailable to provoke fallback. Do not rely on the old 45-second rescue window after the upgrade.

To revert to the old scripts, from an accessible robot console verify the `.previous` files exist, then:

```sh
D=/data/ftp/internal_000/sumo-peap
ls -l "$D"/*.previous
sh -n "$D/connect.sh.previous" && sh -n "$D/clientmode.script.previous" && sh -n "$D/start-hook.sh.previous"
```

Only after all checks succeed:

```sh
chmod 700 "$D/connect.sh.previous" "$D/clientmode.script.previous" "$D/start-hook.sh.previous" &&
mv "$D/clientmode.script.previous" "$D/clientmode.script" &&
mv "$D/connect.sh.previous" "$D/connect.sh" &&
mv "$D/start-hook.sh.previous" "$D/start-hook.sh" &&
rm -f /data/sumo-peap-recovery && sync
```

Then power cycle. This restores the preceding startup behavior without changing Wi-Fi credentials.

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

Wait for the result, then power cycle. If LAN access fails, wait for the new three-attempt AP fallback (or, on pre-0.1.8 scripts, use the initial 45-second AP window) and run `python3 install.py rollback`. This disables the hook without removing binaries or overwriting stock firmware files.

Emergency manual rollback from the robot's factory AP:

```sh
nc 192.168.2.1 23
```

```sh
rm -f /data/sumo-peap-enabled /data/sumo-peap-debug-ready /data/sumo-peap-recovery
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
- `/data/sumo-peap-recovery` — one-boot fallback marker, cleared after a successful lease or AP fallback

The stock `/bin/broadcom_setup.sh`, motor software, camera software and firmware image are not replaced. The WPA/DHCP processes avoid daemon self-forking to reduce memory pressure; the script frees reclaimable caches at the transition. Nothing is written to the firmware update partition.

## Actual firmware recovery

If the original firmware cannot boot or the factory AP never appears, this installer is not a firmware recovery tool. Use the **exact model's official Parrot firmware and instructions**; do not install Jumping Night/Race images on an original Sumo. The upstream [Jumping-PEAP recovery notes](https://github.com/CoyoteProd/Jumping-PEAP#readme) are historical and not verified here. Stop if the model, firmware image or recovery procedure is uncertain.
