import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  ownerProvisioningTokenSchema,
  ownerRegisterSchema,
  resetPasswordSchema,
} from '@tekzow/shared';
import { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('owner/register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async ownerRegister(
    @Body(new ZodValidationPipe(ownerRegisterSchema))
    body: {
      fullName: string;
      organizationName: string;
      email: string;
      password: string;
      confirmPassword: string;
      setupToken: string;
      acceptTerms: true;
    },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.registerOwner(body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });

    this.setAuthCookies(
      res,
      result.accessToken,
      result.refreshToken,
      result.accessExpiresInSeconds,
      result.refreshExpiresAt,
    );

    const isDesktopClient = req.headers['x-client-type'] === 'desktop';
    return {
      user: result.user,
      ...(isDesktopClient
        ? {
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
            accessExpiresInSeconds: result.accessExpiresInSeconds,
          }
        : {}),
    };
  }

  @Post('owner/provisioning-token')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async createOwnerProvisioningToken(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(ownerProvisioningTokenSchema))
    body: { targetEmail?: string; sendEmail?: boolean; expiresHours?: number },
  ) {
    return this.authService.createOwnerProvisioningToken(req.user, body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('owner/login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async ownerLogin(
    @Body(new ZodValidationPipe(loginSchema))
    body: { email: string; password: string; rememberMe?: boolean },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      body,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      },
      'OWNER',
    );

    this.setAuthCookies(
      res,
      result.accessToken,
      result.refreshToken,
      result.accessExpiresInSeconds,
      result.refreshExpiresAt,
    );

    const isDesktopClient = req.headers['x-client-type'] === 'desktop';
    return {
      user: result.user,
      ...(isDesktopClient
        ? {
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
            accessExpiresInSeconds: result.accessExpiresInSeconds,
          }
        : {}),
    };
  }

  @Post('employee/login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async employeeLogin(
    @Body(new ZodValidationPipe(loginSchema))
    body: { email: string; password: string; rememberMe?: boolean },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      body,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      },
      'EMPLOYEE',
    );

    this.setAuthCookies(
      res,
      result.accessToken,
      result.refreshToken,
      result.accessExpiresInSeconds,
      result.refreshExpiresAt,
    );

    const isDesktopClient = req.headers['x-client-type'] === 'desktop';
    return {
      user: result.user,
      ...(isDesktopClient
        ? {
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
            accessExpiresInSeconds: result.accessExpiresInSeconds,
          }
        : {}),
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async login(
    @Body(new ZodValidationPipe(loginSchema))
    body: { email: string; password: string; rememberMe?: boolean; portalRole?: 'OWNER' | 'EMPLOYEE' },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(body, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });

    this.setAuthCookies(res, result.accessToken, result.refreshToken, result.accessExpiresInSeconds, result.refreshExpiresAt);

    const isDesktopClient = req.headers['x-client-type'] === 'desktop';
    return {
      user: result.user,
      ...(isDesktopClient
        ? {
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
            accessExpiresInSeconds: result.accessExpiresInSeconds,
          }
        : {}),
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() body: { refreshToken?: string } | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const token = body?.refreshToken ?? cookies?.tekzow_refresh;
    const result = await this.authService.refresh(token, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });

    this.setAuthCookies(res, result.accessToken, result.refreshToken, result.accessExpiresInSeconds, result.refreshExpiresAt);

    const isDesktopClient = req.headers['x-client-type'] === 'desktop';
    return {
      user: result.user,
      ...(isDesktopClient
        ? {
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
            accessExpiresInSeconds: result.accessExpiresInSeconds,
          }
        : {}),
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body() body: { refreshToken?: string } | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const token = body?.refreshToken ?? cookies?.tekzow_refresh;
    const authReq = req as Partial<AuthenticatedRequest>;
    const result = await this.authService.logout(token, authReq.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });

    this.clearAuthCookies(res);
    return result;
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema))
    body: { email: string; portalRole?: 'OWNER' | 'EMPLOYEE' },
    @Req() req: Request,
  ) {
    return this.authService.forgotPassword(
      body.email,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      },
      body.portalRole,
    );
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: { token: string; newPassword: string; portalRole?: 'OWNER' | 'EMPLOYEE' },
    @Req() req: Request,
  ) {
    return this.authService.resetPassword(
      body.token,
      body.newPassword,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      },
      body.portalRole,
    );
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: { currentPassword: string; newPassword: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.changePassword(
      req.user,
      body.currentPassword,
      body.newPassword,
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      },
    );
    this.clearAuthCookies(res);
    return result;
  }

  @Get('session')
  async session(@Req() req: Request) {
    const cookieToken = (req.cookies as Record<string, string | undefined> | undefined)?.tekzow_access;
    return this.authService.getOptionalSession(cookieToken);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@Req() req: AuthenticatedRequest) {
    return this.authService.getMe(req.user);
  }

  @Get('ws-token')
  @UseGuards(JwtAuthGuard)
  async wsToken(@Req() req: AuthenticatedRequest) {
    return this.authService.issueWsToken(req.user);
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  async sessions(@Req() req: AuthenticatedRequest) {
    return this.authService.listSessions(req.user);
  }

  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard)
  async revokeSession(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.revokeSession(req.user, id, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('onboarding/complete')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async completeOnboarding(@Req() req: AuthenticatedRequest) {
    return this.authService.completeOnboarding(req.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  private cookieBaseOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: process.env.COOKIE_SECURE === 'true',
      path: '/',
    };
  }

  private setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
    accessExpiresInSeconds: number,
    refreshExpiresAt: Date,
  ) {
    const base = this.cookieBaseOptions();
    res.cookie('tekzow_access', accessToken, {
      ...base,
      maxAge: accessExpiresInSeconds * 1000,
    });
    res.cookie('tekzow_refresh', refreshToken, {
      ...base,
      expires: refreshExpiresAt,
    });
  }

  private clearAuthCookies(res: Response) {
    const base = this.cookieBaseOptions();
    res.clearCookie('tekzow_access', base);
    res.clearCookie('tekzow_refresh', base);
  }
}
