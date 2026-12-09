import { describe, it, expect } from 'vitest';
import { parseScore, buildManualResults, rowsFromResults, matchQrToRows, photosForClass, isManualResult, photoIdsForJudges, lineForScoresheet } from './manualResults';

const row = (backNumber, value = '', extra = {}) => ({ backNumber, value, dq: false, placing: '', ...extra });

describe('manual results', () => {
  it('reads scores with fractions', () => {
    expect([parseScore('71'), parseScore('71½'), parseScore('71 1/2'), parseScore('-½'), parseScore('abc')]).toEqual([71, 71.5, 71.5, -0.5, null]);
  });

  it('places the highest score first, ties share a place, DQ has none', () => {
    const { results } = buildManualResults([row('1', '70'), row('2', '75'), row('3', '75'), row('4', '', { dq: true })], 'score');
    expect(results.map((x) => [x.back_number, x.placing])).toEqual([['2', 1], ['3', 1], ['1', 3], ['4', null]]);
    expect(isManualResult({ results })).toBe(true);
  });

  it('places the fastest time first and keeps no-time at the bottom', () => {
    const { results } = buildManualResults([row('1', '19.2'), row('2', ''), row('3', '18.5')], 'time');
    expect(results.map((x) => [x.back_number, x.status])).toEqual([['3', 'timed'], ['1', 'timed'], ['2', 'no_time']]);
  });

  it('uses the typed order without scores, and a typed place wins', () => {
    expect(buildManualResults([row('9'), row('5')], 'order').results.map((x) => x.back_number)).toEqual(['9', '5']);
    const { results } = buildManualResults([row('1', '70', { placing: '1' }), row('2', '75', { placing: '2' })], 'score');
    expect(results.map((x) => x.back_number)).toEqual(['1', '2']);
    expect(rowsFromResults(results)[0]).toMatchObject({ backNumber: '1', value: '70', placing: '1' });
  });

  it('refuses bad rows', () => {
    expect(buildManualResults([row('1', '70'), row('1', '71')], 'score').error).toContain('twice');
    expect(buildManualResults([row('1')], 'score').error).toContain('no score');
    expect(buildManualResults([], 'score').error).toBeTruthy();
  });

  it('finds the portal line of a QR code, using the date to split goes', () => {
    const line = (key, judgeName, date) => ({ key, judgeName, date, disciplineName: 'Reining', divisionName: 'Amateur', associationId: 'AQHA' });
    const rows = [line('a', 'test 1', '2026-12-05'), line('b', 'test 2', '2026-12-05'), line('c', 'test 2', '2026-12-06')];
    const qr = { class_name: 'Reining', division: 'Amateur', judge_name: 'test 2', association: 'AQHA', show_date: '2026-12-06' };
    expect(matchQrToRows(qr, rows).map((r) => r.key)).toEqual(['c']);
    expect(matchQrToRows({ ...qr, division: 'Open' }, rows)).toEqual([]);
  });

  it('matches the newest photo to each judge', () => {
    const photo = (id, judge_name, posted_at) => ({ id, class_name: 'Reining', division: 'Amateur', judge_name, posted_at });
    const found = photosForClass([photo(1, 'test 1', '2026-12-01'), photo(2, 'test 1', '2026-12-02')], { discipline: 'Reining', division: 'Amateur' }, [{ judgeName: 'test 1' }, { judgeName: 'test 2' }]);
    expect(found.map((p) => p?.id || null)).toEqual([2, null]);
  });

  it('picks the photos of one class only', () => {
    const line = (key, judgeName, divisionName) => ({ key, judgeName, divisionName, disciplineName: 'Reining', associationId: 'AQHA' });
    const rows = [line('a', 'test 1', 'Amateur'), line('b', 'test 2', 'Amateur'), line('c', 'test 1', 'Open')];
    const photo = (id, judge_name, division) => ({ id, class_name: 'Reining', division, judge_name });
    const photos = [photo(1, 'test 1', 'Amateur'), photo(2, 'test 2', 'Amateur'), photo(3, 'test 1', 'Open'), photo(4, 'nobody', 'Amateur')];
    expect(photoIdsForJudges(photos, rows, [rows[0], rows[1]])).toEqual([1, 2]);
    expect(photoIdsForJudges(photos, rows, [])).toEqual([]);
  });

  it('finds the portal line of a score sheet', () => {
    const line = (key, judgeName, goNumber) => ({ key, judgeName, goNumber, disciplineName: 'Reining', divisionName: 'Amateur', associationId: 'AQHA' });
    const rows = [line('a', 'test 1', 1), line('b', 'test 1', 2), line('c', 'test 2', 1)];
    const sheet = { disciplineName: 'Reining', divisionName: 'Amateur', associationId: 'AQHA', judgeName: 'test 2' };
    expect(lineForScoresheet(sheet, rows).key).toBe('c');
    expect(lineForScoresheet({ ...sheet, judgeName: 'test 1' }, rows)).toBeNull();
    expect(lineForScoresheet({ ...sheet, judgeName: 'test 1', goNumber: 2 }, rows).key).toBe('b');
    expect(lineForScoresheet({ ...sheet, judgeName: 'nobody' }, rows)).toBeNull();
  });
});
