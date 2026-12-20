import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  auth: true,
  functions: {
    mcp: {
      name: "Slopboy Remote MCP",
      source: "./functions/mcp/index.ts",
      runtime: "nodejs24",
      env: {
        MCP_OAUTH_ISSUER: {
          value: process.env.MCP_OAUTH_ISSUER,
          required: false,
        },
        MCP_OAUTH_RESOURCE: {
          value: process.env.MCP_OAUTH_RESOURCE,
          required: true,
        },
        MCP_APPROVAL_ORIGIN: {
          value: process.env.MCP_APPROVAL_ORIGIN,
          required: false,
        },
      },
    },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
