'use client';

import { useState, type FormEvent } from 'react';
import { errorText } from '@/shared/api/client';
import { textField } from '@/shared/api/form';
import { ErrorMessage } from '@/shared/ui/error-message';
import { DeleteResource } from '@/shared/ui/delete-resource';
import { Dialog } from '@/shared/ui/dialog';
import { ResourceCard, ResourceList } from '@/shared/ui/resource-card';
import { MonitoringThreshold } from '@/features/monitoring/threshold';
import { DockerInventory } from './docker-inventory';
import { NodeSetupDialog } from '@/features/nodes/node-setup-dialog';
import { address, gib, stamp } from '@/features/nodes/format';
import type { Check, Node } from '@/features/nodes/types';
import { nodesApi } from '@/features/nodes/api';
import { usePolling } from '@/shared/model/use-polling';
import { Button } from '@/shared/ui/button';

export default function NodesPage() {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [wizard, setWizard] = useState<{ existing: string | null } | null>(null);
  const [checked, setChecked] = useState<Check | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  usePolling(5000, async () => {
    try { setNodes((await nodesApi.list()).nodes); }
    catch (failure) { setError(errorText(failure)); }
  });

  function update(node: Node) {
    setNodes((previous) => [...previous.filter((item) => item.id !== node.id), node].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
    setSelected(node.id);
  }

  function showCheck(result: Check) { update(result.node); setChecked(result); }

  async function probe(id: string) {
    setBusy(true);
    setError('');
    try { showCheck(await nodesApi.check(id)); }
    catch (failure) {
      setError(errorText(failure));
      setChecked(null);
      nodesApi.list().then(({ nodes }) => setNodes(nodes)).catch(() => {});
    } finally { setBusy(false); }
  }

  const node = nodes.find((item) => item.id === selected);
  async function saveNode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!node) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      update((await nodesApi.update(node.id, {
        name: textField(data, 'name'), host: textField(data, 'host'), port: Number(data.get('port')),
        scheme: textField(data, 'scheme') === 'https' ? 'https' : 'http',
      })).node);
      setChecked(null);
      setEditing(null);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <>
    <main className="workspace">
      <div className="heading"><div><h1>Ноды</h1><p>Серверы, на которых Safekeep создаёт архивы.</p></div>
        <Button variant="primary" onClick={() => setWizard({ existing: null })}>Добавить ноду</Button></div>
      <ErrorMessage>{error}</ErrorMessage>
      {nodes.length ? <ResourceList>
        {nodes.map((item) => {
          const tone = item.lastError ? 'bad' : item.connected ? 'good' : 'idle';
          const status = item.connected ? 'Подключена' : item.lastError ? 'Ошибка' : item.lastSeen ? 'Нет соединения' : 'Ожидает проверки';
          return <ResourceCard key={item.id} title={item.name} status={status} tone={tone} subtitle={address(item)} pressed={selected === item.id}
            alerts={item.lastError ? [item.lastError] : []}
            onOpen={() => { setSelected(item.id); setEditing(null); setError(''); }}
            facts={[
              { label: 'Свободно', value: item.info ? `${gib(item.info.disk.availableBytes)} из ${gib(item.info.disk.totalBytes)}` : 'Пока нет' },
              { label: 'Версия', value: item.info?.version ?? 'Пока нет' },
            ]} />;
        })}
      </ResourceList> : <p className="empty">Добавьте ноду, чтобы подключить первый сервер.</p>}
    </main>
      {node && <Dialog variant="sheet" key={node.id} title="Нода" onClose={() => { setSelected(null); setEditing(null); setError(''); }}><section className="detail" aria-labelledby="detail-title">
        <div className="heading"><div><h2 id="detail-title">{node.name}</h2><p className="mono">{address(node)}</p></div>
          <div className="actions">{!node.lastSeen && <Button onClick={() => setWizard({ existing: node.id })}>Команды установки</Button>}
            <Button disabled={busy || editing === node.id} onClick={() => setEditing(node.id)}>Редактировать</Button>
            <Button variant="primary" disabled={busy} onClick={() => probe(node.id)}>Проверить подключение</Button>
            <DeleteResource key={node.id} label="Удалить ноду" name={node.name} disabled={busy}
              warning="Сначала удалите задания этой ноды. Вместе с нодой удалятся её настройки мониторинга."
              onDelete={async () => {
                await nodesApi.remove(node.id);
                setNodes((items) => items.filter((item) => item.id !== node.id));
                setSelected(null);
                setChecked(null);
              }} /></div></div>
        {node.lastError && <ErrorMessage>{node.lastError}</ErrorMessage>}
        <ErrorMessage>{error}</ErrorMessage>
        {editing === node.id && <form className="schedule-form" onSubmit={saveNode} key={node.id}>
          <label>Имя ноды<input name="name" defaultValue={node.name} maxLength={100} required /></label>
          <label>IP или домен<input name="host" defaultValue={node.host} required /></label>
          <div className="input-pair">
            <label>Порт<input name="port" type="number" min={1} max={65535} defaultValue={node.port} required /></label>
            <label>Протокол<select name="scheme" defaultValue={node.scheme}><option value="http">HTTP</option><option value="https">HTTPS</option></select></label>
          </div>
          <div className="actions"><Button variant="primary" disabled={busy}>Сохранить</Button>
            <Button type="button" disabled={busy} onClick={() => setEditing(null)}>Отмена</Button></div>
        </form>}
        {node.info && <dl className="metrics">
          <div><dt>Свободно на диске</dt><dd className="mono">{gib(node.info.disk.availableBytes)} из {gib(node.info.disk.totalBytes)}</dd></div>
          <div><dt>Время измерения</dt><dd className="mono">{stamp.format(new Date(node.info.disk.measuredAt))}{(!node.connected || Date.now() - Date.parse(node.info.disk.measuredAt) > 120_000) && ' · данные устарели'}</dd></div>
          <div><dt>Версия</dt><dd className="mono">{node.info.version}</dd></div>
          <div><dt>Идентификатор</dt><dd className="mono">{node.info.nodeId}</dd></div>
        </dl>}
        {checked?.node.id === node.id && <DockerInventory key={`${node.id}-${checked.node.lastSeen}`} check={checked} />}
        {node.info && <MonitoringThreshold key={node.id} id={node.id} kind="node" />}
      </section></Dialog>}
    {wizard && <NodeSetupDialog existing={wizard.existing} onClose={() => setWizard(null)} onCreated={update} onChecked={showCheck} />}
  </>;
}
