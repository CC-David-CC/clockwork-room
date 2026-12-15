import test from 'node:test';
import assert from 'node:assert/strict';
import {bindGameWorkspace} from '../src/view/game-workspace.ts';

function scenario(guest = true) {
  const state = {subject:guest ? null : 'user', owner:guest ? 'guest' : 'user', calls:[]};
  state.session = {public:{kind:guest ? 'anonymous' : 'registered', sub:state.owner}};
  const context = {owner:state.owner,valid:()=>true,files:guest ? {temporary:true} : {},storage:guest ? 'temporary' : undefined};
  const host = {session:()=>state.session,storage:{
    signedInSubject:()=>state.subject, workspaceOwner:()=>state.owner,
    workspaceMirrorContext:async()=>{state.calls.push('temporary');return context;},
    mirrorFileContext:async()=>{state.calls.push('account');return context;}
  }};
  return {host,state,context};
}

test('anonymous and signed games select separate file stores',async()=>{
  for (const guest of [true,false]) {
    const {host,state,context}=scenario(guest);
    const binding=bindGameWorkspace(host);
    assert.equal(binding.owner,state.owner);
    assert.equal(binding.temporary,guest);
    assert.equal(await binding.fileContext(),context);
    assert.deepEqual(state.calls,[guest?'temporary':'account']);
  }
});

test('a missing guest store never retries against the account mirror',async()=>{
  const {host,state}=scenario();
  delete host.storage.workspaceMirrorContext;
  await assert.rejects(bindGameWorkspace(host).fileContext(),/unavailable/);
  assert.deepEqual(state.calls,[]);
});

test('a stale owner cannot open a different workspace',async()=>{
  const {host,state}=scenario();
  host.w={launchContext:{owner:'other'}};
  await assert.rejects(bindGameWorkspace(host).fileContext(),/workspace changed/);
  assert.deepEqual(state.calls,[]);
});

test('session switches, wrong stores and retired file handles fail closed',async()=>{
  for(const change of [
    (s)=>{s.session={...s.session};}, (s)=>{s.subject='user';},
    (s)=>{s.owner='other';}, (_,c)=>{c.owner='other';},
    (_,c)=>{c.valid=()=>false;}, (_,c)=>{c.files.temporary=false;},
    (_,c)=>{c.storage='account';}
  ]) {
    const {host,state,context}=scenario();
    const pending=bindGameWorkspace(host).fileContext();
    change(state,context);
    await assert.rejects(pending,/workspace changed/);
    assert.deepEqual(state.calls,['temporary']);
  }
});
