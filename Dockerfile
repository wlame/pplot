# The panora command as an image: compile maps, draw sequences, print the docs and schemas.
# Nothing else is needed on the machine that runs it.
#
#   docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/wlame/panora:1 compile map/panora.yaml --html=out/map.html
#
# The base image is a build argument, so a smaller variant can be chosen without editing this file.
ARG BUN_IMAGE=oven/bun:1.4.2

FROM ${BUN_IMAGE} AS build
WORKDIR /src
COPY packages ./packages
COPY docs ./docs
COPY llms.txt ./
# One script for the command (the documents are inside it), and the viewer that --html puts
# into each page. Neither has runtime dependencies, so nothing is installed.
RUN bun build packages/panora-cli/src/cli.ts --target=bun --minify --outfile=/opt/panora/panora.js \
 && bun build packages/panora/src/define.ts --target=browser --format=esm --minify --outfile=/opt/panora/panora-viewer.js

FROM ${BUN_IMAGE}
ARG VERSION=dev
LABEL org.opencontainers.image.title="panora" \
      org.opencontainers.image.description="Zoomable maps of software systems: compile maps, draw sequence diagrams, print the docs for agents." \
      org.opencontainers.image.source="https://github.com/wlame/panora" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}"
COPY --from=build /opt/panora /opt/panora
COPY LICENSE /opt/panora/LICENSE
WORKDIR /work
ENTRYPOINT ["bun", "/opt/panora/panora.js"]
CMD ["--help"]
