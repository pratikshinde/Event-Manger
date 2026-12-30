import { useState } from 'react';
import { useEditor } from '../scene/store';
import { capital, opposite } from '../venue/compass';
import type { HallSpec } from '../venue/hall';
import type { DesignBrief } from './brief';
import { withMeasured, type EventFile } from './eventFile';
import { THEMES, USUAL, type EventType, type Seating, type StageType, type ThemeName } from './generate';

// "What I understood": everything heard in the video, shown to be corrected before anything is built. What was not
// said starts at the usual choice for that kind of event, taken from the same templates as the ready themes.

const SIDES = ['north', 'east', 'south', 'west', 'north-east', 'north-west', 'south-east', 'south-west'] as const;
const STAGE_NAMES: Record<StageType, string> = { none: 'No stage', platform: 'Platform with backdrop', mandap: 'Mandap', royal: 'Royal stage', jhoola: 'Flower swing', cradle: 'Cradle', sweetheart: 'Sweetheart sofa', led: 'LED screen', round: 'Round stage', runway: 'Platform with runway' };
const SEAT_NAMES: Record<Seating, string> = { rows: 'Chairs in rows', round: 'Round tables', banquet: 'Long dining tables', floor: 'Floor seating', standing: 'Standing tables' };
const GROUPS = [
  ['traditional', 'Traditional', ['toran', 'rangoli', 'lamps', 'kalash', 'banana', 'urli', 'umbrellas', 'lanterns', 'pandal']],
  ['florals', 'Flowers', ['arch', 'stands', 'marigold', 'wall']],
  ['balloons', 'Balloons', ['arch', 'garland', 'columns', 'heart', 'wall']],
  ['lights', 'Lights and drapes', ['fairy', 'drape', 'uplighters']],
  ['atEntrance', 'At the entrance', ['carpet', 'sign', 'gate', 'planters', 'lamps']],
  ['catering', 'Food and water', ['counter', 'water']],
] as const;

export function Review({ file, answered, onBuild, onCancel }: { file: EventFile; answered: Partial<DesignBrief>; onBuild: (brief: DesignBrief) => void; onCancel: () => void }) {
  const hall = useEditor((s) => s.hall);
  const said = file.said;
  const [draft, setDraft] = useState<Partial<DesignBrief>>({ ...said, ...answered });
  // a size typed in the chat wins over the estimate; the height stays as the video gave it
  const [typed, setTyped] = useState<Partial<NonNullable<EventFile['room']>>>(answered.hall ? { width: answered.hall.width, length: answered.hall.length } : {});
  const [feet, setFeet] = useState(false);
  const guess = file.room ?? (hall as HallSpec | null)?.size ?? { width: 16, length: 24, height: 6 };
  // only an estimate of this room can be put right by one of its sides
  const size = file.room ? withMeasured(guess, typed) : { ...guess, height: answered.hall ? 3 : guess.height, ...typed };
  const unit = feet ? 0.3048 : 1;
  const shown = (v: number) => Math.round((v / unit) * 100) / 100;
  const [keepHall, setKeepHall] = useState(!file.room && !answered.hall && !!hall);
  const usual = draft.event ? USUAL[draft.event] : undefined;
  const set = (patch: Partial<DesignBrief>) => setDraft({ ...draft, ...patch });
  const mark = (was: unknown) => was !== undefined && <em className="heard"> heard</em>;
  const heard = (key: keyof DesignBrief) => mark(said[key]);
  const stageSide = draft.stage?.wall ?? (draft.stage?.facing && opposite(draft.stage.facing));

  const picked = (key: (typeof GROUPS)[number][0]): string[] =>
    (draft[key] as string[] | undefined) ?? (key === 'catering' ? [] : ((usual?.[key === 'atEntrance' ? 'entrance' : key] as string[] | undefined) ?? []));
  const toggle = (key: (typeof GROUPS)[number][0], v: string) => set({ [key]: picked(key).includes(v) ? picked(key).filter((x) => x !== v) : [...picked(key), v] });

  const choose = <T extends string>(label: string, value: T | undefined, options: readonly T[], names: (v: T) => string, onPick: (v: T | undefined) => void, was: unknown, empty = 'Usual') => (
    <label className="field">
      <span>
        {label}
        {mark(was)}
      </span>
      <select value={value ?? ''} onChange={(e) => onPick((e.target.value || undefined) as T | undefined)}>
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {names(o)}
          </option>
        ))}
      </select>
    </label>
  );

  const sizeOk = !!file.venue || (size.width >= 3 && size.width <= 80 && size.length >= 3 && size.length <= 80 && size.height >= 2.2 && size.height <= 15);
  return (
    <div className="turn review">
      <p className="ask">Check the requirements from “{file.name}”, correct anything that is wrong, then build.</p>
      {file.heard ? (
        <details open>
          <summary>Your words</summary>
          <p className="muted">{file.heard}</p>
        </details>
      ) : (
        <p className="muted">No spoken directions: these are your answers from the chat.</p>
      )}

      {choose('Event', draft.event, Object.keys(USUAL) as EventType[], (v) => v, (event) => set({ event }), said.event, 'Choose…')}
      <label className="field">
        <span>Guests{heard('guests')}</span>
        <input type="number" min={0} max={5000} value={draft.guests ?? ''} placeholder="100" onChange={(e) => set({ guests: e.target.value === '' ? undefined : Number(e.target.value) })} />
      </label>
      {choose('Stage', draft.stage?.type, Object.keys(STAGE_NAMES) as StageType[], (v) => STAGE_NAMES[v], (type) => set({ stage: { ...draft.stage, type } }), said.stage?.type)}
      {choose('Stage on which side', stageSide, SIDES, capital, (wall) => set({ stage: { type: draft.stage?.type, wall } }), said.stage?.wall ?? said.stage?.facing, 'Opposite the door')}
      <p className="muted">North is the way the camera faced when the recording started.</p>
      {choose('Main door on which side', draft.entrance, SIDES, capital, (entrance) => set({ entrance }), said.entrance, 'Not said')}
      {choose('Seating', draft.seating, Object.keys(SEAT_NAMES) as Seating[], (v) => SEAT_NAMES[v], (seating) => set({ seating }), said.seating)}
      {choose('Colours', draft.theme, Object.keys(THEMES) as ThemeName[], (v) => v, (theme) => set({ theme }), said.theme)}
      {draft.catering?.length ? choose('Food and water on which side', draft.cateringSide, SIDES, capital, (cateringSide) => set({ cateringSide }), said.cateringSide, 'Near the door') : null}

      {GROUPS.map(([key, label, options]) => (
        <div key={key} className="group">
          <span>
            {label}
            {heard(key)}
          </span>
          <div className="chips">
            {options.map((v) => (
              <button key={v} aria-pressed={picked(key).includes(v)} className={picked(key).includes(v) ? 'on' : ''} onClick={() => toggle(key, v)}>
                {picked(key).includes(v) ? '✓ ' : ''}
                {v}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label className="field">
        <span>Welcome sign{heard('message')}</span>
        <input type="text" maxLength={40} value={draft.message ?? ''} onChange={(e) => set({ message: e.target.value })} />
      </label>

      {hall && (
        <label className="check">
          <input type="checkbox" checked={keepHall} onChange={(e) => setKeepHall(e.target.checked)} /> Use the hall already open
        </label>
      )}
      {!keepHall && file.venue && (
        <p className="muted">
          Your room was built from the video: {file.venue.size.width} × {file.venue.size.length} m.
        </p>
      )}
      {!keepHall && !file.venue && (
        <>
          <p className="muted">{file.room ? 'Room size estimated from the video. If you have measured even one side, type it: the other side follows.' : 'The video gave no room size. Type it.'}</p>
          {file.unsure && !!file.room && <p className="warn">The video was hard to follow, so this size is probably wrong. Type the real one, or film again slowly.</p>}
          <label className="check">
            <input type="checkbox" checked={feet} onChange={(e) => setFeet(e.target.checked)} /> Type in feet
          </label>
          <div className="minis">
            {(['width', 'length', 'height'] as const).map((k) => (
              <label className="mini" key={k}>
                <span>
                  {k[0].toUpperCase() + k.slice(1)} ({feet ? 'ft' : 'm'}) · {feet ? `${Math.round(size[k] * 100) / 100} m` : `${Math.round(size[k] / 0.3048)} ft`}
                </span>
                <input type="number" value={shown(size[k])} onChange={(e) => setTyped({ ...typed, [k]: Number(e.target.value) * unit })} />
              </label>
            ))}
          </div>
          {!sizeOk && <p className="error">Width and length 3 to 80 m, height 2.2 to 15 m.</p>}
        </>
      )}

      <button
        className="next"
        disabled={!draft.event || (!keepHall && !sizeOk)}
        onClick={() => onBuild({ ...draft, event: draft.event!, guests: draft.guests ?? 100, ...(!keepHall && { hall: { width: Math.round(size.width * 100) / 100, length: Math.round(size.length * 100) / 100, height: Math.round(size.height * 100) / 100 } }) })}
      >
        Build the design
      </button>{' '}
      <button onClick={onCancel}>Back</button>
    </div>
  );
}
