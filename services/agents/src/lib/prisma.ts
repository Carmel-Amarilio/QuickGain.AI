import { PrismaClient } from '@prisma/client';

/**
 * Singleton Prisma Client
 * Prevents "too many clients" error by reusing a single connection pool
 */
let prisma: PrismaClient;

export function getPrismaClient(): PrismaClient {
  if (!prisma) {
    prisma = new PrismaClient({
      log: ['error', 'warn'],
    });

    // Handle graceful shutdown
    process.on('beforeExit', async () => {
      await prisma.$disconnect();
    });
  }

  return prisma;
}

// Export singleton instance
export const prismaClient = getPrismaClient();
