#pragma D option quiet
#pragma D option bufsize=32m
sched:::off-cpu /execname == "com.apple.WebKit.WebContent"/ { self->t = timestamp; self->st = curlwpsinfo->pr_state; self->p = curlwpsinfo->pr_pri; }
sched:::on-cpu /self->t && timestamp - self->t > 20000000/ { printf("OFF %d %d %d %d %d\n", walltimestamp / 1000000, tid, (timestamp - self->t) / 1000000, self->st, self->p); ustack(4); }
sched:::on-cpu { self->t = 0; }
profile-199 { printf("ON %d %d %s %d %d\n", walltimestamp / 1000000, cpu, execname, tid, curlwpsinfo->pr_pri); }
profile-97 /execname == "com.apple.WebKit.WebContent"/ { @s[pid, tid, ustack(12)] = count(); }
END { trunc(@s, 60); printf("STACKS\n"); printa(@s); }
