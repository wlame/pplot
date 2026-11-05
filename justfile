# Panora: single entry point for build, test and development.
# All JavaScript tooling runs inside Docker. Nothing is installed on the host.

bun_image := "oven/bun:1.4.2"
port := "5173"
version := `git describe --tags --dirty --always 2>/dev/null || echo dev`

set shell := ["bash", "-uc"]

# List the available recipes
default:
    @just --list --unsorted

# Run a bun command inside the pinned Docker image
_bun *args:
    docker run --rm --init -v "$PWD:/app" -w /app {{bun_image}} bun {{args}}

# ---- Setup ----------------------------------------------------------------

# Install the development dependencies from the lockfile
deps:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -f bun.lock ]; then
        just _bun install --frozen-lockfile
    else
        just _bun install
    fi

# Open an interactive shell in the tooling image
shell:
    docker run --rm -it -v "$PWD:/app" -w /app {{bun_image}} bash

# ---- Quality gates --------------------------------------------------------

# Format all files in place
fmt:
    just _bun x biome format --write .

# Check formatting without changing files
fmt-check:
    just _bun x biome format .

# Run the linter
lint:
    just _bun x biome lint .

# Type-check the pure core (no browser types), the viewer package, the compiler, and the scripts
typecheck:
    just _bun x tsc --noEmit --project packages/panora/tsconfig.core.json
    just _bun x tsc --noEmit --project packages/panora/tsconfig.json
    just _bun x tsc --noEmit --project packages/panora-cli/tsconfig.json
    just _bun x tsc --noEmit --project tsconfig.json

# Run the tests (pass a path or bun test flags to narrow the run)
test *args:
    just _bun test {{args}}

# Run the tests with coverage; fails below the threshold in bunfig.toml
cover:
    just _bun test --coverage

# Bundle the package and emit type declarations into packages/panora/dist
build:
    just _bun run scripts/build.ts

# The gates that continuous integration enforces, in order
ci: fmt-check lint typecheck test build

# The full battery to run before sharing work
check: ci cover

# ---- Maps -----------------------------------------------------------------

# Run the map compiler, for example: just panora compile samples/ftgo/panora.yaml --out=out/ftgo.json
panora *args:
    just _bun run packages/panora-cli/src/cli.ts {{args}}

# Compile every sample map in samples/ into out/, as JSON and as a single HTML page
samples:
    #!/usr/bin/env bash
    set -euo pipefail
    for root in samples/*/panora.yaml; do
        name="$(basename "$(dirname "$root")")"
        just panora compile "$root" --out="out/$name.json" --html="out/$name.html"
    done

# ---- Development ----------------------------------------------------------

# Serve the demo page at http://localhost:5173 and rebuild on change
dev:
    #!/usr/bin/env bash
    set -euo pipefail
    # A fixed container name lets a stale server from an earlier run be removed first.
    # The port is published on this machine only, not on the local network.
    docker rm --force panora-dev >/dev/null 2>&1 || true
    exec docker run --rm --init --name=panora-dev -p 127.0.0.1:{{port}}:{{port}} -v "$PWD:/app" -w /app {{bun_image}} bun --watch scripts/dev-server.ts

# Remove build and coverage output
clean:
    rm -rf packages/panora/dist coverage out

# Print the version a build would be stamped with
version:
    @echo {{version}}
