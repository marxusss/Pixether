#!/usr/bin/env bash
set -euo pipefail

test -f dist/index.html
test -f dist/LICENSE.txt
test -f dist/NOTICE.txt
test -f dist/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt
test -f dist/THIRD_PARTY_LICENSES/dependencies.md

# Package the exact source of the built checkout, not the moving main branch.
git archive --format=zip --output=PixetherSource.zip HEAD
cp PixetherSource.zip dist/PixetherSource.zip
sed -i 's|href="https://github.com/marxusss/Pixether"|href="./PixetherSource.zip"|' dist/index.html
grep -q 'href="./PixetherSource.zip"' dist/index.html
printf '\nMatching source archive: PixetherSource.zip (included with this website).\n' >> dist/NOTICE.txt
(cd dist && zip -qr ../Pixether.zip .)
sha256sum Pixether.zip PixetherSource.zip > SHA256SUMS.txt

unzip -tq Pixether.zip
unzip -tq PixetherSource.zip
unzip -p PixetherSource.zip LICENSE | cmp - LICENSE
unzip -p PixetherSource.zip public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt | cmp - public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt
unzip -p Pixether.zip PixetherSource.zip | cmp - PixetherSource.zip
sha256sum -c SHA256SUMS.txt
