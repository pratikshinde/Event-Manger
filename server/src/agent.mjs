// The design chat: passes the conversation to a local model (Ollama) which answers with the tools to use. The tools
// run in the browser, on the design that is open; nothing here changes a design. The instructions and the list of
// tools are fixed here, so this cannot be used as a general way into the model.

import { spawn, spawnSync } from 'node:child_process';

export class AgentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const ITEMS = [
  'balloon_arch', 'balloon_garland', 'balloon_columns', 'balloon_heart', 'balloon_wall',
  'flower_arch', 'flower_stands', 'marigold_curtain', 'flower_wall',
  'fairy_lights', 'drape_curtain', 'uplighters',
  'red_carpet', 'welcome_sign', 'entrance_gate', 'planters', 'lamp_posts',
  'toran', 'rangoli', 'brass_lamps', 'kalash', 'banana_plants', 'urli', 'umbrellas', 'lanterns', 'pandal',
  'catering_counter', 'water_station',
];
const GROUPS = ['arches', 'balloons', 'flowers', 'lights', 'traditional', 'seating', 'stage', 'everything'];
const THEMES = ['Rani pink & gold', 'Maroon & ivory', 'Haldi yellow', 'Mehendi green', 'Peacock blue', 'Pink & white', 'Red & gold', 'Blue & silver', 'Pastel', 'Marigold & green'];
export const COLOURS = ['red', 'maroon', 'pink', 'orange', 'yellow', 'gold', 'green', 'blue', 'purple', 'white', 'ivory', 'silver', 'black'];

const tool = (name, description, properties, required) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

export const TOOLS = [
  tool('add_item', 'Add one kind of decoration. It is placed sensibly by itself; give `where` only if the person named a place.', { item: { type: 'string', enum: ITEMS }, where: { type: 'string', enum: ['front', 'middle', 'back', 'left', 'right'] } }, ['item']),
  tool('remove_items', 'Take something out of the design.', { item: { type: 'string', enum: [...ITEMS, ...GROUPS] } }, ['item']),
  tool('move_items', 'Move decoration that is already there. front is the stage end, back is the door end. To move the stage use set_stage.', { item: { type: 'string', enum: ITEMS }, where: { type: 'string', enum: ['front', 'middle', 'back', 'left', 'right'] } }, ['item', 'where']),
  tool('set_seating', 'Change how many sit, or how. Use `extra` for "20 more" (negative for fewer), `total` for "40 chairs".', { total: { type: 'integer' }, extra: { type: 'integer' }, style: { type: 'string', enum: ['rows', 'round', 'banquet', 'floor', 'standing'] } }, []),
  tool('set_stage', 'Change the kind of stage or which wall it is on. front is the wall it starts on, opposite the door.', { style: { type: 'string', enum: ['none', 'platform', 'mandap', 'royal', 'jhoola', 'cradle', 'sweetheart', 'led', 'round', 'runway'] }, side: { type: 'string', enum: ['front', 'left', 'right'] } }, []),
  tool('set_theme', 'Change the colours of the whole design. Use this whenever colours are asked for without naming a thing, such as "make it blue and silver".', { theme: { type: 'string', enum: THEMES } }, ['theme']),
  tool('paint_items', 'Change the colour of one kind of thing only, and only when the person names that thing, such as "red chairs".', { item: { type: 'string', enum: [...ITEMS, 'balloons', 'flowers', 'seating', 'stage'] }, colour: { type: 'string', enum: COLOURS } }, ['item', 'colour']),
  tool('set_welcome_text', 'Change the words on the welcome sign.', { text: { type: 'string' } }, ['text']),
];

export const SYSTEM = `You change the design of an event venue for a decorator. They write in English, Hindi, Kannada or a mix.
Use the tools to do what they ask. Do several tool calls if they ask for several things. Change nothing they did not ask for.
"Make it blue and silver" means the whole design (set_theme), not one thing.
If the request is unclear or could mean two different things, ask one short question instead of using a tool.
After the tools answer, reply in one or two short sentences in the person's language, saying only what the tool answers say
happened, including anything that did not fit. If the tools cannot do what is asked, say so plainly.`;

const bad = () => new AgentError(400, 'That message could not be read.');

/** The conversation as the browser sent it, cut down to what the model may be given. */
export function readMessages(input) {
  if (!Array.isArray(input) || !input.length || input.length > 40) throw bad();
  return input.map((m) => {
    if (!['user', 'assistant', 'tool'].includes(m?.role) || typeof m.content !== 'string' || m.content.length > 6000) throw bad();
    const out = { role: m.role, content: m.content };
    if (m.role === 'tool' && typeof m.tool_name === 'string') out.tool_name = m.tool_name.slice(0, 40);
    if (m.role === 'assistant' && Array.isArray(m.tool_calls))
      out.tool_calls = m.tool_calls.slice(0, 8).map((c) => ({ function: { name: String(c?.function?.name ?? '').slice(0, 40), arguments: c?.function?.arguments ?? {} } }));
    return out;
  });
}

/**
 * @param url where the model server listens
 * @param modelsDir where its models are, for starting it
 */
export function createAgent({ url = 'http://127.0.0.1:11435', model = 'qwen3.5:9b', modelsDir, log = () => {} }) {
  let child = null;
  let busy = false;
  const up = () => fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

  async function start() {
    if (await up()) return;
    if (!child) {
      child = spawn('ollama', ['serve'], { stdio: 'ignore', windowsHide: true, env: { ...process.env, OLLAMA_MODELS: modelsDir, OLLAMA_HOST: new URL(url).host } });
      child.on('error', () => (child = null));
      child.on('exit', () => (child = null));
    }
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (await up()) return;
    }
    throw new AgentError(503, 'The model on this computer could not be started.');
  }

  const post = (body) => fetch(`${url}/api/chat`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });

  return {
    /** the model's next step: words, or tools to run */
    async chat(messages) {
      if (busy) throw new AgentError(409, 'The designer is still answering. Wait a moment.');
      busy = true;
      try {
        await start();
        const res = await post({ model, messages: [{ role: 'system', content: SYSTEM }, ...messages], tools: TOOLS, stream: false, think: false, keep_alive: '3m', options: { temperature: 0, num_ctx: 8192 } });
        if (!res.ok) {
          log('agent-failed', { status: res.status, message: (await res.text()).slice(0, 300) });
          throw new AgentError(503, 'The model on this computer could not answer.');
        }
        const { message } = await res.json();
        return { content: message?.content ?? '', tool_calls: message?.tool_calls ?? [] };
      } catch (e) {
        if (e instanceof AgentError) throw e;
        log('agent-failed', { message: e.message });
        throw new AgentError(503, 'The model on this computer could not answer.');
      } finally {
        busy = false;
      }
    },

    /** gives the graphics card back, before a video needs it */
    async unload() {
      if (await up()) await post({ model, messages: [], keep_alive: 0 }).catch(() => {});
    },

    /** on server shutdown: only the model server started here is stopped */
    stop() {
      if (child) spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true });
    },
  };
}
