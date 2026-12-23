# run.sh VARIANT ENGINE SCRIPT args... (VARIANT main = main's checkout)
S=/tmp/claude-0/s/494811442801/scratchpad; . $S/env.sh; v=$1; on=$2; sc=$3; shift 3; cd $S/wt-rev/lab
if [ $v = main ]; then R=$S/wt-main; else R=$S/wt-fix; export KILN_BOX2D_DIR=$S/var/$v/2 KILN_BOX3D_DIR=$S/var/$v/3; fi
echo "[$v ${sc##*/} $*] $(node $sc --root $R --on $on "$@" 2>&1 | grep -v Warning | cut -c1-330)"
