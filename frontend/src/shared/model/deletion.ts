export type DeletionMode = 'immediate' | 'retention';

export function deletionStatus(mode: DeletionMode) {
  return mode === 'retention' ? 'Ожидает истечения сроков хранения' : 'Ожидает завершения очистки';
}
