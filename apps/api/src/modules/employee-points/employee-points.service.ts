import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateEmployeePointEntry,
  EmployeePointEntryResponse,
  EmployeePointHistoryQuery,
  EmployeePointHistoryResponse,
  EmployeePointLeaderboardRow,
} from '@ohmypos/api-contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PointRecipientNotActiveKasirException } from './employee-points.exceptions';

const GIVEN_BY = { select: { id: true, name: true } } as const;

/**
 * Append-only point entries (ADR-027). No update or delete path exists: a
 * correction is a new entry, and a balance is always SUM(delta).
 */
@Injectable()
export class EmployeePointsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    giverId: string,
    dto: CreateEmployeePointEntry,
  ): Promise<EmployeePointEntryResponse> {
    // Tenant-scoped: another tenant's user is simply not found.
    const recipient = await this.prisma.user.findUnique({
      where: { id: dto.userId },
      select: { role: true, isActive: true },
    });
    if (!recipient) {
      throw new NotFoundException('Kasir tidak ditemukan.');
    }
    if (recipient.role !== 'KASIR' || !recipient.isActive) {
      throw new PointRecipientNotActiveKasirException();
    }
    return this.prisma.employeePointEntry.create({
      data: {
        userId: dto.userId,
        delta: dto.delta,
        reason: dto.reason,
        givenByUserId: giverId,
      },
      select: {
        id: true,
        userId: true,
        delta: true,
        reason: true,
        createdAt: true,
        givenBy: GIVEN_BY,
      },
    });
  }

  async leaderboard(): Promise<EmployeePointLeaderboardRow[]> {
    const [kasirs, sums] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: 'KASIR', isActive: true },
        select: { id: true, name: true, branch: { select: { name: true } } },
      }),
      this.prisma.employeePointEntry.groupBy({
        by: ['userId'],
        _sum: { delta: true },
      }),
    ]);
    const balanceOf = new Map(sums.map((s) => [s.userId, s._sum.delta ?? 0]));
    // Every active KASIR appears, with 0 when they have no entry yet.
    return kasirs
      .map((k) => ({
        userId: k.id,
        name: k.name,
        branchName: k.branch?.name ?? null,
        balance: balanceOf.get(k.id) ?? 0,
      }))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  }

  async history(
    query: EmployeePointHistoryQuery,
  ): Promise<EmployeePointHistoryResponse> {
    const { userId, page = 1, limit = 50 } = query;
    const where = { userId };
    const [data, total] = await Promise.all([
      this.prisma.employeePointEntry.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          userId: true,
          delta: true,
          reason: true,
          createdAt: true,
          givenBy: GIVEN_BY,
        },
      }),
      this.prisma.employeePointEntry.count({ where }),
    ]);
    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }
}
