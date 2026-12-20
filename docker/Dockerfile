FROM maven:3.9.9-eclipse-temurin-17@sha256:f58d59b6273e785ac0a4477f6e9b5ba1d7731c75b906c0f7b34076f1851318cc AS validator
WORKDIR /build
COPY src/infrastructure/hermit/runner/pom.xml .
RUN --mount=type=cache,target=/root/.m2 mvn -B -q dependency:copy-dependencies -DincludeScope=runtime -DoutputDirectory=/validator/lib
COPY src/infrastructure/hermit/runner/ValidatorMain.java src/main/java/lattice/ValidatorMain.java
RUN --mount=type=cache,target=/root/.m2 mvn -B -q package && cp target/ontology-validator-1.jar /validator/

FROM eclipse-temurin:17-jre-jammy@sha256:fd8fcfc0a08450cb9989b780d5c2d4e62d10d94bb7a0624e41d5431dc09fbaf9 AS jre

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
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
ENV PATH="/opt/java/openjdk/bin:${PATH}"
COPY --from=validator /validator /opt/lattice/validator
COPY --from=build /app/dist ./dist
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/lattice
USER bun
EXPOSE 4310 4311
ENTRYPOINT ["lattice"]
CMD ["serve"]
