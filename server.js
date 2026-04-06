const express = require('express');
const puppeteer = require('puppeteer');
const path = require('path');
const http = require('http');

const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Ad/tracker domains to block so heavy news pages don't crash Chrome
const BLOCKED_DOMAINS = [
  'doubleclick.net', 'googlesyndication.com', 'googletagmanager.com',
  'googletagservices.com', 'google-analytics.com', 'googleadservices.com',
  'adnxs.com', 'rubiconproject.com', 'openx.net', 'casalemedia.com',
  'pubmatic.com', 'criteo.com', 'amazon-adsystem.com', 'moatads.com',
  'scorecardresearch.com', 'quantserve.com', 'taboola.com', 'outbrain.com',
  'adsafeprotected.com', 'adsrvr.org', 'contextweb.com', 'sharethrough.com',
  'lijit.com', 'advertising.com', 'adtech.de', 'zedo.com',
];

app.post('/screenshot', async (req, res) => {
  const { url, width = 1440 } = req.body;

  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return res.json({ success: false, error: 'URL 格式无效，请以 http:// 或 https:// 开头' });
  }

  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-extensions',
        '--disable-blink-features=AutomationControlled',
        '--memory-pressure-off',
        '--js-flags=--max-old-space-size=512',
      ],
    });

    const page = await browser.newPage();

    await page.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
      'AppleWebKit/537.36 (KHTML, like Gecko) ' +
      'Chrome/123.0.0.0 Safari/537.36'
    );

    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    });

    await page.setViewport({ width: Number(width), height: 800 });

    // Intercept requests — abort ads/trackers and heavy media to prevent crashes
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const reqUrl = request.url();
      const resourceType = request.resourceType();

      // Always abort media and fonts (not needed for screenshot)
      if (['media', 'font'].includes(resourceType)) {
        return request.abort();
      }

      // Abort known ad/tracker domains
      if (BLOCKED_DOMAINS.some(domain => reqUrl.includes(domain))) {
        return request.abort();
      }

      request.continue();
    });

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    } catch (navErr) {
      console.warn('Navigation warning (continuing):', navErr.message);
    }

    // Wait for visible content to render
    await new Promise(r => setTimeout(r, 3000));

    // Scroll to trigger lazy-loaded images, then return to top
    try {
      await page.evaluate(async () => {
        await new Promise(resolve => {
          let totalHeight = 0;
          const distance = 800;
          const timer = setInterval(() => {
            window.scrollBy(0, distance);
            totalHeight += distance;
            if (totalHeight >= document.body.scrollHeight) {
              clearInterval(timer);
              window.scrollTo(0, 0);
              resolve();
            }
          }, 150);
        });
      });
      await new Promise(r => setTimeout(r, 1000));
    } catch (scrollErr) {
      console.warn('Scroll warning (continuing):', scrollErr.message);
    }

    const screenshot = await page.screenshot({ fullPage: true, type: 'png' });

    let dimensions = { width: Number(width), height: 800 };
    try {
      dimensions = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
    } catch (_) {}

    const base64 = screenshot.toString('base64');

    res.json({
      success: true,
      image: base64,
      width: dimensions.width,
      height: dimensions.height,
      size: Math.round(screenshot.length / 1024),
    });

  } catch (err) {
    console.error('Screenshot error:', err.message);
    res.json({ success: false, error: `截图失败：${err.message}` });
  } finally {
    if (browser) {
      try { await browser.close(); } catch (_) {}
    }
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = 3000;
const server = http.createServer(app);
server.timeout = 120000;
server.listen(PORT, () => {
  console.log(`\n  截图工具已启动 → http://localhost:${PORT}\n`);
});
