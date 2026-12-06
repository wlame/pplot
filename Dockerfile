# The pplot command as an image: compile maps, draw sequences, print the docs and schemas.
# Nothing else is needed on the machine that runs it.
#
#   docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/wlame/pplot:1 compile map/pplot.yaml --html=out/map.html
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
RUN bun build packages/pplot-cli/src/cli.ts --target=bun --minify --outfile=/opt/pplot/pplot.js \
 && bun build packages/pplot/src/define.ts --target=browser --format=esm --minify --outfile=/opt/pplot/pplot-viewer.js

FROM ${BUN_IMAGE}
ARG VERSION=dev
LABEL org.opencontainers.image.title="pplot" \
      org.opencontainers.image.description="Zoomable maps of software systems: compile maps, draw sequence diagrams, print the docs for agents." \
      org.opencontainers.image.source="https://github.com/wlame/pplot" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}"
COPY --from=build /opt/pplot /opt/pplot
COPY LICENSE /opt/pplot/LICENSE
WORKDIR /work
ENTRYPOINT ["bun", "/opt/pplot/pplot.js"]
CMD ["--help"]
