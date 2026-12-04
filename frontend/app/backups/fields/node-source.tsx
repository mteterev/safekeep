'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { nodesApi } from '@/features/nodes/api';
import { NodeSetupDialog } from '@/features/nodes/node-setup-dialog';
import type { Check, Node } from '@/features/nodes/types';
import { errorText } from '@/shared/api/client';
import { ErrorMessage } from '@/shared/ui/error-message';
import { DatabaseCredentials } from './direct-source';
import { engines, type Engine } from '@/features/backups/model/format';
import { S3SourceFields } from './s3-source';
import { Button } from '@/shared/ui/button';

type Inventory = { nodeId: string; result?: Check; error?: string };

export function NodeSourceFields({ engine, active, sourceSelect, onReady, onNodeName, onEdit }: {
  engine: Engine | 's3' | 'custom'; active: boolean; sourceSelect: React.ReactNode; onReady: (ready: boolean) => void; onNodeName: (name: string | null) => void; onEdit: () => void;
}) {
  const [nodes, setNodes] = useState<Node[] | null>(null);
  const [listError, setListError] = useState('');
  const [listAttempt, reloadNodes] = useState(0);
  const [nodeId, setNodeId] = useState('');
  const [containerName, setContainer] = useState('');
  const useExec = engine === 'custom';
  const s3 = engine === 's3';
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    if (!active) return;
    let current = true;
    nodesApi.list().then(({ nodes }) => { if (current) { setNodes(nodes); setListError(''); } })
      .catch((failure) => { if (current) setListError(errorText(failure)); });
    return () => { current = false; };
  }, [active, listAttempt]);

  useEffect(() => {
    if (!active || !nodeId || inventory?.nodeId === nodeId) return;
    let current = true;
    nodesApi.check(nodeId).then((result) => { if (current) setInventory({ nodeId, result }); })
      .catch((failure) => { if (current) setInventory({ nodeId, error: errorText(failure) }); });
    return () => { current = false; };
  }, [active, nodeId, inventory]);

  const selectedNode = nodes?.find((node) => node.id === nodeId);
  const currentInventory = inventory?.nodeId === nodeId ? inventory : null;
  const check = currentInventory?.result;
  const containers = check?.containers.filter((item) => item.state === 'running' && (!useExec || item.customExec)) ?? [];
  const container = containers.find((item) => item.name === containerName);
  const supported = Boolean(check?.node.info?.features?.includes(useExec ? 'docker-exec:custom' : `db:${engine}`));
  const ready = active && supported && (s3 || Boolean(container));
  const nodeName = check?.node.name ?? selectedNode?.name ?? null;

  useEffect(() => { onReady(ready); }, [onReady, ready]);
  useEffect(() => { onNodeName(nodeName); }, [onNodeName, nodeName]);

  function upsertNode(node: Node) {
    setNodes((previous) => [...(previous ?? []).filter((item) => item.id !== node.id), node].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
  }

  function onNodeChecked(result: Check) {
    upsertNode(result.node);
    setNodeId(result.node.id);
    setContainer('');
    setInventory({ nodeId: result.node.id, result });
    onEdit();
  }

  return <>
    <fieldset className="job-source-fields" disabled={!active} hidden={!active}>
      <div className="job-node-choice">
        <label>Нода<select name="nodeId" required value={nodeId} onChange={(event) => { setNodeId(event.target.value); setContainer(''); setInventory(null); }}>
          <option value="">{nodes || listError ? 'Выберите ноду' : 'Загружаем ноды…'}</option>
          {nodes?.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}
        </select></label>
        <Button type="button" onClick={() => setWizardOpen(true)}>Добавить ноду</Button>
      </div>
      <ErrorMessage>{listError}</ErrorMessage>
      {listError && <Button type="button" onClick={() => reloadNodes((value) => value + 1)}>Обновить список нод</Button>}
      {nodes?.length === 0 && <p className="job-field-note">Добавьте ноду на сервере, где работает контейнер базы.</p>}
      {nodeId && !currentInventory && <p className="job-field-note" role="status">Запрашиваем контейнеры…</p>}
      <ErrorMessage>{currentInventory?.error ?? (!s3 && check?.inventoryError)}</ErrorMessage>
      {check && !supported && <ErrorMessage>Нода не поддерживает выбранный способ экспорта. Проверьте версию образа.</ErrorMessage>}
      {!s3 && check && supported && !check.inventoryError && !containers.length && <p className="job-field-note">{useExec
        ? <>Добавьте нужному контейнеру метку <code>safekeep.custom-exec=true</code> и пересоздайте его.</>
        : 'На ноде пока нет запущенных контейнеров.'}</p>}
      {currentInventory && (!ready || (!s3 && check?.inventoryError)) && <Button type="button" onClick={() => { setInventory(null); onEdit(); }}>Проверить ноду снова</Button>}
      <label>{useExec ? 'Контейнер для команды' : 'Контейнер'}<select name="container" required={!s3} disabled={s3 || !containers.length}
        value={s3 ? '' : container?.name ?? ''} onChange={(event) => setContainer(event.target.value)}>
        <option value="">{s3 ? 'S3 подключается по адресу' : 'Выберите контейнер'}</option>
        {containers.map((item) => <option key={item.id} value={item.name}>{item.name} · {item.image}</option>)}
      </select></label>
      {sourceSelect}
      <fieldset className="job-source-fields" disabled={!ready}>
        {engine === 'custom' ? <>
          <label>Команда<textarea name="command" rows={4} maxLength={4096} required spellCheck={false} autoComplete="off" /></label>
          <p className="job-field-note">Команда выполняется через <code>sh -c</code> внутри контейнера. Её стандартный вывод сохранится в <code>backup.bin</code>. Проверка контейнера команду не запускает.</p>
        </> : engine === 's3' ? <S3SourceFields /> : <>
        <p className="job-field-note">Нода и контейнер базы должны быть в общей пользовательской сети Docker.</p>
        <ContainerPort key={`${nodeId}:${container?.id}:${engine}`} ports={container?.ports ?? []} fallback={engines[engine].port} />
        <DatabaseCredentials key={engine} engine={engine} />
        <label>TLS для БД<select name="ssl" defaultValue="disable"><option value="disable">Без TLS</option><option value="require">Требовать TLS</option></select></label>
        </>}
      </fieldset>
    </fieldset>
    {wizardOpen && createPortal(<NodeSetupDialog existing={null} onClose={() => setWizardOpen(false)}
      onCreated={upsertNode} onChecked={onNodeChecked} completeLabel="Вернуться к заданию" />, document.body)}
  </>;
}

function ContainerPort({ ports, fallback }: { ports: number[]; fallback: number }) {
  const [port, setPort] = useState(ports.length === 1 ? String(ports[0]) : ports.length ? '' : String(fallback));
  return <div className={ports.length > 1 ? 'input-pair' : undefined}>
    {ports.length > 1 && <label>Порты контейнера<select value={ports.some((value) => String(value) === port) ? port : ''}
      onChange={(event) => setPort(event.target.value)}>
      <option value="">Выбрать или ввести вручную</option>
      {ports.map((value) => <option key={value} value={value}>{value}/tcp</option>)}
    </select></label>}
    <label>Порт БД<input name="port" type="number" value={port} onChange={(event) => setPort(event.target.value)} min={1} max={65535} required /></label>
  </div>;
}
