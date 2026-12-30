// One request from the person: the model is asked, its tools are run on a copy of the design, it is told what
// happened, and so on until it answers in words. The design is changed once at the end, so one Undo takes it all back.

import type { SceneItem } from '../scene/schema';
import type { HallSpec } from '../venue/hall';
import { checkDesign, fixDesign } from './check';
import { describe, runTool, seatCount, type Result } from './designTools';

export interface Message {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_name?: string;
  tool_calls?: { function: { name: string; arguments: unknown } }[];
}

export type Ask = (messages: Message[]) => Promise<{ content: string; tool_calls: NonNullable<Message['tool_calls']> }>;

const ROUNDS = 4;

/** the check as a tool: it reports, and moves things only when asked to fix */
function check(hall: HallSpec, items: SceneItem[], fix: boolean): Result {
  if (!fix) {
    const found = checkDesign(hall, items);
    return { items, changed: false, said: found.length ? `Problems: ${found.map((p) => p.text).join(' ')}` : 'No problems: doors are clear and nothing overlaps.' };
  }
  const done = fixDesign(hall, items, seatCount(items));
  const said = [done.fixed.length ? `Fixed: ${done.fixed.join(' ')}` : '', done.left.length ? `Still there: ${done.left.map((p) => p.text).join(' ')}` : 'No problems are left.'];
  return { items: done.items, changed: done.changed, said: said.filter(Boolean).join(' ') };
}

export async function converse(ask: Ask, hall: HallSpec, items: SceneItem[], history: Message[], text: string) {
  const messages: Message[] = [...history, { role: 'user', content: `[The design now: ${describe(hall, items)}]\n${text}` }];
  let design = items;
  const changes: string[] = [];
  const failed: string[] = [];
  let reply = '';
  for (let round = 0; round < ROUNDS; round++) {
    const answer = await ask(messages);
    reply = answer.content.trim();
    if (!answer.tool_calls.length) break;
    messages.push({ role: 'assistant', content: answer.content, tool_calls: answer.tool_calls });
    for (const { function: call } of answer.tool_calls) {
      const result = call.name === 'check_design' ? check(hall, design, (call.arguments as { fix?: unknown })?.fix === true) : runTool(hall, design, call.name, call.arguments);
      design = result.items;
      (result.changed ? changes : failed).push(result.said);
      messages.push({ role: 'tool', tool_name: call.name, content: result.said });
    }
  }
  // what this request broke, so the person can be told and offered a fix
  const before = new Set(checkDesign(hall, items).map((p) => p.text));
  const problems = design === items ? [] : checkDesign(hall, design).map((p) => p.text).filter((p) => !before.has(p));
  return { items: design, changed: design !== items, reply, changes, failed, problems };
}
