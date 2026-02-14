import 'dotenv/config';

/**
 * Parallel Processor Service
 *
 * Utility service for processing large arrays in parallel batches
 * with concurrency control and rate limiting.
 */

export interface BatchProcessorOptions {
  batchSize?: number; // Items per batch (default: 50)
  concurrentBatches?: number; // Number of batches to process in parallel (default: 10)
  delayBetweenBatches?: number; // Delay in ms between batch groups (default: 0)
  onBatchComplete?: (batchIndex: number, totalBatches: number) => void;
  onError?: (error: Error, item: any) => void;
}

export interface ProcessingStats {
  totalItems: number;
  successful: number;
  failed: number;
  batches: number;
  durationMs: number;
  itemsPerSecond: number;
}

export class ParallelProcessorService {
  /**
   * Process items in parallel batches
   *
   * @param items - Array of items to process
   * @param processor - Async function to process each item
   * @param options - Processing options
   * @returns Array of results (successful ones)
   */
  async processBatches<T, R>(
    items: T[],
    processor: (item: T) => Promise<R>,
    options: BatchProcessorOptions = {}
  ): Promise<{
    results: R[];
    stats: ProcessingStats;
  }> {
    const {
      batchSize = 50,
      concurrentBatches = 10,
      delayBetweenBatches = 0,
      onBatchComplete,
      onError,
    } = options;

    const startTime = Date.now();

    // Create batches
    const batches = this.createBatches(items, batchSize);
    const results: R[] = [];
    let successful = 0;
    let failed = 0;

    // Process batches in groups (concurrentBatches at a time)
    for (let i = 0; i < batches.length; i += concurrentBatches) {
      const batchGroup = batches.slice(i, i + concurrentBatches);

      // Process this group of batches in parallel
      const batchPromises = batchGroup.map(batch =>
        this.processBatch(batch, processor, onError)
      );

      const batchResults = await Promise.allSettled(batchPromises);

      // Collect results
      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(...result.value.results);
          successful += result.value.successful;
          failed += result.value.failed;
        } else {
          failed += batchSize; // Entire batch failed
        }
      }

      // Callback for progress
      if (onBatchComplete) {
        const processedBatches = Math.min(i + concurrentBatches, batches.length);
        onBatchComplete(processedBatches, batches.length);
      }

      // Delay between batch groups (if specified)
      if (delayBetweenBatches > 0 && i + concurrentBatches < batches.length) {
        await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
      }
    }

    const durationMs = Date.now() - startTime;
    const itemsPerSecond = (items.length / durationMs) * 1000;

    return {
      results,
      stats: {
        totalItems: items.length,
        successful,
        failed,
        batches: batches.length,
        durationMs,
        itemsPerSecond: parseFloat(itemsPerSecond.toFixed(2)),
      },
    };
  }

  /**
   * Process a single batch
   */
  private async processBatch<T, R>(
    batch: T[],
    processor: (item: T) => Promise<R>,
    onError?: (error: Error, item: any) => void
  ): Promise<{
    results: R[];
    successful: number;
    failed: number;
  }> {
    const results: R[] = [];
    let successful = 0;
    let failed = 0;

    // Process all items in batch in parallel
    const itemPromises = batch.map(item => processor(item));
    const settled = await Promise.allSettled(itemPromises);

    for (let i = 0; i < settled.length; i++) {
      const result = settled[i];
      if (result.status === 'fulfilled') {
        results.push(result.value);
        successful++;
      } else {
        failed++;
        if (onError) {
          onError(result.reason, batch[i]);
        }
      }
    }

    return { results, successful, failed };
  }

  /**
   * Create batches from array
   */
  private createBatches<T>(items: T[], batchSize: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < items.length; i += batchSize) {
      batches.push(items.slice(i, i + batchSize));
    }
    return batches;
  }

  /**
   * Process with rate limiting (items per second)
   */
  async processWithRateLimit<T, R>(
    items: T[],
    processor: (item: T) => Promise<R>,
    itemsPerSecond: number
  ): Promise<{
    results: R[];
    stats: ProcessingStats;
  }> {
    const delayMs = 1000 / itemsPerSecond;
    const results: R[] = [];
    let successful = 0;
    let failed = 0;
    const startTime = Date.now();

    for (const item of items) {
      try {
        const result = await processor(item);
        results.push(result);
        successful++;
      } catch (error) {
        failed++;
      }

      // Wait before next item
      if (delayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }
    }

    const durationMs = Date.now() - startTime;

    return {
      results,
      stats: {
        totalItems: items.length,
        successful,
        failed,
        batches: items.length, // Each item is a "batch"
        durationMs,
        itemsPerSecond: (items.length / durationMs) * 1000,
      },
    };
  }

  /**
   * Process with semaphore (max concurrent operations)
   */
  async processWithSemaphore<T, R>(
    items: T[],
    processor: (item: T) => Promise<R>,
    maxConcurrent: number
  ): Promise<{
    results: R[];
    stats: ProcessingStats;
  }> {
    const startTime = Date.now();
    const results: R[] = [];
    let successful = 0;
    let failed = 0;

    // Use a semaphore pattern
    const executing: Promise<void>[] = [];

    for (const item of items) {
      const promise = (async () => {
        try {
          const result = await processor(item);
          results.push(result);
          successful++;
        } catch (error) {
          failed++;
        }
      })();

      executing.push(promise);

      if (executing.length >= maxConcurrent) {
        await Promise.race(executing);
        // Remove completed promises
        executing.splice(
          0,
          executing.findIndex(p => p === promise) + 1
        );
      }
    }

    // Wait for remaining
    await Promise.all(executing);

    const durationMs = Date.now() - startTime;

    return {
      results,
      stats: {
        totalItems: items.length,
        successful,
        failed,
        batches: Math.ceil(items.length / maxConcurrent),
        durationMs,
        itemsPerSecond: (items.length / durationMs) * 1000,
      },
    };
  }

  /**
   * Map over array with concurrency control
   * Returns results in same order as input
   */
  async mapConcurrent<T, R>(
    items: T[],
    mapper: (item: T, index: number) => Promise<R>,
    concurrency: number = 10
  ): Promise<R[]> {
    const results: R[] = new Array(items.length);
    const executing = new Set<Promise<void>>();

    for (let i = 0; i < items.length; i++) {
      const index = i;
      const promise = (async () => {
        results[index] = await mapper(items[index], index);
      })().finally(() => {
        executing.delete(promise);
      });

      executing.add(promise);

      if (executing.size >= concurrency) {
        await Promise.race(executing);
      }
    }

    await Promise.all(executing);
    return results;
  }

  /**
   * Chunk array into smaller arrays
   */
  chunk<T>(array: T[], size: number): T[][] {
    return this.createBatches(array, size);
  }
}
