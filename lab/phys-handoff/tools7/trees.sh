# trees.sh : branches base, sink, lifts, mirror of each engine's C tree
export GIT_AUTHOR_NAME=Claude GIT_AUTHOR_EMAIL=noreply@anthropic.com GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com
K=/home/user/kiln
one() { # NAME SRC PATCHPATH
  rm -rf /home/user/m-$1; mkdir /home/user/m-$1; git -C $2 archive HEAD | tar x -C /home/user/m-$1; cd /home/user/m-$1; git init -q; git config commit.gpgsign false; git config core.autocrlf false; git add -Af; git commit -q -m up; git tag up
  for p in base:0b66b5c5 sink:origin/claude/floor-sink-four lifts:origin/claude/lifts-last mirror:local; do n=${p%%:*}; r=${p#*:}; git checkout -q -B $n $([ $n = base ] && echo up || echo base); git checkout -q up -- .
    if [ $r = local ]; then git apply /home/user/four/$3; else git -C $K show $r:$3 | git apply; fi; git add -A; git commit -q -m $n --allow-empty; done; }
one b2 /home/user/four/backends/box2d/kb/.deps/box2d backends/box2d/kb/box2d.patch
one b3 /home/user/k3deps/box3d backends/box3d/k3/box3d.patch
