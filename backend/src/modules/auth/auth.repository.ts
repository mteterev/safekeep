import { Injectable } from '@nestjs/common';
import { Prisma } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';

const publicUser = { id: true, login: true } as const;

@Injectable()
export class AuthRepository {
  constructor(private readonly db: PrismaService) {}

  count() { return this.db.user.count(); }
  list() { return this.db.user.findMany({ select: publicUser, orderBy: [{ login: 'asc' }, { id: 'asc' }] }); }
  byLogin(login: string) { return this.db.user.findUnique({ where: { login } }); }

  createFirst(login: string, passwordHash: string, tokenHash: string, expiresAt: Date) {
    return this.db.$transaction(async (tx) => {
      const count = await tx.$executeRaw`INSERT INTO users (login, password_hash)
        SELECT ${login}, ${passwordHash} WHERE NOT EXISTS (SELECT 1 FROM users)`;
      if (!count) return null;
      const user = await tx.user.findUniqueOrThrow({ where: { login }, select: publicUser });
      await tx.session.create({ data: { userId: user.id, tokenHash, expiresAt } });
      return user;
    });
  }

  async create(login: string, passwordHash: string) {
    try { return await this.db.user.create({ data: { login, passwordHash }, select: publicUser }); }
    catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
      throw error;
    }
  }

  async saveSession(userId: number, tokenHash: string, expiresAt: Date, previous?: string) {
    await this.db.$transaction([
      this.db.session.deleteMany({ where: { OR: [{ expiresAt: { lte: new Date() } }, ...(previous ? [{ tokenHash: previous }] : [])] } }),
      this.db.session.create({ data: { userId, tokenHash, expiresAt } }),
    ]);
  }

  async sessionUser(tokenHash: string) {
    const session = await this.db.session.findFirst({ where: { tokenHash, expiresAt: { gt: new Date() } }, select: { user: { select: publicUser } } });
    return session?.user ?? null;
  }

  revoke(tokenHash: string) { return this.db.session.deleteMany({ where: { tokenHash } }); }

  async replacePassword(id: number, passwordHash: string, keepToken?: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.user.update({ where: { id }, data: { passwordHash }, select: publicUser });
        await tx.session.deleteMany({ where: { userId: id, ...(keepToken ? { NOT: { tokenHash: keepToken } } : {}) } });
        return user;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return null;
      throw error;
    }
  }

  remove(id: number) {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id }, select: publicUser });
      if (!user) return null;
      const removed = await tx.$executeRaw`DELETE FROM users WHERE id = ${id} AND (SELECT COUNT(*) FROM users) > 1`;
      return removed ? user : 'last' as const;
    });
  }
}
