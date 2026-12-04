import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ApiError, jsonObject } from '../../common/http.ts';
import type { PanelUser } from '../auth/auth.service.ts';
import { CurrentUser, SessionGuard } from '../auth/session.guard.ts';
import { TelegramBot } from './telegram-bot.service.ts';

@Controller('api/telegram')
@UseGuards(SessionGuard)
export class TelegramController {
  constructor(private readonly bot: TelegramBot) {}

  @Get()
  status(@CurrentUser() user: PanelUser) { return this.bot.status(user.id); }

  @Post('config')
  @HttpCode(200)
  async configure(@CurrentUser() user: PanelUser, @Req() request: Request, @Body() raw: unknown) {
    await this.bot.configure(jsonObject(request, raw).token);
    return this.bot.status(user.id);
  }

  @Post('link')
  @HttpCode(200)
  link(@CurrentUser() user: PanelUser, @Req() request: Request, @Body() raw: unknown) {
    jsonObject(request, raw);
    return this.bot.createCode(user.id);
  }

  @Post('unlink')
  @HttpCode(200)
  async unlink(@CurrentUser() user: PanelUser, @Req() request: Request, @Body() raw: unknown) {
    jsonObject(request, raw);
    await this.bot.unlink(user.id);
    return this.bot.status(user.id);
  }

  @Post('preferences/:mode')
  @HttpCode(200)
  async preferences(@CurrentUser() user: PanelUser, @Param('mode') mode: string, @Req() request: Request, @Body() raw: unknown) {
    jsonObject(request, raw);
    if (mode !== 'warnings' && mode !== 'all') throw new ApiError(400, 'Выберите режим уведомлений');
    await this.bot.changeMode(user.id, mode);
    return this.bot.status(user.id);
  }
}
