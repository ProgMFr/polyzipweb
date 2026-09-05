import { mkdtemp, realpath, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function createFixture() {
  const parent = await realpath(os.tmpdir());
  const directory = await mkdtemp(path.join(parent, "polyzip-tooling-"));
  return {
    directory,
    async cleanup() {
      const resolved = path.resolve(directory);
      if (path.dirname(resolved) !== parent || !path.basename(resolved).startsWith("polyzip-tooling-")) {
        throw new Error("Refusing to clean a path outside this test's generated temporary fixture.");
      }
      await rm(resolved, { recursive: true, force: true });
    },
  };
}

export async function closeServer(server) {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
