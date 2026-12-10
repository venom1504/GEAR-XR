import test from 'node:test';
import assert from 'node:assert/strict';
import {readMeasuredStream,prepareBatches} from '../dist/mouse-load-utils.js';
const stream=chunks=>new ReadableStream({start(c){for(const a of chunks)c.enqueue(new Uint8Array(a));c.close();}});
test('download progress follows actual bytes, including short and oversized failures',async()=>{
 const updates=[];const result=await readMeasuredStream(stream([[1,2],[3],[4,5]]),5,(n,total)=>updates.push([n,total]));
 assert.deepEqual([...new Uint8Array(result)],[1,2,3,4,5]);assert.deepEqual(updates,[[0,5],[2,5],[3,5],[5,5]]);
 await assert.rejects(readMeasuredStream(stream([[1]]),2),/incomplete/);
 await assert.rejects(readMeasuredStream(stream([[1,2,3]]),2),/exceeds/);
 const unknown=[];await readMeasuredStream(stream([[1,2]]),null,(n,t)=>unknown.push([n,t]));assert.deepEqual(unknown,[[0,null],[2,null]]);
});
test('preparation counts only completed cells and yields between bounded batches',async()=>{
 const visited=[],progress=[];let timerRan=false;setTimeout(()=>{timerRan=true;},0);
 await prepareBatches(7,(a,b)=>{assert.equal(timerRan,true);for(let i=a;i<b;i++)visited.push(i);},(n,total)=>progress.push([n,total]),3);
 assert.deepEqual(visited,[0,1,2,3,4,5,6]);assert.deepEqual(progress,[[0,7],[3,7],[6,7],[7,7]]);
 await assert.rejects(prepareBatches(3,()=>{},()=>{},0),/Invalid/);
});
