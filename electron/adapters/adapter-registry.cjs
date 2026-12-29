/** Registry mapping supported verification sources to their adapters. */
const { SwechaAdapter } = require("./swecha-adapter.cjs");
const { LocalFilesAdapter } = require("./local-files-adapter.cjs");

class AdapterRegistry {
  constructor() {
    this.adapters = new Map();
  }

  register(adapter) {
    this.adapters.set(adapter.id, adapter);
    return adapter;
  }

  get(id) {
    return this.adapters.get(id) || null;
  }

  list() {
    return Array.from(this.adapters.values()).map((a) => ({
      id: a.id,
      name: a.name,
      supportsBrowser: a.supportsBrowser,
    }));
  }
}

function createDefaultRegistry(swechaOpts = {}) {
  const reg = new AdapterRegistry();
  reg.register(new SwechaAdapter(swechaOpts));
  reg.register(new LocalFilesAdapter());
  return reg;
}

module.exports = {
  AdapterRegistry,
  createDefaultRegistry,
};
