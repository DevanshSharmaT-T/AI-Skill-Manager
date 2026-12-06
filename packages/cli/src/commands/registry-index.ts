import fs from 'node:fs';
import { buildIndex } from '../core/indexer.ts';
import { IndexSchema } from '../core/registry.ts';

export interface RegistryIndexOptions {
  skillsDir: string;
  repo: string;
  previous?: string;
  package?: string[];
  out: string;
}

/** CI helper: builds registry.json from the previous index plus newly released packages. */
export async function registryIndexCommand(opts: RegistryIndexOptions): Promise<void> {
  const previous = opts.previous ? IndexSchema.parse(JSON.parse(fs.readFileSync(opts.previous, 'utf8'))) : undefined;
  const packages = (opts.package ?? []).map((file) => new Uint8Array(fs.readFileSync(file)));
  const index = buildIndex({ repo: opts.repo, skillsDir: opts.skillsDir, previous, packages });
  fs.writeFileSync(opts.out, JSON.stringify(index, null, 2) + '\n');
  const versions = Object.values(index.skills).reduce((n, s) => n + Object.keys(s.versions).length, 0);
  console.log(`Wrote ${opts.out}: ${Object.keys(index.skills).length} skills, ${versions} versions.`);
}
