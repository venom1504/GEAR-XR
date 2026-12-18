// Optional browser regression checks: GEAR_PLAYWRIGHT=/path/to/playwright node scripts/check_cells_browser.cjs
const {chromium}=require(process.env.GEAR_PLAYWRIGHT||'playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const base=process.env.GEAR_QA_URL||'http://127.0.0.1:8774',out=process.env.GEAR_QA_OUTPUT||'/tmp/gear-cell-review-qa';fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1600,height:1100},deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/index.html#mouse');await page.getByRole('button',{name:'ABC gene expression',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#mouseCellGeneStatus')?.textContent.startsWith('Met · measured RNA'),null,{timeout:120000});
 assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),true);assert.equal(await page.locator('#mouseCellLevel').isVisible(),false);
 await page.getByRole('button',{name:'ABC cell types',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#mouseCellCounts')?.textContent.includes('cell centers displayed'),null,{timeout:120000});
 assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);assert.equal(await page.locator('#mouseCellLevel').isVisible(),true);assert.equal(await page.locator('#mouseRenderQuality').isVisible(),true);
 assert.equal(await page.evaluate(()=>document.body.dataset.mouseMode),'cells');
 assert.match(await page.locator('#mouseCellCounts').innerText(),/1,035,684 cell centers displayed/);
 // Actual GPU regression: center must show the nearer red point, regardless of vertex order.
 const gpu=await page.evaluate(async()=>{
  const T=await import('./assets/three.module.js'),U=await import('./mouse-cells-utils.js?v=cell-review-3');
  const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});renderer.setSize(64,64);renderer.setClearColor(0x000000);renderer.outputColorSpace=T.LinearSRGBColorSpace;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,.1,10);camera.position.z=3;
  const material=new T.PointsMaterial(U.cellMarkerSettings(4));material.onBeforeCompile=s=>{s.fragmentShader=U.roundCellFragment(s.fragmentShader);};
  const geometry=new T.BufferGeometry(),points=new T.Points(geometry,material);points.renderOrder=2;scene.add(points);const context=new T.Mesh(new T.PlaneGeometry(4,4),new T.MeshBasicMaterial({color:0x888888,transparent:true,opacity:.2,depthWrite:false}));context.position.z=2;scene.add(context);const gl=renderer.getContext(),pixels=new Uint8Array(64*64*4),result=[];
  for(const nearFirst of [true,false]){
   geometry.setAttribute('position',new T.Float32BufferAttribute(nearFirst?[0,0,1,0,0,0]:[0,0,0,0,0,1],3));geometry.setAttribute('color',new T.Float32BufferAttribute(nearFirst?[1,0,0,0,1,0]:[0,1,0,1,0,0],3));
   renderer.render(scene,camera);gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   result.push({center:[...pixels.slice((32*64+32)*4,(32*64+32)*4+3)],lit:[...Array(64*64).keys()].filter(i=>pixels[i*4]>240&&pixels[i*4+1]<5).length});
  }
  geometry.dispose();material.dispose();renderer.dispose();return result;
 });
 for(const r of gpu){assert.ok(r.center[0]>240&&r.center[1]<5,'rear marker must not bleed through front marker');assert.ok(r.lit>0&&r.lit<16,'round marker should discard square corners');}console.log('GPU depth/round markers',gpu);
 await page.screenshot({path:out+'/all-sections.png'});
 const criteria=page.locator('#mouseCellSelectionCriteria');await criteria.locator('summary').click();const text=await criteria.innerText();for(const s of ['1,900,000','1,227,408','1,056,520','1,035,684','170,888','20,836'])assert.ok(text.includes(s),s);await page.screenshot({path:out+'/selection-criteria.png'});await criteria.locator('summary').click();
 const options=await page.locator('#mouseCellSection option').count();assert.equal(options,55);
 const label=await page.locator('#mouseCellSection option[value="20"]').innerText(),n=Number(label.match(/· ([\d,]+) cells/)[1].replaceAll(',',''));
 await page.selectOption('#mouseCellSection','20');assert.match(await page.locator('#mouseCellCounts').innerText(),new RegExp(n.toLocaleString()+' cell centers displayed'));assert.equal(await page.locator('#mousePlane').inputValue(),'coronal');assert.match(await page.locator('#mouseCellSectionHelp').innerText(),/warped, not flat/);
 await page.screenshot({path:out+'/one-section.png'});
 await page.selectOption('#mouseCellSection','all');await page.locator('#mouseCellMarkerSize').fill('3');await page.locator('#mouseCellMarkerSize').dispatchEvent('input');await page.locator('#mouseCellContext').uncheck();await page.screenshot({path:out+'/cells-without-context.png'});await page.locator('#mouseCellContext').check();
 await page.locator('#mouseCellMarkerSize').fill('1.5');await page.locator('#mouseCellMarkerSize').dispatchEvent('input');
 const box=await page.locator('#mouseScene canvas').boundingBox();let found=false;for(const [x,y]of [[.5,.48],[.5,.55],[.45,.5],[.6,.5],[.4,.6],[.5,.6]]){await page.mouse.click(box.x+x*box.width,box.y+y*box.height);if(await page.locator('#mouseCellDetails').isVisible()){found=true;break;}}assert.ok(found,'Cell picking still works');
 await page.selectOption('#mouseCellLevel','subclass');await page.locator('#mouseCellSearch').fill('Pvalb');await page.locator('#mouseCellLegend button').first().click();await page.locator('#mouseRegionSearch').fill('Isocortex');await page.locator('#mouseRegionList button').first().click();assert.match(await page.locator('#mouseCellCounts').innerText(),/5,862 cell centers displayed/);
 await page.selectOption('#mouseCellSection','20');console.log('Combined section/region/type',await page.locator('#mouseCellCounts').innerText());
 await page.getByRole('button',{name:'Allen ISH expression',exact:true}).click();assert.equal(await page.locator('#mouseRenderQuality').isVisible(),false);assert.equal(await page.locator('#mouseCellGenePanel').isVisible(),false);assert.equal(await page.locator('#mouseBrainOpacity').inputValue(),'78');assert.ok(await page.locator('#mouseExpressionColors').isChecked());await page.selectOption('#mouseGene','Tbr1');assert.match(await page.locator('#mouseExpressionStatus').innerText(),/Tbr1/);
 await page.locator('#mouseModeanatomy').click();assert.equal(await page.locator('#mouseExpressionColors').isChecked(),false);await page.selectOption('#atlasSelect','human');await page.waitForFunction(()=>document.querySelector('#geneList button'));
 await page.selectOption('#atlasSelect','mouse');await page.locator('#mouseModecells').click();await page.setViewportSize({width:390,height:900});await page.locator('#mouseCellSection').scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:out+'/mobile-controls.png'});
 assert.deepEqual(errors,[]);await browser.close();console.log('PASS cell review UI checks.');
})().catch(e=>{console.error(e);process.exit(1)});
