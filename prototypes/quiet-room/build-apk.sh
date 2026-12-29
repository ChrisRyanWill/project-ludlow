#!/usr/bin/env bash
# Builds dist/Ludlow-Test-<version>.apk with no Android SDK (Java 17+, Node). The signing key stays outside the code: LUDLOW_KS and LUDLOW_KS_PASS_FILE.
set -euo pipefail; cd "$(dirname "$0")"
CACHE="${LUDLOW_TOOLS:-$HOME/.cache/ludlow-build}"; M=https://repo1.maven.org/maven2; mkdir -p "$CACHE" dist
fetch() { [ -s "$CACHE/$2" ] && return 0; for i in 1 2 3; do curl -fsSL -o "$CACHE/$2.part" "$1" && mv "$CACHE/$2.part" "$CACHE/$2" && return 0; sleep $((i*8)); done; echo "couldn't download $1"; exit 1; }
fetch $M/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar android-all.jar &
fetch $M/com/jakewharton/android/repackaged/dalvik-dx/16.0.1/dalvik-dx-16.0.1.jar dx.jar &
fetch $M/io/github/reandroid/ARSCLib/1.4.0/ARSCLib-1.4.0.jar arsc.jar & wait
V=$(cat VERSION); IFS=. read -r A B C <<< "$V"; CODE=$((A*10000+B*100+C)); node build.mjs
rm -rf build/classes build/tools build/dec; mkdir -p build/classes build/tools build/dec/dex build/dec/root build/dec/resources/package_1/res
javac -nowarn --release 8 -cp "$CACHE/android-all.jar" -d build/classes $(find apk/src -name '*.java') 2>&1 | grep -E "error" && exit 1 || true
java -cp "$CACHE/dx.jar" com.android.dx.command.Main --dex --min-sdk-version=26 --output=build/dec/dex/classes.dex build/classes
sed -e "s/versionCode=\"[0-9]*\"/versionCode=\"$CODE\"/" -e "s/versionName=\"[^\"]*\"/versionName=\"$(cat build/ID)\"/" apk/AndroidManifest.xml > build/dec/AndroidManifest.xml
cp -r apk/res/* build/dec/resources/package_1/res/; cp -r build/assets build/dec/root/assets
echo '{"arsc_lib_version":"1.4.0","package_id":127,"package_name":"org.projectludlow.test","specs":[{"spec":{"id":1}},{"spec":{"id":2}}]}' > build/dec/resources/package_1/package.json
javac -nowarn -cp "$CACHE/arsc.jar" -d build/tools tools/ApkPack.java
java -cp "$CACHE/arsc.jar:build/tools" ApkPack build/dec "$LUDLOW_KS" "$(cat "$LUDLOW_KS_PASS_FILE")" ludlowtest "dist/Ludlow-Test-$V.apk"
ls -la dist
