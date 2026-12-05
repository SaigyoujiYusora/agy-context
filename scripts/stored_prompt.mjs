import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseProtoFields } from './protobuf.mjs';

const APP_DATA_DIR = process.env.ANTIGRAVITY_APP_DATA_DIR || path.join(os.homedir(), '.gemini', 'antigravity');
const VALID_CID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const promptSourcesCache = new Map();
const transcriptSystemCache = new Map();
const CACHE_MAX = 8;

const text = (fields, tag) => fields.find(field => field.fieldNo === tag && field.wireType === 2)?.value.toString('utf8') || '';
const integer = (fields, tag) => Number(fields.find(field => field.fieldNo === tag && field.wireType === 0)?.value || 0);

function statStamp(filePath, includeWal = false) {
  let base = '0:0';
  try {
    const st = fs.statSync(filePath);
    base = `${st.mtimeMs}:${st.size}`;
  } catch {}
  if (!includeWal) return base;
  let wal = '0:0';
  try {
    const wst = fs.statSync(`${filePath}-wal`);
    wal = `${wst.mtimeMs}:${wst.size}`;
  } catch {}
  return `${base}:${wal}`;
}

function decodeToolCall(buffer) {
  const fields = parseProtoFields(buffer);
  return { name: text(fields, 2), argumentsJson: text(fields, 3) };
}

function decodeMessage(buffer) {
  const fields = parseProtoFields(buffer);
  return {
    source: integer(fields, 2),
    prompt: text(fields, 3),
    numTokens: integer(fields, 4),
    toolCalls: fields.filter(field => field.fieldNo === 6 && field.wireType === 2).map(field => decodeToolCall(field.value)),
    toolCallId: text(fields, 7),
    thinking: text(fields, 11) || text(fields, 17),
    stepIndex: fields.some(field => field.fieldNo === 18) ? integer(fields, 18) : null
  };
}

function decodeTool(buffer) {
  const fields = parseProtoFields(buffer);
  return {
    name: text(fields, 1),
    description: text(fields, 2),
    jsonSchemaString: text(fields, 3),
    responseJsonSchemaString: text(fields, 9)
  };
}

// ChatModelMetadata.system_prompt is the serialized request text, not a template.
export function readStoredSystemPrompt(dataRoot, conversationId) {
  const file = path.join(dataRoot, 'conversations', `${conversationId}.db`);
  if (!fs.existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare('SELECT idx,data FROM gen_metadata ORDER BY idx DESC').iterate();
    for (const row of rows) {
      const chat = parseProtoFields(Buffer.from(row.data)).find(field => field.fieldNo === 1 && field.wireType === 2);
      if (!chat) continue;
      const fields = parseProtoFields(chat.value);
      const system = fields.find(field => field.fieldNo === 1 && field.wireType === 2);
      if (!system) continue;
      return {
        source: `conversations/${conversationId}.db · gen_metadata[${row.idx}].chatModel.systemPrompt`,
        kind: 'captured-system',
        provenance: 'request-metadata',
        invocationIndex: row.idx,
        text: system.value.toString('utf8'),
        byteLength: system.value.length,
        sectionCount: fields.filter(field => field.fieldNo === 16 && field.wireType === 2).length,
        sectionTitles: fields.filter(field => field.fieldNo === 16 && field.wireType === 2).map(field => text(parseProtoFields(field.value), 1)),
        requestMessages: fields.filter(field => field.fieldNo === 2 && field.wireType === 2).map(field => decodeMessage(field.value)),
        requestTools: fields.filter(field => field.fieldNo === 8 && field.wireType === 2).map(field => decodeTool(field.value))
      };
    }
    return null;
  } finally {
    db.close();
  }
}

export function getPromptSourcesRevision(conversationId, dbContentSig = '') {
  if (!VALID_CID_RE.test(conversationId || '')) return 'invalid';
  const dbFile = path.join(APP_DATA_DIR, 'conversations', `${conversationId}.db`);
  const cached = promptSourcesCache.get(conversationId);
  let dbKey = '';
  let dbMatches = false;
  if (dbContentSig) {
    dbKey = `sig:${dbContentSig}`;
    if (cached && cached.dbContentSig === dbContentSig) {
      dbMatches = true;
    } else if (cached && !cached.dbContentSig && cached.dbStat && cached.dbStat === statStamp(dbFile, true)) {
      cached.dbContentSig = dbContentSig;
      dbMatches = true;
    }
  } else {
    dbKey = statStamp(dbFile, true);
    dbMatches = Boolean(cached && cached.dbStat === dbKey);
  }
  const transcriptRev = (dbMatches && cached.hasStored)
    ? 'stored'
    : statStamp(path.join(APP_DATA_DIR, 'brain', conversationId, '.system_generated', 'logs', 'transcript_full.jsonl'), false);
  return `${dbKey}|${transcriptRev}`;
}

export function getPromptSources(conversationId, dbContentSig = '') {
  if (!VALID_CID_RE.test(conversationId || '')) return { captured: false, sources: [], warnings: [] };
  const dbFile = path.join(APP_DATA_DIR, 'conversations', `${conversationId}.db`);
  const cached = promptSourcesCache.get(conversationId);
  let curDbStat = '';
  let dbHit = false;
  if (cached) {
    if (dbContentSig) {
      if (cached.dbContentSig === dbContentSig) {
        dbHit = true;
      } else if (!cached.dbContentSig) {
        curDbStat = statStamp(dbFile, true);
        if (cached.dbStat === curDbStat) {
          cached.dbContentSig = dbContentSig;
          dbHit = true;
        }
      }
    } else {
      curDbStat = statStamp(dbFile, true);
      if (cached.dbStat === curDbStat) dbHit = true;
    }
  }
  const transcriptFile = path.join(APP_DATA_DIR, 'brain', conversationId, '.system_generated', 'logs', 'transcript_full.jsonl');
  if (dbHit) {
    const tRev = cached.hasStored ? 'stored' : statStamp(transcriptFile, false);
    if (cached.transcriptRev === tRev) {
      promptSourcesCache.delete(conversationId);
      promptSourcesCache.set(conversationId, cached);
      return cached.value;
    }
  }

  const freshDbStat = curDbStat || statStamp(dbFile, true);
  const sources = [];
  const warnings = [];
  let stored = null;
  try {
    stored = readStoredSystemPrompt(APP_DATA_DIR, conversationId);
    if (stored) sources.push(stored);
  } catch (error) {
    warnings.push('读取宿主请求记录失败：' + error.message);
  }

  if (!stored) {
    try {
      const stat = fs.statSync(transcriptFile);
      const key = `${stat.mtimeMs}:${stat.size}`;
      let tCached = transcriptSystemCache.get(transcriptFile);
      if (tCached?.key !== key) {
        const entries = [];
        const fd = fs.openSync(transcriptFile, 'r');
        const buf = Buffer.alloc(Math.min(stat.size, 8 * 1024 * 1024));
        try { fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
        let raw = buf.toString('utf8');
        if (stat.size > buf.length) raw = raw.slice(0, raw.lastIndexOf('\n'));
        for (const line of raw.split(/\r?\n/)) {
          let item;
          try { item = JSON.parse(line); } catch { continue; }
          if (item.role === 'system' && typeof item.content === 'string') {
            entries.push({ source: transcriptFile, kind: 'captured-system', text: item.content });
          }
        }
        tCached = { key, entries };
        transcriptSystemCache.delete(transcriptFile);
        while (transcriptSystemCache.size >= CACHE_MAX) {
          transcriptSystemCache.delete(transcriptSystemCache.keys().next().value);
        }
        transcriptSystemCache.set(transcriptFile, tCached);
      }
      sources.push(...tCached.entries);
    } catch {}
  }

  const hasStored = Boolean(stored);
  const transcriptRev = hasStored ? 'stored' : statStamp(transcriptFile, false);
  const result = { captured: sources.some(s => s.kind === 'captured-system'), sources, warnings };
  promptSourcesCache.delete(conversationId);
  while (promptSourcesCache.size >= CACHE_MAX) {
    promptSourcesCache.delete(promptSourcesCache.keys().next().value);
  }
  promptSourcesCache.set(conversationId, {
    dbStat: freshDbStat,
    dbContentSig: dbContentSig || '',
    transcriptRev,
    hasStored,
    value: result
  });
  return result;
}
