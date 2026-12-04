export type NodeAddress = { name: string; host: string; port: number; scheme: 'http' | 'https' };
export type NodeInput = NodeAddress & { secret: string };

export type Node = {
  id: string; name: string; host: string; port: number; scheme: string;
  lastSeen: string | null; lastError: string | null; connected: boolean;
  info: { nodeId: string; version: string; features?: string[]; disk: { availableBytes: number; totalBytes: number; measuredAt: string } } | null;
};
export type Container = { id: string; name: string; image: string; state: string; networks: string[]; customExec?: boolean; ports?: number[] };
export type Check = { node: Node; containers: Container[]; inventoryError: string | null };
export type Install = { compose: string; composePreview: string; prepare: string; start: string; image: string; requiresTlsProxy: boolean };
