#pragma D option quiet
profile-499 { printf("%d %d %d %d %s\n", walltimestamp / 1000000, cpu, tid, curlwpsinfo->pr_pri, execname); }
