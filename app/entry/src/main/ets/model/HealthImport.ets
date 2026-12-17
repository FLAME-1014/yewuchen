import { HabitEntry } from './Journal';

export function mergeHealthImportEntries(existing: HabitEntry[], imported: HabitEntry[], replacedIds: Set<string>): HabitEntry[] {
  return existing.filter((entry: HabitEntry): boolean => !replacedIds.has(entry.id)).concat(imported);
}
