'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {plan,inspect}=require('../scripts/check-boot-retention.cjs');
test('never prune a referenced bundle, even if absent from current HTML',()=>{
  const names=['a','b','c','d'].map(x=>'boot-'+x.repeat(16)+'.js');
  assert.deepEqual(plan([...names,'boot-other.js'],[names[0],names[1]],['legacy=./js/'+names[2]+'?v=1']),[names[3]]);
  assert.throws(()=>plan(names.slice(1),[names[0]],[]),/missing/);
});
test('candidate tree includes current boot files and pinned rollback sets',()=>{
  const report=inspect();
  assert.equal(report.current.length,8);
  assert.ok(report.retained.length>=report.current.length);
  assert.deepEqual(report.candidates,[]);
});
