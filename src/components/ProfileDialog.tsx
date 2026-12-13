import { useState } from 'react';
import { Modal } from './Modal';
import { CATEGORY_NAME, CATEGORY_ORDER } from './labels';
import { PROFILES, PROFILE_ORDER, type DetectionProfile, type ProfileId } from '../modules/detection/profiles';
import type { SensitiveCategory } from '../modules/detection/types';

/**
 * Optional profile choice (no wizard). A profile only changes what is selected
 * automatically; every finding stays listed. Applying it re-runs detection on
 * text already recognised — no page is scanned again.
 */
export function ProfileDialog(props: {
  open: boolean;
  current: DetectionProfile;
  onApply(p: DetectionProfile): void;
  onClose(): void;
}) {
  const [id, setId] = useState<ProfileId>(props.current.id);
  const [cats, setCats] = useState<SensitiveCategory[]>(props.current.selectCategories ?? PROFILES.custom.selectCategories!);
  const choosable = CATEGORY_ORDER.filter((c) => c !== 'custom');

  return (
    <Modal
      open={props.open}
      title="Detection profile"
      onClose={props.onClose}
      testId="profile-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => props.onApply(id === 'custom' ? { ...PROFILES.custom, selectCategories: [...cats, 'custom'] } : PROFILES[id])}
            data-testid="profile-apply"
          >
            Apply
          </button>
        </>
      }
    >
      <p className="muted">
        Choose what fits this document. It changes which findings are selected automatically; nothing is hidden, and
        pages are not scanned again.
      </p>
      <fieldset className="profile-list">
        <legend className="sr-only">Profile</legend>
        {PROFILE_ORDER.map((pid) => {
          const p = PROFILES[pid];
          return (
            <label key={pid} className={`profile-opt${id === pid ? ' is-on' : ''}`} data-testid={`profile-${pid}`}>
              <input type="radio" name="profile" value={pid} checked={id === pid} onChange={() => setId(pid)} />
              <span>
                <span className="profile-name">{p.name}</span>
                <span className="profile-desc">{p.description}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {id === 'custom' && (
        <fieldset className="profile-cats" data-testid="profile-categories">
          <legend>Select automatically</legend>
          {choosable.map((c) => (
            <label key={c} className="profile-cat">
              <input
                type="checkbox"
                checked={cats.includes(c)}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setCats((s) => (on ? [...s, c] : s.filter((x) => x !== c)));
                }}
              />{' '}
              {CATEGORY_NAME[c]}
            </label>
          ))}
        </fieldset>
      )}
    </Modal>
  );
}
