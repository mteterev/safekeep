'use client';

import { useState } from 'react';
import { ErrorMessage } from '@/shared/ui/error-message';
import { CommandSnippet } from '@/shared/ui/command-snippet';
import type { Check, Container } from '@/features/nodes/types';
import { quote } from '@/features/nodes/format';
import { Button } from '@/shared/ui/button';

export function DockerInventory({ check }: { check: Check }) {
  const [selected, select] = useState<Container | null>(null);
  const nodeNetworks = check.containers.find((item) => item.name === 'safekeep-node')?.networks ?? [];
  const networks = selected?.networks.filter((item) => !['none', 'host', 'bridge'].includes(item)) ?? [];
  const shared = networks.some((item) => nodeNetworks.includes(item));
  return <section>
    <h3>Docker-контейнеры</h3>
    <ErrorMessage>{check.inventoryError}</ErrorMessage>
    {!check.inventoryError && (check.containers.length ? <div className="containers">
      {check.containers.map((item) => <Button className="container-row" type="button" key={item.id} onClick={() => select(item)}>
        <strong>{item.name}</strong><span className="mono">{item.image}</span><span>{item.state}</span>
      </Button>)}
    </div> : <p className="empty">На ноде нет контейнеров.</p>)}
    {selected && <div className="network-guide">
      <h4>Сети контейнера {selected.name}</h4>
      {shared ? <p>У ноды и контейнера есть общая сеть.</p> : networks.length ? <>
        <p>Выполните на сервере ноды команду для одной из сетей этого контейнера.</p>
        {networks.map((item) => <CommandSnippet key={item} label={item} content={`docker network connect ${quote(item)} safekeep-node`} />)}
      </> : <p>Подключите источник и ноду к общей пользовательской сети Docker.</p>}
    </div>}
  </section>;
}
