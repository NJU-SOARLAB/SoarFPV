#!/bin/sh
# Usage: tools/build-transcoder.sh /path/to/basis_universal [output-directory]
# Tested using Emscripten 4.0.15, Basis Universal b76a431c6a39c07fe8bb2edf1cbf44781150ed6b.
# Use upstream's KTX2 + Zstandard configuration with static embind glue.
set -eu
root=$(realpath "$1")
out=${2:-public/codec}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
emcmake cmake -S "$root/webgl/transcoder" -B "$work" -DKTX2=ON -DKTX2_ZSTANDARD=ON \
  -DCMAKE_EXE_LINKER_FLAGS="-sDYNAMIC_EXECUTION=0 -sEXPORTED_RUNTIME_METHODS=HEAP8 -sENVIRONMENT=worker -sINCOMING_MODULE_JS_API=wasmBinary,onRuntimeInitialized,print,printErr,locateFile"
cmake --build "$work" --parallel 3
mkdir -p "$out"
for ext in wasm js; do
  install -m 644 "$work/basis_transcoder.$ext" "$out/basis_transcoder.$ext"
done
