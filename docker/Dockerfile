FROM oven/bun:1.4.4-slim AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY src/apps/web/package.json ./src/apps/web/package.json
RUN bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN bun run build

FROM oven/bun:1.4.4-slim
WORKDIR /app
ENV LATTICE_MODEL_DIR=/model LATTICE_PORT=4310 LATTICE_LISTEN_HOST=0.0.0.0
COPY --from=build /app/dist ./dist
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/lattice
USER bun
EXPOSE 4310
ENTRYPOINT ["lattice"]
CMD ["serve"]
