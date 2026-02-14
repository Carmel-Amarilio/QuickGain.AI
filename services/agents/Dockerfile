# Agents Dockerfile
FROM node:20-alpine AS base

# Install OpenSSL 3.x for Prisma compatibility
RUN apk add --no-cache openssl3 libssl3

# Install pnpm
RUN npm install -g pnpm

WORKDIR /app

# Copy workspace files
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared ./packages/shared
COPY apps/backend/prisma ./apps/backend/prisma
COPY apps/backend/package.json ./apps/backend/package.json
COPY services/agents ./services/agents

# Install dependencies
RUN pnpm install --frozen-lockfile

# Generate Prisma client from backend schema
WORKDIR /app/apps/backend
RUN npx prisma generate

WORKDIR /app

EXPOSE 3002

CMD ["pnpm", "--filter", "@quickgain/agents", "dev"]
