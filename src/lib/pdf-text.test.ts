import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFPage, StandardFonts } from 'pdf-lib';
import { pdfSafeData, pdfSafeText } from '../../supabase/functions/_shared/pdf-text';
import { buildScoresheet } from './build-scoresheet';
import { buildScoresheetPdf } from './scoresheet-pdf';

afterEach(() => { vi.restoreAllMocks(); });

describe('PDF-safe text', () => {
  it('drops invisible characters without losing the words around them', () => {
    expect(pdfSafeText('needs work.\n\u0003Timing of athletes\b is off\u200b')).toBe('needs work.\nTiming of athletes is off');
  });

  it('keeps line breaks, accents and typographic punctuation the fonts can draw', () => {
    expect(pdfSafeText('Café – “sharp” • 9½…\r\nnext')).toBe('Café – “sharp” • 9½…\nnext');
  });

  it('swaps look-alike characters instead of removing them', () => {
    expect(pdfSafeText('\u2043 Defense\tfirst\u202fhalf \u2010 ok')).toBe('• Defense first half - ok');
    expect(pdfSafeText('Zoë Nowāk 🎉')).toBe('Zoë Nowak ');
  });

  it('cleans nested strings and leaves other values alone', () => {
    const bytes = new Uint8Array([3]);
    expect(pdfSafeData({ a: 'x\u0003', n: 1, list: [{ b: 'y\t' }], bytes, none: null }))
      .toEqual({ a: 'x', n: 1, list: [{ b: 'y ' }], bytes, none: null });
  });

  it('only ever produces characters every scoresheet font can draw', async () => {
    const doc = await PDFDocument.create();
    let all = '';
    for (let code = 0; code <= 0xffff; code++) all += String.fromCharCode(code);
    const safe = pdfSafeText(all + '🎉').replace(/\n/g, '');
    expect(safe.length).toBeGreaterThan(200);
    for (const name of [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic]) {
      const font = await doc.embedFont(name);
      expect(() => font.widthOfTextAtSize(safe, 10)).not.toThrow();
    }
  });

  it('builds a scoresheet whose comments contain control characters, tabs and dictation bullets', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    const bytes = await buildScoresheetPdf(buildScoresheet({
      team_name: 'North\u0003 Ridgeville', event_name: 'UCA', fields: [],
      submitted_scores: [{ deductions: 0, details: [], judge_label: 'Judge 1', comments: 'Sink was off.\n\u0003Timing of knees\b\n\u2043\tSharper motions' }],
    }));
    expect(bytes.length).toBeGreaterThan(1000);
    const drawn = draw.mock.calls.map(([text]) => text);
    expect(drawn).toEqual(expect.arrayContaining(['Timing', 'knees', '•', 'Sharper']));
    expect(drawn.some((text) => /[\u0000-\u0009\u000b-\u001f\u2043]/.test(text))).toBe(false);
  });
});
