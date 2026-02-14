import { Module } from '@nestjs/common';
import { TradesController } from './trades.controller';
import { PrismaModule } from '../../database/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [TradesController],
})
export class TradesModule {}
