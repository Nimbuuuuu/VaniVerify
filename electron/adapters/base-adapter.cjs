/** Abstract adapter interface for audio verification sources (websites or local folders). */

class BaseSourceAdapter {
  constructor(id, name) {
    this.id = id;
    this.name = name;
  }

  get supportsBrowser() {
    return false;
  }

  isSupportedSource(_target) {
    return false;
  }

  async getAuthStatus() {
    return { authenticated: true, reason: null };
  }

  async discoverRecords() {
    throw new Error("discoverRecords() must be implemented by adapter");
  }

  async verifyIdentity(_record) {
    return true;
  }

  async acquireAudio(_record) {
    throw new Error("acquireAudio() must be implemented by adapter");
  }

  async applyDecision(_record, _decision) {
    throw new Error("applyDecision() must be implemented by adapter");
  }

  async advanceOrSubmitBatch() {
    return { action: "none", submitted: false };
  }
}

module.exports = { BaseSourceAdapter };
