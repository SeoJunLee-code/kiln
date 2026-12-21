#!/usr/bin/env bash
# Builds backends/box2d/kbox2d.wasm and kbox2d-compat.wasm: Box2D v3 (the box2d3-wasm fork at one commit, plus box2d.patch) and
# Kiln's glue, compiled by clang to wasm32 with SIMD128 and threads (shared memory). No Emscripten, no WASI:
# libc.c and inc/ are the few C library pieces Box2D uses.
#
#   bash backends/box2d/kb/build.sh            build, write kbox2d.wasm
#   bash backends/box2d/kb/build.sh --check    build into a temporary file and compare with the committed one
#   KB_SRC=DIR KB_OUT=DIR bash .../build.sh    an experiment: compile the Box2D tree in DIR as it is (no fetch,
#                                              no patch) into DIR2/kbox2d.wasm and kbox2d-compat.wasm;
#                                              KB_CFLAGS, KB_LDFLAGS add compiler and linker flags
#
# Needs clang and wasm-ld (LLVM 18 was used: Ubuntu 24.04 `clang-18 lld-18`). The wasm file is committed,
# so running Kiln never needs this; CI rebuilds it on Linux and checks the bytes are the same.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPS="$HERE/.deps"
SRC="$DEPS/box2d"
REPO="https://github.com/Birch-san/box2d"
# box2d3-wasm 7.0.1's submodule: Box2D main (v3.3 development) with the fork's additions.
SHA="e79427d7b2e91ee3f76face15b7b219d67eef9b6"
CLANG="${CLANG:-clang}"
WASMLD="${WASMLD:-wasm-ld}"
OUT="$HERE/../kbox2d.wasm"
OUTC="$HERE/../kbox2d-compat.wasm"
if [ "${1:-}" = "--check" ]; then mkdir -p "$DEPS/check"; OUT="$DEPS/check/kbox2d.wasm"; OUTC="$DEPS/check/kbox2d-compat.wasm"; fi
if [ -n "${KB_OUT:-}" ]; then mkdir -p "$KB_OUT"; OUT="$KB_OUT/kbox2d.wasm"; OUTC="$KB_OUT/kbox2d-compat.wasm"; fi

mkdir -p "$DEPS"
if [ -n "${KB_SRC:-}" ]; then
  SRC="$KB_SRC"
else
if [ ! -d "$SRC/.git" ]; then
  git init -q "$SRC"
  git -C "$SRC" remote add origin "$REPO"
fi
if [ "$(git -C "$SRC" rev-parse -q --verify HEAD 2>/dev/null || true)" != "$SHA" ]; then
  git -C "$SRC" fetch -q --depth 1 origin "$SHA"
  git -C "$SRC" checkout -q --detach "$SHA"
fi
git -C "$SRC" checkout -q -- . && git -C "$SRC" clean -qfd
git -C "$SRC" apply "$HERE/box2d.patch"
fi

# build NAME OUT FLAGS... : the objects of one variant, linked into OUT.
build() {
  local name="$1" out="$2"; shift 2
  local obj="$DEPS/obj-$name${KB_OUT:+-x}"
  rm -rf "$obj" && mkdir -p "$obj"
  local common=(--target=wasm32 -O3 ${KB_CFLAGS:-} -DNDEBUG -mbulk-memory -mnontrapping-fptoint -msign-ext -mmutable-globals
    -ffp-contract=off -nostdlib -fno-ident -ffile-prefix-map="$DEPS"=. -ffile-prefix-map="$HERE"=.
    -isystem "$HERE/inc" -I"$SRC/include" -I"$SRC/src" -std=c17 -Wno-everything)
  local tasks="$HERE/tasks.c" link=(--shared-memory)
  [ "$name" = compat ] && tasks="$HERE/tasks-none.c" && link=()
  local pids=()
  for f in "$SRC"/src/*.c "$HERE/glue.c" "$tasks" "$HERE/libc.c"; do
    local own=()
    # deluxe: only tasks.c (which copies no memory) keeps bulk memory, which wasm-ld needs to see for shared memory.
    [ "$name" = deluxe ] && [ "$f" = "$tasks" ] && own=(-mbulk-memory -pthread)
    "$CLANG" "${common[@]}" "$@" "${own[@]}" -c "$f" -o "$obj/$(basename "$f" .c).o" & pids+=($!)
  done
  for p in "${pids[@]}"; do wait "$p"; done
  # Objects in a fixed order so the output does not depend on the shell's glob order.
  local objs
  mapfile -t objs < <(ls "$obj"/*.o | LC_ALL=C sort)
  "$WASMLD" ${KB_LDFLAGS:-} --no-entry --export-dynamic "${link[@]}" --import-memory --max-memory=2147483648 \
    -z stack-size=1048576 --export=__stack_pointer --export=__heap_base --strip-debug \
    "${objs[@]}" -o "$out"
}

# deluxe: SIMD128 (Box2D's SSE2 path through inc/xmmintrin.h) and threads; compat: neither.
# deluxe has no memory.copy or memory.fill (memcpy, memset and struct copies are loops of libc.c): V8 checks those two
# against the memory size the calling thread last saw, so on a worker they trapped (out of bounds) on pages another
# thread had just grown, the worker died holding a task and the step waited on it for good (physgate, 2026-12-21).
build deluxe "$OUT" -msimd128 -matomics -mno-bulk-memory
build compat "$OUTC" -DBOX2D_DISABLE_SIMD

if [ "${1:-}" = "--check" ]; then
  for f in kbox2d.wasm kbox2d-compat.wasm; do
    if cmp -s "$DEPS/check/$f" "$HERE/../$f"; then echo "$f: rebuilt bytes match"; else echo "$f: rebuilt bytes differ" >&2; exit 1; fi
  done
else
  for f in "$OUT" "$OUTC"; do echo "wrote $f ($(wc -c < "$f") bytes, sha256 $(sha256sum "$f" | cut -c1-16))"; done
fi
