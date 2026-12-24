import { describe, expect, it } from 'vitest';
import { databaseFileUris, storageSizeWords } from '../database-file-size';

// Settings' sizes (sweep 23 Dec, A21: "0.0 MB" for a copy holding 78 members). The copy is where expo-sqlite keeps it on
// both platforms, its file and its write-ahead log; a size under a megabyte reads in KB, never as 0.0 MB.
describe('database-file-size', () => {
    it.each([
        ['Android', 'file:///data/user/0/org.beanpool.app/files/', 'file:///data/user/0/org.beanpool.app/files/SQLite/community_a.db'],
        ['iOS', 'file:///var/mobile/Containers/Data/Application/X/Documents/', 'file:///var/mobile/Containers/Data/Application/X/Documents/SQLite/community_a.db'],
        ['a folder written without its last slash', 'file:///data/files', 'file:///data/files/SQLite/community_a.db'],
    ])('%s: the database in SQLite/, then its write-ahead log', (_what, dir, file) => {
        expect(databaseFileUris(dir, 'community_a.db')).toEqual([file, `${file}-wal`]);
    });
    it('no documents folder: nothing to read', () => {
        expect(databaseFileUris(null, 'community_a.db')).toEqual([]);
    });
    it.each([
        [0, '0.0 KB'],
        [512, '0.5 KB'],
        [40 * 1024, '40.0 KB'],
        [1024 * 1024, '1.00 MB'],
        [3.5 * 1024 * 1024, '3.50 MB'],
    ])('%d bytes read as %s', (bytes, words) => {
        expect(storageSizeWords(bytes)).toBe(words);
    });
});
