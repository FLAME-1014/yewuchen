import { describe, expect, it } from '@ohos/hypium';
import { Journal, newJournal } from '../main/ets/model/Journal';
import { JOURNAL_V4_FORMAT, JOURNAL_V4_MANIFEST_VERSION, JOURNAL_V4_VERSION, JournalV4Backup, legacyJournalWithoutPhotos, markRestoredPhotoReferences, parseJournalBackup } from '../main/ets/model/JournalBackup';

export default function journalBackupTests() {
  describe('JournalMediaBackup', () => {
    it('continuesAcceptingLegacyVersionOneThroughThreeJson', 0, () => {
      const v3 = newJournal();
      const inputs: string[] = [
        JSON.stringify({ version: 1, entries: [], meals: [], favorites: [] }),
        JSON.stringify({ version: 2, entries: [], meals: [], favorites: [], plans: [] }),
        JSON.stringify(v3)
      ];
      const expected: number[] = [1, 2, 3];
      for (let index = 0; index < inputs.length; index++) {
        const parsed = parseJournalBackup(inputs[index]);
        expect(parsed.sourceVersion).assertEqual(expected[index]);
        expect(parsed.v4 === undefined).assertTrue();
      }
    });
    it('keepsLegacyJsonPhotoFreeAndParsesV4Manifest', 0, () => {
      const journal = newJournal();
      journal.local!.cooking.push({ id: 'quick-meal', day: '2026-12-19', slot: 'lunch', recipeIds: ['manual:meal'],
        manualMealName: undefined, selfCooked: false, photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
      const legacy = legacyJournalWithoutPhotos(journal);
      expect(legacy.local!.cooking[0].photoId === undefined).assertTrue();
      expect(legacy.local!.cooking[0].photoMime === undefined).assertTrue();
      const backup: JournalV4Backup = { format: JOURNAL_V4_FORMAT, packageVersion: JOURNAL_V4_VERSION, journal: journal,
        manifest: { schemaVersion: JOURNAL_V4_MANIFEST_VERSION, media: [{ photoId: '1798099999999-abc123',
          recordIds: ['quick-meal'], mime: 'image/jpeg', byteLength: 1, sha256: '0'.repeat(64),
          included: true, data: 'AA==' }] } };
      const parsed = parseJournalBackup(JSON.stringify(backup));
      expect(parsed.sourceVersion).assertEqual(4);
      expect(parsed.journal.local!.cooking[0].photoId).assertEqual('1798099999999-abc123');
      expect(parsed.v4!.manifest.media.length).assertEqual(1);
    });

    it('marksMissingMediaUnavailableWithoutRemovingMealOrDailyState', 0, () => {
      const journal = newJournal();
      journal.local!.cooking.push({ id: 'quick-meal', day: '2026-12-19', slot: 'dinner', recipeIds: ['manual:meal'],
        selfCooked: false, photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
      journal.life!.states.push({ id: '2026-12-19', day: '2026-12-19', mood: 3, energy: null, note: '' });
      const unavailable = markRestoredPhotoReferences(journal, new Map<string, string>());
      expect(unavailable).assertEqual(1);
      expect(journal.local!.cooking.length).assertEqual(1);
      expect(journal.local!.cooking[0].photoUnavailable).assertTrue();
      expect(journal.life!.states.length).assertEqual(1);
      expect(journal.life!.states[0].mood).assertEqual(3);
    });
  });
}
