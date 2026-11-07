import path from 'node:path';
import { z } from 'zod';
import { SettingSchema, type Setting } from '@/shared';
import { readJson, writeJson } from './files';

// Each project's settings as the tool last listed them, so `elaia setting` can check a name.
const FileSchema = z.record(z.string(), z.array(SettingSchema));

export function settingsStore(root: string) {
  const file = path.join(root, 'settings.json');
  const all = () => readJson(file, FileSchema, {});
  return {
    get: (project: string): Setting[] => all()[project] ?? [],
    set: (project: string, list: Setting[]) => writeJson(file, { ...all(), [project]: list }),
  };
}
