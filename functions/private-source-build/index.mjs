export function getWorkerEnvironment() {
  return {};
}

export function createPrivateSourceBuildHandler() {
  return {
    async fetch() {
      return new Response(JSON.stringify({error: 'NOT_IMPLEMENTED'}), {
        status: 501,
        headers: {'content-type': 'application/json'},
      });
    },
  };
}

export default createPrivateSourceBuildHandler();
