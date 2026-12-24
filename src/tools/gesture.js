// Lets her move on request: "Cleo, jump".
const NAMES = { jump: 'jump', close_button: 'button', toss_hair: 'hair', take_off_glasses: 'glasses_off', put_on_glasses: 'glasses_on', get_smaller: 'smaller', get_bigger: 'bigger' };

const gestureTool = (play) => ({
  name: 'gesture',
  description: 'Move your own body on screen, take your glasses off or put them on, or change your size by one step. Use only when the user asks you to do one of these.',
  parameters: { type: 'object', additionalProperties: false, required: ['move'], properties: { move: { type: 'string', enum: Object.keys(NAMES) } } },
  status: () => '…',
  async run({ move }) {
    if (!Object.hasOwn(NAMES, move)) throw new Error('No such move.');
    const note = play(NAMES[move]);
    return { result: note ? { note } : { done: move } };
  },
});

module.exports = { gestureTool };
