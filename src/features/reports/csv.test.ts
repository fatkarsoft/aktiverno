import { describe, expect, it } from 'vitest';
import { csvAmount, csvCell, toCsv } from './csv';

describe('CSV for spreadsheets', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12)).toBe('12');
  });

  it('defuses cells a spreadsheet would run as formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+90 555')).toBe("'+90 555");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-1)).toBe('-1'); // numbers we write ourselves stay numbers
  });

  it('writes a BOM, semicolons and CRLF; amounts with a decimal comma', () => {
    expect(toCsv(['Ad', 'Tutar'], [['Ayşe', csvAmount(123456)]])).toBe('﻿Ad;Tutar\r\nAyşe;1234,56\r\n');
    expect(csvAmount(5)).toBe('0,05');
    expect(csvAmount(-150)).toBe('-1,50');
  });
});
