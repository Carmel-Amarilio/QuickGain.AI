import 'dotenv/config';
import { LIQUID_200 } from './data/symbol-universes.js';
import { prismaClient as prisma } from './lib/prisma.js';

/**
 * Seed database with LIQUID_200 universe
 * This populates the symbols table with all 200 liquid stocks
 */
async function seedUniverse() {
  console.log('🌱 Seeding universe with LIQUID_200 symbols...');
  console.log(`   Total symbols to import: ${LIQUID_200.length}`);

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const symbolDef of LIQUID_200) {
    try {
      const existing = await prisma.symbol.findUnique({
        where: { symbol: symbolDef.symbol },
      });

      if (existing) {
        // Update existing symbol to ensure it's active
        await prisma.symbol.update({
          where: { id: existing.id },
          data: {
            name: symbolDef.name,
            exchange: symbolDef.exchange,
            isActive: true,
          },
        });
        updated++;
        console.log(`  ✓ Updated ${symbolDef.symbol}`);
      } else {
        // Create new symbol
        await prisma.symbol.create({
          data: {
            symbol: symbolDef.symbol,
            name: symbolDef.name,
            exchange: symbolDef.exchange,
            type: 'STOCK',
            isActive: true,
          },
        });
        created++;
        console.log(`  ✓ Created ${symbolDef.symbol}`);
      }
    } catch (error) {
      console.error(`  ✗ Failed to process ${symbolDef.symbol}:`, error);
      skipped++;
    }
  }

  console.log(`\n✅ Seeding complete:`);
  console.log(`   Created: ${created}`);
  console.log(`   Updated: ${updated}`);
  console.log(`   Skipped: ${skipped}`);
  console.log(`   Total active symbols: ${created + updated}`);

  // Verify
  const activeCount = await prisma.symbol.count({
    where: { isActive: true },
  });
  console.log(`\n📊 Database now has ${activeCount} active symbols`);
}

seedUniverse()
  .then(() => {
    console.log('✅ Done!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Seeding failed:', error);
    process.exit(1);
  });
