import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {namedGenes,decodeExpression,expressionBin,expressionPalette,expressionSummary} from '../dist/mouse-cell-expression-utils.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const meta=read('../dist/assets/mouse-cell-expression/metadata.json');
const cells=read('../dist/assets/mouse-cells/metadata.json');
const fixtures=read('../research/abc-atlas/expression-verification.json');
const packed=gunzipSync(readFileSync(new URL('../dist/assets/mouse-cells/'+cells.point_file,import.meta.url)));
test('ABC expression uses the recommended mouse and measured, checksum-pinned panel',()=>{
 assert.equal(meta.dataset,'Zhuang-ABCA-2');assert.equal(meta.sources.matrix.file_hash,'e8dc53358c1f5d6abaaf7f7c7a88ef2a');
 assert.equal(meta.matrix_cells,1915594);assert.equal(meta.matrix_genes,1122);assert.equal(meta.source_normalization,'log2p');
 assert.equal(meta.matched_cells,cells.rendered_cells);assert.equal(meta.cell_point_sha256,cells.point_sha256);assert.equal(meta.genes.length,1122);
 assert.equal(fixtures.length,1122);
 assert.deepEqual(new Set(meta.genes.map(g=>g.symbol)),new Set(meta.panel.map(g=>g.gene_symbol)));
 assert.deepEqual(new Set(meta.genes.map(g=>g.identifier)),new Set(meta.panel.map(g=>g.gene_identifier)));
 const panel=new Set(meta.panel.map(g=>g.gene_symbol));assert.equal(panel.size,1122);assert.ok(panel.has('Met'));
 for(const absent of ['Tbr1','Nrxn1','Shank3'])assert.equal(panel.has(absent),false);
 for(const g of meta.genes)assert.ok(panel.has(g.symbol));
});
test('every gene payload has valid original float32 values, exact cell-ID alignment and source fixtures',()=>{
 for(const g of meta.genes){
  const zip=readFileSync(new URL('../dist/assets/mouse-cell-expression/'+g.file,import.meta.url));assert.equal(createHash('sha256').update(zip).digest('hex'),g.sha256);
  const raw=gunzipSync(zip),values=decodeExpression(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),meta.included_cells);
  let nonzero=0,sum=0,maximum=0;for(const x of values){if(x>0)nonzero++;sum+=x;maximum=Math.max(maximum,x);}
  assert.equal(nonzero,g.nonzero_cells);assert.equal(maximum,g.maximum);assert.ok(Math.abs(sum/values.length-g.mean)<1e-10);
  const f=fixtures.find(f=>f.gene===g.symbol);assert.equal(f.records.length,32);
  for(const record of f.records){
   assert.equal(values[record.index],record.source_value);
   const offset=cells.point_layout.ids.offset+record.index*16;
   const id=BigInt('0x'+packed.subarray(offset,offset+16).toString('hex')).toString();assert.equal(id,record.cell_id);
  }
 }
});
test('continuous display saturates without altering values and distinguishes missing from zero',()=>{
 assert.equal(expressionBin(0,2),0);assert.equal(expressionBin(1,2),128);assert.equal(expressionBin(20,2),255);
 assert.equal(expressionBin(NaN,2),-1);assert.equal(expressionPalette().length,256);
 const values=new Float32Array([0,1,8]);assert.deepEqual(expressionSummary(values,[0,2]),{count:2,nonzero:1,mean:4});assert.equal(values[2],8);
 assert.throws(()=>decodeExpression(new ArrayBuffer(4),2),/length/);assert.throws(()=>decodeExpression(new Float32Array([NaN]).buffer,1),/Invalid/);
 assert.deepEqual(expressionSummary(null,[0]),{count:0,nonzero:0,mean:null});
});

test('every selectable gene displays the Allen name with its original symbol',()=>{
 const options=namedGenes(meta);
 assert.equal(options.length,1122);
 const labels=new Map(options.map(g=>[g.symbol,g.label]));
 for(const row of meta.panel){
  assert.ok(row.name.trim());
  assert.equal(labels.get(row.gene_symbol),row.name.trim()+' ('+row.gene_symbol+')');
 }
 assert.equal(labels.get('4930509J09Rik'),'RIKEN cDNA 4930509J09 gene (4930509J09Rik)');
});
