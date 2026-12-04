import type { Node } from '#prisma-client';

const yamlValue = (value: string) => JSON.stringify(value.replaceAll('$', () => '$$'));
const nodeImage = 'ghcr.io/mteterev/safekeep-node:latest';

function composeFile(node: Pick<Node, 'scheme' | 'port'>, secret: string) {
  const portMapping = node.scheme === 'https' ? '127.0.0.1:8788:8788' : `${node.port}:8788`;
  return `name: safekeep-node
services:
  node:
    image: ${yamlValue(nodeImage)}
    container_name: safekeep-node
    init: true
    restart: unless-stopped
    ports: [${yamlValue(portMapping)}]
    environment:
      SAFEKEEP_NODE_SECRET: ${yamlValue(secret)}
    volumes:
      - state:/state
      - ./backups:/backups
      - inventory:/run/safekeep:ro
    security_opt: [no-new-privileges:true]
    cap_drop: [ALL]
  inventory:
    image: ${yamlValue(nodeImage)}
    command: [node, src/inventory.ts]
    restart: unless-stopped
    network_mode: none
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - inventory:/run/safekeep
    security_opt: [no-new-privileges:true]
    cap_drop: [ALL]
volumes:
  state:
  inventory:
`;
}

export function nodeInstall(node: Pick<Node, 'scheme' | 'port'>, secret: string) {
  return {
    compose: composeFile(node, secret),
    composePreview: composeFile(node, '«секрет»'),
    prepare: 'mkdir -p /opt/safekeep/safekeep-node\ncd /opt/safekeep/safekeep-node\nnano docker-compose.yaml',
    start: 'docker compose up -d && docker compose logs -f',
    image: nodeImage,
    requiresTlsProxy: node.scheme === 'https',
  };
}
