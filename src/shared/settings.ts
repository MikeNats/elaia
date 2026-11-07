import { z } from 'zod';

// One setting a person may change, as the workflow tool lists it. value is "none" when not set.
export const SettingSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(['choice', 'number', 'text', 'command']),
  options: z.array(z.string()).optional(),
  value: z.string(),
});
export type Setting = z.infer<typeof SettingSchema>;
