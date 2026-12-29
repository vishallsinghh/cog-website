import { Ratelimit } from "@upstash/ratelimit";
import type { BetterAuthRateLimitStorage } from "@better-auth/core";
import { APIError } from "better-auth/api";
import { memoryStore } from "./rate-limit.memory";
import { redis } from "./redis";

const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_SENDS_PER_WINDOW = 3;
const OTP_SENDS_PER_IP = 10;
const OTP_SEND_WINDOW_SECONDS = 15 * 60;
const OTP_MAX_WRONG_ATTEMPTS = 5;
const OTP_FAILURE_WINDOW_SECONDS = 15 * 60;
const OTP_LOCK_SECONDS = 30 * 60;
const REDIS_RETRY_AFTER_MS = 60 * 1000;

let redisDownUntil = 0;

/**
 * Runs the Redis version, or the in-memory one when Upstash fails, so an Upstash outage
 * never blocks sign-in. After a failure Redis is skipped for a minute.
 */
async function withFallback<T>(viaRedis: () => Promise<T>, viaMemory: () => T): Promise<T> {
    if (Date.now() < redisDownUntil) return viaMemory();

    try {
        return await viaRedis();
    } catch (error) {
        redisDownUntil = Date.now() + REDIS_RETRY_AFTER_MS;
        console.error("[rate-limit] Upstash failed, using in-memory limits for the next minute", error);
        return viaMemory();
    }
}

const limiters = new Map<string, Ratelimit>();

function limiterFor(window: number, max: number) {
    const id = `${max}:${window}`;
    let limiter = limiters.get(id);

    if (!limiter) {
        limiter = new Ratelimit({
            redis,
            limiter: Ratelimit.slidingWindow(max, `${window} s`),
            prefix: `cog:auth:rl:${id}`,
        });
        limiters.set(id, limiter);
    }

    return limiter;
}

export const upstashRateLimitStorage: BetterAuthRateLimitStorage = {
    async consume(key, rule) {
        const result = await withFallback<{ success: boolean; reset: number }>(
            () => limiterFor(rule.window, rule.max).limit(key),
            () => memoryStore.limit(`rl:${rule.max}:${rule.window}:${key}`, rule.max, rule.window),
        );

        if (result.success) {
            return { allowed: true, retryAfter: null };
        }

        return {
            allowed: false,
            retryAfter: Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
        };
    },
};

const otpSendLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(OTP_SENDS_PER_WINDOW, `${OTP_SEND_WINDOW_SECONDS} s`),
    prefix: "cog:otp:send",
});

const otpIpLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(OTP_SENDS_PER_IP, `${OTP_SEND_WINDOW_SECONDS} s`),
    prefix: "cog:otp:send-ip",
});

function lockTtl(phoneNumber: string) {
    const key = `cog:otp:lock:${phoneNumber}`;
    return withFallback(
        () => redis.ttl(key),
        () => memoryStore.ttl(key),
    );
}

function tooManyRequests(code: string, message: string, retryAfterSeconds: number) {
    return APIError.from("TOO_MANY_REQUESTS", {
        code,
        message: `${message} Try again in ${retryAfterSeconds} seconds.`,
    });
}

export async function assertNumberNotLocked(phoneNumber: string) {
    const ttl = await lockTtl(phoneNumber);

    if (ttl > 0) {
        throw tooManyRequests(
            "OTP_NUMBER_LOCKED",
            "Too many wrong attempts for this number.",
            ttl,
        );
    }
}

export async function assertCanSendOtp(phoneNumber: string, ip: string | null) {
    await assertNumberNotLocked(phoneNumber);

    const cooldownKey = `cog:otp:cooldown:${phoneNumber}`;
    const acquired = await withFallback(
        async () =>
            (await redis.set(cooldownKey, "1", { nx: true, ex: OTP_RESEND_COOLDOWN_SECONDS })) !== null,
        () => memoryStore.setIfAbsent(cooldownKey, OTP_RESEND_COOLDOWN_SECONDS),
    );

    if (!acquired) {
        const ttl = await withFallback(
            () => redis.ttl(cooldownKey),
            () => memoryStore.ttl(cooldownKey),
        );
        throw tooManyRequests(
            "OTP_RESEND_COOLDOWN",
            "Please wait before requesting another code.",
            Math.max(ttl, 1),
        );
    }

    const perNumber = await withFallback<{ success: boolean; reset: number }>(
        () => otpSendLimiter.limit(phoneNumber),
        () => memoryStore.limit(`cog:otp:send:${phoneNumber}`, OTP_SENDS_PER_WINDOW, OTP_SEND_WINDOW_SECONDS),
    );

    if (!perNumber.success) {
        throw tooManyRequests(
            "OTP_SEND_LIMIT",
            "Too many codes requested for this number.",
            Math.max(1, Math.ceil((perNumber.reset - Date.now()) / 1000)),
        );
    }

    if (ip) {
        const perIp = await withFallback<{ success: boolean; reset: number }>(
            () => otpIpLimiter.limit(ip),
            () => memoryStore.limit(`cog:otp:send-ip:${ip}`, OTP_SENDS_PER_IP, OTP_SEND_WINDOW_SECONDS),
        );

        if (!perIp.success) {
            throw tooManyRequests(
                "OTP_IP_LIMIT",
                "Too many codes requested from this network.",
                Math.max(1, Math.ceil((perIp.reset - Date.now()) / 1000)),
            );
        }
    }
}

export async function recordWrongOtpAttempt(phoneNumber: string) {
    const failKey = `cog:otp:fail:${phoneNumber}`;
    const lockKey = `cog:otp:lock:${phoneNumber}`;

    await withFallback(
        async () => {
            const failures = await redis.incr(failKey);

            if (failures === 1) {
                await redis.expire(failKey, OTP_FAILURE_WINDOW_SECONDS);
            }

            if (failures >= OTP_MAX_WRONG_ATTEMPTS) {
                await redis.set(lockKey, "1", { ex: OTP_LOCK_SECONDS });
                await redis.del(failKey);
            }
        },
        () => {
            if (memoryStore.increment(failKey, OTP_FAILURE_WINDOW_SECONDS) < OTP_MAX_WRONG_ATTEMPTS) return;

            memoryStore.set(lockKey, OTP_LOCK_SECONDS);
            memoryStore.delete(failKey);
        },
    );
}

export async function clearWrongOtpAttempts(phoneNumber: string) {
    const failKey = `cog:otp:fail:${phoneNumber}`;

    // Always clear the memory count too: it may hold failures from an earlier outage.
    memoryStore.delete(failKey);
    await withFallback(
        async () => {
            await redis.del(failKey);
        },
        () => undefined,
    );
}

export const OTP_ALLOWED_ATTEMPTS = OTP_MAX_WRONG_ATTEMPTS;
