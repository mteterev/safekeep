export type NodeInfo = {
  nodeId: string;
  version: string;
  protocolVersion: number;
  features?: string[];
  disk: { totalBytes: number; availableBytes: number; measuredAt: string };
};

export type Container = {
  id: string;
  name: string;
  image: string;
  state: string;
  service: string | null;
  project: string | null;
  networks: string[];
  customExec?: boolean;
  ports?: number[];
};
