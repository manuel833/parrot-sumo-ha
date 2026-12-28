#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
# Upstream: https://github.com/CoyoteProd/Jumping-PEAP
"""Jumping-PEAP based installer for the original Parrot Jumping Sumo.
Uses the upstream WPA supplicant and libraries, without copying them to /lib.
Requires Python 3.9-3.12 and git (macOS/Linux). No complete firmware flash.
"""
import argparse, base64, ftplib, getpass, hashlib, io, re, secrets, shlex, subprocess, sys, time
from pathlib import Path
from contextlib import nullcontext
try:
    import telnetlib
except ImportError:
    raise SystemExit("Python 3.13+ requires standard-telnetlib; otherwise use Python 3.9–3.12.")

REPO = "https://github.com/CoyoteProd/Jumping-PEAP.git"
REV = "b6086d3878f0f918ef0816cae6063738ff21adc5"
LOCAL = Path(__file__).resolve().parent.parent / "tools" / "wifi" / "Jumping-PEAP"
AP = "192.168.2.1"
DIR = "/data/ftp/internal_000/sumo-peap"
CONF = "/data/sumo-peap.conf"
LOG = "/data/sumo-peap.log"
FLAG = "/data/sumo-peap-enabled"
RECOVERY = "/data/sumo-peap-recovery"
WIFI_VERSION = "0.2.1"
LEGACY_HASHES = {"clientmode.script":"fb02d7678a0546125feed695e51346ec", "connect.sh":"228092469a81ae1a47f1276d9c4d00ee", "start-hook.sh":"9dec7a534abbe139c92a052180778087"}
ACK = "/tmp/sumo-peap-confirmed"
READY = "/data/sumo-peap-debug-ready"
DEBUG = "/etc/debug.conf"
DEBUG_BACKUP = "/data/sumo-peap-debug-original"
HOOK_LINE = 'if [ -r /data/ftp/internal_000/sumo-peap/start-hook.sh ]; then . /data/ftp/internal_000/sumo-peap/start-hook.sh; fi # SUMO_PEAP_DEBUG_HOOK'
BOOT = "/bin/broadcom_setup.sh"
MARKER = 'wifi_state_change "WIFI_BCM_ACCESS_POINT_OK"'
BINARIES = {
    "wpa_supplicant": "wpa_supplicant",
    "libcrypto.so.1.1": "libcrypto.so.1.1",
    "libssl.so.1.1": "libssl.so.1.1",
    "libnl.so.1.1.4": "libnl.so.1.1.4",
    "libcrypto.so.1": "libcrypto.so.1.1",
    "libssl.so.1": "libssl.so.1.1",
    "libnl.so.1": "libnl.so.1.1.4",
}

def open_sumo(host):
    t = telnetlib.Telnet(host, 23, timeout=8)
    if not t.read_until(b"[JS] $", timeout=12).endswith(b"[JS] $"):
        t.close()
        raise RuntimeError("Keine erwartete Sumo-Konsole.")
    return t

def call(t, s, quiet=False):
    key = "__SUMO_" + secrets.token_hex(5) + "__"
    wire = s + (" " if s.rstrip().endswith("&") else "; ") + 'echo "' + key + ':$?"'
    t.write(wire.encode() + b"\n")
    n, m, result = t.expect([re.compile(key.encode() + rb":(\d+)[\r\n]+")], 20)
    if n < 0:
        print("Fehler beim Telnet-Befehl:", s.split()[0])
        if s in ("cat /proc/cpuinfo", "id") or s.startswith("/bin/busybox mv -f "):
            print(repr(result[-800:]))
        raise RuntimeError("Keine Befehlsbestätigung; Original-WLAN bei Bedarf durch Neustart wiederherstellen.")
    if int(m.group(1)):
        raise RuntimeError("Sumo-Befehl %s fehlgeschlagen (Status %s)." % (s.split()[0], m.group(1).decode()))
    value = result[:m.start()].decode(errors="replace").replace("\r", "")
    return "\n".join(l for l in value.splitlines() if key not in l).strip()

def verify(t):
    if "Jumping sumo" not in call(t, "cat /proc/cpuinfo"):
        raise RuntimeError("Kein bestätigter Jumping Sumo.")
    if "uid=0" not in call(t, "id"):
        raise RuntimeError("Root-Zugang fehlt.")

def prepare():
    if not LOCAL.exists():
        subprocess.run(["git", "clone", REPO, str(LOCAL)], check=True)
    subprocess.run(["git", "-C", str(LOCAL), "checkout", "--detach", REV], check=True)
    root = LOCAL / "LinuxFiles"
    for name in set(BINARIES.values()):
        if not (root / name).is_file():
            raise RuntimeError("GitHub-Datei fehlt: " + name)
    print("GitHub-Dateien lokal bereit. Jetzt mit Sumo-WLAN verbinden und install starten.")

def write_small(t, path, contents):
    call(t, "umask 077; : > " + shlex.quote(path))
    for line in contents.splitlines():
        call(t, "echo " + shlex.quote(line) + " >> " + shlex.quote(path))
    call(t, "chmod 600 " + shlex.quote(path))

# Adapted workflow from CoyoteProd/Jumping-PEAP LinuxFiles/wpa2power.sh and
# clientmode.script (AGPL-3.0). Uses upstream binaries unchanged, a separate
# DHCP hook, no /lib copies, no power-button overwrite, and recovery on failure.
DHCP = """#!/bin/sh
case "$1" in
  bound|renew)
    [ -n "$ip" ] && [ -n "$subnet" ] || exit 1
    ifconfig "$interface" "$ip" netmask "$subnet" up || exit 1
    echo "$router" > /tmp/sumo-peap-gateway
    : > /tmp/sumo-peap-lease
    ;;
esac
exit 0
"""
CONNECT = r"""#!/bin/sh
# Sumo Wi-Fi script set 0.2.1
trap '' HUP
D=/data/ftp/internal_000/sumo-peap
MODE="$1"
RECOVERY=/data/sumo-peap-recovery
LEASE=/tmp/sumo-peap-lease
WPA_PID=
DHCP_PID=

# The original network setup precedes DragonStarter. Give the main process a
# short settling interval, not a fixed 45-second AP window.
sleep 2
echo "=== Sumo Wi-Fi start: $MODE ==="

stop_child() {
    [ -n "$1" ] || return 0
    kill "$1" 2>/dev/null
    k=0
    while kill -0 "$1" 2>/dev/null && [ "$k" -lt 2 ]; do
        sleep 1
        k=$((k + 1))
    done
    # Only terminate this script's own WPA / DHCP child if necessary.
    if kill -0 "$1" 2>/dev/null; then kill -KILL "$1" 2>/dev/null; else wait "$1" 2>/dev/null; fi
    return 0
}
cleanup() {
    stop_child "$DHCP_PID"
    stop_child "$WPA_PID"
    DHCP_PID=
    WPA_PID=
    rm -f "$LEASE" /tmp/sumo-peap-gateway
}
fallback() {
    echo "Fallback to stock access point: $1"
    cleanup
    # In boot mode the recovery marker is already persisted before the
    # attempt. The next boot skips client mode once, without disabling it
    # permanently. In test mode the persistent enable flag is still absent.
    sync
    busybox reboot
    exit 1
}
run() {
    label="$1"; shift
    echo "$label"
    "$@" || return 1
}
if [ "$MODE" = boot ]; then
    # Also arm recovery when upgrading from the old startup hook.
    (umask 077; : > "$RECOVERY") || exit 1
    sync
fi

if pidof udhcpd >/dev/null 2>&1; then
    kill $(pidof udhcpd) || fallback "stock DHCP server"
fi
sleep 1
if pidof udhcpd >/dev/null 2>&1; then fallback "stock DHCP server still running"; fi
sync
echo 3 > /proc/sys/vm/drop_caches
export LD_LIBRARY_PATH="$D:/lib:/usr/lib"

connect_once() {
    cleanup
    [ ! -e "$LEASE" ] || return 1
    run "Broadcom WLAN down" bcmwl down || return 1
    run "Client mode" bcmwl ap 0 || return 1
    run "Infrastructure" bcmwl infra 1 || return 1
    run "2.4 GHz" bcmwl band b || return 1
    run "Broadcom WLAN up" bcmwl up || return 1
    # Remove the old AP IP before DHCP, without waiting a fixed 12 seconds.
    run "Clear AP address" ifconfig wifi_bcm 0.0.0.0 up || return 1
    "$D/wpa_supplicant" -D wext -i wifi_bcm -c /data/sumo-peap.conf </dev/null &
    WPA_PID=$!
    sleep 2
    kill -0 "$WPA_PID" 2>/dev/null || return 1
    # DHCP retries while WPA association is finishing; both stay foreground
    # to avoid daemon self-forking on this 28 MB device.
    udhcpc -f -i wifi_bcm -n -t 7 -T 2 -s "$D/clientmode.script" </dev/null &
    DHCP_PID=$!
    j=0
    while [ "$j" -lt 18 ]; do
        kill -0 "$WPA_PID" 2>/dev/null || return 1
        if [ -f "$LEASE" ]; then return 0; fi
        kill -0 "$DHCP_PID" 2>/dev/null || return 1
        sleep 1
        j=$((j + 1))
    done
    [ -f "$LEASE" ] && kill -0 "$WPA_PID" 2>/dev/null
}

attempt=1
connected=0
while [ "$attempt" -le 3 ]; do
    echo "Wi-Fi attempt $attempt/3"
    if connect_once; then connected=1; break; fi
    cleanup
    if [ "$attempt" -lt 3 ]; then sleep 2; fi
    attempt=$((attempt + 1))
done
[ "$connected" = 1 ] || fallback "three connection attempts failed"
bcmwl status
ifconfig wifi_bcm
sync
echo 3 > /proc/sys/vm/drop_caches

if [ "$MODE" = test ]; then
    echo "Confirm within 600 seconds."
    i=0
    while [ "$i" -lt 120 ]; do
        if [ -f /tmp/sumo-peap-confirmed ]; then
            echo "Connection confirmed."
            exit 0
        fi
        sleep 5
        i=$((i + 1))
    done
    fallback "test not confirmed"
else
    # Only disarm recovery after a verified DHCP lease.
    rm -f "$RECOVERY" || exit 1
    sync
fi
echo "Wi-Fi connected."
"""

STARTUP = """# Sourced by the stock DragonStarter via /etc/debug.conf.
# No changes to the stock Broadcom or power-button scripts.
if [ -f /data/sumo-peap-enabled ] && [ ! -f /tmp/sumo-peap-boot-started ]; then
    : > /tmp/sumo-peap-boot-started
    if [ -f /data/sumo-peap-recovery ]; then
        # A previous attempt failed or was interrupted. Stay in the original AP.
        rm -f /data/sumo-peap-recovery
        sync
        echo "Previous Wi-Fi start failed; stock AP active for this boot." >> /data/sumo-peap.log
    else
        (
            trap '' HUP
            if [ -f /data/sumo-peap-enabled ]; then
                exec sh /data/ftp/internal_000/sumo-peap/connect.sh boot
            fi
        ) </dev/null >/data/sumo-peap.log 2>&1 &
    fi
fi
"""

def wifi_config(ssid, passphrase):
    """Build WPA2-PSK config locally; never log or commit this value."""
    network = ssid.encode("utf-8")
    password = passphrase.encode("utf-8")
    if not 1 <= len(network) <= 32:
        raise RuntimeError("SSID must be 1–32 UTF-8 bytes.")
    if not 8 <= len(password) <= 63:
        raise RuntimeError("WPA2 passphrase must be 8–63 UTF-8 bytes.")
    psk = hashlib.pbkdf2_hmac("sha1", password, network, 4096, 32).hex()
    return ("ctrl_interface=/tmp/sumo-wpa\nnetwork={\n"
            + "    ssid=" + network.hex() + "\n"
            + "    key_mgmt=WPA-PSK\n    proto=RSN\n    pairwise=CCMP\n"
            + "    psk=" + psk + "\n}\n")

def install(ssid):
    root = LOCAL / "LinuxFiles"
    if not (root / "wpa_supplicant").is_file():
        raise RuntimeError("Bitte zuerst prepare im Internet ausführen.")
    if not 1 <= len(ssid.encode()) <= 32:
        raise RuntimeError("SSID must be 1–32 bytes.")
    password = getpass.getpass("WPA2 password: ")
    cfg = wifi_config(ssid, password)
    del password
    with open_sumo(AP) as t:
        verify(t)
        call(t, "grep -Fq " + shlex.quote(MARKER) + " " + BOOT)
        call(t, "test ! -e " + FLAG)
        interface=call(t, "ifconfig wifi_bcm")
        mac=re.search(r"HWaddr\s+([0-9A-Fa-f:]{17})", interface)
        if mac:
            print("Device MAC (find this address in your router):", mac.group(1))
        call(t, "mkdir -p " + DIR)
        call(t, "rm -f " + ACK)
        total = sum((root / p).stat().st_size for p in BINARIES.values())
        print("GitHub-Binärdateien:", total, "Bytes (interner Speicher, nicht /lib).")
        # Transfer via the standard Parrot media FTP root.
        with ftplib.FTP(AP, timeout=30) as f:
            f.login()
            f.cwd("/internal_000/sumo-peap")
            for dst, src in BINARIES.items():
                with (root / src).open("rb") as file:
                    f.storbinary("STOR " + dst, file)
                print("Übertragen:", dst)
            for name, body in (("connect.sh", CONNECT), ("clientmode.script", DHCP), ("start-hook.sh", STARTUP)):
                f.storbinary("STOR " + name, io.BytesIO(body.encode()))
        for dst, src in BINARIES.items():
            call(t, "test $(wc -c < " + DIR + "/" + dst + ") -eq " + str((root / src).stat().st_size))
        call(t, "chmod 700 " + DIR + "/wpa_supplicant " + DIR + "/connect.sh " + DIR + "/clientmode.script")
        call(t, "sh -n " + DIR + "/connect.sh && sh -n " + DIR + "/clientmode.script && sh -n " + DIR + "/start-hook.sh")
        version = call(t, "LD_LIBRARY_PATH=" + DIR + ":/lib:/usr/lib " + DIR + "/wpa_supplicant -v")
        print("Upstream WPA binary verified:", version)
        # Keep network credentials out of FTP directory and logs.
        write_small(t, CONF, cfg)
        call(t, "umask 077; : > " + LOG)
        stage_hook(t)
        call(t, "sh " + DIR + "/connect.sh test </dev/null >" + LOG + " 2>&1 &")
    print("Test läuft. Jetzt Mac wieder mit", ssid, "verbinden.")
    print("Bei erfolgreicher Verbindung innerhalb 600 Sekunden:")
    print('  python3 "%s" confirm IP_DES_SUMO' % sys.argv[0])
    print("Ohne Bestätigung versucht das Gerät automatisch neu zu starten.")
    print("Danach: python3 \"%s\" log (im Sumo-WLAN)." % sys.argv[0])

def retry():
    # Keep the already uploaded binaries and the existing Wi-Fi configuration.
    update_step(5, "Verbindung zum Sumo-AP prüfen")
    with open_sumo(AP) as t:
        verify(t)
        call(t, "sync; echo 3 > /proc/sys/vm/drop_caches")
        preflight(t, require_enabled=False)
        if exists(t, FLAG):
            raise RuntimeError("WLAN-Autostart bereits aktiviert. Statt retry bitte upgrade verwenden.")
        call(t, "rm -f " + ACK + " /tmp/sumo-peap-lease")
        stage_scripts(t, require_previous=False)
        call(t, "umask 077; : > " + LOG)
        stage_hook(t)
        call(t, "sh " + DIR + "/connect.sh test </dev/null >" + LOG + " 2>&1 &")
    print("Neuer Test gestartet; bestehende GitHub-Binaerdateien bleiben erhalten.")
    print("Mac wieder mit dem Ziel-WLAN verbinden, im Router neue IP suchen.")
    print('Innerhalb 600 Sekunden: python3 "%s" confirm IP_DES_SUMO' % sys.argv[0])
    print("Wenn keine IP erscheint: Neustart abwarten, Sumo-WLAN verbinden und log abrufen.")

def stage_hook(t):
    """Use the stock DragonStarter debug-config hook, without copying root binaries."""
    call(t, "test ! -e " + FLAG)
    call(t, "grep -Fq 'source /etc/debug.conf' /bin/DragonStarter.sh")
    call(t, "sh -n " + DIR + "/start-hook.sh")
    call(t, "test -r " + DIR + "/start-hook.sh")
    # Any old broadcom patch must be absent; never install two startup hooks.
    if "SUMO_PEAP_HOOK" in call(t, "cat " + BOOT):
        raise RuntimeError("Ein alter Broadcom-Start-Hook existiert noch; nicht doppelt installieren.")
    state = call(t, "if [ -e " + DEBUG + " ]; then echo DEBUG_EXISTS; else echo DEBUG_MISSING; fi")
    if re.search(r"^DEBUG_EXISTS$", state, re.M):
        current = call(t, "cat " + DEBUG)
        if "SUMO_PEAP_DEBUG_HOOK" in current:
            if "sumo-peap/start-hook.sh" not in current:
                raise RuntimeError("Unerwarteter bestehender Debug-Hook.")
        else:
            print("Vorhandene Debug-Konfiguration sichern, ohne cp.", flush=True)
            call(t, "test ! -e " + DEBUG_BACKUP + " && cat " + DEBUG + " > " + DEBUG_BACKUP)
            call(t, "echo '' >> " + DEBUG + " && echo " + shlex.quote(HOOK_LINE) + " >> " + DEBUG)
    elif re.search(r"^DEBUG_MISSING$", state, re.M):
        print("Lege winzigen Debug-Start-Hook an (kein cp).", flush=True)
        call(t, "umask 077; echo " + shlex.quote(HOOK_LINE) + " > " + DEBUG)
    else:
        raise RuntimeError("Debug-Konfigurationsstatus unklar.")
    call(t, "sh -n " + DEBUG)
    call(t, "grep -Fq SUMO_PEAP_DEBUG_HOOK " + DEBUG)
    call(t, "umask 077; : > " + READY)
    print("Stock-Debug-Hook vorbereitet, aber noch NICHT aktiviert.", flush=True)

def confirm(host, existing=None):
    """Only enable an already prepared, verified hook, using shell builtins."""
    with (nullcontext(existing) if existing is not None else open_sumo(host)) as t:
        verify(t)
        address = call(t, "ifconfig wifi_bcm")
        mac=re.search(r"HWaddr\s+([0-9A-Fa-f:]{17})", address)
        if mac: print("Device MAC:", mac.group(1))
        if "inet addr:192.168.2.1" in address or not re.search(r"inet addr:(?!0\.0\.0\.0)\d+\.\d+\.\d+\.\d+", address):
            raise RuntimeError("Keine bestätigte neue IPv4-Adresse.")
        call(t, "test -f " + READY + " && test -f " + DEBUG + " && test -x " + DIR + "/connect.sh && test -f " + CONF + " && test -f /tmp/sumo-peap-lease")
        # No external cp/touch/sync/fork while WPA uses the limited RAM.
        call(t, "umask 077; : > " + FLAG + " && : > " + ACK + " && test -f " + FLAG + " && test -f " + ACK)
        print("Dauerhafter Start-Hook AKTIVIERT. Original-Broadcomskript blieb unverändert.")
        print("Bitte vor Stromtrennung mindestens 30 Sekunden warten.")
        print("Beim Neustart versucht der Sumo sofort bis zu dreimal das Ziel-WLAN; danach folgt ein AP-Rückfall.")

def rollback(host):
    with open_sumo(host) as t:
        verify(t)
        call(t, "rm -f " + FLAG + " " + READY + " " + RECOVERY)
        print("Automatische WLAN-Verbindung deaktiviert. Der inaktive Debug-Hook ist harmlos.")
        print("Bitte Sumo neu starten; originaler AP bleibt aktiv.")

def retry_auto(host):
    retry()
    print("Jetzt Mac mit dem Ziel-WLAN verbinden. Ich warte auf Telnet an", host, flush=True)
    deadline = time.monotonic() + 540
    while time.monotonic() < deadline:
        try:
            t = open_sumo(host)
        except (OSError, EOFError, RuntimeError):
            print("Warte auf", host, "...", flush=True)
            time.sleep(8)
            continue
        with t:
            print("Telnet-Konsole erreichbar. Dauerhafte Aktivierung wird geprüft.", flush=True)
            confirm(host, existing=t)
        return
    raise RuntimeError("Keine Verbindung. Nach automatischem Neustart im Sumo-WLAN erneut log abrufen.")


def update_step(percent, label):
    print("SUMO_UPDATE_STEP=" + str(percent) + "|" + label, flush=True)

def script_set():
    return {"clientmode.script": DHCP, "connect.sh": CONNECT, "start-hook.sh": STARTUP}

def remote_hash(t, path):
    result = call(t, "md5sum " + shlex.quote(path))
    match = re.search(r"^([a-fA-F0-9]{32})\s+.*$", result, re.M)
    if not match:
        raise RuntimeError("Hash-Prüfung fehlgeschlagen: " + path.rsplit("/", 1)[-1])
    return match.group(1).lower()

def exists(t, path, mode="-f"):
    result = call(t, "if [ " + mode + " " + shlex.quote(path) + " ]; then echo SUMO_PRESENT; else echo SUMO_MISSING; fi")
    return bool(re.search(r"^SUMO_PRESENT$", result, re.M))

def installed_version(t):
    old = {}
    for name in script_set():
        if not exists(t, DIR + "/" + name):
            return "not installed"
        old[name] = remote_hash(t, DIR + "/" + name)
    expected = {name: hashlib.md5(body.encode()).hexdigest() for name, body in script_set().items()}
    if old == expected:
        return WIFI_VERSION
    if old == LEGACY_HASHES:
        return "0.1.8"
    return "unverified"

def preflight(t, require_enabled=True):
    verify(t)
    if not exists(t, CONF):
        raise RuntimeError("WLAN-Konfiguration fehlt. Erstinstallation am Mac erforderlich.")
    if not exists(t, DIR + "/wpa_supplicant", "-x"):
        raise RuntimeError("WPA Supplicant fehlt oder ist nicht ausführbar. Erstinstallation erforderlich.")
    if require_enabled and not exists(t, FLAG):
        raise RuntimeError("WLAN-Aktivierung fehlt. Mit Sumo-AP verbinden und retry-auto mit der LAN-IP ausführen.")
    if require_enabled:
        call(t, "grep -Fq SUMO_PEAP_DEBUG_HOOK " + DEBUG)

def stage_scripts(t, require_previous=True):
    """Resume a partially completed transfer, preserving verified old scripts.

    In AP recovery the enable flag is absent, so no boot hook consumes the
    files. Use verified copies there to avoid the stock mv implementation.
    For an enabled installation, use noninteractive atomic BusyBox renames.
    """
    scripts = script_set()
    pending = {}
    for i, (name, body) in enumerate(scripts.items()):
        path = DIR + "/" + name
        expected = hashlib.md5(body.encode()).hexdigest()
        if exists(t, path) and remote_hash(t, path) == expected:
            update_step(20 + i * 15, name + " bereits aktuell")
            if not exists(t, path, "-x"):
                call(t, "chmod 700 " + path)
            continue
        pending[name] = expected
        stage = path + ".new"
        if exists(t, stage) and remote_hash(t, stage) == expected:
            update_step(20 + i * 15, name + " bereits übertragen")
        else:
            update_step(20 + i * 15, "Übertrage " + name)
            encoded = base64.b64encode(body.encode()).decode("ascii")
            buf = path + ".b64"
            call(t, "umask 077; : > " + buf)
            for start in range(0, len(encoded), 384):
                call(t, "echo " + shlex.quote(encoded[start:start+384]) + " >> " + buf)
            call(t, "base64 -d " + buf + " > " + stage + " && rm -f " + buf)
        if remote_hash(t, stage) != expected:
            raise RuntimeError("Upload-Prüfsumme falsch: " + name)
        call(t, "sh -n " + stage)
        call(t, "chmod 700 " + stage)
    update_step(65, "Sichere bisherige Startskripte")
    call(t, "sync; echo 3 > /proc/sys/vm/drop_caches")
    for name in pending:
        path = DIR + "/" + name
        if exists(t, path):
            old_hash = remote_hash(t, path)
            backup = path + ".previous"
            if exists(t, backup):
                if remote_hash(t, backup) == old_hash:
                    continue
                # Preserve the original backup across an interrupted retry.
                backup = path + ".before-retry"
            if not exists(t, backup) or remote_hash(t, backup) != old_hash:
                call(t, "cat " + path + " > " + backup)
            if remote_hash(t, backup) != old_hash:
                raise RuntimeError("Sicherung fehlgeschlagen: " + name)
        elif require_previous:
            raise RuntimeError("Bisheriges Startskript fehlt: " + name)
    update_step(80, "Aktiviere überprüfte Skripte")
    call(t, "sync; echo 3 > /proc/sys/vm/drop_caches")
    if not require_previous and exists(t, FLAG):
        raise RuntimeError("WLAN-Autostart wurde aktiviert; AP-Recovery abgebrochen.")
    for name, expected in pending.items():
        path = DIR + "/" + name
        if require_previous:
            # Bypass aliases and overwrite prompts; keep atomic replacement
            # while the permanent startup hook is enabled.
            call(t, "/bin/busybox mv -f " + path + ".new " + path + " </dev/null")
        else:
            # The stock AP recovery has no active boot hook. Do not rely on mv
            # at all on this path; the checked staging file remains recoverable.
            call(t, "cat " + path + ".new > " + path)
            call(t, "chmod 700 " + path)
        if remote_hash(t, path) != expected:
            raise RuntimeError("Aktivierungsprüfung fehlgeschlagen: " + name)
    update_step(90, "Prüfe installierte Dateien")
    for name, body in scripts.items():
        if remote_hash(t, DIR + "/" + name) != hashlib.md5(body.encode()).hexdigest():
            raise RuntimeError("Installationsprüfung fehlgeschlagen: " + name)
    call(t, "sync")

def status(host):
    update_step(5, "Verbindung und vorhandene Installation prüfen")
    with open_sumo(host) as t:
        verify(t)
        call(t, "sync; echo 3 > /proc/sys/vm/drop_caches")
        preflight(t)
        ver = installed_version(t)
        print("SUMO_UPDATE_VERSION=" + ver, flush=True)
        print("Installierte WLAN-Skripte: " + ver, flush=True)

def upgrade(host):
    """Update an already configured Sumo without touching its credentials."""
    update_step(5, "Verbindung und vorhandene Installation prüfen")
    with open_sumo(host) as t:
        # The factory robot has extremely little RAM — reclaim page cache first.
        verify(t)
        call(t, "sync; echo 3 > /proc/sys/vm/drop_caches")
        preflight(t)
        ver = installed_version(t)
        print("SUMO_UPDATE_VERSION=" + ver, flush=True)
        if ver == WIFI_VERSION:
            update_step(100, "Bereits aktuell")
            print("WLAN-Skripte bereits aktuell; keine Dateien geändert.")
            return
        stage_scripts(t)
        call(t, "rm -f " + RECOVERY + " && sync")
        if installed_version(t) != WIFI_VERSION:
            raise RuntimeError("Abschließende Versionsprüfung fehlgeschlagen.")
        print("SUMO_UPDATE_VERSION=" + WIFI_VERSION, flush=True)
        update_step(100, "Update verifiziert, manueller Neustart nötig")
    print("Fast Wi-Fi startup installed. Existing WLAN credentials are unchanged.")
    print("Power cycle only after this command succeeds; previous scripts remain as .previous files.")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["prepare", "install", "retry", "retry-auto", "confirm", "log", "rollback", "upgrade", "status"])
    p.add_argument("host", nargs="?", help="IP für confirm/log/rollback")
    p.add_argument("--ssid", help="Target 2.4 GHz WPA2-Personal SSID (prompted if omitted)")
    a = p.parse_args()
    if a.action == "prepare": prepare()
    elif a.action == "install": install(a.ssid if a.ssid is not None else input("WLAN SSID: "))
    elif a.action == "retry": retry()
    elif a.action == "retry-auto":
        if not a.host: p.error("retry-auto requires the expected LAN IP")
        retry_auto(a.host)
    elif a.action == "confirm":
        if not a.host: p.error("confirm requires the LAN IP from the router")
        confirm(a.host)
    elif a.action == "status": status(a.host or AP)
    elif a.action == "upgrade":
        if not a.host: p.error("upgrade requires the currently reachable robot IP")
        upgrade(a.host)
    elif a.action == "rollback": rollback(a.host or AP)
    else:
        with open_sumo(a.host or AP) as t:
            verify(t)
            print(call(t, "cat " + LOG))
def cli():
    try: main()
    except (OSError, EOFError, RuntimeError, subprocess.CalledProcessError, ftplib.Error) as e:
        print("Abbruch:", e, file=sys.stderr)
        print("Bei Verbindungsverlust Sumo neu starten und das Original-WLAN versuchen.", file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    cli()
