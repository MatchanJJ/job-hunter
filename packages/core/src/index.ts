export const VERSION = '0.1.0';
export {
  SecretDecryptError,
  decryptSecret,
  encryptSecret,
  last4,
  parseKeyring,
} from './crypto/secretbox';
export { loadEnv } from './env';
export { createLogger, type Logger } from './log';
export { DEFAULT_MODELS } from './llm/models';
export { parseSearchPage, type SearchHit } from './scrape/parseSearchPage';
export { parseJobPage, type JobDetail } from './scrape/parseJobPage';
export {
  keywordFrequency,
  normalizeKeyword,
  planKeywords,
  rotate,
} from './keywords/plan';
export { createPoliteFetcher, FetchError } from './scrape/politeFetcher';
export { prefilter } from './match/prefilter';
