import { afterAll } from 'bun:test';
import { removeTmpDirs } from './helpers.ts';

afterAll(removeTmpDirs);
