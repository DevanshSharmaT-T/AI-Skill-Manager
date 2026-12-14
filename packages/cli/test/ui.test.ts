import { describe, expect, test } from 'bun:test';
import { matchesSearch } from '../src/core/ui.ts';

describe('matchesSearch', () => {
  const text = 'caveman Caveman Teaches the agent to write blunt explanations tone writing-style';

  test('matches every typed word, in any order and case', () => {
    expect(matchesSearch('BLUNT cave', text)).toBe(true);
    expect(matchesSearch('writing', text)).toBe(true);
  });

  test("doesn't match when one word is missing", () => {
    expect(matchesSearch('cave review', text)).toBe(false);
  });

  test('matches everything when nothing is typed', () => {
    expect(matchesSearch('', text)).toBe(true);
    expect(matchesSearch('   ', text)).toBe(true);
  });
});
