import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

export function sqliteAdapter(path: string) {
  const factory = new PrismaBetterSqlite3({ url: path }, { timestampFormat: 'unixepoch-ms' });
  return {
    provider: 'sqlite' as const,
    adapterName: factory.adapterName,
    async connect() {
      const connection = await factory.connect();
      let tail = Promise.resolve();

      async function acquire() {
        const previous = tail;
        let release!: () => void;
        tail = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        return release;
      }

      async function use<T>(operation: () => Promise<T>) {
        const release = await acquire();
        try { return await operation(); } finally { release(); }
      }

      return {
        provider: connection.provider,
        adapterName: connection.adapterName,
        queryRaw: (query: Parameters<typeof connection.queryRaw>[0]) => use(() => connection.queryRaw(query)),
        executeRaw: (query: Parameters<typeof connection.executeRaw>[0]) => use(() => connection.executeRaw(query)),
        executeScript: (script: string) => use(() => connection.executeScript(script)),
        dispose: () => use(() => connection.dispose()),
        async startTransaction(isolation?: Parameters<typeof connection.startTransaction>[0]) {
          // SQLite has one connection here. Keep other requests out until Prisma commits or rolls back.
          const release = await acquire();
          try {
            const transaction = await connection.startTransaction(isolation);
            return {
              provider: transaction.provider,
              adapterName: transaction.adapterName,
              options: transaction.options,
              queryRaw: transaction.queryRaw.bind(transaction),
              executeRaw: transaction.executeRaw.bind(transaction),
              async commit() { try { await transaction.commit(); } finally { release(); } },
              async rollback() { try { await transaction.rollback(); } finally { release(); } },
            };
          } catch (error) { release(); throw error; }
        },
      };
    },
  };
}
