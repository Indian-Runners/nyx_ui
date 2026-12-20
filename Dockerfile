# The builder keeps the full bullseye image: npm ci and the Vue build need the
# buildpack-deps toolchain (compilers for the native modules behind sass...).
FROM node:22-bullseye AS base

FROM base AS builder
COPY package.json package-lock.json /etc/build/
WORKDIR /etc/build
RUN npm ci
COPY . /etc/build
# Le chemin public est fige a la construction (les URL des fichiers sont ecrites dans index.html).
ARG PUBLIC_PATH=/
ENV VUE_APP_PUBLIC_PATH=$PUBLIC_PATH
RUN npm run build


# The runtime only runs express.static: node and the single production dependency,
# not the 1.2 GB toolchain the builder sat on. The console is ~28 MB of this image.
FROM node:22-slim AS runtime
WORKDIR /etc/opt
RUN echo '{"name":"nyx_ui_runtime","dependencies":{"express":"4.21.2"}}' > package.json
RUN npm install --production
COPY --from=builder /etc/build/dist /etc/opt/nyx_ui
COPY ./start.sh /etc/opt/start.sh
COPY ./app.js /etc/opt/app.js
CMD /etc/opt/start.sh