import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const base = {
  NODE_ENV: "test",
  DATABASE_URL: "postgres://localhost:5432/x",
  JWT_ACCESS_SECRET: "0123456789abcdef0123",
  S3_ENDPOINT: "http://localhost:9000",
  S3_BUCKET: "proofs",
  S3_ACCESS_KEY: "k",
  S3_SECRET_KEY: "s",
};
const prodBase = { ...base, NODE_ENV: "production", REDIS_URL: "redis://localhost:6379" };

describe("env boot rules", () => {
  it("throws for the mock provider with DEMO_MODE=false", () => {
    expect(() => parseEnv({ ...base, PAYMENT_PROVIDER: "mock", DEMO_MODE: "false" })).toThrow();
  });

  it("allows the mock provider in production only with DEMO_MODE=true", () => {
    const prod = { ...prodBase, PAYMENT_PROVIDER: "mock" };
    expect(() => parseEnv(prod)).toThrow();
    expect(parseEnv({ ...prod, DEMO_MODE: "true" })).toMatchObject({
      DEMO_MODE: true,
      PAYMENT_PROVIDER: "mock",
      RUN_WORKER_IN_PROCESS: true,
    });
  });

  it("defaults DEMO_MODE and the in-process worker by environment", () => {
    expect(parseEnv(base)).toMatchObject({ DEMO_MODE: true, RUN_WORKER_IN_PROCESS: true });
    expect(parseEnv({ ...prodBase, MIDTRANS_SERVER_KEY: "production-server-key", MIDTRANS_IS_PRODUCTION: "true" })).toMatchObject({
      DEMO_MODE: false,
      PAYMENT_PROVIDER: "midtrans",
      RUN_WORKER_IN_PROCESS: false,
    });
  });

  it("defaults to schema public and 5 connections, also when the values are empty", () => {
    const defaults = { DATABASE_SCHEMA: "public", DATABASE_POOL_MAX: 5 };
    expect(parseEnv(base)).toMatchObject(defaults);
    expect(parseEnv({ ...base, DATABASE_SCHEMA: "", DATABASE_POOL_MAX: "" })).toMatchObject(defaults);
    expect(parseEnv({ ...base, DATABASE_SCHEMA: "online", DATABASE_POOL_MAX: "3" })).toMatchObject({
      DATABASE_SCHEMA: "online",
      DATABASE_POOL_MAX: 3,
    });
  });

  it.each(["Online", "on-line", 'a"b', "online; DROP SCHEMA public", "1online"])("rejects the schema name %s", (name) => {
    expect(() => parseEnv({ ...base, DATABASE_SCHEMA: name })).toThrow();
  });

  it("rejects a pool of one connection, which would block the outbox worker", () => {
    expect(() => parseEnv({ ...base, DATABASE_POOL_MAX: "1" })).toThrow();
  });

  it("requires a Midtrans server key when Midtrans is selected", () => {
    expect(() => parseEnv({ ...base, PAYMENT_PROVIDER: "midtrans" })).toThrow();
    expect(parseEnv({ ...base, PAYMENT_PROVIDER: "midtrans", MIDTRANS_SERVER_KEY: "SB-Mid-server-test" })).toMatchObject({
      PAYMENT_PROVIDER: "midtrans",
      MIDTRANS_IS_PRODUCTION: false,
    });
    expect(() => parseEnv({ ...base, MIDTRANS_SERVER_KEY: "SB-Mid-server-test", MIDTRANS_IS_PRODUCTION: "true" })).toThrow();
  });
});
