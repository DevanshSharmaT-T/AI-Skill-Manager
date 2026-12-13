import { expect, test } from 'bun:test';
import { generatorPrompt, skillBody } from '../src/core/generate.ts';

test('the prompt carries the skill name and description', () => {
  const prompt = generatorPrompt('commit-message', 'Writes commit messages.');
  expect(prompt).toContain('Skill name: commit-message');
  expect(prompt).toContain('Writes commit messages.');
});

test('skillBody keeps only the Markdown body', () => {
  const body = '# Commit Message\n\nWrite a good commit message from the staged diff.\n';
  expect(skillBody(body)).toBe(body);
  expect(skillBody('```markdown\n' + body + '```')).toBe(body);
  expect(skillBody('---\nname: x\ndescription: y\n---\n\n' + body)).toBe(body);
});

test('skillBody rejects answers that are not instructions', () => {
  expect(() => skillBody('Sorry, I can only help with code.')).toThrow("doesn't look like skill instructions");
});
