export interface Config {
  anchorBaseUrl: string;
  anchorToken: string;
  mcpToken: string;
  host: string;
  port: number;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

function parsePort(value: string | undefined): number {
  if (!value) {
    return 8000;
  }
  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${value}`);
  }
  return port;
}

export function loadConfig(): Config {
  return {
    anchorBaseUrl: (process.env.ANCHOR_BASE_URL ?? "http://anchor:3000").replace(/\/+$/, ""),
    anchorToken: requiredEnv("ANCHOR_TOKEN"),
    mcpToken: requiredEnv("ANCHOR_MCP_TOKEN"),
    host: process.env.HOST ?? "0.0.0.0",
    port: parsePort(process.env.PORT),
  };
}
