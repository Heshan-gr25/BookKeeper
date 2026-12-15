# Final Fix Report

## Changes

- `LocalReceiptStore.Save` now chmods the receipt directory to `0o750` after
  `MkdirAll` and returns a wrapped, explicit error if chmod fails.
- Added a Unix-only test that prepares an existing `0o755` directory, saves a
  receipt, and verifies the directory is `0o750`.
- Reworked the rejected rate-limit test to use a fixed store/reset time and
  verify the rounded-up `Retry-After` plus all existing `X-RateLimit-*` headers.
- Clarified that receipt writes use collision-safe exclusive-create and cleanup,
  not atomic publication.

## Validation

Commands were run from the repository root unless noted.

```text
Set-Location backend; gofmt -w tests\storage\receipt_store_test.go tests\storage\receipt_store_unix_test.go tests\middleware\scalability_test.go
```

Output: no output; exit code 0.

```text
Set-Location backend; go test -count=1 ./tests/storage ./tests/middleware
```

Actual output:

```text
ok  	github.com/GargantuaSoftwareSolutions/book-keeper/backend/tests/storage	0.034s
ok  	github.com/GargantuaSoftwareSolutions/book-keeper/backend/tests/middleware	0.115s
```

The Unix-only directory permission test is excluded on this Windows host. Its
targeted run reported:

```text
ok  	github.com/GargantuaSoftwareSolutions/book-keeper/backend/tests/storage	0.025s [no tests to run]
```

It was cross-compiled for Linux with:

```text
Set-Location backend; $env:GOOS = 'linux'; go test -c -o tests\storage\receipt_store_linux.test ./tests/storage
```

Output: no output; exit code 0. The generated test binary was removed.

```text
Set-Location backend; go test -count=10 ./tests/middleware -run '^TestRateLimitBlocksAfterLimit$'
```

Actual output:

```text
ok  	github.com/GargantuaSoftwareSolutions/book-keeper/backend/tests/middleware	0.024s
```

```text
git diff --check
```

Output: passed with no whitespace errors. Git emitted routine warnings that the
working copies of `scalability_test.go` and `receipt_store_test.go` use LF and
will be converted to CRLF on a future Git touch.
