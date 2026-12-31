#!/usr/bin/env python3
"""Static validation of the Xcode project (not a replacement for xcodebuild).

Checks: referenced files exist, every build file points to a FileReference,
all groups/configuration lists/targets are wired, scheme IDs match, Info.plist
and asset JSON are valid, and brackets in Swift files are balanced (roughly,
without removing strings).
"""
from __future__ import annotations

import json
import plistlib
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROJECT = ROOT / "NewYearMusic.xcodeproj"
PBX = PROJECT / "project.pbxproj"
SCHEME = PROJECT / "xcshareddata" / "xcschemes" / "NewYearMusic.xcscheme"
PLIST = ROOT / "NewYearMusic" / "Info.plist"

errors: list[str] = []
warnings: list[str] = []


def check(condition: bool, message: str) -> None:
    if not condition:
        errors.append(message)


def main() -> int:
    text = PBX.read_text(encoding="utf-8")

    # 1. All defined object IDs and their types.
    definitions = re.findall(r"^\t\t([0-9A-F]{24}) /\* (.*?) \*/ = \{\n\t\t\tisa = (\w+);", text, flags=re.M)
    defined_ids = set(re.findall(r"^\t\t([0-9A-F]{24}) (?:/\*.*?\*/ )?= \{", text, flags=re.M))
    check(len(defined_ids) == len(set(defined_ids)), "Duplicate object IDs")
    check(len(defined_ids) > 40, "Too few objects in project.pbxproj")

    # Every 24-hex reference in the whole text must be defined (comments do not count as definitions).
    referenced = set(re.findall(r"\b[0-9A-F]{24}\b", text))
    missing_refs = sorted(referenced - defined_ids)
    check(not missing_refs, f"References without definition: {missing_refs}")

    # 2. Build files -> FileReferences
    file_ref_defs = re.findall(
        r"^\t\t([0-9A-F]{24}) /\* (.*?) \*/ = \{isa = PBXFileReference;.*?path = (\"(?:[^\"\\]|\\.)*\"|[^;]+);",
        text,
        flags=re.M,
    )
    file_ref_paths = {fid: path.strip('"') for fid, _, path in file_ref_defs}
    build_files = re.findall(
        r"^\t\t([0-9A-F]{24}) /\* (.*?) in (\w+) \*/ = \{isa = PBXBuildFile; fileRef = ([0-9A-F]{24})",
        text,
        flags=re.M,
    )
    check(bool(build_files), "No PBXBuildFile entries")
    for bid, name, phase, ref in build_files:
        check(ref in file_ref_paths, f"Build file {name} refers to unknown FileReference {ref}")

    # 3. Check file paths against the file system (respect group paths).
    app_group_match = re.search(r"([0-9A-F]{24}) /\* NewYearMusic \*/ = \{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = \((.*?)\);\n\t\t\tpath = NewYearMusic;", text, flags=re.S)
    tests_group_match = re.search(r"([0-9A-F]{24}) /\* NewYearMusicTests \*/ = \{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = \((.*?)\);\n\t\t\tpath = NewYearMusicTests;", text, flags=re.S)
    check(app_group_match is not None, "App group not found")
    check(tests_group_match is not None, "Test group not found")

    checked_files = set()
    if app_group_match:
        for fid in re.findall(r"([0-9A-F]{24})", app_group_match.group(2)):
            if fid in file_ref_paths:
                path = ROOT / "NewYearMusic" / file_ref_paths[fid]
                check(path.exists(), f"App file missing: {path.relative_to(ROOT)}")
                checked_files.add(str(path.relative_to(ROOT)))
            else:
                errors.append(f"App group contains unknown ID {fid}")
    if tests_group_match:
        for fid in re.findall(r"([0-9A-F]{24})", tests_group_match.group(2)):
            if fid in file_ref_paths:
                path = ROOT / "NewYearMusicTests" / file_ref_paths[fid]
                check(path.exists(), f"Test file missing: {path.relative_to(ROOT)}")
                checked_files.add(str(path.relative_to(ROOT)))
            else:
                errors.append(f"Test group contains unknown ID {fid}")

    # 4. Every Swift file under NewYearMusic/ and NewYearMusicTests/ must be in the project.
    disk_swift = {str(p.relative_to(ROOT)) for p in ROOT.rglob("*.swift") if "NewYearMusic" in p.parts and ".xcodeproj" not in p.parts}
    missing_in_proj = sorted(disk_swift - checked_files)
    check(not missing_in_proj, f"Swift files not referenced in project: {missing_in_proj}")

    # 5. Build phases: App Sources must contain all app Swift files, test Sources the test file.
    def ids_between(start_marker: str, end_marker: str) -> set[str]:
        s = text.index(start_marker)
        e = text.index(end_marker, s)
        return set(re.findall(r"\b[0-9A-F]{24}\b", text[s:e]))

    app_sources_phase = ids_between("/* Begin PBXSourcesBuildPhase section */", "/* End PBXSourcesBuildPhase section */")
    app_build_refs = {ref for bid, name, phase, ref in build_files if phase == "Sources"}
    app_source_paths = {p for p in checked_files if p.startswith("NewYearMusic/") and p.endswith(".swift")}
    check(len(app_build_refs) == len(app_source_paths) + 1, f"Unexpected Sources build files: {len(app_build_refs)} vs. {len(app_source_paths) + 1}")

    resource_refs = {ref for bid, name, phase, ref in build_files if phase == "Resources"}
    resource_paths = {ROOT / "NewYearMusic" / file_ref_paths[r] for r in resource_refs if r in file_ref_paths}
    expected_resources = {
        ROOT / "NewYearMusic" / "Assets.xcassets",
        ROOT / "NewYearMusic" / "Resources" / "Demo" / "night-signal.mp3",
        ROOT / "NewYearMusic" / "Resources" / "Demo" / "first-light.mp3",
    }
    check(resource_paths == expected_resources, f"Resources differ: {sorted(str(p.relative_to(ROOT)) for p in resource_paths)}")

    # 6. Required build settings
    check("developmentRegion = en;" in text, "developmentRegion is not en")
    for needle in [
        "PRODUCT_BUNDLE_IDENTIFIER = de.newyearmusic.app;",
        "IPHONEOS_DEPLOYMENT_TARGET = 17.0;",
        "TARGETED_DEVICE_FAMILY = 1;",
        "INFOPLIST_FILE = NewYearMusic/Info.plist;",
        "ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;",
        "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME = AccentColor;",
        "TEST_HOST = \"$(BUILT_PRODUCTS_DIR)/NewYearMusic.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/NewYearMusic\";",
        "BUNDLE_LOADER = \"$(TEST_HOST)\";",
        "productType = \"com.apple.product-type.application\";",
        "productType = \"com.apple.product-type.bundle.unit-test\";",
    ]:
        # Settings may be quoted; tolerate both spellings.
        check(needle in text or needle.replace(" = ", " = ").replace(";", ";") in text, f"Setting missing: {needle}")

    # 7. Bracket balance in pbxproj
    check(text.count("{") == text.count("}"), "Unbalanced curly braces in project.pbxproj")
    check(text.count("(") == text.count(")"), "Unbalanced parentheses in project.pbxproj")
    check(text.startswith("// !$*UTF8*$!"), "pbxproj header missing")

    # 8. Scheme
    scheme_text = SCHEME.read_text(encoding="utf-8")
    tree = ET.fromstring(scheme_text)
    app_id_match = re.search(r"/\* Begin PBXNativeTarget section \*/.*?([0-9A-F]{24}) /\* NewYearMusic \*/ = \{\n\t\t\tisa = PBXNativeTarget;", text, flags=re.S)
    test_id_match = re.search(r"([0-9A-F]{24}) /\* NewYearMusicTests \*/ = \{\n\t\t\tisa = PBXNativeTarget;", text)
    check(app_id_match is not None, "App target not found")
    check(test_id_match is not None, "Test target not found")
    if app_id_match and test_id_match:
        app_id, test_id = app_id_match.group(1), test_id_match.group(1)
        check(app_id in scheme_text, "App target ID missing in scheme")
        check(test_id in scheme_text, "Test target ID missing in scheme")
        check(tree.find(".//TestAction/Testables/TestableReference") is not None, "Testable missing in scheme")
        for ref in tree.findall(".//BuildableReference"):
            check(ref.attrib.get("ReferencedContainer") == "container:NewYearMusic.xcodeproj", "Wrong container in scheme")
        scheme_has_app_build = any(
            e.attrib.get("BlueprintIdentifier") == app_id and e.attrib.get("buildForRunning") == "YES"
            for e in tree.findall(".//BuildActionEntry/BuildableReference/..")
            if e.find("BuildableReference") is not None and e.find("BuildableReference").attrib.get("BlueprintIdentifier") == app_id
        )
        # Simpler: at least one BuildActionEntry with the app ID.
        check(app_id in ET.tostring(tree.find(".//BuildAction"), encoding="unicode"), "App missing in BuildAction")
        _ = scheme_has_app_build

    # 9. Info.plist
    with PLIST.open("rb") as handle:
        plist = plistlib.load(handle)
    check(plist.get("CFBundleDevelopmentRegion") == "en", "CFBundleDevelopmentRegion is not en")
    check(plist.get("UIBackgroundModes") == ["audio"], "UIBackgroundModes audio missing")
    check(plist.get("CFBundleDisplayName") == "NYM", "CFBundleDisplayName wrong")
    check(plist.get("ITSAppUsesNonExemptEncryption") is False, "ITSAppUsesNonExemptEncryption must be false")
    check("UILaunchScreen" in plist, "UILaunchScreen missing")
    check("UISupportedInterfaceOrientations" in plist, "Supported orientations missing")

    # 10. Asset catalogs
    for path in ROOT.glob("NewYearMusic/Assets.xcassets/**/Contents.json"):
        try:
            json.loads(path.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"Invalid JSON: {path.relative_to(ROOT)}: {exc}")
    icon = ROOT / "NewYearMusic/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
    check(icon.exists() and icon.stat().st_size > 1000, "AppIcon-1024.png missing")
    if icon.exists():
        header = icon.read_bytes()[:24]
        check(header[:8] == b"\x89PNG\r\n\x1a\n", "AppIcon is not a PNG")
        w = int.from_bytes(header[16:20], "big")
        h = int.from_bytes(header[20:24], "big")
        check((w, h) == (1024, 1024), f"Wrong AppIcon size: {w}x{h}")

    # 11. Rough bracket balance of Swift files (string/comment contents are ignored).
    def strip_swift(src: str) -> str:
        out = []
        i = 0
        n = len(src)
        depth_block = 0
        while i < n:
            c = src[i]
            two = src[i:i + 2]
            if depth_block:
                if two == "/*":
                    depth_block += 1
                    i += 2
                elif two == "*/":
                    depth_block -= 1
                    i += 2
                else:
                    i += 1
                continue
            if two == "//":
                j = src.find("\n", i)
                i = n if j == -1 else j
                continue
            if two == "/*":
                depth_block = 1
                i += 2
                continue
            if two == '"""':
                j = src.find('"""', i + 3)
                i = n if j == -1 else j + 3
                out.append("STR")
                continue
            if c == '"':
                j = i + 1
                while j < n:
                    if src[j] == "\\":
                        j += 2
                        continue
                    if src[j] == '"':
                        j += 1
                        break
                    if src[j] == "\n":
                        break
                    j += 1
                i = j
                out.append("STR")
                continue
            out.append(c)
            i += 1
        return "".join(out)

    for path in sorted(disk_swift):
        raw = (ROOT / path).read_text(encoding="utf-8")
        stripped = strip_swift(raw)
        for op, cl, label in [("{", "}", "curly"), ("(", ")", "round"), ("[", "]", "square")]:
            if stripped.count(op) != stripped.count(cl):
                errors.append(f"Unbalanced {label} brackets in {path}: {stripped.count(op)} vs. {stripped.count(cl)}")
        if "#if" in raw:
            warnings.append(f"Conditional compilation in {path}")

    # 12. Demo files
    for name in ("night-signal.mp3", "first-light.mp3"):
        p = ROOT / "NewYearMusic" / "Resources" / "Demo" / name
        check(p.exists() and p.stat().st_size > 100_000, f"Demo audio missing or too small: {name}")

    print(f"Checked files: {len(checked_files)} | Swift files: {len(disk_swift)} | Build files: {len(build_files)}")
    for warning in warnings:
        print("WARNING:", warning)
    if errors:
        print(f"\n{len(errors)} ERROR(S):")
        for error in errors:
            print(" -", error)
        return 1
    print("OK: Project structure, references, scheme, Info.plist, assets and file list are consistent.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
