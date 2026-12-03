import test from 'node:test';
import assert from 'node:assert/strict';
import { valuesRange, assertDashboardOwnership, GoogleSheetsConnector, SHEETS } from '../src/connectors/google-sheets/index.ts';
import { runSources } from '../src/services/sync/index.ts';

const matrix=(r:number,c:number)=>Array.from({length:r},()=>Array(c).fill(''));
for(const [start,rows,cols,expected] of [
  ['J1',18,6,'J1:O18'],['A1',1,19,'A1:S1'],['A2',3,19,'A2:S4'],
  ['Z9',2,3,'Z9:AB10'],['AA10',1,1,'AA10:AA10'],['j1',2,6,'J1:O2']
] as const) test('AM012 range '+start+' '+rows+'x'+cols,()=>assert.equal(valuesRange(start,matrix(rows,cols)),expected));
test('AM012 rejects empty and malformed writes',()=>{
  for(const start of ['A0','1A','J1:O18','', 'A-1']) assert.throws(()=>valuesRange(start,[[1]]));
  assert.throws(()=>valuesRange('A1',[]));
  assert.throws(()=>valuesRange('A1',[[]]));
  assert.throws(()=>valuesRange('A1',[[1,2],[3]]));
});
test('AM012 allows empty unowned block without touching other columns',()=>{
  const grid=matrix(20,16);
  grid[0][0]='outside'; grid[0][8]='outside'; grid[19][15]='outside';
  assert.doesNotThrow(()=>assertDashboardOwnership(grid));
});
test('AM012 permits its own existing marker',()=>{
  const grid=matrix(20,15); grid[0][9]='تكاملات API — آلي'; grid[1][10]=42;
  assert.doesNotThrow(()=>assertDashboardOwnership(grid));
});
for(const [r,c,value] of [[0,9,'different marker'],[19,14,0],[1,10,false],[3,11,' '],[4,12,'=""']] as const)
  test('AM012 rejects unowned occupied cell '+r+':'+c,()=>{
    const grid=matrix(20,15); grid[r][c]=value;
    assert.throws(()=>assertDashboardOwnership(grid),/refusing to overwrite/);
  });
test('AM012 mock without dry-run fails before any Sheets call',async()=>{
  let calls=0;
  const sheets=new Proxy({}, {get(){calls++;throw new Error('Unexpected Sheets access');}}) as GoogleSheetsConnector;
  await assert.rejects(runSources(['zid'],{mock:true,dryRun:false,sheets}),/Mock data may only run with dry-run enabled/);
  assert.equal(calls,0);
});
test('AM012 dashboard requests formula mode and refuses hidden formula without writing',async(t)=>{
  const connector=new GoogleSheetsConnector();
  t.mock.method(connector as any,'authHeaders',async()=>({Authorization:'Bearer mock'}));
  const calls:{url:string;method:string}[]=[];
  t.mock.method(globalThis,'fetch',async(url:any,init:any)=>{
    calls.push({url:decodeURIComponent(String(url)),method:init?.method||'GET'});
    const grid=matrix(20,15); grid[2][10]='=""';
    return new Response(JSON.stringify({values:grid}),{status:200});
  });
  await assert.rejects(connector.refreshDashboard(),/refusing to overwrite/);
  assert.equal(calls.length,1);
  assert.match(calls[0].url,/valueRenderOption=FORMULA/);
  assert.equal(calls[0].method,'GET');
});
test('AM012 empty dashboard writes only J1:O18 through mocked transport',async(t)=>{
  const connector=new GoogleSheetsConnector();
  t.mock.method(connector as any,'authHeaders',async()=>({Authorization:'Bearer mock'}));
  const calls:{url:string;method:string;body:any}[]=[];
  t.mock.method(globalThis,'fetch',async(url:any,init:any)=>{
    calls.push({url:decodeURIComponent(String(url)),method:init?.method||'GET',body:init?.body});
    return new Response(JSON.stringify({values:[]}),{status:200});
  });
  await connector.refreshDashboard();
  assert.match(calls[0].url,/valueRenderOption=FORMULA/);
  const writes=calls.filter(x=>x.method==='PUT');
  assert.equal(writes.length,1);
  assert.match(writes[0].url,/J1:O18\?valueInputOption=RAW$/);
  const values=JSON.parse(writes[0].body).values;
  assert.equal(values.length,18);
  assert.ok(values.every((r:any[])=>r.length===6));
});
