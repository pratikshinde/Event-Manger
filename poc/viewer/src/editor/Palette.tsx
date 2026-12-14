import { useState } from 'react';
import { CATEGORIES, allDecor } from '../decor/registry';
import { useEditor } from '../scene/store';
import { VenuePanel } from './VenuePanel';

const HOW: Record<string, string> = {
  point: 'Click to place',
  line: 'Drag a line',
  area: 'Drag a rectangle',
};

type Tab = 'Venue' | (typeof CATEGORIES)[number];
const TABS: Tab[] = ['Venue', ...CATEGORIES];

// Each tab shows only its own variants: Stages shows stage types, Balloons shows balloon types, and so on.
export function Palette() {
  const armed = useEditor((s) => s.armedTypeId);
  const arm = useEditor((s) => s.arm);
  const [tab, setTab] = useState<Tab>('Stages');
  const types = tab === 'Venue' ? [] : allDecor().filter((t) => t.category === tab);

  return (
    <aside className="palette">
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={'tab' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'Venue' ? (
        <VenuePanel />
      ) : (
        <>
          <p className="muted">
            {types.length} {tab.toLowerCase()} options. Drag one into the scene, or click it and then click or drag where it should go.
          </p>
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
                  <small>{t.blurb ?? HOW[t.placement]}</small>
                  <small className="how">{HOW[t.placement]}</small>
                </span>
              </button>
            );
          })}
        </>
      )}
    </aside>
  );
}
