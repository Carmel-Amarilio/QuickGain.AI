import { Module } from '@nestjs/common';
import { TradesController } from './trades.controller';
import { PrismaModule } from '../../common/prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [TradesController],
})
export class TradesModule {}
