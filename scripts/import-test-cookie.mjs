import fs from 'node:fs/promises';
import path from 'node:path';
import { importCookies } from '../lib/accounts.js';

const file = path.join(process.cwd(), 'doubao-test.json');
const text = await fs.readFile(file, 'utf8');
const result = await importCookies(text, 'doubao-test.json');
console.log(JSON.stringify({ ok: true, doubaoId: result.doubaoId, deduped: result.deduped, accountId: result.account.id }, null, 2));
