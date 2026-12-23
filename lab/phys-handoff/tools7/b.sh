# b.sh TREE OUT SRC : native build of one tree
t=$1; o=$2; m=$3; d=$(mktemp -d); i=0
for f in $m $t/src/*.c; do clang-18 -O2 -w -DNDEBUG -ffp-contract=off -msse4.1 -std=gnu17 -I$t/include -I$t/src -c $f -o $d/$(basename $f .c).o & i=$((i+1)); [ $((i%8)) = 0 ] && wait; done; wait
clang-18 $d/*.o -lm -lpthread -o $o; rm -rf $d
