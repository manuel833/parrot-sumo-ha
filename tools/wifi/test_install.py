"""Offline regression tests for the generic Wi-Fi installer."""
import re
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

    def test_no_default_lan_address_or_ssid_required_for_confirmation(self):
        for action in ["confirm", "retry-auto"]:
            with patch("sys.argv", ["install.py", action]):
                with self.assertRaises(SystemExit) as exc:
                    install.main()
                self.assertEqual(exc.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
