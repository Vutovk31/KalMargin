import { readFile } from 'node:fs/promises';
// Standard test fixtures use RUB without an implicit scale conversion.
export function rubWorkbook(wb){return wb;}
export async function fixtureRub(name){return {name:name.split('/').pop(),mimeType:'application/octet-stream',buffer:await readFile(name)};}
