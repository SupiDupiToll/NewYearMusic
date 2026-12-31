import { Icon } from './Icon';

interface SettingsPaneProps {
  busy: string | null;
  onOpenGuide: () => void;
  onLoadDemo: () => void;
}

export function SettingsPane({ busy, onOpenGuide, onLoadDemo }: SettingsPaneProps) {
  const isBusy = busy !== null;
  return (
    <aside className="stage-pane settings-pane" aria-label="Settings and help">
      <div className="settings-head">
        <span className="meta-label">Settings</span>
        <h2 className="settings-title">Cue setup and guide</h2>
        <p className="settings-sub">
          Set up the active cue on the paper sheet. Songs, cues and settings stay in this browser – nothing is
          uploaded.
        </p>
      </div>

      <section className="settings-card" aria-labelledby="settings-guide-title">
        <h3 id="settings-guide-title">Setup guide</h3>
        <p>Walk through flow, songs, target mark and target time step by step. Saves the cue and opens the Stage.</p>
        <button type="button" className="btn btn-outline" onClick={onOpenGuide}>
          <Icon name="info" size={18} />
          Open setup guide
        </button>
      </section>

      <section className="settings-card" aria-labelledby="settings-demo-title">
        <h3 id="settings-demo-title">Demo cue</h3>
        <p>Two demo songs with an intro and an outro. The target lies 40 seconds in the future.</p>
        <button type="button" className="btn btn-outline" onClick={onLoadDemo} disabled={isBusy}>
          <Icon name="music" size={18} />
          {busy === 'demo' ? 'Loading…' : 'Load demo cue'}
        </button>
      </section>

      <section className="settings-card" aria-labelledby="settings-playback-title">
        <h3 id="settings-playback-title">Playback and preview</h3>
        <p>
          Keep the tab open and the screen on while a cue runs. Preview plays the first 15 seconds of a song, or 3
          seconds before to 2.5 seconds after the target mark. Preview is off while a cue is armed or running.
        </p>
      </section>
    </aside>
  );
}
