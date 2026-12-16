import { describe, expect, test } from 'bun:test';
import { renderMarkdown } from '../src/core/markdown.ts';

// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

describe('renderMarkdown', () => {
  const render = (md: string, width = 40) => renderMarkdown(md, width).map(plain);

  test('styles headings, lists, quotes and code blocks', () => {
    expect(render('## Rules\n- one\n- two\n\n> note\n\n```\ncode here\n```')).toEqual(['Rules', '• one', '• two', '', '│ note', '', '  code here']);
  });

  test('wraps long items under their text', () => {
    expect(render('1. alpha beta gamma delta', 12)).toEqual(['1. alpha', '   beta', '   gamma', '   delta']);
  });

  test('keeps short lines apart and joins prose wrapped by hand', () => {
    expect(render('Bad: one\nGood: two')).toEqual(['Bad: one', 'Good: two']);
    const wrapped = 'This line was wrapped by hand at about sixty characters wide\nso it continues here.';
    expect(render(wrapped, 100)).toEqual(['This line was wrapped by hand at about sixty characters wide so it continues here.']);
  });

  test('lines up tables', () => {
    expect(render('| a | bb |\n|---|---|\n| ccc | d |')).toEqual(['a   │ bb', '────┼───', 'ccc │ d ']);
  });
});
