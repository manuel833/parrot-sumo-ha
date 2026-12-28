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

    def test_telnet_stage_verifies_scripts_and_preserves_backup(self):
        import hashlib
        import base64
        import shlex
        from unittest.mock import MagicMock
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            scripts=install.script_set()
            for name in scripts:
                (root/name).write_bytes(b"old script")
            calls=[]
            def fake_call(t, command):
                calls.append(command)
                command=command.replace(install.DIR, str(root)).replace(install.FLAG, str(root/"enabled"))
                command=command.replace("/bin/busybox mv -f ", "mv -f ")
                if command.startswith("base64 -d "):
                    parts=shlex.split(command)
                    Path(parts[4]).write_bytes(base64.b64decode(Path(parts[2]).read_bytes()))
                    Path(parts[2]).unlink()
                    return ""
                if command.startswith("md5sum "):
                    f=Path(shlex.split(command)[1])
                    return hashlib.md5(f.read_bytes()).hexdigest()+"  "+str(f)
                if command in ("sync", "sync; echo 3 > /proc/sys/vm/drop_caches"): return ""
                proc=subprocess.run(["sh","-c",command],capture_output=True,text=True,check=True)
                return proc.stdout
            with patch.object(install,"call",side_effect=fake_call):
                install.stage_scripts(MagicMock())
                self.assertEqual(install.installed_version(MagicMock()),install.WIFI_VERSION)
            for name,body in scripts.items():
                self.assertEqual((root/name).read_bytes(),body.encode())
                self.assertEqual((root/(name+".previous")).read_bytes(),b"old script")
            moves=[c for c in calls if c.startswith("/bin/busybox mv -f ")]
            self.assertTrue(moves[-1].endswith("/start-hook.sh </dev/null"))
            self.assertLess(max(i for i,c in enumerate(calls) if c.startswith("sh -n ")),
                            min(i for i,c in enumerate(calls) if c in moves))
            self.assertFalse(any(install.CONF in c for c in calls))

    def test_ap_retry_reuses_staged_files_without_any_rename(self):
        import hashlib
        import shlex
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            scripts=install.script_set()
            for name, body in scripts.items():
                (root/name).write_bytes(b"old script")
                (root/(name+".new")).write_text(body)
                (root/(name+".previous")).write_bytes(b"original backup")
            # Simulate one completed activation from an earlier interrupted retry.
            (root/"clientmode.script").write_text(scripts["clientmode.script"])
            calls=[]
            def fake_call(t, command):
                calls.append(command)
                command=command.replace(install.DIR, str(root)).replace(install.FLAG, str(root/"enabled"))
                if command.startswith("md5sum "):
                    f=Path(shlex.split(command)[1])
                    return hashlib.md5(f.read_bytes()).hexdigest()+"  "+str(f)
                if command in ("sync", "sync; echo 3 > /proc/sys/vm/drop_caches"): return ""
                if " mv " in command or command.startswith("mv "):
                    raise AssertionError("AP retry must not use mv")
                if command.startswith("base64 -d "):
                    raise AssertionError("Already verified staging should be reused")
                return subprocess.run(["sh","-c",command],capture_output=True,text=True,check=True).stdout
            with patch.object(install,"call",side_effect=fake_call):
                install.stage_scripts(None,require_previous=False)
                self.assertEqual(install.installed_version(None),install.WIFI_VERSION)
            for name, body in scripts.items():
                self.assertEqual((root/name).read_text(),body)
                self.assertEqual((root/(name+".previous")).read_bytes(),b"original backup")
            self.assertFalse((root/"clientmode.script.before-retry").exists())
            self.assertEqual((root/"connect.sh.before-retry").read_bytes(),b"old script")
            self.assertFalse(any(install.CONF in c for c in calls))

    def test_missing_enable_flag_reports_recovery_instead_of_generic_test_failure(self):
        with patch.object(install,"verify"), patch.object(install,"exists",side_effect=[True,True,False]):
            with self.assertRaisesRegex(RuntimeError,"WLAN-Aktivierung fehlt"):
                install.preflight(None)

    def test_no_default_lan_address_or_ssid_required_for_confirmation(self):
        for action in ["confirm", "retry-auto"]:
            with patch("sys.argv", ["install.py", action]):
                with self.assertRaises(SystemExit) as exc:
                    install.main()
                self.assertEqual(exc.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
