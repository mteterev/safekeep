import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiError, jsonObject } from '../../common/http.ts';
import { AuthService, sessionCookie, type PanelUser } from './auth.service.ts';
import { cookieToken, CurrentUser, SessionGuard } from './session.guard.ts';

@Controller('api')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('setup')
  async setupStatus() { return { required: await this.auth.needsSetup() }; }

  @Post('setup')
  async setup(@Req() request: Request, @Body() raw: unknown, @Res({ passthrough: true }) response: Response) {
    const { user, token } = await this.auth.setup(jsonObject(request, raw));
    response.setHeader('Set-Cookie', sessionCookie(token, request.secure));
    return { user };
  }

  @Post('session')
  @HttpCode(200)
  async login(@Req() request: Request, @Body() raw: unknown, @Res({ passthrough: true }) response: Response) {
    const token = await this.auth.signIn(jsonObject(request, raw), cookieToken(request));
    response.setHeader('Set-Cookie', sessionCookie(token, request.secure));
    return { ok: true };
  }

  @Get('session')
  @UseGuards(SessionGuard)
  session(@CurrentUser() user: PanelUser) { return { user }; }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(@Req() request: Request, @Body() raw: unknown, @Res({ passthrough: true }) response: Response) {
    jsonObject(request, raw);
    await this.auth.signOut(cookieToken(request));
    response.setHeader('Set-Cookie', sessionCookie('', request.secure));
    return { ok: true };
  }
}

@Controller('api/admins')
@UseGuards(SessionGuard)
export class AdminsController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async list() { return { admins: await this.auth.list() }; }

  @Post()
  async add(@Req() request: Request, @Body() raw: unknown) { return { admin: await this.auth.create(jsonObject(request, raw)) }; }

  @Patch(':id')
  async password(@Param('id') id: string, @CurrentUser() actor: PanelUser, @Req() request: Request, @Body() raw: unknown) {
    return { admin: await this.auth.changePassword(accountId(id), jsonObject(request, raw), actor.id, cookieToken(request)) };
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(@Param('id') id: string) { return { admin: await this.auth.remove(accountId(id)) }; }
}

function accountId(value: string) {
  if (!/^[1-9]\d{0,8}$/.test(value)) throw new ApiError(404, 'Администратор не найден');
  return Number(value);
}
