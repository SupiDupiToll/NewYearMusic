#!/usr/bin/env python3
"""Deterministically generates the Xcode project `NewYearMusic.xcodeproj`.

Ruby/xcodeproj is not available in this environment; therefore project.pbxproj
is written directly. All object IDs are 24-character hex values derived from
the path. The script is idempotent.
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # .../ios
PROJECT_NAME = "NewYearMusic"
APP = "NewYearMusic"
TESTS = "NewYearMusicTests"
BUNDLE_ID = "de.newyearmusic.app"
DEPLOYMENT_TARGET = "17.0"
SWIFT_VERSION = "5.0"

# All sources and resources relative to ios/.
APP_SOURCES = [
    "NewYearMusic/NewYearMusicApp.swift",
    "NewYearMusic/Models/Track.swift",
    "NewYearMusic/Models/Cue.swift",
    "NewYearMusic/Models/CuePlan.swift",
    "NewYearMusic/Timing/CuePlanner.swift",
    "NewYearMusic/Persistence/CueStore.swift",
    "NewYearMusic/Audio/AudioLibrary.swift",
    "NewYearMusic/Audio/AudioPreviewPlayer.swift",
    "NewYearMusic/Audio/PlaybackEngine.swift",
    "NewYearMusic/Design/Theme.swift",
    "NewYearMusic/Views/RootView.swift",
    "NewYearMusic/Views/StageView.swift",
    "NewYearMusic/Views/ShowcaseView.swift",
    "NewYearMusic/Views/CueEditorView.swift",
    "NewYearMusic/Views/TrackPickerView.swift",
    "NewYearMusic/Views/WaveformPicker.swift",
    "NewYearMusic/Views/TimelineView.swift",
    "NewYearMusic/Views/LibraryView.swift",
    "NewYearMusic/Views/OnboardingView.swift",
]
APP_RESOURCES = [
    "NewYearMusic/Assets.xcassets",
    "NewYearMusic/Resources/Demo/night-signal.mp3",
    "NewYearMusic/Resources/Demo/first-light.mp3",
]
APP_SUPPORT_FILES = [
    "NewYearMusic/Info.plist",
]
TEST_SOURCES = [
    "NewYearMusicTests/CuePlannerTests.swift",
]


def oid(key: str) -> str:
    return hashlib.md5(key.encode("utf-8")).hexdigest()[:24].upper()


def q(value: str) -> str:
    """Quotes a pbxproj string when needed."""
    if re.fullmatch(r"[A-Za-z0-9_./]+", value):
        return value
    escaped = value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
    return f'"{escaped}"'


def settings_block(settings: dict[str, list[str] | str], indent: str) -> str:
    lines = []
    for key in sorted(settings):
        value = settings[key]
        if isinstance(value, list):
            inner = ", ".join(q(v) for v in value)
            lines.append(f"{indent}{key} = ({inner});")
        else:
            lines.append(f"{indent}{key} = {q(value)};")
    return "\n".join(lines)


def file_type(path: str) -> str:
    if path.endswith(".swift"):
        return "sourcecode.swift"
    if path.endswith(".plist"):
        return "text.plist.xml"
    if path.endswith(".xcassets"):
        return "folder.assetcatalog"
    if path.endswith(".mp3"):
        return "audio.mp3"
    return "text"


def build() -> None:
    missing = [p for p in APP_SOURCES + APP_RESOURCES + APP_SUPPORT_FILES + TEST_SOURCES if not (ROOT / p).exists()]
    if missing:
        raise SystemExit("Missing files:\n  " + "\n  ".join(missing))

    ids = {
        "project": oid("PBXProject"),
        "main_group": oid("group:main"),
        "products_group": oid("group:Products"),
        "app_group": oid("group:NewYearMusic"),
        "tests_group": oid("group:NewYearMusicTests"),
        "app_product": oid("product:app"),
        "test_product": oid("product:tests"),
        "app_target": oid("target:app"),
        "test_target": oid("target:tests"),
        "app_sources_phase": oid("phase:app:sources"),
        "app_frameworks_phase": oid("phase:app:frameworks"),
        "app_resources_phase": oid("phase:app:resources"),
        "test_sources_phase": oid("phase:test:sources"),
        "test_frameworks_phase": oid("phase:test:frameworks"),
        "test_resources_phase": oid("phase:test:resources"),
        "project_config_list": oid("configlist:project"),
        "app_config_list": oid("configlist:app"),
        "test_config_list": oid("configlist:test"),
        "project_debug": oid("config:project:Debug"),
        "project_release": oid("config:project:Release"),
        "app_debug": oid("config:app:Debug"),
        "app_release": oid("config:app:Release"),
        "test_debug": oid("config:test:Debug"),
        "test_release": oid("config:test:Release"),
        "proxy": oid("proxy:test->app"),
        "dependency": oid("dependency:test->app"),
    }

    file_refs: list[str] = []
    build_files: list[str] = []

    # File references
    app_source_refs = []
    for path in APP_SOURCES:
        fid = oid("fileref:" + path)
        app_source_refs.append((fid, path))
        file_refs.append(
            f"\t\t{fid} /* {Path(path).name} */ = {{isa = PBXFileReference; lastKnownFileType = {file_type(path)}; path = {q(path.removeprefix('NewYearMusic/'))}; sourceTree = \"<group>\"; }};"
        )
    app_resource_refs = []
    for path in APP_RESOURCES:
        fid = oid("fileref:" + path)
        name = Path(path).name
        app_resource_refs.append((fid, name))
        file_refs.append(
            f"\t\t{fid} /* {name} */ = {{isa = PBXFileReference; lastKnownFileType = {file_type(path)}; path = {q(path.removeprefix('NewYearMusic/'))}; sourceTree = \"<group>\"; }};"
        )
    app_support_refs = []
    for path in APP_SUPPORT_FILES:
        fid = oid("fileref:" + path)
        name = Path(path).name
        app_support_refs.append((fid, name))
        file_refs.append(
            f"\t\t{fid} /* {name} */ = {{isa = PBXFileReference; lastKnownFileType = {file_type(path)}; path = {q(path.removeprefix('NewYearMusic/'))}; sourceTree = \"<group>\"; }};"
        )
    test_source_refs = []
    for path in TEST_SOURCES:
        fid = oid("fileref:" + path)
        name = Path(path).name
        test_source_refs.append((fid, name))
        file_refs.append(
            f"\t\t{fid} /* {name} */ = {{isa = PBXFileReference; lastKnownFileType = {file_type(path)}; path = {q(path.removeprefix('NewYearMusicTests/'))}; sourceTree = \"<group>\"; }};"
        )

    product_refs = [
        f'\t\t{ids["app_product"]} /* {APP}.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = {APP}.app; sourceTree = BUILT_PRODUCTS_DIR; }};',
        f'\t\t{ids["test_product"]} /* {TESTS}.xctest */ = {{isa = PBXFileReference; explicitFileType = wrapper.cfbundle; includeInIndex = 0; path = {TESTS}.xctest; sourceTree = BUILT_PRODUCTS_DIR; }};',
    ]

    def make_build_file(fid: str, name: str, phase: str) -> str:
        bid = oid(f"buildfile:{phase}:{fid}")
        return f"\t\t{bid} /* {name} in {phase} */ = {{isa = PBXBuildFile; fileRef = {fid} /* {name} */; }};"

    app_source_build = []
    for fid, path in app_source_refs:
        bid = oid(f"buildfile:Sources:{fid}")
        build_files.append(make_build_file(fid, Path(path).name, "Sources"))
        app_source_build.append(f"\t\t\t\t{bid} /* {Path(path).name} in Sources */,")

    app_resource_build = []
    for fid, name in app_resource_refs:
        bid = oid(f"buildfile:Resources:{fid}")
        build_files.append(make_build_file(fid, name, "Resources"))
        app_resource_build.append(f"\t\t\t\t{bid} /* {name} in Resources */,")

    test_source_build = []
    for fid, name in test_source_refs:
        bid = oid(f"buildfile:Sources:{fid}")
        build_files.append(make_build_file(fid, name, "Sources"))
        test_source_build.append(f"\t\t\t\t{bid} /* {name} in Sources */,")

    # Groups
    app_group_children = []
    for fid, path in app_source_refs:
        app_group_children.append(f"\t\t\t\t{fid} /* {Path(path).name} */,")
    for fid, name in app_resource_refs:
        app_group_children.append(f"\t\t\t\t{fid} /* {name} */,")
    for fid, name in app_support_refs:
        app_group_children.append(f"\t\t\t\t{fid} /* {name} */,")
    app_group_children.sort(key=lambda line: line.lower())

    groups = [
        f"""\t\t{ids['main_group']} = {{
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t{ids['app_group']} /* {APP} */,
\t\t\t\t{ids['tests_group']} /* {TESTS} */,
\t\t\t\t{ids['products_group']} /* Products */,
\t\t\t);
\t\t\tsourceTree = "<group>";
\t\t}};""",
        f"""\t\t{ids['products_group']} /* Products */ = {{
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t{ids['app_product']} /* {APP}.app */,
\t\t\t\t{ids['test_product']} /* {TESTS}.xctest */,
\t\t\t);
\t\t\tname = Products;
\t\t\tsourceTree = "<group>";
\t\t}};""",
        f"""\t\t{ids['app_group']} /* {APP} */ = {{
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
{chr(10).join(app_group_children)}
\t\t\t);
\t\t\tpath = {APP};
\t\t\tsourceTree = "<group>";
\t\t}};""",
        f"""\t\t{ids['tests_group']} /* {TESTS} */ = {{
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
{chr(10).join(f'\t\t\t\t{fid} /* {name} */,' for fid, name in test_source_refs)}
\t\t\t);
\t\t\tpath = {TESTS};
\t\t\tsourceTree = "<group>";
\t\t}};""",
    ]

    # Build phases
    phases = [
        f"""\t\t{ids['app_sources_phase']} /* Sources */ = {{
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
{chr(10).join(app_source_build)}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};""",
        f"""\t\t{ids['app_frameworks_phase']} /* Frameworks */ = {{
\t\t\tisa = PBXFrameworksBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};""",
        f"""\t\t{ids['app_resources_phase']} /* Resources */ = {{
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
{chr(10).join(app_resource_build)}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};""",
        f"""\t\t{ids['test_sources_phase']} /* Sources */ = {{
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
{chr(10).join(test_source_build)}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};""",
        f"""\t\t{ids['test_frameworks_phase']} /* Frameworks */ = {{
\t\t\tisa = PBXFrameworksBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};""",
        f"""\t\t{ids['test_resources_phase']} /* Resources */ = {{
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};""",
    ]

    targets = [
        f"""\t\t{ids['app_target']} /* {APP} */ = {{
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = {ids['app_config_list']} /* Build configuration list for PBXNativeTarget "{APP}" */;
\t\t\tbuildPhases = (
\t\t\t\t{ids['app_sources_phase']} /* Sources */,
\t\t\t\t{ids['app_frameworks_phase']} /* Frameworks */,
\t\t\t\t{ids['app_resources_phase']} /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t);
\t\t\tname = {APP};
\t\t\tproductName = {APP};
\t\t\tproductReference = {ids['app_product']} /* {APP}.app */;
\t\t\tproductType = "com.apple.product-type.application";
\t\t}};""",
        f"""\t\t{ids['test_target']} /* {TESTS} */ = {{
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = {ids['test_config_list']} /* Build configuration list for PBXNativeTarget "{TESTS}" */;
\t\t\tbuildPhases = (
\t\t\t\t{ids['test_sources_phase']} /* Sources */,
\t\t\t\t{ids['test_frameworks_phase']} /* Frameworks */,
\t\t\t\t{ids['test_resources_phase']} /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t\t{ids['dependency']} /* PBXTargetDependency */,
\t\t\t);
\t\t\tname = {TESTS};
\t\t\tproductName = {TESTS};
\t\t\tproductReference = {ids['test_product']} /* {TESTS}.xctest */;
\t\t\tproductType = "com.apple.product-type.bundle.unit-test";
\t\t}};""",
    ]

    proxy_and_dependency = [
        f"""\t\t{ids['proxy']} /* PBXContainerItemProxy */ = {{
\t\t\tisa = PBXContainerItemProxy;
\t\t\tcontainerPortal = {ids['project']} /* Project object */;
\t\t\tproxyType = 1;
\t\t\tremoteGlobalIDString = {ids['app_target']};
\t\t\tremoteInfo = {APP};
\t\t}};""",
        f"""\t\t{ids['dependency']} /* PBXTargetDependency */ = {{
\t\t\tisa = PBXTargetDependency;
\t\t\ttarget = {ids['app_target']} /* {APP} */;
\t\t\ttargetProxy = {ids['proxy']} /* PBXContainerItemProxy */;
\t\t}};""",
    ]

    project = f"""\t\t{ids['project']} /* Project object */ = {{
\t\t\tisa = PBXProject;
\t\t\tattributes = {{
\t\t\t\tBuildIndependentTargetsInParallel = 1;
\t\t\t\tLastSwiftUpdateCheck = 1500;
\t\t\t\tLastUpgradeCheck = 1500;
\t\t\t\tTargetAttributes = {{
\t\t\t\t\t{ids['app_target']} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t}};
\t\t\t\t\t{ids['test_target']} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t\tTestTargetID = {ids['app_target']};
\t\t\t\t\t}};
\t\t\t\t}};
\t\t\t}};
\t\t\tbuildConfigurationList = {ids['project_config_list']} /* Build configuration list for PBXProject "{PROJECT_NAME}" */;
\t\t\tcompatibilityVersion = "Xcode 14.0";
\t\t\tdevelopmentRegion = en;
\t\t\thasScannedForEncodings = 0;
\t\t\tknownRegions = (
\t\t\t\ten,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = {ids['main_group']};
\t\t\tproductRefGroup = {ids['products_group']} /* Products */;
\t\t\tprojectDirPath = "";
\t\t\tprojectRoot = "";
\t\t\ttargets = (
\t\t\t\t{ids['app_target']} /* {APP} */,
\t\t\t\t{ids['test_target']} /* {TESTS} */,
\t\t\t);
\t\t}};"""

    # Build settings
    project_common = {
        "ALWAYS_SEARCH_USER_PATHS": "NO",
        "CLANG_ANALYZER_NONNULL": "YES",
        "CLANG_CXX_LANGUAGE_STANDARD": "gnu++20",
        "CLANG_ENABLE_MODULES": "YES",
        "CLANG_ENABLE_OBJC_ARC": "YES",
        "CLANG_ENABLE_OBJC_WEAK": "YES",
        "CLANG_WARN_BOOL_CONVERSION": "YES",
        "CLANG_WARN_CONSTANT_CONVERSION": "YES",
        "CLANG_WARN_DOCUMENTATION_COMMENTS": "YES",
        "CLANG_WARN_EMPTY_BODY": "YES",
        "CLANG_WARN_ENUM_CONVERSION": "YES",
        "CLANG_WARN_INFINITE_RECURSION": "YES",
        "CLANG_WARN_INT_CONVERSION": "YES",
        "CLANG_WARN_UNREACHABLE_CODE": "YES",
        "COPY_PHASE_STRIP": "NO",
        "ENABLE_STRICT_OBJC_MSGSEND": "YES",
        "GCC_C_LANGUAGE_STANDARD": "gnu17",
        "GCC_NO_COMMON_BLOCKS": "YES",
        "GCC_WARN_64_TO_32_BIT_CONVERSION": "YES",
        "GCC_WARN_ABOUT_RETURN_TYPE": "YES_ERROR",
        "GCC_WARN_UNDECLARED_SELECTOR": "YES",
        "GCC_WARN_UNINITIALIZED_AUTOS": "YES_AGGRESSIVE",
        "GCC_WARN_UNUSED_FUNCTION": "YES",
        "GCC_WARN_UNUSED_VARIABLE": "YES",
        "IPHONEOS_DEPLOYMENT_TARGET": DEPLOYMENT_TARGET,
        "LOCALIZATION_PREFERS_STRING_CATALOGS": "YES",
        "MTL_FAST_MATH": "YES",
        "SDKROOT": "iphoneos",
        "SWIFT_VERSION": SWIFT_VERSION,
        "TARGETED_DEVICE_FAMILY": "1",
    }
    project_debug_settings = dict(project_common)
    project_debug_settings.update({
        "DEBUG_INFORMATION_FORMAT": "dwarf",
        "ENABLE_TESTABILITY": "YES",
        "GCC_DYNAMIC_NO_PIC": "NO",
        "GCC_OPTIMIZATION_LEVEL": "0",
        "GCC_PREPROCESSOR_DEFINITIONS": ["DEBUG=1", "$(inherited)"],
        "MTL_ENABLE_DEBUG_INFO": "INCLUDE_SOURCE",
        "ONLY_ACTIVE_ARCH": "YES",
        "SWIFT_ACTIVE_COMPILATION_CONDITIONS": "DEBUG $(inherited)",
        "SWIFT_OPTIMIZATION_LEVEL": "-Onone",
    })
    project_release_settings = dict(project_common)
    project_release_settings.update({
        "DEBUG_INFORMATION_FORMAT": "dwarf-with-dsym",
        "ENABLE_NS_ASSERTIONS": "NO",
        "GCC_OPTIMIZATION_LEVEL": "s",
        "MTL_ENABLE_DEBUG_INFO": "NO",
        "SWIFT_COMPILATION_MODE": "wholemodule",
        "SWIFT_OPTIMIZATION_LEVEL": "-O",
        "VALIDATE_PRODUCT": "YES",
    })

    app_common = {
        "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
        "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME": "AccentColor",
        "CODE_SIGN_STYLE": "Automatic",
        "CURRENT_PROJECT_VERSION": "7",
        "ENABLE_PREVIEWS": "YES",
        "GENERATE_INFOPLIST_FILE": "NO",
        "INFOPLIST_FILE": "NewYearMusic/Info.plist",
        "LD_RUNPATH_SEARCH_PATHS": ["$(inherited)", "@executable_path/Frameworks"],
        "MARKETING_VERSION": "1.6",
        "PRODUCT_BUNDLE_IDENTIFIER": BUNDLE_ID,
        "PRODUCT_NAME": "$(TARGET_NAME)",
        "SUPPORTED_PLATFORMS": "iphoneos iphonesimulator",
        "SUPPORTS_MACCATALYST": "NO",
        "SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD": "NO",
        "SWIFT_EMIT_LOC_STRINGS": "YES",
        "SWIFT_VERSION": SWIFT_VERSION,
        "TARGETED_DEVICE_FAMILY": "1",
    }
    app_debug_settings = dict(app_common)
    app_release_settings = dict(app_common)

    test_common = {
        "BUNDLE_LOADER": "$(TEST_HOST)",
        "CODE_SIGN_STYLE": "Automatic",
        "CURRENT_PROJECT_VERSION": "7",
        "GENERATE_INFOPLIST_FILE": "YES",
        "IPHONEOS_DEPLOYMENT_TARGET": DEPLOYMENT_TARGET,
        "MARKETING_VERSION": "1.6",
        "PRODUCT_BUNDLE_IDENTIFIER": f"{BUNDLE_ID}.tests",
        "PRODUCT_NAME": "$(TARGET_NAME)",
        "SUPPORTED_PLATFORMS": "iphoneos iphonesimulator",
        "SWIFT_EMIT_LOC_STRINGS": "NO",
        "SWIFT_VERSION": SWIFT_VERSION,
        "TARGETED_DEVICE_FAMILY": "1",
        "TEST_HOST": "$(BUILT_PRODUCTS_DIR)/NewYearMusic.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/NewYearMusic",
    }
    test_debug_settings = dict(test_common)
    test_release_settings = dict(test_common)

    configs = [
        f"""\t\t{ids['project_debug']} /* Debug */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
{settings_block(project_debug_settings, chr(9) * 4)}
\t\t\t}};
\t\t\tname = Debug;
\t\t}};""",
        f"""\t\t{ids['project_release']} /* Release */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
{settings_block(project_release_settings, chr(9) * 4)}
\t\t\t}};
\t\t\tname = Release;
\t\t}};""",
        f"""\t\t{ids['app_debug']} /* Debug */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
{settings_block(app_debug_settings, chr(9) * 4)}
\t\t\t}};
\t\t\tname = Debug;
\t\t}};""",
        f"""\t\t{ids['app_release']} /* Release */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
{settings_block(app_release_settings, chr(9) * 4)}
\t\t\t}};
\t\t\tname = Release;
\t\t}};""",
        f"""\t\t{ids['test_debug']} /* Debug */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
{settings_block(test_debug_settings, chr(9) * 4)}
\t\t\t}};
\t\t\tname = Debug;
\t\t}};""",
        f"""\t\t{ids['test_release']} /* Release */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
{settings_block(test_release_settings, chr(9) * 4)}
\t\t\t}};
\t\t\tname = Release;
\t\t}};""",
    ]

    config_lists = [
        f"""\t\t{ids['project_config_list']} /* Build configuration list for PBXProject "{PROJECT_NAME}" */ = {{
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t{ids['project_debug']} /* Debug */,
\t\t\t\t{ids['project_release']} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t}};""",
        f"""\t\t{ids['app_config_list']} /* Build configuration list for PBXNativeTarget "{APP}" */ = {{
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t{ids['app_debug']} /* Debug */,
\t\t\t\t{ids['app_release']} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t}};""",
        f"""\t\t{ids['test_config_list']} /* Build configuration list for PBXNativeTarget "{TESTS}" */ = {{
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t{ids['test_debug']} /* Debug */,
\t\t\t\t{ids['test_release']} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t}};""",
    ]

    def section(name: str, items: list[str]) -> str:
        return f"/* Begin {name} section */\n" + "\n".join(items) + f"\n/* End {name} section */\n"

    pbxproj = "// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 56;\n\tobjects = {\n\n"
    pbxproj += section("PBXBuildFile", build_files) + "\n"
    pbxproj += section("PBXContainerItemProxy", proxy_and_dependency[:1]) + "\n"
    pbxproj += section("PBXFileReference", file_refs + product_refs) + "\n"
    pbxproj += section("PBXFrameworksBuildPhase", [phases[1], phases[4]]) + "\n"
    pbxproj += section("PBXGroup", groups) + "\n"
    pbxproj += section("PBXNativeTarget", targets) + "\n"
    pbxproj += section("PBXProject", [project]) + "\n"
    pbxproj += section("PBXResourcesBuildPhase", [phases[2], phases[5]]) + "\n"
    pbxproj += section("PBXSourcesBuildPhase", [phases[0], phases[3]]) + "\n"
    pbxproj += section("PBXTargetDependency", proxy_and_dependency[1:]) + "\n"
    pbxproj += section("XCBuildConfiguration", configs) + "\n"
    pbxproj += section("XCConfigurationList", config_lists) + "\n"
    pbxproj += "\t};\n\trootObject = " + ids["project"] + " /* Project object */;\n}\n"

    proj_dir = ROOT / f"{PROJECT_NAME}.xcodeproj"
    (proj_dir / "project.xcworkspace").mkdir(parents=True, exist_ok=True)
    (proj_dir / "xcshareddata" / "xcschemes").mkdir(parents=True, exist_ok=True)
    (proj_dir / "project.pbxproj").write_text(pbxproj, encoding="utf-8")

    workspace = '<?xml version="1.0" encoding="UTF-8"?>\n<Workspace version = "1.0">\n   <FileRef location = "self:"></FileRef>\n</Workspace>\n'
    (proj_dir / "project.xcworkspace" / "contents.xcworkspacedata").write_text(workspace, encoding="utf-8")

    scheme = f"""<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "1500"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{ids['app_target']}"
               BuildableName = "{APP}.app"
               BlueprintName = "{APP}"
               ReferencedContainer = "container:{PROJECT_NAME}.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "NO"
            buildForProfiling = "NO"
            buildForArchiving = "NO"
            buildForAnalyzing = "NO">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{ids['test_target']}"
               BuildableName = "{TESTS}.xctest"
               BlueprintName = "{TESTS}"
               ReferencedContainer = "container:{PROJECT_NAME}.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      shouldUseLaunchSchemeArgsEnv = "YES">
      <Testables>
         <TestableReference
            skipped = "NO">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{ids['test_target']}"
               BuildableName = "{TESTS}.xctest"
               BlueprintName = "{TESTS}"
               ReferencedContainer = "container:{PROJECT_NAME}.xcodeproj">
            </BuildableReference>
         </TestableReference>
      </Testables>
   </TestAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "{ids['app_target']}"
            BuildableName = "{APP}.app"
            BlueprintName = "{APP}"
            ReferencedContainer = "container:{PROJECT_NAME}.xcodeproj">
         </BuildableReference>
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction
      buildConfiguration = "Release"
      shouldUseLaunchSchemeArgsEnv = "YES"
      savedToolIdentifier = ""
      useCustomWorkingDirectory = "NO"
      debugDocumentVersioning = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "{ids['app_target']}"
            BuildableName = "{APP}.app"
            BlueprintName = "{APP}"
            ReferencedContainer = "container:{PROJECT_NAME}.xcodeproj">
         </BuildableReference>
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction
      buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
"""
    (proj_dir / "xcshareddata" / "xcschemes" / f"{PROJECT_NAME}.xcscheme").write_text(scheme, encoding="utf-8")

    # Manifest of IDs for static validation
    manifest = {
        "app_target": ids["app_target"],
        "test_target": ids["test_target"],
        "app_product": ids["app_product"],
        "test_product": ids["test_product"],
        "files": APP_SOURCES + APP_RESOURCES + APP_SUPPORT_FILES + TEST_SOURCES,
    }
    print("Xcode project written:", proj_dir)
    print("App target ID:", manifest["app_target"], "| Test target ID:", manifest["test_target"])
    print("Files:", len(manifest["files"]))


if __name__ == "__main__":
    build()
