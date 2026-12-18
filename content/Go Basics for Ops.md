---
title: "Go Basics for Ops"
parent: "[[D02 - Programming for Ops]]"
order: 6
status: sub-node
difficulty: hard
aliases:
  - "Go"
  - "Golang"
  - "Go for DevOps"
tags: [devops, go, golang, static-binary, cross-compile, cloud-native]
category: DevOps Roadmap
verified: 2026-12-15
---

# Go Basics for Ops

**Parent:** [[D02 - Programming for Ops]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Docker, Kubernetes, Terraform, Prometheus, etcd, Helm, Vault, Caddy and most other cloud-native tools are written in Go. You do not need to become a Go developer to work in DevOps, but you will read Go: to understand an error message, check a default in the source, or review a small internal tool. And when you need to ship one binary that runs anywhere with no runtime installed, Go is the easiest way to do it. This note builds a small parallel port checker, then shows how to find your way around a large Go code base.

> [!abstract] What you will be able to do after this note
> - Install Go, create a module and run, test, vet and format code
> - Read the basic syntax: packages, imports, `:=`, functions with several return values, structs, slices, maps
> - Recognise Go's error handling (`if err != nil`) and why there are no exceptions
> - Run work in parallel with goroutines and a `sync.WaitGroup`
> - Build a static binary, cross-compile it for another CPU, and make it small
> - Navigate the source of a tool like Kubernetes or Prometheus to answer a question

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA, Linux+, LPIC-1, LFCS** | Not tested |
> | **CKA / CKAD (Kubernetes)** | Not tested directly; reading Go helps with understanding Kubernetes behaviour and error messages |
> | **DevOps and platform roles** | Reading tool source, writing operators, exporters and small static tools; often listed as "nice to have" |

---

## 0. Set Up a Practice Area

Distribution packages are often a few versions behind; the official tarball is what most Go users install:

```bash
# Check https://go.dev/dl/ for the current version and its SHA-256
curl -LO https://go.dev/dl/go1.24.7.linux-amd64.tar.gz
sudo rm -rf /usr/local/go && sudo tar -C /usr/local -xzf go1.24.7.linux-amd64.tar.gz
echo 'export PATH=$PATH:/usr/local/go/bin:$HOME/go/bin' >> ~/.bashrc && source ~/.bashrc
go version
```

(`sudo dnf install golang` on RHEL and `sudo apt install golang-go` on Ubuntu also work, with an older version.)

```bash
mkdir -p ~/lab-go/portcheck && cd ~/lab-go/portcheck
go mod init example.com/portcheck
```

`go mod init` creates `go.mod`, the equivalent of `pyproject.toml`: the module's name and the Go version. Dependencies added later appear in it, with checksums in `go.sum` (the lock file). Commit both.

---

## 1. A Tool in One File

> [!model] Mental model: one static binary, errors as ordinary values
> Go compiles a whole program, dependencies included, into **one static binary** that runs on any Linux of the right CPU type, with nothing to install, which is why so many ops tools (kubectl, Terraform, Prometheus) are written in it. Errors are not exceptions: functions return them as a normal value next to the result, and the caller checks `if err != nil` right away, so failure handling is always visible in the code.

`main.go` checks whether TCP ports answer, all at the same time:

```go
// portcheck reports whether TCP ports answer, checking them in parallel.
package main

import (
	"flag"
	"fmt"
	"net"
	"os"
	"sync"
	"time"
)

type result struct {
	addr string
	err  error
}

func check(addr string, timeout time.Duration) result {
	conn, err := net.DialTimeout("tcp", addr, timeout)
	if err != nil {
		return result{addr, err}
	}
	conn.Close()
	return result{addr, nil}
}

func main() {
	timeout := flag.Duration("timeout", 2*time.Second, "per-connection timeout")
	flag.Parse()
	if flag.NArg() == 0 {
		fmt.Fprintln(os.Stderr, "usage: portcheck [-timeout 2s] host:port ...")
		os.Exit(2)
	}

	results := make([]result, flag.NArg())
	var wg sync.WaitGroup
	for i, addr := range flag.Args() {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i] = check(addr, *timeout)
		}()
	}
	wg.Wait()

	failed := 0
	for _, r := range results {
		if r.err != nil {
			failed++
			fmt.Printf("FAIL %s: %v\n", r.addr, r.err)
		} else {
			fmt.Printf("OK   %s\n", r.addr)
		}
	}
	if failed > 0 {
		os.Exit(1)
	}
}
```

```bash
python3 -m http.server 8000 >/dev/null 2>&1 &      # something listening on port 8000
go run . -timeout 1s 127.0.0.1:8000 127.0.0.1:1; echo "exit=$?"
# OK   127.0.0.1:8000
# FAIL 127.0.0.1:1: dial tcp 127.0.0.1:1: connect: connection refused
# exit status 1          (go run reports the program's exit code this way)
# exit=1
kill %1
```

> [!warning] Flags go before the arguments
> Go's `flag` package stops at the first argument that is not a flag. `portcheck 127.0.0.1:1 -timeout 1s` treats `-timeout` and `1s` as two more addresses. Many Go tools use other flag libraries (`cobra`, `kingpin`) that accept flags anywhere, so this differs from tool to tool.

**Practice:**

- [ ] Time a run against 20 addresses that do not answer (for example `10.255.255.1:80`, which usually drops packets on a home network) with `-timeout 1s`; then remove the `go` keyword, time it again, and put it back

---

## 2. Reading the Syntax

The program above uses most of what you need to read Go:

| Code | Meaning | Python equivalent |
| :--- | :--- | :--- |
| `package main` | This file builds a program (other names build libraries) | |
| `import ("fmt" "net")` | Standard library packages | `import` |
| `type result struct { addr string; err error }` | A record type; lowercase names are private to the package | `@dataclass` |
| `func check(addr string, t time.Duration) result` | Types come **after** names; the return type is last | `def check(addr: str, t) -> Result:` |
| `conn, err := net.DialTimeout(...)` | `:=` declares and assigns, type inferred; functions return several values | tuple unpacking |
| `var wg sync.WaitGroup` | Declare with a zero value (0, `""`, `nil`, empty struct) | |
| `make([]result, n)` | A slice (growable list) of n elements | `[None] * n` |
| `map[string]int{}` | A map | `dict` |
| `for i, addr := range list` | Loop with index and value (`for` is the only loop keyword) | `for i, addr in enumerate(list)` |
| `*timeout` | The value a pointer points to (`flag.Duration` returns a pointer) | |
| `defer wg.Done()` | Run this when the function returns, however it returns | `finally` |
| `go func() { ... }()` | Start the function in a new goroutine and continue at once | a thread, but very cheap |
| Uppercase `Println`, `Args` | Exported (public) from its package | no leading `_` |

### Errors are values

Go has no exceptions. A function that can fail returns an `error` as its last value, and the caller checks it immediately:

```go
data, err := os.ReadFile("/etc/hostname")
if err != nil {
	return fmt.Errorf("reading hostname: %w", err)   // add context and pass it up
}
```

You will see `if err != nil` on almost every other line of real Go code. It is verbose, but every failure point is visible where it happens, which is exactly what you want when reading a tool's source to find out why it failed. Error messages built this way read like a chain: `loading config: reading /etc/app.yaml: open /etc/app.yaml: permission denied`. When you see such a message from `kubectl` or `terraform`, each part before a colon is one layer of the code.

### Goroutines and the WaitGroup

`go func() {...}()` starts a goroutine: a function running concurrently, managed by the Go runtime. Starting thousands costs little. The `WaitGroup` counts them: `Add(1)` before starting each, `Done()` when each finishes, `Wait()` blocks until the count is back to zero. Each goroutine writes only to its own index `results[i]`, so they never write to the same memory. (When goroutines must share data, Go uses channels, `chan T`, or a `sync.Mutex`.)

This is why Go tools are good at checking 500 hosts at once: in the example, 50 unreachable ports take about one timeout in total, not 50 timeouts one after another.

---

## 3. Format, Vet and Test

Go ships its own tools; there is nothing to choose or configure:

```bash
gofmt -l .            # lists files that are not formatted (gofmt -w . fixes them)
go vet ./...          # finds suspicious code (wrong Printf verbs, unreachable code...)
go test ./...         # runs tests in *_test.go files
```

All Go code in the world is formatted by `gofmt`, so every code base looks the same: tabs for indentation, braces on the same line. A test file next to `main.go`, `main_test.go`:

```go
package main

import (
	"net"
	"testing"
	"time"
)

func TestCheck(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0") // port 0: the OS picks a free port
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if r := check(ln.Addr().String(), time.Second); r.err != nil {
		t.Errorf("open port reported closed: %v", r.err)
	}
	if r := check("127.0.0.1:1", time.Second); r.err == nil {
		t.Error("closed port reported open")
	}
}
```

```bash
go test ./...
# ok  	example.com/portcheck	0.006s
```

Tests are functions named `TestXxx(t *testing.T)`; `t.Error` records a failure and continues, `t.Fatal` stops the test. Like `tmp_path` in pytest, the test makes its own listener instead of depending on what runs on the machine.

**Practice:**

- [ ] Run `portcheck` against one open and one closed port and check `$?`
- [ ] Break formatting on purpose and run `gofmt -l .`; use the wrong `Printf` verb and run `go vet`
- [ ] Write `main_test.go` and run `go test ./...`

---

## 4. One Static Binary, Any Linux, Any CPU

```bash
CGO_ENABLED=0 go build -ldflags="-s -w" -o portcheck .
file portcheck
# portcheck: ELF 64-bit LSB executable, x86-64, ..., statically linked, ..., stripped
ls -lh portcheck        # about 2 MB
```

| Part | Effect |
| :--- | :--- |
| `CGO_ENABLED=0` | No C code, so no dependency on the system's glibc: the binary runs on any Linux, including Alpine and empty `scratch` containers |
| `-ldflags="-s -w"` | Leaves out debug symbols: a smaller file |
| `-o portcheck` | Output file name |

Copy that one file to a server and it runs: no interpreter, no virtual environment, no packages. Compare with [[Shared Libraries]]: there is nothing for `ldd` to find. That is the main reason ops tools are so often written in Go.

**Cross-compiling** is two environment variables:

```bash
GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -o portcheck-arm64 .     # Raspberry Pi, Graviton
GOOS=darwin GOARCH=arm64 go build -o portcheck-mac .                    # Apple silicon
GOOS=windows GOARCH=amd64 go build -o portcheck.exe .
go tool dist list | head                                                # every supported target
```

> [!tip] The smallest possible container
> A static binary needs nothing else in its image: `FROM scratch` plus `COPY portcheck /portcheck` gives an image of about 2 MB with no shell and no packages to patch. That is how many Kubernetes components are shipped; see [[D05 - Containers in Depth]].

### Dependencies

```bash
go get github.com/prometheus/client_golang@latest   # adds to go.mod and go.sum
go mod tidy                                         # removes unused, adds missing
go install github.com/some/tool/cmd/tool@latest     # builds a tool into ~/go/bin
```

**Practice:**

- [ ] Install Go and create the `portcheck` module
- [ ] Build a static binary, check it with `file` and `ldd`, and copy it to another machine or container
- [ ] Cross-compile for `arm64` and check the result with `file`

---

## 5. Reading a Big Go Code Base

You will more often read Go than write it. A typical question: "What is the default timeout of this Kubernetes option, and what happens when it expires?"

| Where to look | Why |
| :--- | :--- |
| `cmd/<toolname>/` | Each program's `main` package; start here to follow a command |
| `pkg/` and `internal/` | The libraries; `internal/` cannot be imported from outside the module |
| `go.mod` | The module name, Go version and dependencies |
| `*_test.go` next to a file | Shows how the code is meant to be used, with examples |
| `flag.Duration("timeout"...`, `cobra` or `kingpin.Flag(...)` | Command-line flags and their defaults (big tools use a flag library such as `cobra` or `kingpin`) |
| `fmt.Errorf("...: %w"` | Search for the text of an error message to find where it is produced |

```bash
git clone --depth 1 https://github.com/prometheus/node_exporter
cd node_exporter
grep -rn -A2 '"collector.filesystem.mount-timeout"' --include='*.go' .
# ./collector/filesystem_linux.go:40:var mountTimeout = kingpin.Flag("collector.filesystem.mount-timeout",
#   "how long to wait for a mount to respond before marking it as stale").
#   Hidden().Default("5s").Duration()
```

Search tools: `grep -rn` works; `git grep` is faster inside a repository; on GitHub, the code search box understands `repo:owner/name "text"`. An editor with the Go language server (`gopls`, used by VS Code and others) adds "go to definition", which is how most people move through a large code base.

> [!note] Go or Python for your own tools?
> Python is faster to write and has a library for everything; it suits scripts that run where Python is installed and change often. Go suits tools that must be one file, start instantly, run on many machines or architectures, or do lots of network work in parallel. Many teams use both: Python for glue and automation, Go for agents, exporters and Kubernetes operators.

**Practice:**

- [ ] Clone `node_exporter` and find the default of one flag by searching the source

---

## 6. What You Will Stumble Upon at Work

- **Stack traces from a Go program** (`goroutine 1 [running]: main.main() /src/main.go:42`): the first lines name the file and line that panicked; that is where to start reading.
- **`x509: certificate signed by unknown authority`** from a Go tool: Go reads the system CA bundle, but a static binary in a `scratch` image has none. Copy `/etc/ssl/certs/ca-certificates.crt` into the image.
- **DNS that behaves differently** in a Go binary than in `dig`: Go has its own resolver when built with `CGO_ENABLED=0`, which reads `/etc/resolv.conf` and `/etc/hosts` but not NSS modules such as `sss` or `mdns`.
- **Environment variables like `GOMAXPROCS`, `GOMEMLIMIT` and `GODEBUG`** in container specs. They tune the Go runtime (CPU threads, memory target, debug switches) of tools like Prometheus.
- **Prometheus exporters and Kubernetes operators** are the most common internal Go projects; they use `client_golang` and `controller-runtime`.

---

## Self-Check Questions

> [!question]- 1. Why are so many ops tools written in Go?
> Go builds a single static binary with no runtime to install, cross-compiles to other systems with two environment variables, starts instantly, and makes concurrent network work easy with goroutines.

> [!question]- 2. How does Go report errors, and what does `%w` in `fmt.Errorf` do?
> Functions return an `error` value that the caller checks with `if err != nil`; there are no exceptions. `%w` wraps the original error inside a new message that adds context, so the final message reads as a chain of causes.

> [!question]- 3. What do `go`, `sync.WaitGroup`, `Add`, `Done` and `Wait` do in `portcheck`?
> `go` starts each check in its own goroutine. The WaitGroup counts running goroutines: `Add(1)` before each starts, `Done()` (deferred) when each finishes, and `Wait()` blocks until all are done.

> [!question]- 4. What does `CGO_ENABLED=0` change?
> The binary contains no C code and does not link against the system C library, so it is fully static and runs on any Linux of that architecture, including minimal and `scratch` container images.

> [!question]- 5. How do you build `portcheck` for a 64-bit ARM server from an x86 laptop?
> `GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -o portcheck-arm64 .`

> [!question]- 6. You get a confusing error message from a Go tool. How do you find where it comes from in the source?
> Search the repository for a distinctive part of the message (`git grep` or `grep -rn`), usually inside an `fmt.Errorf` or `errors.New` call, then follow the callers; each colon-separated part of the message is usually one layer of wrapping.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New module | `go mod init example.com/name` |
| Run | `go run .` |
| Format / check format | `gofmt -w .` / `gofmt -l .` |
| Static checks | `go vet ./...` |
| Tests | `go test ./...` (`-v`, `-run Name`) |
| Static, small binary | `CGO_ENABLED=0 go build -ldflags="-s -w" -o NAME .` |
| Cross-compile | `GOOS=linux GOARCH=arm64 go build .` |
| Add / tidy dependencies | `go get MODULE@latest` / `go mod tidy` |
| Install a Go tool | `go install MODULE/cmd/tool@latest` |
| List targets | `go tool dist list` |

---

## Connections

- **Parent:** [[D02 - Programming for Ops]]
- **Before this:** [[Calling an LLM API from a Script]], [[Testing Python with pytest & Type Hints]] (the same testing ideas)
- **Related:** [[Shared Libraries]] (what a static binary avoids), [[Git for Sysadmins]] (cloning source to read)
- **Where this leads:** [[D05 - Containers in Depth]] (`FROM scratch` images), [[D09 - Kubernetes]] (written in Go; operators), [[D12 - Observability]] (Prometheus exporters)
