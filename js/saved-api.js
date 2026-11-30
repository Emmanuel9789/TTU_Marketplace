import { request } from './listings-api.js';
export async function savedPage(mode='items', cursor) {
  return request('/saved-items?' + new URLSearchParams({mode, limit:50, ...(cursor?{cursor}:{})}));
}
export async function savedAll(mode='ids') {
  const rows=[]; let cursor;
  do { const page=await savedPage(mode,cursor); rows.push(...page.items); cursor=page.cursor; } while(cursor);
  return rows;
}
export function setSaved(id, saved) {
  return request('/saved-items/'+encodeURIComponent(id), saved?'PUT':'DELETE');
}
