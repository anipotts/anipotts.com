/** Durable admission records survive eviction. An interrupted writer or capture
 * never becomes complete because a lease expired. No operational RPC is added. */
export const EDITORIAL_RECOVERY_SQL = `
CREATE TABLE IF NOT EXISTS editorial_recovery_control (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation INTEGER NOT NULL,
 phase TEXT NOT NULL CHECK(phase IN ('open','draining','blocked','suspended')),
 capture_id TEXT
);
INSERT OR IGNORE INTO editorial_recovery_control VALUES (1,0,'open',NULL);
CREATE TABLE IF NOT EXISTS editorial_recovery_writers (token TEXT PRIMARY KEY, kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS editorial_recovery_captures (
 capture_id TEXT PRIMARY KEY, editorial_generation INTEGER NOT NULL,
 content_generation INTEGER NOT NULL, sha256 TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('qualified','releasing','released','blocked'))
);
`;
type Control = { generation: number; phase: string; capture_id: string | null };
export class RecoveryCoordinator {
  constructor(private storage: DurableObjectStorage) {
    storage.sql.exec(EDITORIAL_RECOVERY_SQL);
  }
  private state(): Control {
    return this.storage.sql
      .exec<Control>(
        "SELECT generation,phase,capture_id FROM editorial_recovery_control WHERE singleton=1",
      )
      .one();
  }
  isFenced(): boolean {
    return this.state().phase !== "open";
  }
  async writer<T>(kind: string, work: () => Promise<T>): Promise<T> {
    const token = crypto.randomUUID();
    this.storage.transactionSync(() => {
      if (this.state().phase !== "open")
        throw new Error("recovery_write_fenced");
      this.storage.sql.exec(
        "INSERT INTO editorial_recovery_writers VALUES (?,?)",
        token,
        kind,
      );
    });
    try {
      return await work();
    } finally {
      // Completion runs only in the still-live invocation. A terminated event
      // leaves its durable row, which blocks capture after reconstruction.
      this.storage.sql.exec(
        "DELETE FROM editorial_recovery_writers WHERE token=?",
        token,
      );
    }
  }
}
