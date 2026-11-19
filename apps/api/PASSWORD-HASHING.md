# Password hashing

PulseWatch hashes passwords with Argon2id through `argon2` 0.45.2. The API
uses these parameters:

| Parameter      |               Value |
| -------------- | ------------------: |
| Memory         | 65,536 KiB (64 MiB) |
| Iterations     |                   3 |
| Parallelism    |                   1 |
| Hash length    |            32 bytes |
| Argon2 version |                  19 |

## Benchmark record

Measured on 19 November 2026 using Node.js 24.18.0 and an 11th Gen Intel
Core i7-1165G7 at 2.80 GHz. Each candidate had one warm-up followed by five
measured hashes:

| Memory KiB | Iterations | Parallelism |    Median | Observed p95 |
| ---------: | ---------: | ----------: | --------: | -----------: |
|     19,456 |          2 |           1 |  22.10 ms |     26.06 ms |
|     32,768 |          3 |           1 |  62.55 ms |     65.32 ms |
|     65,536 |          3 |           1 | 129.25 ms |    161.85 ms |

The strongest measured candidate was selected because its local median remains
within the interactive authentication budget while imposing 64 MiB of memory
per concurrent hash. Run `pnpm benchmark:password` on every deployment hardware
class before launch and after material runtime/hardware changes. Reduce neither
memory nor iterations without a reviewed security decision; control concurrent
hashing separately to protect service capacity.

Only encoded Argon2id hashes may be persisted. Plaintext passwords are accepted
only as method arguments, are never returned or logged, and must not be added to
DTO serialization, events, audit metadata, or database fields. Existing hashes
can be checked with `passwordNeedsRehash` after a successful login when the
approved parameters change.
