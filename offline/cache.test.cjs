const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../corpus-client.js');
const base='https://example.org/ChessMaster/corpus/';
const manifest={format:1,version:'v1',chunks:[[800,1200,1]],puzzles:{total:1}};
function fixture(){
  const data=new Map();
  const cache={
    keys:async()=>Array.from(data.keys()),
    put:async(k,r)=>data.set(k,await r.text()),
    match:async k=>data.has(k)?new Response(data.get(k)):undefined,
    delete:async k=>data.delete(k)
  };
  const read=value=>CMCorpus.create({base,caches:{open:async()=>cache},fetch:async()=>Response.json(value)});
  return {read,data,cache};
}
test('an incompatible or incomplete replacement retains the last usable manifest',async()=>{
  const {read,data}=fixture();
  await read(manifest).ready();
  for(const change of [{format:2},{chunks:[]},{version:null}]){
    assert.deepEqual(await read({...manifest,...change}).ready(),manifest);
    assert.deepEqual(JSON.parse(data.get(base+'manifest.json')),manifest);
  }
});
test('quota denial does not evict a downloaded block and a later retry bounds the cache',async()=>{
  const {read,data,cache}=fixture();
  await read(manifest).ready();
  for(let i=0;i<128;i++)data.set(base+i,'block');
  const put=cache.put;
  cache.put=async()=>{throw Error('full')};
  const client=read([]);await client.ready();assert.deepEqual(await client.openings(),[]);
  assert.equal(data.size,129);
  assert.ok(data.has(base+'0'));
  cache.put=put;
  const retry=read([]);await retry.ready();await retry.openings();
  assert.equal(data.size,129);
  assert.ok(data.has(base+'manifest.json')&&!data.has(base+'0'));
});
test('storage returning after the initial manifest write restores offline lookup',async()=>{
  const {read,data,cache}=fixture();
  const put=cache.put;
  cache.put=async()=>{throw Error('full')};
  const client=read(manifest);
  await client.ready();
  assert.equal(data.size,0);
  cache.put=put;
  await client.openings();
  assert.deepEqual(JSON.parse(data.get(base+'manifest.json')),manifest);
});
