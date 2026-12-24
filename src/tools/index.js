// The list of everything Cleo can do. The model only ever *asks* for a tool;
// this file decides whether it runs. To add an ability, write a tool with
// { name, description, parameters, status(args), run(args, ctx) } and register it.
// ctx.said is what the user actually typed or said, for checks that must not rely on the model.
// run() returns { result, show? }: result goes to the model, show to the screen.

class Toolbox {
  // approve(request, signal) -> Promise<boolean>; log(entry) records every call.
  constructor({ tools, approve, log = () => {} }) {
    this.tools = new Map(tools.map((t) => [t.name, t]));
    this.approve = approve;
    this.log = log;
  }

  get specs() {
    return [...this.tools.values()].map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters, strict: true }));
  }

  // Never throws: the model gets the problem as text and can try something else.
  async call(name, rawArgs, { signal, said = '', onStatus = () => {} } = {}) {
    const tool = this.tools.get(name);
    let args = {}, outcome;
    try {
      if (!tool) throw new Error(`There is no tool called ${name}.`);
      args = JSON.parse(rawArgs || '{}');
      onStatus(tool.status(args));
      const approve = async (request) => {
        const ok = await this.approve(request, signal);
        this.log({ tool: name, args, approval: ok ? 'allowed' : 'refused', about: request.detail });
        return ok && !signal?.aborted;
      };
      outcome = await tool.run(args, { signal, approve, said, onStatus });
      this.log({ tool: name, args, ok: true });
    } catch (err) {
      outcome = { result: { error: err.message } };
      this.log({ tool: name, args, ok: false, error: err.message });
    }
    return outcome;
  }
}

module.exports = { Toolbox };
