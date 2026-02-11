import { Redis } from 'ioredis';

let redisConnection: Redis | null = null;

export async function getRedisConnection(): Promise<Redis> {
  if (!redisConnection) {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    redisConnection = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });

    redisConnection.on('connect', () => {
      console.log('✅ Redis connected');
    });

    redisConnection.on('error', (err: Error) => {
      console.error('❌ Redis connection error:', err);
    });
  }

  return redisConnection;
}
