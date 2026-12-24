// Lets her move on request: "Cleo, jump".
const NAMES = { jump: 'jump', fix_collar: 'collar', fold_arms: 'fold', toss_hair: 'hair' };

const gestureTool = (play) => ({
  name: 'gesture',
  description: 'Move your own body on screen. Use only when the user asks you to do one of these.',
  parameters: { type: 'object', additionalProperties: false, required: ['move'], properties: { move: { type: 'string', enum: Object.keys(NAMES) } } },
  status: () => '…',
  async run({ move }) {
    if (!Object.hasOwn(NAMES, move)) throw new Error('No such move.');
    play(NAMES[move]);
    return { result: { done: move } };
  },
});

module.exports = { gestureTool };
