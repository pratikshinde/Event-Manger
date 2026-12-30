// One request from the person: the model is asked, its tools are run on a copy of the design, it is told what
// happened, and so on until it answers in words. The design is changed once at the end, so one Undo takes it all back.

import type { SceneItem } from '../scene/schema';
import type { HallSpec } from '../venue/hall';
import { describe, runTool } from './designTools';

export interface Message {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_name?: string;
  tool_calls?: { function: { name: string; arguments: unknown } }[];
}

export type Ask = (messages: Message[]) => Promise<{ content: string; tool_calls: NonNullable<Message['tool_calls']> }>;

const ROUNDS = 4;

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
      const result = runTool(hall, design, call.name, call.arguments);
      design = result.items;
      (result.changed ? changes : failed).push(result.said);
      messages.push({ role: 'tool', tool_name: call.name, content: result.said });
    }
  }
  return { items: design, changed: design !== items, reply, changes, failed };
}
