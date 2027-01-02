export interface PrivateSourceBuildInput {
  readonly engine: string;
  readonly version: string;
  readonly language: 'typescript' | 'javascript';
  readonly source: string;
}

export interface PrivateSourceBuildHandlerOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly runWorker?: (input: PrivateSourceBuildInput) => Promise<unknown> | unknown;
}

export declare const PRIVATE_SOURCE_BUILD_LIMITS: Readonly<{
  maxBodyBytes: number;
  maxSourceBytes: number;
  maxOutputBytes: number;
  maxActiveWorkers: number;
  hardTimeoutMs: number;
  builderTimeoutMs: number;
}>;

export declare function getWorkerEnvironment(directory: string): Readonly<Record<string, string>>;

export declare function createPrivateSourceBuildHandler(
  options?: PrivateSourceBuildHandlerOptions,
): {
  fetch(request: Request): Promise<Response>;
};

declare const handler: {
  fetch(request: Request): Promise<Response>;
};

export default handler;
