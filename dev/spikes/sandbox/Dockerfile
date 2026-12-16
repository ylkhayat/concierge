# Throwaway spike image: same base as the root Dockerfile, plus bubblewrap, socat, ripgrep and sandbox-runtime.
ARG NODE=26.12.1
FROM node:${NODE}-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap socat ripgrep curl ca-certificates python3 iproute2 procps openssl \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/sandbox-runtime@0.0.83
WORKDIR /spike
COPY . /spike
RUN sh /spike/pki.sh && chown -R node:node /spike
USER node
