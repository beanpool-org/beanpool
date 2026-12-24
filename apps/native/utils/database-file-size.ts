import { formatNumber, t } from '@beanpool/core';

/**
 * Where a community's copy lives on this phone, for Settings' sizes (sweep 23 Dec, A21: Database Health and Saved
 * communities read "0.0 MB" for a copy holding 78 members and 35 posts). expo-sqlite keeps every database in SQLite/
 * under the app's documents folder on both platforms (Android files/SQLite, iOS Documents/SQLite: its
 * defaultDatabaseDirectory); Settings looked in Android's databases/ folder, found nothing, and said 0. The copy is the
 * file and its write-ahead log beside it: what it takes is the two together.
 */
export function databaseFileUris(documentDirectory: string | null | undefined, filename: string): string[] {
    if (!documentDirectory) return [];
    const base = `${documentDirectory.replace(/\/+$/, '')}/SQLite/${filename}`;
    return [base, `${base}-wal`];
}

/** A size in the words Settings uses: MB from one megabyte, KB below it, so a small copy never reads as 0.0 MB. */
export function storageSizeWords(bytes: number): string {
    if (bytes >= 1024 * 1024) return t('{size} MB', { size: formatNumber(bytes / 1024 / 1024, 2) });
    return t('{size} KB', { size: formatNumber(bytes / 1024, 1) });
}
