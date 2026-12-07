import * as fs from 'fs';
import * as path from 'path';
import { MandiriPdfParser } from './mandiri-pdf.parser';
import { TransactionType } from '../../../generated/prisma/enums';

/**
 * End-to-end checks against the synthetic sample statements in
 * `docs/e-statements`, laid out on the same column geometry the parser slices
 * (see `gen-mandiri-pdf.js`). The unit spec exercises the column slicing on
 * hand-built text items; this one proves the whole path — pdfjs extraction,
 * row grouping, parsing — still holds on real PDF bytes.
 *
 * Expected counts and totals come from the ledgers in `make-statements.js`,
 * not from the parser's own output. Regenerate the fixtures with:
 *   node docs/e-statements/make-statements.js docs/e-statements
 */
const SAMPLES = path.resolve(__dirname, '../../../../../../docs/e-statements');

const parser = new MandiriPdfParser();
const read = (name: string) =>
  parser.parse(fs.readFileSync(path.join(SAMPLES, name)));

const totalOf = (
  rows: Awaited<ReturnType<typeof read>>,
  type: TransactionType,
) =>
  rows
    .filter((entry) => entry.type === type)
    .reduce((sum, entry) => sum + Number(entry.amount), 0)
    .toFixed(2);

jest.setTimeout(30000);

it('parses a single-page statement', async () => {
  const rows = await read('01-mandiri-juli-2026-normal.pdf');

  expect(rows).toHaveLength(9);
  expect(totalOf(rows, TransactionType.INFLOW)).toBe('23045750.00');
  expect(totalOf(rows, TransactionType.OUTFLOW)).toBe('11025000.00');
});

it('flattens rows across pages and drops the repeated header, footer and disclaimer', async () => {
  const rows = await read('02-mandiri-agustus-2026-multipage.pdf');

  expect(rows).toHaveLength(28);
  expect(totalOf(rows, TransactionType.INFLOW)).toBe('37915500.00');
  expect(totalOf(rows, TransactionType.OUTFLOW)).toBe('4060000.00');
});

it('keeps byte-identical rows instead of merging them', async () => {
  const rows = await read('03-mandiri-juni-2026-duplikat.pdf');

  expect(rows).toHaveLength(6);
  expect(totalOf(rows, TransactionType.INFLOW)).toBe('1000000.00');
  expect(totalOf(rows, TransactionType.OUTFLOW)).toBe('1675000.00');
});

it('skips malformed rows and keeps the valid ones around them', async () => {
  const rows = await read('04-mandiri-mei-2026-edge-cases.pdf');

  expect(rows).toHaveLength(6);
  expect(totalOf(rows, TransactionType.INFLOW)).toBe('130125000.00');
  expect(totalOf(rows, TransactionType.OUTFLOW)).toBe('2400001.00');
});

it('returns nothing, and does not throw, for a period with no activity', async () => {
  await expect(read('05-mandiri-april-2026-kosong.pdf')).resolves.toEqual([]);
});
