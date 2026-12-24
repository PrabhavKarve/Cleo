// Lets her move on request: "Cleo, jump".
const NAMES = { jump: 'jump', close_button: 'button', toss_hair: 'hair', take_off_glasses: 'glasses_off', put_on_glasses: 'glasses_on', get_smaller: 'smaller', get_bigger: 'bigger' };

const gestureTool = (play, character = () => 'Cleo') => ({
  name: 'gesture',
  description: 'Move your own body on screen, take your glasses off or put them on, or change your size by one step. Use only when the user asks you to do one of these.',
  get parameters() {
    const properties = { move: { type: 'string', enum: Object.keys(NAMES) } };
    if (character() === 'Vexa') {
      properties.quip = {
        type: 'string',
        description: 'For jump, improvise a fresh, bold, mischievous one-liner for Vexa to say after catching her zipper and pulling it back up. React to the user’s wording or a recent joke. Vary the premise and rhythm. Swearing is fine. At most 16 words, plain spoken text, no tags. For every other move use an empty string.',
      };
    }
    return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
  },
  status: () => '…',
  async run({ move, quip }) {
    if (!Object.hasOwn(NAMES, move)) throw new Error('No such move.');
    if (move === 'jump' && character() === 'Vexa') {
      const line = typeof quip === 'string' ? quip.trim().replace(/\s+/g, ' ') : '';
      const safe = line.length <= 140 && line.split(' ').length <= 20 && !/[\[\]`*<>]|https?:/i.test(line) && /\p{L}/u.test(line);
      const reaction = safe ? line : '';
      play('jump', reaction);
      return { result: { done: move, queued_quip: reaction } };
    }
    const note = play(NAMES[move]);
    return { result: note ? { note } : { done: move } };
  },
});

module.exports = { gestureTool };
