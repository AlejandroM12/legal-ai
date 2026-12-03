import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './auth.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser } from './current-user.decorator';
import {
  REFRESH_COOKIE,
  clearSessionCookies,
  readCookie,
  setSessionCookies,
} from './cookies';

type Issued = Awaited<ReturnType<AuthService['register']>>;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  private get secure() {
    return this.config.get('COOKIE_SECURE') === 'true';
  }

  /**
   * La web recibe la sesión solo en cookies HttpOnly. Los clientes que no son
   * navegador (scripts, evaluación) piden el token con "x-auth-mode: bearer".
   */
  private respond(req: Request, res: Response, issued: Issued) {
    setSessionCookies(res, issued.tokens, this.secure);
    return req.headers['x-auth-mode'] === 'bearer'
      ? { user: issued.user, accessToken: issued.tokens.access }
      : { user: issued.user };
  }

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      req,
      res,
      await this.auth.register(body.email, body.password),
    );
  }

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      req,
      res,
      await this.auth.login(body.email, body.password),
    );
  }

  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return this.respond(
        req,
        res,
        await this.auth.refresh(readCookie(req, REFRESH_COOKIE)),
      );
    } catch (error) {
      clearSessionCookies(res, this.secure);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readCookie(req, REFRESH_COOKIE));
    clearSessionCookies(res, this.secure);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: { userId: string }) {
    return this.auth.me(user.userId);
  }
}
