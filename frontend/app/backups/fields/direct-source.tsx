'use client';

import { useState } from 'react';
import { engines, type Engine } from '@/features/backups/model/format';
import { SshSourceFields } from './ssh-source';
import { S3SourceFields } from './s3-source';

export function DirectSourceFields({ engine, active, ssh, onSourceChange }: { engine: Engine | 's3'; active: boolean; ssh: boolean; onSourceChange: () => void }) {
  const [tls, setTls] = useState('disable');
  const supportsTls = !ssh || engine === 'postgres' || engine === 'mysql';

  return <fieldset className="job-source-fields" disabled={!active} hidden={!active}>
    <SshSourceFields enabled={ssh} onSourceChange={onSourceChange} />
    {ssh && <h3>Подключение к базе данных</h3>}
    {engine === 's3' ? <S3SourceFields /> : <>
    <div className="form-row">
      <label>Адрес БД<input name="host" placeholder={ssh ? '127.0.0.1' : 'db.example.org'} maxLength={253} required spellCheck={false} /></label>
      <label>Порт БД<input key={engine} name="port" type="number" defaultValue={engines[engine].port} min={1} max={65535} required /></label>
    </div>
    {ssh && <p className="job-field-note">Укажи адрес БД, доступный с SSH-сервера. Если база слушает localhost на том же сервере, укажи 127.0.0.1.</p>}
    <DatabaseCredentials key={engine} engine={engine} />
    {supportsTls ? <label>TLS для БД<select name="ssl" value={tls} onChange={(event) => setTls(event.target.value)}><option value="disable">Без TLS</option><option value="require">Требовать TLS</option></select></label>
      : <><input type="hidden" name="ssl" value="disable" /><p className="job-field-note">TLS к этой БД через SSH-туннель пока недоступен.</p></>}
    </>}
  </fieldset>;
}

export function DatabaseCredentials({ engine }: { engine: Engine }) {
  const vectors = engine === 'qdrant' || engine === 'chroma';
  return <>
    {engine !== 'qdrant' && <label>База данных<input name="database" defaultValue={engine === 'chroma' ? 'default_database' : ''} required /></label>}
    {vectors ? <>
      {engine === 'chroma' && <label>Тенант Chroma<input name="tenant" defaultValue="default_tenant" required /></label>}
      <label>Коллекция<input key={engine} name="collection" required /></label>
      <label>{engine === 'qdrant' ? 'API-ключ Qdrant' : 'Токен Chroma'}<input key={engine} name="apiKey" type="password" autoComplete="off" /></label>
    </> : <>
      <div className="input-pair">
        <label>Пользователь БД<input key={engine} name="user" required={engine !== 'mongodb'} /></label>
        <label>Пароль БД<input key={engine} name="password" type="password" autoComplete="new-password" required={engine !== 'mongodb'} /></label>
      </div>
      {engine === 'mongodb' && <label>База аутентификации MongoDB<input name="authDatabase" defaultValue="admin" /></label>}
    </>}
  </>;
}
