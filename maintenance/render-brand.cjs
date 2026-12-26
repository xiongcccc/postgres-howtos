// Export the shared symbol and compose the social card with local homepage art.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {chromium} = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const directory = path.join(__dirname,'../images/brand');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  const assets = [];
  try {
    for (const [source,output,width,height,background] of [
      ['symbol.svg','favicon-32.png',32,32,'transparent'],
      ['symbol.svg','touch-180.png',180,180,'#ffffff'],
      ['social.svg','social.png',1200,630,'#ffffff']
    ]) {
      const svg = fs.readFileSync(path.join(directory,source),'utf8');
      const dependencies = {};
      let style = '';
      if (source === 'social.svg') {
        const embed = (file, type) => {
          const bytes = fs.readFileSync(path.join(directory,file));
          dependencies[file] = sha(bytes);
          return 'url(data:'+type+';base64,'+bytes.toString('base64')+')';
        };
        style = `
          @font-face{font-family:Masthead;font-weight:600;src:${embed('../../styles/fonts/title.ttf','font/ttf')}}
          @font-face{font-family:Scroll;src:${embed('../../styles/fonts/brush.ttf','font/ttf')}}
          body{background:#fff ${embed('river.webp','image/webp')} right bottom / 100% auto no-repeat}
        `;
      }
      const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
      await page.setContent('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;background:'+background+'}svg{display:block;width:100%;height:100%}'+style+'</style>'+svg);
      await page.evaluate(() => document.fonts.ready);
      const bytes = await page.screenshot({omitBackground:background==='transparent'});
      fs.writeFileSync(path.join(directory,output),bytes);
      assets.push({source,output,width,height,sourceSha256:sha(svg),sha256:sha(bytes),...(style?{dependencies}:{})});
      await page.close();
    }
    fs.writeFileSync(path.join(directory,'raster-manifest.json'),JSON.stringify({renderer:'Independent Chrome via Playwright; rerun when source SVGs change',assets},null,2)+'\n');
    console.log('Exported favicon, touch icon and 1200x630 social preview from SVG sources');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
