# for each file any of the four changed: which head has the merged bytes
M=$1; BASE=443e7e51
declare -A H=([543]=277a8891 [545]=326b5791 [529]=928f89b0 [526]=0a21b1c8 [551]=38841970)
for f in $( (for h in 277a8891 326b5791 0a21b1c8; do git diff --name-only $BASE $h; done; git diff --name-only $(git merge-base origin/main 928f89b0) 928f89b0) | sort -u); do
 m=$(git rev-parse -q --verify $M:$f); who=""; same=""
 for n in 543 545 529 526 551; do h=${H[$n]}; b=$(git merge-base origin/main $h); hb=$(git rev-parse -q --verify $h:$f||true); [ "$hb" != "$(git rev-parse -q --verify $b:$f||true)" ] && who="$who $n"; [ "$hb" = "$m" ] && same="$same $n"; done
 mainnow=$(git diff --quiet $BASE $M^{commit} -- 2>/dev/null; git diff --name-only $BASE origin/main -- $f | wc -l)
 echo "$f | by:$who | same as:${same:- NONE} | main moved: $mainnow"
done
