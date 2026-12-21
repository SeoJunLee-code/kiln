# Review scripts of PR #325 (Box2D movers), rounds 5 and 6

Written by the independent reviewer, kept as they were (paths aside). Not part of the engine and not meant to be merged.

Checkouts to compare go under one folder, named `main`, `r5` (bbad7f4) and `new` (the head under review); each needs `npm ci --prefix backends/rapier` for the Rapier column:

    export REV=/tmp/rev5
    git worktree add --detach $REV/main origin/main && git worktree add --detach $REV/new HEAD_UNDER_REVIEW
    node paceRow.mjs --v new --p box2d          # one version; --p rapier, --seed N, --n RUNS where a script has them
    bash all.sh paceRow.mjs --seed 41           # main, r5, new on box2d and new on rapier, 4 at a time, into out/

`paceRow.mjs` is the fault that blocked round 6 (a loaded `pace x` platform over a crate row stops for good). Others by name: `joints`, `rooms`, `loads`, `near`, `far`, `circ`, `drop` (crate on a hero), `grav`, `snap` (save and restore), `cost` (run it alone on the machine).
