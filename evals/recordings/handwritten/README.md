# Hand-written replies (not from a model)

These replies were written by hand when the harness was built (TASK-5), with no call to any
provider. They exercise replay mode in `make test` and show the report format: one goals reply
and one confusion reply (c03, added in TASK-10) are invalid on the first try (the retry path),
one misses a target, one adds an extra process. The household word replies (TASK-15) retry once (t03) and syllabify one word differently (t04). The intelligibility replies (TASK-16) retry once (i02) and add one target the ratings don't support (i02). They say nothing about any real model. Live runs with `RECORD=1` write real recordings to
`evals/recordings/<model>/`.
