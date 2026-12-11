# pplot: single entry point for build, test and development.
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
    just _bun x tsc --noEmit --project packages/pplot/tsconfig.core.json
    just _bun x tsc --noEmit --project packages/pplot/tsconfig.json
    just _bun x tsc --noEmit --project packages/pplot-cli/tsconfig.json
    just _bun x tsc --noEmit --project tsconfig.json

# Run the tests (pass a path or bun test flags to narrow the run)
test *args:
    just _bun test {{args}}

# Run the tests with coverage; fails below the threshold in bunfig.toml
cover:
    just _bun test --coverage

# Bundle the package and emit type declarations into packages/pplot/dist
build:
    just _bun run scripts/build.ts

# The gates that continuous integration enforces, in order
ci: fmt-check lint typecheck test build

# The full battery to run before sharing work
check: ci cover

# ---- Maps -----------------------------------------------------------------

# Run the map compiler, for example: just pplot compile samples/ftgo/pplot.yaml --out=out/ftgo.json
pplot *args:
    just _bun run packages/pplot-cli/src/cli.ts {{args}}

# Make one self-contained HTML page (viewer and map inside, no server needed): just html path/to/pplot.yaml [out/map.html]
html root out="":
    #!/usr/bin/env bash
    set -euo pipefail
    target="{{out}}"
    # Without a target, the page is named after the folder of the root file.
    if [ -z "$target" ]; then
        target="out/$(basename "$(cd "$(dirname "{{root}}")" && pwd)").html"
    fi
    just pplot compile "{{root}}" --html="$target"

# Compile every sample map in samples/ into out/, as JSON and as a single HTML page
samples:
    #!/usr/bin/env bash
    set -euo pipefail
    for root in samples/*/pplot.yaml; do
        name="$(basename "$(dirname "$root")")"
        just pplot compile "$root" --out="out/$name.json" --html="out/$name.html"
    done

# Write the JSON Schemas of the source files and of the compiled map into schemas/
schemas:
    just pplot schema source --out=schemas/pplot-source.schema.json
    just pplot schema map --out=schemas/pplot-map.schema.json

# ---- Development ----------------------------------------------------------

# Serve the demo page at http://localhost:5173 and rebuild on change
dev:
    #!/usr/bin/env bash
    set -euo pipefail
    # A fixed container name lets a stale server from an earlier run be removed first.
    # The port is published on this machine only, not on the local network.
    docker rm --force pplot-dev >/dev/null 2>&1 || true
    exec docker run --rm --init --name=pplot-dev -p 127.0.0.1:{{port}}:{{port}} -v "$PWD:/app" -w /app {{bun_image}} bun --watch scripts/dev-server.ts

# Build the demo as a static site in out/site: the files that GitHub Pages serves
site:
    just _bun run scripts/build-site.ts out/site

# Build the static site and serve it at http://localhost:5174/pplot/, as GitHub Pages does
site-serve: site
    #!/usr/bin/env bash
    set -euo pipefail
    docker rm --force pplot-site >/dev/null 2>&1 || true
    exec docker run --rm --init --name=pplot-site -p 127.0.0.1:5174:5174 -v "$PWD:/app" -w /app {{bun_image}} bun scripts/serve-site.ts out/site

# ---- Release --------------------------------------------------------------

# Build the Docker image of the pplot command, tagged pplot:<version> and pplot:local
image:
    docker build --build-arg=VERSION={{version}} --tag=pplot:{{version}} --tag=pplot:local .

# Build the package and make the tarball that would be published, in out/package
pack: build
    just _bun run scripts/pack.ts {{version}}

# Tag a release, for example: just release 1.2.0 (prints the publish commands, runs none)
release new_version:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! [[ "{{new_version}}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        echo "Not a version of the form X.Y.Z: {{new_version}}" >&2
        exit 1
    fi
    if [ "$(git branch --show-current)" != "main" ]; then
        echo "A release is made from the main branch." >&2
        exit 1
    fi
    if [ -n "$(git status --porcelain)" ]; then
        echo "The working tree has uncommitted changes." >&2
        exit 1
    fi
    if git rev-parse --verify --quiet "refs/tags/v{{new_version}}" >/dev/null; then
        echo "The tag v{{new_version}} exists already." >&2
        exit 1
    fi
    if [[ "{{new_version}}" == 0.* ]]; then
        echo "Note: a 0.x release publishes no ghcr.io/wlame/pplot:1 tag, which the Claude Code" >&2
        echo "plugin runs. Make the first release of the plugin's image 1.0.0." >&2
    fi
    just ci
    git tag --annotate "v{{new_version}}" --message="Release {{new_version}}"
    just pack
    echo
    echo "Tagged v{{new_version}}. Nothing was sent anywhere. To publish, run:"
    if git remote get-url origin >/dev/null 2>&1; then
        echo "  git push origin v{{new_version}}"
        if git remote get-url origin | grep --quiet "github.com" && command -v gh >/dev/null; then
            echo "  gh release create v{{new_version}} --generate-notes"
        fi
    else
        echo "  (no remote named origin is set; add one, then: git push origin v{{new_version}})"
    fi
    echo "  docker run --rm -it -v \"\$PWD:/app\" -w /app {{bun_image}} bun publish out/package/pplot-{{new_version}}.tgz"
    echo "Pushing the tag also runs .github/workflows/release.yml, which publishes the image"
    echo "ghcr.io/wlame/pplot:{{new_version}} (and the tags of its minor and major version, and latest)."
    echo "After the first image is published, make the package public once: GitHub, Packages, pplot,"
    echo "Package settings, Change visibility. A new package is private, and others cannot pull it."

# Tag the next release: just bump patch, just bump minor or just bump major
bump part:
    #!/usr/bin/env bash
    set -euo pipefail
    current="$(git describe --tags --abbrev=0 2>/dev/null || echo v0.0.0)"
    IFS=. read -r major minor patch <<< "${current#v}"
    case "{{part}}" in
        major) major=$((major + 1)); minor=0; patch=0 ;;
        minor) minor=$((minor + 1)); patch=0 ;;
        patch) patch=$((patch + 1)) ;;
        *) echo "Use patch, minor or major, not: {{part}}" >&2; exit 1 ;;
    esac
    just release "$major.$minor.$patch"

# ---- Housekeeping ---------------------------------------------------------

# Remove build and coverage output
clean:
    rm -rf packages/pplot/dist coverage out

# Print the version a build would be stamped with
version:
    @echo {{version}}
