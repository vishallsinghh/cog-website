import { Redis } from "@upstash/redis";
import { redisEnv } from "./env";

const env = redisEnv();

// Fail fast: rate-limit.ts falls back to in-memory limits when Upstash is unreachable.
export const redis = new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
    retry: { retries: 1, backoff: () => 100 },
    signal: () => AbortSignal.timeout(2000),
});
