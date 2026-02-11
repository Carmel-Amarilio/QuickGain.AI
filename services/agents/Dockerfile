# Agents Dockerfile
FROM node:20-alpine AS base

# Install pnpm
RUN npm install -g pnpm

WORKDIR /app

# Copy workspace files
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared ./packages/shared
COPY services/agents ./services/agents

# Install dependencies
RUN pnpm install --frozen-lockfile

EXPOSE 3002

CMD ["pnpm", "--filter", "@quickgain/agents", "dev"]
