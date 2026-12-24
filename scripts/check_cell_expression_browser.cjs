const {chromium}=require(process.env.GEAR_PLAYWRIGHT||'playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const base=process.env.GEAR_QA_URL||'http://127.0.0.1:8775',out=process.env.GEAR_QA_OUTPUT||'/tmp/gear-abc-expression-qa';fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/index.html#mouse');
 await page.getByRole('button',{name:'ABC gene expression',exact:true}).click();
 // Switching away during the first ABC download must not reopen the RNA controls later.
 await page.locator('#mouseModeanatomy').click();
 await page.waitForFunction(()=>document.querySelector('#mouseCellCounts')?.textContent.includes('1,035,684'),null,{timeout:120000});
 assert.equal(await page.evaluate(()=>document.body.dataset.mouseMode),'anatomy');
 assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);assert.equal(await page.locator('#mouseRenderQuality').isVisible(),false);
 await page.getByRole('button',{name:'ABC gene expression',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus')?.textContent.includes('Met · measured RNA'),null,{timeout:30000});
 assert.equal(await page.locator('#mouseModegenes').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#mouseModecells').getAttribute('aria-pressed'),'false');
 assert.equal(await page.locator('#mouseCellLevel').isVisible(),false);assert.equal(await page.locator('#mouseRenderQuality').isVisible(),true);
 assert.equal(await page.locator('#mouseModeexpression').innerText(),'Allen ISH expression');
 assert.ok(await page.locator('#mouseCellGenePanel').evaluate(e=>Boolean(e.closest('.mouse-slices'))&&Boolean(e.compareDocumentPosition(document.querySelector('#mousePlane'))&Node.DOCUMENT_POSITION_FOLLOWING)),'ABC gene controls precede slice controls in the right sidebar');
 const geneBox=await page.locator('#mouseCellGene').boundingBox(),scaleBox=await page.locator('#mouseCellGeneScale').boundingBox();
 assert.ok(geneBox.y>=0&&geneBox.y+geneBox.height<1100,'gene selector is immediately in view');assert.ok(scaleBox.y>=0&&scaleBox.y+scaleBox.height<1100,'expression scale is immediately in view');
 assert.equal(await page.locator('#mouseCellGene option').count(),1122);assert.match(await page.locator('#mouseCellGeneStatus').innerText(),/1,035,684 \/ 1,035,684/);
 await page.locator('#mouseCellGeneSearch').fill('parvalbumin');assert.equal(await page.locator('#mouseCellGene').inputValue(),'Met');
 assert.match(await page.locator('#mouseCellGene option:checked').innerText(),/currently selected/);assert.match(await page.locator('#mouseCellGeneStatus').innerText(),/^Met/);
 await page.selectOption('#mouseCellGene','Pvalb');await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Pvalb · measured RNA'));
 assert.equal(await page.locator('#mouseCellGene').inputValue(),'Pvalb');assert.equal(await page.locator('#mouseCellGene option:checked').innerText(),'parvalbumin (Pvalb)');
 await page.locator('#mouseCellGeneSearch').fill('');await page.selectOption('#mouseCellGene','Met');await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Met · measured RNA'));
 await page.locator('#mouseCellGeneSearch').fill('Tbr1');assert.match(await page.locator('#mouseCellGeneAvailability').innerText(),/No matching gene.*unavailable is not zero/i);
 assert.equal(await page.locator('#mouseCellGene').isDisabled(),true);assert.equal(await page.locator('#mouseCellGene').inputValue(),'Met');assert.match(await page.locator('#mouseCellGeneStatus').innerText(),/^Met/);
 await page.locator('#mouseCellGeneSearch').fill('Htr7');await page.selectOption('#mouseCellGene','Htr7');await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Htr7 · measured RNA'));
 await page.locator('#mouseCellGeneSearch').fill('');await page.selectOption('#mouseCellGene','Slc17a7');
 await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Slc17a7 · measured RNA'));
 const scale=await page.locator('#mouseCellGeneScale').innerText();
 const rnaSlice=await page.locator('#mouseSlice').evaluate(e=>e.toDataURL());await page.getByRole('button',{name:'ABC cell types',exact:true}).click();assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);assert.equal(await page.locator('#mouseCellLevel').isVisible(),true);const categorySlice=await page.locator('#mouseSlice').evaluate(e=>e.toDataURL());assert.notEqual(rnaSlice,categorySlice,'slice RNA colors differ from categories');await page.locator('#mouseModegenes').click();await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Slc17a7 · measured RNA'));
 // Read a real picked cell and independently match its numeric value to the source-aligned file.
 await page.locator('#mouseScene').scrollIntoViewIfNeeded();const box=await page.locator('#mouseScene canvas').boundingBox();let found=false;
 for(const [x,y]of Array.from({length:49},(_,i)=>[.25+(i%7)*.08,.25+Math.floor(i/7)*.08])){await page.mouse.click(box.x+x*box.width,box.y+y*box.height);if(await page.locator('#mouseCellDetails').isVisible()&&Number((await page.locator('#mouseCellDetails').innerText()).match(/Slc17a7: ([\d.]+)/)?.[1])>0){found=true;break;}}
 assert.ok(found,'Measured nonzero cell must be pickable');const picked=await page.locator('#mouseCellDetails').innerText();assert.match(picked,/Slc17a7: [\d.]+.*log2-normalized RNA/);
 const check=await page.evaluate(async text=>{
  const get=async p=>{const r=await fetch(p);return r.json();},unzip=async p=>{const r=await fetch(p);return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();};
  const cells=await get('assets/mouse-cells/metadata.json'),meta=await get('assets/mouse-cell-expression/metadata.json'),id=text.match(/Source cell ID: (\d+)/)[1];
  const data=await unzip('assets/mouse-cells/'+cells.point_file),bytes=new Uint8Array(data,cells.point_layout.ids.offset,cells.point_layout.ids.bytes);
  const target=new Uint8Array(16);let big=BigInt(id);for(let j=15;j>=0;j--){target[j]=Number(big&255n);big>>=8n;}
  let index=-1;outer:for(let i=0;i<cells.rendered_cells;i++){for(let j=0;j<16;j++)if(bytes[i*16+j]!==target[j])continue outer;index=i;break;}
  const g=meta.genes.find(g=>g.symbol==='Slc17a7'),v=new Float32Array(await unzip('assets/mouse-cell-expression/'+g.file));
  return {index,value:v[index],shown:Number(text.match(/Slc17a7: ([\d.]+)/)[1])};
 },picked);assert.ok(check.index>=0);assert.ok(Math.abs(check.value-check.shown)<.000001);console.log('Picked source-aligned cell',check);
 await page.locator('#mouseRegionSearch').fill('Isocortex');await page.locator('#mouseRegionList button').first().click();
 await page.selectOption('#mouseCellSection','0');assert.match(await page.locator('#mouseCellGeneSummary').innerText(),/No cells match/);assert.match(await page.locator('#mouseCellGeneStatus').innerText(),/^Slc17a7 · measured RNA/);
 assert.equal(await page.locator('#mouseCellGeneScale').innerText(),scale);
 await page.selectOption('#mouseCellSection','20');assert.equal(await page.locator('#mouseCellGeneScale').innerText(),scale);
 assert.match(await page.locator('#mouseCellGeneSummary').innerText(),/cells in current filters/);
 await page.locator('#mouseCellGenePanel').screenshot({path:out+'/expression-controls.png'});
 await page.selectOption('#mouseCellGene','Pvalb');await page.selectOption('#mouseCellGene','Aqp4');
 await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Aqp4 · measured RNA'));
 await page.waitForTimeout(500);assert.match(await page.locator('#mouseCellGeneStatus').innerText(),/^Aqp4/);
 await page.locator('#mouseModecells').click();assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);
 await page.locator('#mouseModegenes').click();await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Aqp4 · measured RNA'));
 // The last of several rapid data-mode clicks must determine the visible controls.
 await page.locator('#mouseModegenes').click();await page.locator('#mouseModecells').click();await page.locator('#mouseModeanatomy').click();
 assert.equal(await page.evaluate(()=>document.body.dataset.mouseMode),'anatomy');assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);assert.equal(await page.locator('#mouseRenderQuality').isVisible(),false);
 await page.locator('#mouseModegenes').click();await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.startsWith('Aqp4 · measured RNA'));
 await page.setViewportSize({width:390,height:900});await page.locator('#mouseCellGenePanel').scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 // A failed download must not retain the previous gene's colors or show a fabricated zero.
 await page.route('**/mouse-cell-expression/Drd2.f32.gz',r=>r.abort());await page.selectOption('#mouseCellGene','Drd2');
 await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus').textContent.includes('Gray dots mean data unavailable'));
 assert.match(await page.locator('#mouseCellGeneSummary').innerText(),/No measured values/);
 await page.locator('#mouseModeexpression').click();assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);await page.selectOption('#mouseGene','Tbr1');assert.match(await page.locator('#mouseExpressionStatus').innerText(),/Tbr1/);
 assert.deepEqual(errors,[]);await browser.close();console.log('PASS measured ABC RNA: one-click access, top sidebar controls, mode races, source alignment, filters, scale, missing-data state, mobile and original ISH.');
})().catch(e=>{console.error(e);process.exit(1)});
