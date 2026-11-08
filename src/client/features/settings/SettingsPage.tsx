import { useState } from 'react';
import type { ProjectState, Setting } from '@/shared';
import type { Post } from '@/client/services/toServer';

const GROUPS: { title: string; kinds: Setting['kind'][]; note?: string }[] = [
  { title: 'Choices', kinds: ['choice'] },
  { title: 'Names and limits', kinds: ['text', 'number'] },
  { title: 'Commands', kinds: ['command'], note: '⚠️ These run on your Mac for every ticket.' },
];

// Every setting of this project's workflow tool, and Elaia's Debug mode. Your Save is written at once.
export function SettingsPage({
  project,
  post,
  debugMode = false,
}: {
  project: ProjectState;
  post: Post;
  debugMode?: boolean;
}) {
  const settings = project.settings ?? [];
  const save = (key: string) => (value: string) =>
    post({ type: 'set-setting', project: project.path, key, value });
  return (
    <section className="settings-page">
      <h2>{project.name} › Settings</h2>
      {settings.length === 0 && <p className="muted">This project has no settings to show yet.</p>}
      {GROUPS.map((group) => {
        const rows = settings.filter((s) => group.kinds.includes(s.kind));
        if (rows.length === 0) return null;
        return (
          <div key={group.title} className="settings-group">
            <h3>{group.title}</h3>
            {group.note && <p className="settings-note">{group.note}</p>}
            {rows.map((s) => (
              <SettingRow key={`${s.key}:${s.value}`} setting={s} save={save(s.key)} />
            ))}
          </div>
        );
      })}
      <DebugSwitch on={debugMode} post={post} />
      <button className="link" onClick={() => post({ type: 'open-elaia-settings' })}>
        Elaia's own settings
      </button>
    </section>
  );
}

// One setting: its words, its value, and Save once you changed it.
function SettingRow({ setting, save }: { setting: Setting; save(value: string): void }) {
  const [draft, setDraft] = useState(setting.value);
  const id = `setting-${setting.key}`;
  return (
    <div className="setting-row">
      <label htmlFor={id}>{setting.label}</label>
      {setting.kind === 'choice' ? (
        <select id={id} value={draft} onChange={(e) => setDraft(e.target.value)}>
          {(setting.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
        />
      )}
      <button disabled={draft === setting.value} onClick={() => save(draft)}>
        Save
      </button>
    </div>
  );
}

// Debug mode, for every project: each chat's full log is saved for a later review.
function DebugSwitch({ on, post }: { on: boolean; post: Post }) {
  return (
    <div className="settings-group">
      <h3>Elaia</h3>
      <div className="setting-row">
        <label htmlFor="setting-debug-mode">Debug mode</label>
        <input
          id="setting-debug-mode"
          type="checkbox"
          checked={on}
          onChange={(e) => post({ type: 'set-debug-mode', on: e.target.checked })}
        />
      </div>
      <p className="settings-note">
        Saves each chat&apos;s full log in the repo&apos;s .elaia/debug folder: the agent&apos;s
        lines, its thinking in short, and Elaia&apos;s steps. Logs older than 14 days are deleted.
        Open chats start their agent again once.
      </p>
    </div>
  );
}
