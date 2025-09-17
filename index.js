const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');
const fetch = require('node-fetch');

// --- KONFIGURASI ---
const PROMPT = "kucing imut lucu, ilustrasi digital";
const MODEL = "dalle";
const ASPECT_RATIO = "1:1";
const QUANTITY = 4;
const OUTPUT_DIR = "hasil_gambar_js_parser";
const COOKIES_FILE = './cookies.json';
// -------------------x

const BASE_URL = "https://www.bing.com";
const CREATE_URL = BASE_URL + "/images/create";

async function downloadImage(url, filepath, cookieString) {
    try {
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
                'Cookie': cookieString
            }
        });
        if (!response.ok) {
            throw new Error(`[✘] Gagal download: Status ${response.status} untuk ${url}`);
        }
        const fileStream = fs.createWriteStream(filepath);
        await new Promise((resolve, reject) => {
            response.body.pipe(fileStream);
            response.body.on("error", reject);
            fileStream.on("finish", resolve);
        });
        console.log(`[✔] Tersimpan: ${filepath}`);
    } catch (error) {
        console.error(error.message);
    }
}

async function createImages(prompt, model, aspect, quantity) {
    let cookies;
    try {
        const cookiesString = fs.readFileSync(COOKIES_FILE, 'utf-8');
        cookies = JSON.parse(cookiesString);
    } catch (error) {
        throw new Error(`[!] Error: Gagal memuat file '${COOKIES_FILE}'. Pastikan file ada dan formatnya benar.`);
    }

    const puppeteerCookies = Object.keys(cookies).map(name => ({
        name,
        value: cookies[name],
        domain: '.bing.com',
        path: '/',
        httpOnly: false,
        secure: true,
        sameSite: 'None'
    }));

    console.log("[*] Membuka browser dengan Puppeteer...");
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();

    console.log("[*] Menyetel cookies...");
    await page.setCookie(...puppeteerCookies);

    console.log(`[*] Navigasi ke halaman pembuatan...`);
    await page.goto(CREATE_URL, { waitUntil: 'networkidle0', timeout: 60000 });

    if (model === 'dalle') {
        console.log("[*] Memilih model DALL-E 3...");
        await page.click('#model_type_wrapper');
        await page.waitForSelector('#m_opts_drop[aria-expanded="true"]');
        await page.click('#m_opts_dalle');
    }

    console.log("[*] Mengetik prompt...");
    await page.type('#gi_form_q', prompt, { delay: 100 });

    console.log("[*] Menunggu tombol create siap...");
    await page.waitForSelector('#create_btn_c:not(.disabled)', { timeout: 10000 });

    console.log("[*] Mengklik tombol create...");
    await page.click('#create_btn_c');

    let finalHtml = "";
    try {
        console.log("[*] Menunggu selector '#gir_async' muncul...");
        await page.waitForSelector('#gir_async', { timeout: 120000 });

        console.log("[*] Menunggu gambar di dalam '#gir_async'...");
        await page.waitForFunction(() => {
            const container = document.querySelector('#gir_async');
            return container && container.querySelectorAll('img.mimg').length >= 1;
        }, { timeout: 120000 });

        finalHtml = await page.content();
    } catch (e) {
        console.error(`[!] Gagal menemukan gambar setelah menunggu: ${e.message}`);
        await page.screenshot({ path: 'debug_puppeteer_timeout.png' });
        finalHtml = await page.content();
        fs.writeFileSync('debug_step2_js.html', finalHtml);
        await browser.close();
        throw new Error("[!] Tidak menemukan gambar setelah menunggu. Cek debug_step2_js.html dan debug_puppeteer_timeout.png");
    }

    await browser.close();

    const $ = cheerio.load(finalHtml);
    const results = [];

    $("img.mimg").each((i, el) => {
        const src = $(el).attr('src');
        if (src) {
            const cleanUrl = src.split('?')[0];
            if (!results.includes(cleanUrl)) {
                results.push(cleanUrl);
            }
        }
    });

    if (results.length > 0) {
        console.log(`[✔] Ekstraksi URL berhasil.`);
        return results.slice(0, quantity);
    }

    fs.writeFileSync('debug_step2_js.html', finalHtml);
    throw new Error("[!] Tidak menemukan URL gambar di dalam HTML. Cek debug_step2_js.html");
}

async function run() {
    try {
        const urls = await createImages(PROMPT, MODEL, ASPECT_RATIO, QUANTITY);
        console.log(`\n[*] Ditemukan ${urls.length} gambar:`);
        urls.forEach(url => console.log(` -> ${url}`));

        console.log(`\n[*] Mulai mengunduh gambar...`);
        if (!fs.existsSync(OUTPUT_DIR)) {
            fs.mkdirSync(OUTPUT_DIR);
        }

        const cookiesString = fs.readFileSync(COOKIES_FILE, 'utf-8');
        const cookies = JSON.parse(cookiesString);
        const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');

        const downloadPromises = urls.map((url, i) => {
            const fullResUrl = `${url}?pid=ImgGn`;
            const filepath = path.join(OUTPUT_DIR, `image_${i + 1}.jpg`);
            return downloadImage(fullResUrl, filepath, cookieHeader);
        });

        await Promise.all(downloadPromises);
        console.log("\n[✔] Semua proses selesai.");

    } catch (error) {
        console.error(`\n[!!!] PROSES GAGAL: ${error.message}`);
    }
}

run();
