import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { REFRESH_TTL_SECONDS } from './cookies';

export interface SessionTokens {
  access: string;
  refresh: string;
  csrf: string;
}

const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

// Hash válido contra el que se compara cuando el usuario no existe, para que
// "no existe" y "clave incorrecta" tarden lo mismo.
const DUMMY_HASH = bcrypt.hashSync('no-such-user', 10);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  async register(email: string, password: string) {
    const existing = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (existing) throw new ConflictException('El email ya está registrado');
    const user = await this.prisma.user.create({
      data: {
        email: email.toLowerCase(),
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    await this.audit.log(user.id, 'register', 'user', user.id);
    return this.issue(user.id, user.email, user.createdAt);
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    const valid = await bcrypt.compare(
      password,
      user?.passwordHash ?? DUMMY_HASH,
    );
    if (!user || !valid) {
      throw new UnauthorizedException('Credenciales inválidas');
    }
    await this.audit.log(user.id, 'login', 'user', user.id);
    return this.issue(user.id, user.email, user.createdAt);
  }

  /**
   * Rota el token de renovación. Si llega uno ya usado, alguien lo copió:
   * se cierran todas las sesiones del usuario.
   */
  async refresh(rawToken: string | undefined) {
    if (!rawToken) throw new UnauthorizedException();
    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash: hash(rawToken) },
      include: { user: true },
    });
    if (!session) throw new UnauthorizedException();
    if (session.revokedAt) {
      await this.revokeAll(session.userId);
      await this.audit.log(
        session.userId,
        'refresh_reuse_detected',
        'user',
        session.userId,
      );
      throw new UnauthorizedException();
    }
    if (session.expiresAt < new Date()) throw new UnauthorizedException();
    const claimed = await this.prisma.refreshSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) throw new UnauthorizedException();
    return this.issue(
      session.userId,
      session.user.email,
      session.user.createdAt,
    );
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return;
    await this.prisma.refreshSession.updateMany({
      where: { tokenHash: hash(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAll(userId: string) {
    await this.prisma.refreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    return {
      id: user.id,
      email: user.email,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private async issue(id: string, email: string, createdAt: Date) {
    const refresh = randomBytes(32).toString('base64url');
    await this.prisma.refreshSession.create({
      data: {
        userId: id,
        tokenHash: hash(refresh),
        expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      },
    });
    // Limpieza oportunista de sesiones vencidas de este usuario.
    await this.prisma.refreshSession.deleteMany({
      where: { userId: id, expiresAt: { lt: new Date() } },
    });
    const tokens: SessionTokens = {
      access: this.jwt.sign({ sub: id, email }),
      refresh,
      csrf: randomBytes(24).toString('base64url'),
    };
    return {
      tokens,
      user: { id, email, createdAt: createdAt.toISOString() },
    };
  }
}
