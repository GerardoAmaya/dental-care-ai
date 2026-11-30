import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { loginRequestSchema, type SessionUser } from '@dental/shared';
import type { Request, Response } from 'express';
import { ACCESS_COOKIE, REFRESH_COOKIE, readCookie } from '../common/cookies.js';
import { RateLimit } from '../common/rate-limit.js';
import { Public, Session, type SessionContext } from '../common/session.js';
import { parseInput } from '../common/validation.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { AuthService, type IssuedTokens } from './auth.service.js';
import { ACCESS_TTL_SECONDS, REFRESH_TTL_SECONDS, TokenService } from './token.service.js';

// Las dos cookies son HttpOnly y SameSite=Strict. La del refresh solo viaja a
// las rutas de autenticación (docs/adr/0005).
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 5, windowMs: 60_000, by: 'ip+email', perIpLimit: 30 })
  async login(@Body() body: unknown, @Res({ passthrough: true }) response: Response): Promise<SessionUser> {
    const input = parseInput(loginRequestSchema, body);
    return this.startSession(response, await this.auth.login(input.email, input.password));
  }

  @Post('demo')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 10, windowMs: 60_000, by: 'ip' })
  async demo(@Res({ passthrough: true }) response: Response): Promise<SessionUser> {
    return this.startSession(response, await this.auth.demo());
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ limit: 30, windowMs: 60_000, by: 'ip' })
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    try {
      this.setCookies(response, await this.auth.refresh(readCookie(request.headers.cookie, REFRESH_COOKIE)));
    } catch (error) {
      this.clearCookies(response);
      throw error;
    }
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.auth.logout(readCookie(request.headers.cookie, REFRESH_COOKIE));
    this.clearCookies(response);
  }

  @Get('me')
  me(@Session() session: SessionContext): Promise<SessionUser> {
    return this.auth.me(session);
  }

  private async startSession(response: Response, tokens: IssuedTokens): Promise<SessionUser> {
    this.setCookies(response, tokens);
    const session = await this.tokens.verifyAccess(tokens.access);
    if (!session) throw new Error('Token recién emitido inválido');
    return this.auth.me(session);
  }

  private setCookies(response: Response, tokens: IssuedTokens): void {
    const base = { httpOnly: true, secure: this.config.auth.cookieSecure, sameSite: 'strict' as const };
    response.cookie(ACCESS_COOKIE, tokens.access, { ...base, path: '/', maxAge: ACCESS_TTL_SECONDS * 1000 });
    response.cookie(REFRESH_COOKIE, tokens.refresh, {
      ...base,
      path: this.config.auth.refreshCookiePath,
      maxAge: REFRESH_TTL_SECONDS * 1000,
    });
    response.setHeader('Cache-Control', 'no-store');
  }

  private clearCookies(response: Response): void {
    const base = { httpOnly: true, secure: this.config.auth.cookieSecure, sameSite: 'strict' as const };
    response.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
    response.clearCookie(REFRESH_COOKIE, { ...base, path: this.config.auth.refreshCookiePath });
  }
}
