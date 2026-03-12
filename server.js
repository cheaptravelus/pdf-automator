// ============================================================
// PDF Upload Automator - Node.js Backend
// Target: https://www.tlajomulco.gob.mx/4-pu-0021
// ============================================================

const express = require('express');
const multer = require('multer');
const cors = require('cors');
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// ---- Middleware ----
app.use(cors());
app.use(express.json());

// Multer: store uploaded PDFs in /tmp
const upload = multer({
  dest: '/tmp/uploads/',
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Only PDF files are allowed'));
  }
});

// ---- Health Check ----
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// ---- Main Upload Endpoint ----
app.post('/upload', upload.single('pdf'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No PDF file uploaded' });
  }

  const filePath = req.file.path;
  const fileName = req.file.originalname;

  console.log(`[${new Date().toISOString()}] Processing: ${fileName}`);

  let browser;
  try {
    // Launch Playwright browser
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu'
      ]
    });

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
    });

    const page = await context.newPage();

    // Navigate to target page
    console.log('Navigating to target page...');
    await page.goto('https://www.tlajomulco.gob.mx/4-pu-0021', {
      waitUntil: 'networkidle',
      timeout: 30000
    });

    // Wait for the page to fully load
    await page.waitForTimeout(2000);

    // ---- Find and interact with the file input ----
    // Try common selectors for file upload inputs
    const fileInputSelectors = [
      'input[type="file"]',
      'input[accept*="pdf"]',
      'input[name*="file"]',
      'input[name*="archivo"]',
      'input[name*="documento"]',
      '#file',
      '#archivo',
      '.file-input',
    ];

    let fileInputEl = null;
    for (const sel of fileInputSelectors) {
      const el = await page.$(sel);
      if (el) {
        fileInputEl = el;
        console.log(`Found file input with selector: ${sel}`);
        break;
      }
    }

    if (!fileInputEl) {
      // Take screenshot for debugging
      await page.screenshot({ path: '/tmp/debug_screenshot.png' });
      throw new Error('Could not find file input on the page. Check /tmp/debug_screenshot.png');
    }

    // Upload the file
    console.log(`Uploading file: ${fileName}`);
    await fileInputEl.setInputFiles(filePath);
    await page.waitForTimeout(1000);

    // ---- Click the submit/upload button ----
    const submitSelectors = [
      'button[type="submit"]',
      'input[type="submit"]',
      'button:has-text("Subir")',
      'button:has-text("Enviar")',
      'button:has-text("Upload")',
      'button:has-text("Guardar")',
      'button:has-text("Cargar")',
      '[value="Subir"]',
      '[value="Enviar"]',
      '.btn-upload',
      '.btn-submit',
      '#submit',
      '#upload-btn',
    ];

    let submitBtn = null;
    for (const sel of submitSelectors) {
      const el = await page.$(sel);
      if (el) {
        submitBtn = el;
        console.log(`Found submit button with selector: ${sel}`);
        break;
      }
    }

    if (!submitBtn) {
      await page.screenshot({ path: '/tmp/debug_submit.png' });
      throw new Error('Could not find submit button. Check /tmp/debug_submit.png');
    }

    // Click submit and wait for response
    console.log('Clicking submit button...');

    // Listen for network response
    const [response] = await Promise.all([
      page.waitForResponse(
        r => r.url().includes('tlajomulco') && r.request().method() !== 'GET',
        { timeout: 30000 }
      ).catch(() => null),
      submitBtn.click()
    ]);

    // Wait for page update
    await page.waitForTimeout(3000);

    // ---- Extract the generated link ----
    const generatedLink = await extractLink(page);

    console.log(`[SUCCESS] ${fileName} → ${generatedLink || 'link not found'}`);

    res.json({
      success: true,
      fileName,
      link: generatedLink,
      timestamp: new Date().toISOString()
    });

  } catch (err) {
    console.error(`[ERROR] ${fileName}:`, err.message);
    res.status(500).json({
      success: false,
      fileName,
      error: err.message,
      timestamp: new Date().toISOString()
    });
  } finally {
    if (browser) await browser.close();
    // Cleanup temp file
    try { fs.unlinkSync(filePath); } catch {}
  }
});

// ---- Extract generated link from page ----
async function extractLink(page) {
  // Strategy 1: Look for newly appeared links/anchors
  const link = await page.evaluate(() => {
    // Look for links containing common patterns for generated documents
    const patterns = [
      /\.(pdf|PDF)$/,
      /\/uploads?\//,
      /\/documentos?\//,
      /\/archivos?\//,
      /\/files?\//,
      /download/i,
      /documento/i,
    ];

    const anchors = [...document.querySelectorAll('a[href]')];
    for (const a of anchors) {
      for (const p of patterns) {
        if (p.test(a.href)) return a.href;
      }
    }

    // Fallback: look for success messages with URLs
    const text = document.body.innerText;
    const urlMatch = text.match(/https?:\/\/[^\s"'<>]+\.(pdf|PDF)/);
    if (urlMatch) return urlMatch[0];

    // Fallback: check for any new absolute links
    const allLinks = anchors.map(a => a.href).filter(h => h.startsWith('http'));
    return allLinks.length > 0 ? allLinks[allLinks.length - 1] : null;
  });

  return link;
}

// ---- Bulk Upload Endpoint ----
app.post('/upload-bulk', upload.array('pdfs', 20), async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'No PDF files uploaded' });
  }

  // Process sequentially (Playwright can be resource-intensive)
  const results = [];
  for (const file of req.files) {
    try {
      // Reuse single upload logic by making internal call
      const result = await processFile(file.path, file.originalname);
      results.push(result);
    } catch (err) {
      results.push({
        success: false,
        fileName: file.originalname,
        error: err.message,
        timestamp: new Date().toISOString()
      });
    } finally {
      try { fs.unlinkSync(file.path); } catch {}
    }
  }

  res.json({ results });
});

// Shared processing function
async function processFile(filePath, fileName) {
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
    });
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto('https://www.tlajomulco.gob.mx/4-pu-0021', {
      waitUntil: 'networkidle', timeout: 30000
    });
    await page.waitForTimeout(1500);

    const fileInput = await page.$('input[type="file"]');
    if (!fileInput) throw new Error('File input not found');

    await fileInput.setInputFiles(filePath);
    await page.waitForTimeout(800);

    const submitBtn = await page.$('button[type="submit"], input[type="submit"]');
    if (!submitBtn) throw new Error('Submit button not found');

    await submitBtn.click();
    await page.waitForTimeout(3000);

    const link = await extractLink(page);

    return { success: true, fileName, link, timestamp: new Date().toISOString() };
  } finally {
    if (browser) await browser.close();
  }
}

// ---- Error handler ----
app.use((err, req, res, next) => {
  console.error(err);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File too large. Max 50MB.' });
  }
  res.status(500).json({ error: err.message });
});

// ---- Start server ----
app.listen(PORT, () => {
  console.log(`\n🚀 PDF Automator backend running on port ${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/health`);
  console.log(`   Upload: POST http://localhost:${PORT}/upload`);
  console.log(`   Bulk:   POST http://localhost:${PORT}/upload-bulk\n`);
});
