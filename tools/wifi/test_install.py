"""Offline regression tests for the generic Wi-Fi installer."""
import re
import os
import tempfile
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch
import install


class WifiConfigTests(unittest.TestCase):
    def test_known_wpa_psk_vector(self):
        cfg = install.wifi_config("IEEE", "password")
        self.assertIn("ssid=49454545", cfg)
        self.assertIn("psk=f42c6fc52df0ebef9ebb4b90b38a5f902e83fe1b135a70e23aed762e9710a12e", cfg)
        self.assertNotIn("password", cfg)
        self.assertIn("key_mgmt=WPA-PSK", cfg)

    def test_special_characters_are_encoded_not_shell_interpolated(self):
        cfg = install.wifi_config("My Wi-Fi \"'!", "A!b c$d'e")
        self.assertRegex(cfg, r"ssid=[0-9a-f]+")
        self.assertRegex(cfg, r"psk=[0-9a-f]{64}")
        self.assertNotIn("My Wi-Fi", cfg)
        self.assertNotIn("A!b", cfg)

    def test_invalid_lengths(self):
        for ssid, password in [("", "password"), ("x"*33, "password"),
                               ("Test", "short"), ("Test", "z"*64)]:
            with self.subTest(ssid=ssid, password_length=len(password)):
                with self.assertRaises(RuntimeError):
                    install.wifi_config(ssid, password)

    def test_remote_shell_scripts_syntax(self):
        for script in [install.CONNECT, install.DHCP, install.STARTUP]:
            subprocess.run(["sh", "-n"], input=script, text=True, check=True)

    def test_three_failed_attempts_and_one_boot_ap_recovery(self):
        # Exercise the actual shell scripts in a completely isolated mock device.
        # No network interfaces, kernel settings or real reboot are touched.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ("data", "tmp", "bin"):
                (root / name).mkdir()
            (root / "data/sumo-peap-enabled").touch()
            def mocked(script):
                return (script.replace("/data/", "@DATA@/")
                        .replace("/tmp/", "@TMP@/")
                        .replace("/proc/sys/vm/drop_caches", str(root / "drop_caches"))
                        .replace("@DATA@", str(root / "data"))
                        .replace("@TMP@", str(root / "tmp")))
            for name, body in {"bcmwl": "exit 1", "pidof": "exit 1",
                              "sync": "exit 0", "sleep": "exit 0",
                              "busybox": 'echo MOCK_REBOOT "$@"'}.items():
                command = root / "bin" / name
                command.write_text("#!/bin/sh\n" + body + "\n")
                command.chmod(0o755)
            env = dict(os.environ, PATH=str(root / "bin") + ":" + os.environ["PATH"])
            result = subprocess.run(["sh", "-s", "boot"], input=mocked(install.CONNECT),
                                    text=True, capture_output=True, env=env, timeout=5)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(re.findall(r"Wi-Fi attempt (\d)/3", result.stdout), ["1", "2", "3"])
            self.assertIn("MOCK_REBOOT reboot", result.stdout)
            self.assertTrue((root / "data/sumo-peap-recovery").exists())
            subprocess.run(["sh", "-s"], input=mocked(install.STARTUP),
                           text=True, env=env, timeout=5, check=True)
            self.assertFalse((root / "data/sumo-peap-recovery").exists())
            self.assertIn("stock AP active for this boot", (root / "data/sumo-peap.log").read_text())
            self.assertTrue((root / "data/sumo-peap-enabled").exists())

    def test_upgrade_verifies_staged_scripts_before_replacing_hook(self):
        from unittest.mock import MagicMock
        files = {name: b"old script" for name in
                 ("connect.sh", "clientmode.script", "start-hook.sh")}
        ftp = MagicMock()
        ftp.__enter__.return_value = ftp
        ftp.retrbinary.side_effect = lambda cmd, callback: callback(files[cmd.split(" ", 1)[1]])
        ftp.storbinary.side_effect = lambda cmd, file: files.__setitem__(cmd.split(" ", 1)[1], file.read())
        calls = []
        with patch.object(install, "open_sumo", return_value=MagicMock()), \
             patch.object(install, "verify"), \
             patch.object(install.ftplib, "FTP", return_value=ftp), \
             patch.object(install, "call", side_effect=lambda t, command: calls.append(command)):
            install.upgrade("192.0.2.10")
        self.assertEqual(files["connect.sh.previous"], b"old script")
        self.assertEqual(files["connect.sh.new"], install.CONNECT.encode())
        self.assertEqual(files["start-hook.sh.new"], install.STARTUP.encode())
        moves = [c for c in calls if c.startswith("mv ")]
        self.assertEqual(len(moves), 3)
        self.assertTrue(moves[-1].endswith("/start-hook.sh"))
        self.assertLess(max(i for i, c in enumerate(calls) if c.startswith("sh -n ")),
                        min(i for i, c in enumerate(calls) if c.startswith("mv ")))
        self.assertFalse(any(c.startswith(("rm -f " + install.CONF, "cat " + install.CONF)) for c in calls))

    def test_no_default_lan_address_or_ssid_required_for_confirmation(self):
        for action in ["confirm", "retry-auto"]:
            with patch("sys.argv", ["install.py", action]):
                with self.assertRaises(SystemExit) as exc:
                    install.main()
                self.assertEqual(exc.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
