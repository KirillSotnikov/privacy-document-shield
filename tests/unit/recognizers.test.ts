import { describe, expect, it } from 'vitest';
import { dateRecognizer, emailRecognizer, isValidCalendarDate, phoneRecognizer } from '../../src/modules/detection/recognizers';

const values = (r: { find(t: string): { start: number; end: number }[] }, text: string) =>
  r.find(text).map((m) => text.slice(m.start, m.end));

describe('email recognizer', () => {
  it('matches supported addresses', () => {
    expect(values(emailRecognizer, 'Email: alex@example.com')).toEqual(['alex@example.com']);
    expect(values(emailRecognizer, 'j.o-r+dan_1@mail.example.org.')).toEqual(['j.o-r+dan_1@mail.example.org']);
    expect(values(emailRecognizer, 'a@b.co and c@d.io')).toEqual(['a@b.co', 'c@d.io']);
  });
  it('rejects malformed addresses', () => {
    for (const t of ['alex@', '@example.com', 'alex@example', 'alex..x@example.com', 'alex@-example.com', 'alex @ example.com', 'alex@example.c']) {
      expect(values(emailRecognizer, t), t).toEqual([]);
    }
  });
});

describe('phone recognizer (formatted NANP)', () => {
  it('matches supported formats including multi-token "(202) 555-0142"', () => {
    expect(values(phoneRecognizer, 'Phone: (202) 555-0142')).toEqual(['(202) 555-0142']);
    expect(values(phoneRecognizer, '415-555-0136')).toEqual(['415-555-0136']);
    expect(values(phoneRecognizer, '415.555.0136')).toEqual(['415.555.0136']);
    expect(values(phoneRecognizer, '415 555 0136')).toEqual(['415 555 0136']);
    expect(values(phoneRecognizer, '+1 202-555-0142')).toEqual(['+1 202-555-0142']);
    expect(values(phoneRecognizer, '(202)555-0142')).toEqual(['(202)555-0142']);
  });
  it('rejects unformatted, invalid area/exchange, too long and date-like strings', () => {
    for (const t of ['2025550142', '(102) 555-0142', '202-155-0142', '202-555-01423', '1995-05-14', '12/05/1995', '555-0142', '9202-555-0142']) {
      expect(values(phoneRecognizer, t), t).toEqual([]);
    }
  });
});

describe('date recognizer (calendar-valid)', () => {
  it('matches ISO, numeric and month-name formats', () => {
    expect(values(dateRecognizer, 'Date of birth: 1995-05-14')).toEqual(['1995-05-14']);
    expect(values(dateRecognizer, 'DOB 05/14/1995')).toEqual(['05/14/1995']);
    expect(values(dateRecognizer, '14/05/1995')).toEqual(['14/05/1995']);
    expect(values(dateRecognizer, '11-23-1988')).toEqual(['11-23-1988']);
    expect(values(dateRecognizer, 'May 14, 1995')).toEqual(['May 14, 1995']);
    expect(values(dateRecognizer, '23 November 1988')).toEqual(['23 November 1988']);
    expect(values(dateRecognizer, 'Sept. 3 2001')).toEqual(['Sept. 3 2001']);
    expect(values(dateRecognizer, '2024-02-29')).toEqual(['2024-02-29']);
  });
  it('rejects impossible dates and unsupported forms', () => {
    for (const t of ['1995-13-14', '1995-02-30', '2023-02-29', '1900-02-29', '1899-01-01', '2100-01-01', '13/13/1995', '1995-5-14', '05/14/95', 'Feb 30, 2000', '1995-05-14-01', '202-555-0142']) {
      expect(values(dateRecognizer, t), t).toEqual([]);
    }
  });
  it('validates the calendar including leap years', () => {
    expect(isValidCalendarDate(2000, 2, 29)).toBe(true);
    expect(isValidCalendarDate(1900, 2, 29)).toBe(false);
    expect(isValidCalendarDate(2024, 4, 31)).toBe(false);
    expect(isValidCalendarDate(2024, 12, 31)).toBe(true);
  });
});
