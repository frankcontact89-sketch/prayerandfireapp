"""Synthetic packet validation only; these PNG bytes must never be published."""
import importlib.util
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest
import zlib

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("check_screens", ROOT / "scripts/check-app-store-screenshots.py")
checker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(checker)


def chunk(name, value):
    return struct.pack(">I", len(value)) + name + value + struct.pack(">I", zlib.crc32(name + value))


def png(w, h, tag):
    header = struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)
    data = zlib.compress((b"\0" + bytes([tag]) * w) * h, 1)
    return checker.PNG_SIGNATURE + chunk(b"IHDR", header) + chunk(b"IDAT", data) + chunk(b"IEND", b"")


class Packet(unittest.TestCase):
    def test_dimensions_and_damage(self):
        original = png(32, 48, 0)
        checker.check_png(original, (32, 48))
        with self.assertRaisesRegex(ValueError, "expected"):
            checker.check_png(original, (48, 32))
        with self.assertRaisesRegex(ValueError, "checksum"):
            checker.check_png(original[:-1] + b"\0", (32, 48))

    def test_complete_packet_and_duplicate(self):
        with TemporaryDirectory() as temp:
            directory = Path(temp)
            paths = []
            for language in checker.LANGUAGES:
                for device, (w, h) in checker.DEVICES.items():
                    for name in checker.SCREENS:
                        file = directory / language / device / (name + ".png")
                        file.parent.mkdir(parents=True, exist_ok=True)
                        file.write_bytes(png(w, h, len(paths)))
                        paths.append(file)
            self.assertEqual(len(checker.verify(directory)), 36)
            paths[2].write_bytes(paths[1].read_bytes())
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                checker.verify(directory)
            paths[-1].unlink()
            with self.assertRaisesRegex(ValueError, "Missing:.*06-abba-academy"):
                checker.verify(directory)


if __name__ == "__main__":
    unittest.main()
