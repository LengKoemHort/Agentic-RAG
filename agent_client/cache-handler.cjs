const { createClient } = require('redis');
const { serialize, deserialize } = require('node:v8');
const { NEXT_CACHE_TAGS_HEADER } = require('next/dist/lib/constants');
const {
  tagsManifest,
} = require('next/dist/server/lib/incremental-cache/tags-manifest.external');

const ONE_YEAR_SECONDS = 31536000;
const CACHE_PREFIX = (process.env.NEXT_CACHE_REDIS_PREFIX || 'agent-client').trim();
const ENTRY_PREFIX = `${CACHE_PREFIX}:next:incremental`;
const TAG_PREFIX = `${CACHE_PREFIX}:next:tags`;

let redisClientPromise;

function getRedisUrl() {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    throw new Error('REDIS_URL must be set when the shared Next.js cache is enabled.');
  }
  return redisUrl;
}

async function getRedisClient() {
  if (!redisClientPromise) {
    const client = createClient({ url: getRedisUrl() });
    client.on('error', (error) => {
      console.error('[next-cache] Redis error:', error);
    });
    redisClientPromise = client.connect().then(() => client);
  }

  return redisClientPromise;
}

function normalizeTags(tags) {
  return [...new Set((Array.isArray(tags) ? tags : [tags]).flat().filter(Boolean).map(String))];
}

function getEntryKey(cacheKey) {
  return `${ENTRY_PREFIX}:${cacheKey}`;
}

function getTagKey(tag) {
  return `${TAG_PREFIX}:${tag}`;
}

function parseHeaderTags(headers) {
  if (!headers || typeof headers !== 'object') {
    return [];
  }

  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== NEXT_CACHE_TAGS_HEADER) {
      continue;
    }

    if (typeof value === 'string') {
      return normalizeTags(value.split(','));
    }

    if (Array.isArray(value)) {
      return normalizeTags(value.flatMap((item) => String(item).split(',')));
    }
  }

  return [];
}

function getRelevantTags(value, ctx) {
  if (!value) {
    return [];
  }

  if (value.kind === 'FETCH') {
    return normalizeTags([...(value.tags || []), ...((ctx && ctx.tags) || []), ...((ctx && ctx.softTags) || [])]);
  }

  return parseHeaderTags(value.headers);
}

async function readTagStates(client, tags) {
  const normalizedTags = normalizeTags(tags);
  if (normalizedTags.length === 0) {
    return new Map();
  }

  const rawStates = await client.mGet(normalizedTags.map(getTagKey));
  const states = new Map();

  normalizedTags.forEach((tag, index) => {
    const raw = rawStates[index];
    if (!raw) {
      return;
    }

    try {
      states.set(tag, JSON.parse(raw));
    } catch (error) {
      console.warn(`[next-cache] Ignoring invalid tag state for ${tag}:`, error);
    }
  });

  return states;
}

function applyTagStates(states) {
  for (const [tag, state] of states.entries()) {
    if (!state || (typeof state.stale !== 'number' && typeof state.expired !== 'number')) {
      continue;
    }

    tagsManifest.set(tag, state);
  }
}

function getTtlSeconds(value) {
  if (!value) {
    return 60;
  }

  if (value.kind === 'FETCH') {
    return Math.max(Number(value.revalidate) || 1, 1);
  }

  if (value.kind === 'IMAGE') {
    return Math.max(Number(value.revalidate) || ONE_YEAR_SECONDS, 1);
  }

  return ONE_YEAR_SECONDS;
}

function encodePayload(payload) {
  return Buffer.from(serialize(payload)).toString('base64');
}

function decodePayload(payload) {
  return deserialize(Buffer.from(payload, 'base64'));
}

module.exports = class RedisIncrementalCacheHandler {
  constructor(options) {
    this.options = options;
    this.pendingSets = new Map();
  }

  async get(cacheKey, ctx) {
    const pendingSet = this.pendingSets.get(cacheKey);
    if (pendingSet) {
      await pendingSet;
    }

    const client = await getRedisClient();
    const encoded = await client.get(getEntryKey(cacheKey));
    if (!encoded) {
      return null;
    }

    let entry;
    try {
      entry = decodePayload(encoded);
    } catch (error) {
      console.warn(`[next-cache] Dropping unreadable cache entry for ${cacheKey}:`, error);
      await client.del(getEntryKey(cacheKey));
      return null;
    }

    const tagStates = await readTagStates(client, getRelevantTags(entry.value, ctx));
    applyTagStates(tagStates);
    return entry;
  }

  async set(cacheKey, data, ctx) {
    if (!data) {
      return;
    }

    const client = await getRedisClient();
    const value = data.kind === 'FETCH'
      ? {
          ...data,
          tags: ctx.fetchCache ? normalizeTags(ctx.tags || []) : [],
        }
      : data;

    const payload = {
      lastModified: Date.now(),
      value,
    };

    const pendingSet = client.set(getEntryKey(cacheKey), encodePayload(payload), {
      EX: getTtlSeconds(value),
    });

    this.pendingSets.set(cacheKey, pendingSet);

    try {
      await pendingSet;
    } finally {
      this.pendingSets.delete(cacheKey);
    }
  }

  async revalidateTag(tags, durations) {
    const normalizedTags = normalizeTags(tags);
    if (normalizedTags.length === 0) {
      return;
    }

    const client = await getRedisClient();
    const existingStates = await readTagStates(client, normalizedTags);
    const now = Date.now();
    const updates = new Map();
    const pipeline = client.multi();

    for (const tag of normalizedTags) {
      const nextState = {
        ...(existingStates.get(tag) || {}),
      };

      if (durations) {
        nextState.stale = now;
        if (durations.expire !== undefined) {
          nextState.expired = now + durations.expire * 1000;
        }
      } else {
        nextState.expired = now;
      }

      updates.set(tag, nextState);
      pipeline.set(getTagKey(tag), JSON.stringify(nextState));
    }

    await pipeline.exec();
    applyTagStates(updates);
  }

  resetRequestCache() {}
};
