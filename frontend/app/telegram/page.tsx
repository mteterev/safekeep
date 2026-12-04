'use client';

import type { Settings } from '@/features/telegram/api';
import { useTelegramSettings } from './use-telegram-settings';
import { Button } from '@/shared/ui/button';

const states: Record<Settings['state'], string> = { disabled: 'Требуется настройка', connecting: 'Подключается', online: 'Подключён', error: 'Ошибка подключения' };

export default function TelegramPage() {
  const { settings, code, busy, editToken, setEditToken, error, notice, saveToken, saveMode, unlink, createLink } = useTelegramSettings();
  return <main className="workspace">
      <div className="heading"><div><h1>Telegram</h1><p>Личный чат с ботом: задания, дампы, ссылки и запуск. Отдельная страница внутри Telegram не используется.</p></div>
      {settings && <span className="state-label" data-state={settings.state}>{states[settings.state]}</span>}</div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {settings ? <div className="settings-stack">
      <section className="settings-pane" aria-labelledby="bot-title">
        <div><h2 id="bot-title">Бот панели</h2><p>Один бот для всех администраторов.</p></div>
        <div>
          {settings.username && <div className="settings-summary"><a href={`https://t.me/${settings.username}`} target="_blank" rel="noreferrer">@{settings.username}</a>
            {!editToken && <Button type="button" onClick={() => setEditToken(true)}>Заменить токен</Button>}</div>}
          {(!settings.username || editToken) && <form onSubmit={saveToken}>
            <label>Токен BotFather<input name="token" type="password" autoComplete="off" required maxLength={120} /></label>
            <div className="actions"><Button variant="primary" disabled={busy}>Проверить и сохранить</Button>
              {editToken && <Button type="button" disabled={busy} onClick={() => setEditToken(false)}>Отмена</Button>}</div>
          </form>}
        </div>
      </section>
      {settings.username && <section className="settings-pane" aria-labelledby="link-title">
        <div><h2 id="link-title">Личный чат</h2><p>Привязка относится к вашей учётной записи.</p></div>
        <div>
          {settings.mode ? <div className="settings-summary"><p className="good">Telegram привязан</p>
            <Button disabled={busy} onClick={unlink}>Отвязать Telegram</Button></div> : <>
            <Button variant={code ? 'default' : 'primary'} disabled={busy} onClick={createLink}>{code ? 'Обновить код' : 'Получить код привязки'}</Button>
            {code && <div className="link-code"><p>Откройте бота и нажмите «Запустить». Код одноразовый и действует 10 минут.</p>
              <a className="button-link" href={code.url} target="_blank" rel="noreferrer">Открыть Telegram</a>
              <label>Команда для личного чата<input className="mono" value={`/start ${code.code}`} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
            </div>}
          </>}
        </div>
      </section>}
      {settings.mode && <section className="settings-pane" aria-labelledby="notifications-title">
        <div><h2 id="notifications-title">Уведомления</h2><p>Выберите, какие события получать в личном чате.</p></div>
        <form onSubmit={saveMode}>
          <label>Режим уведомлений<select name="mode" key={settings.mode} defaultValue={settings.mode}>
            <option value="warnings">Только ошибки и предупреждения</option><option value="all">Все результаты и предупреждения</option>
          </select></label>
          <Button variant="primary" disabled={busy}>Сохранить режим</Button>
        </form>
      </section>}
    </div> : !error && <p className="empty" role="status">Загружаем настройки…</p>}
  </main>;
}
