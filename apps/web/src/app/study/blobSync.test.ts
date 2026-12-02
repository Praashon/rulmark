import { describe, expect, it } from 'vitest';
import { decryptPdfBytes, encryptPdfBytes } from './blobSync.js';

describe('encrypted PDF blob crypto', () => {
  it('encrypts and decrypts PDF byte payloads with AES-256-GCM and rejects wrong passphrases', async () => {
    const sampleHeader = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');
    const encrypted = await encryptPdfBytes(sampleHeader, 'correct-horse-battery-staple');

    expect(encrypted.ivBase64.length).toBeGreaterThan(0);
    expect(encrypted.saltBase64.length).toBeGreaterThan(0);
    expect(encrypted.ciphertext.byteLength).toBeGreaterThan(sampleHeader.byteLength);
    expect(Buffer.from(encrypted.ciphertext).toString('utf8')).not.toContain('%PDF-1.7');

    const decrypted = await decryptPdfBytes(
      encrypted.ciphertext,
      'correct-horse-battery-staple',
      encrypted.ivBase64,
      encrypted.saltBase64,
    );
    expect(Array.from(decrypted)).toEqual(Array.from(sampleHeader));

    await expect(
      decryptPdfBytes(
        encrypted.ciphertext,
        'wrong-passphrase',
        encrypted.ivBase64,
        encrypted.saltBase64,
      ),
    ).rejects.toThrow(/Failed to decrypt/);
  });
});
