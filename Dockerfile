# Stage 1: install deps (including dev) and build TypeScript
FROM node:20-alpine AS builder

# Native modules (e.g. better-sqlite3) need build tools on Alpine
RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY package.json ./
RUN npm install

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Stage 2: production image with only runtime deps and dist
FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY --from=builder /app/dist ./dist

RUN mkdir -p /data

CMD ["node", "dist/index.js"]
