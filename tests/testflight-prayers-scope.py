import importlib.util
import json
import pathlib
import plistlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("scope", pathlib.Path(__file__).resolve().parents[1] / "scripts/testflight-prayers-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)

class PackageTest(unittest.TestCase):
    def test_signed_package_fixture_and_each_refusal(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = pathlib.Path(tmp)
            app = folder / "App.app"
            public = app / "public"
            assets = public / "assets"
            assets.mkdir(parents=True)
            (public / "index.html").touch()
            content = scope.ORIGIN + b" " + scope.MARKER
            asset = assets / "entry.js"
            plist = app / "Info.plist"
            ent = folder / "entitlements.plist"
            opts = folder / "options.plist"
            config = app / "capacitor.config.json"
            info = dict(CFBundleIdentifier=scope.BUNDLE, CFBundleVersion="129801", CFBundleShortVersionString="1.2", UIBackgroundModes=["audio"])
            signing = {"application-identifier": "fixture.team", "get-task-allow": False}
            options = dict(testFlightInternalTestingOnly=True, destination="export")
            local = dict(appId=scope.BUNDLE, server={"hostname": "pf-audio-testflight.invalid"})
            def set_fixture():
                asset.write_bytes(content)
                for path, value in [(plist, info), (ent, signing), (opts, options)]:
                    path.write_bytes(plistlib.dumps(value))
                config.write_text(json.dumps(local))
            def verify():
                scope.signed_scope(app, ent, opts, "129801", "1.2")
            set_fixture()
            verify()
            checks = [
                lambda: asset.write_bytes(scope.ORIGIN),
                lambda: asset.write_bytes(content + b" https://intended-qa.example.ts.net"),
                lambda: asset.write_bytes(content + b" https://elsewhere.app.github.dev"),
                lambda: asset.write_bytes(content + b" abba-mobile-bridge-staging"),
                lambda: ent.write_bytes(plistlib.dumps({**signing, "aps-environment": "production"})),
                lambda: ent.write_bytes(plistlib.dumps({**signing, "get-task-allow": True})),
                lambda: config.write_text(json.dumps({**local, "server": {**local["server"], "url": "https://elsewhere.invalid"}})),
                lambda: plist.write_bytes(plistlib.dumps({**info, "UIBackgroundModes": ["audio", "remote-notification"]})),
                lambda: plist.write_bytes(plistlib.dumps({**info, "CFBundleVersion": "129802"})),
                lambda: opts.write_bytes(plistlib.dumps({**options, "testFlightInternalTestingOnly": False})),
            ]
            for change in checks:
                with self.subTest(check=change):
                    set_fixture()
                    change()
                    with self.assertRaises(SystemExit):
                        verify()

if __name__ == "__main__":
    unittest.main()
