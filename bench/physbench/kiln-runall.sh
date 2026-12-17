#!/usr/bin/env bash
# Every Kiln run of the physics benchmark, 3 repeats each, one JSON line per run into
# bench/physbench/results/kiln-<date>.jsonl (each line gets "repeat"). About 30 minutes, one thread.
# `kiln-runall.sh det` appends only the determinism checks.
# Step counts are SCENES.md's except: joint_grid_tree 200 (not comparable anyway, ~190 ms/step) and
# small --envs 1000 101 (building 1000 worlds' bodies alone takes ~70 s); determinism checks use fewer steps.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="bench/physbench/results/kiln-$(date +%F).jsonl"
mkdir -p "$(dirname "$out")"
[ "${1:-}" = det ] || : > "$out"
K=bench/physbench/kiln.ts
run() { # repeat, then the harness arguments
  local rep=$1; shift
  echo "[$(date +%T)] rep $rep: $*" >&2
  node "$K" "$@" --json --per-step | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);o.repeat=+process.argv[1];o.args=process.argv.slice(2).join(" ");console.log(JSON.stringify(o))})' -- "$rep" "$@" >> "$out"
}
if [ "${1:-}" != det ]; then
for rep in 1 2 3; do
  for b in 10 20 40 70 100; do run $rep --scene large_pyramid --base $b; done
  run $rep --scene many_pyramids
  run $rep --scene smash
  run $rep --scene spinner
  run $rep --scene tumbler
  run $rep --scene joint_grid_tree --steps 200
  run $rep --scene small --envs 1
  run $rep --scene small --envs 100
  run $rep --scene small --envs 1000 --steps 101
  run $rep --scene game --envs 1
  run $rep --scene game --envs 100
  run $rep --scene game --envs 1000
done
node "$K" --scene joint_grid >> "$out"
node "$K" --scene rain >> "$out"
fi
# Determinism: two child processes + a fresh world in the same process must end on the same hashes.
for a in "--scene small --steps 500" "--scene game --steps 500" "--scene tumbler --steps 300" "--scene spinner --steps 60" \
         "--scene smash --steps 60" "--scene large_pyramid --base 100 --steps 60" "--scene many_pyramids --steps 30" \
         "--scene joint_grid_tree --steps 30" "--scene small --envs 100 --steps 100"; do
  echo "[$(date +%T)] check-det $a" >&2
  node "$K" $a --check-det | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);o.checkDet=true;o.args=process.argv[1];console.log(JSON.stringify(o))})' -- "$a" >> "$out" || echo "DETERMINISM FAILED: $a" >&2
done
echo "wrote $out" >&2
