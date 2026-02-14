# Backend Dockerfile
FROM node:20-alpine AS base

# Install OpenSSL 3.x for Prisma compatibility
RUN apk add --no-cache openssl3 libssl3

# Install pnpm
RUN npm install -g pnpm

WORKDIR /app

# Copy workspace files
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared ./packages/shared
COPY apps/backend ./apps/backend

# Install dependencies
RUN pnpm install --frozen-lockfile

# Generate Prisma client
WORKDIR /app/apps/backend
RUN pnpm db:generate

WORKDIR /app

EXPOSE 8081

CMD ["pnpm", "--filter", "@quickgain/backend", "dev"]
