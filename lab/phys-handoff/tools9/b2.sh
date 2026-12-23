# b2.sh BRANCH TREE: build Box2D tree branch into worktree's wasm (via KB_SRC so patch file untouched)
D=$S/o2-$1; rm -rf $S/src2-$1; git -C $S/c2 worktree prune; git -C $S/c2 worktree add -f --detach -q $S/src2-$1 $1
KB_SRC=$S/src2-$1 KB_OUT=$D bash $W/$2/backends/box2d/kb/build.sh > $S/b2-$1.log 2>&1 || tail -20 $S/b2-$1.log; cp $D/kbox2d.wasm $D/kbox2d-compat.wasm $W/$2/backends/box2d/; ls -l $D | awk '{print $5,$9}'
