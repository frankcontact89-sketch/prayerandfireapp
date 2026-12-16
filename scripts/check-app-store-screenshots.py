#!/usr/bin/env python3
"""Check the agreed native screenshot packet locally. Never uploads files."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import zlib

LANGUAGES = ("en-US", "es-MX", "pt-BR")
DEVICES = {"iphone-large": (1320, 2868), "ipad-13": (2064, 2752)}
SCREENS = ("01-home", "02-community", "03-prayer-room", "04-bible", "05-library", "06-abba-academy")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def check_png(data, expected):
    if not data.startswith(PNG_SIGNATURE):
        raise ValueError("not a PNG")
    offset, chunks = len(PNG_SIGNATURE), set()
    while offset < len(data):
        if offset + 12 > len(data):
            raise ValueError("truncated PNG chunk")
        size, kind = struct.unpack_from(">I4s", data, offset)
        start = offset + 8
        end = start + size
        if end + 4 > len(data):
            raise ValueError("truncated PNG bytes")
        if zlib.crc32(memoryview(data)[offset + 4:end]) != struct.unpack_from(">I", data, end)[0]:
            raise ValueError("PNG checksum mismatch")
        if not chunks and (kind != b"IHDR" or size != 13):
            raise ValueError("missing PNG header")
        if kind == b"IHDR":
            width, height = struct.unpack_from(">II", data, start)
            if (width, height) != expected:
                raise ValueError(f"expected {expected[0]} × {expected[1]}, got {width} × {height}")
        chunks.add(kind)
        offset = end + 4
        if kind == b"IEND":
            if size != 0 or offset != len(data) or b"IDAT" not in chunks:
                raise ValueError("incomplete PNG or trailing bytes")
            return
    raise ValueError("missing PNG end marker")


def verify(directory):
    expected = {
        Path(language, device, screen + ".png"): size
        for language in LANGUAGES for device, size in DEVICES.items() for screen in SCREENS
    }
    found = {file.relative_to(directory) for file in directory.rglob("*.png")}
    missing, extra = expected.keys() - found, found - expected.keys()
    if missing or extra:
        summary = []
        if missing:
            summary.append("Missing: " + ", ".join(str(x) for x in sorted(missing)))
        if extra:
            summary.append("Unexpected: " + ", ".join(str(x) for x in sorted(extra)))
        raise ValueError("\n".join(summary))

    hashes, checked = {}, []
    for relative, size in expected.items():
        path = directory / relative
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"{relative}: expected a local PNG file")
        data = path.read_bytes()
        try:
            check_png(data, size)
        except ValueError as error:
            raise ValueError(f"{relative}: {error}") from error
        digest = hashlib.sha256(data).hexdigest()
        if digest in hashes:
            raise ValueError(f"Duplicate image: {relative} and {hashes[digest]}")
        hashes[digest] = relative
        checked.append({"file": relative.as_posix(), "pixels": list(size), "sha256": digest})
    return checked


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        result = verify(args.directory)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps({
        "images": result,
        "note": "Dimensions and packet only. Native build, privacy, locale, visual quality and approval require human verification.",
    }, indent=2))
