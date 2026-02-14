import { Module } from '@nestjs/common';
import { PositionsController } from './positions.controller';
import { PrismaModule } from '../../database/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [PositionsController],
})
export class PositionsModule {}
