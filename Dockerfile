FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libcurl4 openssl \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /app

WORKDIR /app
USER node
COPY package.json package-lock.json ./
RUN npm ci && mkdir .lab-runtime
COPY lab ./lab
COPY prisma ./prisma
COPY tsconfig.json tsconfig.ui.json ./
RUN npm run build

CMD ["node", "lab/run.ts"]
