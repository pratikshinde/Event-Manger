import { useState } from 'react';
import { CATEGORIES, allDecor } from '../decor/registry';
import { useEditor } from '../scene/store';
import { VenuePanel } from './VenuePanel';
import { useUi } from '../ui';

const HOW: Record<string, string> = {
  point: 'Click to place',
  line: 'Drag a line',
  area: 'Drag a rectangle',
};

type Tab = (typeof CATEGORIES)[number];

// Each tab shows only its own variants: Stages shows stage types, Balloons shows balloon types, and so on.
export function Palette() {
  const armed = useEditor((s) => s.armedTypeId);
  const arm = useEditor((s) => s.arm);
  const [tab, setTab] = useState<Tab>('Indian');
  const panel = useUi((s) => s.panel);
  const close = () => (useUi.getState().set({ panel: null }), arm(null));
  const types = allDecor().filter((t) => t.category === tab);

  return (
    <aside className="palette">
      <div className="panel-head">
        <h2>{panel === 'hall' ? 'Hall' : 'Add items'}</h2>
        <button onClick={close} aria-label="Close panel">✕</button>
      </div>

      {panel === 'hall' ? (
        <VenuePanel />
      ) : (
        <>
          <div className="tabs" role="tablist">
            {CATEGORIES.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={'tab' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </div>
          <p className="muted">Drag one into the hall, or click it and then click where it goes.</p>
          {types.map((t) => {
            const swatch = t.params.find((p) => p.kind === 'color')?.default ?? '#888';
            return (
              <button
                key={t.id}
                className={'card' + (armed === t.id ? ' on' : '')}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/decor', t.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => arm(armed === t.id ? null : t.id)}
                title={HOW[t.placement]}
              >
                <span className="swatch" style={{ background: String(swatch) }} />
                <span className="card-text">
                  <strong>{t.name}</strong>
                  <small>{HOW[t.placement]}</small>
                </span>
              </button>
            );
          })}
        </>
      )}
    </aside>
  );
}
