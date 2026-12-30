const fs=require('node:fs'),assert=require('node:assert/strict');
for(const file of ['tests','mcp','e2e']){
const workflow=fs.readFileSync('.github/workflows/'+file+'.yml','utf8');
const actions=Array.from(workflow.matchAll(/uses:\s*(\S+)/g),m=>m[1]);
assert(actions.length>=2);
for(const action of actions)assert.match(action,/^actions\/[\w-]+@[0-9a-f]{40}$/);
assert.match(workflow,/contents: read/);
}
const doc=fs.readFileSync('docs/STORAGE.md','utf8');
for(const word of ['З адреси','Google Sheets','Telegram-архів','видаліть геолокацію'])assert(doc.includes(word));
console.log('PASS pinned actions, read-only contents, inherited coordinate guidance');
