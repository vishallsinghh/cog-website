/**
 * In-memory stand-in for the Redis commands rate-limit.ts uses, for when Upstash is
 * unreachable. Counts are per server instance and lost on restart, so the limits are
 * weaker than the Redis ones.
 */
const MAX_ENTRIES = 10_000;

type Entry = { count: number; expiresAt: number };

const entries = new Map<string, Entry>();

function read(key: string) {
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt > Date.now()) return entry;

    entries.delete(key);
    return undefined;
}

function write(key: string, entry: Entry) {
    if (!entries.has(key) && entries.size >= MAX_ENTRIES) {
        const now = Date.now();
        for (const [id, { expiresAt }] of entries) {
            if (expiresAt <= now) entries.delete(id);
        }
        // Still full of live entries: drop the oldest so memory stays bounded.
        const oldest = entries.keys().next();
        if (entries.size >= MAX_ENTRIES && !oldest.done) entries.delete(oldest.value);
    }

    entries.set(key, entry);
}

export const memoryStore = {
    /** Seconds left, or 0 when the key is not set. */
    ttl(key: string) {
        const entry = read(key);
        return entry ? Math.ceil((entry.expiresAt - Date.now()) / 1000) : 0;
    },
    set(key: string, seconds: number) {
        write(key, { count: 1, expiresAt: Date.now() + seconds * 1000 });
    },
    /** Returns false when the key is already set. */
    setIfAbsent(key: string, seconds: number) {
        if (read(key)) return false;
        this.set(key, seconds);
        return true;
    },
    /** Adds one. The window starts at the first call and is not extended. */
    increment(key: string, seconds: number) {
        const entry = read(key);
        if (!entry) {
            this.set(key, seconds);
            return 1;
        }
        entry.count += 1;
        return entry.count;
    },
    delete(key: string) {
        entries.delete(key);
    },
    limit(key: string, max: number, seconds: number) {
        const count = this.increment(key, seconds);
        return { success: count <= max, reset: Date.now() + this.ttl(key) * 1000 };
    },
};
