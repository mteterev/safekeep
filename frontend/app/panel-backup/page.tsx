import { MonitoringThreshold } from '@/features/monitoring/threshold';

export default function PanelBackupPage() {
  return <main className="workspace">
    <div className="heading"><h1>Резервная копия панели</h1></div>
    <section className="detail">
      <p>Панель подготовит согласованную копию SQLite с настройками, заданиями, историей и зашифрованными реквизитами.</p>
      <p>Для восстановления потребуются SQLite и исходный ключ шифрования. Сохрани ключ отдельно. Архивы баз хранятся отдельно от этого снимка.</p>
      <div className="actions"><a className="button-link" href="/api/panel-backup" download>Скачать SQLite</a></div>
      <MonitoringThreshold kind="panel" id="panel" />
    </section>
  </main>;
}
