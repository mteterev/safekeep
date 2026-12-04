import { api } from '@/shared/api/client';
import type { Check, Install, Node, NodeAddress, NodeInput } from './types';

export const nodesApi = {
  list: () => api<{ nodes: Node[] }>('/api/nodes'),
  create: (input: NodeInput) => api<{ node: Node }>('/api/nodes', input),
  update: (id: string, input: NodeAddress) => api<{ node: Node }>(`/api/nodes/${id}`, input, 'PATCH'),
  remove: (id: string) => api<{ removed: true }>(`/api/nodes/${id}`, undefined, 'DELETE'),
  check: (id: string) => api<Check>(`/api/nodes/${id}/check`, {}),
  install: (id: string) => api<Install>(`/api/nodes/${id}/install`),
};
