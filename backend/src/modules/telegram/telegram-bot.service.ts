import { Injectable, type OnApplicationBootstrap, type BeforeApplicationShutdown } from '@nestjs/common';
import { Api, Bot, GrammyError, InlineKeyboard } from 'grammy';
import { ApiError } from '../../common/http.ts';
import type { NotificationMode } from '#prisma-client';
import { NotificationsService } from '../notifications/notifications.service.ts';
import { homeText, menu, present, runKeyboard, TelegramActions } from './telegram-actions.service.ts';
import { TelegramRepository } from './telegram.repository.ts';

@Injectable()
export class TelegramBot implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private bot?: Bot;
  private timer?: ReturnType<typeof setInterval>;
  private state: 'disabled' | 'connecting' | 'online' | 'error' = 'disabled';
  private changing = false;
  private resuming = false;
  private stopping = false;
  private delivering = false;

  constructor(private readonly repository: TelegramRepository, private readonly actions: TelegramActions,
    private readonly notifications: NotificationsService) {}

  onApplicationBootstrap() {
    void this.resume();
    this.timer = setInterval(() => {
      if (!this.changing && !this.bot?.isRunning()) void this.resume();
      const bot = this.bot;
      if (bot && this.state === 'online' && !this.delivering && !this.changing) {
        this.delivering = true;
        void this.deliver(bot).catch(() => console.error('Telegram delivery stopped')).finally(() => { this.delivering = false; });
      }
    }, 10_000);
    this.timer.unref();
  }

  async beforeApplicationShutdown() {
    this.stopping = true;
    clearInterval(this.timer);
    const current = this.bot;
    this.bot = undefined;
    if (current?.isRunning()) await current.stop().catch(() => {});
  }

  async status(userId: number) {
    const config = await this.repository.config();
    return { username: config?.username ?? null, state: this.state, mode: config ? await this.repository.mode(userId, config.botId) : null };
  }

  async createCode(userId: number) {
    const config = await this.repository.config();
    if (!config) throw new ApiError(409, 'Сначала настройте бота');
    return this.repository.createCode(userId, config);
  }

  unlink(userId: number) { return this.repository.unlink(userId); }

  async changeMode(userId: number, mode: NotificationMode) {
    if (!await this.repository.changeMode(userId, mode)) throw new ApiError(409, 'Сначала привяжите Telegram');
  }

  async configure(token: unknown) {
    if (typeof token !== 'string' || !/^\d{5,16}:[\w-]{20,100}$/.test(token)) throw new ApiError(400, 'Укажите токен, выданный BotFather');
    if (this.changing) throw new ApiError(409, 'Панель уже проверяет другой токен');
    this.changing = true;
    try {
      const candidate = this.client(token);
      const info = await new Api(token, { timeoutSeconds: 10 }).getMe().catch(() => {
        throw new ApiError(502, 'Telegram не подтвердил токен. Проверьте токен и доступ панели к Telegram');
      });
      if (!info.is_bot || !info.username || !/^[\w]{5,32}$/.test(info.username)) throw new ApiError(502, 'Telegram вернул некорректные данные бота');
      candidate.botInfo = info;
      const previous = this.bot;
      this.bot = undefined;
      if (previous?.isRunning()) await previous.stop().catch(() => {});
      await this.repository.save(BigInt(info.id), info.username, token);
      this.start(candidate);
    } finally { this.changing = false; }
  }

  private client(token: string) {
    return new Bot(token, { client: { timeoutSeconds: 30 } });
  }

  private async resume() {
    if (this.resuming || this.changing || this.stopping) return;
    this.resuming = true;
    try {
      const token = await this.repository.token();
      if (token && !this.changing && !this.stopping) this.start(this.client(token));
    } catch { this.state = 'error'; }
    finally { this.resuming = false; }
  }

  private start(bot: Bot) {
    this.bot = bot;
    this.state = 'connecting';
    bot.catch(() => console.error('Telegram update failed'));
    bot.use(async (ctx, next) => { if (ctx.chat?.type === 'private' && this.bot === bot) await next(); });
    bot.command('start', async (ctx) => {
      const botId = BigInt(bot.botInfo.id);
      const chatId = BigInt(ctx.chat.id);
      if (ctx.match && !await this.repository.bind(botId, chatId, ctx.match.trim())) {
        await ctx.reply('Код недействителен, уже использован или чат связан с другой учётной записью. Получите новый код в панели.');
        return;
      }
      const linked = await this.repository.link(botId, chatId);
      if (!linked) {
        await ctx.reply('Откройте раздел «Telegram» в панели Safekeep и получите одноразовый код привязки.');
        return;
      }
      await ctx.reply(homeText(linked.mode), { reply_markup: menu(linked.mode), link_preview_options: { is_disabled: true } });
    });
    bot.on('callback_query:data', async (ctx) => {
      await ctx.answerCallbackQuery();
      const chatId = ctx.chat?.id;
      const link = chatId === undefined ? undefined : await this.repository.link(BigInt(bot.botInfo.id), BigInt(chatId));
      if (!link) { await ctx.reply('Привяжите этот чат через раздел «Telegram» в панели.'); return; }
      try { await this.actions.handle(ctx, ctx.callbackQuery.data, link.userId); }
      catch (error) {
        const text = error instanceof ApiError ? error.message : 'Действие не удалось. Повторите попытку.';
        await present(ctx, text, new InlineKeyboard().text('Меню', 'menu')).catch(() => {});
      }
    });
    void bot.start({ timeout: 20, allowed_updates: ['message', 'callback_query'], onStart: async () => {
      if (this.bot !== bot) return;
      await bot.api.setMyCommands([{ command: 'start', description: 'Открыть меню' }]).catch(() => {});
      await bot.api.setChatMenuButton({ menu_button: { type: 'commands' } }).catch(() => {});
      this.state = 'online';
    } }).catch(() => {
      if (this.bot === bot) { this.state = 'error'; this.bot = undefined; console.error('Telegram polling interrupted'); }
    });
  }

  private async deliver(bot: Bot) {
    const api = new Api(bot.token, { timeoutSeconds: 8 });
    for (const item of await this.notifications.due(BigInt(bot.botInfo.id))) {
      if (this.bot !== bot || this.changing) return;
      const link = await this.repository.link(BigInt(bot.botInfo.id), item.chatId);
      if (!link || link.userId !== item.userId || (link.mode === 'warnings' && item.kind === 'success')) continue;
      try {
        const runId = await this.notifications.runIdForEvent(item.eventId);
        await api.sendMessage(Number(item.chatId), item.text, { link_preview_options: { is_disabled: true },
          reply_markup: runId ? runKeyboard(runId) : undefined });
        await this.notifications.finish(item);
      } catch (error) {
        const terminal = error instanceof GrammyError && [400, 403].includes(error.error_code);
        const seconds = error instanceof GrammyError ? error.parameters.retry_after : undefined;
        await this.notifications.finish(item, terminal ? undefined : (seconds ?? Math.min(3600, 15 * 2 ** item.attempts)) * 1000);
        if (seconds !== undefined) return;
      }
    }
  }
}
