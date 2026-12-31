import { describe, it, expect } from 'vitest';
import { filterJudgeClasses, pageOf } from './judgeClassList';

const sheets = [
  { classNumber: 5, disciplineName: 'Reining', divisionName: 'Amateur', associationId: 'AQHA', horses: 0 },
  { classNumber: 15, disciplineName: 'Horsemanship', divisionName: 'Amateur Select', associationId: 'AQHA', horses: 2 },
  { classNumber: null, disciplineName: 'Reining', divisionName: 'Youth', associationId: 'AQHA', horses: 1, completed: true },
];
const numbers = (f) => filterJudgeClasses(sheets, f).map((s) => s.classNumber);

describe('judge class list', () => {
  it('searches words and exact class numbers', () => {
    expect(numbers({ search: 'rein amat' })).toEqual([5]);
    expect(numbers({ search: '5' })).toEqual([5]);
  });

  it('filters by status', () => {
    expect(numbers({ status: 'inprogress' })).toEqual([15]);
    expect(numbers({ status: 'completed' })).toEqual([null]);
  });

  it('pages, and stays inside the pages there are', () => {
    expect(pageOf([1, 2, 3], 2, 2)).toEqual({ items: [3], page: 2, pages: 2 });
    expect(pageOf([1], 9, 2)).toEqual({ items: [1], page: 1, pages: 1 });
  });
});
