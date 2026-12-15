"""Offline scope checks on both bundled web assets and the exported IPA files."""
from pathlib import Path
import argparse
import json
import plistlib
import re

ORIGIN = b"https://xikmhnulxksadgvzajdk.supabase.co"
MARKER = b"PF_PRAYERS_INTERNAL_AUDIO_V1"
FORBIDDEN = re.compile(rb"yecywtxbuhfukergbwfc|yufzlqcuvmirniruwyio|[.]app[.]github[.]dev|[\w-]+[.][\w-]+[.]ts[.]net|abba-mobile-bridge-staging|pf-compile-only[.]invalid", re.I)
BUNDLE = "com.frankcontact89.prayerandfiremobile"

def require(condition, message):
    if not condition:
        raise SystemExit(message)

def web_scope(public):
    require((public / "index.html").is_file(), "Missing bundled entry point")
    require(not (public / "sw.js").exists(), "Unexpected web service worker")
    assets = list((public / "assets").rglob("*.js"))
    require(bool(assets), "Missing bundled JavaScript")
    found = set()
    for asset in assets:
        content = asset.read_bytes()
        require(not FORBIDDEN.search(content), "Unauthorized backend or regular navigation in signed web assets")
        if ORIGIN in content and MARKER in content:
            found.add(asset)
    require(len(found) == 1, "Expected exactly one Prayers entry bundle at the original Supabase HTTPS origin")

def signed_scope(app, entitlement_path, export_path, build, version):
    info = plistlib.loads((app / "Info.plist").read_bytes())
    entitlements = plistlib.loads(entitlement_path.read_bytes())
    config = json.loads((app / "capacitor.config.json").read_bytes())
    options = plistlib.loads(export_path.read_bytes())
    require(isinstance(entitlements, dict) and entitlements, "Missing signed entitlements")
    require("aps-environment" not in entitlements and not entitlements.get("get-task-allow"),
            "Unexpected APNs or debug entitlement")
    require("remote-notification" not in info.get("UIBackgroundModes", []), "Remote notifications are enabled")
    server = config.get("server", {})
    require(server.get("hostname") == "pf-audio-testflight.invalid" and not server.get("url"),
            "Unexpected remote WebView")
    require(info.get("CFBundleIdentifier") == BUNDLE and config.get("appId") == BUNDLE,
            "Unexpected app identifier")
    require(info.get("CFBundleVersion") == build and info.get("CFBundleShortVersionString") == version,
            "Unexpected build number or marketing version")
    require(options.get("testFlightInternalTestingOnly") is True and options.get("destination") == "export",
            "Export must be TestFlight Internal Only")
    web_scope(app / "public")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--web-only", type=Path)
    p.add_argument("--signed-app", type=Path)
    p.add_argument("--entitlements", type=Path)
    p.add_argument("--export-options", type=Path)
    p.add_argument("--build")
    p.add_argument("--version")
    args = p.parse_args()
    if args.web_only and not args.signed_app:
        web_scope(args.web_only)
    elif all((args.signed_app, args.entitlements, args.export_options, args.build, args.version)) and not args.web_only:
        signed_scope(args.signed_app, args.entitlements, args.export_options, args.build, args.version)
    else:
        p.error("Choose the web gate or supply all signed app parameters")
    print("Prayers offline scope verified.")
