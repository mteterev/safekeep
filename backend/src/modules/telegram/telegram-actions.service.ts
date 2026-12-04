import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { GrammyError, InlineKeyboard, type Context } from 'grammy';
import { ApiError } from '../../common/http.ts';
import type { NotificationMode } from '#prisma-client';
import { ArchivesService } from '../archives/archives.service.ts';
import { BackupsService } from '../backups/backups.service.ts';
import { TelegramRepository } from './telegram.repository.ts';

const statusLabel: Record<string, string> = {
  pending: 'в очереди', queued: 'отправляется', running: 'выполняется', succeeded: 'архив создан',
  failed: 'ошибка', interrupted: 'прерван', cancelled: 'отменён',
};
const copyStatus: Record<string, string> = {
  pending: 'ожидает выгрузки', uploading: 'выгружается', failed: 'ошибка выгрузки',
  uploaded: 'доступна', expired: 'удалена', cancelled: 'выгрузка отменена',
};
const pageSize = 6;
const compactId = (id: string) => Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url');

function expandedId(id: string | undefined) {
  if (!id || !/^[\w-]{22}$/.test(id)) throw new ApiError(400, 'Некорректная кнопка');
  const hex = Buffer.from(id, 'base64url').toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function buttonLabel(value: string, limit = 40) {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function dateLabel(date: number, timeZone: string) {
  return new Intl.DateTimeFormat('ru', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function dumpWhere(run: { status: string; result: { local?: { status: string }; panel?: { available: boolean } | null; copies?: { name: string; status: string }[] } | null }) {
  if (run.status !== 'succeeded' || !run.result) return statusLabel[run.status] ?? run.status;
  const places = [
    run.result.local?.status === 'uploaded' ? 'нода' : '',
    run.result.panel?.available ? 'панель' : '',
    ...(run.result.copies ?? []).filter((copy) => copy.status === 'uploaded').map((copy) => copy.name),
  ].filter(Boolean);
  return places.length ? places.join(', ') : 'копий нет';
}

function pageNumber(value: string | undefined) {
  return value && /^\d{1,6}$/.test(value) ? Number(value) : 0;
}

function newRow(keyboard: InlineKeyboard) {
  return keyboard.inline_keyboard.at(-1)?.length ? keyboard.row() : keyboard;
}

function noticeLine(mode: NotificationMode | null) {
  if (mode === 'all') return 'Уведомления: успешные бэкапы и ошибки.';
  if (mode === 'warnings') return 'Уведомления: только ошибки.';
  return 'Чат ещё не привязан.';
}

export function menu(mode: NotificationMode | null = null) {
  const keyboard = new InlineKeyboard().text('Задания', 'jobs:0');
  if (mode) keyboard.row().text(mode === 'all' ? 'Уведомления: все' : 'Уведомления: только ошибки', 'prefs');
  return keyboard;
}

export function homeText(mode: NotificationMode | null) {
  return `Safekeep\n\n${noticeLine(mode)}\nОни приходят отдельными сообщениями.`;
}

export function runKeyboard(runId: string) {
  return new InlineKeyboard().text('Открыть дамп', `dump:${compactId(runId)}:0`);
}

function paging(keyboard: InlineKeyboard, action: string, page: number, more: boolean, back: { label: string; data: string }) {
  if (page > 0 || more) {
    newRow(keyboard);
    if (page > 0) keyboard.text('Назад', `${action}:${page - 1}`);
    if (more) keyboard.text('Далее', `${action}:${page + 1}`);
  }
  return newRow(keyboard).text(back.label, back.data);
}

export async function present(ctx: Context, text: string, keyboard: InlineKeyboard) {
  const extra = { reply_markup: keyboard, link_preview_options: { is_disabled: true } };
  const body = text.slice(0, 4096);
  const message = ctx.callbackQuery?.message;
  if (message && 'text' in message) {
    try {
      await ctx.editMessageText(body, extra);
      return;
    } catch (error) {
      if (error instanceof GrammyError && error.description.includes('message is not modified')) return;
    }
  }
  await ctx.reply(body, extra);
}

@Injectable()
export class TelegramActions {
  constructor(private readonly backups: BackupsService, private readonly archives: ArchivesService,
    private readonly repository: TelegramRepository) {}

  async handle(ctx: Context, data: string, userId: number) {
    const [action, target, detail, extra] = data.split(':');
    const mode = await this.repository.mode(userId, BigInt(ctx.me.id));
    if (action === 'menu') { await present(ctx, homeText(mode), menu(mode)); return; }
    if (action === 'prefs' || action === 'mode') {
      if (action === 'mode' && (target === 'warnings' || target === 'all')) await this.repository.changeMode(userId, target);
      const current = action === 'mode' && (target === 'warnings' || target === 'all') ? target : mode;
      const keys = new InlineKeyboard()
        .text(current === 'warnings' ? '✓ Только ошибки' : 'Только ошибки', 'mode:warnings')
        .text(current === 'all' ? '✓ Все результаты' : 'Все результаты', 'mode:all');
      await present(ctx, `Уведомления приходят отдельными сообщениями.\n\n${noticeLine(current)}`, newRow(keys).text('Меню', 'menu'));
      return;
    }
    if (action === 'jobs') {
      const page = pageNumber(target);
      const jobs = await this.backups.names(page * pageSize, pageSize + 1);
      const keys = new InlineKeyboard();
      for (const job of jobs.slice(0, pageSize)) keys.text(buttonLabel(job.name), `job:${compactId(job.id)}`).row();
      await present(ctx, jobs.length ? 'Задания' : 'Заданий пока нет.', paging(keys, 'jobs', page, jobs.length > pageSize, { label: 'Меню', data: 'menu' }));
      return;
    }
    if (action === 'job' || action === 'confirm' || action === 'go') {
      const jobId = expandedId(target);
      if (action === 'go') {
        const date = ctx.callbackQuery?.message?.date ?? 0;
        if (Date.now() / 1000 - date > 600) throw new ApiError(409, 'Подтверждение устарело. Откройте задание заново.');
        await this.backups.manual(jobId, expandedId(detail));
      }
      const job = await this.backups.history(jobId);
      if (action === 'confirm') {
        const keys = new InlineKeyboard().text('Подтвердить запуск', `go:${target}:${compactId(randomUUID())}`).row().text('Назад', `job:${target}`);
        await present(ctx, `Запустить «${job.name}» сейчас?`, keys);
        return;
      }
      const schedule = job.deletionMode ? 'Задание ожидает очистки.' : !job.enabled ? 'Расписание приостановлено.'
        : job.nextAt ? `Следующий запуск ${dateLabel(job.nextAt, job.timezone)}` : 'Расписание включено.';
      const queued = action === 'go' ? '\n\nЗапуск поставлен в очередь.' : '';
      const keys = new InlineKeyboard();
      if (!job.deletionMode) keys.text('Запустить сейчас', `confirm:${target}`).row();
      keys.text('Дампы', `dumps:${target}:0`);
      await present(ctx, `«${job.name}»\n${schedule}${queued}`, paging(keys, 'noop', 0, false, { label: 'К заданиям', data: 'jobs:0' }));
      return;
    }
    if (action === 'dumps') {
      const jobId = expandedId(target);
      const page = pageNumber(detail);
      const job = await this.backups.history(jobId);
      const runs = job.runs.slice(page * pageSize, (page + 1) * pageSize);
      const keys = new InlineKeyboard();
      for (const run of runs) keys.text(buttonLabel(`${dateLabel(run.createdAt, job.timezone)} · ${dumpWhere(run)}`, 64), `dump:${compactId(run.id)}:0`).row();
      const limit = job.runs.length === 30 ? '\nПоказаны последние 30 запусков.' : '';
      await present(ctx, runs.length ? `«${job.name}»\nКаждая кнопка — один дамп. После времени указано, где копия ещё есть.${limit}` : `«${job.name}»\nЗапусков пока нет.`,
        paging(keys, `dumps:${target}`, page, job.runs.length > (page + 1) * pageSize, { label: 'К заданию', data: `job:${target}` }));
      return;
    }
    if (action === 'dump' || action === 'link' || action === 'retry') {
      const runId = expandedId(target);
      const item = await this.backups.runDetails(runId);
      const jobId = compactId(item.jobId);
      if (action === 'retry') {
        await this.archives.retry(item.jobId, runId, randomUUID(), detail === 'panel' ? detail : expandedId(detail));
      }
      let link = '';
      if (action === 'link') {
        const storageId = expandedId(detail);
        const { url, expiresIn } = await this.archives.download(item.jobId, runId, storageId, extra === 'm' ? 'manifest.json' : undefined);
        if (!ctx.chat || (await this.repository.link(BigInt(ctx.me.id), BigInt(ctx.chat.id)))?.userId !== userId) return;
        const copy = item.result?.copies?.find((entry) => entry.id === storageId);
        link = `Ссылка на «${copy?.name ?? 'S3'}», ${Math.max(1, Math.floor(expiresIn / 60))} мин.\n${url}\n\n`;
      }
      const page = action === 'dump' ? pageNumber(detail) : 0;
      const keys = new InlineKeyboard();
      const allCopies = item.result?.copies ?? [];
      const copies = allCopies.slice(page * pageSize, (page + 1) * pageSize);
      for (const copy of copies) {
        const ids = `${target}:${compactId(copy.id)}`;
        if (copy.status === 'uploaded') keys.text(`Ссылка · ${buttonLabel(copy.name)}`, `link:${ids}:a`).text('Манифест', `link:${ids}:m`).row();
        if (copy.canRetry && item.result?.local?.available && !item.deletionMode) keys.text(`Повторить · ${buttonLabel(copy.name)}`, `retry:${ids}`).row();
      }
      const panel = item.result?.panel;
      if (panel?.status === 'failed' && item.result?.local?.available && !item.deletionMode) keys.text('Повторить копию на панель', `retry:${target}:panel`).row();
      if (['failed', 'interrupted'].includes(item.status) && !item.deletionMode) keys.text('Запустить ещё раз', `confirm:${jobId}`).row();
      const local = item.result?.local;
      const lines = [
        link,
        action === 'retry' ? 'Повтор выгрузки поставлен в очередь.\n' : '',
        `${statusLabel[item.status] ?? item.status}${item.error ? `\n${item.error.slice(0, 500)}` : ''}`,
        local && `На ноде — ${local.status === 'expired' ? 'удалена' : 'доступна'}. Ссылку из чата дать нельзя, файл открывается в панели.`,
        panel && `Сервер панели — ${panel.available ? 'доступна' : copyStatus[panel.status] ?? panel.status}${panel.error ? `\n${panel.error.slice(0, 220)}` : ''}`,
        ...copies.map((copy) => `${copy.name} — ${copyStatus[copy.status] ?? copy.status}${(copy.error ?? copy.retentionError) ? `\n${(copy.error ?? copy.retentionError)?.slice(0, 220)}` : ''}`),
      ].filter(Boolean);
      await present(ctx, lines.join('\n'), paging(keys, `dump:${target}`, page, allCopies.length > (page + 1) * pageSize, { label: 'К дампам', data: `dumps:${jobId}:0` }));
    }
  }
}
