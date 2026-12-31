// ==UserScript==
// @name         Krillion Companion
// @namespace    https://github.com/ullamua/krillion-companion
// @version      2.0.2
// @description  Answer lookup, rarity sorting, history recovery and Puffer Party suggestions for Krillion.
// @author       ullamua
// @homepageURL  https://github.com/ullamua/krillion-companion
// @supportURL   https://github.com/ullamua/krillion-companion/issues
// @match        https://krillion.io/*
// @run-at       document-start
// @sandbox      raw
// @inject-into  page
// @grant        none
// @updateURL    https://raw.githubusercontent.com/ullamua/krillion-companion/main/krillion-companion.user.js
// @downloadURL  https://raw.githubusercontent.com/ullamua/krillion-companion/main/krillion-companion.user.js
// ==/UserScript==

(() => {
  'use strict';

  const VERSION = '2.0.2';
  const DB_KEY = 'krillion-companion:answers:v2';
  const PREF_KEY = 'krillion-companion:preferences:v1';
  const ARCHIVE_CACHE_KEY = 'krillion-companion:archive-index:v1';
  // Historical Daily Dive samples are attributed in the README under CC BY 4.0.
  const HISTORY_URL = 'https://raw.githubusercontent.com/StruggleYang/krillion-dataset/main/data/krillion_dives.json';
  const ARCHIVE_INDEX_URL = 'https://krilliongame.com/data/v2/search/prompts.json';
  const DAY = 86400000;
  const HOUR = 3600000;
  const MAX_DB_CHARS = 1600000;
  const MAX_QUESTIONS = 1800;
  const MAX_ANSWERS = 120;
  const PACKS = {
    '/unlimited': { id: 'classic', name: 'Unlimited', api: '/api/unlimited' },
    '/unlimited/classic': { id: 'classic', name: 'Unlimited', api: '/api/unlimited' },
    '/lexicon': { id: 'lexicon', name: 'Words & Language' },
    '/movies': { id: 'movies', name: 'Movies' },
    '/sports': { id: 'sports', name: 'Sports' },
    '/geography': { id: 'geography', name: 'Geography' }
  };
  const TIERS = new Map([
    ['One in a Krillion', { id: 'krillion', score: 100 }],
    ['Deep Cut', { id: 'deepcut', score: 85 }],
    ['Deep cut', { id: 'deepcut', score: 85 }],
    ['Rare', { id: 'rare', score: 60 }],
    ['Schooler', { id: 'schooler', score: 30 }],
    ['Too Clever', { id: 'tooclever', score: 15 }],
    ['Too clever', { id: 'tooclever', score: 15 }],
    ['Plankton', { id: 'plankton', score: 10 }]
  ]);
  const TIER_NAMES = new Map([...TIERS.values()].map(item => [item.id, item.id === 'krillion' ? 'One in a Krillion' : item.id === 'deepcut' ? 'Deep Cut' : item.id === 'tooclever' ? 'Too Clever' : item.id[0].toUpperCase() + item.id.slice(1)]));
  const state = {
    db: new Map(),
    meta: { historyFetchedAt: 0, archiveFetchedAt: 0 },
    prefs: { order: 'rare' },
    archiveIndex: new Map(),
    shuffleRanks: new Map(),
    historyPromise: null,
    requestCache: new Map(),
    archivePromise: null,
    archiveRetryAt: 0,
    saveTimer: null,
    historyRetryAt: 0,
    current: null,
    rows: [],
    diagnostics: [],
    loadId: 0,
    panel: null,
    host: null,
    originDocument: document,
    popup: null,
    party: null,
    partyFeedId: 0,
    observedPuzzle: null,
    observationId: 0,
    timers: [],
    filter: '',
    dailyResetsAt: 0,
    dailyRefreshDue: 0
  };
  const nativeFetch = window.fetch.bind(window);

  function questionKey(value) {
    return String(value ?? '').normalize('NFKC')
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '').toLowerCase();
  }

  function answerKey(value) {
    return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
      .toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  }

  function sourceRank(source) {
    return ({ party: 7, live: 6, pack: 6, dataset: 4, archive: 3, popularity: 2, saved: 1 })[source] ?? 0;
  }

  function cleanAnswer(item, fallback = {}) {
    if (!item || typeof item.answer !== 'string') return null;
    const answer = item.answer.trim();
    if (!answer || answer.length > 70) return null;
    const score = Number.isFinite(item.score) && item.score > 0 && item.score <= 100 ? item.score : null;
    const count = Number.isSafeInteger(item.count) && item.count > 0 ? item.count : null;
    const tier = typeof item.tier === 'string' ? item.tier : (score === 100 ? 'krillion' : '');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(item.date ?? fallback.date ?? '') ? (item.date ?? fallback.date) : '';
    return {
      answer,
      score,
      count,
      tier,
      date,
      source: item.source ?? fallback.source ?? 'saved'
    };
  }

  function readStore() {
    try {
      const saved = JSON.parse(localStorage.getItem(DB_KEY) || 'null');
      if (!saved || saved.version !== 2 || !Array.isArray(saved.entries)) return;
      state.meta = { ...state.meta, ...(saved.meta ?? {}) };
      for (const entry of saved.entries.slice(-MAX_QUESTIONS)) {
        const key = questionKey(entry?.question);
        if (!key || !Array.isArray(entry.answers)) continue;
        const answers = new Map();
        for (const raw of entry.answers.slice(0, MAX_ANSWERS)) {
          const item = cleanAnswer(raw);
          const id = answerKey(item?.answer);
          if (item && id && !answers.has(id)) answers.set(id, item);
        }
        if (answers.size) state.db.set(key, { question: entry.question, answers: [...answers.values()], updatedAt: Number(entry.updatedAt) || 0 });
      }
      const archiveCache = JSON.parse(localStorage.getItem(ARCHIVE_CACHE_KEY) || 'null');
      if (archiveCache && Array.isArray(archiveCache.entries) && Date.now() - archiveCache.savedAt < 12 * HOUR) {
        state.archiveIndex = new Map(archiveCache.entries.filter(item => Array.isArray(item) && item.length === 2));
      }
    } catch { addDiagnostic('Saved answers could not be read. A fresh cache will be created.'); }
  }

  function saveStore() {
    try {
      const candidates = [...state.db.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_QUESTIONS);
      const meta = JSON.stringify(state.meta);
      const encoded = [];
      let size = meta.length + 80;
      for (const entry of candidates) {
        const value = JSON.stringify({ ...entry, answers: entry.answers.slice(0, MAX_ANSWERS) });
        if (size + value.length + 1 > MAX_DB_CHARS) continue;
        encoded.push(value);
        size += value.length + 1;
      }
      const raw = `{"version":2,"savedAt":${Date.now()},"meta":${meta},"entries":[${encoded.join(',')}]}`;
      localStorage.setItem(DB_KEY, raw);
    } catch { addDiagnostic('Browser storage is full or unavailable. Current-session answers still work.'); }
  }

  function scheduleStoreSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      state.saveTimer = null;
      saveStore();
    }, 650);
  }

  function readPreferences() {
    try {
      const prefs = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
      if (prefs && ['rare', 'common', 'alpha', 'reverse', 'short', 'long', 'shuffle'].includes(prefs.order)) state.prefs.order = prefs.order;
    } catch { /* Preferences are optional. */ }
  }

  function savePreferences() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(state.prefs)); } catch { /* Preferences are optional. */ }
  }

  function limitAnswerMix(items, limit = MAX_ANSWERS) {
    const groups = new Map();
    for (const item of items) {
      const score = item.score ?? 'unscored';
      if (!groups.has(score)) groups.set(score, []);
      groups.get(score).push(item);
    }
    const orderedGroups = [...groups.entries()].sort((a, b) => {
      if (a[0] === 'unscored') return 1;
      if (b[0] === 'unscored') return -1;
      return b[0] - a[0];
    }).map(([, group]) => group);
    const selected = [];
    for (let index = 0; selected.length < limit; index++) {
      let found = false;
      for (const group of orderedGroups) {
        if (group[index]) {
          selected.push(group[index]);
          found = true;
          if (selected.length === limit) break;
        }
      }
      if (!found) break;
    }
    return selected;
  }

  function mergeAnswers(question, records, fallback = {}) {
    const key = questionKey(question);
    if (!key || !Array.isArray(records)) return 0;
    const previous = state.db.get(key);
    const merged = new Map((previous?.answers ?? []).map(item => [answerKey(item.answer), item]));
    let added = 0;
    for (const raw of records) {
      const item = cleanAnswer(raw, fallback);
      const id = answerKey(item?.answer);
      if (!item || !id) continue;
      const old = merged.get(id);
      const newer = !old || item.date > old.date;
      if (!old || sourceRank(item.source) > sourceRank(old.source) ||
        (sourceRank(item.source) === sourceRank(old.source) && newer) ||
        (old.score === null && item.score !== null && sourceRank(item.source) >= sourceRank(old.source))) {
        merged.set(id, item);
        added++;
      }
    }
    if (!merged.size) return 0;
    const answers = limitAnswerMix([...merged.values()], MAX_ANSWERS).sort((a, b) => {
      if (a.score !== null && b.score !== null) return b.score - a.score || a.answer.localeCompare(b.answer);
      if (a.score !== null) return -1;
      if (b.score !== null) return 1;
      if (a.count !== null && b.count !== null) return a.count - b.count;
      return a.answer.localeCompare(b.answer);
    });
    state.db.set(key, { question: previous?.question ?? question, answers, updatedAt: Date.now() });
    return added;
  }

  function combineAnswers(...groups) {
    const merged = new Map();
    for (const group of groups) {
      for (const raw of group ?? []) {
        const item = cleanAnswer(raw);
        const id = answerKey(item?.answer);
        if (!item || !id) continue;
        const old = merged.get(id);
        if (!old || sourceRank(item.source) > sourceRank(old.source) ||
          (sourceRank(item.source) === sourceRank(old.source) && item.date >= old.date)) merged.set(id, item);
      }
    }
    return limitAnswerMix([...merged.values()], MAX_ANSWERS);
  }

  function tierFromScore(score) {
    if (score >= 100) return 'krillion';
    if (score >= 85) return 'deepcut';
    if (score >= 60) return 'rare';
    if (score >= 30) return 'schooler';
    if (score >= 15) return 'tooclever';
    if (score >= 10) return 'plankton';
    return '';
  }

  function recordsFromList(items, source, date) {
    if (!Array.isArray(items)) return [];
    return items.map(item => {
      const score = Number.isFinite(item?.score) ? item.score : null;
      return cleanAnswer({ ...item, score, source, date: item?.date ?? date, tier: item?.tier || (score !== null ? tierFromScore(score) : '') });
    }).filter(Boolean);
  }

  function addDiagnostic(message) {
    if (!message) return;
    state.diagnostics.push(`${new Date().toLocaleTimeString()}  ${message}`);
    state.diagnostics = state.diagnostics.slice(-30);
  }

  async function fetchText(url, options = {}, limit = 16000000) {
    const controller = new AbortController();
    const timeoutMs = options.timeout ?? 22000;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
      const response = await nativeFetch(url, {
        credentials: options.credentials ?? 'omit',
        cache: options.cache ?? 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
        headers: options.headers ?? {}
      });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      const length = Number(response.headers.get('content-length'));
      if (length > limit) throw new Error('Response is larger than the allowed limit');
      const text = await response.text();
      if (text.length > limit) throw new Error('Response is larger than the allowed limit');
      return text;
    } catch (error) {
      if (timedOut && error.name === 'AbortError') throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds`);
      throw error;
    } finally { clearTimeout(timeout); }
  }

  async function fetchJson(url, options = {}) {
    return JSON.parse(await fetchText(url, options, options.limit ?? 16000000));
  }

  function cachedJson(url, options = {}) {
    const existing = state.requestCache.get(url);
    if (existing) return existing;
    const pending = fetchJson(url, options).catch(error => {
      state.requestCache.delete(url);
      throw error;
    });
    state.requestCache.set(url, pending);
    while (state.requestCache.size > 24) state.requestCache.delete(state.requestCache.keys().next().value);
    return pending;
  }

  async function gameJson(path, signal, unlock) {
    const response = await nativeFetch(path, {
      credentials: 'same-origin', cache: 'no-store', signal,
      headers: unlock ? { 'x-krillion-unlock': unlock } : {}
    });
    if (!response.ok) {
      const error = new Error(response.status === 402 ? 'This puzzle is locked. Open it in Krillion first.' : `Krillion returned HTTP ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function syncDailyDataset(options = {}) {
    if (state.historyPromise) return state.historyPromise;
    if (Date.now() - state.meta.historyFetchedAt < DAY) return;
    if (Date.now() < state.historyRetryAt) throw new Error('Historical dataset retry is paused after a recent failure.');
    state.historyPromise = (async () => {
      if (!options.silent) setStatus('Updating the historical answer database...');
      try {
        const dives = await fetchJson(HISTORY_URL, { limit: 22000000, timeout: 25000 });
        if (!Array.isArray(dives)) throw new Error('Unexpected dataset format');
        let questions = 0;
        let processed = 0;
        for (const dive of dives.slice(0, 1800)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dive?.date ?? '') || !Array.isArray(dive.prompts)) continue;
          for (const prompt of dive.prompts) {
            if (typeof prompt?.q !== 'string' || !Array.isArray(prompt.tiers)) continue;
            const records = [];
            for (const tier of prompt.tiers) {
              const info = TIERS.get(tier?.name);
              if (!info || !Array.isArray(tier.picks)) continue;
              for (const answer of tier.picks.slice(0, 35)) {
                if (typeof answer === 'string') records.push({ answer, score: info.score, tier: info.id, source: 'dataset', date: dive.date });
              }
            }
            if (records.length) {
              mergeAnswers(prompt.q, records);
              questions++;
            }
          }
          if (++processed % 35 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (!questions) throw new Error('No usable historical records were found');
        state.meta.historyFetchedAt = Date.now();
        state.historyRetryAt = 0;
        saveStore();
        addDiagnostic(`Historical dataset refreshed. ${questions} question records imported.`);
      } catch (error) {
        state.historyRetryAt = Date.now() + 30 * 60 * 1000;
        addDiagnostic(`Historical dataset unavailable: ${error.message}`);
        throw error;
      } finally {
        state.historyPromise = null;
        render();
      }
    })();
    return state.historyPromise;
  }

  function parseArchiveIndex(dives) {
    if (!Array.isArray(dives)) throw new Error('Invalid archive index');
    const index = new Map();
    for (const dive of dives) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dive?.date ?? '') || !Array.isArray(dive.prompts)) continue;
      for (const prompt of dive.prompts) {
        if (typeof prompt?.text !== 'string' || !prompt.text.trim() || !/^p[1-9]\d*$/.test(prompt.id) ||
          !Number.isSafeInteger(prompt.total) || !Array.isArray(prompt.sample)) continue;
        const sample = [];
        for (const row of prompt.sample.slice(0, 6)) {
          if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim()) continue;
          if (dive.kind === 'selections') {
            if (Number.isSafeInteger(row[1]) && row[1] > 0) sample.push({ answer: row[0], count: row[1], source: 'archive', date: dive.date });
          } else if (TIERS.get(row[1])?.score === row[2]) {
            sample.push({ answer: row[0], score: row[2], tier: TIERS.get(row[1]).id, source: 'archive', date: dive.date });
          }
        }
        if (!sample.length) continue;
        const key = questionKey(prompt.text);
        const old = index.get(key);
        if (!old || old.date < dive.date) index.set(key, {
          date: dive.date, kind: dive.kind ?? 'pending', id: prompt.id,
          total: prompt.total, sample, text: prompt.text
        });
      }
    }
    return index;
  }

  async function syncArchiveIndex() {
    if (state.archivePromise) return state.archivePromise;
    if (Date.now() - state.meta.archiveFetchedAt < 12 * HOUR && state.archiveIndex.size) return;
    if (Date.now() < state.archiveRetryAt) throw new Error('Archive retry is paused after a recent failure.');
    state.archivePromise = (async () => {
      try {
        const dives = await fetchJson(ARCHIVE_INDEX_URL, { limit: 1400000, timeout: 30000 });
        state.archiveIndex = parseArchiveIndex(dives);
        if (!state.archiveIndex.size) throw new Error('The archive index contained no usable questions');
        state.meta.archiveFetchedAt = Date.now();
        state.archiveRetryAt = 0;
        try {
          const entries = [...state.archiveIndex].map(([key, value]) => [key, { ...value, sample: value.sample.slice(0, 3) }]);
          const cache = JSON.stringify({ savedAt: Date.now(), entries });
          if (cache.length <= 700000) localStorage.setItem(ARCHIVE_CACHE_KEY, cache);
        } catch { addDiagnostic('Archive index could not be cached.'); }
        saveStore();
        addDiagnostic(`Archive index refreshed. ${state.archiveIndex.size} questions indexed.`);
      } catch (error) {
        state.archiveRetryAt = Date.now() + 15 * 60 * 1000;
        addDiagnostic(`Archive index unavailable: ${error.message}`);
        throw error;
      } finally {
        state.archivePromise = null;
        render();
      }
    })();
    return state.archivePromise;
  }

  async function archiveAnswers(question, source) {
    const key = questionKey(question);
    const date = source.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return [];
    if (source.kind === 'selections') {
      const data = await cachedJson(`https://krilliongame.com/data/player-selections-${date}.json`, { limit: 13000000 });
      const rows = data?.date === date ? data.prompts?.[source.id] : null;
      if (!Array.isArray(rows) || rows.length !== source.total ||
        !source.sample.every(sample => rows.some(row => row?.[0] === sample.answer && row[1] === sample.count))) {
        throw new Error('Archive sample verification failed');
      }
      return rows.filter(row => Array.isArray(row) && typeof row[0] === 'string' && Number.isSafeInteger(row[1]) && row[1] > 0)
        .map(row => ({ answer: row[0], count: row[1], source: 'archive', date }));
    }

    const base = `https://krilliongame.com/data/v2/${date}/`;
    try {
      const manifest = await cachedJson(`${base}manifest.json`, { limit: 1200000 });
      const prompt = manifest?.version === 2 && manifest.date === date && Array.isArray(manifest.prompts)
        ? manifest.prompts.find(item => questionKey(item?.text) === key) : null;
      if (prompt) {
        const chunks = prompt.chunks;
        if (Array.isArray(chunks) && chunks.length > 0 && chunks.length <= 3 &&
          chunks.every(chunk => /^p[1-9]\d*-[a-f0-9]{12}\.json$/.test(chunk?.file ?? '') &&
            chunk.file.startsWith(`${prompt.id}-`) && Number.isSafeInteger(chunk.count) && chunk.count > 0)) {
          const lists = [];
          for (const chunk of chunks) {
            const data = await cachedJson(base + chunk.file, { limit: 13000000 });
            if (!Array.isArray(data) || data.length !== 1 || data[0]?.id !== prompt.id || !Array.isArray(data[0].answers) || data[0].answers.length !== chunk.count) {
              throw new Error('Archive chunk did not match its manifest');
            }
            lists.push(data[0].answers);
          }
          const all = lists.flat();
          return recordsFromList(all, 'archive', date);
        }
        if (Array.isArray(prompt.sample) && source.sample?.length) return source.sample;
      }
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      addDiagnostic(`Structured archive lookup failed: ${error.message}`);
      if (source.sample?.length) return source.sample;
    }

    const html = await fetchText(`https://krilliongame.com/krillion-answers/${date}/`, { timeout: 18000 }, 13000000);
    const match = html.match(/<script\b[^>]*\bid=["']krilling-practice-data["'][^>]*>([\s\S]*?)<\/script\s*>/i);
    const sheet = JSON.parse(match?.[1] ?? 'null');
    const prompt = sheet?.date === date && Array.isArray(sheet.prompts)
      ? sheet.prompts.find(item => questionKey(item?.text) === key) : null;
    if (!Array.isArray(prompt?.answers)) return [];
    return recordsFromList(prompt.answers, 'archive', date);
  }

  function cachedAnswers(question) {
    return (state.db.get(questionKey(question))?.answers ?? []).map(item =>
      ['live', 'pack'].includes(item.source) ? { ...item, source: 'saved' } : item);
  }

  async function recoverQuestion(row, current, loadId) {
    const existing = cachedAnswers(row.question);
    if (existing.length) {
      row.answers = combineAnswers(row.answers, existing);
      row.note = 'Recovered from this browser\'s saved answer database.';
      row.loading = false;
      render();
      return;
    }
    if (current.kind === 'daily' || current.kind === 'pack') {
      try {
        await syncDailyDataset();
        if (loadId !== state.loadId) return;
      } catch { /* Continue to the archive source. */ }
      const fromDataset = cachedAnswers(row.question);
      if (fromDataset.length) {
        row.answers = combineAnswers(row.answers, fromDataset);
        row.note = 'Recovered from the historical dataset.';
        row.loading = false;
        render();
        return;
      }
    }
    try {
      await syncArchiveIndex();
      if (loadId !== state.loadId) return;
      const indexed = state.archiveIndex.get(questionKey(row.question));
      if (indexed) {
        const records = await archiveAnswers(row.question, indexed);
        if (loadId !== state.loadId) return;
        if (records.length) {
          mergeAnswers(row.question, records);
          row.answers = combineAnswers(row.answers, records);
          row.note = 'Recovered from the historical answer archive.';
          saveStore();
          row.loading = false;
          render();
          return;
        }
      }
    } catch (error) {
      row.note = `Archive lookup failed: ${error.message}`;
    }
    row.loading = false;
    if (!row.answers.length) row.note ||= 'No matching answer was found in the available sources.';
    render();
  }

  function matchPublished(prompt, items) {
    if (!Array.isArray(items)) return null;
    const id = String(prompt.id ?? prompt.round ?? '');
    const key = questionKey(prompt.text);
    const exact = items.filter(item => {
      const itemId = String(item?.id ?? item?.round ?? '');
      const itemText = item?.text ?? item?.q;
      return itemId === id && questionKey(itemText) === key;
    });
    if (exact.length === 1) return exact[0];
    const byText = items.filter(item => questionKey(item?.text ?? item?.q) === key);
    return byText.length === 1 ? byText[0] : null;
  }

  function mapPopularity(puzzle, data) {
    if (data?.date !== puzzle.date || !data.prompts || typeof data.prompts !== 'object') return [];
    return puzzle.prompts.map(prompt => {
      const counts = data.prompts[prompt.id];
      const answers = counts && typeof counts === 'object' && !Array.isArray(counts)
        ? Object.entries(counts).filter(([answer, count]) => answer.trim() && Number.isSafeInteger(count) && count > 0)
          .map(([answer, count]) => ({ answer, count, source: 'popularity', date: puzzle.date })) : [];
      return { ...prompt, answers };
    });
  }

  function context() {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/') return { kind: 'daily', key: 'daily', name: 'Daily Dive' };
    const partyMatch = path.match(/^\/party(?:\/([A-Z]{4}))?$/i);
    if (partyMatch) {
      const code = partyMatch[1]?.toUpperCase();
      const party = code && state.party?.code === code ? state.party : null;
      return { kind: 'party', code: code ?? '', party,
        key: `party:${code ?? 'lobby'}:${party?.phase ?? 'connecting'}:${party?.identity ?? ''}` };
    }
    const pack = PACKS[path];
    if (!pack) return null;
    const param = new URLSearchParams(location.search).get('game');
    const requested = /^[1-9]\d*$/.test(param ?? '') ? Number(param) : null;
    const observed = state.observedPuzzle?.pack === pack.id ? state.observedPuzzle : null;
    const game = requested ?? observed?.game ?? null;
    return { kind: 'pack', ...pack, game, observed: observed?.game === game ? observed : null,
      key: `${pack.id}:${game ?? 'waiting'}:${observed?.sequence ?? 0}` };
  }

  function observeFetch() {
    window.fetch = function (...args) {
      const pending = Reflect.apply(nativeFetch, this, args);
      try {
        const [resource, options] = args;
        const url = new URL(typeof resource === 'string' || resource instanceof URL ? resource : resource.url, location.href);
        const match = url.pathname.match(/^\/api\/(?:packs\/(lexicon|movies|sports|geography)|(unlimited))\/([1-9]\d*)\/?$/);
        const requestedPack = match?.[1] ?? (match?.[2] ? 'classic' : null);
        const method = options?.method ?? resource?.method ?? 'GET';
        const pagePack = PACKS[location.pathname.replace(/\/+$/, '')];
        if (url.origin === location.origin && match && method.toUpperCase() === 'GET' && pagePack?.id === requestedPack) {
          const headers = new Headers(options?.headers ?? resource?.headers);
          const sequence = ++state.observationId;
          state.observedPuzzle = {
            pack: requestedPack, game: Number(match[3]), sequence,
            unlock: headers.get('x-krillion-unlock'),
            result: pending.then(async response => ({
              status: response.status,
              data: response.ok ? await response.clone().json() : null
            })).catch(() => ({ status: 0, data: null }))
          };
        }
      } catch { /* Leave unsupported fetch forms untouched. */ }
      return pending;
    };
  }

  function partyRuleLookup(question) {
    const key = questionKey(question);
    const match = key.match(/^(.+) \(answer ([^()]+)\)$/);
    if (!match) return { key, base: key, allows: null };
    const rule = match[2].replace(/[\u2013\u2014]/g, '-');
    const rules = {
      'is one word': value => /^\p{L}+$/u.test(value),
      'has exactly two words': value => /^\p{L}+ \p{L}+$/u.test(value),
      'has three or more words': value => /^\p{L}+(?: \p{L}+){2,}$/u.test(value),
      'starts with a consonant': value => /^[b-df-hj-np-tv-z]/i.test(value),
      'starts with a vowel': value => /^[aeiou]/i.test(value),
      'ends with a vowel': value => /[aeiou]$/i.test(value),
      'begins with a-m': value => /^[a-m]/i.test(value),
      'begins with n-z': value => /^[n-z]/i.test(value),
      'contains a number': value => /[0-9]/.test(value),
      'contains a space': value => value.includes(' '),
      'contains a hyphen': value => value.includes('-'),
      'has at least 8 characters': value => [...answerKey(value)].length >= 8,
      'has at least 12 characters': value => [...answerKey(value)].length >= 12,
      'has fewer than 8 characters': value => [...value].length < 8
    };
    const letter = rule.match(/^contains the letter ([a-z])$/);
    const allows = letter ? value => value.toLowerCase().includes(letter[1]) : rules[rule];
    return { key, base: questionKey(match[1]), allows: allows ?? null, unsupported: !allows };
  }

  function cleanPartyEvents(items) {
    return (Array.isArray(items) ? items : []).slice(-500)
      .filter(item => item && ['pass', 'category'].includes(item.kind))
      .map(item => ({ kind: item.kind, index: item.index, answer: item.answer, tier: item.tier, seq: item.seq }));
  }

  function trackParty(code) {
    const feedId = ++state.partyFeedId;
    let room = null;
    let identity = '';
    let used = new Set();
    let lastSeq = -1;
    let publishedSignature = '';
    function publish(phase, category = null, complete = false) {
      if (feedId !== state.partyFeedId) return;
      const signature = JSON.stringify([code, phase, identity, category?.accepted, complete, [...used].sort()]);
      if (signature === publishedSignature) return;
      publishedSignature = signature;
      state.party = { code, phase, category, identity, used: new Set(used), complete, revision: (state.party?.revision ?? 0) + 1 };
      renderCurrent();
    }
    function reset(phase) {
      room = null;
      identity = '';
      used = new Set();
      lastSeq = -1;
      publish(phase);
    }
    function consume(next) {
      if (!next || !Number.isSafeInteger(next.version)) return reset('syncing');
      const category = next.category && typeof next.category.text === 'string' && Number.isSafeInteger(next.category.index)
        ? { text: next.category.text, index: next.category.index, accepted: Number.isSafeInteger(next.category.accepted) ? next.category.accepted : null }
        : null;
      const gameId = next.gameId ?? next.gameNumber;
      const nextIdentity = JSON.stringify([gameId, category?.index, questionKey(category?.text)]);
      const sameCategory = identity === nextIdentity;
      const oldSeq = lastSeq;
      let learnedNewAnswer = false;
      if (!sameCategory) { used = new Set(); lastSeq = -1; }
      identity = nextIdentity;
      let marker = null;
      const currentMarker = category ? next.events.findLastIndex(event => event.kind === 'category' && event.index === category.index) : -1;
      for (let index = 0; index < next.events.length; index++) {
        const event = next.events[index];
        if (event.kind === 'category') marker = event.index;
        if (event.kind !== 'pass' || typeof event.answer !== 'string') continue;
        const isNew = Number.isSafeInteger(event.seq) && event.seq > oldSeq;
        const belongs = category && ((marker === category.index && index > currentMarker) ||
          (marker === null && currentMarker < 0 && sameCategory && isNew));
        if (!belongs) continue;
        used.add(answerKey(event.answer));
        learnedNewAnswer = mergeAnswers(category.text, [{ answer: event.answer, tier: event.tier, score: TIERS.get(event.tier)?.score ?? null,
          source: 'party', date: new Date().toISOString().slice(0, 10) }]) > 0 || learnedNewAnswer;
      }
      for (const event of next.events) if (Number.isSafeInteger(event.seq)) lastSeq = Math.max(lastSeq, event.seq);
      room = { ...next, events: next.events };
      const complete = category?.accepted != null && used.size >= category.accepted;
      publish(next.phase, category, complete);
      if (learnedNewAnswer) scheduleStoreSave();
    }
    return {
      receive(message) {
        if (feedId !== state.partyFeedId) return;
        if (message?.t === 'snap' && message.room) return consume({ ...message.room, events: cleanPartyEvents(message.room.events) });
        if (message?.t === 'patch') {
          const patch = message.patch;
          if (!room || !patch || patch.base !== room.version) return reset('syncing');
          const next = { ...room, version: patch.v };
          for (const field of ['phase', 'gameId', 'gameNumber', 'category']) {
            if (Object.hasOwn(patch.set ?? {}, field)) next[field] = patch.set[field];
          }
          if (Array.isArray(patch.eventsAll)) next.events = cleanPartyEvents(patch.eventsAll);
          else if (Array.isArray(patch.events)) next.events = [...room.events, ...cleanPartyEvents(patch.events)].slice(-500);
          return consume(next);
        }
        if (['gone', 'removed'].includes(message?.t)) reset('disconnected');
      },
      close() { reset('disconnected'); }
    };
  }

  function observePartyStreams() {
    if (typeof window.WebSocket === 'function') {
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = new Proxy(NativeWebSocket, {
        construct(Target, args, newTarget) {
          const socket = Reflect.construct(Target, args, newTarget);
          try {
            const url = new URL(args[0], location.href);
            const match = url.pathname.match(/^\/rooms\/([A-Z]{4})\/ws$/);
            if (url.origin === 'wss://party.krillion.io' && match) {
              const tracker = trackParty(match[1]);
              socket.addEventListener('message', event => {
                if (typeof event.data !== 'string') return;
                try { tracker.receive(JSON.parse(event.data)); } catch { /* Ignore invalid room messages. */ }
              });
              socket.addEventListener('close', () => tracker.close());
            }
          } catch { /* Keep the game's connection unchanged. */ }
          return socket;
        }
      });
    }
    if (typeof window.EventSource === 'function') {
      const NativeEventSource = window.EventSource;
      window.EventSource = new Proxy(NativeEventSource, {
        construct(Target, args, newTarget) {
          const stream = Reflect.construct(Target, args, newTarget);
          try {
            const url = new URL(args[0], location.href);
            const match = url.pathname.match(/^\/api\/party\/([A-Z]{4})\/stream$/);
            if (url.origin === location.origin && match) {
              const tracker = trackParty(match[1]);
              stream.addEventListener('room', event => {
                try { tracker.receive({ t: 'snap', room: JSON.parse(event.data) }); } catch { /* Ignore invalid room messages. */ }
              });
              stream.addEventListener('error', () => tracker.close());
            }
          } catch { /* Keep the game's stream unchanged. */ }
          return stream;
        }
      });
    }
  }

  function sourceLabel(item) {
    if (item.source === 'live') return 'Live';
    if (item.source === 'pack') return 'Live pack';
    if (item.source === 'party') return 'Accepted in Party';
    if (item.source === 'dataset') return 'Daily dataset';
    if (item.source === 'archive') return 'Archive';
    if (item.source === 'popularity') return 'Submission count';
    if (item.source === 'saved') return 'Saved locally';
    return 'Saved';
  }

  function sortAnswers(items) {
    const list = [...items];
    const order = state.prefs.order;
    const alpha = (a, b) => a.answer.localeCompare(b.answer);
    if (order === 'alpha') return list.sort(alpha);
    if (order === 'reverse') return list.sort((a, b) => alpha(b, a));
    if (order === 'short' || order === 'long') return list.sort((a, b) => (order === 'short' ? 1 : -1) * (a.answer.length - b.answer.length) || alpha(a, b));
    if (order === 'shuffle') {
      for (const item of list) {
        const key = answerKey(item.answer);
        if (!state.shuffleRanks.has(key)) state.shuffleRanks.set(key, Math.random());
        item.shuffleRank = state.shuffleRanks.get(key);
      }
      return list.sort((a, b) => a.shuffleRank - b.shuffleRank);
    }
    return list.sort((a, b) => {
      if (a.score !== null && b.score !== null) return (order === 'common' ? 1 : -1) * (a.score - b.score) || alpha(a, b);
      if (a.score !== null) return -1;
      if (b.score !== null) return 1;
      if (a.count !== null && b.count !== null) return (order === 'common' ? -1 : 1) * (a.count - b.count) || alpha(a, b);
      if (a.count !== null) return -1;
      if (b.count !== null) return 1;
      return alpha(a, b);
    });
  }

  function bestAnswer(items) {
    if (!items.length) return null;
    const current = items.filter(item => ['live', 'pack', 'popularity'].includes(item.source));
    return sortAnswers(current.length ? current : items)[0];
  }

  function answerInput() {
    return [...document.querySelectorAll('input[aria-label="Your answer"]')]
      .find(input => !input.disabled && input.getClientRects().length > 0);
  }

  function activePrompt() {
    const prompts = [...document.querySelectorAll('.ds-card .prompt')]
      .filter(item => item.getClientRects().length && item.textContent.trim());
    return prompts.length === 1 ? questionKey(prompts[0].textContent) : null;
  }

  async function copyText(value) {
    try {
      await (state.host.ownerDocument.defaultView.navigator.clipboard ?? navigator.clipboard).writeText(value);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = value;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    }
  }

  function fillAnswer(answer, row) {
    const input = answerInput();
    const current = context();
    if (!input || !current || current.key !== state.current?.key || row.contextKey !== current.key) return;
    if (current.kind !== 'party') {
      const active = activePrompt();
      if (active && active !== questionKey(row.question)) return;
    } else {
      const party = current.party;
      if (!party || party.phase !== 'round' || party.used.has(answerKey(answer))) return;
    }
    if (input.maxLength > 0 && answer.length > input.maxLength) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, answer);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  }

  function makeButton(label, action, className = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', action);
    return button;
  }

  function makeAnswerActions(item, row, compact = false) {
    const actions = document.createElement('div');
    actions.className = 'actions';
    const copy = makeButton('Copy', async () => {
      const ok = await copyText(item.answer);
      copy.textContent = ok ? 'Copied' : 'Select text to copy';
      setTimeout(() => { copy.textContent = 'Copy'; }, 1300);
    });
    const fill = makeButton(compact ? 'Fill' : 'Fill answer', () => fillAnswer(item.answer, row));
    fill.dataset.answer = item.answer;
    fill.dataset.question = row.question;
    fill.disabled = !answerInput();
    actions.append(copy, fill);
    return actions;
  }

  function renderDiagnostics() {
    const list = state.panel.querySelector('#diagnostic-list');
    list.replaceChildren();
    const messages = state.diagnostics.length ? state.diagnostics : ['No issues reported in this session.'];
    for (const message of messages) {
      const line = document.createElement('li');
      line.textContent = message;
      list.append(line);
    }
  }

  function renderList() {
    const list = state.panel.querySelector('#answer-list');
    list.replaceChildren();
    const filter = state.filter.toLowerCase();
    for (const row of state.rows) {
      const haystack = `${row.question} ${row.answers.map(item => item.answer).join(' ')}`.toLowerCase();
      if (filter && !haystack.includes(filter)) continue;
      const card = document.createElement('article');
      card.className = 'question-card';
      const heading = document.createElement('div');
      heading.className = 'question-heading';
      const question = document.createElement('p');
      question.className = 'question';
      question.textContent = row.question;
      const index = document.createElement('span');
      index.className = 'index';
      index.textContent = String(row.index + 1).padStart(2, '0');
      heading.append(index, question);
      card.append(heading);
      const answers = sortAnswers(row.answers);
      const best = bestAnswer(answers);
      if (best) {
        const main = document.createElement('div');
        main.className = 'best-answer';
        const answer = document.createElement('div');
        answer.className = 'answer-text';
        answer.textContent = best.answer;
        const meta = document.createElement('div');
        meta.className = 'answer-meta';
        const source = document.createElement('span');
        source.className = `source source-${best.source}`;
        source.textContent = sourceLabel(best);
        const score = document.createElement('span');
        score.className = 'score';
        score.textContent = best.score !== null ? `${best.score} pts${best.tier ? ` | ${TIER_NAMES.get(best.tier) ?? best.tier}` : ''}`
          : best.count !== null ? `${best.count.toLocaleString()} submissions` : (best.date || '');
        meta.append(source, score);
        main.append(answer, meta, makeAnswerActions(best, row));
        card.append(main);
        if (answers.length > 1) {
          const details = document.createElement('details');
          details.className = 'alternatives';
          const summary = document.createElement('summary');
          summary.textContent = `Other answers (${answers.length - 1})`;
          details.append(summary);
          for (const item of answers.filter(item => answerKey(item.answer) !== answerKey(best.answer))) {
            const line = document.createElement('div');
            line.className = 'alternative';
            const text = document.createElement('div');
            text.className = 'alternative-text';
            const name = document.createElement('span');
            name.textContent = item.answer;
            const info = document.createElement('small');
            info.textContent = item.score !== null ? `${item.score} pts | ${sourceLabel(item)}`
              : item.count !== null ? `${item.count.toLocaleString()} submissions | ${sourceLabel(item)}` : sourceLabel(item);
            text.append(name, info);
            line.append(text, makeAnswerActions(item, row, true));
            details.append(line);
          }
          card.append(details);
        }
      } else {
        const empty = document.createElement('p');
        empty.className = 'empty-answer';
        empty.textContent = row.loading ? 'Searching saved answers and archives...' : 'No answer found in the available sources.';
        card.append(empty);
      }
      if (row.note) {
        const note = document.createElement('p');
        note.className = 'row-note';
        note.textContent = row.note;
        card.append(note);
      }
      if (row.loading) {
        const loading = document.createElement('span');
        loading.className = 'loading-dot';
        loading.textContent = 'Checking history';
        card.append(loading);
      }
      list.append(card);
    }
    if (!list.children.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-answer';
      empty.textContent = filter ? 'Nothing matches that filter.' : 'No questions to show yet.';
      list.append(empty);
    }
  }

  function setStatus(message) {
    if (!state.panel) return;
    state.panel.querySelector('#status').textContent = message;
  }

  function render() {
    if (!state.panel) return;
    renderList();
    renderDiagnostics();
    const answered = state.rows.filter(row => row.answers.length).length;
    const searching = state.rows.filter(row => row.loading).length;
    state.panel.querySelector('#count').textContent = state.rows.length
      ? `${answered}/${state.rows.length} questions have suggestions${searching ? ` | ${searching} searching` : ''}`
      : '';
    const cachedAnswersCount = [...state.db.values()].reduce((total, entry) => total + entry.answers.length, 0);
    state.panel.querySelector('#cache-summary').textContent = `${state.db.size.toLocaleString()} questions and ${cachedAnswersCount.toLocaleString()} answers saved in this browser.`;
  }

  async function loadDaily(current, loadId) {
    const puzzle = await gameJson('/api/today', new AbortController().signal);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(puzzle?.date ?? '') || !Array.isArray(puzzle.prompts)) throw new Error('Krillion returned an unexpected Daily Dive format.');
    state.dailyResetsAt = Date.parse(puzzle.resetsAt) || 0;
    state.dailyRefreshDue = state.dailyResetsAt && state.dailyResetsAt <= Date.now() ? Date.now() + 60000 : 0;
    let published = [];
    let mode = 'live';
    try {
      const reveal = await gameJson(`/api/reveal?date=${puzzle.date}`, new AbortController().signal);
      if (reveal?.date === puzzle.date && Array.isArray(reveal.prompts)) published = reveal.prompts;
      else throw new Error('Daily reveal did not match the current date.');
    } catch (error) {
      if (![404, 410].includes(error.status)) addDiagnostic(`Live reveal unavailable: ${error.message}`);
      try {
        const data = await gameJson(`/api/answer-popularity?date=${puzzle.date}`, new AbortController().signal);
        published = mapPopularity(puzzle, data);
        mode = 'popularity';
      } catch (popularityError) {
        addDiagnostic(`Daily popularity data unavailable: ${popularityError.message}`);
      }
    }
    if (loadId !== state.loadId) return;
    let unmatched = 0;
    state.rows = puzzle.prompts.map((prompt, index) => {
      const match = matchPublished(prompt, published);
      if (!match) unmatched++;
      const records = recordsFromList(match?.answers, mode === 'popularity' ? 'popularity' : 'live', puzzle.date);
      if (records.length) mergeAnswers(prompt.text, records);
      const saved = cachedAnswers(prompt.text);
      return {
        index, question: prompt.text, answers: combineAnswers(records, saved),
        loading: records.length === 0, note: records.length ? '' : 'No live answers yet. Checking saved and historical sources.',
        contextKey: current.key
      };
    });
    state.current = current;
    if (unmatched) addDiagnostic(`${unmatched} Daily Dive question(s) did not match the live response and will be checked separately.`);
    saveStore();
    render();
    const missing = state.rows.filter(row => !row.answers.some(item => ['live', 'popularity'].includes(item.source)));
    if (missing.length) {
      setStatus(`${puzzle.date} | Recovering ${missing.length} unanswered question${missing.length === 1 ? '' : 's'}...`);
      await Promise.all(missing.map(row => recoverQuestion(row, current, loadId)));
    }
    if (loadId === state.loadId) {
      const finalCount = state.rows.filter(row => row.answers.length).length;
      setStatus(`${puzzle.date} | ${finalCount} of ${state.rows.length} questions have suggestions.`);
    }
  }

  async function loadPack(current, loadId) {
    if (!current.game) {
      state.current = current;
      state.rows = [];
      setStatus('Open a puzzle in this pack. The helper will detect it automatically.');
      render();
      return;
    }
    const base = `${current.api ?? `/api/packs/${current.id}`}/${current.game}`;
    let puzzle;
    if (current.observed) {
      const result = await current.observed.result;
      if (result.status < 200 || result.status >= 300) throw new Error(`Puzzle request failed with HTTP ${result.status || 'network error'}.`);
      puzzle = result.data;
    } else {
      puzzle = await gameJson(base, new AbortController().signal);
    }
    if (loadId !== state.loadId) return;
    if (String(puzzle?.game) !== String(current.game) || !Array.isArray(puzzle.prompts)) throw new Error('Puzzle data did not match the selected game.');
    const unlock = current.observed?.unlock;
    let rounds = [];
    try {
      const reveal = await gameJson(`${base}/reveal`, new AbortController().signal, unlock);
      rounds = Array.isArray(reveal?.rounds) ? reveal.rounds.map(round => ({ ...round, id: round.round })) : [];
    } catch (error) {
      addDiagnostic(`Live pack answers unavailable: ${error.message}`);
    }
    state.rows = puzzle.prompts.map((prompt, index) => {
      const match = matchPublished(prompt, rounds);
      const records = recordsFromList(match?.answers, 'pack', puzzle.date ?? new Date().toISOString().slice(0, 10));
      if (records.length) mergeAnswers(prompt.text, records);
      const saved = cachedAnswers(prompt.text);
      return { index, question: prompt.text, answers: combineAnswers(records, saved), loading: records.length === 0,
        note: records.length ? '' : 'No live answer in this round. Checking saved history.', contextKey: current.key };
    });
    state.current = current;
    saveStore();
    render();
    const missing = state.rows.filter(row => !row.answers.some(item => item.source === 'pack'));
    if (missing.length) await Promise.all(missing.map(row => recoverQuestion(row, current, loadId)));
    if (loadId === state.loadId) {
      setStatus(`${current.name} #${current.game} | ${state.rows.filter(row => row.answers.length).length}/${state.rows.length} questions have suggestions.`);
    }
  }

  async function loadParty(current, loadId) {
    const party = current.party;
    state.current = current;
    if (!party || ['connecting', 'syncing', 'disconnected'].includes(party.phase)) {
      state.rows = [];
      setStatus(party?.phase === 'syncing' ? 'Waiting for a complete room update.' : party?.phase === 'disconnected' ? 'Room connection closed. Waiting for Krillion to reconnect.' : 'Join a room and start a round.');
      render();
      return;
    }
    if (party.phase !== 'round' || !party.category) {
      state.rows = [];
      setStatus('Waiting for the next Puffer Party category.');
      render();
      return;
    }

    const lookup = partyRuleLookup(party.category.text);
    if (lookup.unsupported) {
      state.rows = [{ index: 0, question: party.category.text, answers: [], loading: false,
        note: 'This restriction is not recognized yet, so unrestricted answers are not being reused.', contextKey: current.key }];
      render();
      setStatus('This Party restriction is not supported yet.');
      return;
    }

    const filterUsed = items => items.filter(item => {
      const latestParty = state.party?.code === current.code ? state.party : party;
      return (!lookup.allows || lookup.allows(item.answer)) && !latestParty.used.has(answerKey(item.answer));
    });
    const available = () => combineAnswers(cachedAnswers(lookup.base), cachedAnswers(lookup.key));
    let allSuggestions = available();
    let suggestions = filterUsed(allSuggestions);
    const row = { index: 0, question: party.category.text, answers: suggestions, allAnswers: allSuggestions,
      loading: !suggestions.length, note: suggestions.length ? 'Saved examples and answers previously accepted in Party.' :
        'No saved examples yet. Searching historical sources in the background.', contextKey: current.key };
    state.rows = [row];
    render();

    if (!suggestions.length) {
      setStatus('Checking saved answers and the historical Daily Dive dataset...');
      try {
        await syncDailyDataset({ silent: true });
        if (loadId !== state.loadId) return;
        allSuggestions = available();
        row.allAnswers = allSuggestions;
        suggestions = filterUsed(allSuggestions);
        row.answers = suggestions;
        row.note = suggestions.length ? 'Recovered from the historical dataset.' : 'No matching Daily Dive question. Checking the archive.';
        render();
      } catch (error) {
        if (loadId !== state.loadId) return;
        addDiagnostic(`Party dataset lookup failed: ${error.message}`);
        row.note = 'The historical dataset could not be loaded. Checking the archive.';
        render();
      }
    }

    if (!suggestions.length) {
      setStatus('Checking the historical answer archive...');
      try {
        await syncArchiveIndex();
        if (loadId !== state.loadId) return;
        const indexed = state.archiveIndex.get(lookup.base);
        if (indexed) {
          const archived = await archiveAnswers(lookup.base, indexed);
          if (loadId !== state.loadId) return;
          if (archived.length) {
            mergeAnswers(lookup.base, archived);
            saveStore();
          }
          allSuggestions = available();
          row.allAnswers = allSuggestions;
          suggestions = filterUsed(allSuggestions);
          row.answers = suggestions;
          render();
        }
      } catch (error) {
        if (loadId !== state.loadId) return;
        addDiagnostic(`Party archive lookup failed: ${error.message}`);
        row.note = `Archive lookup failed: ${error.message}`;
      }
    }

    if (loadId !== state.loadId) return;
    row.allAnswers = allSuggestions;
    row.answers = filterUsed(allSuggestions);
    row.loading = false;
    row.note = row.answers.length
      ? 'Suggestions are historical or previously accepted examples. Used-answer tracking updates as the round changes.'
      : 'No matching historical answers are available for this category yet. Answers accepted in this room will be saved for later.';
    const latestParty = state.party?.code === current.code ? state.party : party;
    if (latestParty.complete) row.note = 'The room reports that this category is complete. ' + row.note;
    render();
    setStatus(row.answers.length
      ? `${row.answers.length} unused suggestion${row.answers.length === 1 ? '' : 's'} for this category.`
      : 'No saved answers found for this category.');
  }

  async function load(current = context()) {
    const loadId = ++state.loadId;
    state.current = current;
    state.rows = [];
    if (!current) {
      state.host.hidden = true;
      return;
    }
    state.host.hidden = false;
    state.panel.querySelector('#title').textContent = `Krillion Companion | ${current.name ?? 'Puffer Party'}`;
    state.panel.querySelector('#refresh').disabled = true;
    setStatus('Loading answers...');
    render();
    try {
      if (current.kind === 'daily') await loadDaily(current, loadId);
      else if (current.kind === 'pack') await loadPack(current, loadId);
      else if (current.kind === 'party') await loadParty(current, loadId);
    } catch (error) {
      if (loadId === state.loadId) {
        addDiagnostic(`Load failed: ${error.message}`);
        setStatus(`${error.message} Use Refresh to try again.`);
        render();
      }
    } finally {
      if (loadId === state.loadId) state.panel.querySelector('#refresh').disabled = false;
    }
  }

  function renderCurrent() {
    if (!state.panel) return;
    const next = context();
    if (next?.kind !== 'party' && state.current?.kind !== 'party') return;
    if (next?.kind === 'party' && state.current?.kind === 'party' && next.key === state.current.key) {
      state.current = next;
      const row = state.rows[0];
      if (row?.allAnswers) {
        const used = next.party?.used ?? new Set();
        row.answers = row.allAnswers.filter(item => !used.has(answerKey(item.answer)));
        row.contextKey = next.key;
        if (row.answers.length) row.note = 'Suggestions update as answers are used in this round.';
        render();
        if (!row.loading) setStatus(`${row.answers.length} unused suggestion${row.answers.length === 1 ? '' : 's'} for this category.`);
      }
      return;
    }
    load(next);
  }

  function createInterface() {
    if (!document.body || document.getElementById('krillion-companion-root')) return;
    const host = document.createElement('aside');
    host.id = 'krillion-companion-root';
    host.attachShadow({ mode: 'open' });
    host.shadowRoot.innerHTML = `
      <style>
        :host { all: initial; position: fixed; z-index: 2147483000; top: 14px; right: 14px; color: #e8eef7; font: 13px/1.45 Inter, ui-sans-serif, system-ui, sans-serif; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }
        #panel { width: min(390px, calc(100vw - 28px)); max-height: min(82vh, 780px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid #30445f; border-radius: 13px; background: #101827; box-shadow: 0 18px 55px #0009; }
        header { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-bottom: 1px solid #27364d; }
        #brand { min-width: 0; flex: 1; }
        #title { display: block; color: #f4f7fb; font-size: 13px; font-weight: 750; letter-spacing: .01em; }
        #version { color: #8293ac; font-size: 10px; }
        button, select, input { font: inherit; }
        button { cursor: pointer; color: #e7eef9; border: 1px solid #344761; border-radius: 7px; background: #1b2a40; padding: 6px 9px; }
        button:hover { background: #263a57; border-color: #52739b; }
        button:disabled { cursor: default; opacity: .45; }
        #hide { width: 30px; height: 30px; padding: 0; font-size: 17px; }
        #body { min-height: 0; overflow: auto; padding: 11px; }
        #status { color: #aebcd0; font-size: 11px; margin: 0 0 9px; }
        #count { color: #8192aa; font-size: 10px; margin: -4px 0 9px; }
        .toolbar { display: grid; grid-template-columns: 1fr auto; gap: 7px; margin-bottom: 9px; }
        #filter { min-width: 0; width: 100%; color: #e8eef7; outline: none; border: 1px solid #344761; border-radius: 7px; background: #0c1421; padding: 7px 9px; }
        #filter:focus { border-color: #79a8e6; }
        select { max-width: 142px; color: #e8eef7; border: 1px solid #344761; border-radius: 7px; background: #1b2a40; padding: 6px; }
        #answer-list { display: grid; gap: 8px; }
        .question-card.active { border-color: #6487b5; box-shadow: inset 2px 0 #80b6ff; }
        .question-card { border: 1px solid #283a53; border-radius: 9px; background: #141f30; padding: 10px; }
        .question-heading { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; }
        .index { color: #7891b2; font: 10px ui-monospace, monospace; padding-top: 2px; }
        .question { color: #c7d3e4; font-size: 12px; font-weight: 600; margin: 0; }
        .best-answer { display: grid; gap: 7px; }
        .answer-text { color: #fff; font-size: 15px; font-weight: 750; overflow-wrap: anywhere; }
        .answer-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: #9eafc5; font-size: 10px; }
        .source { border: 1px solid #39506d; border-radius: 99px; padding: 2px 7px; color: #b9d5f7; background: #1a2c43; }
        .source-live, .source-pack { color: #a9e5c1; border-color: #315d4a; background: #173329; }
        .source-party { color: #e3c5ff; border-color: #594277; background: #2c1e40; }
        .score { color: #91a4bf; }
        .actions { display: flex; gap: 6px; }
        .actions button { font-size: 11px; padding: 5px 9px; }
        .actions button:last-child { color: #d9e9ff; border-color: #44658e; background: #213a59; }
        .alternatives { margin-top: 7px; border-top: 1px solid #26374e; padding-top: 7px; }
        summary { color: #a9bbd2; cursor: pointer; font-size: 11px; }
        .alternative { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 0; border-bottom: 1px solid #24344a; }
        .alternative-text { min-width: 0; display: grid; gap: 2px; overflow-wrap: anywhere; }
        .alternative-text small { color: #8498b3; font-size: 10px; }
        .alternative .actions { flex: none; }
        .empty-answer { color: #d4b98b; margin: 3px 0; font-size: 12px; }
        .row-note { color: #8da0b9; font-size: 10px; margin: 7px 0 0; }
        .loading-dot { display: inline-block; margin-top: 7px; color: #8cb8ec; font-size: 10px; }
        #diagnostics { margin-top: 12px; padding-top: 9px; border-top: 1px solid #27364d; }
        #diagnostics summary { color: #9aacc4; }
        #cache-summary { color: #8498b3; font-size: 10px; margin: 8px 0; }
        #clear-cache { font-size: 10px; padding: 5px 8px; }
        #diagnostic-list { max-height: 145px; overflow: auto; padding: 7px 0 0 16px; color: #8395ae; font: 10px/1.5 ui-monospace, monospace; overflow-wrap: anywhere; }
        footer { display: flex; justify-content: space-between; gap: 8px; padding: 8px 11px; color: #72849d; border-top: 1px solid #27364d; font-size: 9px; }
        footer a { color: #8baed9; text-decoration: none; }
        #open { color: #e8eef7; border: 1px solid #344761; border-radius: 99px; background: #101827; padding: 9px 12px; box-shadow: 0 8px 25px #0008; }
        button:focus-visible, summary:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid #80b6ff; outline-offset: 2px; }
        @media (max-width: 480px) { :host { top: 8px; right: 8px; } #panel { max-height: 78vh; } }
      </style>
      <button id="open" type="button" hidden>Krillion Companion</button>
      <section id="panel" aria-label="Krillion Companion">
        <header>
          <div id="brand"><strong id="title">Krillion Companion</strong><span id="version">v${VERSION} | by ullamua</span></div>
          <button id="detach" type="button" title="Move the helper to a separate window">Detach</button>
          <button id="refresh" type="button">Refresh</button>
          <button id="hide" type="button" aria-label="Minimize">-</button>
        </header>
        <div id="body">
          <p id="status" role="status">Waiting for Krillion...</p>
          <p id="count"></p>
          <div class="toolbar">
            <input id="filter" type="search" placeholder="Filter questions and answers" aria-label="Filter questions and answers">
            <select id="order" aria-label="Answer order">
              <option value="rare">Rarest first</option>
              <option value="common">Common first</option>
              <option value="alpha">A to Z</option>
              <option value="reverse">Z to A</option>
              <option value="short">Shortest</option>
              <option value="long">Longest</option>
              <option value="shuffle">Shuffle</option>
            </select>
          </div>
          <div id="answer-list"></div>
          <details id="diagnostics"><summary>Diagnostics and source activity</summary><p id="cache-summary"></p><button id="clear-cache" type="button">Clear local answer cache</button><ol id="diagnostic-list"></ol></details>
        </div>
        <footer><span>Local cache | no account access</span><a href="https://github.com/StruggleYang/krillion-dataset" target="_blank" rel="noopener noreferrer">History data: CC BY 4.0</a><a href="https://github.com/ullamua/krillion-companion" target="_blank" rel="noopener noreferrer">Project</a></footer>
      </section>`;
    document.body.append(host);
    state.host = host;
    state.panel = host.shadowRoot;
    const root = state.panel;
    const attachPanel = closePopup => {
      const popup = state.popup;
      state.popup = null;
      state.originDocument.body.append(host);
      root.querySelector('#detach').textContent = 'Detach';
      if (closePopup && popup && !popup.closed) popup.close();
      updateActive();
    };
    root.querySelector('#detach').addEventListener('click', () => {
      if (state.popup) return attachPanel(true);
      let popup;
      try {
        popup = window.open('', '_blank', 'popup,width=410,height=760,resizable=yes,scrollbars=yes');
        if (!popup || popup.closed) throw new Error('Popup was blocked');
        popup.opener = null;
        popup.document.title = 'Krillion Companion';
        popup.document.body.style.cssText = 'margin:0;background:#101827';
        state.popup = popup;
        popup.document.body.append(host);
        root.querySelector('#detach').textContent = 'Attach';
        popup.addEventListener('pagehide', () => {
          if (state.popup === popup) attachPanel(false);
        }, { once: true });
      } catch (error) {
        popup?.close();
        addDiagnostic(`Could not detach the panel: ${error.message}`);
        renderDiagnostics();
      }
    });
    window.addEventListener('pagehide', () => {
      if (state.popup) attachPanel(true);
    }, { once: true });
    root.querySelector('#hide').addEventListener('click', () => {
      root.querySelector('#panel').hidden = true;
      root.querySelector('#open').hidden = false;
    });
    root.querySelector('#open').addEventListener('click', () => {
      root.querySelector('#panel').hidden = false;
      root.querySelector('#open').hidden = true;
    });
    root.querySelector('#refresh').addEventListener('click', () => load(context()));
    root.querySelector('#clear-cache').addEventListener('click', () => {
      if (!confirm('Clear saved answers and the downloaded archive index from this browser?')) return;
      state.db.clear();
      state.archiveIndex.clear();
      state.requestCache.clear();
      state.meta = { historyFetchedAt: 0, archiveFetchedAt: 0 };
      localStorage.removeItem(DB_KEY);
      localStorage.removeItem(ARCHIVE_CACHE_KEY);
      addDiagnostic('Local answer cache cleared.');
      load(context());
    });
    root.querySelector('#filter').addEventListener('input', event => {
      state.filter = event.target.value.trim();
      renderList();
    });
    root.querySelector('#order').value = state.prefs.order;
    root.querySelector('#order').addEventListener('change', event => {
      state.prefs.order = event.target.value;
      savePreferences();
      renderList();
    });
    return host;
  }

  function updateActive() {
    if (!state.host || !state.panel) return;
    const current = context();
    if (!current) {
      state.host.hidden = true;
      return;
    }
    state.host.hidden = false;
    if (current.key !== state.current?.key) load(current);
    else if (current.kind === 'daily' && state.dailyResetsAt && Date.now() >= state.dailyResetsAt && Date.now() >= state.dailyRefreshDue) {
      state.dailyRefreshDue = Date.now() + 60000;
      setStatus('Daily reset reached. Checking for the next puzzle...');
      load(current);
    }
    const input = answerInput();
    const active = current.kind === 'party' ? null : activePrompt();
    for (const button of state.panel.querySelectorAll('.actions button:last-child')) {
      const party = current.kind === 'party' ? current.party : null;
      const used = party?.used.has(answerKey(button.dataset.answer));
      const wrongPrompt = active && active !== questionKey(button.dataset.question);
      const tooLong = input?.maxLength > 0 && button.dataset.answer.length > input.maxLength;
      button.disabled = !input || Boolean(used) || Boolean(wrongPrompt) || Boolean(tooLong) ||
        (current.kind === 'party' && (!party || party.phase !== 'round'));
    }
    const promptCards = [...document.querySelectorAll('.ds-card')]
      .filter(card => card.getClientRects().length)
      .map(card => questionKey(card.textContent));
    for (const card of state.panel.querySelectorAll('.question-card')) {
      const q = questionKey(card.querySelector('.question')?.textContent);
      card.classList.toggle('active', Boolean(active && active === q) || (!active && promptCards.some(text => text.includes(q))));
    }
  }

  function mount() {
    if (!document.body) return;
    readPreferences();
    readStore();
    createInterface();
    updateActive();
    state.timers.push(setInterval(updateActive, 1200));
    window.addEventListener('storage', event => {
      if (event.key !== DB_KEY || !event.newValue) return;
      readStore();
      if (context()?.kind === 'party') load(context());
    });
    window.addEventListener('pagehide', () => {
      state.timers.forEach(clearInterval);
      if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = null; saveStore(); }
    }, { once: true });
  }

  observeFetch();
  observePartyStreams();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
