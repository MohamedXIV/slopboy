export class PrivateSourceBuildProviderError extends Error {
  readonly code = 'UNAVAILABLE';
  readonly status = 503;
  constructor() {
    super('Private source build provider is unavailable.');
    this.name = 'PrivateSourceBuildProviderError';
  }
}

export async function runPrivateSourceBuild() {
  throw new PrivateSourceBuildProviderError();
}
