import { Journal, CookingLog, readJournal } from './Journal';

export interface JournalBackupMedia {
  photoId: string;
  recordIds: string[];
  mime: string;
  byteLength: number;
  sha256: string;
  included: boolean;
  data?: string;
  unavailableReason?: string;
}

export interface JournalBackupManifest { schemaVersion: number; media: JournalBackupMedia[]; }
export interface JournalV4Backup { format: string; packageVersion: number; journal: Journal; manifest: JournalBackupManifest; }
export interface ParsedJournalBackup { journal: Journal; sourceVersion: number; v4?: JournalV4Backup; }

export const JOURNAL_V4_FORMAT: string = 'yewuchen-journal-backup';
export const JOURNAL_V4_VERSION: number = 4;
export const JOURNAL_V4_MANIFEST_VERSION: number = 1;

function validPhotoId(value: string): boolean { return /^[0-9]{13}-[a-z0-9]{6}$/.test(value); }
function validMime(value: string): boolean { return value === 'image/jpeg' || value === 'image/png' || value === 'image/webp'; }
function validHash(value: string): boolean { return /^[0-9a-f]{64}$/.test(value); }

export function parseJournalBackup(text: string): ParsedJournalBackup {
  const raw = JSON.parse(text) as Object;
  const record = raw as Record<string, Object>;
  if (record.format !== JOURNAL_V4_FORMAT || record.packageVersion !== JOURNAL_V4_VERSION) {
    const journal = readJournal(text);
    const source = JSON.parse(text) as Journal;
    return { journal: journal, sourceVersion: source.version };
  }
  const packageData = raw as JournalV4Backup;
  if (!packageData.journal) { throw new Error('v4 备份 Journal 缺失'); }
  const journal = readJournal(JSON.stringify(packageData.journal));
  const manifest = packageData.manifest;
  const rawMedia: JournalBackupMedia[] = manifest && manifest.schemaVersion === JOURNAL_V4_MANIFEST_VERSION &&
    Array.isArray(manifest.media) ? manifest.media : [];
  const mediaRows: JournalBackupMedia[] = [];
  const ids = new Set<string>();
  for (const candidate of rawMedia) {
    if (!candidate || !validPhotoId(candidate.photoId)) { continue; }
    const references = (journal.local?.cooking ?? []).filter((row: CookingLog): boolean => row.photoId === candidate.photoId);
    if (!references.length) { continue; }
    const expectedRecordIds = references.map((row: CookingLog): string => row.id);
    const recordIdsMatch = Array.isArray(candidate.recordIds) && candidate.recordIds.length === expectedRecordIds.length &&
      candidate.recordIds.every((recordId: string): boolean => expectedRecordIds.includes(recordId)) &&
      new Set<string>(candidate.recordIds).size === candidate.recordIds.length;
    const itemValid = validMime(candidate.mime) && Number.isSafeInteger(candidate.byteLength) && candidate.byteLength >= 0 &&
      candidate.byteLength <= 5 * 1024 * 1024 && validHash(candidate.sha256) && typeof candidate.included === 'boolean' &&
      (!candidate.included || candidate.byteLength > 0 && typeof candidate.data === 'string' && candidate.data.length > 0) &&
      (candidate.included || candidate.data === undefined);
    if (ids.has(candidate.photoId)) {
      const duplicate = mediaRows.find((item: JournalBackupMedia): boolean => item.photoId === candidate.photoId);
      if (duplicate) { duplicate.included = false; duplicate.data = undefined; duplicate.unavailableReason = 'manifest 附件索引重复'; }
      continue;
    }
    ids.add(candidate.photoId);
    // Older exports could include unrelated local bytes behind an unavailable reference.
    const usable = references.every((row: CookingLog): boolean => !row.photoUnavailable && row.photoMime === candidate.mime);
    if (itemValid && recordIdsMatch && (!candidate.included || usable)) { mediaRows.push(candidate); continue; }
    const fallbackMime = references[0].photoMime;
    mediaRows.push({ photoId: candidate.photoId, recordIds: expectedRecordIds,
      mime: validMime(candidate.mime) ? candidate.mime : validMime(fallbackMime ?? '') ? fallbackMime! : 'image/jpeg',
      byteLength: 0, sha256: validHash(candidate.sha256) ? candidate.sha256 : '0'.repeat(64),
      included: false, unavailableReason: 'manifest 附件损坏或索引不匹配' });
  }
  for (const row of journal.local?.cooking ?? []) {
    if (!row.photoId || ids.has(row.photoId)) { continue; }
    const mime = validMime(row.photoMime ?? '') ? row.photoMime! : 'image/jpeg';
    mediaRows.push({ photoId: row.photoId, recordIds: [row.id], mime: mime, byteLength: 0, sha256: '0'.repeat(64),
      included: false, unavailableReason: 'manifest 附件缺失或损坏' });
  }
  packageData.manifest = { schemaVersion: JOURNAL_V4_MANIFEST_VERSION, media: mediaRows };
  return { journal: journal, sourceVersion: JOURNAL_V4_VERSION, v4: packageData };
}

export function legacyJournalWithoutPhotos(journal: Journal): Journal {
  const copy = readJournal(JSON.stringify(journal));
  for (const row of copy.local?.cooking ?? []) {
    row.photoId = undefined; row.photoMime = undefined; row.photoUnavailable = undefined;
    if (row.selfCooked === false && !row.manualMealName) { row.manualMealName = '未填写餐食'; }
  }
  return copy;
}

export function markRestoredPhotoReferences(journal: Journal, available: Map<string, string>,
  placeholders: Map<string, string> = new Map<string, string>()): number {
  const unavailable = new Set<string>();
  for (const row of journal.local?.cooking ?? []) {
    const sourceId = row.photoId ?? '';
    if (!sourceId) { row.photoUnavailable = undefined; continue; }
    const localId = available.get(sourceId);
    if (localId) { row.photoId = localId; row.photoUnavailable = false; }
    else {
      row.photoId = placeholders.get(sourceId) ?? sourceId;
      row.photoUnavailable = true; unavailable.add(sourceId);
    }
  }
  return unavailable.size;
}

export function recordsForPhoto(journal: Journal, photoId: string): CookingLog[] {
  return (journal.local?.cooking ?? []).filter((row: CookingLog): boolean => row.photoId === photoId);
}

export function journalPhotoIds(journal: Journal): Set<string> {
  const ids = new Set<string>();
  for (const row of journal.local?.cooking ?? []) {
    if (row.photoId) { ids.add(row.photoId); }
  }
  return ids;
}
