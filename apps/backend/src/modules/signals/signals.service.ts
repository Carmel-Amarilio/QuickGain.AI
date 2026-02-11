import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class SignalsService {
  constructor(private prisma: PrismaService) {}

  async getCandidateSignals(hours: number) {
    const since = new Date();
    since.setHours(since.getHours() - hours);

    return this.prisma.candidateSignal.findMany({
      where: {
        timestamp: {
          gte: since,
        },
      },
      include: {
        symbol: true,
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: 100,
    });
  }

  async getAgentDecisions(hours: number) {
    const since = new Date();
    since.setHours(since.getHours() - hours);

    return this.prisma.agentDecision.findMany({
      where: {
        timestamp: {
          gte: since,
        },
      },
      include: {
        symbol: true,
        candidateSignal: true,
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: 100,
    });
  }
}
